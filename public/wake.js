// wake.js — "Hey Pip", heard on this device.
//
// Keyword spotting runs entirely in the browser: sherpa-onnx compiled to WebAssembly with a small
// English model (public/wake/, built by .github/workflows/build-wake-word.yml). No audio leaves
// the device until the wake phrase is heard; then the app's normal push-to-talk path takes over.
// The same microphone stream drives sound reactions (a startle at a loud bang).
//
//   const wake = createWake({ onWake(keyword), onBang(), onState(state) });
//   wake.arm();           // on, but waiting for a tap before touching the mic
//   await wake.start();   // asks for the mic the first time; loads the model (~10 MB, cached)
//   wake.pause();         // release the mic (while Pip listens to you or talks)
//   wake.resume();        // listen for the wake phrase again
//   wake.stop();
//   wake.state            // 'off' | 'armed' | 'loading' | 'listening' | 'paused' | 'error'
//
// Only one thing can hold the microphone at a time, and on iOS holding it at all routes Pip's own
// voice to the earpiece, so the mic is released whenever Pip listens through speech recognition or
// talks. start() must be called from a tap: iOS refuses the microphone outside a user gesture.

import { audioMode } from './voice.js';

const BASE = '/wake/';
const RATE = 16000;

// Wake phrases as BPE tokens for the GigaSpeech KWS model (tools/wake/tokens.py makes them; a test
// checks every token is in the model's vocabulary). The model often hears "pip" as "pep" or "pit",
// so a few spellings share the label. The phrase is "Hey Pip" (Dec 7, 2026); "Hey Pip Pip" still
// works because it starts with it. The old "Pip Pip" spellings were dropped: "Hip hip hooray" was one
// of only two false wakes in testing (the other, "Hey Pippen", still would be).
// "Hey Pip" alone is short, so it gets a little help (Dec 7: it sometimes took three tries): a boost
// (:) and a lower per-phrase threshold (#) than the global one. Lower the threshold further if it
// still misses; raise it if Pip wakes up to things nobody said.
//
// Sensitivity (a per-device setting, Dec 31): how readily "Hey Pip" counts. Higher hears quieter and
// sloppier "Hey Pip"s, and wakes by mistake a little more often. 'normal' is the Dec 7 tuning.
export const SENSITIVITY = {
  normal: { boost: 2.5, threshold: 0.15 },
  high: { boost: 3, threshold: 0.1 },
  max: { boost: 3.5, threshold: 0.06 },
};
export const DEFAULT_SENSITIVITY = 'high';
const SPELLINGS = ['▁HE Y ▁PI P', '▁HE Y ▁P E P', '▁HE Y ▁PI T', '▁HI ▁PI P', '▁HA Y ▁PI P', '▁HE Y ▁PI B'];
export function keywordsFor(level = DEFAULT_SENSITIVITY) {
  const { boost, threshold } = SENSITIVITY[level] || SENSITIVITY[DEFAULT_SENSITIVITY];
  return SPELLINGS.map(t => `${t} :${boost} #${threshold} @HEY_PIP`).join('\n');
}
export const HEY_PIP_BOOST = SENSITIVITY.normal.boost, HEY_PIP_THRESHOLD = SENSITIVITY.normal.threshold;
export const KEYWORDS = keywordsFor('normal');

// Quiet speech is turned up before the detector hears it (the model was trained on ordinary speaking
// levels; a soft voice across a desk is several times quieter). The gain follows the loudness of
// recent speech, not the silence between it, so a quiet room isn't amplified into noise.
export const GAIN = { target: 0.06, max: 6, speechOver: 3, minSpeech: 0.003 };
export function createLeveler(g = GAIN) {
  let noise = 0.01, speech = g.target, gain = 1;
  return {
    get gain() { return gain; },
    // rms of this chunk; returns { gain, speaking } and updates the estimates.
    track(rms) {
      noise = rms < noise ? noise * 0.9 + rms * 0.1 : noise * 0.999 + rms * 0.001; // falls fast, rises slowly
      const speaking = rms > Math.max(g.minSpeech, noise * g.speechOver);
      if (speaking) speech = speech * 0.8 + rms * 0.2;
      const want = Math.min(g.max, Math.max(1, g.target / Math.max(speech, 1e-4)));
      gain += (want - gain) * 0.2;
      return { gain, speaking };
    },
    // Apply the gain with a soft limit, so a loud moment can't clip into garbage.
    apply(samples) {
      if (gain <= 1.01) return samples;
      const out = new Float32Array(samples.length);
      for (let i = 0; i < samples.length; i++) out[i] = Math.tanh(samples[i] * gain);
      return out;
    },
  };
}
export const KEYWORD_SCORE = 2;
export const KEYWORD_THRESHOLD = 0.2;

export const wakeSupported = () =>
  typeof WebAssembly === 'object' && !!navigator.mediaDevices?.getUserMedia && !!(window.AudioContext || window.webkitAudioContext);

let runtime = null; // Promise<Module>, loaded once per page
function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src; s.async = true;
    s.onload = resolve; s.onerror = () => reject(new Error(`couldn't load ${src}`));
    document.head.append(s);
  });
}
function loadRuntime() {
  runtime ??= new Promise((resolve, reject) => {
    // Emscripten looks for a global Module before its script runs.
    window.Module = {
      locateFile: path => BASE + path,
      onRuntimeInitialized: () => resolve(window.Module),
      print: () => {}, printErr: () => {},
    };
    loadScript(BASE + 'sherpa-onnx-kws.js')
      .then(() => loadScript(BASE + 'sherpa-onnx-wasm-kws-main.js'))
      .catch(err => { runtime = null; reject(err); });
  });
  return runtime;
}

// Linear-interpolation resampler for when the AudioContext won't run at 16 kHz.
function downsample(buf, from) {
  if (from === RATE) return buf;
  const ratio = from / RATE, out = new Float32Array(Math.floor(buf.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const x = i * ratio, j = Math.floor(x), f = x - j;
    out[i] = buf[j] * (1 - f) + (buf[j + 1] ?? buf[j]) * f;
  }
  return out;
}

// A keyword spotter on its own: feed it 16 kHz samples, get back any keywords heard.
// Used by createWake, and handy for testing with recorded clips.
export async function createSpotter({ keywords = KEYWORDS, threshold = KEYWORD_THRESHOLD, score = KEYWORD_SCORE } = {}) {
  const Module = await loadRuntime();
  const kws = window.createKws(Module, {
    featConfig: { samplingRate: RATE, featureDim: 80 },
    modelConfig: {
      transducer: { encoder: './encoder.onnx', decoder: './decoder-epoch-12-avg-2-chunk-16-left-64.onnx', joiner: './joiner.onnx' },
      tokens: './tokens.txt', provider: 'cpu', modelType: '', numThreads: 1, debug: 0, modelingUnit: 'bpe', bpeVocab: '',
    },
    maxActivePaths: 4,
    numTrailingBlanks: 1,
    keywordsScore: score,
    keywordsThreshold: threshold,
    keywords,
  });
  const stream = kws.createStream();
  return {
    feed(samples) {
      const heard = [];
      stream.acceptWaveform(RATE, samples);
      while (kws.isReady(stream)) {
        kws.decode(stream);
        const r = kws.getResult(stream);
        if (r.keyword) { heard.push(r.keyword); kws.reset(stream); }
      }
      return heard;
    },
    reset() { kws.reset(stream); },
    free() { stream.free(); kws.free(); },
  };
}

export function createWake({ onWake = () => {}, onBang = () => {}, onState = () => {}, sensitivity = DEFAULT_SENSITIVITY, threshold = KEYWORD_THRESHOLD } = {}) {
  let spotter = null, media = null, ctx = null, node = null, src = null;
  let state = 'off', wanted = false, lastWake = 0, lastBang = 0, avg = 0;
  let keywords = keywordsFor(sensitivity);
  const leveler = createLeveler();
  // Numbers for the wake log (app.js sends them every few minutes): time in each state, how much
  // speech the mic heard, wakes, and refused reopens. A miss shows up as speech heard with no wake;
  // a deaf Pip as time spent 'armed' (waiting for a tap).
  let stats = null, since = Date.now(), speechRun = 0;
  const resetStats = () => { stats = { ms: {}, speech: 0, wakes: 0, refused: 0, gainSum: 0, gainN: 0 }; };
  resetStats();
  const tally = () => { const now = Date.now(); stats.ms[state] = (stats.ms[state] || 0) + (now - since); since = now; };
  // Bumped by pause() and stop(). A start() still waiting on the mic or the model checks it, so a
  // pause that lands mid-start (hold-to-talk on the same tap that arms the wake word) isn't undone
  // by the start finishing afterwards and holding the mic while Pip talks.
  let gen = 0;
  const set = s => { if (s !== state) { tally(); state = s; onState(s); } };

  async function ensureSpotter() {
    spotter ??= await createSpotter({ keywords, threshold });
  }

  function onAudio(e) {
    const raw = e.inputBuffer.getChannelData(0);
    // Sound reactions: a sudden loud bang well above the room's usual level.
    let sum = 0;
    for (let i = 0; i < raw.length; i++) sum += raw[i] * raw[i];
    const rms = Math.sqrt(sum / raw.length);
    if (rms > 0.25 && rms > avg * 6 && Date.now() - lastBang > 20000) { lastBang = Date.now(); onBang(rms); }
    avg = avg * 0.95 + rms * 0.05;

    if (!spotter || state !== 'listening') return;
    const { gain, speaking } = leveler.track(rms);
    stats.gainSum += gain; stats.gainN++;
    // A burst of speech: about a third of a second or more (a 4096-sample chunk is ~0.1-0.25 s).
    const chunkMs = raw.length / ctx.sampleRate * 1000;
    if (speaking) { speechRun += chunkMs; if (speechRun >= 300 && speechRun - chunkMs < 300) stats.speech++; } else speechRun = 0;
    const heard = spotter.feed(leveler.apply(downsample(new Float32Array(raw), ctx.sampleRate)));
    if (heard.length && Date.now() - lastWake > 1500) { lastWake = Date.now(); stats.wakes++; onWake(heard[0]); }
  }

  async function openMic() {
    audioMode('record'); // tell Safari before the mic opens, so playback can be put back afterwards
    // No noise suppression: it is tuned for calls and can cut a soft voice the detector needs.
    // Pip never talks while this mic is open, so echo cancellation has nothing to cancel either way.
    media = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: false, autoGainControl: true } });
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      try { ctx = new AC({ sampleRate: RATE }); } catch { ctx = new AC(); }
      node = ctx.createScriptProcessor(4096, 1, 1);
      node.onaudioprocess = onAudio;
      node.connect(ctx.destination); // ScriptProcessor only runs when connected; it outputs silence
    }
    if (ctx.state !== 'running') await ctx.resume().catch(() => {});
    src = ctx.createMediaStreamSource(media);
    src.connect(node);
  }
  // Let go of the microphone while keeping the model and the audio graph. The context is suspended,
  // not closed: closing one mid-reply cuts the reply's own audio short on iOS, and building a fresh
  // one for every pause churns the audio session, which is what made Pip go quiet.
  function closeMic() {
    try { src?.disconnect(); } catch { /* already gone */ }
    media?.getTracks().forEach(t => t.stop());
    src = media = null;
    ctx?.suspend().catch(() => {});
  }

  return {
    get state() { return state; },
    get sensitivity() { return sensitivity; },
    // Change how readily "Hey Pip" counts. The detector is rebuilt with the new phrases.
    async setSensitivity(level) {
      if (!SENSITIVITY[level] || level === sensitivity) return;
      sensitivity = level; keywords = keywordsFor(level);
      const old = spotter;
      spotter = null;
      if (old) { spotter = await createSpotter({ keywords, threshold }); old.free(); }
    },
    // Numbers since the last call (seconds in each state, speech bursts, wakes, refusals, average gain).
    takeStats() {
      tally();
      const s = stats, secs = k => Math.round((s.ms[k] || 0) / 1000);
      resetStats();
      return { listening: secs('listening'), paused: secs('paused'), armed: secs('armed') + secs('error'), loading: secs('loading'), off: secs('off'),
        speech: s.speech, wakes: s.wakes, refused: s.refused, gain: s.gainN ? Math.round(s.gainSum / s.gainN * 10) / 10 : null, sensitivity };
    },
    async start() {
      wanted = true;
      if (state === 'listening') return true;
      set('loading');
      const g = gen;
      try {
        // The mic first, while the tap that got us here still counts: iOS only allows it inside a
        // gesture, and that permission lapses after a few seconds — long before a ~10 MB model loads.
        if (!media) await openMic();
        if (g !== gen) { closeMic(); return false; } // paused or stopped while the mic was opening
        await ensureSpotter();
        if (g !== gen) { closeMic(); return false; }
        if (!wanted) { closeMic(); set('off'); return false; }
        spotter.reset();
        set('listening');
        return true;
      } catch (err) {
        if (g !== gen) { closeMic(); return false; } // already paused or stopped: that state stands
        if (err?.name === 'NotAllowedError') stats.refused++;
        console.error('wake word failed:', err);
        closeMic();
        set('error');
        throw err;
      }
    },
    // On, but waiting for a tap. iOS only opens the microphone inside a user gesture, so asking on
    // page load pops a permission prompt nobody asked for and is usually refused anyway.
    arm() {
      wanted = true;
      if (state !== 'listening' && state !== 'loading' && state !== 'paused') set('armed');
      // Fetch the model now, with no mic involved, so the tap that follows is quick. A slow load
      // leaves a window where Pip starts talking mid-load and the mic is opened only to be handed
      // straight back — two permission prompts for one tap.
      ensureSpotter().catch(() => {});
    },
    // Free the mic (Pip is listening through speech recognition, or talking) without unloading the model.
    pause() { if (state === 'listening' || state === 'loading') { gen++; closeMic(); set('paused'); } },
    async resume() {
      if (!wanted || state !== 'paused') return false;
      try { return await this.start(); }
      // Refused outside a gesture: wait for the next tap rather than giving up for good.
      catch (err) { if (err?.name === 'NotAllowedError') { stats.refused++; set('armed'); return false; } throw err; }
    },
    stop() { wanted = false; gen++; closeMic(); set('off'); },
  };
}

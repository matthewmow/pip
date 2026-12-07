// wake.js — "Hey Pip Pip", heard on this device.
//
// Keyword spotting runs entirely in the browser: sherpa-onnx compiled to WebAssembly with a small
// English model (public/wake/, built by .github/workflows/build-wake-word.yml). No audio leaves
// the device until the wake phrase is heard; then the app's normal push-to-talk path takes over.
// The same microphone stream drives sound reactions (a startle at a loud bang).
//
//   const wake = createWake({ onWake(keyword), onBang(), onState(state) });
//   await wake.start();   // asks for the mic the first time; loads the model (~10 MB, cached)
//   wake.pause();         // release the mic (while Pip listens to you or talks)
//   wake.resume();        // listen for the wake phrase again
//   wake.stop();
//   wake.state            // 'off' | 'loading' | 'listening' | 'paused' | 'error'

const BASE = '/wake/';
const RATE = 16000;

// Wake phrases as BPE tokens for the GigaSpeech KWS model (tools/wake/tokens.py makes them; a test
// checks every token is in the model's vocabulary). The model often hears "pip" as "pep" or "pit",
// and a fast "pip pip" as one word, so a few spellings share each label. "Hey Pip" on its own wakes
// Pip too. Tested with 43 synthetic clips across 16 voices: about 70% caught (best on lower voices),
// with "Hip hip hooray" and "Hey Pippen" the only near-misses out of 36 other phrases.
export const KEYWORDS = [
  ...['▁HE Y ▁PI P', '▁HE Y ▁P E P', '▁HE Y ▁PI T', '▁HI ▁PI P'].map(t => `${t} @HEY_PIP`),
  ...['▁PI P ▁PI P', '▁P E P ▁P E P', '▁PI P ▁P E P', '▁P E P ▁PI P', '▁PI T ▁PI P', '▁PI P ▁PI T'].map(t => `${t} @PIP_PIP`),
].join('\n');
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

export function createWake({ onWake = () => {}, onBang = () => {}, onState = () => {}, keywords = KEYWORDS, threshold = KEYWORD_THRESHOLD } = {}) {
  let spotter = null, media = null, ctx = null, node = null, src = null;
  let needsTap = false;
  let state = 'off', wanted = false, lastWake = 0, lastBang = 0, avg = 0;
  const set = s => { if (s !== state) { state = s; onState(s); } };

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
    const heard = spotter.feed(downsample(new Float32Array(raw), ctx.sampleRate));
    if (heard.length && Date.now() - lastWake > 1500) { lastWake = Date.now(); onWake(heard[0]); }
  }

  async function openMic() {
    media = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    const AC = window.AudioContext || window.webkitAudioContext;
    try { ctx = new AC({ sampleRate: RATE }); } catch { ctx = new AC(); }
    if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
    src = ctx.createMediaStreamSource(media);
    node = ctx.createScriptProcessor(4096, 1, 1);
    node.onaudioprocess = onAudio;
    src.connect(node);
    node.connect(ctx.destination); // ScriptProcessor only runs when connected; it outputs silence
  }
  function closeMic() {
    try { node?.disconnect(); src?.disconnect(); } catch { /* already gone */ }
    media?.getTracks().forEach(t => t.stop());
    ctx?.close().catch(() => {});
    node = src = media = ctx = null;
  }

  return {
    get state() { return state; },
    async start() {
      wanted = true;
      if (state === 'listening') return true;
      set('loading');
      try {
        await ensureSpotter();
        if (!wanted) { set('off'); return false; }
        if (media && !media.getTracks().every(t => t.readyState === 'live')) closeMic(); // iOS can end a held stream
        if (!media) await openMic();
        else { media.getTracks().forEach(t => { t.enabled = true; }); await ctx?.resume().catch(() => {}); }
        spotter.reset();
        set('listening');
        return true;
      } catch (err) {
        console.error('wake word failed:', err);
        closeMic();
        set('error');
        throw err;
      }
    },
    // Free the mic (Pip is listening through speech recognition, or talking) without unloading the model.
    // Soft pause (default) keeps the permission-granted stream open but silent, so resuming never asks for
    // the mic again (iOS re-prompts on every getUserMedia). { release: true } frees it for speech recognition.
    pause({ release = false } = {}) {
      if (state !== 'listening' && state !== 'loading' && !(release && state === 'paused')) return;
      if (release) closeMic();
      else { media?.getTracks().forEach(t => { t.enabled = false; }); ctx?.suspend().catch(() => {}); }
      set('paused');
    },
    // Resuming without a tap can be refused; stay paused so the next tap retries instead of dying in 'error'.
    async resume() {
      if (!wanted || state !== 'paused') return false;
      try { return await this.start(); }
      catch (err) { if (err?.name === 'NotAllowedError' || err?.name === 'NotFoundError') { set('paused'); needsTap = true; } throw err; }
    },
    get needsTap() { return needsTap; },
    clearNeedsTap() { needsTap = false; },
    stop() { wanted = false; closeMic(); set('off'); },
  };
}

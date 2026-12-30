// voice.js — speech in and out behind one small API, no dependencies.
// Speech-to-text uses the Web Speech API (Chrome, Edge, Safari; not Firefox).
// Text-to-speech uses Pip's hosted voice from the Worker (/api/tts, the same voice on every
// device) when it's configured, and the browser's own speechSynthesis voices otherwise or
// whenever the hosted voice fails.

const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
const synth = globalThis.speechSynthesis;

export const canListen = !!Recognition;
export const LISTEN_STOP_GRACE_MS = 2000;
export const canSpeak = !!synth && typeof SpeechSynthesisUtterance !== 'undefined';

// ---------- listening ----------
// listen({ onInterim(text), onFinal(text), onEnd(), onError(code) }) starts the mic and
// returns { stop() }. stop() ends listening and delivers whatever was heard via onFinal.
// continuous: true for push-to-talk (we stop it on release); false after the wake word, so it
// stops by itself when the person pauses.
// onReady() fires once the microphone is actually capturing (audiostart), which on an iPhone can be
// a second after start(): anything said before it is lost, so the app shows the listening face then.
export function listen({ onInterim = () => {}, onFinal = () => {}, onEnd = () => {}, onError = () => {}, onReady = () => {}, lang, continuous = true } = {}) {
  if (!canListen) { onError('unsupported'); onEnd(); return { stop() {} }; }
  const rec = new Recognition();
  rec.lang = lang || navigator.language || 'en-US';
  rec.interimResults = true;
  rec.continuous = continuous;
  rec.maxAlternatives = 1;

  let finalText = '', interimText = '', done = false, ready = false;
  const nowReady = () => { if (!ready && !done) { ready = true; onReady(); } };
  rec.onaudiostart = nowReady;
  // A browser without audiostart: the service starting is the next best sign.
  rec.onstart = () => setTimeout(nowReady, 400);
  rec.onresult = ev => {
    interimText = '';
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      const r = ev.results[i];
      if (r.isFinal) finalText += r[0].transcript;
      else interimText += r[0].transcript;
    }
    onInterim((finalText + interimText).trim());
  };
  rec.onerror = ev => { if (ev.error !== 'aborted' && ev.error !== 'no-speech') onError(ev.error); };
  const end = () => {
    if (done) return;
    done = true;
    const text = (finalText + ' ' + interimText).trim();
    if (text) onFinal(text);
    onEnd();
  };
  rec.onend = end;
  try { rec.start(); } catch (err) { onError(err.name || 'start-failed'); done = true; onEnd(); }
  return {
    stop() {
      try { rec.stop(); } catch { /* already stopped */ }
      // Safari now and then never fires onend, which would hold the mic (and the wake word) forever.
      setTimeout(() => { if (!done) { try { rec.abort(); } catch { /* gone */ } end(); } }, LISTEN_STOP_GRACE_MS);
    },
  };
}

// ---------- audio routing (iOS) ----------
// Safari picks the device's audio route from the page's "audio session". Opening a microphone puts
// the page into play-and-record, where output goes to the earpiece instead of the speaker — quiet or
// silent — and it stays that way for a moment after the mic closes, so Pip's voice disappears. There
// is no web API to force the speaker while recording, so the app says which mode it's in and we put
// playback back on the speaker as soon as the mic is free. Safari 16.4+; a no-op everywhere else.
//
// Order matters: 'record' before opening a mic, 'play' only once nothing is capturing (setting
// 'playback' while a microphone track is live ends that track).
// Declaring 'playback' is also what makes iOS treat Pip as media rather than an incidental beep, so
// the phone's silent switch doesn't mute it. It only takes effect as the session is set up, though,
// so it is declared when sound actually starts, not hopefully in advance.
//
// 'playback' while a microphone track is live would end that track, so app.js registers a way to
// ask whether anything is recording and that always wins.
let recording = () => false;
export function setRecordingCheck(fn) { recording = fn; }
export function audioMode(mode) {
  const s = globalThis.navigator?.audioSession;
  if (!s) return false;
  if (mode === 'play' && recording()) { note('mode-refused', { want: mode }); return false; }
  const want = mode === 'record' ? 'play-and-record' : 'playback';
  try { if (s.type !== want) { s.type = want; note('mode', { want }); } return true; } catch { note('mode-failed', { want }); return false; } // older value set
}

// ---------- sound trace ----------
// What the audio did, step by step, so a silent reply on the phone can be explained afterwards
// (voice.takeTrace() from the browser console). Small and in memory only.
const trace = [];
function note(what, extra) {
  trace.push({ ms: Date.now() % 1e6, what, ctx: actx?.state || 'none', session: globalThis.navigator?.audioSession?.type || 'none', ...extra });
  if (trace.length > 60) trace.shift();
}
export function takeTrace() { return trace.splice(0); }

// ---------- speaking ----------
let voices = [];
function loadVoices() { voices = canSpeak ? synth.getVoices() : []; }
if (canSpeak) { loadVoices(); synth.addEventListener?.('voiceschanged', loadVoices); }

export function listVoices() {
  loadVoices();
  return voices.map(v => ({ name: v.name, lang: v.lang, local: v.localService, isDefault: v.default }));
}

// Voices that sound bright and friendly, best first. Edge's "Online (Natural)" voices
// lead; the rest cover Chrome, macOS/iOS and Android.
const UPBEAT = [/\bAva\b.*natural/i, /\bEmma\b.*natural/i, /\bJenny\b.*natural/i, /\bAria\b.*natural/i,
  /natural/i, /neural/i, /google us english/i, /samantha/i, /\bava\b/i, /google/i];

// Pick a stored voice by name, else the brightest available voice in the page language, else the default.
function pickVoice(name) {
  loadVoices();
  if (name) { const v = voices.find(v => v.name === name); if (v) return v; }
  const lang = (navigator.language || 'en').slice(0, 2);
  const same = voices.filter(v => v.lang?.toLowerCase().startsWith(lang));
  for (const re of UPBEAT) { const v = same.find(v => re.test(v.name)); if (v) return v; }
  return same.find(v => v.default) || same[0] || null;
}

// ---------- hosted voice ----------
// setHostedVoice({ voice: 'luna', headers: () => ({...}) }) turns it on; setHostedVoice(null) off.
// After a 429 (daily limit) or 503 (off on the server) it rests for 10 minutes, using browser voices.
const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
let hosted = null, hostedRestUntil = 0, lastError = '', lastEngine = '';
let actx = null, analyser = null, levelBuf = null, playing = 0;

// Why Pip might be silent, in one short line for the Test button in settings. Guessing at this
// from the outside wasted a lot of time; the browser knows, so let it say.
export function soundCheck() {
  const s = globalThis.navigator?.audioSession;
  return {
    hosted: hostedActive(), canSpeak, voices: voices.length, ctx: actx?.state || 'none',
    session: s ? s.type : 'none', resting: hostedRestUntil > Date.now(), lastError, engine: lastEngine,
  };
}
// Forget the last attempt, so the Test button reports this try and not an old one.
export function clearSoundCheck() { lastError = ''; lastEngine = ''; }

export function setHostedVoice(cfg) { hosted = cfg?.voice ? { url: '/api/tts', ...cfg } : null; }
export const hostedActive = () => !!(hosted && AC && Date.now() >= hostedRestUntil);

function audioCtx() {
  if (!actx && AC) {
    actx = new AC();
    analyser = actx.createAnalyser();
    analyser.fftSize = 512;
    levelBuf = new Float32Array(analyser.fftSize);
    analyser.connect(actx.destination);
  }
  return actx;
}

// Loudness (0..1) of the hosted voice right now, or null when it isn't playing. Feed it to
// face.setMouthSource() so the mouth opens with the words.
export function level() {
  if (!analyser || !playing) return null;
  analyser.getFloatTimeDomainData(levelBuf);
  let sum = 0;
  for (const v of levelBuf) sum += v * v;
  return Math.min(1, Math.sqrt(sum / levelBuf.length) * 5);
}

// Settle within ms or reject, so a request or an audio resume that never answers can't leave Pip
// stuck mid-reply: the caller falls back to a browser voice instead.
export function within(promise, ms, what = 'timeout') {
  let t;
  return Promise.race([promise, new Promise((_, reject) => { t = setTimeout(() => reject(new Error(what)), ms); })])
    .finally(() => clearTimeout(t));
}
export const CLIP_TIMEOUT_MS = 10000, RESUME_TIMEOUT_MS = 1500;

function fetchClip(text, voiceName) {
  const ctl = globalThis.AbortController ? new AbortController() : null;
  return within(loadClip(text, voiceName, ctl?.signal), CLIP_TIMEOUT_MS, 'tts timeout')
    .catch(err => { ctl?.abort(); if (err.message === 'tts timeout') lastError = err.message; throw err; });
}

async function loadClip(text, voiceName, signal) {
  const res = await fetch(hosted.url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(hosted.headers?.() || {}) },
    body: JSON.stringify({ text, voice: voiceName }),
    signal,
  });
  if (!res.ok) {
    if (res.status === 429 || res.status === 503) hostedRestUntil = Date.now() + 10 * 60 * 1000;
    const detail = (await res.json().catch(() => null))?.detail;
    lastError = `tts HTTP ${res.status}${detail ? `: ${detail}` : ''}`;
    note('clip-http', { status: res.status });
    throw new Error(lastError);
  }
  const bytes = await res.arrayBuffer();
  const c = audioCtx();
  return await new Promise((resolve, reject) => {
    const p = c.decodeAudioData(bytes, resolve, reject); // callback form for older Safari
    p?.then?.(resolve, reject);
  });
}

// Play one decoded clip. Calls started() when it begins, done() exactly once when it ends,
// is stopped, or a safety timeout passes. Returns stop().
// rate speeds the clip up (and lifts its pitch a touch, which suits a little robot).
function playClip(buffer, started, done, rate = 1) {
  const c = audioCtx();
  if (c.state !== 'running') { lastError = `audio ${c.state}`; throw new Error('audio locked'); } // needs a tap first; caller falls back
  const src = c.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.value = rate;
  src.connect(analyser);
  let ended = false;
  const finish = why => { if (ended) return; ended = true; playing = Math.max(0, playing - 1); clearTimeout(safety); note('clip-end', { why, peak }); done(); };
  const safety = setTimeout(() => finish('safety'), buffer.duration / rate * 1000 + 3000);
  src.onended = () => finish('ended');
  playing++;
  src.start();
  // Loudness actually reaching the analyser: zero means the clip "played" but nothing came out of the graph.
  let peak = 0;
  const probe = setInterval(() => { if (ended) return clearInterval(probe); peak = Math.max(peak, Math.round((level() || 0) * 100)); }, 100);
  note('clip-play', { secs: Math.round(buffer.duration * 10) / 10 });
  lastEngine = 'hosted';
  started();
  return () => { try { src.stop(); } catch { /* already stopped */ } finish('stopped'); };
}

// iOS and some desktop browsers only allow sound that starts inside a user gesture.
// Call this from a tap/keypress so later replies (which arrive after a fetch) can play.
let unlocked = false;
export function unlock() {
  const c = audioCtx();
  note('unlock');
  if (c) {
    c.resume?.().catch?.(() => {});
    const src = c.createBufferSource(); // a silent blip inside the gesture unlocks iOS audio
    src.buffer = c.createBuffer(1, 1, 22050);
    src.connect(c.destination);
    src.start(0);
  }
  if (!canSpeak || unlocked) return;
  unlocked = true;
  const u = new SpeechSynthesisUtterance('');
  u.volume = 0;
  synth.speak(u);
}

// Whatever is speaking now (a say() call or a speaker), so stopSpeaking() can end it.
let current = null;
// True from the moment a reply's voice is set up until its last word ends, including the gaps where
// audio is still on its way and between sentences. Nothing should take the mic while this is true:
// face.speaking alone is false in those gaps, and the follow-up window used to cut replies off there.
export const active = () => current !== null;
export function stopSpeaking() {
  const c = current; current = null;
  if (canSpeak) synth.cancel();
  c?.finish();
}

// Speak one utterance without cancelling anything. done() fires exactly once: on finish,
// error, cancel, or a safety timeout (Chrome sometimes drops onend).
function utter(text, { voice, rate, pitch }, started, done) {
  const u = new SpeechSynthesisUtterance(text);
  const v = pickVoice(voice);
  if (v) { u.voice = v; u.lang = v.lang; }
  u.rate = rate; u.pitch = pitch;

  let ended = false, safety = null;
  const finish = () => { if (ended) return; ended = true; clearTimeout(safety); done(); };
  u.onstart = () => {
    note('device-start');
    lastEngine = 'device';
    started();
    // ~170 words a minute at rate 1, plus slack.
    const words = text.trim().split(/\s+/).length;
    safety = setTimeout(finish, (words / (2.8 * rate)) * 1000 + 4000);
  };
  u.onend = finish;
  u.onerror = ev => { lastError = `speech ${ev?.error || 'error'}`; note('device-error', { err: ev?.error }); finish(); };
  note('device-say');
  synth.speak(u);
  // If speech never starts (blocked, no voices), don't leave the face hanging.
  setTimeout(() => { if (!ended && !synth.speaking && !synth.pending) { note('device-never-started'); finish(); } }, 2500);
  return finish;
}

// Defaults lean upbeat: a touch quicker and brighter than normal speech.
const DEFAULTS = { rate: 1.1, pitch: 1.25 };

// say(text, { voice, rate, pitch, hostedVoice, engine, onStart, onEnd }) speaks the text,
// interrupting anything already speaking. onEnd always fires exactly once.
// engine: 'device' forces the browser's own voices; hostedVoice overrides the hosted speaker.
// Long lines (a finished mad lib) go sentence by sentence: the first starts sooner, and each stays
// under the hosted voice's per-request cap (600 characters) instead of failing over to a device voice.
export function say(text, { onStart = () => {}, onEnd = () => {}, ...opts } = {}) {
  if (!text) { onEnd(); return; }
  const sp = createSpeaker({ onStart, onEnd, ...opts });
  speechPieces(text).forEach(p => sp.push(p));
  sp.end();
}
export function speechPieces(text) {
  const sp = sentenceSplitter();
  return [...sp.feed(String(text) + ' '), sp.flush()].filter(s => s.trim());
}

// Break a piece longer than max at a comma, else a space, so no one request is too long.
export const PIECE_MAX = 400;
export function chunkText(text, max = PIECE_MAX) {
  const out = [];
  let s = String(text).trim();
  while (s.length > max) {
    let cut = s.lastIndexOf(', ', max);
    if (cut < max / 3) cut = s.lastIndexOf(' ', max);
    if (cut < max / 3) cut = max;
    out.push(s.slice(0, cut + 1).trim());
    s = s.slice(cut + 1).trim();
  }
  if (s) out.push(s);
  return out;
}

// A speaker for a reply that arrives in pieces: push() sentences as they come and they play
// back to back; end() when no more are coming. onStart fires whenever speech starts (again),
// onPause when it runs out of sentences before end() (e.g. waiting on a web search), and
// onEnd once the last one finishes (or stop() / stopSpeaking() cuts it off).
//
// With the hosted voice on, each sentence's audio is requested as soon as it's pushed, so the
// next one is usually ready while the current one plays. A sentence whose audio fails is
// spoken with a browser voice instead.
export function createSpeaker({ onStart = () => {}, onPause = () => {}, onEnd = () => {}, hostedVoice, engine, ...opts } = {}) {
  const o = { ...DEFAULTS, ...opts };
  const queue = [];
  let busy = false, closed = false, finished = false, started = false, stopAudio = null;
  const useHosted = () => engine !== 'device' && hostedActive();
  const hv = () => hostedVoice || hosted?.voice;
  // The personality's speaking rate also speeds up the hosted voice, kept within a natural range.
  const hostedRate = Math.min(1.2, Math.max(.9, Number(o.rate) || 1));

  const finishAll = () => {
    if (finished) return;
    finished = true; queue.length = 0;
    const s = stopAudio; stopAudio = null; s?.();
    if (current === me) current = null;
    onEnd();
  };
  const begin = () => { if (!started) { started = true; onStart(); } };
  const browserSay = text => { if (canSpeak) utter(text, o, begin, next); else next(); };
  const next = () => {
    stopAudio = null;
    if (finished) return;
    const item = queue.shift();
    if (item === undefined) {
      busy = false;
      if (closed) finishAll(); else if (started) { started = false; onPause(); }
      return;
    }
    busy = true;
    if (!item.clip) return browserSay(item.text);
    item.clip.then(async buffer => {
      if (finished) return;
      note('clip-ready');
      // iOS suspends the context between gestures, and again when a microphone comes and goes.
      const c = audioCtx();
      // On iOS, resume() outside a gesture can stay pending forever; give up quickly and let
      // playClip throw, so this sentence falls back to a browser voice instead of hanging.
      if (c && c.state !== 'running') await within(c.resume(), RESUME_TIMEOUT_MS, 'resume timeout').catch(() => {});
      if (finished) return;
      try { stopAudio = playClip(buffer, begin, next, hostedRate); }
      catch { note('clip-locked'); browserSay(item.text); }
    }, err => {
      if (finished) return;
      note('clip-failed', { err: err.message });
      lastError = err.message;
      console.warn('hosted voice failed, using browser voice:', err.message);
      browserSay(item.text);
    });
  };
  const me = { finish: finishAll }; // what stopSpeaking() calls

  if (!canSpeak && !useHosted()) return { push() {}, end: onEnd, stop: onEnd };
  note('speaker', { hosted: useHosted() });
  audioMode('play'); // about to make noise: claim the session now, so iOS routes it as media
  stopSpeaking();
  current = me;
  return {
    push(text) {
      if (finished || !text?.trim()) return;
      for (const piece of chunkText(text)) {
        const item = { text: piece };
        if (useHosted()) { item.clip = fetchClip(item.text, hv()); item.clip.catch(() => {}); }
        queue.push(item);
      }
      if (!busy) next();
    },
    end() { closed = true; if (!busy && !queue.length) finishAll(); },
    stop() { if (current === me) { current = null; if (canSpeak) synth.cancel(); } finishAll(); },
  };
}

// Split text that is still arriving into finished sentences. feed() returns the sentences
// completed so far; flush() returns whatever is left at the end.
export function sentenceSplitter() {
  let buf = '', first = true;
  // A sentence ends at . ! ? or … (plus closing quotes/brackets) followed by a space.
  // Short fragments ("Oh!") are joined to the next sentence so speech doesn't stutter.
  const END = /[.!?…]+["')\]]*\s+/g;
  return {
    feed(text) {
      buf += text;
      const out = [];
      let m, last = 0;
      END.lastIndex = 0;
      // To start talking sooner, the very first piece may end at a comma, dash or colon once it's
      // a couple of words long ("Ooh, good question," then the rest): the hosted voice makes a clip
      // per piece, so a short first piece means the first word is heard sooner (Dec 29: was 24
      // characters, which let most first sentences through whole and added about a second).
      if (first) {
        const m1 = /^[^.!?…]{8,}?[,;:—–]\s+/.exec(buf);
        if (m1 && !END.test(m1[0])) { out.push(m1[0]); last = m1[0].length; first = false; }
        END.lastIndex = 0;
      }
      END.lastIndex = last;
      while ((m = END.exec(buf))) {
        const piece = buf.slice(last, m.index + m[0].length);
        if (piece.trim().length >= 12) { out.push(piece); last = m.index + m[0].length; first = false; }
      }
      buf = buf.slice(last);
      return out;
    },
    flush() { const rest = buf; buf = ''; return rest; },
  };
}

// voice.js — browser speech in and out, no dependencies and no server calls.
// Speech-to-text uses the Web Speech API (Chrome, Edge, Safari; not Firefox).
// Text-to-speech uses speechSynthesis (all modern browsers).
// Both sit behind this small API so better providers can be swapped in via the Worker later.

const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
const synth = globalThis.speechSynthesis;

export const canListen = !!Recognition;
export const canSpeak = !!synth && typeof SpeechSynthesisUtterance !== 'undefined';

// ---------- listening ----------
// listen({ onInterim(text), onFinal(text), onEnd(), onError(code) }) starts the mic and
// returns { stop() }. stop() ends listening and delivers whatever was heard via onFinal.
export function listen({ onInterim = () => {}, onFinal = () => {}, onEnd = () => {}, onError = () => {}, lang } = {}) {
  if (!canListen) { onError('unsupported'); onEnd(); return { stop() {} }; }
  const rec = new Recognition();
  rec.lang = lang || navigator.language || 'en-US';
  rec.interimResults = true;
  rec.continuous = true;          // keep going while the button is held; we stop it on release
  rec.maxAlternatives = 1;

  let finalText = '', interimText = '', done = false;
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
  rec.onend = () => {
    if (done) return;
    done = true;
    const text = (finalText + ' ' + interimText).trim();
    if (text) onFinal(text);
    onEnd();
  };
  try { rec.start(); } catch (err) { onError(err.name || 'start-failed'); done = true; onEnd(); }
  return { stop() { try { rec.stop(); } catch { /* already stopped */ } } };
}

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

// iOS and some desktop browsers only allow speech that starts inside a user gesture.
// Call this from a tap/keypress so later replies (which arrive after a fetch) can play.
let unlocked = false;
export function unlock() {
  if (!canSpeak || unlocked) return;
  unlocked = true;
  const u = new SpeechSynthesisUtterance('');
  u.volume = 0;
  synth.speak(u);
}

// Whatever is speaking now (a say() call or a speaker), so stopSpeaking() can end it.
let current = null;
export function stopSpeaking() {
  if (!canSpeak) return;
  const c = current; current = null;
  synth.cancel();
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
    started();
    // ~170 words a minute at rate 1, plus slack.
    const words = text.trim().split(/\s+/).length;
    safety = setTimeout(finish, (words / (2.8 * rate)) * 1000 + 4000);
  };
  u.onend = finish;
  u.onerror = finish;
  synth.speak(u);
  // If speech never starts (blocked, no voices), don't leave the face hanging.
  setTimeout(() => { if (!ended && !synth.speaking && !synth.pending) finish(); }, 2500);
  return finish;
}

// Defaults lean upbeat: a touch quicker and brighter than normal speech.
const DEFAULTS = { rate: 1.1, pitch: 1.25 };

// say(text, { voice, rate, pitch, onStart, onEnd }) speaks the text, interrupting anything
// already speaking. onEnd always fires exactly once.
export function say(text, { onStart = () => {}, onEnd = () => {}, ...opts } = {}) {
  if (!canSpeak || !text) { onEnd(); return; }
  stopSpeaking();
  const me = {};
  me.finish = utter(text, { ...DEFAULTS, ...opts }, onStart, () => { if (current === me) current = null; onEnd(); });
  current = me;
}

// A speaker for a reply that arrives in pieces: push() sentences as they come and they play
// back to back; end() when no more are coming. onStart fires whenever speech starts (again),
// onPause when it runs out of sentences before end() (e.g. waiting on a web search), and
// onEnd once the last one finishes (or stop() / stopSpeaking() cuts it off).
export function createSpeaker({ onStart = () => {}, onPause = () => {}, onEnd = () => {}, ...opts } = {}) {
  const o = { ...DEFAULTS, ...opts };
  const queue = [];
  let busy = false, closed = false, finished = false, started = false, cutCurrent = null;

  const finishAll = () => {
    if (finished) return;
    finished = true; queue.length = 0;
    if (current === me) current = null;
    onEnd();
  };
  const next = () => {
    if (finished) return;
    const text = queue.shift();
    if (text === undefined) {
      busy = false; cutCurrent = null;
      if (closed) finishAll(); else if (started) { started = false; onPause(); }
      return;
    }
    busy = true;
    cutCurrent = utter(text, o, () => { if (!started) { started = true; onStart(); } }, next);
  };
  const me = { finish: finishAll }; // what stopSpeaking() calls

  if (!canSpeak) return { push() {}, end: onEnd, stop: onEnd };
  stopSpeaking();
  current = me;
  return {
    push(text) {
      if (finished || !text?.trim()) return;
      queue.push(text.trim());
      if (!busy) next();
    },
    end() { closed = true; if (!busy && !queue.length) finishAll(); },
    stop() { if (current === me) { current = null; synth.cancel(); } cutCurrent = null; finishAll(); },
  };
}

// Split text that is still arriving into finished sentences. feed() returns the sentences
// completed so far; flush() returns whatever is left at the end.
export function sentenceSplitter() {
  let buf = '';
  // A sentence ends at . ! ? or … (plus closing quotes/brackets) followed by a space.
  // Short fragments ("Oh!") are joined to the next sentence so speech doesn't stutter.
  const END = /[.!?…]+["')\]]*\s+/g;
  return {
    feed(text) {
      buf += text;
      const out = [];
      let m, last = 0;
      END.lastIndex = 0;
      while ((m = END.exec(buf))) {
        const piece = buf.slice(last, m.index + m[0].length);
        if (piece.trim().length >= 12) { out.push(piece); last = m.index + m[0].length; }
      }
      buf = buf.slice(last);
      return out;
    },
    flush() { const rest = buf; buf = ''; return rest; },
  };
}

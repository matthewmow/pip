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

let current = null;
export function stopSpeaking() {
  if (!canSpeak) return;
  const c = current; current = null;
  synth.cancel();
  c?.finish();
}

// say(text, { voice, rate, pitch, onStart, onEnd }) speaks the text. onEnd always fires
// exactly once: on finish, error, cancel, or a safety timeout (Chrome sometimes drops onend).
// Defaults lean upbeat: a touch quicker and brighter than normal speech.
export function say(text, { voice, rate = 1.1, pitch = 1.25, onStart = () => {}, onEnd = () => {} } = {}) {
  if (!canSpeak || !text) { onEnd(); return; }
  stopSpeaking();

  const u = new SpeechSynthesisUtterance(text);
  const v = pickVoice(voice);
  if (v) { u.voice = v; u.lang = v.lang; }
  u.rate = rate; u.pitch = pitch;

  let ended = false, safety = null;
  const finish = () => {
    if (ended) return;
    ended = true; clearTimeout(safety);
    if (current?.u === u) current = null;
    onEnd();
  };
  current = { u, finish };
  u.onstart = () => {
    onStart();
    // ~170 words a minute at rate 1, plus slack. Short replies only, so this rarely matters.
    const words = text.trim().split(/\s+/).length;
    safety = setTimeout(finish, (words / (2.8 * rate)) * 1000 + 4000);
  };
  u.onend = finish;
  u.onerror = finish;
  synth.speak(u);
  // If speech never starts (blocked, no voices), don't leave the face hanging.
  setTimeout(() => { if (!ended && !synth.speaking && !synth.pending) finish(); }, 2500);
}

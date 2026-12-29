// app.js — wires the face to the chat box and the Worker's /api/chat.
import { barTucked, easeToward } from './layout.js';
import { createFace, EMOTIONS, COLORS } from './face.js';
import * as voice from './voice.js';
import { createLife } from './personality.js';
import { createReminders, enablePush, disablePush, pushState, pushSupported } from './reminders.js';
import { createWake, wakeSupported } from './wake.js';
import { createSounds } from './sounds.js';
import { createTicTacToe } from './games.js';
import { createWordGames } from './wordgames.js';
import { isTestBuild, buildLabel } from './channel.js';
import { cameraSupported, openCamera, snap, closeCamera } from './camera.js';
import { MOMENTS, dueMoments, markFired } from './moments.js';
import { createMeditation } from './meditation.js';
import { HOLIDAYS, outfitFor, chooseOutfit, msToCountdown } from './holidays.js';
import { SONGS, parseScore } from './songs.js';
import { createBody, createLink } from './stand.js';
// import { createSenses, sensesSupported, needsMotionPermission } from './senses.js'; // motion senses are off, see below

const $ = id => document.getElementById(id);
const bottom = $('bottom'), caption = $('caption'), tray = $('tray');

// ---------- settings ----------
// Synced settings live in the Worker's database so every device gets the same Pip; this
// browser keeps a copy so the page starts right away. Device-only: the access token and
// which of this device's own voices to fall back to (rf_voice).
const store = {
  get(k) { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
  set(k, v) { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch { /* storage unavailable */ } },
};
// synced key -> local key. Local '' means "default" (absent on the server).
const SYNCED = { personality: 'rf_persona', color: 'rf_color', speak: 'rf_speak', voice: 'rf_voicemode', onboarded: 'rf_onboarded', nudges: 'rf_nudges', brain: 'rf_brain', sounds: 'rf_sounds' };
// Home or work: chosen per device. The Worker keeps memory, reminders and some settings per profile.
const profile = () => (store.get('rf_profile') === 'work' ? 'work' : 'home');
// Busy (headphones, quiet) and privacy (mic off, asleep) are per device too.
let dnd = store.get('rf_busy') === 'on', priv = store.get('rf_private') === 'on';
let cameraOn = false; // from the moment a photo is wanted until it's sent or cancelled (see lookWithCamera)
let med = null, medPending = false; // guided meditation (see startMeditation)
const meditating = () => medPending || !!med?.active;
let stopSong = null, songPending = false; // a song playing (see playSong)
const singing = () => songPending || !!stopSong;
let gameOn = false, videoOn = false, wx = null; // a game or video on screen; the weather outside
let synced = false;            // true once the server's settings have loaded
let account = { mode: 'open', email: null, owner: true, name: '' };
let notInvited = false;

// Landscape on a phone is a desk display: when idle, the typing row tucks away and the face gets
// the full height. Portrait is left exactly as it was (see layout.js).
const landscapePhone = matchMedia('(orientation: landscape) and (max-height: 520px)');
let insetNow = null, insetAt = 0;
function bottomInset() {
  const full = bottom.offsetHeight * 0.9;
  if (!landscapePhone.matches) { insetNow = null; return full; }
  const now = performance.now();
  const target = bottom.classList.contains('tucked') ? 0 : full; // tucked: the caption floats over the face
  insetNow = insetNow === null ? target : easeToward(insetNow, target, now - insetAt);
  insetAt = now;
  return insetNow;
}
// Video in landscape: the video takes the left half and Pip the right (see .video in styles.css).
const videoSplit = () => videoOn && landscapePhone.matches;
let sideNow = 0, sideAt = 0;
function sideInset() {
  const now = performance.now();
  const target = videoSplit() ? innerWidth / 2 : 0;
  sideNow = easeToward(sideNow, target, now - sideAt);
  sideAt = now;
  return { left: sideNow < .5 ? 0 : sideNow, right: 0 }; // exactly 0 when idle, so portrait is untouched
}
const testBuild = isTestBuild(location.hostname);
const face = createFace($('face'), {
  bottomInset, sideInset, outline: testBuild,
  onChange: name => paintChips(name),
  color: store.get('rf_color'),
});
window.face = face; // handy for poking at it from the browser console
face.setMouthSource(voice.level); // with the hosted voice, the mouth follows the words
// Claiming the media session would end a live microphone track, so voice.js checks here first.
voice.setRecordingCheck(() => !!mic || wake.state === 'listening' || wake.state === 'loading');

// ---------- sound effects ----------
// Synthesized in the browser (sounds.js). Off with the setting, in busy and privacy modes, and
// during quiet hours unless someone's just been playing with Pip.
let lastTouch = 0;
const sfx = createSounds({
  onPlay: () => voice.audioMode('play'), // iOS: claim the media session as the sound starts
  allowed: () => store.get('rf_sounds') !== 'off' && !dnd && !priv && document.visibilityState === 'visible' &&
    (Date.now() - lastTouch < 120000 || (new Date().getHours() >= 7 && new Date().getHours() < 22)),
});
window.sfx = sfx;
// The face doesn't know about sound; hook its building blocks so every behaviour gets sound for free.
{
  const hook = (name, after) => { const orig = face[name]; face[name] = (...a) => { const r = orig(...a); try { after(...a); } catch { /* never break the face for a sound */ } return r; }; };
  let music = null, buzz = null, gumTimer = null;
  const stopMusic = () => { music?.(); music = null; };
  hook('fx', n => sfx.play({ hiccup: 'hiccup', sneeze: 'sneeze', jolt: 'boing', shiver: 'brr' }[n]));
  hook('gum', () => { clearTimeout(gumTimer); gumTimer = setTimeout(() => sfx.play('pop'), 2600 * 0.85); });
  hook('wink', () => sfx.play('ting'));
  hook('flipPage', () => sfx.play('page'));
  hook('gesture', kind => { if (kind === 'swat') setTimeout(() => sfx.play('swat'), 350); });
  hook('pose', name => {
    if (name === 'yawn') sfx.play('yawn');
    // Pip's own dance groove, but never under a song (two tunes at once).
    if (name === 'dance' && !singing()) music ??= sfx.loop('dance'); else stopMusic();
  });
  hook('prop', (name, on = true) => { if (name === 'partyhat' && on) sfx.play('horn'); });
  hook('fly', on => { if (on) buzz ??= sfx.loop('buzz'); else { buzz?.(); buzz = null; } });
  hook('hide', amount => { if (amount === 0) sfx.play('peek'); });
  hook('reset', () => { stopMusic(); buzz?.(); buzz = null; clearTimeout(gumTimer); });
}
addEventListener('pointerdown', () => sfx.unlock(), { capture: true });
addEventListener('keydown', () => sfx.unlock(), { capture: true });

// ---------- the stand ----------
// Pip's body (stand.js). Only with the setting on, and only while the phone is sideways: that's how
// it sits on the stand, so picking it up lets go of the body with nothing to switch off.
const standWanted = () => store.get('rf_stand') === 'on' && account.owner && !notInvited && landscapePhone.matches && document.visibilityState === 'visible';
const STAND_NOTES = {
  off: 'Turn your phone sideways, the way it sits on the stand, to connect.', connecting: 'Connecting…',
  waiting: 'The stand is offline. Check its power and Wi-Fi.', online: 'Connected.',
  unset: 'No stand is set up yet: see stand/README.md.',
};
const standLink = createLink({
  ticket: async () => { const r = await fetch('/api/stand', { headers: authHeaders() }); if (!r.ok) throw new Error(`stand ${r.status}`); return r.json(); },
  onState: s => { paintStand(); if (s === 'online') body.resend(); },
});
const body = createBody({
  send: frames => standLink.send(frames),
  allowed: () => !mic && !dnd && !priv && !cameraOn, // still while listening, in a photo, or when asked for quiet
});
function paintStand() { $('standNote').textContent = STAND_NOTES[standLink.state]; $('standTest').disabled = standLink.state !== 'online'; }
function updateStand() {
  const on = standWanted();
  if (!on && standLink.state === 'online') body.centre();
  standLink.want(on);
}
{
  const hook = (name, after) => { const orig = face[name]; face[name] = (...a) => { const r = orig(...a); try { after(...a); } catch { /* never break the face for the body */ } return r; }; };
  hook('set', n => body.mood(n)); hook('setBase', n => body.mood(n));
  hook('fx', n => body.gesture(n)); hook('gesture', k => body.gesture(k));
  hook('pose', n => body.pose(n)); hook('reset', () => body.reset());
}
landscapePhone.addEventListener('change', updateStand);
document.addEventListener('visibilitychange', updateStand);
$('standTest').onclick = () => body.wiggle();

// Pip's life between conversations (idle behaviours, boredom, naps). ?life=fast speeds it up 10x for testing.
const lifeSpeed = /[?&]life=fast\b/.test(location.search) ? 10 : 1;
const life = createLife(face, {
  speed: lifeSpeed,
  isBusy: () => busy || !!mic || talking() || cameraOn || meditating() || singing() || pendingWake || !!ringing || focusing || dnd || priv || gameOn || videoOn || !$('settings').classList.contains('hidden'),
  weather: () => wx,
});
window.life = life; // life.perform('dance') from the console

// Any tap, typing or talking: Pip stops what it's doing (waking up if needed) and remembers
// what it was up to, so Claude can mention it ("You woke me up!").
let heldActivity = null, pendingWake = false;
function touch() {
  lastTouch = Date.now();
  if (priv) { showCaption('Shh, privacy mode. Tap the eye button up top to wake me.'); return false; }
  const a = life.recentActivity();
  if (a) heldActivity = a;
  if (pendingWake) firstWake();
  return life.interact();
}

// The page accents (buttons, focus rings) follow the eye colour.
function applyColor(name) {
  if (!face.setColor(name)) return;
  document.documentElement.style.setProperty('--glow', `rgb(${COLORS[name].join(',')})`);
}
applyColor(face.color);

// Personalities and voices come from the Worker so they live in one place.
let personas = [], defaultPersona = 'playful';
let tts = { on: false, speakers: [], defaultSpeaker: 'luna' };
const persona = () => personas.find(p => p.id === store.get('rf_persona')) || personas.find(p => p.id === defaultPersona);

// Pip's hosted voice unless this device was set to its own voices (or the server has none).
function configureVoice() {
  const mode = store.get('rf_voicemode'); // '', 'device', 'aura:<speaker>'
  if (!tts.on || mode === 'device') return voice.setHostedVoice(null);
  const speaker = mode.startsWith('aura:') && tts.speakers.includes(mode.slice(5)) ? mode.slice(5) : tts.defaultSpeaker;
  voice.setHostedVoice({ voice: speaker, headers: authHeaders });
}

let settingsReadyDone;
const settingsReady = new Promise(r => { settingsReadyDone = r; });
setTimeout(() => settingsReadyDone(), 4000); // never wait forever
fetch('/api/health').then(r => r.json()).then(d => {
  $('build').textContent = buildLabel(d.version, d.built); // the build this screen loaded, until it reloads
  personas = Array.isArray(d.personalities) ? d.personalities : [];
  defaultPersona = d.defaultPersonality || defaultPersona;
  $('memoryLink').hidden = !d.memory;
  $('diaryLink').hidden = !d.memory;
  $('journalLink').hidden = !d.memory;
  tts = { on: !!d.tts, speakers: Array.isArray(d.speakers) ? d.speakers : [], defaultSpeaker: d.defaultSpeaker || 'luna' };
  account.mode = d.auth || account.mode;
  configureVoice();
  return loadSyncedSettings();
}).catch(() => { /* settings just won't offer personalities */ }).finally(() => settingsReadyDone());

// Pull settings from the Worker and apply them. Silent on failure: the local copy still works.
async function loadSyncedSettings() {
  try {
    const res = await fetch('/api/settings', { headers: authHeaders() });
    if (res.status === 403) {
      const d = await res.json().catch(() => ({}));
      if (d.error === 'not_invited') return showNotInvited(d.email);
    }
    if (!res.ok) return;
    const d = await res.json();
    account = { mode: d.user?.mode || account.mode, email: d.user?.email || null, owner: d.user?.owner !== false, name: d.user?.name || '' };
    showTestTools(); updateStand();
    if (d.profile && d.profile !== profile()) return; // the mode changed while this was loading
    // Someone else signed in on this browser: start fresh rather than carry over the last person's chat.
    const who = account.email || 'owner';
    if (store.get('rf_user') && store.get('rf_user') !== who) { history = []; store.set('rf_onboarded', ''); }
    store.set('rf_user', who);
    if (!d.synced) return;
    synced = true;
    for (const [key, local] of Object.entries(SYNCED)) {
      const v = d.settings?.[key] || '';
      store.set(local, key === 'speak' && v === 'on' ? '' : v);
    }
    applyColor(store.get('rf_color') || 'cyan');
    configureVoice();
  } catch { /* offline or signed out: keep the local copy */ }
}

// Signed in, but the owner hasn't invited this email yet: say so, and keep Pip quiet.
function showNotInvited(email) {
  notInvited = true;
  showTestTools();
  $('chat').classList.add('locked');
  life.stop();
  face.set('curious');
  showCaption(`Hi! I'm Pip. You're signed in as ${email || 'someone new'}, but we haven't been introduced. Ask the person who set me up to invite you, then reload.`, false, true);
}

// Push this device's copy of the synced settings to the Worker. Returns true if it stuck.
async function saveSyncedSettings() {
  const settings = {};
  for (const [key, local] of Object.entries(SYNCED)) settings[key] = store.get(local) || null;
  try {
    const res = await fetch('/api/settings', { method: 'PUT', headers: authHeaders(), body: JSON.stringify({ settings }) });
    return res.ok;
  } catch { return false; }
}

// ---------- conversation ----------
const MAX_TURNS = 20;           // messages kept and sent as context
let history = [];               // [{role:'user'|'assistant', content:'...'}]
let busy = false, idleTimer = null, speakTimer = null, captionTimer = null;

function showCaption(text, isErr = false, sticky = false) {
  clearTimeout(captionTimer);
  caption.textContent = text;
  caption.classList.toggle('err', isErr);
  caption.classList.add('show');
  if (!sticky) captionTimer = setTimeout(() => caption.classList.remove('show'), Math.max(5000, text.length * 90));
}

// Without a voice, "talk" for roughly as long as the line would take to say.
function fakeSpeak(text) {
  clearTimeout(speakTimer);
  const words = text.trim().split(/\s+/).length;
  face.speak(true);
  speakTimer = setTimeout(() => face.speak(false), Math.min(12000, Math.max(1000, words * 300)));
}

const voiceOn = () => (voice.canSpeak || voice.hostedActive()) && store.get('rf_speak') !== 'off' && !dnd && !priv;

// Pip is talking, or about to: a reply's voice is set up and its audio may still be on the way.
const talking = () => face.speaking || voice.active();

function hush() {
  clearTimeout(speakTimer);
  voice.stopSpeaking();
  face.speak(false);
}

function settleLater() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { if (!busy && !life.running && !life.asleep) face.set('neutral'); }, 15000);
}

// ---------- conversations (what memory groups messages by) ----------
// A conversation ends after 10 quiet minutes, on "Clear conversation", or when the page closes.
// Ending one asks the Worker to summarize it into long-term memory.
const CONVERSATION_IDLE_MS = 10 * 60 * 1000;
let conversationId = null, lastActivity = 0;
const authHeaders = () => ({ 'content-type': 'application/json', 'x-access-token': store.get('rf_token'), 'x-pip-profile': profile() });
const timezone = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return 'UTC'; } })();

// The conversation survives a reload (an automatic update, or the iPhone reopening the app).
const session = {
  get(k) { try { return JSON.parse(sessionStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
};
{
  const saved = session.get('rf_conv');
  if (saved && Date.now() - saved.lastActivity < CONVERSATION_IDLE_MS && saved.profile === profile()) {
    ({ id: conversationId, history, lastActivity } = saved);
  }
}
const keepConversation = () => session.set('rf_conv', conversationId ? { id: conversationId, history, lastActivity, profile: profile() } : null);
addEventListener('pagehide', keepConversation);

function endConversation() {
  if (!conversationId) return;
  const id = conversationId;
  conversationId = null;
  history = [];
  session.set('rf_conv', null);
  fetch('/api/memory/end', { method: 'POST', headers: authHeaders(), body: JSON.stringify({ conversationId: id }), keepalive: true })
    .catch(() => { /* the Worker summarizes stale conversations later anyway */ });
}
function currentConversation() {
  if (conversationId && Date.now() - lastActivity > CONVERSATION_IDLE_MS) endConversation();
  conversationId ??= crypto.randomUUID();
  lastActivity = Date.now();
  return conversationId;
}
// Closing or reloading the page no longer ends the conversation: it carries on if Pip is reopened
// within 10 minutes, and the Worker summarizes it into memory once it goes quiet.

// ---------- reminders, timers and nudges ----------
// The Worker stores them; this screen rings them on time (wave, a sign above the face, and a
// spoken line), counts timers down on the sign, and checks in so the cron skips the phone push.
let ringing = null, ringTimer = null, focusing = false, countdownShown = false;
const ringQueue = [], ringbar = $('ringbar');
const reminders = createReminders({ headers: authHeaders, onRing: r => queueRing(r) });
window.reminders = reminders; // for poking from the console

function queueRing(r) { ringQueue.push(r); maybeRing(); }
function maybeRing() {
  if (ringing || busy || mic || pendingWake || !ringQueue.length) return;
  const r = ringQueue.shift();
  ringing = r;
  const quiet = dnd || priv; // busy or private: show it, but don't wave or speak
  if (!priv) life.interact();
  hush();
  const isTimer = r.kind === 'timer';
  const title = isTimer ? (r.focus ? 'Break time!' : "Time's up!") : r.text;
  const line = isTimer ? (r.focus ? 'Break time! Nice focus session.' : `Time's up! ${r.text}.`) : `Hey! Reminder: ${r.text}.`;
  focusing = false; face.prop('headphones', dnd); countdownShown = false;
  face.sign(title);
  if (!quiet) { startAlarm(); face.set(isTimer ? 'happy' : 'surprised'); life.perform(isTimer && r.focus ? 'celebrate' : 'wave'); }
  $('ringText').textContent = isTimer ? `${title} (${r.text})` : `Reminder: ${r.text}`;
  $('ringSnooze').hidden = isTimer;
  ringbar.hidden = false;
  showCaption(line);
  // Say it after the first bell.
  setTimeout(() => {
    if (ringing !== r) return;
    if (voiceOn()) voice.say(line, { voice: store.get('rf_voice'), ...persona()?.voice, onStart: () => face.speak(true), onEnd: () => face.speak(false) });
    else if (!quiet) fakeSpeak(line);
  }, quiet ? 0 : 1700);
  ringTimer = setTimeout(() => closeRing(), 5 * 60 * 1000); // left alone: put the sign away after 5 minutes
}
// The alarm sound rings even with sound effects off (you asked for it), every 6 seconds for up to
// a minute or until Done / Snooze. Busy and privacy modes keep it silent.
let alarmTimer = null;
function startAlarm() {
  let rings = 0;
  const ring = () => {
    if (!ringing || dnd || priv || rings++ >= 10) return;
    sfx.playAlways('alarm');
    alarmTimer = setTimeout(ring, 6000);
  };
  clearTimeout(alarmTimer);
  ring();
}
function closeRing() {
  clearTimeout(alarmTimer);
  clearTimeout(ringTimer);
  ringbar.hidden = true;
  face.sign(null);
  ringing = null;
  setTimeout(maybeRing, 800);
}
$('ringDone').onclick = () => { if (ringing) reminders.done(ringing.id); closeRing(); };
$('ringSnooze').onclick = () => { if (ringing) { reminders.snooze(ringing.id, 10); showCaption('Okay, ten more minutes.'); } closeRing(); };

// Timers count down on the sign; a focus session puts Pip's headphones on and keeps it quiet.
const mmss = ms => { const t = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
// A sign Claude holds up ("You 3 · Pip 1") stays up for a few seconds, then the countdown (if any) returns.
let signUntil = 0;
function holdSign(text, ms = 8000) { face.sign(text); signUntil = Date.now() + ms; }
setInterval(() => {
  maybeRing();
  if (dnd || focusing) face.prop('headphones', true); // keep them on even after a little performance
  if (ringing) return;
  const holding = Date.now() < signUntil;
  if (!holding && signUntil) { signUntil = 0; if (!countdownShown) face.sign(null); }
  const t = reminders.list.filter(r => r.kind === 'timer' && !r.firedAt && r.dueAt > reminders.now()).sort((a, b) => a.dueAt - b.dueAt)[0];
  if (t) {
    if (!holding) face.sign(`${mmss(t.dueAt - reminders.now())} · ${t.text}`);
    countdownShown = true;
    if (t.focus && !focusing) { focusing = true; life.stop(); face.prop('headphones', true); }
  } else if (countdownShown) {
    countdownShown = false; if (!holding) face.sign(null);
    if (focusing) { focusing = false; face.prop('headphones', dnd); }
  }
}, 1000);

const NUDGES = ['Quick stretch break? Reach for the ceiling!', 'Hey, how about a sip of water?', 'Stand up and shake it out for a second!',
  'Eyes off the screen for twenty seconds. Look at something far away!', 'Roll those shoulders. You\'ve been at it a while!'];
setInterval(() => {
  if (store.get('rf_nudges') !== 'on' || document.visibilityState !== 'visible' || busy || mic || ringing || focusing || pendingWake || dnd || priv) return;
  const d = new Date(), h = d.getHours();
  if (d.getDay() === 0 || d.getDay() === 6 || h < 9 || h >= 18) return;
  if (Date.now() - (Number(store.get('rf_lastnudge')) || 0) < 75 * 60000) return;
  store.set('rf_lastnudge', String(Date.now()));
  const line = NUDGES[Math.floor(Math.random() * NUDGES.length)];
  life.interact(); life.perform('wave'); showCaption(line);
  if (voiceOn()) voice.say(line, { voice: store.get('rf_voice'), ...persona()?.voice, onStart: () => face.speak(true), onEnd: () => face.speak(false) });
}, 60000);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => { /* notifications just won't work */ });

// Read newline-delimited JSON events from a streamed response.
async function* ndjson(body) {
  const reader = body.getReader(), dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (value) buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (line) yield JSON.parse(line);
    }
    if (done) return;
  }
}

const LOOKUP_LINES = ['Let me check.', 'One sec, let me look that up.', 'Good question, checking now.', 'Hang on, looking it up.'];

// Send a message and play the reply as it streams in: the face changes as soon as the
// emotion arrives, the caption fills in word by word, and each finished sentence is
// spoken while the rest is still on its way.
async function send(text, { image = null, journalRange = null } = {}) {
  if (busy || priv || !text.trim()) return;
  if (!image && !journalRange && ttt.active && ttt.handleText(text)) { touch(); return; } // a move, rematch or quit: no need to ask Claude
  if (!image && !journalRange && wg.active && wg.handleText(text)) { touch(); return; } // a letter, a mad-libs word or quit
  wg.beforeSend(text);
  touch();
  followUp = null;
  const activity = heldActivity; heldActivity = null;
  busy = true; $('sendBtn').disabled = true;
  clearTimeout(idleTimer);
  const convId = currentConversation();
  convTurns[convId] = (convTurns[convId] || 0) + 1; // for the long-chat "tea break?" nudge
  history.push({ role: 'user', content: text.trim() });
  history = history.slice(-MAX_TURNS);
  face.set('thinking');

  const speaking = voiceOn(), splitter = voice.sentenceSplitter();
  let speaker = null, said = '', voiced = false;
  voice.takeTrace(); // start this reply's sound trace fresh (sendDiag reports it)
  const sentAt = Date.now(), via = lastViaVoice ? 'voice' : 'typed';
  const speak = sentence => {
    if (!speaking || !sentence?.trim()) return;
    speaker ??= voice.createSpeaker({
      voice: store.get('rf_voice'),
      ...persona()?.voice, // rate and pitch to suit the personality
      onStart: () => { voiced = true; face.speak(true); },
      onPause: () => face.speak(false), // quiet while a search runs
      onEnd: () => { face.speak(false); settleLater(); sendDiag({ via, ms: Date.now() - sentAt, voiced, said: said.slice(0, 50) }); },
    });
    speaker.push(sentence);
  };

  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        stream: true, messages: history, image: image || undefined, journalRange: journalRange || undefined, turns: convTurns[convId], personality: persona()?.id, conversationId: convId, timezone,
        activity, clock: face.clockOn || undefined, outfit: face.wearing || undefined, wordgame: wg.state(), onboarding: store.get('rf_onboarded') === 'started', brain: store.get('rf_brain') || undefined,
      }),
    });
    if (res.status === 401) {
      const data = await res.json().catch(() => ({}));
      history.pop();
      face.set('grumpy');
      showCaption(data.signIn ? 'Your sign-in ran out. Reload the page to sign in again.' : 'I need the access token first. Tap ⚙ to add it.', true);
      return;
    }
    if (res.status === 429) {
      const data = await res.json().catch(() => ({}));
      history.pop();
      face.set('sleepy');
      showCaption(data.message || "I need a rest. Let's talk again tomorrow!");
      return;
    }
    if (res.status === 403) { history.pop(); showNotInvited(account.email); return; }
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || `HTTP ${res.status}`);
    }

    let reply = null, searched = false;
    for await (const ev of ndjson(res.body)) {
      if (ev.t === 'searching') {
        // Searches take a few seconds: say so out loud, and show what's being looked up.
        face.set('thinking');
        showCaption(ev.query ? `Looking up “${ev.query}”…` : 'Looking that up…');
        if (!searched) speak(LOOKUP_LINES[Math.floor(Math.random() * LOOKUP_LINES.length)]);
        searched = true;
      } else if (ev.t === 'emotion' && EMOTIONS.includes(ev.emotion)) face.set(ev.emotion);
      else if (ev.t === 'say') { said += ev.text; showCaption(said); splitter.feed(ev.text).forEach(speak); }
      else if (ev.t === 'done') reply = ev;
      else if (ev.t === 'error') throw new Error(ev.error);
    }
    if (!reply) throw new Error('The reply ended early.');

    speak(said.trim() ? splitter.flush() : reply.say); // nothing streamed? say the final line whole
    speaker?.end();
    history.push({ role: 'assistant', content: reply.say });
    face.set(EMOTIONS.includes(reply.emotion) ? reply.emotion : 'neutral');
    // Listen for their answer, if they were talking to me and the conversation isn't over.
    if (lastViaVoice && reply.expectReply !== false && followUpOn() && wakeOn) followUp = { expect: reply.expectReply === true, at: Date.now() };
    if (reply.camera && cameraSupported() && !priv && !dnd) { cameraOn = true; followUp = null; afterTalking(() => { if (cameraOn) lookWithCamera(); }); } // Pip asked to see (unless cancelled meanwhile)
    if (reply.quietMinutes) afterTalking(() => quietFor(reply.quietMinutes)); // "shh": busy mode that ends by itself
    if (reply.toss) showToss(reply.toss, reply.tossResult);
    if (reply.journalSaved) holdSign('📓 Saved to your journal', 3000);
    if (reply.journalLook) afterTalking(() => send('Go ahead.', { journalRange: reply.journalLook })); // the entries come with this one
    if (reply.meditate && !priv && !dnd) { medPending = true; followUp = null; afterTalking(() => startMeditation(reply.meditate)); }
    if (reply.look) face.look(reply.look.x, reply.look.y, 1500);
    if (reply.act) life.perform(reply.act);
    // Holidays: an outfit asked for (or "none"), and a celebration puts its holiday's outfit on too.
    if (reply.outfit) wearOutfit(reply.outfit === 'none' ? null : reply.outfit);
    else if (HOLIDAYS[reply.act]) wearOutfit(HOLIDAYS[reply.act].outfit);
    if (HOLIDAYS[reply.act]?.sound) sfx.play(HOLIDAYS[reply.act].sound);
    if (reply.song && SONGS[reply.song] && !priv && !dnd) { songPending = true; followUp = null; afterTalking(() => playSong(reply.song)); }
    if (reply.act === 'goodnight') { followUp = null; afterTalking(() => { if (!busy && !mic) { life.sleepNow(); face.prop('cap'); } }); }
    if (reply.sign) holdSign(reply.sign);
    if (reply.game === 'tictactoe') setTimeout(() => ttt.start(), 600);
    if (reply.wordgame) setTimeout(() => wg.apply(reply.wordgame), 500);
    if (reply.video) showVideo(reply.video);
    if (reply.videoMissing) setTimeout(() => quickLine("Hmm, that video won't play here. Want me to find another?"), 2500);
    if (reply.stopVideo) closeVideo();
    if (reply.clock) applyClock(reply.clock);
    if (reply.restyle) restyle(reply.restyle);
    if (reply.reminders?.length || reply.cancelled?.length) reminders.add(reply.reminders, reply.cancelled);
    if (reply.onboarded && store.get('rf_onboarded') !== 'done') { store.set('rf_onboarded', 'done'); saveSyncedSettings(); }
    showCaption(reply.say);
    if (!speaking) fakeSpeak(reply.say);
  } catch (err) {
    console.error('chat failed:', err);
    speaker?.stop();
    history.pop();
    face.set('sad');
    // With Access on, an expired sign-in shows up as a failed fetch (a redirect to the login page).
    const hint = account.mode === 'access' && err instanceof TypeError ? ' If you were away a while, reload to sign in again.' : '';
    showCaption(`I couldn't reach my brain just now. Try again?${hint}`, true);
  } finally {
    busy = false; $('sendBtn').disabled = false;
    settleLater();
    setTimeout(maybeRing, 1500); // a reminder that came due mid-reply rings once Pip is done talking
  }
}

// ---------- moments: the time, the weather, the screen turning, Wi-Fi (no Claude calls) ----------
// moments.js says what's due (top of the hour, lunch, quitting time, Friday, Monday, midnight,
// Valentine's, a windy day); Pip plays it only when free and awake, at most one per check.
const convTurns = {};
// wakeOk: true for things worth waking a napping Pip for (the New Year's countdown).
const freeForMoment = (wakeOk = false) => !priv && !dnd && document.visibilityState === 'visible' && !busy && !mic && !talking() && !cameraOn && !meditating() && !singing() && !countingDown &&
  !gameOn && !videoOn && !ringing && !pendingWake && sheet.classList.contains('hidden') && (wakeOk || !life.asleep);
let fired = (() => { try { return JSON.parse(store.get('rf_moments') || '{}'); } catch { return {}; } })();
// ---------- songs: carols and Happy Birthday, played on the device ----------
// Claude picks one (express "song"); it starts once Pip stops talking. The mouth opens on each note,
// Pip dances (or sways, for a slow one), and the sign shows the title. No mic while it plays (singing()
// is in wakeWanted); a tap anywhere stops it.
function playSong(id) {
  const s = SONGS[id];
  if (!s || priv || dnd || stopSong) { songPending = false; return; }
  songPending = true; // keeps singing() true while the face is set up, so no dance music starts
  life.stop(); hush(); stopMusic(); sfx.stopAll(); followUp = null; touch();
  face.set('happy'); face.pose(s.mood === 'sway' ? 'cozy' : 'dance'); face.think('music');
  if (s.kind === 'christmas') face.burst('snow', 8000);
  holdSign(`♪ ${s.title} ♪`, 600000);
  let shut = null;
  stopSong = sfx.song(parseScore(s.score), {
    bpm: s.bpm,
    onNote: (f, sec) => {
      songPending = false;
      clearTimeout(shut);
      face.mouthOpen(f ? .45 + Math.random() * .4 : 0);
      if (f) shut = setTimeout(() => face.mouthOpen(.12), Math.min(400, sec * 700));
    },
    onEnd: finished => {
      clearTimeout(shut); stopSong = null;
      face.mouthOpen(null); face.pose(null); face.think(null);
      holdSign(finished ? (s.kind === 'birthday' ? 'Happy birthday!' : '♪ The end! ♪') : null, finished ? 3000 : 0);
      if (finished) { face.play([{ name: 'happy', dur: 2 }]); if (s.kind === 'birthday') face.burst('confetti', 6000); }
      heldActivity = `playing "${s.title}" on your speaker${finished ? '' : ' (they stopped it)'}`;
      touch(); settleLater();
    },
  });
}
function endSong() { songPending = false; stopSong?.(); }
window.playSong = playSong; // playSong('jinglebells') from the console
addEventListener('pointerdown', ev => { if (!stopSong) return; ev.stopPropagation(); ev.preventDefault(); endSong(); }, { capture: true });

// ---------- holidays: outfits and the New Year's countdown ----------
// Pip only wears a hat when asked (express "outfit") or when celebrating a holiday (a holiday act); it
// stays on until that holiday's season ends (or the end of the day outside one). Stored per device.
const OUTFIT_KEY = 'rf_outfit';
const outfitChoice = () => { try { return JSON.parse(store.get(OUTFIT_KEY) || 'null'); } catch { return null; } };
function applyOutfit() { face.outfit(outfitFor(new Date(), outfitChoice())); }
function wearOutfit(name) { store.set(OUTFIT_KEY, JSON.stringify(chooseOutfit(new Date(), name))); applyOutfit(); }
applyOutfit();
window.wearOutfit = wearOutfit; // wearOutfit('santa') from the console

// Ten seconds before midnight on Dec 31: a countdown on the sign, then confetti. Scheduled from the
// 20-second moments check, so it only happens if Pip is open then.
let countdownTimer = null, countingDown = false;
function scheduleNewYear() {
  const ms = msToCountdown(new Date(), 25000);
  if (ms !== null && !countdownTimer) countdownTimer = setTimeout(newYearCountdown, ms);
}
async function newYearCountdown() {
  countdownTimer = null;
  if (!freeForMoment(true)) return;
  countingDown = true; touch(); life.interact(); face.set('happy');
  for (let n = 10; n >= 1; n--) {
    if (!countingDown) return;
    holdSign(String(n), 1500); sfx.play(n <= 3 ? 'ding' : 'ting'); face.fx(n <= 3 ? 'jolt' : 'nod');
    await new Promise(r => setTimeout(r, 1000));
  }
  countingDown = false;
  applyOutfit(); sfx.play('tada'); life.perform('newyear'); face.burst('confetti', 10000);
  holdSign('Happy New Year!', 8000);
}
window.newYearCountdown = newYearCountdown; // try it from the console

function checkMoments() {
  applyOutfit(); // drops a hat once its season is over
  // scheduleNewYear(); // off (Dec 9): no holiday surprises unless asked; newYearCountdown() still works
  if (!freeForMoment()) return;
  const now = new Date(), id = dueMoments(now, fired, { weather: wx })[0];
  if (!id) return;
  fired = markFired(fired, id, now);
  store.set('rf_moments', JSON.stringify(fired));
  const m = MOMENTS[id];
  if (m.sound) sfx.play(m.sound);
  if (id === 'chime') { if (face.clockOn) face.look(0, -.8, 1200); return; } // just the chime, and a glance at the clock
  life.perform(id);
  if (m.sign) holdSign(m.sign, 4000);
}
setTimeout(() => setInterval(checkMoments, 20000), 15000); // not in the first seconds after opening

// The screen turned between portrait and landscape: the eyes spin.
let lastSpin = 0;
matchMedia('(orientation: landscape)').addEventListener('change', () => {
  if (!freeForMoment() || Date.now() - lastSpin < 20000) return;
  lastSpin = Date.now();
  life.perform('spin');
  holdSign('Whoa, the world turned!', 2500);
});

// Wi-Fi gone and back: Pip's brain lives in the cloud, so it notices.
let offlineSince = 0;
addEventListener('offline', () => {
  offlineSince = Date.now();
  if (priv || dnd) return;
  face.play([{ name: 'curious', dur: 3 }]);
  holdSign('Lost my brain…', 600000); // stays up until the connection comes back
});
addEventListener('online', () => {
  const was = offlineSince; offlineSince = 0;
  if (!was) return;
  holdSign(null, 0);
  if (priv || dnd || Date.now() - was < 3000) return;
  face.play([{ name: 'surprised', dur: .4 }, { name: 'happy', dur: 2 }]);
  holdSign("I'm back!", 2500);
});

// "Shh": busy mode for a while, then back on its own (survives a reload through rf_quiet_until).
function quietFor(minutes) {
  setBusy(true);
  store.set('rf_quiet_until', String(Date.now() + minutes * 60000));
  showCaption(`Shh. Quiet for ${minutes} minute${minutes === 1 ? '' : 's'}.`);
}
setInterval(() => {
  const until = Number(store.get('rf_quiet_until')) || 0;
  if (until && Date.now() > until && dnd) setBusy(false);
}, 20000);

// A coin flip or a die roll Claude announced: animate it, then hold up the result.
function showToss(kind, result) {
  life.perform(kind === 'coin' ? 'flip' : 'roll');
  if (result != null) setTimeout(() => holdSign(kind === 'coin' ? `🪙 ${String(result)[0].toUpperCase()}${String(result).slice(1)}!` : `🎲 ${result}`, 4000), 1100);
}

// ---------- guided meditation ----------
// Claude writes the script ("meditate"); Pip dims into the breathing 'meditate' pose, chimes, reads each
// step slowly with quiet pauses, and chimes again at the end. No mic while it runs (meditating() is in
// wakeWanted); a tap anywhere stops it.
med = createMeditation({
  speak: text => new Promise(done => {
    showCaption(text);
    if (!voiceOn()) return setTimeout(done, text.split(/\s+/).length * 450 + 500);
    // rate .9 also lowers the hosted voice's pitch (it's played slower): deeper and calmer. Matt likes it (Dec 7); keep it.
    voice.say(text, { voice: store.get('rf_voice'), ...persona()?.voice, rate: .9, pitch: 1.05, onStart: () => face.speak(true), onEnd: () => { face.speak(false); done(); } });
  }),
  onEnd: completed => {
    clearInterval(medTimer); $('medi').hidden = true;
    face.pose(null); face.set(completed ? 'happy' : 'neutral');
    sfx.play('chime');
    showCaption(completed ? 'Welcome back. Nice work.' : 'Okay, we can stop there.');
    heldActivity = `leading a ${medMinutes}-minute guided meditation${completed ? '' : ' (they stopped early)'}`;
    touch(); settleLater();
  },
});
let medTimer = null, medMinutes = 0;
function startMeditation(plan) {
  medPending = false;
  if (priv || dnd || !plan?.steps?.length) return;
  medMinutes = plan.minutes;
  life.stop(); hush(); followUp = null;
  face.set('neutral'); face.pose('meditate');
  sfx.play('chime');
  const chip = $('medi'), tick = () => { const s = med.secondsLeft(); chip.textContent = `🧘 ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} · tap to stop`; };
  med.start(plan); tick(); chip.hidden = false;
  clearInterval(medTimer); medTimer = setInterval(tick, 1000);
}
function stopMeditation() { medPending = false; if (med?.active) { hush(); med.stop(); } }
// A tap anywhere ends it (and does nothing else: no boop, no hold-to-talk).
addEventListener('pointerdown', ev => { if (!med?.active) return; ev.stopPropagation(); ev.preventDefault(); stopMeditation(); }, { capture: true });

// ---------- camera: "what am I holding?" (first step of M8) ----------
// Claude sets "camera" (or you tap the camera button): once Pip has finished talking, the front camera
// opens with a camera-on light and a 3-2-1 countdown, takes one photo, and closes again. The photo goes
// with one message and is never kept. The wake word is paused the whole time (cameraOn is in wakeWanted),
// so the camera never opens while a microphone is live.
const camBox = $('camera'), camVideo = $('camVideo');
let camStream = null, camRun = 0;
const sleep = ms => new Promise(r => setTimeout(r, ms));
function afterTalking(fn, tries = 0) {
  if ((talking() || busy) && tries < 100) setTimeout(() => afterTalking(fn, tries + 1), 300); else fn();
}
async function lookWithCamera({ text = 'Here it is.', tapped = false } = {}) {
  if (priv || dnd || !cameraSupported()) { endCamera(); return; }
  const run = ++camRun;
  cameraOn = true; followUp = null;
  wake.pause(); hush(); touch();
  closeCamera(camStream, camVideo); camStream = null;
  camBox.classList.remove('hidden');
  $('camTap').hidden = true; $('camCount').textContent = '';
  $('camNote').textContent = 'Hold it up so I can see it!';
  face.set('curious');
  try { camStream = await openCamera(camVideo); }
  catch (err) {
    if (run !== camRun) return;
    console.warn('camera failed:', err?.name, err?.message);
    if (err?.name === 'NotAllowedError' && !tapped) {
      // iOS may want a tap before it opens the camera: offer one (the tap is the gesture it needs).
      $('camNote').textContent = 'Tap the button so I can open my camera.';
      $('camTap').hidden = false;
      $('camTap').onclick = () => lookWithCamera({ text, tapped: true });
      return;
    }
    endCamera();
    face.set('sad');
    showCaption(err?.name === 'NotAllowedError' ? 'I need permission to use the camera. You can allow it in the browser settings.' : 'I couldn\'t open my camera just now.', true);
    return;
  }
  if (run !== camRun) return;
  for (const n of [3, 2, 1]) {
    $('camCount').textContent = n;
    sfx.play('ting');
    await sleep(850);
    if (run !== camRun) return; // closed or restarted mid-countdown
  }
  $('camCount').textContent = '';
  const photo = snap(camVideo);
  const view = camVideo.parentElement;
  view.classList.remove('flash'); void view.offsetWidth; view.classList.add('flash');
  sfx.play('pop');
  await sleep(350);
  if (run !== camRun) return;
  endCamera();
  send(text, { image: photo });
}
function endCamera() {
  camRun++;
  closeCamera(camStream, camVideo); camStream = null;
  camBox.classList.add('hidden');
  cameraOn = false;
}
$('camClose').onclick = () => { endCamera(); face.set('neutral'); showCaption('Okay, camera off.'); };
$('camBtn').hidden = !cameraSupported();
$('camBtn').onclick = () => { voice.unlock(); if (!busy && !mic) lookWithCamera({ text: 'Look at this! What do you see?', tapped: true }); };

// Device test pass: after each spoken reply, send what the audio did to the Worker log
// (`npm run tail`), so a silent reply on the phone can be explained without a console.
// Turn off with localStorage rf_diag = 'off'.
function sendDiag(info) {
  if (store.get('rf_diag') === 'off') return;
  const body = { ...info, wake: wake.state, mic: !!mic, vis: document.visibilityState, check: voice.soundCheck(), trace: voice.takeTrace() };
  fetch('/api/diag', { method: 'POST', headers: authHeaders(), body: JSON.stringify(body), keepalive: true }).catch(() => {});
}

$('chat').addEventListener('submit', ev => {
  ev.preventDefault();
  const input = $('msg'), text = input.value;
  input.value = '';
  voice.unlock(); // this tap is the user gesture that lets the reply be spoken
  hush();
  lastViaVoice = false; // typed: don't suddenly start listening afterwards
  send(text);
});

// ---------- games, videos, weather and the morning hello (M11) ----------
// Pip says a short line (spoken if speaking is on) without asking Claude.
function quickLine(line, act) {
  showCaption(line);
  if (act) life.perform(act);
  if (voiceOn()) voice.say(line, { voice: store.get('rf_voice'), ...persona()?.voice, onStart: () => face.speak(true), onEnd: () => face.speak(false) });
  else fakeSpeak(line);
}
const ttt = createTicTacToe({
  face,
  say: (line, act) => { quickLine(line, act); armForGame(); },
  sign: text => holdSign(text, 6000),
  onChange: on => { gameOn = ttt.active || wg.active; if (on) { life.stop(); hush(); } },
  onEnd: ({ result, score }) => { heldActivity = `playing tic-tac-toe with them (${result}; ${score})`; },
});
window.ttt = ttt;
const wg = createWordGames({
  face,
  say: (line, act) => { quickLine(line, act); armForGame(); },
  sign: text => holdSign(text, 6000),
  ask: text => send(text),
  onChange: on => { gameOn = ttt.active || wg.active; if (on) { life.stop(); hush(); } },
  onEnd: ({ title, result }) => { heldActivity = `playing ${title} with them (${result})`; },
});
window.wg = wg;

// YouTube on screen: the video sits up top and Pip peeks over the bottom edge.
const videoBox = $('video');
function showVideo({ id, title }) {
  if (!/^[\w-]{11}$/.test(id || '')) return;
  life.stop();
  videoOn = true;
  $('videoTitle').textContent = title || 'Video';
  $('videoFrame').src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&playsinline=1&rel=0&modestbranding=1`;
  videoBox.hidden = false;
  face.hide(videoSplit() ? 0 : .62); face.set('happy');
}
function closeVideo() {
  if (!videoOn) return;
  videoOn = false;
  $('videoFrame').src = 'about:blank';
  videoBox.hidden = true;
  face.hide(0);
}
$('videoClose').onclick = () => closeVideo();
window.showVideo = showVideo; window.closeVideo = closeVideo; // for trying it from the console, like window.ttt
setInterval(() => {
  if (!videoOn) return;
  if (videoSplit()) { // landscape: Pip sits beside the video, watching it now and then looking back at you
    face.hide(0);
    if (!face.speaking) face.look(Math.random() < .12 ? 0 : -.75, 0, 1500);
  } else if (!face.speaking) face.hide(.62); // portrait: stay peeking even after a little performance
}, 1000);

// The weather outside (Open-Meteo via the Worker): rain or snow falls past the face, and Pip
// dresses for it now and then (the "weather" behaviour in personality.js).
async function loadWeather() {
  try {
    const res = await fetch('/api/weather', { headers: authHeaders() });
    if (!res.ok) return;
    wx = (await res.json()).weather || null;
    face.sky(wx && ['rain', 'storm'].includes(wx.kind) ? 'rain' : wx?.kind === 'snow' ? 'snow' : null);
  } catch { /* offline */ }
}
setInterval(loadWeather, 30 * 60 * 1000);

// Morning hello: the first time this device opens Pip each day (5am to 1pm), Pip greets you.
const MORNING_NOTE = '(Morning hello: this is the first time they have opened you today. Greet them, mention the weather in a few words, and share one fun fact or something to look forward to.)';
function maybeMorningHello() {
  const now = new Date(), today = now.toLocaleDateString('en-CA');
  if (store.get('rf_morning') === today || now.getHours() < 5 || now.getHours() >= 13) return false;
  if (priv || dnd || notInvited || store.get('rf_onboarded') !== 'done') return false;
  store.set('rf_morning', today);
  setTimeout(() => { if (!busy && !mic && !priv && !dnd) send(MORNING_NOTE); }, 2500);
  return true;
}

// ---------- home / work, busy and privacy ----------
const busyBtn = $('busyBtn'), privBtn = $('privBtn');
function paintModes() {
  $('modeBadge').hidden = profile() !== 'work';
  busyBtn.setAttribute('aria-pressed', String(dnd));
  privBtn.setAttribute('aria-pressed', String(priv));
  $('chat').classList.toggle('locked', priv || notInvited);
  $('msg').placeholder = priv ? 'Privacy mode: tap the eye to wake Pip' : dnd ? 'Busy mode: I\'ll answer quietly' : 'Say something…';
}

// Switch this device between home and work: a fresh conversation, that profile's settings,
// memory and reminders. (Busy and privacy carry over.)
async function setProfile(p) {
  p = p === 'work' ? 'work' : 'home';
  if (p === profile()) return;
  endConversation(); history = []; hush();
  store.set('rf_profile', p === 'work' ? 'work' : '');
  paintModes();
  await loadSyncedSettings();
  reminders.refresh();
  if (!sheet.classList.contains('hidden')) fillSheet();
  if (!priv) {
    life.interact();
    face.play([{ name: 'surprised', dur: .4 }, { name: 'happy', dur: 1 }]);
    showCaption(p === 'work' ? 'Work mode! Home stuff stays at home.' : 'Home mode. Good to be back!');
  }
}

function setBusy(on) {
  dnd = !!on;
  if (!dnd) store.set('rf_quiet_until', ''); // turning busy off by hand ends a timed "shh" too
  store.set('rf_busy', dnd ? 'on' : '');
  if (dnd) { hush(); stopListening(); endCamera(); stopMeditation(); endSong(); life.stop(); face.prop('headphones', true); face.set('neutral'); showCaption('Busy mode. Headphones on, I\'ll stay quiet.'); }
  else { face.prop('headphones', focusing); if (!priv) { life.interact(); face.set('happy'); showCaption('Headphones off. I\'m all ears!'); } }
  paintModes();
}

function setPrivate(on) {
  priv = !!on;
  store.set('rf_private', priv ? 'on' : '');
  if (priv) {
    hush(); stopListening(); endCamera(); stopMeditation(); endSong(); clearTimeout(holdTimer);
    life.sleepNow();
    showCaption('Privacy mode: mic off, eyes closed.');
  } else {
    life.interact();
    face.play([{ name: 'sleepy', dur: .6 }, { name: 'surprised', dur: .4 }, { name: 'happy', dur: 1 }]);
    showCaption("I'm back!");
  }
  paintModes();
}
busyBtn.onclick = () => setBusy(!dnd);
privBtn.onclick = () => setPrivate(!priv);

// Claude changed Pip's own look because someone asked ("make your eyes pink", "be snarky").
function restyle({ color, personality }) {
  if (color && COLORS[color]) { store.set('rf_color', color === 'cyan' ? '' : color); applyColor(color); }
  if (personality && personas.some(p => p.id === personality)) store.set('rf_persona', personality === defaultPersona ? '' : personality);
  if (synced) saveSyncedSettings();
}

// ---------- wake word: "Hey Pip" ----------
// Heard on this device (wake.js); nothing is sent anywhere until the phrase is spoken. Off by
// default and per device. Paused while Pip listens or talks, and in busy or privacy mode.
const wakeBtn = $('wakeBtn');
let wakeOn = store.get('rf_wake') === 'on', wakeLock = null;
const wake = createWake({
  onWake: () => heardWake(),
  onBang: () => startle(),
  onState: () => paintWake(),
});
window.wake = wake;

function paintWake() {
  wakeBtn.hidden = !wakeSupported() || !voice.canListen;
  wakeBtn.setAttribute('aria-pressed', String(wakeOn));
  wakeBtn.classList.toggle('live', wakeOn && wake.state === 'listening');
  wakeBtn.classList.toggle('loading', wake.state === 'loading');
  // On but not hearing anything yet: dimmed, so "waiting for a tap" doesn't look like "listening".
  wakeBtn.classList.toggle('armed', wakeOn && (wake.state === 'armed' || wake.state === 'error'));
  wakeBtn.title = !wakeOn ? 'Listen for “Hey Pip” (off)'
    : { listening: 'Listening for “Hey Pip”', loading: 'Getting my ears ready…', armed: 'Tap me once and I\'ll start listening', paused: 'Wake word paused', error: 'Wake word unavailable' }[wake.state] || 'Wake word';
}

function wakeWanted() {
  return wakeOn && !priv && !dnd && !mic && !busy && !talking() && !cameraOn && !meditating() && !singing() && !ringing && !pendingWake &&
    document.visibilityState === 'visible' && sheet.classList.contains('hidden');
}
// Keep the listener in step with what Pip is doing.
// Follow-ups: after Pip answers, listen briefly for what you say next, so a conversation doesn't need
// "Hey Pip" every time. Claude says whether it expects an answer (expect_reply). A cap stops a noisy
// room from keeping Pip talking to itself forever.
// The settle used to be 900 ms to ride out gaps between sentences; talking() covers those now, and in
// games (mad libs) people answer the instant Pip stops, so the mic should be opening by then.
const FOLLOW_MAX = 6, FOLLOW_SETTLE_MS = 300, FOLLOW_GIVE_UP_MS = 4000;
const RECONCILE_MS = 100; // cheap checks; a slow tick added up to 0.4 s before a follow-up could start
const FOLLOW_WINDOW = { expect: 7000, plain: 4000 }; // includes the second the mic takes to open (9 s / 5 s felt long on the phone)
// After "Hey Pip": give up if nothing is said, and never hold the mic longer than this (Safari
// doesn't always end recognition by itself, and a stuck mic leaves the wake word deaf).
const AUTO_SILENT_MS = 8000, AUTO_MAX_MS = 30000;
let followUp = null, followChain = 0, followInfo = null, lastViaVoice = false;
// A game is a back-and-forth by design (20 questions, mad libs, hangman words), so it isn't held to the
// FOLLOW_MAX limit, and the lines the games speak themselves keep the window going too.
const gamePlaying = () => wg.playing || ttt.active;
// While a game waits for an answer (a mad-libs word, a move), keep listening for up to GAME_WAIT_MS
// so a kid can stop and think: each window is long, and one that ends in silence opens again.
const GAME_WINDOW_MS = 20000, GAME_WAIT_MS = 60000;
let gameWaitUntil = 0;
function armForGame() {
  if (!(lastViaVoice && gamePlaying() && followUpOn() && wakeOn)) return;
  followUp = { expect: true, game: true, at: Date.now() };
  gameWaitUntil = Date.now() + GAME_WAIT_MS;
}
const followUpOn = () => (store.get('rf_followup') || (profile() === 'work' ? 'off' : 'on')) !== 'off';
window.followInfo = () => ({ ...followInfo, pending: followUp, chain: followChain });
let freeSince = 0; // when the mic last came free, so a gap in the talking doesn't grab it straight back
setInterval(() => {
  // Nothing is holding the microphone: put Pip's voice back on the speaker (iOS routes it to the
  // earpiece while anything is recording, and lingers there for a moment afterwards).
  if (!mic && wake.state !== 'listening' && wake.state !== 'loading') voice.audioMode('play');
  if (followUp) {
    if (!followUpOn() || !wakeOn || videoOn || priv || dnd) followUp = null;
    else if (talking() || busy) followUp.at = Date.now(); // still talking: the window opens after the last word
    else if (Date.now() - followUp.at > FOLLOW_GIVE_UP_MS) followUp = null;
  }
  if (!wakeOn) return;
  if (wakeWanted()) {
    // Wait a beat before taking the mic back: reopening it costs a permission prompt on iOS, so the
    // wake word waits a second. A follow-up only waits FOLLOW_SETTLE_MS, since someone is answering.
    freeSince ||= Date.now();
    if (followUp && (followChain < FOLLOW_MAX || gamePlaying()) && Date.now() - freeSince > FOLLOW_SETTLE_MS && document.activeElement !== $('msg') && !$('msg').value) {
      const f = followUp; followUp = null; followChain++;
      startListening({ auto: true, follow: f });
      return;
    }
    if (wake.state === 'paused' && Date.now() - freeSince > 1000) wake.resume().catch(() => {});
  } else {
    freeSince = 0;
    if (wake.state === 'listening') wake.pause();
  }
}, RECONCILE_MS);

// An armed wake word is waiting for a gesture to open the mic with (iOS refuses it otherwise).
// This listens after the tap has been dealt with, so waking Pip up and starting to listen can
// happen on the same tap, but still inside the gesture, which is what lets the mic open at all.
addEventListener('pointerdown', () => {
  if (!wakeOn || wake.state !== 'armed' || !wakeWanted()) return;
  wake.start().then(on => { if (on) holdScreen(true); }, () => paintWake());
});

function heardWake() {
  if (!wakeWanted()) return;
  sfx.play('ding');
  face.fx('jolt');
  showCaption('Yes?');
  setTimeout(() => startListening({ auto: true }), 250); // after the ding, so it isn't heard as speech
}

// A loud bang nearby: a little startle (on-device, no AI).
function startle() {
  if (busy || mic || priv || dnd || talking() || cameraOn || ringing) return;
  touch();
  face.play([{ name: 'surprised', dur: .7 }, { name: 'curious', dur: 1.2 }]);
  face.fx('jolt');
}

// Keep the screen on for as long as Pip is open (a dedicated desk Pip never locks). It's handed
// back by the browser whenever the page is hidden, so ask again whenever it's visible or tapped.
async function holdScreen(on) {
  try {
    if (on && !wakeLock && navigator.wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); }
    if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { /* not allowed right now (battery saver, hidden page) */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') holdScreen(true); });
addEventListener('pointerdown', () => holdScreen(true), { passive: true }); // some browsers only allow it after a tap
holdScreen(true);

async function setWake(on, { quiet = false } = {}) {
  wakeOn = !!on;
  store.set('rf_wake', wakeOn ? 'on' : '');
  paintWake();
  if (!wakeOn) { wake.stop(); if (!quiet) showCaption('Okay, I\'ll only listen when you hold the mic.'); return; }
  if (!quiet) showCaption('Getting my ears ready…', false, true);
  try {
    await wake.start();
    if (!wakeWanted()) wake.pause();
    holdScreen(true);
    if (!quiet) showCaption('Say “Hey Pip” anytime. I listen right here on this device.');
  } catch (err) {
    // Permission refused means off. Anything else (a slow model load, the mic still busy) may well
    // work on the next tap, so keep the setting and wait for one instead of quietly turning it off.
    if (err?.name === 'NotAllowedError') { wakeOn = false; store.set('rf_wake', ''); } else wake.arm();
    paintWake();
    showCaption(err?.name === 'NotAllowedError' ? 'I need microphone permission to hear “Hey Pip”.' : 'I couldn\'t start listening for my name on this device.', true);
  }
}
wakeBtn.onclick = () => { voice.unlock(); setWake(!wakeOn); };

// ---------- push-to-talk ----------
// Hold the mic button (or hold the face) to talk; release to send.
let mic = null; // active listen session

function startListening({ auto = false, follow = null } = {}) {
  if (mic || busy || priv || cameraOn || meditating() || singing() || !voice.canListen) return;
  if (!follow) { followChain = 0; followUp = null; }
  const hadMic = wake.state === 'listening';
  wake.pause(); // one microphone at a time
  voice.audioMode('record');
  touch();
  voice.unlock();
  hush();
  clearTimeout(idleTimer);
  // Holding to talk shows the listening face straight away. Hands-free, it waits until the mic is
  // really open, so the eyes changing means "go ahead" (answering sooner gets lost).
  if (!auto) face.set('listening');
  micBtn.classList.add('on');
  if (!follow) showCaption(auto ? 'Yes?' : 'Listening…'); // after a reply, leave Pip's words on screen: the eyes say it's listening
  let heard = false, waiting = false, cancelled = false, tries = 0, ended = false, spoke = false;
  // A follow-up window (or the listen after the wake word) closes by itself if nothing is said.
  const silentMs = follow ? (follow.game ? GAME_WINDOW_MS : follow.expect ? FOLLOW_WINDOW.expect : FOLLOW_WINDOW.plain) : auto ? AUTO_SILENT_MS : 0;
  const winTimer = silentMs ? setTimeout(() => { if (!spoke) { cancelled = true; session?.stop(); } }, silentMs) : null;
  const capTimer = auto ? setTimeout(() => session?.stop(), AUTO_MAX_MS) : null; // sends what was heard
  const finish = () => {
    if (waiting) return; // a retry is on its way
    clearTimeout(winTimer); clearTimeout(capTimer);
    document.body.classList.remove('hearing');
    ended = true;
    mic = null;
    micBtn.classList.remove('on');
    voice.audioMode('play');
    voice.unlock(); // no gesture after "Hey Pip", so at least wake the audio back up
    if (!heard && follow?.game && gamePlaying() && Date.now() < gameWaitUntil) { // still thinking: keep listening
      followInfo = { ...followInfo, outcome: 'silent, still waiting' };
      followUp = { expect: true, game: true, at: Date.now() };
    } else if (!heard && follow) { followInfo = { ...followInfo, outcome: 'silent' }; face.set('neutral'); settleLater(); } // nobody answered: back to waiting for the wake word
    else if (!heard) { face.set('curious'); showCaption("I didn't catch that."); settleLater(); }
  };
  const begin = () => voice.listen({
    continuous: !auto, // after "Hey Pip", stop when they pause
    onReady: () => {
      if (ended) return;
      if (auto) face.set('listening');
      document.body.classList.add('hearing'); // a game panel covers the eyes: it glows instead
    },
    onInterim: text => { if (text) { spoke = true; clearTimeout(winTimer); showCaption(text); } },
    onFinal: text => { heard = true; lastViaVoice = true; if (follow) followInfo = { ...followInfo, outcome: 'heard' }; send(text); },
    onError: code => {
      // The wake word only just let go of the microphone, and iOS can take a moment to hand it
      // over: "no microphone" right after listening is that handover, not a missing mic.
      if (code === 'audio-capture' && hadMic && !tries && !cancelled) {
        tries++; waiting = true;
        setTimeout(() => { waiting = false; if (cancelled) finish(); else session = begin(); }, 700);
        return;
      }
      if (follow) { // a follow-up window is a courtesy: fail quietly, and say why for the diagnostics
        followInfo = { ...followInfo, outcome: `error: ${code}` }; heard = true; face.set('neutral'); settleLater(); return;
      }
      const msg = {
        'not-allowed': 'I need permission to use the microphone.',
        'service-not-allowed': 'Speech recognition is turned off in this browser.',
        'audio-capture': "I can't find a microphone.",
        network: "I can't reach the speech service right now.",
        unsupported: "This browser can't do speech recognition. Try Chrome, Edge or Safari.",
      }[code] || `Mic trouble (${code}).`;
      heard = true; // the error is the message; skip "didn't catch that"
      face.set('sad');
      showCaption(msg, true);
      settleLater();
    },
    onEnd: finish,
  });
  if (follow) followInfo = { at: Date.now(), expect: !!follow.expect, chain: followChain };
  let session = begin();
  // A browser that refuses outright fails inside begin(), before there's a session to hold on to.
  if (!ended) mic = { stop() { cancelled = true; session?.stop(); } };
}

function stopListening() { mic?.stop(); }

const micBtn = $('micBtn');
if (!voice.canListen) micBtn.hidden = true;
micBtn.addEventListener('pointerdown', ev => {
  ev.preventDefault();
  micBtn.setPointerCapture(ev.pointerId); // keep the release even if the finger slides off
  startListening();
});
// Letting go is a gesture, and it lands just before the reply does: iOS needs one to put sound
// back on the speaker after the microphone has had it, or the first reply plays to nobody.
for (const type of ['pointerup', 'pointercancel']) micBtn.addEventListener(type, () => { stopListening(); voice.unlock(); });
micBtn.addEventListener('contextmenu', ev => ev.preventDefault()); // long-press menu on mobile
micBtn.addEventListener('keydown', ev => {
  if ((ev.key === ' ' || ev.key === 'Enter') && !ev.repeat) { ev.preventDefault(); startListening(); }
});
micBtn.addEventListener('keyup', ev => { if (ev.key === ' ' || ev.key === 'Enter') { ev.preventDefault(); stopListening(); } });

// Holding the face also talks. A quick tap is still a poke (face.js handles that).
const HOLD_MS = 350;
let holdTimer = null;
const canvas = $('face');
canvas.addEventListener('pointerdown', ev => {
  voice.unlock();
  if (!priv) sfx.play('boop');
  touch();
  if (!voice.canListen) return;
  canvas.setPointerCapture(ev.pointerId);
  clearTimeout(holdTimer);
  holdTimer = setTimeout(startListening, HOLD_MS);
});
for (const type of ['pointerup', 'pointercancel']) {
  canvas.addEventListener(type, () => { clearTimeout(holdTimer); stopListening(); voice.unlock(); });
}
canvas.addEventListener('contextmenu', ev => ev.preventDefault());

// ---------- settings sheet ----------
const sheet = $('settings');
const voiceSel = $('voiceSel'), speakReplies = $('speakReplies');

// Voice picker values: 'aura:<speaker>' (Pip's voice, same on every device) or
// 'device:<name>' (this device's own voices; 'device:' = automatic).
const esc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const cap = t => t[0].toUpperCase() + t.slice(1);
function fillVoices() {
  const list = voice.canSpeak ? voice.listVoices() : [];
  const mode = store.get('rf_voicemode'), saved = store.get('rf_voice');
  let html = '';
  if (tts.on) {
    html += '<optgroup label="Pip\'s voice (same on every device)">' + tts.speakers.map(s =>
      `<option value="aura:${s}">${cap(s)}${s === tts.defaultSpeaker ? ' (default)' : ''}</option>`).join('') + '</optgroup>';
  }
  if (voice.canSpeak) {
    html += '<optgroup label="This device\'s voices"><option value="device:">Automatic</option>' + list.map(v =>
      `<option value="device:${esc(v.name)}">${esc(`${v.name} (${v.lang})${v.local ? '' : ' · online'}`)}</option>`).join('') + '</optgroup>';
  }
  voiceSel.innerHTML = html;
  const want = tts.on && mode !== 'device'
    ? (mode.startsWith('aura:') && tts.speakers.includes(mode.slice(5)) ? mode : `aura:${tts.defaultSpeaker}`)
    : `device:${list.some(v => v.name === saved) ? saved : ''}`;
  voiceSel.value = want;
  if (voiceSel.value !== want && voiceSel.options.length) voiceSel.selectedIndex = 0;
}

if (!voice.canSpeak && !tts.on) $('voiceFields').hidden = true;
else speechSynthesis.addEventListener?.('voiceschanged', () => { if (!sheet.classList.contains('hidden')) fillVoices(); });

// Eye colour swatches preview live; closing without saving puts the old colour back.
const colorsEl = $('colors'), personaSel = $('personaSel');
let pickedColor = face.color;
const colorLabel = n => n[0].toUpperCase() + n.slice(1);
function paintSwatches() {
  for (const b of colorsEl.children) b.setAttribute('aria-checked', String(b.dataset.c === pickedColor));
}
colorsEl.innerHTML = Object.entries(COLORS).map(([n, c]) =>
  `<button type="button" class="swatch" role="radio" data-c="${n}" style="--c: rgb(${c.join(',')})" aria-label="${colorLabel(n)}" title="${colorLabel(n)}"></button>`).join('');
colorsEl.addEventListener('click', ev => {
  const b = ev.target.closest('.swatch'); if (!b) return;
  pickedColor = b.dataset.c; applyColor(pickedColor); paintSwatches();
});

function fillPersonas() {
  $('personaFields').hidden = !personas.length;
  personaSel.innerHTML = personas.map(p => `<option value="${p.id}">${p.label}</option>`).join('');
  personaSel.value = persona()?.id || '';
  showBlurb();
}
function showBlurb() { $('personaBlurb').textContent = personas.find(p => p.id === personaSel.value)?.blurb || ''; }
personaSel.addEventListener('change', showBlurb);

function closeSettings() {
  applyColor(store.get('rf_color') || 'cyan'); // undo an unsaved preview
  sheet.classList.add('hidden');
}

const profileSeg = $('profileSeg');
function paintProfileSeg() {
  for (const b of profileSeg.children) b.setAttribute('aria-checked', String(b.dataset.p === profile()));
  $('profileNote').textContent = profile() === 'work'
    ? 'Work Pip only knows what you share with work, keeps it office-friendly, and has its own reminders. Personality, eyes, voice and brain can differ from home.'
    : 'Home Pip knows everything you\'ve shared, including work. Switch to Work on a desk where coworkers can hear.';
}
profileSeg.addEventListener('click', ev => { const b = ev.target.closest('button[data-p]'); if (b) setProfile(b.dataset.p); });

function fillAccount() {
  const access = account.mode === 'access';
  $('tokenFields').hidden = access;
  $('accountFields').hidden = !access;
  $('signedIn').textContent = account.email ? `Signed in as ${account.name ? `${account.name} (${account.email})` : account.email}` : 'Signed in with Cloudflare Access';
  $('peopleFields').hidden = !(access && account.owner && synced);
  if (!$('peopleFields').hidden) loadPeople();
  $('syncNote').textContent = synced ? `Personality, eye color, voice and speaking sync to all your devices${profile() === 'work' ? ' set to Work' : ''}.` : 'Settings are saved on this device only.';
  $('brainFields').hidden = !account.owner;
  $('standFields').hidden = !account.owner; $('stand').checked = store.get('rf_stand') === 'on'; paintStand();
  $('brainSel').value = store.get('rf_brain') === 'smart' ? 'smart' : '';
}

function fillSheet() {
  paintProfileSeg();
  $('voiceFields').hidden = !voice.canSpeak && !tts.on;
  fillAccount();
  $('token').value = store.get('rf_token');
  speakReplies.checked = store.get('rf_speak') !== 'off';
  $('nudges').checked = store.get('rf_nudges') === 'on';
  $('sounds').checked = store.get('rf_sounds') !== 'off';
  // $('senses').checked = sensesWanted(); // motion senses are off
  $('followup').checked = followUpOn();
  $('followupField').hidden = !voice.canListen;
  // $('sensesField').hidden = !sensesSupported(); // motion senses are off
  refreshNotify();
  pickedColor = face.color; paintSwatches();
  fillPersonas();
  fillVoices();
}
$('settingsBtn').onclick = () => {
  fillSheet();
  sheet.classList.remove('hidden');
  (account.mode === 'access' ? personaSel : $('token')).focus();
};
sheet.addEventListener('click', ev => { if (ev.target === sheet) closeSettings(); });
addEventListener('keydown', ev => { if (ev.key === 'Escape' && !sheet.classList.contains('hidden')) closeSettings(); });
$('settingsForm').addEventListener('submit', async ev => {
  ev.preventDefault();
  if (account.mode !== 'access') store.set('rf_token', $('token').value.trim());
  store.set('rf_speak', speakReplies.checked ? '' : 'off');
  if ($('nudges').checked && store.get('rf_nudges') !== 'on') store.set('rf_lastnudge', String(Date.now())); // first nudge in 75 min
  store.set('rf_nudges', $('nudges').checked ? 'on' : '');
  store.set('rf_sounds', $('sounds').checked ? '' : 'off');
  const v = voiceSel.value || '';
  if (v.startsWith('aura:')) store.set('rf_voicemode', v === `aura:${tts.defaultSpeaker}` ? '' : v);
  else if (v.startsWith('device:')) { store.set('rf_voicemode', tts.on ? 'device' : ''); store.set('rf_voice', v.slice(7)); }
  store.set('rf_color', pickedColor === 'cyan' ? '' : pickedColor);
  if (account.owner) store.set('rf_brain', $('brainSel').value === 'smart' ? 'smart' : '');
  const changedPersona = personaSel.value && personaSel.value !== persona()?.id;
  if (personaSel.value) store.set('rf_persona', personaSel.value === defaultPersona ? '' : personaSel.value);
  configureVoice();
  sheet.classList.add('hidden');
  const where = synced ? ((await saveSyncedSettings()) ? '' : ' (on this device only for now)') : '';
  showCaption((changedPersona ? `Saved. Personality: ${persona().label}.` : 'Saved.') + where);
});
// On/off switches take effect (and sync) the moment they're flipped; no need to press Save.
for (const [id, apply] of [
  ['sounds', on => store.set('rf_sounds', on ? '' : 'off')],
  ['followup', on => { store.set('rf_followup', on ? 'on' : 'off'); if (!on) followUp = null; }],
  // motion senses are off: ['senses', on => { store.set('rf_senses', on ? '' : 'off'); if (on) { senses.stop(); startSenses(needsMotionPermission()); } else stopSenses(); }],
  ['stand', on => { store.set('rf_stand', on ? 'on' : ''); updateStand(); paintStand(); }],
  ['speakReplies', on => { store.set('rf_speak', on ? '' : 'off'); if (!on) hush(); }],
  ['nudges', on => { if (on && store.get('rf_nudges') !== 'on') store.set('rf_lastnudge', String(Date.now())); store.set('rf_nudges', on ? 'on' : ''); }],
]) {
  $(id).addEventListener('change', ev => { apply(ev.target.checked); if (synced) saveSyncedSettings(); });
}
$('testVoice').onclick = () => {
  voice.unlock();
  const v = voiceSel.value || '';
  // Say what happened: silence can mean the ringer switch, a locked audio context, a tired hosted
  // voice or no device voices at all, and from the outside they all look the same.
  const note = $('voiceNote');
  let started = false;
  voice.clearSoundCheck();
  note.hidden = false;
  note.textContent = 'Testing…';
  setTimeout(() => {
    const d = voice.soundCheck();
    note.textContent = started
      ? `Spoke with ${d.engine === 'hosted' ? 'Pip’s own voice' : 'this device’s voice'}${d.lastError ? ` — Pip’s voice failed: ${d.lastError}` : '.'}`
      : `Nothing started: ${d.hosted ? 'Pip’s voice' : 'device voice'}, audio ${d.ctx}, session ${d.session}, ${d.voices} device voices` +
        `${d.canSpeak ? '' : ', no speech support'}${d.resting ? ', hosted voice resting' : ''}${d.lastError ? ` — ${d.lastError}` : ''}`;
  }, 2600);
  const common = { onStart: () => { started = true; face.speak(true); }, onEnd: () => face.speak(false) };
  if (v.startsWith('aura:') && voice.hostedActive()) voice.say('Hi there! This is how I sound.', { hostedVoice: v.slice(5), ...common });
  else if (v.startsWith('aura:')) {
    // Hosted voice not configured on this page yet (e.g. it was set to device voices): turn it on to preview.
    voice.setHostedVoice({ voice: v.slice(5), headers: authHeaders });
    voice.say('Hi there! This is how I sound.', { ...common, onEnd: () => { common.onEnd(); configureVoice(); } });
  } else voice.say('Hi there! This is how I sound.', {
    engine: 'device', voice: v.slice(7),
    ...personas.find(p => p.id === personaSel.value)?.voice,
    ...common,
  });
};
// Notifications on this device (push), for reminders when no Pip screen is open.
async function refreshNotify() {
  const state = await pushState().catch(() => 'unsupported');
  const ios = /iPhone|iPad/.test(navigator.userAgent) && !matchMedia('(display-mode: standalone)').matches;
  $('notifyBtn').hidden = state === 'unsupported';
  $('notifyBtn').textContent = state === 'on' ? 'Turn off notifications' : 'Turn on notifications';
  $('notifyTest').hidden = state !== 'on';
  $('notifyNote').textContent = {
    on: 'Notifications are on for this device.',
    denied: 'Notifications are blocked for Pip in this browser\'s settings.',
    unsupported: ios ? 'On iPhone, add Pip to your Home Screen first (Share → Add to Home Screen), then open it from there to turn on notifications.' : 'This browser can\'t show notifications.',
    off: 'Get reminders on this device even when Pip isn\'t open.',
  }[state] || '';
}
$('notifyBtn').onclick = async () => {
  try {
    if ((await pushState()) === 'on') await disablePush(authHeaders);
    else { await enablePush(authHeaders); showCaption('Notifications are on.'); }
  } catch (err) { $('notifyNote').textContent = err.message === 'denied' ? 'Notifications were not allowed.' : 'Couldn\'t turn on notifications. Try again?'; return; }
  refreshNotify();
};
$('notifyTest').onclick = async () => {
  $('notifyNote').textContent = 'Sending…';
  try {
    const d = await (await fetch('/api/push/test', { method: 'POST', headers: authHeaders() })).json();
    $('notifyNote').textContent = d.sent ? 'Sent! It should arrive in a few seconds.' : 'No devices got it. Try turning notifications off and on.';
  } catch { $('notifyNote').textContent = 'Couldn\'t send a test.'; }
};
if (!pushSupported()) $('notifyTest').hidden = true;

// People (owner only): invite someone by email to have their own Pip, or remove them.
async function loadPeople() {
  try {
    const d = await (await fetch('/api/people', { headers: authHeaders() })).json();
    const ul = $('peopleList');
    ul.replaceChildren();
    for (const m of d.members || []) {
      const li = document.createElement('li');
      const label = document.createElement('span');
      label.textContent = m.name ? `${m.name} · ${m.email}` : m.email;
      const rm = document.createElement('button');
      rm.type = 'button'; rm.textContent = 'Remove';
      rm.onclick = async () => {
        if (!confirm(`Remove ${m.name || m.email}? Their Pip, memory and reminders will be deleted.`)) return;
        await fetch(`/api/people/${encodeURIComponent(m.email)}`, { method: 'DELETE', headers: authHeaders() });
        loadPeople();
      };
      li.append(label, rm); ul.append(li);
    }
    if (!(d.members || []).length) { const li = document.createElement('li'); li.textContent = 'Just you so far.'; ul.append(li); }
  } catch { $('peopleNote').textContent = "Couldn't load people."; }
}
$('addPerson').onclick = async () => {
  const email = $('personEmail').value.trim(), name = $('personName').value.trim();
  if (!email) return;
  const res = await fetch('/api/people', { method: 'POST', headers: authHeaders(), body: JSON.stringify({ email, name }) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) { $('peopleNote').textContent = d.error || "Couldn't add them."; return; }
  $('personEmail').value = ''; $('personName').value = '';
  $('peopleNote').textContent = `Invited ${d.member.name || d.member.email}. Send them this address: ${location.origin}`;
  loadPeople();
};

$('clearChat').onclick = () => { endConversation(); history = []; hush(); sheet.classList.add('hidden'); face.set('neutral'); showCaption('Fresh start.'); };
$('meetAgain').onclick = () => { closeSettings(); hush(); endConversation(); history = []; startGettingToKnow('again'); };

// ---------- test controls tray ----------
// Only the owner sees the test tools (expressions, behaviours, keyboard shortcuts), not invited testers.
const testTools = () => account.owner && !notInvited;
function showTestTools() {
  $('trayBtn').hidden = !testTools();
  if (!testTools()) tray.classList.add('hidden');
}
$('trayBtn').onclick = () => { if (testTools()) tray.classList.toggle('hidden'); };
const chips = $('exprs');
chips.innerHTML = EMOTIONS.map((n, i) =>
  `<button data-n="${n}" title="Key ${(i + 1) % 10}">${n[0].toUpperCase() + n.slice(1)}</button>`).join('');
chips.addEventListener('click', ev => { const b = ev.target.closest('button'); if (b) { stopAuto(); face.set(b.dataset.n); } });
function paintChips(name) { for (const b of chips.children) b.classList.toggle('on', b.dataset.n === name); }

const speakBtn = $('speakBtn');
speakBtn.onclick = () => { face.speak(!face.speaking); speakBtn.classList.toggle('on', face.speaking); };

let autoTimer = null;
const autoBtn = $('autoBtn');
function stopAuto() { clearInterval(autoTimer); autoTimer = null; autoBtn.classList.remove('on'); }
autoBtn.onclick = () => {
  if (autoTimer) return stopAuto();
  autoBtn.classList.add('on');
  autoTimer = setInterval(() => {
    let n; do { n = EMOTIONS[Math.floor(Math.random() * EMOTIONS.length)]; } while (n === face.current);
    face.set(n);
  }, 4500);
};

let follow = true;
$('followBtn').onclick = ev => { follow = !follow; face.setFollow(follow); ev.currentTarget.classList.toggle('on', follow); };

const fsBtn = $('fsBtn');
if (!document.documentElement.requestFullscreen) fsBtn.style.display = 'none';
fsBtn.onclick = async () => {
  try { document.fullscreenElement ? await document.exitFullscreen() : await document.documentElement.requestFullscreen(); }
  catch { fsBtn.textContent = 'Full screen not allowed'; }
};

// Keyboard shortcuts, but never while typing.
addEventListener('keydown', ev => {
  if (!testTools() || ev.target.closest('input, textarea, select, #micBtn')) return;
  if (ev.key === ' ') { ev.preventDefault(); speakBtn.click(); return; }
  const i = ev.key === '0' ? 9 : parseInt(ev.key, 10) - 1;
  if (i >= 0 && i < EMOTIONS.length) { stopAuto(); face.set(EMOTIONS[i]); }
});

// Behaviour buttons: preview every idle behaviour and performance.
const acts = $('acts');
acts.innerHTML = [...life.behaviours, 'sleep'].map(n => `<button data-b="${n}">${n[0].toUpperCase() + n.slice(1)}</button>`).join('');
acts.addEventListener('click', ev => {
  const b = ev.target.closest('button'); if (!b) return;
  if (b.dataset.b === 'sleep') life.sleepNow(); else life.perform(b.dataset.b);
});
$('msg').addEventListener('focus', () => touch());

// ---------- first run: getting to know you ----------
// The very first time, Pip starts asleep. The first tap wakes it (and unlocks audio on phones),
// then Pip introduces itself and asks a few questions, saving the answers to memory.
const FIRST_HELLO = '(Your owner just woke you up for the very first time. Say hello, introduce yourself in a sentence, and ask your first question.)';
const AGAIN_HELLO = '(Your owner asked you to get to know them again. Say so warmly and ask your first question.)';
function startGettingToKnow(kind) {
  store.set('rf_onboarded', 'started');
  saveSyncedSettings();
  send(kind === 'again' ? AGAIN_HELLO : FIRST_HELLO);
}
function firstWake() {
  pendingWake = false;
  store.set('rf_onboarded', 'started'); // so a first typed message already counts as getting to know you
  caption.classList.remove('show');
  life.interact();
  face.play([{ name: 'surprised', dur: .5 }, { name: 'happy', dur: .9 }]);
  setTimeout(() => { if (!busy && !mic) startGettingToKnow('first'); else saveSyncedSettings(); }, 1100);
}
function maybeFirstRun() {
  if (notInvited || store.get('rf_onboarded')) return false;
  pendingWake = true;
  life.sleepNow();
  showCaption('Tap me to wake me up.', false, true);
  return true;
}

// ---------- automatic updates ----------
// Every deploy has a new version id (/api/health). When it changes, Pip reloads itself as soon as
// it's idle, so new skills just work, including on an iPhone home screen app. The conversation
// carries over (see keepConversation).
let loadedVersion = null, reloadingForUpdate = false, updateWaiting = false;
async function checkForUpdate() {
  try {
    const d = await (await fetch('/api/health', { cache: 'no-store' })).json();
    if (!d.version) return;
    if (!loadedVersion) { loadedVersion = d.version; return; }
    if (d.version !== loadedVersion) updateWaiting = true;
  } catch { /* offline: try later */ }
  if (updateWaiting) maybeReloadForUpdate();
}
function idleEnoughToReload() {
  return !busy && !mic && !talking() && !cameraOn && !meditating() && !singing() && !countingDown && !ringing && !pendingWake && !gameOn && !videoOn && sheet.classList.contains('hidden') &&
    !$('msg').value && document.activeElement !== $('msg') && Date.now() - lastTouch > 45000;
}
function maybeReloadForUpdate() {
  if (!updateWaiting || reloadingForUpdate || !idleEnoughToReload()) return;
  reloadingForUpdate = true;
  keepConversation();
  session.set('rf_updated', Date.now());
  location.reload();
}
// Landscape desk display: tuck the typing row away when nothing needs it (rules in layout.js).
function updateTuck() {
  const typing = !!$('msg').value || document.activeElement === $('msg');
  bottom.classList.toggle('tucked', barTucked({
    landscape: landscapePhone.matches, now: Date.now(), lastTouch, busy, listening: !!mic, ringing: !!ringing,
    playing: !!(gameOn || videoOn), typing,
    panelOpen: !tray.classList.contains('hidden') || !sheet.classList.contains('hidden'),
  }));
}
setInterval(updateTuck, 250);
landscapePhone.addEventListener('change', () => { updateTuck(); if (videoOn) face.hide(videoSplit() ? 0 : .62); });

setInterval(checkForUpdate, 5 * 60 * 1000);
setInterval(maybeReloadForUpdate, 15 * 1000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkForUpdate(); });
checkForUpdate();

// ---------- floating clock ----------
// Claude shows or hides it with the express tool's "clock" field. It floats above the face in the
// eye colour (face.js) and stays on this device across reloads until it's put away.
const CLOCK_KEY = 'rf_clock';
function applyClock({ show, format, seconds }) {
  face.clock(!!show, { format, seconds });
  store.set(CLOCK_KEY, show ? JSON.stringify(face.clockOptions) : '');
}
try { const saved = JSON.parse(store.get(CLOCK_KEY) || 'null'); if (saved) face.clock(true, saved); } catch { /* ignore a bad value */ }
window.applyClock = applyClock; // applyClock({ show: true, seconds: true }) from the console

// ---------- senses: picked up, shaken, tilted, plugged in, low battery, lights out ----------
// Motion senses are switched off (Dec 7, 2026): too hit or miss, and not every device has them (iPad).
// The code is kept, commented out, along with public/senses.js and its tests, in case we come back to it.
/*
// The phone's own sensors (senses.js), so no Claude calls and no cost. On by default; one switch in
// settings turns it off. iPhones ask once, the first time you tap Pip.
const senses = createSenses({ emit: (kind, value) => feel(kind, value) });
let sleptInDark = false, lastFelt = 0;
const sensesWanted = () => store.get('rf_senses') !== 'off';
const FELT = {
  pickup: ['Whoa!', 'Up we go!', 'Wheee!', 'Hello up there!'],
  shake: ['Dizzy!', 'Whoa, whoa, whoa!', 'Easy!', 'Hey, my eyes!'],
  putdown: ['Phew.', 'Thanks!', 'Ahh, solid ground.'],
};
const pickOne = list => list[Math.floor(Math.random() * list.length)];
function feel(kind, value) {
  // Things are only felt when Pip isn't busy with something else (a chat, a game, a video, busy or privacy mode).
  if (!sensesWanted() || priv || dnd || document.visibilityState !== 'visible' || busy || mic || talking() || cameraOn || meditating() || gameOn || videoOn || ringing || !sheet.classList.contains('hidden')) return;
  const hour = new Date().getHours(), awake = (hour >= 7 && hour < 22) || Date.now() - lastTouch < 120000;
  const wasAsleep = life.asleep;
  switch (kind) {
    case 'tilt':
      if (!wasAsleep) face.look(value, .1, 600); // the eyes slide downhill
      return;
    case 'pickup':
      if (!awake && wasAsleep) return;
      lastFelt = Date.now(); heldActivity = 'being picked up';
      life.interact(); face.fx('jolt');
      if (wasAsleep) { face.play([{ name: 'surprised', dur: .5 }, { name: 'grumpy', dur: 2.2 }]); holdSign('Hey! I was napping!', 3500); }
      else { face.play([{ name: 'surprised', dur: .5 }, { name: 'happy', dur: 2 }]); holdSign(pickOne(FELT.pickup), 2500); }
      return;
    case 'putdown':
      if (value < 3000 || !awake) return;
      lastFelt = Date.now(); life.interact();
      if (Math.random() < .6) { face.fx('nod'); holdSign(pickOne(FELT.putdown), 2200); }
      return;
    case 'shake': {
      if (!awake && wasAsleep) return;
      const again = Date.now() - lastFelt < 25000;
      lastFelt = Date.now(); heldActivity = 'being shaken around'; life.interact();
      face.fx('shake');
      face.play(again ? [{ name: 'surprised', dur: .4 }, { name: 'grumpy', dur: 3 }] : [{ name: 'surprised', dur: .5 }, { name: 'sad', dur: 1.5 }]);
      holdSign(again ? 'OKAY. STOP.' : pickOne(FELT.shake), 3000);
      return;
    }
    case 'plugged':
      lastFelt = Date.now(); face.play([{ name: 'happy', dur: 2.2 }]); face.fx('nod'); holdSign('Ahh, power!', 2500); return;
    case 'unplugged':
      face.play([{ name: 'curious', dur: 2 }]); holdSign('Unplugged?', 2200); return;
    case 'low':
      face.play([{ name: 'sad', dur: 3 }]); holdSign('Battery low…', 4000); return;
    case 'critical':
      face.play([{ name: 'sad', dur: 4 }]); face.fx('shiver'); holdSign('Please charge me!', 5000); return;
    case 'full':
      face.play([{ name: 'happy', dur: 2.5 }]); holdSign('Fully charged!', 3000); return;
    case 'dark':
      if (!wasAsleep) { sleptInDark = true; life.sleepNow(); }
      return;
    case 'light':
      if (sleptInDark) { sleptInDark = false; life.interact(); face.play([{ name: 'surprised', dur: .5 }, { name: 'happy', dur: 1.5 }]); holdSign('Good morning!', 3000); }
      return;
  }
}
// iPhones only share motion after a tap, so the first tap on Pip asks (once).
async function startSenses(ask = false) {
  if (!sensesWanted() || !sensesSupported()) return;
  const st = await senses.start({ ask });
  if (st.needsTap) {
    const once = () => {
      // One permission prompt per tap: if the wake word is still waiting for a tap to open the
      // microphone with, let it have this one and ask about motion on the next.
      if (wakeOn && (wake.state === 'armed' || wake.state === 'loading')) { addEventListener('click', once, { capture: true, once: true }); return; }
      senses.stop(); startSenses(true);
    };
    addEventListener('click', once, { capture: true, once: true });
  }
}
function stopSenses() { senses.stop(); }
window.feel = feel; // feel('shake') from the console
*/

// ---------- wake-up ----------
paintChips(face.current);
paintModes();
paintWake();
settingsReady.then(() => {
  // startSenses(); // motion senses are off
  if (wakeOn) { wake.arm(); paintWake(); } // the first tap opens the mic; iOS refuses it on load
  if (priv) { life.sleepNow(); return; }
  if (dnd) face.prop('headphones', true);
  loadWeather();
  if (maybeFirstRun()) return;
  const updated = session.get('rf_updated');
  session.set('rf_updated', null);
  if (updated && Date.now() - updated < 60000) {
    face.play([{ name: 'surprised', dur: .5 }, { name: 'happy', dur: 1.5 }]);
    face.fx('jolt'); sfx.play('ting');
    showCaption('Ooh, I just got an upgrade!');
  } else {
    face.play([{ name: 'sleepy', dur: 1.3 }, { name: 'surprised', dur: .4 }, { name: 'happy', dur: 1.2 }]);
    maybeMorningHello();
  }
});

updateStand(); // the stand, if this phone is already sitting on it

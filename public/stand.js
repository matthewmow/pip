// stand.js — Pip's body: a pan-tilt stand that holds the phone (see stand/README.md).
//
// This turns what the face does into head movements and sends them to the stand. It listens to the
// face's own building blocks, so every mood, nod and dance gets a body without the behaviours
// knowing there is one. Frames are [pan, tilt, ms]: degrees from centre, and how long to get there.
//   pan + turns the phone to its own left (your right as you face it), tilt + looks up.

// Where the head rests in each mood. ("listening" is left out: motors are noisy next to a microphone.)
export const MOODS = {
  neutral: [0, 0, 700], happy: [0, 6, 500], curious: [12, 4, 600], thinking: [-12, 8, 900],
  surprised: [0, 10, 250], sleepy: [0, -10, 1800], sad: [0, -12, 1200], grumpy: [-8, -6, 500], love: [6, 6, 700],
};
// Quick gestures, added on top of wherever the head is resting; they always end back there.
export const GESTURES = {
  nod: [[0, -9, 260], [0, 4, 260], [0, -7, 240], [0, 0, 260]],
  shake: [[-14, 0, 280], [14, 0, 420], [-10, 0, 380], [0, 0, 280]],
  jolt: [[0, 8, 180], [0, 0, 500]],
  hiccup: [[0, 5, 120], [0, 0, 250]],
  sneeze: [[0, 8, 500], [0, -13, 300], [0, 0, 600]],
  shiver: [[-3, 0, 90], [3, 0, 120], [-3, 0, 120], [3, 0, 120], [-3, 0, 120], [0, 0, 100]],
  spin: [[30, 0, 700], [-30, 0, 1300], [0, 0, 700]],
  wave: [[8, 3, 350], [-8, 3, 500], [8, 3, 500], [0, 0, 400]],
};
// Longer poses. `hold` stays put until the pose ends; `loop` repeats until then.
export const POSES = {
  dance: { loop: [[-14, 4, 420], [0, -5, 420], [14, 4, 420], [0, -5, 420]] },
  asleep: { hold: [0, -15, 2500] }, doze: { hold: [0, -11, 2500] }, yawn: { hold: [0, 9, 1200] },
  eyeroll: { hold: [0, 9, 500] }, shrug: { hold: [6, 3, 350] }, shy: { hold: [-14, -8, 600] },
  bored: { hold: [-9, -5, 900] }, focused: { hold: [0, -6, 700] },
};

const add = ([p, t], [q, u, ms]) => [p + q, t + u, ms];
const lengthOf = frames => frames.reduce((ms, f) => ms + f[2], 0);

// Works out the moves. send(frames) delivers them; allowed() says whether the stand may move now.
export function createBody({ send, allowed = () => true, timers = globalThis }) {
  let mood = 'neutral', pose = null, loop = null, last = '';
  const rest = () => POSES[pose]?.hold || MOODS[mood];
  const go = frames => { last = JSON.stringify(frames.at(-1).slice(0, 2)); send(frames); };
  const settle = () => {
    const to = rest();
    if (allowed() && last !== JSON.stringify(to.slice(0, 2))) go([to]);
  };
  const stopLoop = () => { if (loop) { timers.clearInterval(loop); loop = null; last = ''; } };
  return {
    mood(name) { if (MOODS[name]) { mood = name; if (!loop) settle(); } },
    gesture(name) { if (GESTURES[name] && !loop && allowed()) go(GESTURES[name].map(f => add(rest(), f))); },
    pose(name) {
      const next = name in POSES ? name : null;
      if (next === pose) return;
      stopLoop(); pose = next;
      const steps = POSES[pose]?.loop;
      if (!steps) return settle();
      const beat = () => { if (allowed()) go(steps); };
      beat(); loop = timers.setInterval(beat, lengthOf(steps));
    },
    reset() { stopLoop(); pose = null; settle(); },
    centre() { stopLoop(); pose = null; go([[0, 0, 800]]); }, // even when it isn't allowed to play
    wiggle() { go([[-15, 0, 600], [15, 0, 900], [0, 8, 700], [0, -8, 700], [0, 0, 600]]); },
    resend() { last = ''; if (!loop) settle(); }, // the stand just came (back) online
  };
}

// Keeps a WebSocket to the stand's switchboard open while it's wanted.
//   ticket() → { url } from Pip's /api/stand, or null when no stand is set up.
//   onState('off' | 'connecting' | 'waiting' | 'online' | 'unset'): waiting = the stand itself is offline.
export function createLink({ ticket, onState = () => {}, WS = globalThis.WebSocket, timers = globalThis }) {
  let wanted = false, ws = null, state = 'off', retry = null, ping = null, heard = true, wait = 2000, turn = 0;
  const say = s => { if (s !== state) { state = s; onState(s); } };
  const drop = () => { timers.clearInterval(ping); ping = null; const old = ws; ws = null; try { old?.close(); } catch { /* already closed */ } };
  const again = () => {
    drop(); if (!wanted) return;
    say('connecting'); timers.clearTimeout(retry);
    retry = timers.setTimeout(open, wait); wait = Math.min(wait * 2, 60000);
  };
  async function open() {
    const mine = ++turn;
    let to;
    try { to = await ticket(); } catch { if (mine === turn) again(); return; }
    if (mine !== turn || !wanted) return;
    if (!to?.url) return say('unset');
    let sock; try { sock = new WS(to.url); } catch { return again(); }
    ws = sock; heard = true;
    sock.onmessage = ev => {
      if (sock !== ws) return;
      heard = true;
      if (ev.data === 'pong') return;
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (m?.t !== 'status') return;
      wait = 2000;
      if (m.online && state === 'online') onState('online'); // the stand restarted, so it's back at centre
      else say(m.online ? 'online' : 'waiting');
    };
    sock.onclose = sock.onerror = () => { if (sock === ws) again(); };
    ping = timers.setInterval(() => { // a phone that changed networks can hold a dead socket for minutes
      if (!heard) return again();
      if (sock.readyState === 1) { heard = false; sock.send('ping'); }
    }, 20000);
  }
  return {
    get state() { return state; },
    want(on) {
      if (on === wanted) return;
      wanted = on; timers.clearTimeout(retry); wait = 2000;
      if (on) { say('connecting'); open(); } else { turn++; drop(); say('off'); }
    },
    send(frames) { if (state === 'online' && ws?.readyState === 1) ws.send(JSON.stringify({ t: 'go', frames })); },
  };
}

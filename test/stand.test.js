// Pip's body: the moves, the tickets, the link and the /api/stand route.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker, { EMOTIONS } from '../src/worker.js';
import { MOODS, GESTURES, POSES, createBody, createLink } from '../public/stand.js';
import { cleanFrames, makeTicket, checkTicket, sameText } from '../stand/worker/src/protocol.js';

const fakeTimers = () => {
  const t = { list: new Map(), n: 0 };
  t.setInterval = t.setTimeout = (fn, ms) => { t.list.set(++t.n, { fn, ms }); return t.n; };
  t.clearInterval = t.clearTimeout = id => t.list.delete(id);
  t.fire = () => { for (const [, x] of [...t.list]) x.fn(); };
  return t;
};
const flush = () => new Promise(r => setImmediate(r));

test('every emotion Claude can pick has a resting position', () => {
  assert.deepEqual(Object.keys(MOODS).sort(), [...EMOTIONS].sort());
});

test('gestures and poses use names the face knows', () => {
  const face = readFileSync(new URL('../public/face.js', import.meta.url), 'utf8');
  for (const n of [...Object.keys(GESTURES), ...Object.keys(POSES)]) assert.match(face, new RegExp(`\\b${n}\\b`), n);
});

test('every move survives the switchboard unchanged, and gestures end where they began', () => {
  const lists = [...Object.values(MOODS).map(f => [f]), ...Object.values(GESTURES), ...Object.values(POSES).map(p => p.loop || [p.hold])];
  for (const l of lists) assert.deepEqual(cleanFrames(l), l);
  for (const [n, g] of Object.entries(GESTURES)) assert.deepEqual(g.at(-1).slice(0, 2), [0, 0], n);
});

test('moods move once, gestures return to the mood, a dance loops until it ends', () => {
  const sent = [], timers = fakeTimers();
  const body = createBody({ send: f => sent.push(f), timers });
  body.mood('happy'); body.mood('happy');
  assert.deepEqual(sent, [[MOODS.happy]]);
  body.gesture('nod');
  assert.deepEqual(sent.at(-1).at(-1).slice(0, 2), MOODS.happy.slice(0, 2));
  body.reset(); // already home: nothing to send
  assert.equal(sent.length, 2);
  body.pose('dance'); timers.fire(); body.mood('sad'); body.gesture('nod');
  assert.equal(sent.length, 4);
  body.pose(null);
  assert.equal(timers.list.size, 0);
  assert.deepEqual(sent.at(-1), [MOODS.sad]);
});

test('the body holds still when it may not move, and catches up when the stand comes back', () => {
  const sent = []; let ok = false;
  const body = createBody({ send: f => sent.push(f), allowed: () => ok, timers: fakeTimers() });
  body.mood('happy'); body.gesture('nod'); body.pose('dance'); body.pose(null);
  assert.equal(sent.length, 0);
  ok = true; body.resend();
  assert.deepEqual(sent, [[MOODS.happy]]);
});

test('frames are clamped, and anything that is not a move is refused', () => {
  assert.deepEqual(cleanFrames([[500, -500, 1]]), [[60, -30, 80]]);
  for (const bad of [null, [], [[1, 2]], [[1, 2, '3']], [[NaN, 0, 100]], [[1, 2, Infinity]], Array(25).fill([0, 0, 100])]) assert.equal(cleanFrames(bad), null);
});

test('tickets work for a minute, only with the right key', async () => {
  const now = 1798000000000, t = await makeTicket('k', now);
  assert.equal(await checkTicket('k', t, now + 59000), true);
  assert.equal(await checkTicket('k', t, now + 61000), false);
  assert.equal(await checkTicket('other', t, now), false);
  assert.equal(await checkTicket('k', t.replace(/^\d+/, String(now + 100000)), now), false);
  assert.equal(await checkTicket('k', null, now), false);
  assert.equal(await sameText('a', 'a'), true);
  assert.equal(await sameText('a', 'b'), false);
});

test('/api/stand: needs sign-in, says so when no stand is set up, and never returns the key', async () => {
  const get = (env, headers = {}) => worker.fetch(new Request('http://local/api/stand', { headers }), env);
  assert.deepEqual(await (await get({})).json(), { url: null });
  assert.equal((await get({ ACCESS_TOKEN: 'x' })).status, 401);
  const { url } = await (await get({ STAND_HOST: 'pip-stand.example.dev', STAND_KEY: 'sekrit' })).json();
  assert.ok(!url.includes('sekrit'));
  const u = new URL(url);
  assert.equal(u.origin + u.pathname, 'wss://pip-stand.example.dev/phone');
  assert.equal(await checkTicket('sekrit', u.searchParams.get('ticket')), true);
});

test('the link connects only while wanted, reports the stand, and retries a dead socket', async () => {
  const socks = [], states = [], timers = fakeTimers();
  class WS { constructor(url) { this.url = url; this.readyState = 1; this.sent = []; socks.push(this); } send(x) { this.sent.push(x); } close() { this.readyState = 3; } }
  const link = createLink({ ticket: async () => ({ url: 'wss://s/phone' }), onState: s => states.push(s), WS, timers });
  link.want(true); await flush();
  link.send([[0, 0, 100]]);
  assert.equal(socks[0].sent.length, 0); // the stand isn't there yet
  socks[0].onmessage({ data: '{"t":"status","online":true}' });
  socks[0].onmessage({ data: '{"t":"status","online":true}' }); // it restarted: say so again
  link.send([[0, 0, 100]]);
  assert.deepEqual(JSON.parse(socks[0].sent[0]), { t: 'go', frames: [[0, 0, 100]] });
  timers.fire(); timers.fire(); // a ping goes unanswered
  assert.equal(link.state, 'connecting');
  timers.fire(); await flush();
  assert.equal(socks.length, 2);
  link.want(false);
  assert.equal(link.state, 'off');
  assert.equal(socks[1].readyState, 3);
  assert.equal(timers.list.size, 0);
  assert.deepEqual(states, ['connecting', 'online', 'online', 'connecting', 'off']);
});

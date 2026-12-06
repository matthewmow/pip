// Synced settings and the hosted voice. D1 is Node's SQLite running the real migrations;
// the Workers AI binding is a fake that records calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';
import { addUsage, usageToday } from '../src/settings.js';

const plain = r => (r ? { ...r } : null);
class Stmt {
  constructor(db, sql) { this.db = db; this.sql = sql; this.args = []; }
  bind(...args) { this.args = args; return this; }
  async all() { return { results: this.db.prepare(this.sql).all(...this.args).map(plain) }; }
  async first() { return plain(this.db.prepare(this.sql).get(...this.args)); }
  async run() { this.db.prepare(this.sql).run(...this.args); return { success: true }; }
  exec() { return /^\s*select|returning/i.test(this.sql) ? this.all() : this.run().then(() => ({ results: [] })); }
}
async function makeDB() {
  const db = new DatabaseSync(':memory:');
  for (const f of (await readdir(new URL('../migrations/', import.meta.url))).filter(n => n.endsWith('.sql')).sort()) db.exec(await readFile(new URL(`../migrations/${f}`, import.meta.url), 'utf8'));
  return {
    prepare: sql => new Stmt(db, sql),
    async batch(stmts) {
      db.exec('BEGIN');
      try { const out = []; for (const s of stmts) out.push(await s.exec()); db.exec('COMMIT'); return out; }
      catch (e) { db.exec('ROLLBACK'); throw e; }
    },
  };
}
const ctx = () => { const jobs = []; return { waitUntil: p => jobs.push(p), settle: () => Promise.all(jobs) }; };
const fakeAI = () => {
  const calls = [];
  return { calls, run: async (model, input) => { calls.push({ model, input }); return new Uint8Array([0xff, 0xf3, 1, 2, 3]); } };
};
const env = extra => ({ ASSETS: { fetch: async () => new Response('face') }, ...extra });
const call = (method, path, body) => new Request('http://local' + path, {
  method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
});

// ---------- settings ----------
test('settings round trip: save some, read them back, clear one', async () => {
  const e = env({ DB: await makeDB() });
  let res = await worker.fetch(call('GET', '/api/settings'), e);
  assert.deepEqual(await res.json(), { settings: {}, synced: true, user: { mode: 'open', email: null, owner: true, name: '' }, profile: 'home' });

  res = await worker.fetch(call('PUT', '/api/settings', { settings: { personality: 'snarky', color: 'purple', speak: 'off', voice: 'aura:orion', junk: 'ignored' } }), e);
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).settings, { personality: 'snarky', color: 'purple', speak: 'off', voice: 'aura:orion' });

  await worker.fetch(call('PUT', '/api/settings', { settings: { color: null, speak: '' } }), e);
  res = await worker.fetch(call('GET', '/api/settings'), e);
  assert.deepEqual((await res.json()).settings, { personality: 'snarky', voice: 'aura:orion' });
});

test('bad values are rejected and nothing is written', async () => {
  const e = env({ DB: await makeDB() });
  for (const settings of [{ personality: 'Snarky!' }, { voice: 'aura:nobody' }, { speak: 'loud' }, { personality: 'chill', voice: 'robot' }]) {
    const res = await worker.fetch(call('PUT', '/api/settings', { settings }), e);
    assert.equal(res.status, 400, JSON.stringify(settings));
  }
  assert.deepEqual((await (await worker.fetch(call('GET', '/api/settings'), e)).json()).settings, {});
  assert.equal((await worker.fetch(call('PUT', '/api/settings', { nope: 1 }), e)).status, 400);
});

test('without a database, GET still reports who is signed in and PUT says why it cannot save', async () => {
  const res = await worker.fetch(call('GET', '/api/settings'), env());
  assert.deepEqual(await res.json(), { settings: {}, synced: false, user: { mode: 'open', email: null, owner: true, name: '' }, profile: 'home' });
  assert.equal((await worker.fetch(call('PUT', '/api/settings', { settings: { color: 'red' } }), env())).status, 503);
});

test('settings need sign-in like everything else', async () => {
  const res = await worker.fetch(call('GET', '/api/settings'), env({ ACCESS_TOKEN: 'secret', DB: await makeDB() }));
  assert.equal(res.status, 401);
});

// ---------- hosted voice ----------
test('tts returns MP3 from Aura with the chosen speaker and counts characters', async () => {
  const DB = await makeDB(), AI = fakeAI(), c = ctx();
  const res = await worker.fetch(call('POST', '/api/tts', { text: '  Hello   there, Matt. ', voice: 'orion' }), env({ DB, AI }), c);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'audio/mpeg');
  assert.deepEqual([...new Uint8Array(await res.arrayBuffer())], [0xff, 0xf3, 1, 2, 3]);
  assert.deepEqual(AI.calls, [{ model: '@cf/deepgram/aura-2-en', input: { text: 'Hello there, Matt.', speaker: 'orion', encoding: 'mp3' } }]);
  await c.settle();
  assert.equal(await usageToday(DB, 'owner', 'tts_chars'), 'Hello there, Matt.'.length);
});

test('unknown speakers fall back to the default; empty or long text is refused', async () => {
  const AI = fakeAI();
  await worker.fetch(call('POST', '/api/tts', { text: 'Hi.', voice: 'nobody' }), env({ AI }), ctx());
  assert.equal(AI.calls[0].input.speaker, 'luna');
  assert.equal((await worker.fetch(call('POST', '/api/tts', { text: '   ' }), env({ AI }), ctx())).status, 400);
  assert.equal((await worker.fetch(call('POST', '/api/tts', { text: 'x'.repeat(601) }), env({ AI }), ctx())).status, 413);
  assert.equal((await worker.fetch(call('GET', '/api/tts'), env({ AI }), ctx())).status, 405);
});

test('tts is 503 when off or missing the binding, 429 over the daily cap, 502 if the model fails', async () => {
  assert.equal((await worker.fetch(call('POST', '/api/tts', { text: 'Hi.' }), env(), ctx())).status, 503);
  assert.equal((await worker.fetch(call('POST', '/api/tts', { text: 'Hi.' }), env({ AI: fakeAI(), TTS: 'off' }), ctx())).status, 503);

  const DB = await makeDB();
  await addUsage(DB, 'owner', 'tts_chars', 95);
  const capped = env({ DB, AI: fakeAI(), TTS_DAILY_CHARS: '100' });
  assert.equal((await worker.fetch(call('POST', '/api/tts', { text: 'Hi.' }), capped, ctx())).status, 200);
  assert.equal((await worker.fetch(call('POST', '/api/tts', { text: 'This one is too long.' }), capped, ctx())).status, 429);

  const broken = { run: async () => { throw new Error('boom'); } };
  assert.equal((await worker.fetch(call('POST', '/api/tts', { text: 'Hi.' }), env({ AI: broken }), ctx())).status, 502);
});

test('health advertises the hosted voice and the sign-in mode', async () => {
  const d = await (await worker.fetch(call('GET', '/api/health'), env({ AI: fakeAI(), POLICY_AUD: 'a', TEAM_DOMAIN: 't.cloudflareaccess.com' }))).json();
  assert.equal(d.tts, true);
  assert.equal(d.auth, 'access');
  assert.equal(d.defaultSpeaker, 'luna');
  assert.ok(d.speakers.includes('orion'));
});

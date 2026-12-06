// One Pip per person: invites, isolation between people, owner-only management, member caps.
// Real signed Access JWTs; D1 is Node's SQLite with every migration.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';
import { resetAuthCache } from '../src/auth.js';

const TEAM = 'https://team.cloudflareaccess.com', AUD = 'aud-1';
const OWNER = 'matt@example.com', ELLIE = 'ellie@example.com';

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
    raw: db,
    prepare: sql => new Stmt(db, sql),
    async batch(stmts) { db.exec('BEGIN'); try { const o = []; for (const s of stmts) o.push(await s.exec()); db.exec('COMMIT'); return o; } catch (e) { db.exec('ROLLBACK'); throw e; } },
  };
}

const { publicKey, privateKey } = await crypto.subtle.generateKey(
  { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const jwk = { ...(await crypto.subtle.exportKey('jwk', publicKey)), kid: 'k1' };
const enc = o => Buffer.from(JSON.stringify(o)).toString('base64url');
async function jwtFor(email) {
  const head = enc({ alg: 'RS256', kid: 'k1' }), body = enc({ aud: [AUD], iss: TEAM, email, exp: Math.floor(Date.now() / 1000) + 3600 });
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, new TextEncoder().encode(`${head}.${body}`));
  return `${head}.${body}.${Buffer.from(sig).toString('base64url')}`;
}

let claudeReply = { say: 'Hi!', emotion: 'happy' };
beforeEach(() => {
  resetAuthCache();
  globalThis.fetch = async url => {
    if (String(url).endsWith('/cdn-cgi/access/certs')) return Response.json({ keys: [jwk] });
    if (String(url).includes('api.anthropic.com')) return Response.json({ content: [{ type: 'tool_use', name: 'express', input: claudeReply }] });
    throw new Error('unexpected fetch ' + url);
  };
});

const ctx = () => { const jobs = []; return { waitUntil: p => jobs.push(p), settle: () => Promise.all(jobs) }; };
const makeEnv = DB => ({ DB, POLICY_AUD: AUD, TEAM_DOMAIN: TEAM, OWNER_EMAIL: OWNER, ANTHROPIC_API_KEY: 'k', WEB_SEARCH: 'off', ASSETS: { fetch: async () => new Response('face') } });
async function as(email, method, path, body, env, c = ctx()) {
  const req = new Request('http://local' + path, {
    method, headers: { 'content-type': 'application/json', 'cf-access-jwt-assertion': await jwtFor(email) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const res = await worker.fetch(req, env, c);
  await c.settle();
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

test('uninvited people are turned away; the owner invites them and they get their own Pip', async () => {
  const DB = await makeDB(), env = makeEnv(DB);
  await as(OWNER, 'POST', '/api/memory/facts', { text: 'Likes Utah football.' }, env);
  await as(OWNER, 'PUT', '/api/settings', { settings: { voice: 'aura:callista', color: 'purple' } }, env);

  let r = await as(ELLIE, 'GET', '/api/memory', null, env);
  assert.equal(r.status, 403);
  assert.deepEqual(r.body, { error: 'not_invited', email: ELLIE });

  r = await as(OWNER, 'POST', '/api/people', { email: ' Ellie@Example.com ', name: 'Ellie' }, env);
  assert.deepEqual(r.body.member, { email: ELLIE, name: 'Ellie' });

  // Ellie sees an empty memory and default settings, not the owner's
  r = await as(ELLIE, 'GET', '/api/memory', null, env);
  assert.deepEqual(r.body.facts, []);
  r = await as(ELLIE, 'GET', '/api/settings', null, env);
  assert.deepEqual(r.body.settings, {});
  assert.deepEqual(r.body.user, { mode: 'access', email: ELLIE, owner: false, name: 'Ellie' });

  // Her own facts, settings and reminders stay hers
  await as(ELLIE, 'POST', '/api/memory/facts', { text: 'Plays volleyball.' }, env);
  await as(ELLIE, 'PUT', '/api/settings', { settings: { voice: 'aura:apollo' } }, env);
  await as(ELLIE, 'POST', '/api/reminders', { text: 'practice', inMinutes: 30 }, env);
  assert.deepEqual((await as(OWNER, 'GET', '/api/memory', null, env)).body.facts.map(f => f.text), ['Likes Utah football.']);
  assert.equal((await as(OWNER, 'GET', '/api/settings', null, env)).body.settings.voice, 'aura:callista');
  assert.equal((await as(OWNER, 'GET', '/api/reminders', null, env)).body.reminders.length, 0);
  assert.equal((await as(ELLIE, 'GET', '/api/reminders', null, env)).body.reminders.length, 1);

  // She can't touch the owner's facts by id
  const ownerFact = (await as(OWNER, 'GET', '/api/memory', null, env)).body.facts[0];
  await as(ELLIE, 'DELETE', `/api/memory/facts/${ownerFact.id}`, null, env);
  assert.equal((await as(OWNER, 'GET', '/api/memory', null, env)).body.facts.length, 1);
});

test('chats are remembered per person, and a conversation id can\'t be borrowed', async () => {
  const DB = await makeDB(), env = makeEnv(DB);
  await as(OWNER, 'POST', '/api/people', { email: ELLIE }, env);
  claudeReply = { say: 'Go Utes!', emotion: 'happy', remember: ['Loves the Utes.'] };
  await as(OWNER, 'POST', '/api/chat', { messages: [{ role: 'user', content: 'Utes won!' }], conversationId: 'conv-owner-1' }, env);
  claudeReply = { say: 'Nice serve!', emotion: 'happy', remember: ['Plays volleyball.'] };
  await as(ELLIE, 'POST', '/api/chat', { messages: [{ role: 'user', content: 'I aced my serve' }], conversationId: 'conv-owner-1' }, env);

  const owner = (await as(OWNER, 'GET', '/api/memory', null, env)).body;
  const ellie = (await as(ELLIE, 'GET', '/api/memory', null, env)).body;
  assert.deepEqual(owner.facts.map(f => f.text), ['Loves the Utes.']);
  assert.deepEqual(ellie.facts.map(f => f.text), ['Plays volleyball.']);
  assert.equal(owner.conversations[0].messages, 2, 'Ellie\'s lines did not land in the owner\'s conversation');
  assert.deepEqual(ellie.conversations, []);
});

test('only the owner manages people; removing someone forgets their Pip', async () => {
  const DB = await makeDB(), env = makeEnv(DB);
  await as(OWNER, 'POST', '/api/people', { email: ELLIE, name: 'Ellie' }, env);
  assert.equal((await as(ELLIE, 'GET', '/api/people', null, env)).status, 403);
  assert.equal((await as(OWNER, 'POST', '/api/people', { email: 'not an email' }, env)).status, 400);
  await as(ELLIE, 'POST', '/api/memory/facts', { text: 'Plays volleyball.' }, env);
  assert.deepEqual((await as(OWNER, 'GET', '/api/people', null, env)).body.members.map(m => m.email), [ELLIE]);

  await as(OWNER, 'DELETE', `/api/people/${encodeURIComponent(ELLIE)}`, null, env);
  assert.equal((await as(ELLIE, 'GET', '/api/memory', null, env)).status, 403);
  assert.equal(DB.raw.prepare('SELECT COUNT(*) AS n FROM facts WHERE user_id = ?').get(ELLIE).n, 0);
});

test('invited people have a daily chat cap; the owner does not', async () => {
  const DB = await makeDB(), env = { ...makeEnv(DB), MEMBER_DAILY_CHATS: '1' };
  await as(OWNER, 'POST', '/api/people', { email: ELLIE }, env);
  claudeReply = { say: 'Hi!', emotion: 'happy' };
  const chat = who => as(who, 'POST', '/api/chat', { messages: [{ role: 'user', content: 'hi' }] }, env);
  assert.equal((await chat(ELLIE)).status, 200);
  const capped = await chat(ELLIE);
  assert.equal(capped.status, 429);
  assert.equal(capped.body.error, 'daily_limit');
  assert.equal((await chat(OWNER)).status, 200);
  assert.equal((await chat(OWNER)).status, 200);
});

test('existing data belongs to the owner after the migration', async () => {
  const DB = await makeDB();
  DB.raw.exec("INSERT INTO facts (text, created_at, updated_at) VALUES ('Old fact', 1, 1)");
  assert.equal(DB.raw.prepare('SELECT user_id FROM facts').get().user_id, 'owner');
  const r = await as(OWNER, 'GET', '/api/memory', null, makeEnv(DB));
  assert.deepEqual(r.body.facts.map(f => f.text), ['Old fact']);
});

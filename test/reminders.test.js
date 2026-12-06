// Reminders, timers, the push cron and VAPID signing. D1 is Node's SQLite with the real migrations.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import worker, { parseReply } from '../src/worker.js';
import {
  zonedToUtc, resolveDue, cleanRequests, applyRequests, listReminders, pushDue, checkIn, vapidKeys, vapidHeader,
  remindersPrompt, localLabel,
} from '../src/reminders.js';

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
    async batch(stmts) { db.exec('BEGIN'); try { const o = []; for (const s of stmts) o.push(await s.exec()); db.exec('COMMIT'); return o; } catch (e) { db.exec('ROLLBACK'); throw e; } },
  };
}
const env = extra => ({ ASSETS: { fetch: async () => new Response('face') }, ...extra });
const call = (method, path, body) => new Request('http://local' + path, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });

// ---------- time ----------
test('local times convert to UTC across time zones and DST', () => {
  assert.equal(zonedToUtc('2026-12-06T15:00', 'America/Denver'), Date.UTC(2026, 11, 6, 22, 0)); // MST, UTC-7
  assert.equal(zonedToUtc('2026-07-04T09:30', 'America/Denver'), Date.UTC(2026, 6, 4, 15, 30)); // MDT, UTC-6
  assert.equal(zonedToUtc('2026-12-06T15:00', 'UTC'), Date.UTC(2026, 11, 6, 15, 0));
  assert.equal(zonedToUtc('tomorrow', 'UTC'), null);
});

test('resolveDue takes minutes or a local time, and refuses the past or far future', () => {
  const now = Date.UTC(2026, 11, 6, 16, 0); // 9:00 in Denver
  assert.equal(resolveDue({ in_minutes: 20 }, 'America/Denver', now), now + 20 * 60000);
  assert.equal(resolveDue({ at: '2026-12-06T15:00' }, 'America/Denver', now), Date.UTC(2026, 11, 6, 22, 0));
  assert.equal(resolveDue({ at: '2026-12-06T08:00' }, 'America/Denver', now), null); // an hour ago
  assert.equal(resolveDue({ at: '2028-01-01T08:00' }, 'America/Denver', now), null);
  assert.equal(resolveDue({}, 'UTC', now), null);
  assert.equal(localLabel(Date.UTC(2026, 11, 6, 22, 0), 'America/Denver', now), '3:00 PM today');
});

test('only usable reminder requests survive', () => {
  assert.deepEqual(cleanRequests({ remind: { text: '  send   the newsletter ', at: '2026-12-06T15:00' } }),
    { remind: { text: 'send the newsletter', in_minutes: undefined, at: '2026-12-06T15:00' } });
  assert.deepEqual(cleanRequests({ remind: { text: 'no time' } }), {});
  assert.deepEqual(cleanRequests({ timer: { minutes: 25, label: 'Focus', focus: true } }), { timer: { minutes: 25, label: 'Focus', focus: true } });
  assert.deepEqual(cleanRequests({ timer: { minutes: 0 } }), {});
  assert.deepEqual(cleanRequests({ cancel: ['3', 'x', 4] }), { cancel: [3, 4] });
  // parseReply keeps them for the Worker, and the browser never sees the raw fields
  assert.ok(parseReply({ content: [{ type: 'tool_use', name: 'express', input: { say: 'Okay!', emotion: 'happy', timer: { minutes: 10 } } }] }).requests.timer);
});

test('applyRequests creates reminders and timers and cancels by id', async () => {
  const db = await makeDB(), now = Date.UTC(2026, 11, 6, 16, 0);
  const a = await applyRequests(db, 'owner', { remind: { text: 'call Mom', in_minutes: 30 }, timer: { minutes: 25, label: 'Focus', focus: true } }, 'America/Denver', now);
  assert.equal(a.reminders.length, 2);
  assert.deepEqual(a.reminders.map(r => [r.text, r.kind, r.focus]), [['call Mom', 'reminder', false], ['Focus', 'timer', true]]);
  const b = await applyRequests(db, 'owner', { cancel: [a.reminders[0].id] }, 'America/Denver', now);
  assert.deepEqual(b.cancelled, [a.reminders[0].id]);
  assert.deepEqual((await listReminders(db, 'owner', now)).map(r => r.text), ['Focus']);
  assert.match(remindersPrompt([{ id: 2, text: 'Focus', due_at: now + 25 * 60000 }], 'America/Denver', now), /\[2\] 9:25 AM today: Focus/);
});

// ---------- API ----------
test('reminders API: add, list with check-in, snooze, mark done, delete', async () => {
  const DB = await makeDB(), e = env({ DB });
  let res = await worker.fetch(call('POST', '/api/reminders', { text: 'water plants', inMinutes: 5 }), e);
  const { reminder } = await res.json();
  assert.equal(reminder.text, 'water plants');
  res = await worker.fetch(call('GET', '/api/reminders?device=device-123&visible=1'), e);
  const listed = await res.json();
  assert.equal(listed.reminders.length, 1);
  assert.ok(Number.isFinite(listed.now));
  assert.ok(await DB.prepare('SELECT 1 FROM presence WHERE device = ?').bind('device-123').first());

  res = await worker.fetch(call('PATCH', `/api/reminders/${reminder.id}`, { snoozeMinutes: 10 }), e);
  assert.ok((await res.json()).reminder.dueAt > reminder.dueAt);
  res = await worker.fetch(call('PATCH', `/api/reminders/${reminder.id}`, { done: true }), e);
  assert.ok((await res.json()).reminder.doneAt);
  assert.equal((await (await worker.fetch(call('GET', '/api/reminders'), e)).json()).reminders.length, 0);
  assert.equal((await worker.fetch(call('DELETE', `/api/reminders/${reminder.id}`), e)).status, 200);
  assert.equal((await worker.fetch(call('POST', '/api/reminders', { text: 'x' }), e)).status, 400);
  assert.equal((await worker.fetch(call('GET', '/api/reminders'), env())).status, 503);
});

test('a chat reply that sets a reminder returns it to the browser', async () => {
  const DB = await makeDB();
  globalThis.fetch = async () => Response.json({ content: [{ type: 'tool_use', name: 'express', input: { say: 'Got it, three o\'clock!', emotion: 'happy', remind: { text: 'send the newsletter', in_minutes: 60 } } }] });
  const res = await worker.fetch(call('POST', '/api/chat', { messages: [{ role: 'user', content: 'remind me in an hour to send the newsletter' }] }),
    env({ DB, ANTHROPIC_API_KEY: 'k', WEB_SEARCH: 'off' }), { waitUntil() {} });
  const body = await res.json();
  assert.equal(body.reminders[0].text, 'send the newsletter');
  assert.equal(body.requests, undefined);
});

// ---------- push ----------
test('VAPID header is a valid ES256 JWT for the push service origin', async () => {
  const DB = await makeDB();
  const keys = await vapidKeys(DB);
  assert.equal((await vapidKeys(DB)).publicKey, keys.publicKey, 'keys are generated once and reused');
  const h = await vapidHeader('https://web.push.apple.com/abc123', keys, 'https://pip.example');
  const [, jwt, k] = /^vapid t=([^,]+), k=(.+)$/.exec(h);
  assert.equal(k, keys.publicKey);
  const [head, claims, sig] = jwt.split('.');
  const dec = s => JSON.parse(Buffer.from(s, 'base64url').toString());
  assert.deepEqual(dec(head), { typ: 'JWT', alg: 'ES256' });
  assert.equal(dec(claims).aud, 'https://web.push.apple.com');
  const pub = await crypto.subtle.importKey('raw', Buffer.from(keys.publicKey, 'base64url'), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, Buffer.from(sig, 'base64url'), new TextEncoder().encode(`${head}.${claims}`)));
});

test('the cron pushes due reminders only when no screen is open, once, and drops dead subscriptions', async () => {
  const DB = await makeDB(), now = Date.now();
  const sent = [];
  globalThis.fetch = async (url, init) => { sent.push({ url, init }); return new Response(null, { status: url.includes('gone') ? 410 : 201 }); };
  await worker.fetch(call('POST', '/api/push/subscribe', { subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc' } }), env({ DB }));
  await worker.fetch(call('POST', '/api/push/subscribe', { subscription: { endpoint: 'https://push.example/gone' } }), env({ DB }));
  await DB.prepare('INSERT INTO reminders (text, due_at, created_at) VALUES (?, ?, ?)').bind('stretch', now - 1000, now - 60000).run();

  await checkIn(DB, 'owner', 'screen-abc', now - 10000);                    // a screen is open: it will ring it
  assert.deepEqual(await pushDue(DB, 'https://pip.example', now), { due: 1, pushed: 0 });
  assert.equal(sent.length, 0);

  await DB.prepare('DELETE FROM presence').run();                  // nobody watching: push
  const r = await pushDue(DB, 'https://pip.example', now);
  assert.deepEqual(r, { due: 1, pushed: 1 });
  assert.equal(sent.length, 2);
  assert.match(sent[0].init.headers.Authorization, /^vapid t=/);
  assert.equal((await DB.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').first()).n, 1, '410 subscription removed');
  assert.deepEqual(await pushDue(DB, 'https://pip.example', now + 60000), { due: 0, pushed: 0 }, 'pushed only once');

  // the service worker can read what was just pushed
  const pending = await (await worker.fetch(call('GET', '/api/push/pending'), env({ DB }))).json();
  assert.deepEqual(pending.reminders.map(x => x.text), ['stretch']);
});

test('scheduled handler runs the push check', async () => {
  const DB = await makeDB(), jobs = [];
  await worker.scheduled({}, env({ DB }), { waitUntil: p => jobs.push(p) });
  await Promise.all(jobs);
  assert.equal(jobs.length, 1);
});

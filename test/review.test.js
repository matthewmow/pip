// Fixes from the December 2026 code review: nothing left behind when a person is removed,
// a failing summary isn't retried forever, daily housekeeping, and the token-use log line.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDB } from './helpers/db.js';
import { logUsage } from '../src/worker.js';
import { addMember, removeMember } from '../src/people.js';
import { saveTurn, staleConversations, summarize } from '../src/memory.js';
import { addJournal } from '../src/journal.js';
import { addUsage, putSettings } from '../src/settings.js';
import { addReminder, checkIn, saveSubscription, removeSubscription, tidyUp } from '../src/reminders.js';

const DAY = 86400000;
const count = (db, table, where = '1 = 1', ...args) => db.raw.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).get(...args).n;

test('removing a person clears every table that holds their data (any new table with user_id included)', async () => {
  const db = await makeDB(), ellie = 'ellie@example.com';
  for (const uid of [ellie, 'owner']) {
    await saveTurn(db, uid, `conv-${uid === 'owner' ? 'owner' : 'ellie'}-0001`, 'hi', { say: 'hello', emotion: 'happy', remember: ['Likes cats.'] });
    await addJournal(db, uid, 'home', 'A good day.');
    await addUsage(db, uid, 'chats', 1);
    await putSettings(db, uid, { color: 'pink' });
    await addReminder(db, uid, { text: 'Call', dueAt: Date.now() + 1000 });
    await checkIn(db, uid, `device-${uid === 'owner' ? 'o' : 'e'}-123`);
    await saveSubscription(db, uid, `https://push.example/${uid === 'owner' ? 'owner' : 'ellie'}-endpoint`);
    db.raw.prepare("INSERT INTO diary (user_id, profile, day, text, messages, created_at) VALUES (?, 'home', '2026-12-01', 'x', 2, 1)").run(uid);
    db.raw.prepare('INSERT INTO reply_log (id, user_id, at) VALUES (?, ?, 1)').run(`log-${uid}`, uid);
    db.raw.prepare('INSERT INTO wake_log (user_id, at) VALUES (?, 1)').run(uid);
  }
  await addMember(db, ellie, 'Ellie');
  await removeMember(db, ellie);
  const tables = db.raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(t => t.name)
    .filter(t => db.raw.prepare(`PRAGMA table_info(${t})`).all().some(c => c.name === 'user_id'));
  assert.ok(tables.includes('journal') && tables.includes('usage') && tables.length >= 10, tables.join());
  for (const t of tables) {
    assert.equal(count(db, t, 'user_id = ?', ellie), 0, `${t} still has the removed person's rows`);
    assert.ok(count(db, t, "user_id = 'owner'") > 0, `${t}: the owner's rows are untouched`);
  }
  assert.equal(count(db, 'messages'), 2, 'only the owner\'s messages are left');
});

test('a summary that keeps failing is tried three times, then left until the conversation moves on', async () => {
  const db = await makeDB(), old = Date.now() - 2 * 3600e3;
  await saveTurn(db, 'owner', 'conv-stuck-0001', 'hi', { say: 'hello', emotion: 'happy' }, old);
  let calls = 0;
  const failing = async () => { calls++; return null; };
  for (let i = 0; i < 5; i++) for (const c of await staleConversations(db)) await summarize(db, c.user_id, c.id, failing);
  assert.equal(calls, 3);
  assert.deepEqual(await staleConversations(db), []);
  await saveTurn(db, 'owner', 'conv-stuck-0001', 'more', { say: 'ok', emotion: 'happy' }, old + 1000); // a new message: try again
  assert.equal((await staleConversations(db)).length, 1);
  await summarize(db, 'owner', 'conv-stuck-0001', async () => ({ summary: 'Said hi.', new_facts: [], outdated_fact_ids: [] }));
  assert.deepEqual(await staleConversations(db), []);
  assert.equal(db.raw.prepare("SELECT summary, summary_tries FROM conversations WHERE id = 'conv-stuck-0001'").get().summary, 'Said hi.');
});

test('daily tidy-up removes stale check-ins, old counters and long-finished reminders, and nothing else', async () => {
  const db = await makeDB(), now = Date.now();
  await checkIn(db, 'owner', 'device-old-1', now - 8 * DAY);
  await checkIn(db, 'owner', 'device-new-1', now - 1000);
  await addUsage(db, 'owner', 'chats', 1, now - 61 * DAY);
  await addUsage(db, 'owner', 'chats', 1, now);
  await addReminder(db, 'owner', { text: 'ancient', dueAt: now - 40 * DAY }, now - 41 * DAY);
  await addReminder(db, 'owner', { text: 'yesterday', dueAt: now - DAY }, now - 2 * DAY);
  await addReminder(db, 'owner', { text: 'next week', dueAt: now + 7 * DAY }, now);
  await saveTurn(db, 'owner', 'conv-old-00001', 'hi', { say: 'hello', emotion: 'happy', remember: ['Old fact.'] }, now - 400 * DAY);
  await tidyUp(db, now);
  assert.deepEqual(db.raw.prepare('SELECT device FROM presence').all().map(r => r.device), ['device-new-1']);
  assert.equal(count(db, 'usage'), 1);
  assert.deepEqual(db.raw.prepare('SELECT text FROM reminders ORDER BY due_at').all().map(r => r.text), ['yesterday', 'next week']);
  assert.equal(count(db, 'messages'), 2, 'conversations are kept');
  assert.equal(count(db, 'facts'), 1, 'facts are kept');
});

test('a browser can only remove its own person\'s notification subscription', async () => {
  const db = await makeDB(), ep = 'https://push.example/ellie-endpoint-1';
  await saveSubscription(db, 'ellie@example.com', ep);
  await removeSubscription(db, ep, 'owner');
  assert.equal(count(db, 'push_subscriptions'), 1);
  await removeSubscription(db, ep, 'ellie@example.com');
  assert.equal(count(db, 'push_subscriptions'), 0);
});

test('each reply logs one usage line, with cache reads', () => {
  const lines = [], log = console.log;
  console.log = (...a) => lines.push(a);
  try {
    logUsage('claude-haiku-5-5', { input_tokens: 420, cache_read_input_tokens: 5100, cache_creation_input_tokens: 0, output_tokens: 80, server_tool_use: { web_search_requests: 1 } });
    logUsage('claude-haiku-5-5', null);
  } finally { console.log = log; }
  assert.equal(lines.length, 1);
  assert.equal(lines[0][0], 'usage');
  assert.deepEqual(JSON.parse(lines[0][1]), { model: 'claude-haiku-5-5', input: 420, cache_read: 5100, cache_write: 0, output: 80, searches: 1 });
});

test('reply log: both halves land in one row whichever arrives first, numbers only, per person', async () => {
  const { logServerSide, logScreenSide } = await import('../src/replylog.js');
  const db = await makeDB();
  const server = { at: 1000, profile: 'home', model: 'claude-haiku-5-5', ms: { prep: 120, firstWord: 900, total: 1800, searched: true }, usage: { input_tokens: 400, cache_read_input_tokens: 5000, output_tokens: 90 } };
  await logServerSide(db, 'owner', 'reply-id-0001', server);
  assert.equal(await logScreenSide(db, 'owner', { id: 'reply-id-0001', via: 'voice', device: 'iPhone app<script>', heard: 1100, voice: 2400 }), true);
  await logScreenSide(db, 'owner', { id: 'reply-id-0002', via: 'typed', device: 'Windows', heard: 800, voice: null }); // screen first
  await logServerSide(db, 'owner', 'reply-id-0002', server);
  await logScreenSide(db, 'ellie@example.com', { id: 'reply-id-0001', via: 'typed', device: 'x', heard: 1, voice: 1 }); // someone else's id: ignored
  assert.equal(await logScreenSide(db, 'owner', { id: 'bad id!' }), false);
  const rows = db.raw.prepare('SELECT * FROM reply_log ORDER BY id').all();
  assert.equal(rows.length, 2);
  assert.deepEqual({ ...rows[0] }, { id: 'reply-id-0001', user_id: 'owner', at: 1000, profile: 'home', model: 'claude-haiku-5-5', prep_ms: 120, first_ms: 900, total_ms: 1800,
    searched: 1, tokens_in: 400, tokens_cached: 5000, tokens_out: 90, via: 'voice', device: 'iPhone appscript', heard_ms: 1100, voice_ms: 2400 });
  assert.deepEqual([rows[1].via, rows[1].heard_ms, rows[1].voice_ms, rows[1].first_ms, rows[1].model], ['typed', 800, null, 900, 'claude-haiku-5-5']);
});

test('Haiku answers without hidden thinking; if the API ever refuses that, the reply still comes', async () => {
  const { default: worker, thinkingFor } = await import('../src/worker.js');
  assert.deepEqual(thinkingFor({}, 'claude-haiku-5-5'), { type: 'disabled' });
  assert.equal(thinkingFor({ HAIKU_THINKING: 'on' }, 'claude-haiku-5-5'), undefined);
  assert.equal(thinkingFor({}, 'claude-sonnet-5-5'), undefined, 'Sonnet keeps thinking');
  const sent = [];
  const reply = { content: [{ type: 'tool_use', name: 'express', input: { emotion: 'happy', say: 'Hi!' } }] };
  const env = { ANTHROPIC_API_KEY: 'k', WEB_SEARCH: 'off', ASSETS: { fetch: async () => new Response('') } };
  const req = () => new Request('http://local/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] }) });
  globalThis.fetch = async (url, init) => { sent.push(JSON.parse(init.body)); return new Response(JSON.stringify(reply)); };
  assert.equal((await (await worker.fetch(req(), env, {})).json()).say, 'Hi!');
  assert.deepEqual(sent[0].thinking, { type: 'disabled' });
  assert.equal(sent[0].output_config.effort, 'low', 'disabled is only allowed at effort high or below');
  sent.length = 0;
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body); sent.push(body);
    return body.thinking ? new Response('{"error":{"message":"thinking: not supported"}}', { status: 400 }) : new Response(JSON.stringify(reply));
  };
  const errors = console.error; console.error = () => {};
  try { assert.equal((await (await worker.fetch(req(), env, {})).json()).say, 'Hi!'); } finally { console.error = errors; }
  assert.equal(sent.length, 2);
  assert.equal(sent[1].thinking, undefined, 'asked again without it');
});

test('wake log: one row per report, numbers only, nothing when the wake word was off', async () => {
  const { logWake } = await import('../src/replylog.js');
  const db = await makeDB();
  assert.equal(await logWake(db, 'owner', { listening: 280, paused: 15, armed: 5, speech: 12, wakes: 3, refused: 1, gain: 2.4, sensitivity: 'high', device: 'iPhone app' }, 'work', 5000), true);
  assert.equal(await logWake(db, 'owner', { listening: 0, paused: 0, armed: 0, off: 300 }), true); // off all along: nothing saved
  assert.equal(await logWake(db, 'owner', null), false);
  const rows = db.raw.prepare('SELECT * FROM wake_log').all().map(r => ({ ...r }));
  assert.deepEqual(rows, [{ user_id: 'owner', device: 'iPhone app', at: 5000, profile: 'work', sensitivity: 'high', listening_s: 280, paused_s: 15, armed_s: 5, speech: 12, wakes: 3, refused: 1, gain: 2.4 }]);
});

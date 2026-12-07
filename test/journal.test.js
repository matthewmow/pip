// The personal journal and the guided meditation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import worker, { parseReply } from '../src/worker.js';
import { addJournal, listJournal, deleteJournal, journalSummary, journalRange, journalPrompt, MAX_ENTRY_CHARS } from '../src/journal.js';
import { cleanMeditation, speakSeconds, MAX_MINUTES } from '../src/meditation.js';
import { createMeditation } from '../public/meditation.js';

// A D1 lookalike over node:sqlite (with run() meta, like D1).
const plain = r => (r ? { ...r } : null);
class Stmt {
  constructor(db, sql) { this.db = db; this.sql = sql; this.args = []; }
  bind(...args) { this.args = args; return this; }
  async all() { return { results: this.db.prepare(this.sql).all(...this.args).map(plain) }; }
  async first() { return plain(this.db.prepare(this.sql).get(...this.args)); }
  async run() { const r = this.db.prepare(this.sql).run(...this.args); return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; }
  exec() { return /^\s*select/i.test(this.sql) ? this.all() : this.run(); }
}
async function makeDB() {
  const db = new DatabaseSync(':memory:');
  for (const f of (await readdir(new URL('../migrations/', import.meta.url))).filter(n => n.endsWith('.sql')).sort()) db.exec(await readFile(new URL(`../migrations/${f}`, import.meta.url), 'utf8'));
  return { prepare: sql => new Stmt(db, sql), async batch(stmts) { const out = []; for (const s of stmts) out.push(await s.exec()); return out; } };
}

const DAY = 86400000, NOW = Date.parse('2026-12-07T20:00:00Z');

test('entries are saved per person, with the local day, and work sees only work', async () => {
  const db = await makeDB();
  const a = await addJournal(db, 'owner', 'home', '  Griffin won his   game! ', 'America/Denver', NOW);
  assert.deepEqual([a.day, a.text], ['2026-12-07', 'Griffin won his game!']);
  await addJournal(db, 'owner', 'work', 'Shipped the camera.', 'UTC', NOW - 40 * DAY);
  await addJournal(db, 'ellie@example.com', 'home', 'Not yours.', 'UTC', NOW);
  assert.equal(await addJournal(db, 'owner', 'home', '   ', 'UTC', NOW), null);
  assert.equal((await addJournal(db, 'owner', 'home', 'x'.repeat(5000), 'UTC', NOW)).text.length, MAX_ENTRY_CHARS);
  assert.equal((await listJournal(db, 'owner', 'home')).length, 3, 'home sees home and work');
  assert.deepEqual((await listJournal(db, 'owner', 'work')).map(e => e.text), ['Shipped the camera.']);
  assert.equal(await deleteJournal(db, 'owner', 'work', a.id), false, 'work can\'t delete a home entry');
  assert.equal(await deleteJournal(db, 'ellie@example.com', 'home', a.id), false, 'nobody else can');
  assert.equal(await deleteJournal(db, 'owner', 'home', a.id), true);
});

test('the prompt gets a summary every time, and the entries only when looking back', async () => {
  const db = await makeDB();
  assert.equal(await journalSummary(db, 'owner', 'home', 'UTC', NOW), null);
  await addJournal(db, 'owner', 'home', 'Started a journal.', 'UTC', NOW - 200 * DAY);
  await addJournal(db, 'owner', 'home', 'Pizza night.', 'UTC', NOW);
  const summary = await journalSummary(db, 'owner', 'home', 'UTC', NOW);
  assert.deepEqual([summary.count, summary.today], [2, ['Pizza night.']]);
  assert.match(journalPrompt({ summary }), /2 entries since .*Already saved today: "Pizza night\."/);
  const week = await journalRange(db, 'owner', 'home', 'week', 'UTC', NOW);
  assert.deepEqual(week.map(e => e.text), ['Pizza night.']);
  const year = await journalRange(db, 'owner', 'home', 'year', 'UTC', NOW);
  assert.deepEqual(year.map(e => e.text), ['Started a journal.', 'Pizza night.'], 'oldest first');
  assert.match(journalPrompt({ range: 'year', entries: year }), /last year[\s\S]*Started a journal/);
  assert.match(journalPrompt({ range: 'month', entries: [] }), /no entries/);
});

test('chat saves a journal entry, never echoes it, and reads entries back on request', async () => {
  const db = await makeDB();
  const calls = [];
  let input = { say: 'Saved! What a day.', emotion: 'happy', journal: { text: 'Best part: tacos with Dana.' } };
  globalThis.fetch = async (url, init) => { calls.push(JSON.parse(init.body)); return new Response(JSON.stringify({ content: [{ type: 'tool_use', name: 'express', input }] })); };
  const ask = body => worker.fetch(new Request('http://local/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages: [{ role: 'user', content: 'tacos with Dana' }], ...body }) }),
    { ANTHROPIC_API_KEY: 'k', MODEL: 'm', WEB_SEARCH: 'off', DB: db }, { waitUntil() {} });
  const r1 = await (await ask({})).json();
  assert.equal(r1.journalSaved, true);
  assert.equal(r1.journal, undefined, 'the entry text stays on the server');
  assert.equal((await listJournal(db, 'owner', 'home'))[0].text, 'Best part: tacos with Dana.');
  input = { say: 'Here\'s your week…', emotion: 'happy' };
  await ask({ journalRange: 'week' });
  assert.match(calls[1].system.map(s => s.text).join('\n'), /look back at their journal[\s\S]*tacos with Dana/);
  await ask({ journalRange: 'forever' });
  assert.doesNotMatch(calls[2].system.map(s => s.text).join('\n'), /look back at their journal/);
  assert.equal(parseReply({ content: [{ type: 'tool_use', name: 'express', input: { say: 'x', emotion: 'happy', journal_look: 'year' } }] }).journalLook, 'year');
});

test('a meditation script is cleaned and its pauses fit the time asked for', () => {
  const m = cleanMeditation({ minutes: 5, steps: [{ say: 'Get comfortable.', pause: 10 }, { say: 'Breathe in slowly, and out.', pause: 30 }, { say: '' }, { say: 'Come back gently.', pause: 60 }] });
  assert.equal(m.minutes, 5);
  assert.equal(m.steps.length, 3, 'empty steps dropped');
  const total = m.steps.reduce((t, s) => t + s.pause + speakSeconds(s.say), 0);
  assert.ok(total > 280 && total <= 305, `about 5 minutes (${Math.round(total)} s)`);
  assert.ok(m.steps[2].pause <= 8, 'ends gently, not in a long silence');
  assert.ok(m.steps[1].pause > m.steps[0].pause, 'keeps the shape of the pauses Claude chose');
  assert.equal(cleanMeditation({ minutes: 999, steps: [{ say: 'hi' }] }).minutes, MAX_MINUTES);
  assert.equal(cleanMeditation({ minutes: 5, steps: [] }), null);
  assert.equal(cleanMeditation('nope'), null);
});

test('the meditation runner speaks each step, waits out the pauses, and stops on demand', async () => {
  const said = [], ends = [];
  const med = createMeditation({ speak: async t => { said.push(t); }, wait: async () => {}, onEnd: done => ends.push(done) });
  await med.start({ minutes: 1, steps: [{ say: 'one', pause: 2 }, { say: 'two', pause: 0 }] });
  assert.deepEqual(said, ['one', 'two']);
  assert.deepEqual(ends, [true]);
  assert.equal(med.active, false);

  const said2 = [], ends2 = [];
  let release;
  const med2 = createMeditation({ speak: async t => { said2.push(t); }, wait: () => new Promise(r => { release = r; }), onEnd: done => ends2.push(done) });
  const running = med2.start({ minutes: 3, steps: [{ say: 'one', pause: 60 }, { say: 'two', pause: 60 }] });
  await Promise.resolve();
  med2.stop();
  release();
  await running;
  assert.deepEqual(said2, ['one'], 'stopped during the first pause');
  assert.deepEqual(ends2, [false]);
});

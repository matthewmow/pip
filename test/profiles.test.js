// Home and work modes, skills, the brain setting and prompt caching. D1 is Node's SQLite running
// the real migrations; Claude is mocked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import worker, { systemParts, parseReply, chooseModel, PERSONALITIES } from '../src/worker.js';
import { saveTurn, loadMemory, listMemory, editFact, deleteFact, forgetEverything, summarize } from '../src/memory.js';
import { getSettings, putSettings } from '../src/settings.js';
import { addReminder, listReminders, checkIn, pushDue } from '../src/reminders.js';
import { EYE_COLORS, SKILLS, skillsPrompt } from '../src/skills.js';
import { COLORS } from '../public/face.js';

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
    async batch(stmts) {
      db.exec('BEGIN');
      try { const out = []; for (const s of stmts) out.push(await s.exec()); db.exec('COMMIT'); return out; }
      catch (e) { db.exec('ROLLBACK'); throw e; }
    },
  };
}
const ctx = () => { const jobs = []; return { waitUntil: p => jobs.push(p), settle: () => Promise.all(jobs) }; };
const env = extra => ({ ANTHROPIC_API_KEY: 'k', MODEL: 'claude-haiku-5-5', WEB_SEARCH: 'off', ASSETS: { fetch: async () => new Response('') }, ...extra });
const req = (path, { method = 'GET', body, profile } = {}) => new Request('http://local' + path, {
  method, headers: { 'content-type': 'application/json', ...(profile && { 'x-pip-profile': profile }) }, body: body ? JSON.stringify(body) : undefined,
});
function mockClaude(reply = { emotion: 'happy', say: 'Hi!' }) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body); calls.push(body);
    const name = body.tool_choice?.name || 'express';
    return new Response(JSON.stringify({ content: [{ type: 'tool_use', name, input: name === 'express' ? reply : { summary: 'Talked shop.', new_facts: ['Leads standup on Mondays.'], outdated_fact_ids: [1] } }] }));
  };
  return calls;
}
const sysText = body => body.system.map(b => b.text).join('\n');

// ---------- memory ----------
async function seed(db) {
  await saveTurn(db, 'owner', 'home-conv-1', 'my dog is Fletcher', { say: 'Aw!', emotion: 'love', remember: ['Has a dog named Fletcher.'] });
  await saveTurn(db, 'owner', 'work-conv-1', 'I coach MSBA students', { say: 'Cool!', emotion: 'happy', remember: ['Coaches MSBA students.'] }, Date.now(), { profile: 'work' });
  await saveTurn(db, 'owner', 'home-conv-2', 'call me Matt', { say: 'Hi Matt!', emotion: 'happy', remember: ['Goes by Matt.'] }, Date.now(), { onboarding: true });
}

test('home sees every fact; work sees only work and shared facts; first-run answers are shared', async () => {
  const db = await makeDB();
  await seed(db);
  const scopes = Object.fromEntries(db.raw.prepare('SELECT text, scope FROM facts').all().map(r => [r.text, r.scope]));
  assert.deepEqual(scopes, { 'Has a dog named Fletcher.': 'home', 'Coaches MSBA students.': 'work', 'Goes by Matt.': 'both' });
  assert.equal((await loadMemory(db, 'owner', '', 'home')).facts.length, 3);
  assert.deepEqual((await loadMemory(db, 'owner', '', 'work')).facts.map(f => f.text), ['Coaches MSBA students.', 'Goes by Matt.']);
  const page = await listMemory(db, 'owner', 'work');
  assert.deepEqual(page.conversations.map(c => c.id), ['work-conv-1']);
  assert.ok(page.facts.every(f => f.scope !== 'home'));
});

test('work can\'t forget, edit or wipe home facts; home can move a fact to work', async () => {
  const db = await makeDB();
  await seed(db);
  const dog = db.raw.prepare("SELECT id FROM facts WHERE text LIKE '%Fletcher%'").get().id;
  await saveTurn(db, 'owner', 'work-conv-2', 'forget the dog', { say: 'Done', emotion: 'neutral', forget: [dog] }, Date.now(), { profile: 'work' });
  await deleteFact(db, 'owner', dog, 'work');
  assert.equal(await editFact(db, 'owner', dog, { text: 'x' }, Date.now(), 'work'), null);
  await forgetEverything(db, 'owner', 'work');
  const left = db.raw.prepare('SELECT text FROM facts ORDER BY id').all().map(r => r.text);
  assert.deepEqual(left, ['Has a dog named Fletcher.', 'Goes by Matt.'], 'work wipe keeps home and shared facts');
  assert.equal(db.raw.prepare("SELECT COUNT(*) n FROM conversations WHERE profile = 'work'").get().n, 0);
  const moved = await editFact(db, 'owner', dog, { scope: 'both' }, Date.now(), 'home');
  assert.equal(moved.scope, 'both');
  assert.equal(await editFact(db, 'owner', dog, { scope: 'office' }), null, 'unknown scope refused');
});

test('summaries stay in their own profile: a work summary only sees and adds work facts', async () => {
  const db = await makeDB();
  await seed(db);
  mockClaude();
  const callClaude = async ({ messages }) => {
    assert.doesNotMatch(messages[0].content, /Fletcher/, 'home facts never reach a work summary');
    return { summary: 'Talked shop.', new_facts: ['Leads standup on Mondays.'], outdated_fact_ids: [1] }; // 1 = the home dog fact
  };
  await summarize(db, 'owner', 'work-conv-1', callClaude);
  const facts = Object.fromEntries(db.raw.prepare('SELECT text, scope FROM facts').all().map(r => [r.text, r.scope]));
  assert.equal(facts['Leads standup on Mondays.'], 'work');
  assert.equal(facts['Has a dog named Fletcher.'], 'home', 'a work summary can\'t delete a home fact');
});

test('chat at work: work memory, work guardrails, work reminders; the browser\'s profile header decides', async () => {
  const db = await makeDB();
  await seed(db);
  await addReminder(db, 'owner', { text: 'Feed Fletcher', dueAt: Date.now() + 3600e3 });
  const calls = mockClaude({ emotion: 'happy', say: 'On it!', remind: { text: 'Standup', in_minutes: 10 } });
  const c = ctx();
  const res = await worker.fetch(req('/api/chat', { method: 'POST', profile: 'work', body: { conversationId: 'work-conv-9', messages: [{ role: 'user', content: 'remind me about standup' }] } }), env({ DB: db }), c);
  await c.settle();
  const out = await res.json();
  const sys = sysText(calls[0]);
  assert.match(sys, /At work/);
  assert.match(sys, /Coaches MSBA students/);
  assert.doesNotMatch(sys, /Fletcher/, 'no home facts or home reminders at work');
  assert.equal(out.reminders[0].text, 'Standup');
  assert.equal(db.raw.prepare("SELECT profile FROM reminders WHERE text = 'Standup'").get().profile, 'work');
  assert.equal(db.raw.prepare("SELECT profile FROM conversations WHERE id = 'work-conv-9'").get().profile, 'work');
  // and at home, everything
  const calls2 = mockClaude();
  await worker.fetch(req('/api/chat', { method: 'POST', body: { messages: [{ role: 'user', content: 'hi' }] } }), env({ DB: db }), ctx());
  assert.match(sysText(calls2[0]), /Fletcher/);
  assert.doesNotMatch(sysText(calls2[0]), /At work/);
});

// ---------- settings ----------
test('work settings start as home\'s, can be changed separately, and can be set back to the default', async () => {
  const db = await makeDB();
  await putSettings(db, 'owner', { personality: 'snarky', color: 'green', speak: 'off' });
  assert.deepEqual(await getSettings(db, 'owner', 'work'), { personality: 'snarky', color: 'green', speak: 'off' }, 'inherits home');
  await putSettings(db, 'owner', { personality: 'sunny', color: null, speak: 'on' }, Date.now(), 'work');
  assert.deepEqual(await getSettings(db, 'owner', 'work'), { personality: 'sunny', speak: 'on' }, 'work: own personality, default colour; speak is shared');
  assert.deepEqual(await getSettings(db, 'owner', 'home'), { personality: 'snarky', color: 'green', speak: 'on' }, 'home untouched (speak shared)');
  assert.deepEqual((await putSettings(db, 'owner', { brain: 'genius' })).error, 'Invalid value for brain.');
});

test('settings API reads and writes the profile in the header', async () => {
  const db = await makeDB();
  await worker.fetch(req('/api/settings', { method: 'PUT', profile: 'work', body: { settings: { color: 'purple' } } }), env({ DB: db }));
  const work = await (await worker.fetch(req('/api/settings', { profile: 'work' }), env({ DB: db }))).json();
  const home = await (await worker.fetch(req('/api/settings'), env({ DB: db }))).json();
  assert.equal(work.settings.color, 'purple');
  assert.equal(work.profile, 'work');
  assert.equal(home.settings.color, undefined);
});

// ---------- reminders ----------
test('a work screen doesn\'t ring (or stop the push for) a home reminder', async () => {
  const db = await makeDB();
  const now = Date.now();
  await addReminder(db, 'owner', { text: 'Call Dana', dueAt: now - 1000 }, now - 60000);
  await addReminder(db, 'owner', { text: 'Standup', dueAt: now + 60000, profile: 'work' }, now - 60000);
  assert.deepEqual((await listReminders(db, 'owner', now, 'work')).map(r => r.text), ['Standup']);
  assert.deepEqual((await listReminders(db, 'owner', now, 'home')).map(r => r.text), ['Call Dana']);
  await checkIn(db, 'owner', 'work-screen-1', now - 5000, 'work'); // only a work screen is open
  globalThis.fetch = async () => new Response('', { status: 201 });
  const r = await pushDue(db, 'https://pip.example', now);
  assert.equal(r.due, 1);
  assert.equal(db.raw.prepare("SELECT fired_at FROM reminders WHERE text = 'Call Dana'").get().fired_at, now, 'home reminder went to the phone');
});

// ---------- skills, restyle, sign ----------
test('eye colours Pip can switch to match the face', () => {
  assert.deepEqual(EYE_COLORS, Object.keys(COLORS));
});

test('restyle and sign pass to the browser, validated', () => {
  const tool = (input) => parseReply({ content: [{ type: 'tool_use', name: 'express', input: { emotion: 'happy', say: 'Ta-da!', ...input } }] });
  assert.deepEqual(tool({ restyle: { color: 'pink', personality: 'snarky' } }).restyle, { color: 'pink', personality: 'snarky' });
  assert.equal(tool({ restyle: { color: 'plaid', personality: 'grumpy' } }).restyle, undefined);
  assert.equal(tool({ sign: '  You 3 ·   Pip 1 ' }).sign, 'You 3 · Pip 1');
  assert.equal(tool({ sign: 'x'.repeat(80) }).sign.length, 40);
});

test('skills appear in the stable prompt; the rock-paper-scissors throw is in the live part', () => {
  const { stable, live } = systemParts('Pip', 'playful', { rpsThrow: 'paper' });
  assert.match(stable, /Rock-paper-scissors/);
  assert.match(stable, /Eye colors: cyan, blue/);
  assert.doesNotMatch(stable, /paper\.$/m);
  assert.match(live, /your throw this turn is paper/);
  for (const p of Object.keys(PERSONALITIES)) assert.match(skillsPrompt('home', { personalities: Object.keys(PERSONALITIES) }), new RegExp(p));
  assert.ok(SKILLS.every(s => s.id && s.name && ['home', 'work', 'both'].includes(s.where)));
  const a = systemParts('Pip', 'playful', { now: 1, rpsThrow: 'rock' }), b = systemParts('Pip', 'playful', { now: 9e12, rpsThrow: 'scissors' });
  assert.equal(a.stable, b.stable, 'time and throw never change the cached part');
});

// ---------- brain and caching ----------
test('smart brain uses Sonnet for the owner only; the stable prompt is marked for caching', async () => {
  assert.equal(chooseModel({}, 'smart', true), 'claude-sonnet-5-5');
  assert.equal(chooseModel({ SMART_MODEL: 'x' }, 'smart', true), 'x');
  assert.equal(chooseModel({}, 'smart', false), 'claude-haiku-5-5');
  assert.equal(chooseModel({ MODEL: 'm' }, 'quick', true), 'm');
  const calls = mockClaude();
  await worker.fetch(req('/api/chat', { method: 'POST', body: { brain: 'smart', messages: [{ role: 'user', content: 'hi' }] } }), env({ WEB_SEARCH: undefined }), ctx());
  assert.equal(calls[0].model, 'claude-sonnet-5-5');
  assert.equal(calls[0].tools[0].type, 'web_search_20260209', 'search version follows the chosen model');
  assert.deepEqual(calls[0].system[0].cache_control, { type: 'ephemeral' });
  assert.equal(calls[0].system[1].cache_control, undefined);
});

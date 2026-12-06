// Memory and streaming tests. D1 is stood in for by Node's built-in SQLite running the real
// migration, so the SQL is exercised for real. Claude is mocked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import worker, { partialString } from '../src/worker.js';
import { saveTurn, loadMemory, memoryPrompt } from '../src/memory.js';

// The system prompt is sent as [stable (cached), live] text blocks.
const sysText = body => (Array.isArray(body.system) ? body.system.map(b => b.text).join('\n') : body.system);

// ---------- a minimal D1 lookalike over node:sqlite ----------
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

// ---------- helpers ----------
const ctx = () => { const jobs = []; return { waitUntil: p => jobs.push(p), settle: () => Promise.all(jobs) }; };
const env = extra => ({
  ANTHROPIC_API_KEY: 'test-key', MODEL: 'test-model',
  ASSETS: { fetch: async () => new Response('face') }, ...extra,
});
const post = (path, body, headers = {}) => new Request('http://local' + path, {
  method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
});
const CONV = 'conv-0001-abcd';

// Mock Claude: `express` calls get `reply`, `save_memory` calls get `summary`.
function mockClaude({ reply = { emotion: 'happy', say: 'Hi!' }, summary } = {}) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push(body);
    const name = body.tool_choice?.name || 'express'; // chat uses tool_choice auto when search is on
    const input = name === 'save_memory' ? summary : reply;
    return new Response(JSON.stringify({ content: [{ type: 'tool_use', name, input }] }));
  };
  return calls;
}

// ---------- memory ----------
test('saveTurn stores messages and facts; loadMemory and the prompt show them with ids', async () => {
  const db = await makeDB();
  await saveTurn(db, 'owner', CONV, 'I love Utah football', { say: 'Go Utes!', emotion: 'happy', remember: ['  Likes   Utah football. ', ''] });
  const mem = await loadMemory(db, 'owner', 'other-conversation');
  assert.deepEqual(mem.facts, [{ id: 1, text: 'Likes Utah football.' }]);
  assert.equal(db.raw.prepare('SELECT COUNT(*) AS n FROM messages').get().n, 2);
  assert.match(memoryPrompt(mem, 'America/Denver'), /- \[1\] Likes Utah football\./);
  assert.match(memoryPrompt({ facts: [], summaries: [] }), /don't know anything/);
});

test('chat puts memory in the system prompt and saves what Claude chose to remember or forget', async () => {
  const db = await makeDB();
  await saveTurn(db, 'owner', 'old-conversation', 'I have a cat', { say: 'Nice!', emotion: 'happy', remember: ['Has a cat named Miso.'] });
  const calls = mockClaude({ reply: { emotion: 'happy', say: 'Go Utes!', remember: ['Likes Utah football.'], forget: [1] } });
  const c = ctx();
  const res = await worker.fetch(post('/api/chat', { conversationId: CONV, messages: [{ role: 'user', content: 'Utes fan here, and forget the cat' }] }), env({ DB: db }), c);
  await c.settle();
  assert.deepEqual(await res.json(), { say: 'Go Utes!', emotion: 'happy' }); // memory fields never reach the browser
  assert.match(sysText(calls[0]), /\[1\] Has a cat named Miso\./);
  const facts = db.raw.prepare('SELECT text FROM facts').all().map(r => r.text);
  assert.deepEqual(facts, ['Likes Utah football.']);
});

test('ending a conversation summarizes it and tidies facts', async () => {
  const db = await makeDB();
  await saveTurn(db, 'owner', CONV, 'My dog is Biscuit', { say: 'Hi Biscuit!', emotion: 'love', remember: ['Has a dog.'] });
  mockClaude({ summary: { summary: 'Talked about their dog Biscuit.', new_facts: ['Has a dog named Biscuit.'], outdated_fact_ids: [1] } });
  const c = ctx();
  const res = await worker.fetch(post('/api/memory/end', { conversationId: CONV }), env({ DB: db }), c);
  assert.equal(res.status, 200);
  await c.settle();
  assert.equal(db.raw.prepare('SELECT summary FROM conversations').get().summary, 'Talked about their dog Biscuit.');
  assert.deepEqual(db.raw.prepare('SELECT text FROM facts').all().map(r => r.text), ['Has a dog named Biscuit.']);
});

test('quiet conversations are summarized on the next chat', async () => {
  const db = await makeDB();
  await saveTurn(db, 'owner', 'old-conversation', 'hello', { say: 'hi', emotion: 'happy' }, Date.now() - 60 * 60 * 1000);
  const calls = mockClaude({ summary: { summary: 'Said hello.', new_facts: [], outdated_fact_ids: [] } });
  const c = ctx();
  await worker.fetch(post('/api/chat', { conversationId: CONV, messages: [{ role: 'user', content: 'hey' }] }), env({ DB: db }), c);
  await c.settle();
  assert.ok(calls.some(b => b.tool_choice.name === 'save_memory'));
  const row = db.raw.prepare("SELECT summary FROM conversations WHERE id = 'old-conversation'").get();
  assert.equal(row.summary, 'Said hello.');
});

test('memory API lists, adds, edits and deletes, behind the access token', async () => {
  const db = await makeDB();
  const e = env({ DB: db, ACCESS_TOKEN: 'secret' });
  const auth = { 'x-access-token': 'secret' };
  const call = (method, path, body) => worker.fetch(new Request('http://local' + path, {
    method, headers: { 'content-type': 'application/json', ...auth }, body: body && JSON.stringify(body),
  }), e, ctx());

  assert.equal((await worker.fetch(new Request('http://local/api/memory'), e, ctx())).status, 401);
  const added = await (await call('POST', '/api/memory/facts', { text: 'Likes hiking.' })).json();
  assert.equal(added.text, 'Likes hiking.');
  assert.equal((await (await call('PATCH', `/api/memory/facts/${added.id}`, { text: 'Loves hiking.' })).json()).text, 'Loves hiking.');
  await saveTurn(db, 'owner', CONV, 'hi', { say: 'hello', emotion: 'happy' });
  let list = await (await call('GET', '/api/memory')).json();
  assert.equal(list.facts.length, 1);
  assert.equal(list.conversations[0].messages, 2);
  await call('DELETE', `/api/memory/conversations/${CONV}`);
  await call('DELETE', `/api/memory/facts/${added.id}`);
  list = await (await call('GET', '/api/memory')).json();
  assert.deepEqual(list, { facts: [], conversations: [], profile: 'home' });
  assert.equal((await call('POST', '/api/memory/facts', { text: '  ' })).status, 400);
});

test('without a DB binding, chat still works and the memory API says so', async () => {
  mockClaude();
  const res = await worker.fetch(post('/api/chat', { conversationId: CONV, messages: [{ role: 'user', content: 'hi' }] }), env(), ctx());
  assert.equal(res.status, 200);
  assert.equal((await worker.fetch(new Request('http://local/api/memory'), env(), ctx())).status, 503);
});

// ---------- streaming ----------
test('partialString reads strings from incomplete JSON, escapes included', () => {
  assert.equal(partialString('{"emotion":"hap', 'say'), null);
  assert.deepEqual(partialString('{"emotion":"hap', 'emotion'), { text: 'hap', done: false });
  assert.deepEqual(partialString('{"say": "He said \\"hi\\"\\n', 'say'), { text: 'He said "hi"\n', done: false });
  assert.deepEqual(partialString('{"say":"caf\\u00e9!"}', 'say'), { text: 'café!', done: true });
  assert.deepEqual(partialString('{"say":"half \\u00', 'say'), { text: 'half ', done: false });
});

test('streamed chat sends emotion first, then the line in pieces, then the final reply', async () => {
  const db = await makeDB();
  const json = '{"emotion": "happy", "say": "Oh hi! I\\u0027m Pip. Nice to \\"meet\\" you.", "remember": ["Likes robots."]}';
  const pieces = [json.slice(0, 15), json.slice(15, 30), json.slice(30, 41), json.slice(41, 60), json.slice(60)]; // splits inside escapes
  const sse = [
    { type: 'message_start', message: {} },
    { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', name: 'express', input: {} } },
    ...pieces.map(p => ({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: p } })),
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'tool_use' } },
    { type: 'message_stop' },
  ].map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
  let sent;
  globalThis.fetch = async (url, init) => {
    sent = JSON.parse(init.body);
    // deliver in awkward chunks to exercise the SSE parser
    const bytes = new TextEncoder().encode(sse);
    return new Response(new ReadableStream({ start(c) { for (let i = 0; i < bytes.length; i += 37) c.enqueue(bytes.slice(i, i + 37)); c.close(); } }));
  };
  const c = ctx();
  const res = await worker.fetch(post('/api/chat', { stream: true, conversationId: CONV, messages: [{ role: 'user', content: 'hi' }] }), env({ DB: db }), c);
  assert.equal(res.headers.get('content-type'), 'application/x-ndjson; charset=utf-8');
  const events = (await res.text()).trim().split('\n').map(l => JSON.parse(l));
  await c.settle();

  assert.equal(sent.stream, true);
  assert.equal(sent.tools.find(t => t.name === 'express').eager_input_streaming, true);
  assert.deepEqual(events[0], { t: 'emotion', emotion: 'happy' });
  const says = events.filter(e => e.t === 'say');
  assert.ok(says.length > 1, 'line arrives in more than one piece');
  assert.equal(says.map(e => e.text).join(''), 'Oh hi! I\'m Pip. Nice to "meet" you.');
  assert.deepEqual(events.at(-1), { t: 'done', say: 'Oh hi! I\'m Pip. Nice to "meet" you.', emotion: 'happy' });
  assert.deepEqual(db.raw.prepare('SELECT text FROM facts').all().map(r => r.text), ['Likes robots.']);
});

test('searches are announced, and a plain-text answer still comes through', async () => {
  const events = [
    { type: 'content_block_start', index: 0, content_block: { type: 'server_tool_use', name: 'web_search', input: {} } },
    { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{"query": "Utah Utes ' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: 'odds"}' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'content_block_start', index: 1, content_block: { type: 'web_search_tool_result', content: [] } },
    { type: 'content_block_stop', index: 1 },
    { type: 'content_block_start', index: 2, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 2, delta: { type: 'text_delta', text: 'Utah is favored ' } },
    { type: 'content_block_delta', index: 2, delta: { type: 'text_delta', text: 'by six.' } },
    { type: 'content_block_stop', index: 2 },
    { type: 'message_stop' },
  ].map(e => `data: ${JSON.stringify(e)}\n\n`).join('');
  globalThis.fetch = async () => new Response(events);
  const res = await worker.fetch(post('/api/chat', { stream: true, messages: [{ role: 'user', content: 'Utes odds?' }] }), env(), ctx());
  const out = (await res.text()).trim().split('\n').map(l => JSON.parse(l));
  assert.deepEqual(out[0], { t: 'searching', query: 'Utah Utes odds' });
  assert.deepEqual(out.at(-1), { t: 'done', say: 'Utah is favored by six.', emotion: 'neutral' });
});

test('a broken stream ends with an error event', async () => {
  globalThis.fetch = async () => new Response(
    'data: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","name":"express"}}\n\n' +
    'data: {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}\n\n');
  const res = await worker.fetch(post('/api/chat', { stream: true, messages: [{ role: 'user', content: 'hi' }] }), env(), ctx());
  const events = (await res.text()).trim().split('\n').map(l => JSON.parse(l));
  assert.equal(events.at(-1).t, 'error');
});

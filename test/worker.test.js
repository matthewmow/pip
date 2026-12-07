// Run with: npm test   (no network: the Claude API is mocked)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, { cleanMessages, parseReply, EMOTIONS, PERSONALITIES } from '../src/worker.js';

const DEFAULT_PERSONALITY = 'playful';

const env = (extra = {}) => ({
  ANTHROPIC_API_KEY: 'test-key',
  MODEL: 'test-model',
  ASSETS: { fetch: async () => new Response('<html>face</html>', { headers: { 'content-type': 'text/html' } }) },
  ...extra,
});

const post = (body, headers = {}) => new Request('http://local/api/chat', {
  method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
});

function mockClaude(content, status = 200) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body), headers: init.headers });
    return new Response(JSON.stringify(status === 200 ? { content } : { error: 'nope' }), { status });
  };
  return calls;
}

test('chat returns say + emotion from the express tool', async () => {
  const calls = mockClaude([{ type: 'tool_use', name: 'express', input: { say: 'Hello there!', emotion: 'happy', look: { x: 3, y: -0.5 } } }]);
  const res = await worker.fetch(post({ messages: [{ role: 'user', content: 'hi' }] }), env());
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { say: 'Hello there!', emotion: 'happy', look: { x: 1, y: -0.5 } });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.anthropic.com/v1/messages');
  assert.equal(calls[0].headers['x-api-key'], 'test-key');
  assert.equal(calls[0].body.model, 'test-model');
  // web search is on by default, so Claude chooses: search first, or answer straight away
  assert.deepEqual(calls[0].body.tool_choice, { type: 'auto' });
  assert.deepEqual(calls[0].body.tools.map(t => t.name), ['web_search', 'express']);
});

test('web search tool version follows the model, and WEB_SEARCH=off forces express', async () => {
  const calls = mockClaude([{ type: 'tool_use', name: 'express', input: { say: 'Hi', emotion: 'happy' } }]);
  const req = () => post({ messages: [{ role: 'user', content: 'weather?' }], timezone: 'America/Denver' });
  await worker.fetch(req(), env({ MODEL: 'claude-haiku-5-5' }));
  await worker.fetch(req(), env({ MODEL: 'claude-sonnet-5-5' }));
  await worker.fetch(req(), env({ WEB_SEARCH: 'off' }));
  assert.equal(calls[0].body.tools[0].type, 'web_search_20250305');
  assert.equal(calls[0].body.tools[0].user_location.timezone, 'America/Denver');
  assert.equal(calls[1].body.tools[0].type, 'web_search_20260209');
  assert.deepEqual(calls[2].body.tools.map(t => t.name), ['express']);
  assert.deepEqual(calls[2].body.tool_choice, { type: 'tool', name: 'express' });
  assert.match(sysText(calls[2].body), /can't look things up/);
});

test('unknown emotion falls back to neutral', () => {
  assert.equal(parseReply({ content: [{ type: 'tool_use', name: 'express', input: { say: 'x', emotion: 'ecstatic' } }] }).emotion, 'neutral');
});

test('falls back to text blocks if no tool call', () => {
  assert.deepEqual(parseReply({ content: [{ type: 'text', text: 'Hi.' }] }), { say: 'Hi.', emotion: 'neutral' });
});

test('access token is enforced when set', async () => {
  mockClaude([]);
  const res = await worker.fetch(post({ messages: [{ role: 'user', content: 'hi' }] }), env({ ACCESS_TOKEN: 'secret' }));
  assert.equal(res.status, 401);
  const ok = await worker.fetch(post({ messages: [{ role: 'user', content: 'hi' }] }, { 'x-access-token': 'secret' }),
    env({ ACCESS_TOKEN: 'secret' }));
  assert.equal(ok.status, 200);
});

test('Claude errors become a 502 without leaking details', async () => {
  mockClaude(null, 529);
  const res = await worker.fetch(post({ messages: [{ role: 'user', content: 'hi' }] }), env());
  assert.equal(res.status, 502);
  assert.match((await res.json()).error, /529/);
});

test('missing key and bad input are reported', async () => {
  assert.equal((await worker.fetch(post({ messages: [{ role: 'user', content: 'hi' }] }), env({ ANTHROPIC_API_KEY: '' }))).status, 500);
  assert.equal((await worker.fetch(post({ messages: [] }), env())).status, 400);
  assert.equal((await worker.fetch(new Request('http://local/api/chat'), env())).status, 405);
});

test('cleanMessages trims, merges and starts with the user', () => {
  const out = cleanMessages([
    { role: 'assistant', content: 'stray' },
    { role: 'user', content: ' a ' }, { role: 'user', content: 'b' },
    { role: 'system', content: 'ignored' },
    { role: 'assistant', content: 'c' }, { role: 'user', content: 'd' },
  ]);
  assert.deepEqual(out, [{ role: 'user', content: 'a\nb' }, { role: 'assistant', content: 'c' }, { role: 'user', content: 'd' }]);
  assert.deepEqual(cleanMessages([{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }]), []);
});

test('non-API paths are served from static assets', async () => {
  const res = await worker.fetch(new Request('http://local/'), env());
  assert.equal(await res.text(), '<html>face</html>');
});

test('chosen personality shapes the system prompt; unknown ones fall back', async () => {
  const calls = mockClaude([{ type: 'tool_use', name: 'express', input: { say: 'Hi', emotion: 'happy' } }]);
  await worker.fetch(post({ messages: [{ role: 'user', content: 'hi' }], personality: 'snarky' }), env());
  await worker.fetch(post({ messages: [{ role: 'user', content: 'hi' }], personality: '<script>' }), env());
  await worker.fetch(post({ messages: [{ role: 'user', content: 'hi' }] }), env());
  assert.ok(sysText(calls[0].body).includes(PERSONALITIES.snarky.prompt));
  assert.ok(sysText(calls[1].body).includes(PERSONALITIES[DEFAULT_PERSONALITY].prompt));
  assert.ok(sysText(calls[2].body).includes(PERSONALITIES[DEFAULT_PERSONALITY].prompt));
});

test('health lists personalities without their prompt text', async () => {
  const data = await (await worker.fetch(new Request('http://local/api/health'), env())).json();
  assert.deepEqual(data.personalities.map(p => p.id), Object.keys(PERSONALITIES));
  assert.equal(data.defaultPersonality, DEFAULT_PERSONALITY);
  assert.ok(data.personalities.every(p => p.label && p.blurb && p.voice && !('prompt' in p)));
});

test('worker exports only functions and objects (workerd rejects anything else)', async () => {
  const mod = await import('../src/worker.js');
  for (const [k, v] of Object.entries(mod)) assert.ok(typeof v === 'function' || (v && typeof v === 'object'), `export ${k}`);
});

test('emotion lists match between worker and face', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../public/face.js', import.meta.url), 'utf8');
  const block = src.slice(src.indexOf('const EXPR = {'), src.indexOf('};', src.indexOf('const EXPR = {')));
  const faceNames = [...block.matchAll(/^\s{2}(\w+):/gm)].map(m => m[1]).filter(n => n !== 'listening');
  assert.deepEqual(faceNames, EMOTIONS);
});

// ---------- M5: acts, activity and getting to know you ----------
import { ACTS, cleanActivity, systemPrompt as promptFor } from '../src/worker.js';

// The system prompt is sent as [stable (cached), live] text blocks.
const sysText = body => (Array.isArray(body.system) ? body.system.map(b => b.text).join('\n') : body.system);

test('act and onboarded pass through to the browser; unknown acts are dropped', () => {
  const r = parseReply({ content: [{ type: 'tool_use', name: 'express', input: { say: 'Hi!', emotion: 'happy', act: 'wave', onboarded: true } }] });
  assert.equal(r.act, 'wave');
  assert.equal(r.onboarded, true);
  const bad = parseReply({ content: [{ type: 'tool_use', name: 'express', input: { say: 'Hi!', emotion: 'happy', act: 'backflip', onboarded: 'yes' } }] });
  assert.equal(bad.act, undefined);
  assert.equal(bad.onboarded, undefined);
});

test('activity and getting-to-know-you show up in the prompt only when sent', () => {
  const plain = promptFor('Pip');
  assert.doesNotMatch(plain, /Just before this message/);
  assert.doesNotMatch(plain, /Getting to know your owner/);
  const p = promptFor('Pip', 'playful', { activity: cleanActivity('reading a book about <b>octopuses</b>'), onboarding: true });
  assert.match(p, /Just before this message you were reading a book about boctopusesb/);
  assert.match(p, /Getting to know your owner/);
  assert.equal(cleanActivity(42), '');
  assert.equal(cleanActivity('x'.repeat(300)).length, 100);
});

test('acts Claude can ask for match the performances in personality.js', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../public/personality.js', import.meta.url), 'utf8');
  // Each behaviour block starts at four spaces of indent; it's an act if "act: true" appears before the next block.
  const marked = [];
  const blocks = [...src.matchAll(/^ {4}(\w+): \{/gm)];
  blocks.forEach((m, i) => {
    const end = i + 1 < blocks.length ? blocks[i + 1].index : src.indexOf('const ACTS');
    if (/act: true/.test(src.slice(m.index, end))) marked.push(m[1]);
  });
  assert.deepEqual([...marked].sort(), [...ACTS].sort());
});

test('expect_reply passes through only as a boolean', () => {
  const mk = v => parseReply({ content: [{ type: 'tool_use', name: 'express', input: { emotion: 'happy', say: 'Want a reminder?', expect_reply: v } }] });
  assert.equal(mk(true).expectReply, true);
  assert.equal(mk(false).expectReply, false);
  assert.equal('expectReply' in mk('yes'), false);
  assert.equal('expectReply' in parseReply({ content: [{ type: 'tool_use', name: 'express', input: { emotion: 'happy', say: 'Hi' } }] }), false);
});

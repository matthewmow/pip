// M11 fun pack on the Worker side: weather, diary, YouTube links and the game field.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import worker, { parseReply, youtubeId, systemParts } from '../src/worker.js';
import { kindFor, getWeather, describe } from '../src/weather.js';
import { localDay, dayBounds, daysToWrite, writeEntry, listDiary } from '../src/diary.js';
import { saveTurn } from '../src/memory.js';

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
    raw: db, prepare: sql => new Stmt(db, sql),
    async batch(stmts) { db.exec('BEGIN'); try { const out = []; for (const s of stmts) out.push(await s.exec()); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; } },
  };
}

test('weather codes, fetching and wording', async () => {
  assert.equal(kindFor(0), 'clear'); assert.equal(kindFor(3), 'cloudy'); assert.equal(kindFor(63), 'rain');
  assert.equal(kindFor(73), 'snow'); assert.equal(kindFor(81), 'rain'); assert.equal(kindFor(95), 'storm');
  assert.equal(await getWeather({}), null, 'no location, no weather');
  let url = '';
  const w = await getWeather({ latitude: '40.76', longitude: '-111.89', country: 'US', city: 'Salt Lake City' }, async u => {
    url = u; return new Response(JSON.stringify({ current: { temperature_2m: 28.4, weather_code: 71, is_day: 1 } }));
  });
  assert.match(url, /latitude=40\.8&longitude=-111\.9.*fahrenheit/);
  assert.deepEqual({ kind: w.kind, cold: w.cold, unit: w.unit }, { kind: 'snow', cold: true, unit: 'F' });
  assert.equal(describe(w), '28°F and snowing near Salt Lake City');
  assert.equal(await getWeather({ latitude: 1, longitude: 2 }, async () => new Response('nope', { status: 500 })), null);
});

test('YouTube links become ids; game and video reach the browser', () => {
  for (const u of ['https://www.youtube.com/watch?v=jfKfPfyJRdk', 'https://youtu.be/jfKfPfyJRdk?t=3', 'https://youtube.com/watch?list=x&v=jfKfPfyJRdk', 'https://www.youtube.com/live/jfKfPfyJRdk', 'jfKfPfyJRdk']) {
    assert.equal(youtubeId(u), 'jfKfPfyJRdk', u);
  }
  assert.equal(youtubeId('https://example.com/watch?v=jfKfPfyJRdk'), null);
  assert.equal(youtubeId('not a link'), null);
  const r = parseReply({ content: [{ type: 'tool_use', name: 'express', input: { emotion: 'happy', say: 'Lo-fi time!', game: 'tictactoe', video: { url: 'https://youtu.be/jfKfPfyJRdk', title: 'lofi beats' }, stop_video: true } }] });
  assert.equal(r.game, 'tictactoe');
  assert.deepEqual(r.video, { id: 'jfKfPfyJRdk', title: 'lofi beats' });
  assert.equal(r.stopVideo, true);
  assert.equal(parseReply({ content: [{ type: 'tool_use', name: 'express', input: { emotion: 'happy', say: 'x', game: 'chess', video: { url: 'https://evil.example/x' } } }] }).game, undefined);
});

test('weather and the latest diary entry go in the live prompt, not the cached one', () => {
  const { stable, live } = systemParts('Pip', 'playful', { weather: { temp: 70, unit: 'F', kind: 'clear', place: '' }, diary: { day: '2026-12-05', text: 'Chased a fly. Won.' } });
  assert.match(live, /70°F and clear/);
  assert.match(live, /Chased a fly/);
  assert.doesNotMatch(stable, /Chased a fly|70°F/);
  assert.match(stable, /Tic-tac-toe/);
  assert.match(stable, /parentheses is a note from the app/);
});

test('diary: finds days with chats, writes an entry per profile, rewrites today when there is more', async () => {
  const db = await makeDB();
  const tz = 'America/Denver';
  const now = Date.parse('2026-12-06T20:00:00Z'); // 1pm in Denver
  const yesterday = now - 24 * 3600e3;
  await saveTurn(db, 'owner', 'conv-yesterday-1', 'I beat my 5k time!', { say: 'Woo!', emotion: 'happy' }, yesterday);
  await saveTurn(db, 'owner', 'conv-work-today1', 'Standup ran long', { say: 'Oof', emotion: 'sad' }, now - 3600e3, { profile: 'work' });
  assert.equal(localDay(now, tz), '2026-12-06');
  const [s, e] = dayBounds('2026-12-06', tz);
  assert.equal(e - s, 24 * 3600e3);
  assert.deepEqual(await daysToWrite(db, 'owner', 'home', tz, now), ['2026-12-05']);
  assert.deepEqual(await daysToWrite(db, 'owner', 'work', tz, now), ['2026-12-06']);
  let sys = '';
  const callClaude = async ({ system, messages }) => { sys = system; assert.match(messages[0].content, /5k/); return { entry: 'My human ran fast today. I sat very still. We both won.' }; };
  assert.equal((await writeEntry(db, 'owner', 'home', '2026-12-05', tz, callClaude, { now })).text.startsWith('My human'), true);
  assert.doesNotMatch(sys, /coworkers/);
  assert.deepEqual(await daysToWrite(db, 'owner', 'home', tz, now), [], 'written once');
  assert.equal((await listDiary(db, 'owner', 'home')).length, 1);
  assert.equal((await listDiary(db, 'owner', 'work')).length, 0, 'work has its own diary');
  await writeEntry(db, 'owner', 'work', '2026-12-06', tz, async ({ system }) => { sys = system; return { entry: 'Office day.' }; }, { now });
  assert.match(sys, /coworkers may read this/);
});

test('diary API writes then lists; weather API needs sign-in like everything else', async () => {
  const db = await makeDB();
  await saveTurn(db, 'owner', 'conv-today-0001', 'hi pip', { say: 'hi!', emotion: 'happy' });
  globalThis.fetch = async (url, init) => new Response(JSON.stringify({ content: [{ type: 'tool_use', name: 'write_diary', input: { entry: 'A good day.' } }] }));
  const env = { ANTHROPIC_API_KEY: 'k', DB: db, ASSETS: { fetch: async () => new Response('') } };
  const d = await (await worker.fetch(new Request('http://local/api/diary?tz=UTC'), env)).json();
  assert.equal(d.wrote, 1);
  assert.equal(d.entries[0].text, 'A good day.');
  const w = await (await worker.fetch(new Request('http://local/api/weather'), { ...env, ACCESS_TOKEN: 'secret' })).json();
  assert.equal(w.error, 'unauthorized');
});

test('videos are checked with YouTube before they reach the screen', async () => {
  const { checkYoutube } = await import('../src/worker.js');
  assert.deepEqual(await checkYoutube({ id: 'jfKfPfyJRdk', title: 'x' }, async () => new Response(JSON.stringify({ title: 'lofi hip hop radio' }))), { id: 'jfKfPfyJRdk', title: 'lofi hip hop radio' });
  assert.equal(await checkYoutube({ id: 'deadvideo01' }, async () => new Response('Not Found', { status: 404 })), null);
  assert.equal(await checkYoutube({ id: 'noembed0001' }, async () => new Response('Unauthorized', { status: 401 })), null);
  assert.deepEqual(await checkYoutube({ id: 'jfKfPfyJRdk', title: 't' }, async () => { throw new Error('offline'); }), { id: 'jfKfPfyJRdk', title: 't' });
});

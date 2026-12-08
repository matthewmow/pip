// Quick-win triggers: time and weather moments (browser), and the shh / coin / dice / long-chat bits (worker).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MOMENTS, MOMENT_NAMES, dueMoments, markFired } from '../public/moments.js';
import worker, { parseReply, systemParts, randomToss, ACTS } from '../src/worker.js';
import { getWeather } from '../src/weather.js';

const at = s => new Date(s); // local time

test('each moment fires inside its window, once per key', () => {
  assert.deepEqual(dueMoments(at('2026-12-07T12:00:30')), ['chime', 'lunch']); // a Monday at noon
  assert.deepEqual(dueMoments(at('2026-12-07T12:30:00')), ['lunch']);
  assert.deepEqual(dueMoments(at('2026-12-07T12:50:00')), [], 'lunch window over: skipped, not played late');
  let fired = markFired({}, 'lunch', at('2026-12-07T12:05:00'));
  assert.deepEqual(dueMoments(at('2026-12-07T12:10:00'), fired), []);
  assert.deepEqual(dueMoments(at('2026-12-08T12:10:00'), fired), ['lunch'], 'again the next day');
  fired = markFired(fired, 'chime', at('2026-12-07T15:00:10'));
  assert.deepEqual(dueMoments(at('2026-12-07T15:01:00'), fired), []);
  assert.deepEqual(dueMoments(at('2026-12-07T16:00:20'), fired), ['chime'], 'the chime is once an hour');
});

test('days of the week, midnight, Valentine\'s and wind', () => {
  assert.ok(dueMoments(at('2026-12-07T08:30:00')).includes('monday'));
  assert.ok(!dueMoments(at('2026-12-08T08:30:00')).includes('monday'));
  assert.ok(dueMoments(at('2026-12-11T14:00:00')).includes('friday'));
  assert.ok(dueMoments(at('2026-12-11T17:10:00')).includes('quitting'));
  assert.ok(!dueMoments(at('2026-12-12T17:10:00')).includes('quitting'), 'not on a Saturday');
  assert.ok(dueMoments(at('2026-12-08T00:05:00')).includes('midnight'));
  assert.ok(!dueMoments(at('2026-12-08T22:00:00')).includes('chime'), 'no chime in the evening quiet');
  assert.ok(dueMoments(at('2027-02-14T09:30:00')).includes('valentine'));
  assert.ok(dueMoments(at('2026-12-07T10:30:00'), {}, { weather: { windy: true } }).includes('windy'));
  assert.ok(!dueMoments(at('2026-12-07T10:30:00'), {}, { weather: { windy: false } }).includes('windy'));
  assert.ok(MOMENT_NAMES.every(id => typeof MOMENTS[id].when === 'function'));
});

test('shy is something Claude can ask for; shh, coin and dice come through cleanly', () => {
  assert.ok(ACTS.includes('shy'));
  const r = parseReply({ content: [{ type: 'tool_use', name: 'express', input: { say: 'Okay, shh.', emotion: 'sleepy', quiet_minutes: 500, toss: 'coin' } }] });
  assert.equal(r.quietMinutes, 120);
  assert.equal(r.toss, 'coin');
  const bad = parseReply({ content: [{ type: 'tool_use', name: 'express', input: { say: 'x', emotion: 'happy', quiet_minutes: -3, toss: 'card' } }] });
  assert.equal(bad.quietMinutes, undefined); assert.equal(bad.toss, undefined);
  for (let i = 0; i < 50; i++) { const [c, d] = randomToss(); assert.ok(['heads', 'tails'].includes(c)); assert.ok(d >= 1 && d <= 6); }
});

test('the toss result in the prompt is the one the browser shows', async () => {
  let prompt = '';
  globalThis.fetch = async (url, init) => {
    prompt = JSON.parse(init.body).system.map(s => s.text).join('\n');
    return new Response(JSON.stringify({ content: [{ type: 'tool_use', name: 'express', input: { say: 'Heads... or is it?', emotion: 'happy', toss: 'coin' } }] }));
  };
  const res = await worker.fetch(new Request('http://local/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages: [{ role: 'user', content: 'flip a coin' }] }) }),
    { ANTHROPIC_API_KEY: 'k', MODEL: 'm', WEB_SEARCH: 'off' });
  const body = await res.json();
  assert.ok(['heads', 'tails'].includes(body.tossResult));
  assert.match(prompt, new RegExp(`coin in this message, it lands ${body.tossResult}`));
  assert.match(prompt, /Never correct or revisit an earlier answer/, "a new coin each turn must not read as a correction");
  assert.match(prompt, /Stand by your earlier answers/, "no unprompted corrections of any kind");
});

test('the tea-break nudge shows up only at a long chat', () => {
  assert.doesNotMatch(systemParts('Pip', 'playful', { turns: 4 }).live, /tea break/);
  assert.match(systemParts('Pip', 'playful', { turns: 10 }).live, /tea break/);
  assert.doesNotMatch(systemParts('Pip', 'playful', { turns: 11 }).live, /tea break/, 'once, not every turn after');
});

test('weather says when it is windy', async () => {
  let url = '';
  const w = await getWeather({ latitude: 40, longitude: -111, country: 'US' }, async u => {
    url = u; return new Response(JSON.stringify({ current: { temperature_2m: 50, weather_code: 3, is_day: 1, wind_speed_10m: 24.6 } }));
  });
  assert.match(url, /wind_speed_10m/);
  assert.equal(w.wind, 25); assert.equal(w.windy, true);
});

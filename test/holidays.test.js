// The holiday pack: seasons, outfits, the New Year's countdown, and the express "outfit" field.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { seasonFor, seasonEnd, outfitFor, chooseOutfit, msToCountdown, thanksgivingDay, HOLIDAYS, dayKey } from '../public/holidays.js';
import { dueMoments } from '../public/moments.js';
import { OUTFITS, HOLIDAY_ACTS, skillsPrompt } from '../src/skills.js';
import { ACTS, parseReply, systemParts } from '../src/worker.js';

const at = (y, m, d, h = 12, min = 0, s = 0) => new Date(y, m - 1, d, h, min, s);

test('seasons: Christmas all December, Halloween week, Thanksgiving week, New Year across midnight', () => {
  assert.equal(seasonFor(at(2026, 12, 1)), 'christmas');
  assert.equal(seasonFor(at(2026, 12, 26)), 'christmas');
  assert.equal(seasonFor(at(2026, 12, 28)), null);
  assert.equal(seasonFor(at(2026, 12, 31)), 'newyear');
  assert.equal(seasonFor(at(2027, 1, 1)), 'newyear');
  assert.equal(seasonFor(at(2027, 1, 2)), null);
  assert.equal(seasonFor(at(2026, 10, 24)), 'halloween');
  assert.equal(seasonFor(at(2026, 10, 23)), null);
  assert.equal(thanksgivingDay(2026), 26);
  assert.equal(thanksgivingDay(2027), 25);
  assert.equal(seasonFor(at(2026, 11, 23)), 'thanksgiving');
  assert.equal(seasonFor(at(2026, 11, 27)), 'thanksgiving');
  assert.equal(seasonFor(at(2026, 11, 28)), null);
  assert.equal(seasonFor(at(2026, 3, 17)), 'stpatricks');
  assert.equal(seasonFor(at(2026, 7, 3)), 'july4');
  assert.equal(seasonFor(at(2026, 5, 5)), null);
  assert.equal(seasonEnd(at(2026, 12, 7)), '2026-12-26');
  assert.equal(seasonEnd(at(2026, 12, 31)), '2027-01-01');
  assert.equal(seasonEnd(at(2026, 5, 5)), '2026-05-05');
});

test('the season puts its hat on; asking overrides it until the season (or the day) is over', () => {
  const dec7 = at(2026, 12, 7);
  assert.equal(outfitFor(dec7), 'santa');
  assert.equal(outfitFor(at(2026, 5, 5)), null);
  const off = chooseOutfit(dec7, null);
  assert.deepEqual(off, { name: null, until: '2026-12-26' });
  assert.equal(outfitFor(at(2026, 12, 20), off), null, 'taken off stays off for the season');
  assert.equal(outfitFor(at(2026, 12, 31), off), 'party', 'and New Year brings its own hat');
  const antlers = chooseOutfit(dec7, 'antlers');
  assert.equal(outfitFor(at(2026, 12, 15), antlers), 'antlers');
  const july = chooseOutfit(at(2026, 7, 20, 9), 'santa');
  assert.equal(outfitFor(at(2026, 7, 20, 22), july), 'santa', 'a Santa hat in July lasts the day');
  assert.equal(outfitFor(at(2026, 7, 21, 8), july), null);
  for (const h of Object.values(HOLIDAYS)) assert.ok(OUTFITS.includes(h.outfit), h.outfit);
});

test('the New Year countdown starts ten seconds before midnight on Dec 31 only', () => {
  assert.equal(msToCountdown(at(2026, 12, 31, 23, 59, 30), 25000), 20000);
  assert.equal(msToCountdown(at(2026, 12, 31, 23, 58, 0), 25000), null, 'too early to schedule');
  assert.equal(msToCountdown(at(2026, 12, 31, 23, 59, 55), 25000), null, 'missed it');
  assert.equal(msToCountdown(at(2026, 12, 30, 23, 59, 45), 25000), null);
});

test('holiday moments fire on the day; "Tomorrow already?" gives way on New Year', () => {
  assert.ok(dueMoments(at(2026, 12, 25, 9)).includes('christmas'));
  assert.ok(dueMoments(at(2026, 12, 24, 19)).includes('christmaseve'));
  assert.ok(dueMoments(at(2026, 11, 26, 11)).includes('thanksgiving'));
  assert.ok(!dueMoments(at(2026, 11, 19, 11)).includes('thanksgiving'));
  const nyMidnight = dueMoments(at(2027, 1, 1, 0, 5));
  assert.ok(nyMidnight.includes('newyear') && !nyMidnight.includes('midnight'));
  assert.ok(dueMoments(at(2027, 1, 2, 0, 5)).includes('midnight'));
});

test('outfits match the face, celebrations are acts, and Claude can ask for one', async () => {
  const face = await readFile(new URL('../public/face.js', import.meta.url), 'utf8');
  const list = face.match(/export const OUTFITS = \[([^\]]*)\]/)[1].match(/'([a-z]+)'/g).map(s => s.slice(1, -1));
  assert.deepEqual(list, OUTFITS);
  for (const a of [...HOLIDAY_ACTS, 'goodnight']) assert.ok(ACTS.includes(a), a);
  const reply = parseReply({ content: [{ type: 'tool_use', name: 'express', input: { say: 'Ho ho ho!', emotion: 'happy', outfit: 'santa', act: 'christmas' } }] });
  assert.equal(reply.outfit, 'santa'); assert.equal(reply.act, 'christmas');
  assert.equal(parseReply({ content: [{ type: 'tool_use', name: 'express', input: { say: 'ok', emotion: 'happy', outfit: 'none' } }] }).outfit, 'none');
  assert.equal(parseReply({ content: [{ type: 'tool_use', name: 'express', input: { say: 'ok', emotion: 'happy', outfit: 'tuxedo' } }] }).outfit, undefined);
  assert.match(skillsPrompt('home'), /Holidays: .*"outfit".*act "goodnight"/);
  const { live } = systemParts('Pip', undefined, { wearing: 'santa' });
  assert.match(live, /wearing your Santa hat/);
  assert.equal(dayKey(at(2026, 1, 5)), '2026-01-05');
});

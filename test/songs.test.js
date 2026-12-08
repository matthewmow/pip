// Pip's songbook: every score parses, songs are a sensible length, and Claude can ask for one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SONGS as BOOK, SONG_NAMES, noteFreq, parseScore, songSeconds } from '../public/songs.js';
import { SONGS, skillsPrompt } from '../src/skills.js';
import { parseReply, systemParts } from '../src/worker.js';

test('notes turn into the right pitches', () => {
  assert.equal(noteFreq('A4'), 440);
  assert.equal(noteFreq('C4'), 261.63);
  assert.equal(noteFreq('F#4'), 369.99);
  assert.equal(noteFreq('Bb3'), 233.08);
  assert.equal(noteFreq('R'), 0);
  assert.equal(noteFreq('H2'), null);
  assert.throws(() => parseScore('C4:1 X9:1'), /bad note/);
  assert.deepEqual(parseScore('A4:1 R:.5'), [[440, 1], [0, .5]]);
});

test('every song parses, is a sensible length, and matches the worker list', () => {
  assert.deepEqual(SONG_NAMES, SONGS);
  for (const id of SONG_NAMES) {
    const notes = parseScore(BOOK[id].score), secs = songSeconds(id);
    assert.ok(notes.length > 20, `${id} has a tune`);
    assert.ok(secs > 12 && secs < 120, `${id} lasts ${Math.round(secs)} s`);
    assert.ok(notes.every(([f]) => f === 0 || (f > 200 && f < 900)), `${id} stays in a comfortable range`);
    assert.ok(['christmas', 'birthday'].includes(BOOK[id].kind) && ['dance', 'sway'].includes(BOOK[id].mood));
  }
});

test('Claude can play a song, and the getting-to-know-you questions include a birthday', () => {
  const r = parseReply({ content: [{ type: 'tool_use', name: 'express', input: { say: 'Here goes!', emotion: 'happy', song: 'jinglebells' } }] });
  assert.equal(r.song, 'jinglebells');
  assert.equal(parseReply({ content: [{ type: 'tool_use', name: 'express', input: { say: 'ok', emotion: 'happy', song: 'freebird' } }] }).song, undefined);
  assert.match(skillsPrompt('home'), /Songs: .*jinglebells.*happybirthday/);
  assert.match(skillsPrompt('home'), /If you don't know their birthday, you may ask once/);
  const { live } = systemParts('Pip', undefined, { onboarding: true });
  assert.match(live, /their birthday \(month and day/);
});

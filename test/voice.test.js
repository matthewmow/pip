// The sentence splitter decides when Pip can start talking, so check it on awkward input.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sentenceSplitter } from '../public/voice.js';

const run = pieces => {
  const s = sentenceSplitter(), out = [];
  for (const p of pieces) out.push(...s.feed(p));
  const rest = s.flush();
  if (rest.trim()) out.push(rest);
  return out.map(x => x.trim());
};

test('sentences come out as soon as they finish, even when split mid-word', () => {
  const s = sentenceSplitter();
  assert.deepEqual(s.feed('Hello there, frie'), ['Hello there, ']); // a short first piece, to start talking sooner
  assert.deepEqual(s.feed('nd. How are'), []); // "friend." alone is too short to say by itself: it waits for the next sentence
  assert.deepEqual(s.feed(' you?'), []); // no space after "?" yet, so not known to be finished
  assert.equal(s.flush(), 'friend. How are you?');
});

test('the first piece can end at an early comma, later ones wait for the sentence', () => {
  assert.deepEqual(run(['Ooh, good question, the Utes play ', 'at noon, I think. Go team, go!']),
    ['Ooh, good question,', 'the Utes play at noon, I think.', 'Go team, go!']);
  assert.deepEqual(run(['Ha, yes. Sure.']), ['Ha, yes. Sure.'], 'a comma too early to bother with, and short sentences stay together');
});

test('short openers like "Go Utes!" are joined to the next sentence', () => {
  assert.deepEqual(run(['Go Utes! That was a ', 'great game, wasn\'t it? I th', 'ink so.']),
    ['Go Utes! That was a great game, wasn\'t it?', 'I think so.']);
});

test('keeps closing quotes with their sentence and handles ellipses', () => {
  assert.deepEqual(run(['She said "wow." Then… ', 'nothing for a while. Odd.']),
    ['She said "wow."', 'Then… nothing for a while.', 'Odd.']);
});

// Pip goes silent on iPhones if the audio session is left in recording mode, so the mode the app
// asks for has to be exactly right (and setting 'playback' while recording would end the capture).
test('audioMode names the audio session Safari expects, and only when it changes', async () => {
  const { audioMode, setRecordingCheck } = await import('../public/voice.js');
  const had = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const as = value => Object.defineProperty(globalThis, 'navigator', { value, configurable: true, writable: true });
  const sets = [];
  try {
    as({ audioSession: { _t: 'auto', get type() { return this._t; }, set type(v) { sets.push(v); this._t = v; } } });
    assert.equal(audioMode('record'), true);
    assert.equal(audioMode('play'), true);
    audioMode('play'); // already there: nothing to do
    assert.deepEqual(sets, ['play-and-record', 'playback']);

    as({}); // every other browser routes sound by itself
    assert.equal(audioMode('play'), false);

    // A browser that knows audioSession but not the value mustn't take the app down with it.
    as({ audioSession: { get type() { return 'auto'; }, set type(v) { throw new Error('nope'); } } });
    assert.equal(audioMode('record'), false);

    // Claiming the session mid-recording would end the microphone track, so it must be refused.
    sets.length = 0;
    as({ audioSession: { _t: 'play-and-record', get type() { return this._t; }, set type(v) { sets.push(v); this._t = v; } } });
    setRecordingCheck(() => true);
    assert.equal(audioMode('play'), false);
    assert.deepEqual(sets, []);
    setRecordingCheck(() => false);
    assert.equal(audioMode('play'), true);
  } finally {
    setRecordingCheck(() => false);
    if (had) Object.defineProperty(globalThis, 'navigator', had);
  }
});

test('long lines are spoken in pieces short enough for the hosted voice', async () => {
  const { speechPieces, chunkText, PIECE_MAX } = await import('../public/voice.js');
  const story = 'Once upon a time a purple llama ate seven pancakes. '.repeat(20);
  const pieces = speechPieces(story).flatMap(p => chunkText(p));
  assert.ok(pieces.length >= 20);
  assert.ok(pieces.every(p => p.length <= PIECE_MAX));
  assert.equal(pieces.join(' ').replace(/\s+/g, ' ').trim(), story.trim());
  const run = 'and then '.repeat(100); // one sentence with no full stop
  const parts = chunkText(run);
  assert.ok(parts.length > 1 && parts.every(p => p.length <= PIECE_MAX));
  assert.equal(parts.join(' '), run.trim());
});

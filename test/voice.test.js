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
  assert.deepEqual(s.feed('Hello there, frie'), []);
  assert.deepEqual(s.feed('nd. How are'), ['Hello there, friend. ']);
  assert.deepEqual(s.feed(' you?'), []); // no space after "?" yet, so not known to be finished
  assert.equal(s.flush(), 'How are you?');
});

test('short openers like "Go Utes!" are joined to the next sentence', () => {
  assert.deepEqual(run(['Go Utes! That was a ', 'great game, wasn\'t it? I th', 'ink so.']),
    ['Go Utes! That was a great game, wasn\'t it?', 'I think so.']);
});

test('keeps closing quotes with their sentence and handles ellipses', () => {
  assert.deepEqual(run(['She said "wow." Then… ', 'nothing for a while. Odd.']),
    ['She said "wow."', 'Then… nothing for a while.', 'Odd.']);
});

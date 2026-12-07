// Word games: the pure rules in the browser module and the Worker's cleaning of Claude's replies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WORD_GAMES, cleanWord, guessLetter, hangStatus, maskedWord, parseLetter, blanksIn, fillTemplate, askFor, MAX_WRONG } from '../public/wordgames.js';
import { WORD_GAMES as WORKER_GAMES, cleanWordGameReply, cleanWordGameState, wordGamePrompt, SKILLS } from '../src/skills.js';
import { parseReply, systemParts } from '../src/worker.js';

test('games Claude can start are the ones the app runs', () => {
  assert.deepEqual(WORKER_GAMES, WORD_GAMES);
  assert.ok(SKILLS.some(s => s.id === 'wordgames'));
});

test('hangman rules', () => {
  const h = { word: 'banana', guessed: [], wrong: 0 };
  assert.equal(guessLetter(h, 'a'), 'hit');
  assert.equal(guessLetter(h, 'A'), 'repeat');
  assert.equal(guessLetter(h, 'z'), 'miss');
  assert.equal(h.wrong, 1);
  assert.equal(maskedWord(h), '_ a _ a _ a');
  assert.equal(hangStatus(h), 'playing');
  guessLetter(h, 'b'); guessLetter(h, 'n');
  assert.equal(hangStatus(h), 'won');
  const lost = { word: 'cat', guessed: [], wrong: 0 };
  for (const c of 'zxqwvu') guessLetter(lost, c);
  assert.equal(lost.wrong, MAX_WRONG);
  assert.equal(hangStatus(lost), 'lost');
  assert.equal(guessLetter(lost, '3'), 'repeat');
});

test('spoken or typed letters and words', () => {
  for (const [t, l] of [['e', 'e'], ['E.', 'e'], ['letter b', 'b'], ['the letter k', 'k'], ['try s', 's']]) assert.equal(parseLetter(t), l, t);
  for (const t of ['hello', 'is it banana', 'ee', '']) assert.equal(parseLetter(t), null, t);
  assert.equal(cleanWord(' Banana '), 'banana');
  for (const bad of ['no', 'two words', 'x'.repeat(15), 'caf3', null]) assert.equal(cleanWord(bad), null, String(bad));
});

test('mad libs blanks and filling', () => {
  const t = 'The {adjective} {noun} ate {plural noun}.';
  assert.deepEqual(blanksIn(t), ['adjective', 'noun', 'plural noun']);
  assert.equal(fillTemplate(t, ['sleepy', 'robot', 'socks']), 'The sleepy robot ate socks.');
  assert.equal(fillTemplate(t, ['sleepy']), 'The sleepy … ate ….');
  assert.equal(askFor('adjective'), 'an adjective');
  assert.equal(askFor('noun'), 'a noun');
  assert.equal(askFor('your best friend'), 'your best friend');
});

test('Claude\'s wordgame field is cleaned', () => {
  assert.deepEqual(cleanWordGameReply({ game: 'hangman', word: 'Robot', category: 'machines' }), { game: 'hangman', word: 'robot', category: 'machines' });
  assert.equal(cleanWordGameReply({ game: 'hangman', word: 'two words' }), null);
  assert.equal(cleanWordGameReply({ game: 'twenty', mode: 'pip_picks' }), null, 'a secret is required when Pip picks');
  assert.deepEqual(cleanWordGameReply({ game: 'twenty', mode: 'you_pick' }), { game: 'twenty', mode: 'you_pick' });
  assert.equal(cleanWordGameReply({ game: 'riddle', question: 'What has keys?' }), null);
  assert.equal(cleanWordGameReply({ game: 'riddle', question: 'q', answer: 'a', hints: ['1', '2', '3', '4'] }).hints.length, 3);
  assert.equal(cleanWordGameReply({ game: 'madlibs', template: 'too {few} blanks {here}' }), null);
  const ok = cleanWordGameReply({ game: 'madlibs', title: 'Pirates', template: '{noun} {noun} {verb} {adjective} {noun} {plural noun}' });
  assert.equal(ok.title, 'Pirates');
  assert.deepEqual(cleanWordGameReply({ add: ' And then… ', end: true, title: 'T' }), { add: 'And then…', title: 'T', end: true });
  assert.deepEqual(cleanWordGameReply({ outcome: 'you_won' }), { outcome: 'you_won' });
  assert.equal(cleanWordGameReply({ outcome: 'bogus' }), null);
  assert.equal(cleanWordGameReply('hangman'), null);
});

test('the reply carries the wordgame field; browser state is cleaned and mad libs never goes to Claude', () => {
  const reply = parseReply({ content: [{ type: 'tool_use', name: 'express', input: { emotion: 'happy', say: 'Ready!', wordgame: { game: 'hangman', word: 'robot' } } }] });
  assert.deepEqual(reply.wordgame, { game: 'hangman', word: 'robot' });
  assert.equal(cleanWordGameState({ game: 'madlibs' }), null);
  assert.equal(cleanWordGameState({ game: 'nope' }), null);
  const s = cleanWordGameState({ game: 'hangman', word: 'ROBOT', guessed: 'r!o9', wrong: 99, category: 'x'.repeat(100) });
  assert.equal(s.word, 'robot'); assert.equal(s.guessed, 'ro'); assert.equal(s.wrong, 12); assert.equal(s.category.length, 40);
});

test('game state goes in the live prompt, never the cached part', () => {
  const state = cleanWordGameState({ game: 'twenty', mode: 'pip_picks', secret: 'a giraffe', category: 'animals', asked: 4 });
  const { stable, live } = systemParts('Pip', undefined, { wordgame: state });
  assert.ok(live.includes('a giraffe') && live.includes('4 of 20'));
  assert.ok(!stable.includes('a giraffe'));
  assert.match(wordGamePrompt(cleanWordGameState({ game: 'story', lines: [{ who: 'pip', text: 'Once upon a time' }, { who: 'you', text: 'a robot woke up' }] })), /Pip: Once upon a time\nThey: a robot woke up/);
  assert.equal(wordGamePrompt(null), '');
});

// Tic-tac-toe rules and Pip's moves (browser module, no DOM needed for these).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { winner, pipMove, parseSquare } from '../public/games.js';
import { GAMES } from '../src/skills.js';

test('spoken and typed squares', () => {
  const cases = { 'top left': 0, 'top middle': 1, 'top center': 1, 'upper right': 2, 'middle left': 3, middle: 4, 'the center please': 4,
    'middle right': 5, 'bottom left': 6, 'bottom middle': 7, 'lower right': 8, '5': 4, 'number seven': 6, 'nine': 8 };
  for (const [text, i] of Object.entries(cases)) assert.equal(parseSquare(text), i, text);
  for (const text of ['top', 'left', 'hello there', 'what time is it']) assert.equal(parseSquare(text), null, text);
});

test('winner, draw and Pip always takes a win', () => {
  assert.deepEqual(winner(['X', 'X', 'X', null, null, null, null, null, null]), { mark: 'X', line: [0, 1, 2] });
  assert.equal(winner(['X', 'O', 'X', 'X', 'O', 'O', 'O', 'X', 'X']).mark, 'draw');
  assert.equal(winner(Array(9).fill(null)), null);
  assert.equal(pipMove(['O', 'O', null, 'X', 'X', null, null, null, null], 'O', 'X', () => .99), 2, 'win beats block');
  assert.equal(pipMove(['X', 'X', null, null, 'O', null, null, null, null], 'O', 'X', () => 0), 2, 'blocks when it chooses to');
  const b = ['X', 'O', 'X', 'O', 'X', 'O', 'O', 'X', null];
  assert.equal(pipMove(b), 8, 'only move left');
});

test('games Claude can start are the ones the app runs', () => {
  assert.deepEqual(GAMES, ['tictactoe', 'sand']);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { barTucked, easeToward, TUCK_AFTER_MS } from '../public/layout.js';

const idle = { landscape: true, now: 100000, lastTouch: 0, busy: false, listening: false, ringing: false, playing: false, panelOpen: false, typing: false };

test('the typing row only ever tucks in landscape, and only once everything is quiet', () => {
  assert.equal(barTucked(idle), true);
  assert.equal(barTucked({ ...idle, landscape: false }), false, 'portrait is never touched');
  for (const k of ['busy', 'listening', 'ringing', 'playing', 'panelOpen', 'typing']) {
    assert.equal(barTucked({ ...idle, [k]: true }), false, `${k} keeps it up`);
  }
});

test('it waits for a quiet spell after a touch, then goes', () => {
  assert.equal(barTucked({ ...idle, now: 5000, lastTouch: 0 }), false);
  assert.equal(barTucked({ ...idle, now: TUCK_AFTER_MS, lastTouch: 0 }), true);
  assert.equal(barTucked({ ...idle, now: TUCK_AFTER_MS + 5, lastTouch: 10 }), false, 'a fresh touch brings it back');
});

test('easing depends on elapsed time, not on how often it is asked', () => {
  const once = easeToward(100, 0, 100);
  let many = 100;
  for (let i = 0; i < 10; i++) many = easeToward(many, 0, 10);
  assert.ok(Math.abs(once - many) < 1e-9, 'ten small steps equal one big one');
  assert.equal(easeToward(50, 50, 16), 50);
  assert.equal(easeToward(100, 0, 0), 100, 'no time, no movement');
  assert.ok(easeToward(100, 0, 1e6) < 0.01, 'settles on the target');
});

// The rules for what Pip may do given what it's in the middle of (public/activity.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOING, isDoing, lifeBusy, freeForMoment, wakeWanted, idleEnoughToReload, mayStartle, WAKE_THROUGH } from '../public/activity.js';

const idle = (over = {}) => ({ doing: Object.fromEntries(DOING.map(k => [k, false])), quiet: false, visible: true, asleep: false, focusing: false, wakeOn: true, typing: false, sinceTouch: 60000, ...over });
const with_ = (name, over) => { const s = idle(over); s.doing[name] = true; return s; };

test('idle: everything is allowed', () => {
  const s = idle();
  assert.equal(isDoing(s.doing), false);
  assert.equal(lifeBusy(s), false);
  assert.equal(freeForMoment(s), true);
  assert.equal(wakeWanted(s), true);
  assert.equal(idleEnoughToReload(s), true);
  assert.equal(mayStartle(s), true);
});

test('every activity holds idle life, moments and updates; the wake word keeps going through a game, video or countdown', () => {
  for (const name of DOING) {
    const s = with_(name);
    assert.equal(lifeBusy(s), true, `${name}: idle life holds still`);
    assert.equal(freeForMoment(s), false, `${name}: no moment over it`);
    assert.equal(freeForMoment(s, true), false, `${name}: not even one worth waking for`);
    assert.equal(idleEnoughToReload(s), false, `${name}: no reload`);
    assert.equal(wakeWanted(s), WAKE_THROUGH.includes(name), `${name}: wake word`);
    assert.equal(mayStartle(s), ['game', 'video'].includes(name), `${name}: startle`);
  }
});

test('quiet modes, a hidden page, sleep, typing and a recent touch', () => {
  assert.equal(freeForMoment(idle({ quiet: true })), false);
  assert.equal(wakeWanted(idle({ quiet: true })), false);
  assert.equal(lifeBusy(idle({ quiet: true })), true);
  assert.equal(mayStartle(idle({ quiet: true })), false);
  assert.equal(idleEnoughToReload(idle({ quiet: true })), true, 'an update can arrive in busy or privacy mode');
  assert.equal(freeForMoment(idle({ visible: false })), false);
  assert.equal(wakeWanted(idle({ visible: false })), false);
  assert.equal(freeForMoment(idle({ asleep: true })), false);
  assert.equal(freeForMoment(idle({ asleep: true }), true), true, 'worth waking for');
  assert.equal(lifeBusy(idle({ focusing: true })), true);
  assert.equal(wakeWanted(idle({ wakeOn: false })), false);
  assert.equal(idleEnoughToReload(idle({ typing: true })), false);
  assert.equal(idleEnoughToReload(idle({ sinceTouch: 10000 })), false);
});

test('app.js names exactly these activities', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
  const m = /doing: \{([^}]*)\}/.exec(src);
  assert.ok(m, 'app.js builds the doing object in snapshot()');
  assert.deepEqual(m[1].split(',').map(p => p.split(':')[0].trim()).filter(Boolean), DOING);
});

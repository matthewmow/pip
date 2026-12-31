import test from 'node:test';
import assert from 'node:assert/strict';
import { createSand, hourglassShape, setUpHourglass, grainsDue, screenGravity, GRAIN_SIZES, grainPx } from '../public/sand.js';

const rng = (seed = 1) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const run = (sand, g, frames) => { for (let i = 0; i < frames; i++) sand.step(g); };

test('grains fall to the floor and pile up instead of stacking in a tower', () => {
  const sand = createSand(31, 30, { random: rng() });
  for (let y = 0; y < 15; y++) sand.add(15, y);
  run(sand, { x: 0, y: 1 }, 200);
  assert.equal(sand.count, 15);
  assert.ok(sand.countWhere((x, y) => y === 29) >= 5, 'spread along the floor');
  assert.ok(sand.countWhere((x, y) => y < 25) === 0, 'no tall tower left');
});

test('grains never overlap and never go through walls', () => {
  const sand = createSand(20, 20, { random: rng(3) });
  for (let x = 0; x < 20; x++) sand.setWall(x, 12);
  sand.setWall(10, 12, false); // a one-cell hole
  for (let i = 0; i < 120; i++) sand.add(i % 20, Math.floor(i / 20));
  run(sand, { x: 0, y: 1 }, 400);
  const seen = new Set();
  sand.each((x, y) => { const k = `${x},${y}`; assert.ok(!seen.has(k), 'two grains in one cell'); seen.add(k); assert.ok(!sand.isWall(x, y), 'grain in a wall'); });
  assert.equal(seen.size, 120);
  assert.ok(sand.countWhere((x, y) => y > 12) > 10, 'some went through the hole');
});

test('tilting moves the sand sideways, and a phone lying flat leaves it still', () => {
  const sand = createSand(40, 20, { random: rng(5) });
  for (let i = 0; i < 100; i++) sand.add(15 + (i % 10), 19 - Math.floor(i / 10));
  assert.equal(sand.step({ x: 0, y: .05 }), 0, 'flat: nothing moves');
  run(sand, { x: 1, y: .2 }, 300);
  let sum = 0; sand.each(x => { sum += x; });
  assert.ok(sum / 100 > 32, `heaped against the right wall, mean x ${sum / 100}`);
});

test('a drag pushes grains along, and a tap splashes them up', () => {
  const sand = createSand(30, 20, { random: rng(7) });
  for (let x = 5; x < 25; x++) for (let y = 15; y < 20; y++) sand.add(x, y);
  const before = sand.countWhere(x => x >= 20);
  assert.ok(sand.push(12, 17, 4, 0, 3) > 0);
  assert.ok(sand.countWhere(x => x >= 20) >= before);
  assert.ok(sand.splash(15, 15, 5) > 0);
  assert.ok(sand.countWhere((x, y) => y < 15) > 0, 'some grains thrown up');
});

test('the hourglass holds its sand until the timer lets it through, then empties the top exactly', () => {
  const shape = hourglassShape(60, 120);
  const sand = createSand(60, 120, { random: rng(9) });
  const { total } = setUpHourglass(sand, shape, { random: rng(2) });
  assert.ok(total > 300, `plenty of grains (${total})`);
  const inTop = () => sand.countWhere((x, y) => y <= shape.mid);
  assert.equal(inTop(), total);
  run(sand, { x: 0, y: 1 }, 60);
  assert.equal(inTop(), total, 'gate closed: nothing falls');
  // half the time gone
  sand.gate.budget = grainsDue(total, 0, 100, 50) - sand.gate.passed;
  run(sand, { x: 0, y: 1 }, 400);
  const half = Math.floor(total / 2);
  assert.equal(sand.gate.passed, half);
  assert.equal(inTop(), total - half);
  // time's up
  sand.gate.budget = grainsDue(total, 0, 100, 100) - sand.gate.passed;
  run(sand, { x: 0, y: 1 }, 1500);
  assert.equal(inTop(), 0, 'top empty at the end');
});

test('an hourglass opened partway through starts with the right split', () => {
  const shape = hourglassShape(40, 80);
  const sand = createSand(40, 80);
  const { total } = setUpHourglass(sand, shape, { left: .25 });
  assert.equal(sand.countWhere((x, y) => y < shape.mid), Math.round(total * .25));
  assert.equal(sand.gate.passed, total - Math.round(total * .25));
});

test('grainsDue runs from none to all', () => {
  assert.equal(grainsDue(100, 0, 1000, -5), 0);
  assert.equal(grainsDue(100, 0, 1000, 250), 25);
  assert.equal(grainsDue(100, 0, 1000, 5000), 100);
  assert.equal(grainsDue(100, 10, 10, 10), 100);
});

test('tilt: upright gravity points down the screen in every orientation, and iPhone axes are flipped', () => {
  // Android-style reading, phone upright in portrait: +9.81 on y (the push back up)
  assert.deepEqual(roundG(screenGravity({ x: 0, y: 9.81 })), { x: 0, y: 1 });
  // the same physical position on an iPhone reports -9.81
  assert.deepEqual(roundG(screenGravity({ x: 0, y: -9.81 }, { flip: -1 })), { x: 0, y: 1 });
  // landscape, turned so the phone's right edge is up: +9.81 on x
  assert.deepEqual(roundG(screenGravity({ x: 9.81, y: 0 }, { angle: 90 })), { x: 0, y: 1 });
  assert.deepEqual(roundG(screenGravity({ x: -9.81, y: 0 }, { angle: 270 })), { x: 0, y: 1 });
  // tipped to the right in portrait: sand runs right
  assert.ok(screenGravity({ x: -7, y: 7 }).x > .5);
  assert.equal(screenGravity({ x: null, y: 1 }), null);
});
const roundG = g => ({ x: Math.round(g.x * 100) / 100 + 0, y: Math.round(g.y * 100) / 100 + 0 });

test('grain sizes: fine still visible, chunky still flowing', () => {
  assert.ok(GRAIN_SIZES.fine >= 3 && GRAIN_SIZES.chunky <= 12);
  assert.equal(grainPx('nonsense'), GRAIN_SIZES.medium);
});

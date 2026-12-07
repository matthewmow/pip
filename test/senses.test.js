// Phone-sensor detectors (public/senses.js): no browser needed, they work on plain numbers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMotionDetector, createBatteryWatcher, createLightWatcher } from '../public/senses.js';

// A phone on a desk, fed samples at about 60 per second. A small deterministic wobble stands in for sensor noise.
function rig(opts) {
  const events = []; let t = 0, k = 0;
  const det = createMotionDetector({ emit: (kind, value) => events.push(value === undefined ? kind : [kind, Math.round(value * 100) / 100]) });
  const wobble = () => Math.sin(k++ * 1.7) * .05;
  const run = (ms, f) => { for (const end = t + ms; t < end; t += 16) det.feed({ t, ...f(t) }, opts); };
  const rest = () => ({ x: wobble(), y: 9.81 + wobble(), z: wobble() });
  return { events, run, rest, det };
}

test('a phone at rest feels nothing, even for a long time', () => {
  const { events, run, rest } = rig();
  run(30000, rest);
  assert.deepEqual(events, []);
});

test('picked up after resting, then set down', () => {
  const { events, run, rest } = rig();
  run(6000, rest);
  run(900, () => ({ x: 3, y: 6, z: 6.5 }));                       // turned well away from where it sat
  assert.deepEqual(events.filter(e => !Array.isArray(e)), ['pickup']);
  run(3500, () => ({ x: 3, y: 6, z: 6.5 }));                      // and now still
  const putdown = events.find(e => e[0] === 'putdown');
  assert.ok(putdown && putdown[1] > 1000, 'set down after being held, with how long it was held');
});

test('a hard shake is a shake, not also a pickup', () => {
  const { events, run, rest } = rig();
  run(6000, rest);
  run(1000, t => ({ x: 0, y: 9.81 + (Math.floor(t / 60) % 2 ? 14 : -14), z: 0 }));
  const kinds = events.map(e => (Array.isArray(e) ? e[0] : e));
  assert.equal(kinds.filter(k => k === 'shake').length, 1);
  assert.ok(!kinds.includes('pickup'));
});

test('a tiny bump on the desk is ignored', () => {
  const { events, run, rest } = rig();
  run(6000, rest);
  run(100, () => ({ x: 0, y: 9.81 + 3, z: 0 }));
  run(5000, rest);
  assert.deepEqual(events, []);
});

test('a small lean slides the eyes downhill, and the sign flips with the lean', () => {
  const a = rig(); a.run(6000, a.rest); a.run(1000, () => ({ x: 2.5, y: 9.4, z: 0 }));
  const b = rig(); b.run(6000, b.rest); b.run(1000, () => ({ x: -2.5, y: 9.4, z: 0 }));
  const first = r => r.events.find(e => e[0] === 'tilt')?.[1];
  assert.ok(first(a) < -.25 && first(b) > .25 && Math.abs(first(a) + first(b)) < .1, 'leans left and right slide opposite ways');
  assert.ok(!a.events.includes('pickup'), 'a 15 degree lean is not a pickup');
});

test('iPhones report the axes the other way round, and a rotated screen swaps left and right', () => {
  const flip = rig({ flip: -1 }); flip.run(6000, () => ({ x: 0, y: -9.81, z: 0 })); flip.run(1000, () => ({ x: -2.5, y: -9.4, z: 0 }));
  assert.ok(flip.events.find(e => e[0] === 'tilt')?.[1] < -.25, 'same lean, same answer after flipping');
  const side = rig({ angle: 90 }); side.run(6000, () => ({ x: 9.81, y: 0, z: 0 })); side.run(1000, () => ({ x: 9.4, y: 2.5, z: 0 }));
  assert.ok(side.events.some(e => e[0] === 'tilt'), 'landscape works too');
});

test('missing or broken samples are ignored', () => {
  const { det, events } = rig();
  det.feed({ t: 0, x: null, y: 9.8, z: 0 }); det.feed({ t: 1, x: NaN, y: 9.8, z: 0 }); det.feed({});
  assert.deepEqual(events, []);
});

test('battery: plugged, unplugged, low once, critical once, full once', () => {
  const got = []; const watch = createBatteryWatcher({ emit: k => got.push(k) });
  const feed = list => list.forEach(([level, charging]) => watch({ level, charging }));
  feed([[.5, false]]);                           // the first reading is only a baseline
  assert.deepEqual(got, []);
  feed([[.5, true], [.99, true], [1, true], [1, true]]);
  assert.deepEqual(got, ['plugged', 'full']);
  got.length = 0;
  feed([[1, false], [.5, false], [.21, false], [.2, false], [.19, false], [.15, false], [.07, false], [.06, false]]);
  assert.deepEqual(got, ['unplugged', 'low', 'critical']);
  got.length = 0;
  feed([[.06, true], [.9, true], [.9, false], [.19, false]]);   // charged up, then ran down again: warns again
  assert.deepEqual(got, ['plugged', 'unplugged', 'low']);
});

test('battery: starting low or already charging says nothing', () => {
  const got = []; createBatteryWatcher({ emit: k => got.push(k) })({ level: .1, charging: false });
  const w = createBatteryWatcher({ emit: k => got.push(k) }); w({ level: 1, charging: true }); w({ level: 1, charging: true });
  assert.deepEqual(got, []);
});

test('light: dark after eight quiet seconds, light when it comes back', () => {
  const got = []; const watch = createLightWatcher({ emit: k => got.push(k) });
  for (let i = 0; i < 7; i++) watch(2, i * 1000);
  assert.deepEqual(got, [], 'not yet');
  watch(2, 8000); watch(2, 9000);
  watch(20, 10000);                              // a bit of light isn't morning
  watch(100, 11000);
  assert.deepEqual(got, ['dark', 'light']);
  const blip = []; const w2 = createLightWatcher({ emit: k => blip.push(k) });
  w2(2, 0); w2(2, 3000); w2(300, 4000); w2(2, 5000); w2(2, 9000);
  assert.deepEqual(blip, [], 'a passing shadow never counts');
});

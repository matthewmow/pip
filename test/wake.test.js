// The wake phrases must only use tokens the keyword-spotting model knows, or it silently ignores them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('every wake-phrase token is in the KWS model vocabulary', async () => {
  globalThis.window ??= {}; // wake.js only touches window when it starts listening
  const { KEYWORDS } = await import('../public/wake.js');
  const vocab = new Set((await readFile(new URL('../tools/wake/tokens.txt', import.meta.url), 'utf8')).split('\n').map(l => l.split(' ')[0]));
  const lines = KEYWORDS.split('\n');
  assert.ok(lines.length >= 2);
  for (const line of lines) {
    const tokens = line.split(' ').filter(t => !/^[@:#]/.test(t));
    for (const t of tokens) assert.ok(vocab.has(t), `"${t}" (in "${line}") isn't in tokens.txt`);
    assert.match(line, / @[A-Z_]+$/, 'each phrase ends with an @LABEL');
  }
});

test('every sensitivity level uses only known tokens, and higher levels are easier to trigger', async () => {
  globalThis.window ??= {};
  const { SENSITIVITY, keywordsFor, DEFAULT_SENSITIVITY } = await import('../public/wake.js');
  const vocab = new Set((await readFile(new URL('../tools/wake/tokens.txt', import.meta.url), 'utf8')).split('\n').map(l => l.split(' ')[0]));
  for (const level of Object.keys(SENSITIVITY)) {
    for (const line of keywordsFor(level).split('\n')) {
      for (const t of line.split(' ').filter(t => !/^[@:#]/.test(t))) assert.ok(vocab.has(t), `${level}: "${t}"`);
      assert.match(line, new RegExp(` :${SENSITIVITY[level].boost} #${SENSITIVITY[level].threshold} @HEY_PIP$`));
    }
  }
  assert.ok(SENSITIVITY.normal.threshold > SENSITIVITY.high.threshold && SENSITIVITY.high.threshold > SENSITIVITY.max.threshold);
  assert.ok(SENSITIVITY[DEFAULT_SENSITIVITY]);
  assert.equal(keywordsFor('nonsense'), keywordsFor(DEFAULT_SENSITIVITY));
});

test('quiet speech is turned up, ordinary speech and silence are left alone', async () => {
  globalThis.window ??= {};
  const { createLeveler, GAIN } = await import('../public/wake.js');
  const run = (levels, rounds = 40) => { const l = createLeveler(); for (let i = 0; i < rounds; i++) for (const v of levels) l.track(v); return l; };
  const soft = run([0.0004, 0.012]);     // a quiet room, then a soft voice
  assert.ok(soft.gain > 3 && soft.gain <= GAIN.max, `soft voice gain ${soft.gain}`);
  const normal = run([0.0004, 0.08]);    // ordinary speaking level
  assert.ok(normal.gain < 1.1, `normal voice gain ${normal.gain}`);
  const silent = createLeveler(); for (let i = 0; i < 80; i++) silent.track(0.0003);
  assert.ok(silent.gain < 1.1, 'silence on its own is not amplified');
  const out = soft.apply(Float32Array.from([0.01, -0.5, 0.9]));
  assert.ok(Math.abs(out[0]) > 0.01 && out.every(v => Math.abs(v) < 1), 'boosted and softly limited');
});

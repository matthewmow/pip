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

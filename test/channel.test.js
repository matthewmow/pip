import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isTestBuild, buildLabel } from '../public/channel.js';

test('production looks normal, previews and local dev get outlined eyes', () => {
  for (const h of ['pip.saltmarshai.com', 'pip.someone.workers.dev', 'PIP.Someone.workers.dev', 'example.com', '']) assert.equal(isTestBuild(h), false, h);
  for (const h of ['followup-pip.someone.workers.dev', 'a1b2c3d4-pip.someone.workers.dev', 'localhost', '127.0.0.1']) assert.equal(isTestBuild(h), true, h);
});

test('build stamp shows the deploy time and the start of the version id', () => {
  assert.equal(buildLabel('3f9a1c2d-0000-4000-8000-000000000000', '2026-12-07T21:32:05.000Z', 'America/Denver'), '12-07 14:32 · 3f9a1c');
  assert.equal(buildLabel('3f9a1c2d-0000', null), '3f9a1c');
  assert.equal(buildLabel('3f9a1c2d-0000', 'not a date'), '3f9a1c');
  assert.equal(buildLabel(null, null), 'dev');
});

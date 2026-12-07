import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isTestBuild } from '../public/channel.js';

test('production looks normal, previews and local dev get outlined eyes', () => {
  for (const h of ['pip.saltmarshai.com', 'pip.someone.workers.dev', 'PIP.Someone.workers.dev', 'example.com', '']) assert.equal(isTestBuild(h), false, h);
  for (const h of ['followup-pip.someone.workers.dev', 'a1b2c3d4-pip.someone.workers.dev', 'localhost', '127.0.0.1']) assert.equal(isTestBuild(h), true, h);
});

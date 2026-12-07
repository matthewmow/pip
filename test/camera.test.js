// "What am I holding?": one photo goes to Claude with one message, never anywhere else.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, { parseReply } from '../src/worker.js';
import { cleanImage, withImage, MAX_IMAGE_CHARS } from '../src/camera.js';
import { SKILLS } from '../src/skills.js';
import { fitWithin } from '../public/camera.js';

const env = () => ({ ANTHROPIC_API_KEY: 'k', MODEL: 'm', WEB_SEARCH: 'off' });
const post = body => new Request('http://local/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

test('only small, real images get through', () => {
  assert.deepEqual(cleanImage({ type: 'image/jpeg', data: 'QUJD' }), { type: 'image/jpeg', data: 'QUJD' });
  for (const bad of [null, 'x', { type: 'image/gif', data: 'QUJD' }, { type: 'image/jpeg', data: '' }, { type: 'image/jpeg', data: 'not base64!' },
    { type: 'image/jpeg', data: 'A'.repeat(MAX_IMAGE_CHARS + 1) }]) assert.equal(cleanImage(bad), null);
});

test('the photo goes in front of the last message text only', () => {
  const msgs = [{ role: 'user', content: 'what am I holding?' }, { role: 'assistant', content: 'Let me see!' }, { role: 'user', content: 'Here it is.' }];
  const out = withImage(msgs, { type: 'image/jpeg', data: 'QUJD' });
  assert.deepEqual(out.slice(0, 2), msgs.slice(0, 2));
  assert.equal(out[2].content[0].type, 'image');
  assert.equal(out[2].content[0].source.data, 'QUJD');
  assert.deepEqual(out[2].content[1], { type: 'text', text: 'Here it is.' });
  assert.equal(withImage(msgs, null), msgs);
});

test('chat sends the photo to Claude, and asks for one through the camera field', async () => {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ content: [{ type: 'tool_use', name: 'express', input: { say: 'Let me see!', emotion: 'curious', camera: true } }] }));
  };
  const res = await worker.fetch(post({ messages: [{ role: 'user', content: 'Here it is.' }], image: { type: 'image/jpeg', data: 'QUJD' } }), env());
  assert.equal((await res.json()).camera, true);
  assert.equal(calls[0].messages.at(-1).content[0].type, 'image');
  await worker.fetch(post({ messages: [{ role: 'user', content: 'hi' }], image: { type: 'image/gif', data: 'QUJD' } }), env());
  assert.equal(calls[1].messages.at(-1).content, 'hi', 'a bad image is dropped, the message still goes');
  assert.equal(parseReply({ content: [{ type: 'tool_use', name: 'express', input: { say: 'x', emotion: 'happy', camera: 'yes' } }] }).camera, undefined);
  assert.ok(SKILLS.some(s => s.id === 'camera'));
});

test('photos are scaled down to fit, keeping their shape', () => {
  assert.deepEqual(fitWithin(1920, 1080, 640), { width: 640, height: 360 });
  assert.deepEqual(fitWithin(1080, 1920, 640), { width: 360, height: 640 });
  assert.deepEqual(fitWithin(320, 240, 640), { width: 320, height: 240 });
});

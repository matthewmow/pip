// The floating clock skill on the Worker side: the express field, the prompt and the skills list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseReply, systemParts } from '../src/worker.js';
import { SKILLS, CLOCK_FORMATS, skillsPrompt } from '../src/skills.js';

const reply = input => parseReply({ content: [{ type: 'tool_use', name: 'express', input: { emotion: 'happy', say: 'There you go!', ...input } }] });

test('clock requests reach the browser, and only well-formed ones', () => {
  assert.deepEqual(reply({ clock: { show: true } }).clock, { show: true });
  assert.deepEqual(reply({ clock: { show: true, format: '24h', seconds: true } }).clock, { show: true, format: '24h', seconds: true });
  assert.deepEqual(reply({ clock: { show: false } }).clock, { show: false });
  assert.deepEqual(reply({ clock: { show: true, format: 'roman', seconds: 'yes' } }).clock, { show: true }, 'unknown formats and non-booleans are dropped');
  assert.equal(reply({ clock: { format: '24h' } }).clock, undefined, 'show is required');
  assert.equal(reply({ clock: 'on' }).clock, undefined);
  assert.equal(reply({}).clock, undefined);
});

test('the clock is a skill with prompt instructions, for home and work', () => {
  const skill = SKILLS.find(s => s.id === 'clock');
  assert.ok(skill, 'listed in SKILLS');
  assert.equal(skill.where, 'both');
  for (const profile of ['home', 'work']) assert.match(skillsPrompt(profile), /Clock:.*"clock"/);
});

test('the prompt says when the clock is already showing, in the live part only', () => {
  const on = systemParts('Pip', 'playful', { clockOn: true }), off = systemParts('Pip', 'playful');
  assert.match(on.live, /floating clock is showing/);
  assert.doesNotMatch(off.live, /floating clock/);
  assert.doesNotMatch(on.stable, /showing on screen right now/, 'per-turn state stays out of the cached prompt');
});

test('clock formats match what the face draws', async () => {
  const face = await readFile(new URL('../public/face.js', import.meta.url), 'utf8');
  for (const f of CLOCK_FORMATS) assert.ok(face.includes(`'${f}'`), `face.js knows ${f}`);
});

test('asked what it can do, Pip offers a few categories instead of reciting everything', () => {
  const home = skillsPrompt('home'), work = skillsPrompt('work');
  for (const p of [home, work]) {
    assert.match(p, /What you can do: .*never recite a long list/);
    assert.match(p, /if asked what you can do, follow "What you can do"/);
  }
  assert.match(home, /\n {2}Games: trivia/);
  assert.match(work, /\n {2}Quick breaks: trivia/);
});

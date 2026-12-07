// Ways Pip used to get stuck: a recogniser that never ends, a TTS request or audio resume that never
// answers, and a wake-word start that finished after it had been paused (holding the mic while Pip talked).
import { test } from 'node:test';
import assert from 'node:assert/strict';

// A recogniser that never fires onend unless aborted, like Safari on a bad day. Must exist before voice.js loads.
class StuckRecognition {
  static last = null;
  constructor() { StuckRecognition.last = this; this.aborted = false; }
  start() {}
  stop() { /* Safari sometimes just... doesn't */ }
  abort() { this.aborted = true; }
}
globalThis.webkitSpeechRecognition = StuckRecognition;
// A browser voice that takes its time to start, like a hosted clip still on its way.
const spoken = [];
globalThis.speechSynthesis = { speaking: false, pending: true, getVoices: () => [], speak: u => spoken.push(u), cancel() {} };
globalThis.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
globalThis.window ??= {};
const voice = await import('../public/voice.js');

test('stop() ends listening even when the recogniser never fires onend', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const got = [];
  const s = voice.listen({ onFinal: x => got.push(['final', x]), onEnd: () => got.push(['end']) });
  StuckRecognition.last.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: 'hello pip' }], { isFinal: false })] });
  s.stop();
  assert.deepEqual(got, []);
  t.mock.timers.tick(voice.LISTEN_STOP_GRACE_MS);
  assert.ok(StuckRecognition.last.aborted);
  assert.deepEqual(got, [['final', 'hello pip'], ['end']]);
  StuckRecognition.last.onend(); // a late onend changes nothing
  assert.equal(got.length, 2);
});

test('within() rejects a promise that never settles, and passes through one that does', async () => {
  await assert.rejects(voice.within(new Promise(() => {}), 10, 'tts timeout'), /tts timeout/);
  assert.equal(await voice.within(Promise.resolve(7), 1000), 7);
  await assert.rejects(voice.within(Promise.reject(new Error('boom')), 1000), /boom/);
});

test('a wake-word start that is paused while the mic opens lets go of the mic and stays paused', async () => {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let grant; const stopped = [];
  const track = { stop: () => stopped.push('track') };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, writable: true, value: {
    mediaDevices: { getUserMedia: () => new Promise(r => { grant = () => r({ getTracks: () => [track] }); }) },
  } });
  class FakeCtx {
    state = 'running'; sampleRate = 16000; destination = {};
    createScriptProcessor() { return { connect() {} }; }
    createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
    resume() { return Promise.resolve(); } suspend() { return Promise.resolve(); }
  }
  globalThis.window.AudioContext = FakeCtx;
  try {
    const { createWake } = await import('../public/wake.js');
    const states = [];
    const w = createWake({ onState: s => states.push(s) });
    const starting = w.start();
    assert.equal(w.state, 'loading');
    w.pause(); // e.g. hold-to-talk on the same tap that armed the wake word
    grant();
    assert.equal(await starting, false);
    assert.equal(w.state, 'paused');
    assert.deepEqual(stopped, ['track']);
    assert.deepEqual(states, ['loading', 'paused']);
  } finally {
    delete globalThis.window.AudioContext;
    if (had) Object.defineProperty(globalThis, 'navigator', had);
  }
});

test('a reply counts as talking from the moment its voice is set up, before any sound starts', () => {
  let ended = 0;
  const sp = voice.createSpeaker({ onEnd: () => ended++ });
  assert.equal(voice.active(), true, 'set up but silent: the mic must stay away');
  sp.push('Hello there, this is a sentence.');
  assert.equal(voice.active(), true);
  spoken.at(-1).onstart(); spoken.at(-1).onend();
  assert.equal(voice.active(), true, 'between sentences, before end(): still talking');
  sp.end();
  assert.equal(voice.active(), false);
  assert.equal(ended, 1);
});

test('listen() says when the mic is really capturing, once, and not after it ended', () => {
  let ready = 0;
  const s = voice.listen({ onReady: () => ready++ });
  const rec = StuckRecognition.last;
  assert.equal(ready, 0, 'start() alone is not ready');
  rec.onaudiostart(); rec.onaudiostart();
  assert.equal(ready, 1);
  s.stop(); rec.onend();
  const s2 = voice.listen({ onReady: () => ready++ });
  StuckRecognition.last.onend();
  StuckRecognition.last.onaudiostart();
  assert.equal(ready, 1, 'ended before the mic opened: never ready');
  s2.stop();
});

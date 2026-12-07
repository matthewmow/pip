// meditation.js — runs a guided meditation in the browser: each step is spoken slowly, then a
// quiet pause, while the face sits in the 'meditate' pose (eyes low, the whole face breathing).
// The script comes from Claude through the Worker (src/meditation.js cleans it and fits the pauses
// to the time asked for). No microphone while it runs: app.js keeps the wake word off, and a tap
// anywhere ends it.
//
//   const med = createMeditation({ speak, wait, onStep, onEnd });
//   med.start({ minutes, steps: [{ say, pause }] });
//   med.stop();          // ends early; onEnd(false)
//   med.active, med.secondsLeft()

export function createMeditation({ speak = async () => {}, wait = ms => new Promise(r => setTimeout(r, ms)), onStep = () => {}, onEnd = () => {}, now = () => Date.now() } = {}) {
  let run = 0, active = false, endsAt = 0;

  async function start(plan) {
    const my = ++run;
    active = true;
    endsAt = now() + (plan.minutes || 1) * 60000;
    for (let i = 0; i < plan.steps.length; i++) {
      if (my !== run) return;
      const step = plan.steps[i];
      onStep(step, i);
      await speak(step.say);
      if (my !== run) return;
      // Pauses are waited out in short slices, so stop() takes effect within a second.
      for (let left = (step.pause || 0) * 1000; left > 0 && my === run; left -= 500) await wait(Math.min(500, left));
    }
    if (my !== run) return;
    active = false;
    onEnd(true);
  }

  return {
    start,
    stop() { if (!active) return; run++; active = false; onEnd(false); },
    get active() { return active; },
    secondsLeft: () => Math.max(0, Math.round((endsAt - now()) / 1000)),
  };
}

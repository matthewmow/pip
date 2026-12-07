// meditation.js — a guided meditation Pip leads itself. Claude writes the script in the express
// "meditate" field ({ minutes, steps: [{ say, pause }] }); this cleans it and stretches or shrinks
// the pauses so the whole thing lasts about as long as they asked. The browser (public/meditation.js)
// reads the steps slowly with the eyes dimmed and breathing.

export const MAX_MINUTES = 30, MAX_STEPS = 40, MAX_STEP_CHARS = 300, MAX_PAUSE = 240;
const WORDS_PER_SEC = 2.2; // slow, calm speech

export const speakSeconds = text => String(text).trim().split(/\s+/).filter(Boolean).length / WORDS_PER_SEC;

export function cleanMeditation(m) {
  if (!m || typeof m !== 'object' || !Array.isArray(m.steps)) return null;
  const minutes = Math.min(MAX_MINUTES, Math.max(1, Math.round(Number(m.minutes) || 5)));
  const steps = m.steps.slice(0, MAX_STEPS)
    .map(s => ({ say: typeof s?.say === 'string' ? s.say.replace(/\s+/g, ' ').trim().slice(0, MAX_STEP_CHARS) : '', pause: Math.max(0, Number(s?.pause) || 0) }))
    .filter(s => s.say);
  if (!steps.length) return null;
  // Fit the pauses to the time asked for: what speech doesn't fill is quiet, shared out like Claude's pauses.
  const target = minutes * 60, speech = steps.reduce((t, s) => t + speakSeconds(s.say), 0);
  let quiet = Math.max(steps.length * 3, target - speech);
  const last = steps[steps.length - 1];
  last.pause = Math.min(8, last.pause || 4); // end gently, not with a long silence
  quiet -= last.pause;
  // Share the rest out in proportion to Claude's pauses; time a capped pause can't hold goes to the others.
  let open = steps.slice(0, -1);
  const weight = s => s.pause || 1;
  for (let round = 0; round < 4 && open.length && quiet > 0; round++) {
    const total = open.reduce((t, s) => t + weight(s), 0), share = new Map(open.map(s => [s, weight(s) / total * quiet]));
    quiet = 0;
    for (const s of open) { const want = share.get(s); s.pause = Math.min(MAX_PAUSE, want); quiet += want - s.pause; }
    open = open.filter(s => s.pause < MAX_PAUSE);
  }
  for (const s of steps) s.pause = Math.round(s.pause);
  return { minutes, steps };
}

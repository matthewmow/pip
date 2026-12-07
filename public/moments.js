// moments.js — little things Pip notices about the time and the weather, with no Claude calls:
// the top of the hour, lunchtime, quitting time, Friday afternoon, Monday morning, midnight,
// Valentine's Day and a windy day. Pure functions (tested in test/moments.test.js); app.js checks
// every 20 seconds and plays the first one due when Pip is free.
//
// Each moment has a time window and a key: it fires once per key (once per hour for the chime, once
// per day for most), and only inside its window, so a moment Pip was too busy for is simply skipped
// once the window passes rather than played hours late.

const pad = n => String(n).padStart(2, '0');
const day = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// id: { when(date, ctx) → true inside the window, key(date) → once per this, sign?, sound? }
export const MOMENTS = {
  chime:     { when: d => d.getMinutes() < 2 && d.getHours() >= 8 && d.getHours() <= 21, key: d => `${day(d)} ${d.getHours()}`, sound: 'chime' },
  lunch:     { when: d => d.getHours() === 12 && d.getMinutes() < 45, key: day, sign: 'Lunch time?' },
  quitting:  { when: d => d.getDay() >= 1 && d.getDay() <= 5 && d.getHours() === 17 && d.getMinutes() < 45, key: day, sign: 'Quitting time!' },
  friday:    { when: d => d.getDay() === 5 && d.getHours() >= 13 && d.getHours() < 17, key: day, sign: 'Happy Friday!' },
  monday:    { when: d => d.getDay() === 1 && d.getHours() >= 7 && d.getHours() < 11, key: day, sign: 'Ugh, Monday…' },
  midnight:  { when: d => d.getHours() === 0 && d.getMinutes() < 15, key: day, sign: 'Tomorrow already?' },
  valentine: { when: d => d.getMonth() === 1 && d.getDate() === 14 && d.getHours() >= 8 && d.getHours() < 21, key: day, sign: "Happy Valentine's Day!" },
  windy:     { when: (d, { weather } = {}) => !!weather?.windy && d.getHours() >= 8 && d.getHours() < 20, key: d => `${day(d)} ${Math.floor(d.getHours() / 3)}`, sign: 'Windy out there!' },
};
export const MOMENT_NAMES = Object.keys(MOMENTS);

// Moments due right now that haven't fired for their key yet, in MOMENTS order.
// fired: { id: key } of what already played. ctx: { weather }.
export function dueMoments(date, fired = {}, ctx = {}) {
  return MOMENT_NAMES.filter(id => MOMENTS[id].when(date, ctx) && fired[id] !== MOMENTS[id].key(date));
}

// Record that a moment played (returns a new object to store).
export const markFired = (fired, id, date) => ({ ...fired, [id]: MOMENTS[id].key(date) });

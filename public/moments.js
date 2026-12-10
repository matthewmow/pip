// moments.js — little things Pip notices about the time and the weather, with no Claude calls:
// the top of the hour, lunchtime, quitting time, Friday afternoon, Monday morning, midnight,
// Valentine's Day and a windy day. Pure functions (tested in test/moments.test.js); app.js checks
// every 20 seconds and plays the first one due when Pip is free.
//
// Each moment has a time window and a key: it fires once per key (once per hour for the chime, once
// per day for most), and only inside its window, so a moment Pip was too busy for is simply skipped
// once the window passes rather than played hours late.

import { thanksgivingDay } from './holidays.js';

const pad = n => String(n).padStart(2, '0');
const day = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// id: { when(date, ctx) → true inside the window, key(date) → once per this, sign?, sound? }
export const MOMENTS = {
  chime:     { when: d => d.getMinutes() < 2 && d.getHours() >= 8 && d.getHours() <= 21, key: d => `${day(d)} ${d.getHours()}`, sound: 'chime' },
  lunch:     { when: d => d.getHours() === 12 && d.getMinutes() < 45, key: day, sign: 'Lunch time?' },
  quitting:  { when: d => d.getDay() >= 1 && d.getDay() <= 5 && d.getHours() === 17 && d.getMinutes() < 45, key: day, sign: 'Quitting time!' },
  friday:    { when: d => d.getDay() === 5 && d.getHours() >= 13 && d.getHours() < 17, key: day, sign: 'Happy Friday!' },
  monday:    { when: d => d.getDay() === 1 && d.getHours() >= 7 && d.getHours() < 11, key: day, sign: 'Ugh, Monday…' },
  midnight:  { when: d => d.getHours() === 0 && d.getMinutes() < 15 && !(d.getMonth() === 0 && d.getDate() === 1), key: day, sign: 'Tomorrow already?' },
  valentine: { when: d => d.getMonth() === 1 && d.getDate() === 14 && d.getHours() >= 8 && d.getHours() < 21, key: day, sign: "Happy Valentine's Day!" },
  // Holiday moments are off (Dec 9, 2026): no holiday surprises unless someone asks or celebrates.
  // christmaseve: { when: d => d.getMonth() === 11 && d.getDate() === 24 && d.getHours() >= 17 && d.getHours() < 22, key: day, sign: "Santa's on his way!", sound: 'jingle' },
  // christmas:    { when: d => d.getMonth() === 11 && d.getDate() === 25 && d.getHours() >= 7 && d.getHours() < 21, key: day, sign: 'Merry Christmas!', sound: 'jingle' },
  // newyear:      { when: d => d.getMonth() === 0 && d.getDate() === 1 && d.getHours() < 13, key: day, sign: 'Happy New Year!', sound: 'tada' },
  // halloween:    { when: d => d.getMonth() === 9 && d.getDate() === 31 && d.getHours() >= 15 && d.getHours() < 21, key: day, sign: 'Happy Halloween!', sound: 'boing' },
  // thanksgiving: { when: d => d.getMonth() === 10 && d.getDate() === thanksgivingDay(d.getFullYear()) && d.getHours() >= 9 && d.getHours() < 20, key: day, sign: 'Happy Thanksgiving!', sound: 'chime' },
  // stpatricks:   { when: d => d.getMonth() === 2 && d.getDate() === 17 && d.getHours() >= 8 && d.getHours() < 20, key: day, sign: "Happy St. Patrick's Day!", sound: 'tada' },
  // july4:        { when: d => d.getMonth() === 6 && d.getDate() === 4 && d.getHours() >= 9 && d.getHours() < 22, key: day, sign: 'Happy Fourth of July!', sound: 'tada' },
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

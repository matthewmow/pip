// holidays.js — Pip's holiday calendar: which holiday season it is, the outfit that goes with it, and
// how long an outfit someone asked for stays on. Pure functions (tested in test/holidays.test.js).
//
// During a season Pip wears that holiday's hat on its own (the Santa hat all December). Asking Pip to
// put an outfit on or take it off (Claude's "outfit" field, or a holiday act) overrides that: until the
// season ends, or until the end of the day outside a season.

const pad = n => String(n).padStart(2, '0');
export const dayKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// id: { outfit (an OUTFITS name in face.js), name (for Pip to say), greeting (the sign), burst, sound }
export const HOLIDAYS = {
  christmas:    { outfit: 'santa', name: 'Christmas', greeting: 'Merry Christmas!', burst: 'snow', sound: 'jingle' },
  newyear:      { outfit: 'party', name: "New Year's", greeting: 'Happy New Year!', burst: 'confetti', sound: 'tada' },
  halloween:    { outfit: 'witch', name: 'Halloween', greeting: 'Happy Halloween!', burst: 'confetti', sound: 'boing' },
  thanksgiving: { outfit: 'pilgrim', name: 'Thanksgiving', greeting: 'Happy Thanksgiving!', burst: null, sound: 'chime' },
  stpatricks:   { outfit: 'leprechaun', name: "St. Patrick's Day", greeting: "Happy St. Patrick's Day!", burst: 'confetti', sound: 'tada' },
  july4:        { outfit: 'starhat', name: 'the Fourth of July', greeting: 'Happy Fourth of July!', burst: 'confetti', sound: 'tada' },
  birthday:     { outfit: 'party', name: 'a birthday', greeting: 'Happy birthday!', burst: 'confetti', sound: 'tada' },
};
export const HOLIDAY_NAMES = Object.keys(HOLIDAYS);

// The fourth Thursday of November (US Thanksgiving), as a day of the month.
export function thanksgivingDay(year) {
  const firstDow = new Date(year, 10, 1).getDay();      // 0 Sunday … 4 Thursday
  return 1 + ((4 - firstDow + 7) % 7) + 21;
}

// Each season: [first day, last day] in the date's own year (month 0-based), or null.
function seasonRange(id, year) {
  switch (id) {
    case 'christmas': return [new Date(year, 11, 1), new Date(year, 11, 26)];
    case 'halloween': return [new Date(year, 9, 24), new Date(year, 9, 31)];
    case 'thanksgiving': { const d = thanksgivingDay(year); return [new Date(year, 10, d - 3), new Date(year, 10, d + 1)]; }
    case 'stpatricks': return [new Date(year, 2, 17), new Date(year, 2, 17)];
    case 'july4': return [new Date(year, 6, 3), new Date(year, 6, 4)];
    default: return null;
  }
}
const SEASONS = ['christmas', 'halloween', 'thanksgiving', 'stpatricks', 'july4'];

// The holiday season a date falls in, or null. New Year's runs from Dec 31 through Jan 1.
export function seasonFor(date) {
  const m = date.getMonth(), d = date.getDate();
  if ((m === 11 && d === 31) || (m === 0 && d === 1)) return 'newyear';
  const day = dayKey(date);
  return SEASONS.find(id => { const [a, b] = seasonRange(id, date.getFullYear()); return day >= dayKey(a) && day <= dayKey(b); }) || null;
}

// The last day (dayKey) of the season a date is in, or that date itself outside any season.
export function seasonEnd(date) {
  const s = seasonFor(date);
  if (s === 'newyear') return dayKey(date.getMonth() === 11 ? new Date(date.getFullYear() + 1, 0, 1) : date);
  return s ? dayKey(seasonRange(s, date.getFullYear())[1]) : dayKey(date);
}

// What Pip should be wearing. choice: { name (outfit or null for "nothing"), until (dayKey) } or null.
export function outfitFor(date, choice = null) {
  if (choice && typeof choice.until === 'string' && dayKey(date) <= choice.until) return choice.name || null;
  const s = seasonFor(date);
  return s ? HOLIDAYS[s].outfit : null;
}

// The choice to store when someone asks Pip to wear something (or nothing): it lasts to the end of the season.
export const chooseOutfit = (date, name) => ({ name: name || null, until: seasonEnd(date) });

// Milliseconds until the New Year's countdown should start (10 seconds before midnight on Dec 31), if it is
// within the next `within` ms; otherwise null.
export function msToCountdown(date, within = 60000) {
  if (date.getMonth() !== 11 || date.getDate() !== 31) return null;
  const start = new Date(date.getFullYear(), 11, 31, 23, 59, 50).getTime(), ms = start - date.getTime();
  return ms >= 0 && ms <= within ? ms : null;
}

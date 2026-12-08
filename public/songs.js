// songs.js — Pip's little songbook: public-domain tunes it plays itself, chiptune style (sounds.js
// synthesizes every note; no audio files). Claude picks one with the express "song" field.
// Pure data and parsing (tested in test/songs.test.js); app.js plays them.
//
// A score is "NOTE:BEATS" pairs separated by spaces, e.g. "B4:1 D5:1 G4:1.5 A4:.5 R:1" (R is a rest).
// bpm is beats per minute for one BEATS unit. mood: 'dance' bounces, 'sway' is slow and cosy.

export const SONGS = {
  jinglebells: {
    title: 'Jingle Bells', kind: 'christmas', bpm: 176, mood: 'dance',
    score: `B4:1 B4:1 B4:2 B4:1 B4:1 B4:2 B4:1 D5:1 G4:1.5 A4:.5 B4:4
      C5:1 C5:1 C5:1.5 C5:.5 C5:1 B4:1 B4:1 B4:.5 B4:.5 B4:1 A4:1 A4:1 B4:1 A4:2 D5:2
      B4:1 B4:1 B4:2 B4:1 B4:1 B4:2 B4:1 D5:1 G4:1.5 A4:.5 B4:4
      C5:1 C5:1 C5:1.5 C5:.5 C5:1 B4:1 B4:1 B4:.5 B4:.5 D5:1 D5:1 C5:1 A4:1 G4:4`,
  },
  wewish: {
    title: 'We Wish You a Merry Christmas', kind: 'christmas', bpm: 150, mood: 'dance',
    score: `D4:1 G4:1 G4:.5 A4:.5 G4:.5 F#4:.5 E4:1 E4:1 E4:1 A4:1 A4:.5 B4:.5 A4:.5 G4:.5 F#4:1 D4:1
      D4:1 B4:1 B4:.5 C5:.5 B4:.5 A4:.5 G4:1 E4:1 D4:.5 D4:.5 E4:1 A4:1 F#4:1 G4:2
      D4:1 G4:1 G4:1 G4:1 F#4:2 F#4:1 G4:1 F#4:1 E4:1 D4:2 A4:1 B4:1 A4:1 G4:1 D5:1 D4:1
      D4:.5 D4:.5 E4:1 A4:1 F#4:1 G4:3`,
  },
  deckhalls: {
    title: 'Deck the Halls', kind: 'christmas', bpm: 152, mood: 'dance',
    score: `D5:1.5 C5:.5 B4:1 A4:1 G4:1 A4:1 B4:1 G4:1 A4:.5 B4:.5 C5:.5 A4:.5 B4:1.5 A4:.5 G4:1 F#4:1 G4:2
      D5:1.5 C5:.5 B4:1 A4:1 G4:1 A4:1 B4:1 G4:1 A4:.5 B4:.5 C5:.5 A4:.5 B4:1.5 A4:.5 G4:1 F#4:1 G4:2
      A4:1.5 B4:.5 C5:1 A4:1 B4:1.5 C5:.5 D5:1 A4:1 B4:.5 C#5:.5 D5:1 E5:.5 F#5:.5 G5:1 F#5:1 E5:1 D5:2
      D5:1.5 C5:.5 B4:1 A4:1 G4:1 A4:1 B4:1 G4:1 E5:.5 E5:.5 E5:.5 E5:.5 D5:1.5 C5:.5 B4:1 A4:1 G4:2`,
  },
  silentnight: {
    title: 'Silent Night', kind: 'christmas', bpm: 150, mood: 'sway',
    score: `G4:1.5 A4:.5 G4:1 E4:3 G4:1.5 A4:.5 G4:1 E4:3 D5:2 D5:1 B4:3 C5:2 C5:1 G4:3
      A4:2 A4:1 C5:1.5 B4:.5 A4:1 G4:1.5 A4:.5 G4:1 E4:3 A4:2 A4:1 C5:1.5 B4:.5 A4:1 G4:1.5 A4:.5 G4:1 E4:3
      D5:2 D5:1 F5:1.5 D5:.5 B4:1 C5:3 E5:3 C5:1 G4:1 E4:1 G4:1.5 F4:.5 D4:1 C4:6`,
  },
  joytoworld: {
    title: 'Joy to the World', kind: 'christmas', bpm: 100, mood: 'dance',
    score: `D5:2 C#5:.75 B4:.25 A4:1.5 G4:.5 F#4:1 E4:1 D4:1.5 A4:.5 B4:1.5 B4:.5 C#5:1.5 C#5:.5 D5:3 R:.5
      D5:.5 D5:.5 C#5:.5 B4:.5 A4:.5 A4:.75 G4:.25 F#4:.5 D5:.5 D5:.5 C#5:.5 B4:.5 A4:.5 A4:.75 G4:.25 F#4:.5
      F#4:.5 F#4:.5 F#4:.5 F#4:.5 F#4:.25 G4:.25 A4:1.5 G4:.25 F#4:.25 E4:.5 E4:.5 E4:.5 E4:.25 F#4:.25 G4:1.5 F#4:.25 E4:.25
      D4:.5 D5:1 B4:.5 A4:.75 G4:.25 F#4:.5 G4:.5 F#4:1 E4:1 D4:2`,
  },
  happybirthday: {
    title: 'Happy Birthday', kind: 'birthday', bpm: 112, mood: 'dance',
    score: `G4:.75 G4:.25 A4:1 G4:1 C5:1 B4:2 G4:.75 G4:.25 A4:1 G4:1 D5:1 C5:2
      G4:.75 G4:.25 G5:1 E5:1 C5:1 B4:1 A4:2 F5:.75 F5:.25 E5:1 C5:1 D5:1 C5:3`,
  },
};
export const SONG_NAMES = Object.keys(SONGS);

const SEMITONE = { C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 };
// 'A4' → 440, 'F#4', 'Bb3'; 'R' → 0 (a rest). Returns null for anything else.
export function noteFreq(name) {
  if (name === 'R') return 0;
  const m = /^([A-G])([#b]?)(\d)$/.exec(name);
  if (!m) return null;
  const n = SEMITONE[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (Number(m[3]) - 4) * 12;
  return Math.round(440 * 2 ** (n / 12) * 100) / 100;
}

// A score → [[frequency (0 for a rest), beats], ...]. Throws on a bad note, so a typo fails the tests.
export function parseScore(score) {
  return score.trim().split(/\s+/).map(tok => {
    const [n, b] = tok.split(':'), f = noteFreq(n), beats = Number(b);
    if (f === null || !(beats > 0)) throw new Error(`bad note "${tok}"`);
    return [f, beats];
  });
}

// How long a song lasts, in seconds.
export const songSeconds = id => parseScore(SONGS[id].score).reduce((t, [, b]) => t + b, 0) * 60 / SONGS[id].bpm;

// diary.js — Pip's diary: a short, funny journal entry for each day, written by Claude from that
// day's messages. Kept per person and per profile (work Pip's diary stays office-safe).
// Entries are written when the diary page is opened (a few at a time), and rewritten for today
// once there's more to say.

import { zonedToUtc } from './reminders.js';
import { cleanProfile } from './profiles.js';

const DAY = 24 * 60 * 60 * 1000;
const LOOKBACK_DAYS = 7;
const MAX_TRANSCRIPT = 12000;

export function localDay(ms, tz = 'UTC') {
  try { return new Date(ms).toLocaleDateString('en-CA', { timeZone: tz }); }   // YYYY-MM-DD
  catch { return new Date(ms).toISOString().slice(0, 10); }
}
export function dayBounds(day, tz = 'UTC') {
  const start = zonedToUtc(`${day}T00:00`, tz) ?? Date.parse(`${day}T00:00Z`);
  const next = localDay(start + DAY + 2 * 60 * 60 * 1000, tz); // the following local day, DST-safe
  return [start, zonedToUtc(`${next}T00:00`, tz) ?? start + DAY];
}

export async function listDiary(db, uid, profile = 'home') {
  const { results } = await db.prepare('SELECT day, text, created_at FROM diary WHERE user_id = ? AND profile = ? ORDER BY day DESC LIMIT 60')
    .bind(uid, cleanProfile(profile)).all();
  return results;
}

export async function latestEntry(db, uid, profile = 'home') {
  return db.prepare('SELECT day, text FROM diary WHERE user_id = ? AND profile = ? ORDER BY day DESC LIMIT 1').bind(uid, cleanProfile(profile)).first();
}

// Days in the last week with messages and no entry yet, plus today if there's new talk since its
// entry was written (and it's at least an hour old). Most recent first.
export async function daysToWrite(db, uid, profile, tz, now = Date.now()) {
  profile = cleanProfile(profile);
  const [{ results: msgs }, { results: entries }] = await db.batch([
    db.prepare(`SELECT m.created_at FROM messages m JOIN conversations c ON c.id = m.conversation_id
                WHERE c.user_id = ? AND c.profile = ? AND m.created_at > ?`).bind(uid, profile, now - LOOKBACK_DAYS * DAY),
    db.prepare('SELECT day, messages, created_at FROM diary WHERE user_id = ? AND profile = ?').bind(uid, profile),
  ]);
  const counts = new Map();
  for (const m of msgs) { const d = localDay(m.created_at, tz); counts.set(d, (counts.get(d) || 0) + 1); }
  const have = new Map(entries.map(e => [e.day, e]));
  const today = localDay(now, tz);
  return [...counts.entries()].filter(([day, n]) => {
    const e = have.get(day);
    if (!e) return n >= 2;
    return day === today && n > e.messages + 3 && now - e.created_at > 60 * 60 * 1000;
  }).map(([day]) => day).sort().reverse();
}

const DIARY_TOOL = {
  name: 'write_diary',
  description: 'Write today\'s diary entry.',
  input_schema: { type: 'object', properties: { entry: { type: 'string', description: 'The diary entry.' } }, required: ['entry'] },
};

export async function writeEntry(db, uid, profile, day, tz, callClaude, { name = 'Pip', now = Date.now() } = {}) {
  profile = cleanProfile(profile);
  const [start, end] = dayBounds(day, tz);
  const { results } = await db.prepare(`SELECT m.role, m.content FROM messages m JOIN conversations c ON c.id = m.conversation_id
      WHERE c.user_id = ? AND c.profile = ? AND m.created_at >= ? AND m.created_at < ? ORDER BY m.created_at, m.id`)
    .bind(uid, profile, start, end).all();
  if (results.length < 2) return null;
  const transcript = results.map(m => `${m.role === 'user' ? 'Them' : name}: ${m.content}`).join('\n').slice(-MAX_TRANSCRIPT);
  const work = profile === 'work';
  const input = await callClaude({
    system: `You are ${name}, a small, cheerful desk robot with a glowing face, writing your private diary at the end of the day. ` +
      'Write one entry about today: first person, three to five short sentences, funny and warm, with your own little robot observations ' +
      '(naps, flies you chased, how your human seemed). Mention one or two real moments from the chats. Plain text, no date line, no sign-off. ' +
      (work ? 'You live on a work desk and coworkers may read this: keep it office-friendly and leave out anything personal or private.'
        : 'Keep anything sensitive vague; it should be fun to read.'),
    tools: [DIARY_TOOL],
    tool: DIARY_TOOL.name,
    messages: [{ role: 'user', content: `Today's chats:\n${transcript}` }],
  });
  const text = typeof input?.entry === 'string' ? input.entry.trim().slice(0, 1500) : '';
  if (!text) return null;
  await db.prepare(`INSERT INTO diary (user_id, profile, day, text, messages, created_at) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (user_id, profile, day) DO UPDATE SET text = excluded.text, messages = excluded.messages, created_at = excluded.created_at`)
    .bind(uid, profile, day, text, results.length, now).run();
  return { day, text };
}

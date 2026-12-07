// journal.js — a personal journal kept through Pip. "Hey Pip, I want to remember some stuff from
// today" → Pip asks a question or two and saves the answer (express "journal"). Later, "what did I
// write last week?" or "reflect on my year" → express "journal_look" → the browser asks again with
// journalRange and the entries for that range go in the live prompt for that one turn.
// Per person and profile: home sees every entry, work only work entries (like facts).

import { cleanProfile } from './profiles.js';
import { localDay } from './diary.js';

export const MAX_ENTRY_CHARS = 1500;
export const JOURNAL_RANGES = ['week', 'month', 'year', 'all'];
const RANGE_DAYS = { week: 7, month: 31, year: 366, all: 36600 };
const MAX_PROMPT_CHARS = 40000; // a year of entries can be long; newest are kept if it's over

const visible = profile => (cleanProfile(profile) === 'work' ? "profile = 'work'" : '1 = 1');
export const cleanEntry = t => (typeof t === 'string' ? t.replace(/\s+/g, ' ').trim().slice(0, MAX_ENTRY_CHARS) : '');
export const cleanRange = r => (JOURNAL_RANGES.includes(r) ? r : null);

export async function addJournal(db, uid, profile, text, tz = 'UTC', now = Date.now()) {
  const t = cleanEntry(text);
  if (!t) return null;
  const day = localDay(now, tz);
  const r = await db.prepare('INSERT INTO journal (user_id, profile, day, text, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(uid, cleanProfile(profile), day, t, now).run();
  return { id: r.meta?.last_row_id ?? null, day, text: t };
}

export async function listJournal(db, uid, profile = 'home', limit = 1000) {
  const { results } = await db.prepare(`SELECT id, day, text, profile, created_at FROM journal WHERE user_id = ? AND ${visible(profile)} ORDER BY day DESC, id DESC LIMIT ?`)
    .bind(uid, limit).all();
  return results;
}

export async function deleteJournal(db, uid, profile, id) {
  const r = await db.prepare(`DELETE FROM journal WHERE id = ? AND user_id = ? AND ${visible(profile)}`).bind(id, uid).run();
  return (r.meta?.changes || 0) > 0;
}

// For every chat: how much journal there is, and today's entries (so Pip doesn't save the same thing twice).
export async function journalSummary(db, uid, profile, tz = 'UTC', now = Date.now()) {
  const today = localDay(now, tz);
  const [{ results: [stats] }, { results: todays }] = await db.batch([
    db.prepare(`SELECT COUNT(*) AS n, MIN(day) AS first FROM journal WHERE user_id = ? AND ${visible(profile)}`).bind(uid),
    db.prepare(`SELECT text FROM journal WHERE user_id = ? AND ${visible(profile)} AND day = ? ORDER BY id`).bind(uid, today),
  ]);
  return stats?.n ? { count: stats.n, first: stats.first, today: todays.map(r => r.text) } : null;
}

// Entries for a range, oldest first, for reading back or reflecting.
export async function journalRange(db, uid, profile, range, tz = 'UTC', now = Date.now()) {
  const from = localDay(now - RANGE_DAYS[range] * 86400000, tz);
  const { results } = await db.prepare(`SELECT day, text FROM journal WHERE user_id = ? AND ${visible(profile)} AND day > ? ORDER BY day, id`)
    .bind(uid, from).all();
  return results;
}

export function journalPrompt({ summary = null, range = null, entries = null } = {}) {
  const parts = [];
  if (summary) parts.push(`Their journal: ${summary.count} entr${summary.count === 1 ? 'y' : 'ies'} since ${summary.first}.${summary.today.length ? ` Already saved today: ${summary.today.map(t => `"${t}"`).join(' ')}` : ''}`);
  if (range && entries) {
    if (!entries.length) parts.push(`They asked to look back at their journal (${range}), but there are no entries in that time. Say so kindly and offer to start one.`);
    else {
      let lines = entries.map(e => `${e.day}: ${e.text}`), text = lines.join('\n');
      while (text.length > MAX_PROMPT_CHARS && lines.length > 1) { lines = lines.slice(1); text = lines.join('\n'); }
      parts.push(`They asked to look back at their journal (${range === 'all' ? 'everything' : `the last ${range}`}). Here are the entries, oldest first. Read back what they asked for, or reflect warmly on the journey: highlights, patterns, how things changed. Speak to them, a few sentences (it's read aloud), and offer more detail if they want it.\n${text}`);
    }
  }
  return parts.join('\n');
}

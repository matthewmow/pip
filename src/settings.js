// settings.js — owner settings stored in D1 so every device and browser gets the same Pip.
// Device-specific things (which browser voice to fall back to) stay in the browser.

import { AURA_SPEAKERS } from './tts.js';

// Allowed keys and how to validate each value. Anything else is ignored.
const RULES = {
  personality: v => /^[a-z]{1,30}$/.test(v),
  color: v => /^[a-z]{1,20}$/.test(v),
  speak: v => v === 'on' || v === 'off',
  // 'aura:<speaker>' = Pip's hosted voice (same everywhere); 'device' = this device's own voices.
  voice: v => v === 'device' || (v.startsWith('aura:') && AURA_SPEAKERS.includes(v.slice(5))),
  // First-run "getting to know you": 'started' while Pip is asking, 'done' once it knows enough.
  onboarded: v => v === 'started' || v === 'done',
  nudges: v => v === 'on' || v === 'off',
};
export const SETTING_KEYS = Object.keys(RULES);

// uid: whose settings ('owner', or an invited person's email).
export async function getSettings(db, uid) {
  const { results } = await db.prepare('SELECT key, value FROM settings WHERE user_id = ?').bind(uid).all();
  const out = {};
  for (const { key, value } of results) if (Object.hasOwn(RULES, key)) out[key] = value;
  return out;
}

// Validates everything first; writes nothing if any known key has a bad value.
// Returns { settings } on success or { error } on bad input.
export async function putSettings(db, uid, input, now = Date.now()) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: 'Send { settings: { ... } }.' };
  const writes = [];
  for (const [key, raw] of Object.entries(input)) {
    if (!Object.hasOwn(RULES, key)) continue;
    if (raw === null || raw === '') { writes.push(db.prepare('DELETE FROM settings WHERE user_id = ? AND key = ?').bind(uid, key)); continue; }
    const value = String(raw);
    if (!RULES[key](value)) return { error: `Invalid value for ${key}.` };
    writes.push(db.prepare(`INSERT INTO settings (user_id, key, value, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`).bind(uid, key, value, now));
  }
  if (writes.length) await db.batch(writes);
  return { settings: await getSettings(db, uid) };
}

// ---------- usage counters (cost guards) ----------
const utcDay = now => new Date(now).toISOString().slice(0, 10);

export async function usageToday(db, uid, kind, now = Date.now()) {
  const row = await db.prepare('SELECT amount FROM usage WHERE day = ? AND user_id = ? AND kind = ?').bind(utcDay(now), uid, kind).first();
  return row?.amount || 0;
}

export async function addUsage(db, uid, kind, amount, now = Date.now()) {
  await db.prepare(`INSERT INTO usage (day, user_id, kind, amount) VALUES (?, ?, ?, ?)
    ON CONFLICT(day, user_id, kind) DO UPDATE SET amount = amount + excluded.amount`).bind(utcDay(now), uid, kind, amount).run();
}

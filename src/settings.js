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
  sounds: v => v === 'on' || v === 'off', // sound effects (hiccups, sneezes, pops, dance music); on unless 'off'
  // Which Claude model answers: 'quick' (Haiku, the default) or 'smart' (Sonnet).
  brain: v => v === 'quick' || v === 'smart',
};
export const SETTING_KEYS = Object.keys(RULES);

// Settings that can differ between home and work. Work values are stored as 'work.<key>'.
// Until work has its own value it uses home's; a stored '' means "work uses the default".
export const PROFILE_KEYS = ['personality', 'color', 'voice', 'nudges', 'brain', 'sounds'];
const storedKey = (key, profile) => (profile === 'work' && PROFILE_KEYS.includes(key) ? `work.${key}` : key);

// uid: whose settings ('owner', or an invited person's email). profile: 'home' | 'work'.
export async function getSettings(db, uid, profile = 'home') {
  const { results } = await db.prepare('SELECT key, value FROM settings WHERE user_id = ?').bind(uid).all();
  const out = {}, work = {};
  for (const { key, value } of results) {
    if (Object.hasOwn(RULES, key)) out[key] = value;
    else if (key.startsWith('work.') && PROFILE_KEYS.includes(key.slice(5))) work[key.slice(5)] = value;
  }
  if (profile === 'work') for (const [k, v] of Object.entries(work)) { if (v) out[k] = v; else delete out[k]; }
  return out;
}

// Validates everything first; writes nothing if any known key has a bad value.
// Returns { settings } on success or { error } on bad input.
export async function putSettings(db, uid, input, now = Date.now(), profile = 'home') {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: 'Send { settings: { ... } }.' };
  const writes = [];
  const upsert = (key, value) => db.prepare(`INSERT INTO settings (user_id, key, value, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`).bind(uid, key, value, now);
  for (const [key, raw] of Object.entries(input)) {
    if (!Object.hasOwn(RULES, key)) continue;
    const stored = storedKey(key, profile);
    if (raw === null || raw === '') {
      // At work, "default" must be stored, or the home value would show through.
      writes.push(stored === key ? db.prepare('DELETE FROM settings WHERE user_id = ? AND key = ?').bind(uid, key) : upsert(stored, ''));
      continue;
    }
    const value = String(raw);
    if (!RULES[key](value)) return { error: `Invalid value for ${key}.` };
    writes.push(upsert(stored, value));
  }
  if (writes.length) await db.batch(writes);
  return { settings: await getSettings(db, uid, profile) };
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

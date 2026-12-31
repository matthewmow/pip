// reminders.js — reminders and timers in D1, plus push notifications for when no Pip screen is open.
//
// Flow: Claude sets a reminder through the express tool → saved here → open Pip screens poll
// /api/reminders and ring it themselves. A cron runs every minute: if a reminder is due and no
// screen has checked in lately, it sends a push to every subscribed phone. Pushes carry no
// payload (so no encryption is needed); the service worker fetches /api/push/pending for the text.

import { cleanProfile } from './profiles.js';

const MIN = 60 * 1000, DAY = 24 * 60 * MIN;
export const ACTIVE_WINDOW_MS = 75 * 1000;   // a screen that checked in this recently will ring it
const MAX_TEXT = 140;

// ---------- time ----------
// Offset of a time zone from UTC at a given instant, in ms (e.g. Denver in winter: -7 h).
function tzOffset(utcMs, tz) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(utcMs));
  const v = Object.fromEntries(parts.map(p => [p.type, Number(p.value)]));
  return Date.UTC(v.year, v.month - 1, v.day, v.hour, v.minute, v.second) - Math.floor(utcMs / 1000) * 1000;
}

// '2026-12-06T15:00' in the owner's time zone → ms since epoch. Null if it doesn't parse.
export function zonedToUtc(local, tz) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(String(local || ''));
  if (!m) return null;
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  let utc = guess - tzOffset(guess, tz);
  utc = guess - tzOffset(utc, tz); // second pass handles the hour around a DST change
  return Number.isFinite(utc) ? utc : null;
}

// Claude says either in_minutes or a local "at". Returns a due time, or null if unusable.
export function resolveDue({ in_minutes, at } = {}, tz = 'UTC', now = Date.now()) {
  let due = null;
  if (Number.isFinite(Number(in_minutes)) && Number(in_minutes) > 0) due = now + Math.round(Number(in_minutes) * MIN);
  else if (at) { try { due = zonedToUtc(at, tz); } catch { due = null; } }
  if (due === null || due < now - MIN || due > now + 366 * DAY) return null;
  return Math.max(due, now + 5000);
}

export const localLabel = (ms, tz, now = Date.now()) => {
  try {
    const sameDay = new Date(ms).toLocaleDateString('en-US', { timeZone: tz }) === new Date(now).toLocaleDateString('en-US', { timeZone: tz });
    const time = new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: tz });
    return sameDay ? `${time} today` : `${new Date(ms).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: tz })} at ${time}`;
  } catch { return new Date(ms).toISOString(); }
};
const localDate = (ms, tz) => { try { return new Date(ms).toLocaleDateString('en-CA', { timeZone: tz }); } catch { return new Date(ms).toISOString().slice(0, 10); } };

// ---------- what Claude may ask for ----------
export const cleanText = t => (typeof t === 'string' ? t.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT) : '');

// Validate the express tool's remind / timer / cancel fields. Returns only what's usable.
export function cleanRequests(input = {}) {
  const out = {};
  const r = input.remind;
  if (r && typeof r === 'object' && cleanText(r.text) && (r.in_minutes !== undefined || r.at)) {
    out.remind = { text: cleanText(r.text), in_minutes: r.in_minutes, at: typeof r.at === 'string' ? r.at.slice(0, 20) : undefined };
  }
  const t = input.timer;
  if (t && typeof t === 'object' && Number(t.minutes) > 0 && Number(t.minutes) <= 24 * 60) {
    out.timer = { minutes: Number(t.minutes), label: cleanText(t.label) || '', focus: t.focus === true };
  }
  if (Array.isArray(input.cancel)) {
    const ids = input.cancel.map(Number).filter(Number.isInteger);
    if (ids.length) out.cancel = ids;
  }
  return out;
}

export function remindersPrompt(list, tz, now = Date.now()) {
  const upcoming = list.length
    ? 'Upcoming reminders and timers (number in brackets is the id):\n' + list.map(r => `- [${r.id}] ${localLabel(r.due_at, tz, now)}: ${r.text}`).join('\n')
    : 'No reminders or timers are set.';
  return `${upcoming}

Reminders and timers (today is ${localDate(now, tz)} where your owner is):
- To set a reminder, fill "remind" with short text in their words ("send the newsletter") and either in_minutes or at (local time, YYYY-MM-DDTHH:MM). If they don't say a time, ask. Confirm the time out loud in a natural way ("Got it, three o'clock").
- For a countdown ("10 minute timer", "focus for 25 minutes"), fill "timer" with minutes, a short label, and focus true for work or study sessions.
- To cancel or change one, put its id in "cancel" (and set a new one if changing). Don't invent reminders they didn't ask for.`;
}

// ---------- storage ----------
const row = r => r && { id: r.id, text: r.text, kind: r.kind, focus: !!r.focus, dueAt: r.due_at, firedAt: r.fired_at, doneAt: r.done_at, createdAt: r.created_at };

// Every storage function takes uid: whose reminders ('owner', or an invited person's email).
// Reminders belong to the profile they were set in: a work screen never rings a home reminder.
// (Phone notifications still go to all of a person's devices.)
export async function addReminder(db, uid, { text, dueAt, kind = 'reminder', focus = false, profile = 'home' }, now = Date.now()) {
  const r = await db.prepare(`INSERT INTO reminders (text, kind, focus, due_at, created_at, user_id, profile) VALUES (?, ?, ?, ?, ?, ?, ?)
    RETURNING id, text, kind, focus, due_at, created_at, fired_at, done_at`).bind(text, kind, focus ? 1 : 0, dueAt, now, uid, cleanProfile(profile)).first();
  return row(r);
}

// Not dismissed, and due in the future or within the last 12 hours.
export async function listReminders(db, uid, now = Date.now(), profile = 'home') {
  const { results } = await db.prepare(`SELECT * FROM reminders WHERE user_id = ? AND profile = ? AND done_at IS NULL AND due_at > ?
    ORDER BY due_at LIMIT 50`).bind(uid, cleanProfile(profile), now - 12 * 60 * MIN).all();
  return results.map(row);
}

export async function upcomingForPrompt(db, uid, now = Date.now(), profile = 'home') {
  const { results } = await db.prepare(`SELECT id, text, due_at FROM reminders WHERE user_id = ? AND profile = ? AND done_at IS NULL AND due_at > ?
    ORDER BY due_at LIMIT 15`).bind(uid, cleanProfile(profile), now).all();
  return results;
}

export async function updateReminder(db, uid, id, change, now = Date.now()) {
  if (change.done) await db.prepare('UPDATE reminders SET done_at = ? WHERE id = ? AND user_id = ?').bind(now, id, uid).run();
  else if (change.fired) await db.prepare('UPDATE reminders SET fired_at = COALESCE(fired_at, ?) WHERE id = ? AND user_id = ?').bind(now, id, uid).run();
  else if (Number(change.snoozeMinutes) > 0) {
    await db.prepare('UPDATE reminders SET due_at = ?, fired_at = NULL WHERE id = ? AND user_id = ?').bind(now + Number(change.snoozeMinutes) * MIN, id, uid).run();
  } else return null;
  return row(await db.prepare('SELECT * FROM reminders WHERE id = ? AND user_id = ?').bind(id, uid).first());
}

export async function cancelReminders(db, uid, ids, now = Date.now()) {
  if (!ids.length) return 0;
  await db.batch(ids.map(id => db.prepare('UPDATE reminders SET done_at = ? WHERE id = ? AND user_id = ? AND done_at IS NULL').bind(now, id, uid)));
  return ids.length;
}

export async function deleteReminder(db, uid, id) {
  await db.prepare('DELETE FROM reminders WHERE id = ? AND user_id = ?').bind(id, uid).run();
}

// Act on what Claude asked for in a reply. Returns { reminders: [...created], cancelled: [...ids] }.
export async function applyRequests(db, uid, req, tz, now = Date.now(), profile = 'home') {
  const created = [];
  if (req.cancel) await cancelReminders(db, uid, req.cancel, now);
  if (req.remind) {
    const dueAt = resolveDue(req.remind, tz, now);
    if (dueAt) created.push(await addReminder(db, uid, { text: req.remind.text, dueAt, profile }, now));
  }
  if (req.timer) {
    const dueAt = now + Math.round(req.timer.minutes * MIN);
    created.push(await addReminder(db, uid, { text: req.timer.label || `${req.timer.minutes} minute timer`, dueAt, kind: 'timer', focus: req.timer.focus, profile }, now));
  }
  return { reminders: created, cancelled: req.cancel || [] };
}

// ---------- presence ----------
export async function checkIn(db, uid, device, now = Date.now(), profile = 'home') {
  if (!/^[\w-]{6,64}$/.test(device || '')) return;
  await db.prepare(`INSERT INTO presence (device, last_seen, user_id, profile) VALUES (?, ?, ?, ?)
    ON CONFLICT(device) DO UPDATE SET last_seen = excluded.last_seen, user_id = excluded.user_id, profile = excluded.profile`).bind(device, now, uid, cleanProfile(profile)).run();
}
export async function screenActive(db, uid, now = Date.now(), profile = 'home') {
  return !!(await db.prepare('SELECT 1 FROM presence WHERE user_id = ? AND profile = ? AND last_seen > ? LIMIT 1').bind(uid, cleanProfile(profile), now - ACTIVE_WINDOW_MS).first());
}

// ---------- push (VAPID, payload-less) ----------
const b64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64urlJson = obj => b64url(new TextEncoder().encode(JSON.stringify(obj)));

// The signing key pair, generated on first use and kept in app_kv.
export async function vapidKeys(db) {
  const saved = await db.prepare("SELECT value FROM app_kv WHERE key = 'vapid'").first();
  if (saved) {
    const { publicKey, privateJwk } = JSON.parse(saved.value);
    const privateKey = await crypto.subtle.importKey('jwk', privateJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    return { publicKey, privateKey };
  }
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const publicKey = b64url(await crypto.subtle.exportKey('raw', pair.publicKey));
  const privateJwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  await db.prepare("INSERT OR IGNORE INTO app_kv (key, value) VALUES ('vapid', ?)").bind(JSON.stringify({ publicKey, privateJwk })).run();
  return vapidKeys(db); // re-read in case another request won the race
}

export async function vapidHeader(endpoint, { publicKey, privateKey }, subject = 'mailto:pip@example.com', now = Date.now()) {
  const aud = new URL(endpoint).origin;
  const unsigned = `${b64urlJson({ typ: 'JWT', alg: 'ES256' })}.${b64urlJson({ aud, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject })}`;
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, new TextEncoder().encode(unsigned));
  return `vapid t=${unsigned}.${b64url(sig)}, k=${publicKey}`;
}

export async function saveSubscription(db, uid, endpoint, now = Date.now()) {
  if (!/^https:\/\/[^\s]{10,800}$/.test(endpoint || '')) return false;
  await db.prepare('INSERT OR REPLACE INTO push_subscriptions (endpoint, created_at, user_id) VALUES (?, ?, ?)').bind(endpoint, now, uid).run();
  return true;
}
// uid: only that person's subscription (a request from a browser). Without it, whoever's it is (an expired one).
export async function removeSubscription(db, endpoint, uid = null) {
  if (uid) await db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?').bind(endpoint, uid).run();
  else await db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(endpoint).run();
}

// Ping every device this person subscribed. Expired subscriptions (404/410) are removed. Returns how many got it.
export async function pushAll(db, uid, subject) {
  const { results } = await db.prepare('SELECT endpoint FROM push_subscriptions WHERE user_id = ?').bind(uid).all();
  if (!results.length) return 0;
  const keys = await vapidKeys(db);
  let sent = 0;
  for (const { endpoint } of results) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { Authorization: await vapidHeader(endpoint, keys, subject), TTL: '3600', Urgency: 'high', 'Content-Length': '0' },
      });
      if (res.status === 404 || res.status === 410) await removeSubscription(db, endpoint);
      else if (res.ok) sent++;
      else console.error('push failed', res.status, (await res.text()).slice(0, 200));
    } catch (err) { console.error('push error', err); }
  }
  return sent;
}

// The cron's job: for each person, due reminders nobody is looking at get pushed (once)
// to that person's own devices.
export async function pushDue(db, subject, now = Date.now()) {
  const { results } = await db.prepare(`SELECT id, user_id, profile FROM reminders WHERE done_at IS NULL AND fired_at IS NULL AND due_at <= ?`).bind(now).all();
  const groups = new Map(); // one push per person and profile, skipped if a screen in that profile will ring it
  for (const r of results) {
    const k = `${r.user_id}\n${cleanProfile(r.profile)}`;
    groups.set(k, [...(groups.get(k) || []), r.id]);
  }
  let pushed = 0;
  for (const [k, ids] of groups) {
    const [uid, profile] = k.split('\n');
    if (await screenActive(db, uid, now, profile)) continue;
    await db.batch(ids.map(id => db.prepare('UPDATE reminders SET fired_at = ? WHERE id = ?').bind(now, id)));
    pushed += await pushAll(db, uid, subject);
  }
  return { due: results.length, pushed };
}

// Housekeeping, once a day from the cron: rows nobody will look at again. Conversations, facts,
// the diary and the journal are never touched here.
export async function tidyUp(db, now = Date.now()) {
  await db.batch([
    db.prepare('DELETE FROM presence WHERE last_seen < ?').bind(now - 7 * DAY),
    db.prepare('DELETE FROM reply_log WHERE at < ?').bind(now - 14 * DAY),
    db.prepare('DELETE FROM wake_log WHERE at < ?').bind(now - 14 * DAY),
    db.prepare('DELETE FROM usage WHERE day < ?').bind(new Date(now - 60 * DAY).toISOString().slice(0, 10)),
    db.prepare('DELETE FROM reminders WHERE (done_at IS NOT NULL AND done_at < ?1) OR due_at < ?1').bind(now - 30 * DAY),
  ]);
}

// What the service worker shows after a push: this person's reminders fired in the last 15 minutes and not dismissed.
export async function pendingForPush(db, uid, now = Date.now()) {
  const { results } = await db.prepare(`SELECT * FROM reminders WHERE user_id = ? AND done_at IS NULL AND fired_at > ? ORDER BY due_at`).bind(uid, now - 15 * MIN).all();
  return results.map(row);
}

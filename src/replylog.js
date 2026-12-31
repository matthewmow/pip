// replylog.js — how long each reply took (migration 0009), so a slow reply can be explained from
// the database instead of from someone's stopwatch. Numbers only, never any words. The Worker saves
// its half after the reply; the screen adds its half (POST /api/timing). Either can arrive first.

const num = (v, max = 600000) => (v != null && v !== '' && Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.min(max, Math.round(Number(v))) : null);
export const validLogId = id => typeof id === 'string' && /^[\w-]{8,64}$/.test(id);

export async function logServerSide(db, uid, id, { at, profile, model, ms = {}, usage = {} }) {
  await db.prepare(`INSERT INTO reply_log (id, user_id, at, profile, model, prep_ms, first_ms, total_ms, searched, tokens_in, tokens_cached, tokens_out)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
    ON CONFLICT (id) DO UPDATE SET profile = ?4, model = ?5, prep_ms = ?6, first_ms = ?7, total_ms = ?8, searched = ?9, tokens_in = ?10, tokens_cached = ?11, tokens_out = ?12
    WHERE reply_log.user_id = ?2`)
    .bind(id, uid, at, profile, model, num(ms.prep), num(ms.firstWord), num(ms.total), ms.searched ? 1 : 0,
      num(usage.input_tokens, 1e7), num(usage.cache_read_input_tokens, 1e7), num(usage.output_tokens, 1e7)).run();
}

// The wake word's few-minute report from a screen (wake.takeStats() plus device). Skipped when the
// wake word was off the whole time.
export async function logWake(db, uid, body, profile = 'home', now = Date.now()) {
  if (!body || typeof body !== 'object') return false;
  const secs = v => num(v, 86400) ?? 0, n = v => num(v, 100000) ?? 0;
  const listening = secs(body.listening), paused = secs(body.paused), armed = secs(body.armed);
  if (!listening && !paused && !armed) return true;
  const device = typeof body.device === 'string' ? body.device.replace(/[^\w ]/g, '').slice(0, 24) : null;
  const sensitivity = ['normal', 'high', 'max'].includes(body.sensitivity) ? body.sensitivity : null;
  const gain = Number.isFinite(Number(body.gain)) ? Math.min(100, Math.max(0, Number(body.gain))) : null;
  await db.prepare(`INSERT INTO wake_log (user_id, device, at, profile, sensitivity, listening_s, paused_s, armed_s, speech, wakes, refused, gain)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(uid, device, now, profile, sensitivity, listening, paused, armed, n(body.speech), n(body.wakes), n(body.refused), gain).run();
  return true;
}

// From the screen: { id, via, device, heard, voice }.
export async function logScreenSide(db, uid, body, now = Date.now()) {
  if (!validLogId(body?.id)) return false;
  const via = body.via === 'voice' ? 'voice' : 'typed';
  const device = typeof body.device === 'string' ? body.device.replace(/[^\w ]/g, '').slice(0, 24) : null;
  await db.prepare(`INSERT INTO reply_log (id, user_id, at, via, device, heard_ms, voice_ms) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
    ON CONFLICT (id) DO UPDATE SET via = ?4, device = ?5, heard_ms = ?6, voice_ms = ?7 WHERE reply_log.user_id = ?2`)
    .bind(body.id, uid, now, via, device, num(body.heard), num(body.voice)).run();
  return true;
}

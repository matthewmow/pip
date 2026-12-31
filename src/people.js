// people.js — who's talking to Pip. Each signed-in person gets their own Pip: separate memory,
// settings, voice, reminders and notifications, all keyed by a user id.
//
//   'owner'            the owner (OWNER_EMAIL), and everyone when sign-in isn't Cloudflare Access
//   '<their email>'    someone the owner invited from settings (the members table)
//
// Anyone else who gets through Cloudflare Access is told to ask the owner for an invite.

export const OWNER = 'owner';
const cleanEmail = e => (typeof e === 'string' ? e.trim().toLowerCase() : '');
export const validEmail = e => /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/.test(e);

export const ownerEmails = env => String(env.OWNER_EMAIL || '').split(',').map(cleanEmail).filter(Boolean);

// auth comes from authorize(). Returns { uid, owner, email, name } or null if not invited.
export async function resolveUser(auth, env, db) {
  if (auth.mode !== 'access') return { uid: OWNER, owner: true, email: auth.email || null, name: '' };
  const email = cleanEmail(auth.email);
  const owners = ownerEmails(env);
  if (!owners.length || owners.includes(email)) return { uid: OWNER, owner: true, email, name: '' };
  if (!db || !email) return null;
  const m = await db.prepare('SELECT email, name FROM members WHERE email = ?').bind(email).first();
  return m ? { uid: m.email, owner: false, email: m.email, name: m.name || '' } : null;
}

export async function listMembers(db) {
  const { results } = await db.prepare('SELECT email, name, added_at FROM members ORDER BY added_at').all();
  return results;
}

export async function addMember(db, email, name = '', now = Date.now()) {
  const e = cleanEmail(email);
  if (!validEmail(e)) return null;
  const n = typeof name === 'string' ? name.trim().slice(0, 40) : '';
  await db.prepare(`INSERT INTO members (email, name, added_at) VALUES (?, ?, ?)
    ON CONFLICT(email) DO UPDATE SET name = excluded.name`).bind(e, n, now).run();
  return { email: e, name: n };
}

// Remove someone's access, and (by default) everything their Pip knew about them.
// A new table with a user_id column must be added to this list (a test checks).
export async function removeMember(db, email, { forget = true } = {}) {
  const e = cleanEmail(email);
  const stmts = [db.prepare('DELETE FROM members WHERE email = ?').bind(e)];
  if (forget) {
    stmts.push(
      db.prepare('DELETE FROM messages WHERE conversation_id IN (SELECT id FROM conversations WHERE user_id = ?)').bind(e),
      db.prepare('DELETE FROM conversations WHERE user_id = ?').bind(e),
      db.prepare('DELETE FROM facts WHERE user_id = ?').bind(e),
      db.prepare('DELETE FROM settings WHERE user_id = ?').bind(e),
      db.prepare('DELETE FROM reminders WHERE user_id = ?').bind(e),
      db.prepare('DELETE FROM push_subscriptions WHERE user_id = ?').bind(e),
      db.prepare('DELETE FROM presence WHERE user_id = ?').bind(e),
      db.prepare('DELETE FROM diary WHERE user_id = ?').bind(e),
      db.prepare('DELETE FROM journal WHERE user_id = ?').bind(e),
      db.prepare('DELETE FROM usage WHERE user_id = ?').bind(e),
      db.prepare('DELETE FROM reply_log WHERE user_id = ?').bind(e),
      db.prepare('DELETE FROM wake_log WHERE user_id = ?').bind(e),
    );
  }
  await db.batch(stmts);
}

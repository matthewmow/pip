// Shared by the switchboard and by Pip's Worker (which makes the tickets). No Cloudflare imports,
// so the tests can run it in Node.
export const TICKET_MS = 60000;
export const MAX_FRAMES = 24, MAX_PAN = 60, MAX_TILT = 30, MIN_MS = 80, MAX_MS = 5000;

const enc = new TextEncoder();
async function hmac(key, text) {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(text)));
  return [...sig].map(b => b.toString(16).padStart(2, '0')).join('');
}

// Compare two strings without the time taken giving away how much of them matched.
export async function sameText(a, b) {
  const [x, y] = await Promise.all([hmac('compare', a), hmac('compare', b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

// "<expiry in ms>.<signature>": lets a signed-in phone connect for the next minute without ever
// seeing the key itself.
export async function makeTicket(key, now = Date.now()) {
  const exp = now + TICKET_MS;
  return `${exp}.${await hmac(key, `phone:${exp}`)}`;
}
export async function checkTicket(key, ticket, now = Date.now()) {
  const m = /^(\d{13})\.([0-9a-f]{64})$/.exec(ticket || '');
  if (!m || +m[1] < now || +m[1] > now + TICKET_MS * 2) return false; // allow for clocks that differ a little
  return sameText(m[2], await hmac(key, `phone:${m[1]}`));
}

// [[pan, tilt, ms], ...] with every number in range, or null if it isn't a move at all.
export function cleanFrames(frames) {
  if (!Array.isArray(frames) || !frames.length || frames.length > MAX_FRAMES) return null;
  const clamp = (v, lo, hi) => Math.round(Math.max(lo, Math.min(hi, v)) * 10) / 10;
  const out = [];
  for (const f of frames) {
    if (!Array.isArray(f) || f.length !== 3 || !f.every(Number.isFinite)) return null;
    out.push([clamp(f[0], -MAX_PAN, MAX_PAN), clamp(f[1], -MAX_TILT, MAX_TILT), Math.round(clamp(f[2], MIN_MS, MAX_MS))]);
  }
  return out;
}

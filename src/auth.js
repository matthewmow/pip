// auth.js — who is allowed to use Pip's /api routes.
//
// Preferred: Cloudflare Access in front of the Worker. Access signs people in (email code or
// Google) and adds a signed JWT to every request in the `Cf-Access-Jwt-Assertion` header. We
// check its signature against the team's public keys, plus audience, issuer and expiry.
// (Workers with static assets don't receive `ctx.access`, so we verify the JWT ourselves.)
//
//   POLICY_AUD   the Access application's AUD tag
//   TEAM_DOMAIN  https://<team>.cloudflareaccess.com
//
// Fallback: the shared ACCESS_TOKEN header from before, so devices keep working while you switch.
// With neither configured (local dev), everything is allowed.

const CERTS_TTL_MS = 60 * 60 * 1000; // re-fetch Access's signing keys at most hourly
const SKEW_S = 60;                    // tolerate small clock differences

let certCache = { domain: '', at: 0, keys: new Map() }; // kid -> CryptoKey

const b64urlBytes = s => {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  return Uint8Array.from(atob(b64), c => c.charCodeAt(0));
};
const b64urlJson = s => JSON.parse(new TextDecoder().decode(b64urlBytes(s)));

export const teamOrigin = domain => {
  if (!domain) return '';
  const d = String(domain).trim().replace(/\/+$/, '');
  return /^https:\/\//.test(d) ? d : `https://${d}`;
};

async function signingKeys(domain, force = false) {
  const fresh = certCache.domain === domain && Date.now() - certCache.at < CERTS_TTL_MS;
  if (fresh && !force) return certCache.keys;
  const res = await fetch(`${domain}/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error(`Access certs HTTP ${res.status}`);
  const { keys = [] } = await res.json();
  const map = new Map();
  for (const jwk of keys) {
    if (jwk.kty !== 'RSA' || !jwk.kid) continue;
    map.set(jwk.kid, await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']));
  }
  certCache = { domain, at: Date.now(), keys: map };
  return map;
}

// Returns the token's claims if it is valid for this app, else null.
export async function verifyAccessJwt(token, { aud, domain }, now = Date.now()) {
  if (!token || !aud || !domain) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  let header, claims;
  try { header = b64urlJson(parts[0]); claims = b64urlJson(parts[1]); } catch { return null; }
  if (header.alg !== 'RS256' || !header.kid) return null;

  let keys = await signingKeys(domain);
  if (!keys.has(header.kid)) keys = await signingKeys(domain, true); // keys rotated
  const key = keys.get(header.kid);
  if (!key) return null;

  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlBytes(parts[2]),
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  if (!ok) return null;

  const t = Math.floor(now / 1000);
  const auds = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!auds.includes(aud)) return null;
  if (claims.iss && teamOrigin(claims.iss) !== domain) return null;
  if (typeof claims.exp !== 'number' || claims.exp + SKEW_S < t) return null;
  if (typeof claims.nbf === 'number' && claims.nbf - SKEW_S > t) return null;
  return claims;
}

const cookie = (request, name) => {
  const m = (request.headers.get('cookie') || '').match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : '';
};

// { ok, mode, email }. mode: 'access' (signed in), 'token' (shared token), 'open' (nothing configured).
export async function authorize(request, env) {
  const aud = env.POLICY_AUD, domain = teamOrigin(env.TEAM_DOMAIN);
  const accessOn = !!(aud && domain);

  if (accessOn) {
    const jwt = request.headers.get('cf-access-jwt-assertion') || cookie(request, 'CF_Authorization');
    try {
      const claims = await verifyAccessJwt(jwt, { aud, domain });
      if (claims) return { ok: true, mode: 'access', email: claims.email || null };
    } catch (err) {
      console.error('Access check failed:', err);
    }
  }
  if (env.ACCESS_TOKEN) {
    const ok = request.headers.get('x-access-token') === env.ACCESS_TOKEN;
    return { ok, mode: 'token', email: null };
  }
  return accessOn ? { ok: false, mode: 'access', email: null } : { ok: true, mode: 'open', email: null };
}

// For tests: forget cached signing keys.
export function resetAuthCache() { certCache = { domain: '', at: 0, keys: new Map() }; }

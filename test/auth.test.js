// Sign-in tests: real RS256 JWTs signed with a throwaway key, Access's certs endpoint mocked.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { authorize, verifyAccessJwt, resetAuthCache, teamOrigin } from '../src/auth.js';

const TEAM = 'https://pip-team.cloudflareaccess.com';
const AUD = 'aud-tag-1234';

const b64url = bytes => Buffer.from(bytes).toString('base64url');
const enc = obj => b64url(new TextEncoder().encode(JSON.stringify(obj)));

const { publicKey, privateKey } = await crypto.subtle.generateKey(
  { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const jwk = { ...(await crypto.subtle.exportKey('jwk', publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };

async function sign(claims, { kid = 'k1', key = privateKey } = {}) {
  const head = enc({ alg: 'RS256', kid, typ: 'JWT' }), body = enc(claims);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${head}.${body}`));
  return `${head}.${body}.${b64url(new Uint8Array(sig))}`;
}
const now = () => Math.floor(Date.now() / 1000);
const good = (extra = {}) => ({ aud: [AUD], iss: TEAM, email: 'matt@example.com', exp: now() + 3600, iat: now(), ...extra });

let certFetches = 0;
beforeEach(() => {
  resetAuthCache();
  certFetches = 0;
  globalThis.fetch = async url => {
    if (String(url) === `${TEAM}/cdn-cgi/access/certs`) { certFetches++; return Response.json({ keys: [jwk] }); }
    throw new Error('unexpected fetch ' + url);
  };
});

const env = (extra = {}) => ({ POLICY_AUD: AUD, TEAM_DOMAIN: TEAM, ASSETS: { fetch: async () => new Response('face') }, ...extra });
const req = (headers = {}) => new Request('http://local/api/settings', { headers });

test('a valid Access token is accepted and carries the email', async () => {
  const jwt = await sign(good());
  assert.deepEqual(await authorize(req({ 'cf-access-jwt-assertion': jwt }), env()), { ok: true, mode: 'access', email: 'matt@example.com' });
  // the CF_Authorization cookie works too
  assert.equal((await authorize(req({ cookie: `a=b; CF_Authorization=${jwt}` }), env())).ok, true);
  assert.equal(certFetches, 1, 'signing keys are cached');
});

test('wrong audience, wrong issuer, expired, bad signature or garbage are rejected', async () => {
  const opts = { aud: AUD, domain: TEAM };
  assert.equal(await verifyAccessJwt(await sign(good({ aud: ['someone-else'] })), opts), null);
  assert.equal(await verifyAccessJwt(await sign(good({ iss: 'https://evil.cloudflareaccess.com' })), opts), null);
  assert.equal(await verifyAccessJwt(await sign(good({ exp: now() - 3600 })), opts), null);
  const other = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign']);
  assert.equal(await verifyAccessJwt(await sign(good(), { key: other.privateKey }), opts), null);
  assert.equal(await verifyAccessJwt('not.a.jwt', opts), null);
  assert.equal(await verifyAccessJwt('', opts), null);
});

test('an unknown key id triggers one refetch of the certs (key rotation)', async () => {
  await verifyAccessJwt(await sign(good()), { aud: AUD, domain: TEAM });
  assert.equal(await verifyAccessJwt(await sign(good(), { kid: 'k2' }), { aud: AUD, domain: TEAM }), null);
  assert.equal(certFetches, 2);
});

test('the shared token still works during the switch; with nothing configured everything is open', async () => {
  const both = env({ ACCESS_TOKEN: 'secret' });
  assert.equal((await authorize(req({ 'x-access-token': 'secret' }), both)).mode, 'token');
  assert.equal((await authorize(req({ 'x-access-token': 'nope' }), both)).ok, false);
  assert.deepEqual(await authorize(req(), {}), { ok: true, mode: 'open', email: null });
  assert.deepEqual(await authorize(req(), env()), { ok: false, mode: 'access', email: null });
});

test('API routes return 401 with signIn when Access is on and the token is missing', async () => {
  const res = await worker.fetch(new Request('http://local/api/chat', { method: 'POST', body: '{}' }), env({ ANTHROPIC_API_KEY: 'k' }));
  assert.equal(res.status, 401);
  assert.deepEqual(await res.json(), { error: 'unauthorized', signIn: true });
});

test('team domain is normalised', () => {
  assert.equal(teamOrigin('pip-team.cloudflareaccess.com/'), TEAM);
  assert.equal(teamOrigin(TEAM), TEAM);
  assert.equal(teamOrigin(''), '');
});

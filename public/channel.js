// channel.js — is this the real Pip or a test build? Test builds draw hollow, outlined eyes so
// you can tell at a glance. Production is pip.saltmarshai.com (and the plain pip.<account>.workers.dev
// address). A branch preview on Cloudflare lives at <something>-pip.<account>.workers.dev, and local
// development at localhost, so anything else counts as a test build.
export function isTestBuild(hostname = '') {
  const host = String(hostname).toLowerCase();
  if (!host || host === 'pip.saltmarshai.com') return false;
  if (host === 'localhost' || host === '127.0.0.1' || host.endsWith('.localhost')) return true;
  if (host.endsWith('.workers.dev')) return host.split('.')[0] !== 'pip';
  return false; // some other custom domain: assume it is the real thing
}

// The tiny build stamp in the corner, so you can tell which deploy a screen is running:
// "12-07 14:32 · 3f9a1c" (local deploy time and the start of the version id), or "dev" locally.
export function buildLabel(version, built, tz) {
  if (!version) return 'dev';
  const id = String(version).replace(/-/g, '').slice(0, 6);
  const t = built ? new Date(built) : null;
  if (!t || isNaN(t)) return id;
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: tz })
    .formatToParts(t).map(x => [x.type, x.value]));
  return `${p.month}-${p.day} ${p.hour}:${p.minute} · ${id}`;
}

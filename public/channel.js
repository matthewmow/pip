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

// reminders.js (browser) — keeps the list of reminders and timers in step with the Worker,
// rings each one on time while this screen is open, and checks in so the Worker's cron knows
// not to push to your phone while a Pip screen is watching.
//
//   const r = createReminders({ headers, onRing(rem), onChange(list) });
//   r.add(listFromReply); r.done(id); r.snooze(id, 10); r.remove(id); r.list

const POLL_MS = 30 * 1000;

const deviceId = (() => {
  try {
    let id = localStorage.getItem('rf_device');
    if (!id) { id = crypto.randomUUID(); localStorage.setItem('rf_device', id); }
    return id;
  } catch { return crypto.randomUUID(); }
})();

export function createReminders({ headers = () => ({}), onRing = () => {}, onChange = () => {} } = {}) {
  let list = [], skew = 0, timer = null, enabled = true;
  const rung = new Set(); // ids rung on this screen, so a poll doesn't ring them twice
  const now = () => Date.now() + skew;
  const api = (method, path, body) => fetch(path, { method, headers: headers(), body: body ? JSON.stringify(body) : undefined });

  function schedule() {
    clearTimeout(timer);
    const pending = list.filter(r => !r.firedAt && !rung.has(r.id));
    for (const r of pending.filter(r => r.dueAt <= now())) ring(r);
    const next = pending.filter(r => r.dueAt > now()).sort((a, b) => a.dueAt - b.dueAt)[0];
    if (next) timer = setTimeout(schedule, Math.min(next.dueAt - now() + 50, 2 ** 31 - 1));
    onChange(list);
  }

  function ring(r) {
    rung.add(r.id);
    r.firedAt = now();
    api('PATCH', `/api/reminders/${r.id}`, { fired: true }).catch(() => {});
    onRing(r);
  }

  async function refresh() {
    if (!enabled) return;
    try {
      const visible = document.visibilityState === 'visible' ? 1 : 0;
      const res = await api('GET', `/api/reminders?device=${deviceId}&visible=${visible}`);
      if (res.status === 503 || res.status === 404) { enabled = false; return; } // no database: reminders off
      if (!res.ok) return;
      const d = await res.json();
      if (Number.isFinite(d.now)) skew = d.now - Date.now();
      // Keep what this screen already rang marked as fired even if the server hasn't caught up.
      list = (d.reminders || []).map(r => (rung.has(r.id) ? { ...r, firedAt: r.firedAt || now() } : r));
      schedule();
    } catch { /* offline: try again next poll */ }
  }

  setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, POLL_MS);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh(); });
  refresh();

  const drop = id => { list = list.filter(r => r.id !== id); schedule(); };
  return {
    get list() { return list; },
    get enabled() { return enabled; },
    now,
    refresh,
    // Reminders a chat reply just created, so they show (and count down) without waiting for a poll.
    add(created = [], cancelled = []) {
      const gone = new Set(cancelled);
      list = list.filter(r => !gone.has(r.id)).concat(created.filter(Boolean)).sort((a, b) => a.dueAt - b.dueAt);
      schedule();
    },
    done(id) { drop(id); return api('PATCH', `/api/reminders/${id}`, { done: true }).catch(() => {}); },
    snooze(id, minutes = 10) {
      const r = list.find(x => x.id === id);
      if (r) { r.dueAt = now() + minutes * 60000; r.firedAt = null; rung.delete(id); schedule(); }
      return api('PATCH', `/api/reminders/${id}`, { snoozeMinutes: minutes }).catch(() => {});
    },
    remove(id) { drop(id); return api('DELETE', `/api/reminders/${id}`).catch(() => {}); },
  };
}

// ---------- notifications on this device ----------
const keyBytes = b64 => {
  const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4));
  return Uint8Array.from(s, c => c.charCodeAt(0));
};

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export async function pushState() {
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ? 'on' : 'off';
}

// Ask permission, subscribe, and tell the Worker. Must be called from a tap.
export async function enablePush(headers) {
  if (!pushSupported()) throw new Error('unsupported');
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('denied');
  const reg = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  const { publicKey } = await (await fetch('/api/push/key', { headers: headers() })).json();
  const sub = (await reg.pushManager.getSubscription()) ||
    await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  const res = await fetch('/api/push/subscribe', { method: 'POST', headers: headers(), body: JSON.stringify({ subscription: sub.toJSON() }) });
  if (!res.ok) throw new Error('subscribe failed');
}

export async function disablePush(headers) {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await fetch('/api/push/subscribe', { method: 'DELETE', headers: headers(), body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => {});
  await sub.unsubscribe();
}

// sw.js — Pip's service worker: shows reminder notifications when no Pip screen is open.
// Pushes arrive empty (no encryption needed); the text comes from /api/push/pending.
// No caching: Pip always loads fresh from the Worker.

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('push', event => {
  event.waitUntil((async () => {
    let items = [];
    try {
      const res = await fetch('/api/push/pending', { credentials: 'include' });
      if (res.ok) items = (await res.json()).reminders || [];
    } catch { /* signed out or offline: show a generic note */ }
    const opts = { icon: '/icons/icon-192.png', badge: '/icons/icon-192.png' };
    if (!items.length) return self.registration.showNotification('Pip', { ...opts, body: 'You have a reminder. Open Pip to see it.', tag: 'pip-reminder' });
    for (const r of items.slice(-3)) {
      const title = r.kind === 'timer' ? (r.focus ? 'Pip: break time!' : "Pip: time's up!") : 'Pip reminder';
      await self.registration.showNotification(title, { ...opts, body: r.text, tag: `pip-${r.id}`, data: { id: r.id } });
    }
  })());
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) if ('focus' in w) return w.focus();
    return self.clients.openWindow('/');
  })());
});

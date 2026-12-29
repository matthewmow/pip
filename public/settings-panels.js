// settings-panels.js — two self-contained parts of the settings sheet: notifications on this device,
// and (for the owner) the list of people invited to have their own Pip. Each talks to the Worker
// and to its own few elements in index.html, and nothing else.

import { enablePush, disablePush, pushState, pushSupported } from './reminders.js';

const $ = id => document.getElementById(id);

// Notifications on this device (push), for reminders when no Pip screen is open.
// Returns refresh(), to call whenever the sheet opens.
export function setUpNotifications({ headers, showCaption = () => {} }) {
  async function refresh() {
    const state = await pushState().catch(() => 'unsupported');
    const ios = /iPhone|iPad/.test(navigator.userAgent) && !matchMedia('(display-mode: standalone)').matches;
    $('notifyBtn').hidden = state === 'unsupported';
    $('notifyBtn').textContent = state === 'on' ? 'Turn off notifications' : 'Turn on notifications';
    $('notifyTest').hidden = state !== 'on';
    $('notifyNote').textContent = {
      on: 'Notifications are on for this device.',
      denied: 'Notifications are blocked for Pip in this browser\'s settings.',
      unsupported: ios ? 'On iPhone, add Pip to your Home Screen first (Share → Add to Home Screen), then open it from there to turn on notifications.' : 'This browser can\'t show notifications.',
      off: 'Get reminders on this device even when Pip isn\'t open.',
    }[state] || '';
  }
  $('notifyBtn').onclick = async () => {
    try {
      if ((await pushState()) === 'on') await disablePush(headers);
      else { await enablePush(headers); showCaption('Notifications are on.'); }
    } catch (err) { $('notifyNote').textContent = err.message === 'denied' ? 'Notifications were not allowed.' : 'Couldn\'t turn on notifications. Try again?'; return; }
    refresh();
  };
  $('notifyTest').onclick = async () => {
    $('notifyNote').textContent = 'Sending…';
    try {
      const d = await (await fetch('/api/push/test', { method: 'POST', headers: headers() })).json();
      $('notifyNote').textContent = d.sent ? 'Sent! It should arrive in a few seconds.' : 'No devices got it. Try turning notifications off and on.';
    } catch { $('notifyNote').textContent = 'Couldn\'t send a test.'; }
  };
  if (!pushSupported()) $('notifyTest').hidden = true;
  return refresh;
}

// People (owner only): invite someone by email to have their own Pip, or remove them.
// Returns load(), to call when the sheet opens for the owner.
export function setUpPeople({ headers }) {
  async function load() {
    try {
      const d = await (await fetch('/api/people', { headers: headers() })).json();
      const ul = $('peopleList');
      ul.replaceChildren();
      for (const m of d.members || []) {
        const li = document.createElement('li');
        const label = document.createElement('span');
        label.textContent = m.name ? `${m.name} · ${m.email}` : m.email;
        const rm = document.createElement('button');
        rm.type = 'button'; rm.textContent = 'Remove';
        rm.onclick = async () => {
          if (!confirm(`Remove ${m.name || m.email}? Their Pip, memory, journal and reminders will be deleted.`)) return;
          await fetch(`/api/people/${encodeURIComponent(m.email)}`, { method: 'DELETE', headers: headers() });
          load();
        };
        li.append(label, rm); ul.append(li);
      }
      if (!(d.members || []).length) { const li = document.createElement('li'); li.textContent = 'Just you so far.'; ul.append(li); }
    } catch { $('peopleNote').textContent = "Couldn't load people."; }
  }
  $('addPerson').onclick = async () => {
    const email = $('personEmail').value.trim(), name = $('personName').value.trim();
    if (!email) return;
    const res = await fetch('/api/people', { method: 'POST', headers: headers(), body: JSON.stringify({ email, name }) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { $('peopleNote').textContent = d.error || "Couldn't add them."; return; }
    $('personEmail').value = ''; $('personName').value = '';
    $('peopleNote').textContent = `Invited ${d.member.name || d.member.email}. Send them this address: ${location.origin}`;
    load();
  };
  return load;
}

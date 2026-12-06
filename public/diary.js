// diary.js — the "Pip's diary" page. Opening it asks the Worker to write any missing entries.
import { COLORS } from './face.js';

const $ = id => document.getElementById(id);
const get = k => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
const color = get('rf_color'), work = get('rf_profile') === 'work';
if (COLORS[color]) document.documentElement.style.setProperty('--glow', `rgb(${COLORS[color].join(',')})`);
if (work) { $('diaryTitle').textContent = 'Work Pip\'s diary'; $('diaryNote').textContent = 'What work Pip wrote about its days at the office. Home Pip keeps its own diary.'; }
const tz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return 'UTC'; } })();

function status(text, isErr = false) { const el = $('status'); el.hidden = !text; el.textContent = text || ''; el.classList.toggle('err', isErr); }
const dayLabel = day => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

async function load() {
  status('Pip is writing…');
  try {
    const res = await fetch(`/api/diary?tz=${encodeURIComponent(tz)}`, {
      headers: { 'x-access-token': get('rf_token'), 'x-pip-profile': work ? 'work' : 'home' },
    });
    const d = await res.json().catch(() => ({}));
    if (res.status === 401) throw new Error('Your sign-in ran out. Reload this page to sign in again.');
    if (!res.ok) throw new Error(d.error || `Something went wrong (HTTP ${res.status}).`);
    const ul = $('entries');
    ul.replaceChildren();
    for (const e of d.entries || []) {
      const li = document.createElement('li');
      li.className = 'conv';
      const body = document.createElement('div');
      const meta = document.createElement('div'); meta.className = 'meta'; meta.textContent = dayLabel(e.day);
      const p = document.createElement('p'); p.className = 'summary'; p.textContent = `Dear diary, ${e.text.replace(/^dear diary,?\s*/i, '')}`;
      body.append(meta, p); li.append(body); ul.append(li);
    }
    $('noEntries').hidden = (d.entries || []).length > 0;
    status(d.wrote ? `Pip just wrote ${d.wrote === 1 ? 'a new entry' : `${d.wrote} new entries`}.` : '');
  } catch (err) { status(err.message, true); }
}
load();

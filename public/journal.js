// journal.js — the "My journal" page: every entry, grouped by month, newest first. Delete one, or
// download the lot as a text file. Entries are written by talking to Pip (the journal skill).
import { COLORS } from './face.js';

const $ = id => document.getElementById(id);
const get = k => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
const color = get('rf_color'), work = get('rf_profile') === 'work';
if (COLORS[color]) document.documentElement.style.setProperty('--glow', `rgb(${COLORS[color].join(',')})`);
if (work) $('journalNote').textContent += ' On a work Pip you see only what you journaled at work.';
const headers = () => ({ 'x-access-token': get('rf_token'), 'x-pip-profile': work ? 'work' : 'home' });

function status(text, isErr = false) { const el = $('status'); el.hidden = !text; el.textContent = text || ''; el.classList.toggle('err', isErr); }
const dayLabel = day => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
const monthLabel = day => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
let entries = [];

function render() {
  const box = $('months');
  box.replaceChildren();
  let ul = null, month = '';
  for (const e of entries) {
    if (monthLabel(e.day) !== month) {
      month = monthLabel(e.day);
      const h = document.createElement('h2'); h.textContent = month;
      ul = document.createElement('ul'); ul.className = 'list diary';
      box.append(h, ul);
    }
    const li = document.createElement('li'); li.className = 'conv';
    const body = document.createElement('div');
    const meta = document.createElement('div'); meta.className = 'meta'; meta.textContent = dayLabel(e.day);
    const p = document.createElement('p'); p.className = 'summary'; p.textContent = e.text;
    const del = document.createElement('button');
    del.type = 'button'; del.className = 'del'; del.textContent = 'Delete'; del.setAttribute('aria-label', `Delete the entry from ${dayLabel(e.day)}`);
    del.onclick = () => remove(e);
    body.append(meta, p); li.append(body, del); ul.append(li);
  }
  $('noEntries').hidden = entries.length > 0;
  $('download').hidden = !entries.length;
}

async function load() {
  status('Opening your journal…');
  try {
    const res = await fetch('/api/journal', { headers: headers() });
    const d = await res.json().catch(() => ({}));
    if (res.status === 401) throw new Error('Your sign-in ran out. Reload this page to sign in again.');
    if (!res.ok) throw new Error(d.error || `Something went wrong (HTTP ${res.status}).`);
    entries = d.entries || [];
    render();
    status('');
  } catch (err) { status(err.message, true); }
}

async function remove(e) {
  if (!confirm(`Delete this entry from ${dayLabel(e.day)}? This can't be undone.`)) return;
  const res = await fetch(`/api/journal/${e.id}`, { method: 'DELETE', headers: headers() });
  if (!res.ok) { status('Couldn\'t delete that one. Try again?', true); return; }
  entries = entries.filter(x => x.id !== e.id);
  render();
}

$('download').onclick = () => {
  const text = [...entries].reverse().map(e => `${dayLabel(e.day)}, ${e.day.slice(0, 4)}\n${e.text}\n`).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  a.download = `journal-${new Date().toISOString().slice(0, 10)}.txt`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

load();

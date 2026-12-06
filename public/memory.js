// memory.js — the "What Pip remembers" page: view, edit and delete facts and conversations.
import { COLORS } from './face.js';

const $ = id => document.getElementById(id);
const token = (() => { try { return localStorage.getItem('rf_token') || ''; } catch { return ''; } })();
const color = (() => { try { return localStorage.getItem('rf_color') || ''; } catch { return ''; } })();
const profile = (() => { try { return localStorage.getItem('rf_profile') === 'work' ? 'work' : 'home'; } catch { return 'home'; } })();
const work = profile === 'work';
if (work) {
  document.querySelector('h1').textContent = 'What work Pip remembers';
  $('modeNote').textContent = 'This device is set to Work, so you only see what work Pip knows: facts marked Work or Both, and work conversations and reminders. Switch to Home in Pip\'s settings to see everything.';
} else {
  $('modeNote').textContent = 'Each fact is for Home, Work or Both. Work Pip (on a device set to Work) only sees Work and Both facts.';
}
if (work) $('forgetNote').textContent = 'Deletes work facts and work conversations. Facts shared with home stay.';
if (COLORS[color]) document.documentElement.style.setProperty('--glow', `rgb(${COLORS[color].join(',')})`);

function status(text, isErr = false) {
  const el = $('status');
  el.hidden = !text; el.textContent = text || ''; el.classList.toggle('err', isErr);
}

async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: { 'content-type': 'application/json', 'x-access-token': token, 'x-pip-profile': profile },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) throw new Error(data.signIn ? 'Your sign-in ran out. Reload this page to sign in again.' : 'Pip needs the access token first. Go back, tap ⚙ and add it.');
  if (!res.ok) throw new Error(data.error || `Something went wrong (HTTP ${res.status}).`);
  return data;
}

const when = ms => new Date(ms).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function iconButton(label, onClick) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'del'; b.textContent = 'Delete'; b.setAttribute('aria-label', label);
  b.onclick = onClick;
  return b;
}

function renderFacts(facts) {
  const ul = $('facts');
  ul.replaceChildren();
  $('noFacts').hidden = facts.length > 0;
  $('factCount').textContent = facts.length ? `(${facts.length})` : '';
  for (const f of facts) {
    const li = document.createElement('li');
    const input = document.createElement('input');
    input.type = 'text'; input.value = f.text; input.maxLength = 200;
    input.setAttribute('aria-label', 'Fact');
    input.title = `Added ${when(f.created_at)}. Edit and press Enter to save.`;
    const save = async () => {
      const text = input.value.trim();
      if (!text) { input.value = f.text; return; }
      if (text === f.text) return;
      try { f.text = (await api('PATCH', `/api/memory/facts/${f.id}`, { text })).text; status('Saved.'); }
      catch (err) { input.value = f.text; status(err.message, true); }
    };
    input.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); input.blur(); } if (ev.key === 'Escape') { input.value = f.text; input.blur(); } });
    input.addEventListener('blur', save);
    // Who can see it: home only, work only, or both. Work can't see (or pick) home-only.
    const scope = document.createElement('select');
    scope.className = 'scope';
    scope.setAttribute('aria-label', `Who knows this: ${f.text}`);
    scope.innerHTML = (work ? [] : [['home', 'Home']]).concat([['work', 'Work'], ['both', 'Both']])
      .map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
    scope.value = f.scope || 'home';
    scope.onchange = async () => {
      try { f.scope = (await api('PATCH', `/api/memory/facts/${f.id}`, { scope: scope.value })).scope; status(`Now ${{ home: 'home only', work: 'work only', both: 'shared with home and work' }[f.scope]}.`); }
      catch (err) { scope.value = f.scope; status(err.message, true); }
    };
    li.append(input, scope, iconButton(`Delete fact: ${f.text}`, async () => {
      try { await api('DELETE', `/api/memory/facts/${f.id}`); li.remove(); load(false); status('Forgotten.'); }
      catch (err) { status(err.message, true); }
    }));
    ul.append(li);
  }
}

function renderConvs(convs) {
  const ul = $('convs');
  ul.replaceChildren();
  $('noConvs').hidden = convs.length > 0;
  $('convCount').textContent = convs.length ? `(${convs.length})` : '';
  for (const c of convs) {
    const li = document.createElement('li');
    li.className = 'conv';
    const body = document.createElement('div');
    const meta = document.createElement('div');
    meta.className = 'meta';
    meta.textContent = `${when(c.started_at)} · ${c.messages} message${c.messages === 1 ? '' : 's'}`;
    const summary = document.createElement('p');
    summary.className = c.summary ? 'summary' : 'summary pending';
    summary.textContent = c.summary || 'Not summarized yet. This happens after the conversation ends.';
    body.append(meta, summary);
    li.append(body, iconButton(`Delete conversation from ${when(c.started_at)}`, async () => {
      try { await api('DELETE', `/api/memory/conversations/${c.id}`); li.remove(); load(false); status('Conversation deleted.'); }
      catch (err) { status(err.message, true); }
    }));
    ul.append(li);
  }
}

function renderReminders(list) {
  const ul = $('rems');
  ul.replaceChildren();
  $('noRems').hidden = list.length > 0;
  $('remCount').textContent = list.length ? `(${list.length})` : '';
  for (const r of list) {
    const li = document.createElement('li');
    li.className = 'conv';
    const body = document.createElement('div');
    const meta = document.createElement('div');
    meta.className = 'meta';
    meta.textContent = `${r.kind === 'timer' ? (r.focus ? 'Focus timer' : 'Timer') : 'Reminder'} · ${when(r.dueAt)}${r.firedAt ? ' · rang' : ''}`;
    const text = document.createElement('p');
    text.className = 'summary';
    text.textContent = r.text;
    body.append(meta, text);
    li.append(body, iconButton(`Delete reminder: ${r.text}`, async () => {
      try { await api('DELETE', `/api/reminders/${r.id}`); li.remove(); status('Reminder deleted.'); }
      catch (err) { status(err.message, true); }
    }));
    ul.append(li);
  }
}

async function load(clearStatus = true) {
  try {
    const [data, rems] = await Promise.all([api('GET', '/api/memory'), api('GET', '/api/reminders').catch(() => ({ reminders: [] }))]);
    renderReminders(rems.reminders || []);
    renderFacts(data.facts);
    renderConvs(data.conversations);
    if (clearStatus) status('');
  } catch (err) { status(err.message, true); }
}

$('addFact').addEventListener('submit', async ev => {
  ev.preventDefault();
  const text = $('newFact').value.trim();
  if (!text) return;
  try { await api('POST', '/api/memory/facts', { text }); $('newFact').value = ''; await load(false); status('Added.'); }
  catch (err) { status(err.message, true); }
});

$('forgetAll').onclick = async () => {
  if (!confirm(work ? 'Forget everything work Pip remembers? This deletes work facts and work conversations and can\'t be undone.' : 'Forget everything Pip remembers? This deletes all facts and conversations and can\'t be undone.')) return;
  try { await api('DELETE', '/api/memory'); await load(false); status('Pip has forgotten everything.'); }
  catch (err) { status(err.message, true); }
};

status('Loading…');
load();

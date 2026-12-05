// app.js — wires the face to the chat box and the Worker's /api/chat.
import { createFace, EMOTIONS } from './face.js';

const $ = id => document.getElementById(id);
const bottom = $('bottom'), caption = $('caption'), tray = $('tray');

const face = createFace($('face'), {
  bottomInset: () => bottom.offsetHeight * 0.9,
  onChange: name => paintChips(name),
});
window.face = face; // handy for poking at it from the browser console

// ---------- local settings (one browser only) ----------
const store = {
  get(k) { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
  set(k, v) { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch { /* storage unavailable */ } },
};

// ---------- conversation ----------
const MAX_TURNS = 20;           // messages kept and sent as context
let history = [];               // [{role:'user'|'assistant', content:'...'}]
let busy = false, idleTimer = null, speakTimer = null, captionTimer = null;

function showCaption(text, isErr = false) {
  clearTimeout(captionTimer);
  caption.textContent = text;
  caption.classList.toggle('err', isErr);
  caption.classList.add('show');
  captionTimer = setTimeout(() => caption.classList.remove('show'), Math.max(5000, text.length * 90));
}

// Until real text-to-speech exists, "talk" for roughly as long as the line would take to say.
function fakeSpeak(text) {
  clearTimeout(speakTimer);
  const words = text.trim().split(/\s+/).length;
  face.speak(true);
  speakTimer = setTimeout(() => face.speak(false), Math.min(12000, Math.max(1000, words * 300)));
}

function settleLater() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { if (!busy) face.set('neutral'); }, 15000);
}

async function send(text) {
  if (busy || !text.trim()) return;
  busy = true; $('sendBtn').disabled = true;
  clearTimeout(idleTimer);
  history.push({ role: 'user', content: text.trim() });
  history = history.slice(-MAX_TURNS);
  face.set('thinking');

  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-access-token': store.get('rf_token') },
      body: JSON.stringify({ messages: history }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      history.pop();
      face.set('grumpy');
      showCaption('I need the access token first. Tap ⚙ to add it.', true);
      return;
    }
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

    history.push({ role: 'assistant', content: data.say });
    face.set(EMOTIONS.includes(data.emotion) ? data.emotion : 'neutral');
    if (data.look) face.look(data.look.x, data.look.y, 1500);
    showCaption(data.say);
    fakeSpeak(data.say);
  } catch (err) {
    console.error('chat failed:', err);
    history.pop();
    face.set('sad');
    showCaption("I couldn't reach my brain just now. Try again?", true);
  } finally {
    busy = false; $('sendBtn').disabled = false;
    settleLater();
  }
}

$('chat').addEventListener('submit', ev => {
  ev.preventDefault();
  const input = $('msg'), text = input.value;
  input.value = '';
  send(text);
});

// ---------- settings sheet ----------
const sheet = $('settings');
$('settingsBtn').onclick = () => { $('token').value = store.get('rf_token'); sheet.classList.remove('hidden'); $('token').focus(); };
sheet.addEventListener('click', ev => { if (ev.target === sheet) sheet.classList.add('hidden'); });
$('settingsForm').addEventListener('submit', ev => {
  ev.preventDefault();
  store.set('rf_token', $('token').value.trim());
  sheet.classList.add('hidden');
  showCaption('Saved.');
});
$('clearChat').onclick = () => { history = []; sheet.classList.add('hidden'); face.set('neutral'); showCaption('Fresh start.'); };

// ---------- test controls tray ----------
$('trayBtn').onclick = () => tray.classList.toggle('hidden');
const chips = $('exprs');
chips.innerHTML = EMOTIONS.map((n, i) =>
  `<button data-n="${n}" title="Key ${(i + 1) % 10}">${n[0].toUpperCase() + n.slice(1)}</button>`).join('');
chips.addEventListener('click', ev => { const b = ev.target.closest('button'); if (b) { stopAuto(); face.set(b.dataset.n); } });
function paintChips(name) { for (const b of chips.children) b.classList.toggle('on', b.dataset.n === name); }

const speakBtn = $('speakBtn');
speakBtn.onclick = () => { face.speak(!face.speaking); speakBtn.classList.toggle('on', face.speaking); };

let autoTimer = null;
const autoBtn = $('autoBtn');
function stopAuto() { clearInterval(autoTimer); autoTimer = null; autoBtn.classList.remove('on'); }
autoBtn.onclick = () => {
  if (autoTimer) return stopAuto();
  autoBtn.classList.add('on');
  autoTimer = setInterval(() => {
    let n; do { n = EMOTIONS[Math.floor(Math.random() * EMOTIONS.length)]; } while (n === face.current);
    face.set(n);
  }, 4500);
};

let follow = true;
$('followBtn').onclick = ev => { follow = !follow; face.setFollow(follow); ev.currentTarget.classList.toggle('on', follow); };

const fsBtn = $('fsBtn');
if (!document.documentElement.requestFullscreen) fsBtn.style.display = 'none';
fsBtn.onclick = async () => {
  try { document.fullscreenElement ? await document.exitFullscreen() : await document.documentElement.requestFullscreen(); }
  catch { fsBtn.textContent = 'Full screen not allowed'; }
};

// Keyboard shortcuts, but never while typing.
addEventListener('keydown', ev => {
  if (ev.target.closest('input, textarea')) return;
  if (ev.key === ' ') { ev.preventDefault(); speakBtn.click(); return; }
  const i = ev.key === '0' ? 9 : parseInt(ev.key, 10) - 1;
  if (i >= 0 && i < EMOTIONS.length) { stopAuto(); face.set(EMOTIONS[i]); }
});

// ---------- wake-up ----------
paintChips(face.current);
face.play([{ name: 'sleepy', dur: 1.3 }, { name: 'surprised', dur: .4 }, { name: 'happy', dur: 1.2 }]);

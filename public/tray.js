// tray.js — the owner's test tray (the ☰ button): try every expression and behaviour, make the
// mouth move, cycle faces automatically, switch pointer-following, go full screen, and number-key
// shortcuts for the expressions. Invited people never see it (canUse() is false for them).
//
//   const trayUI = createTray({ face, life, tray, canUse });
//   trayUI.paintChips(name)   highlight the expression now showing
//   trayUI.show()             show or hide the ☰ button for whoever is signed in

import { EMOTIONS } from './face.js';

const $ = id => document.getElementById(id);
const cap = n => n[0].toUpperCase() + n.slice(1);

export function createTray({ face, life, tray, canUse = () => true }) {
  $('trayBtn').onclick = () => { if (canUse()) tray.classList.toggle('hidden'); };

  // Expressions
  const chips = $('exprs');
  chips.innerHTML = EMOTIONS.map((n, i) => `<button data-n="${n}" title="Key ${(i + 1) % 10}">${cap(n)}</button>`).join('');
  chips.addEventListener('click', ev => { const b = ev.target.closest('button'); if (b) { stopAuto(); face.set(b.dataset.n); } });
  const paintChips = name => { for (const b of chips.children) b.classList.toggle('on', b.dataset.n === name); };

  const speakBtn = $('speakBtn');
  speakBtn.onclick = () => { face.speak(!face.speaking); speakBtn.classList.toggle('on', face.speaking); };

  // Auto: a new random expression every few seconds.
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
    if (!canUse() || ev.target.closest?.('input, textarea, select, #micBtn')) return;
    if (ev.key === ' ') { ev.preventDefault(); speakBtn.click(); return; }
    const i = ev.key === '0' ? 9 : parseInt(ev.key, 10) - 1;
    if (i >= 0 && i < EMOTIONS.length) { stopAuto(); face.set(EMOTIONS[i]); }
  });

  // Behaviour buttons: preview every idle behaviour and performance.
  const acts = $('acts');
  acts.innerHTML = [...life.behaviours, 'sleep'].map(n => `<button data-b="${n}">${cap(n)}</button>`).join('');
  acts.addEventListener('click', ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.b === 'sleep') life.sleepNow(); else life.perform(b.dataset.b);
  });

  return {
    paintChips,
    show() { $('trayBtn').hidden = !canUse(); if (!canUse()) tray.classList.add('hidden'); },
  };
}

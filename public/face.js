// face.js — the animated robot face, drawn on a <canvas>.
// No dependencies. Usage:
//   import { createFace, EMOTIONS } from './face.js';
//   const face = createFace(canvas, { bottomInset: () => 120 });
//   face.set('happy'); face.speak(true); face.look(0.5, -0.2);

const BG = '#000';

const DEF = {
  w: 150, h: 170, r: 46, lidL: 0, lidR: 0, lidTilt: 0, bot: 0,
  scaleL: 1, scaleR: 1, tilt: 0, yOff: 0, heart: 0, bob: 0, pulse: 0,
  col: [94, 242, 255],
};

// Keep this list in sync with EMOTIONS in src/worker.js (minus "listening",
// which the app sets itself while the mic is open).
const EXPR = {
  neutral: {},
  happy: { bot: .55, h: 175, bob: 1 },
  curious: { scaleL: 1.14, scaleR: .88, lidR: .22, tilt: -.12, mark: '?' },
  thinking: { lidL: .28, lidR: .28, lidTilt: -.08, w: 140, gaze: [.6, -.65], mark: 'dots' },
  listening: { w: 160, h: 186, r: 54, tilt: .07, pulse: 1 },
  surprised: { w: 168, h: 205, r: 80, scaleL: 1.06, scaleR: 1.06 },
  sleepy: { lidL: .62, lidR: .62, gaze: [0, .25], mark: 'z', dim: .7, slow: 1 },
  sad: { lidL: .32, lidR: .32, lidTilt: -.45, gaze: [0, .45], yOff: 18, col: [110, 160, 255] },
  grumpy: { lidL: .38, lidR: .38, lidTilt: .45, h: 160, col: [255, 130, 70] },
  love: { heart: 1, bob: .6, col: [255, 95, 160] },
};

export const EMOTIONS = Object.keys(EXPR);
const NUM = ['w', 'h', 'r', 'lidL', 'lidR', 'lidTilt', 'bot', 'scaleL', 'scaleR', 'tilt', 'yOff', 'heart', 'bob', 'pulse'];

// Eye colours the owner can choose. Moods with their own colour (sad, grumpy, love) keep it.
export const COLORS = {
  cyan: [94, 242, 255],
  blue: [70, 140, 255],
  green: [90, 255, 140],
  purple: [190, 115, 255],
  yellow: [255, 222, 80],
};

function targetFor(name, eye) {
  const e = EXPR[name] || {}, t = {};
  for (const k of NUM) t[k] = e[k] ?? DEF[k];
  t.col = e.col || (e.dim ? eye.map(v => v * e.dim) : eye);
  return t;
}

export function createFace(canvas, opts = {}) {
  const ctx = canvas.getContext('2d');
  const bottomInset = opts.bottomInset || (() => 0);
  const onChange = opts.onChange || (() => {});

  let W = 0, H = 0, dpr = 1;
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 3);
    W = innerWidth; H = innerHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  }
  addEventListener('resize', resize); resize();

  // expression state
  let eye = COLORS[opts.color] || DEF.col;
  let base = 'neutral', shown = 'neutral', tgt = targetFor('neutral', eye);
  const cur = Object.assign(targetFor('neutral', eye), { col: [...eye] });
  let seq = [], seqEnd = 0;
  const setShown = n => { shown = n; tgt = targetFor(n, eye); };
  function setColor(name) {
    if (!COLORS[name]) return false;
    eye = COLORS[name]; tgt = targetFor(shown, eye); // fades over like any expression change
    return true;
  }
  const play = list => { seq = list.slice(); seqEnd = 1; };
  function updateSeq(now) {
    if (seq.length && now >= seqEnd) { const s = seq.shift(); setShown(s.name); seqEnd = now + s.dur * 1000; }
    else if (!seq.length && seqEnd && now >= seqEnd) { seqEnd = 0; setShown(base); }
  }
  function set(name) {
    if (!EXPR[name]) return false;
    base = name; seq = []; seqEnd = 0; setShown(name); onChange(name);
    return true;
  }

  // gaze
  let gx = 0, gy = 0, tgx = 0, tgy = 0, pX = 0, pY = 0, lastPtr = -1e9, nextSacc = 0, follow = true;
  // blink
  let blinkT = -1, nextBlink = performance.now() + 1800;
  function blinkAmt(now, slow) {
    if (blinkT < 0) { if (now >= nextBlink) blinkT = now; else return 0; }
    const d = (now - blinkT) / (slow ? 420 : 170);
    if (d >= 1) {
      blinkT = -1;
      nextBlink = now + (slow ? 3500 + Math.random() * 4000 : 1800 + Math.random() * 4200);
      if (!slow && Math.random() < .18) nextBlink = now + 160; // occasional double blink
      return 0;
    }
    return d < .45 ? d / .45 : 1 - (d - .45) / .55;
  }
  // mouth + marks
  let speakOn = false, mouthVis = 0, mouth = 0, mouthTgt = 0, nextMouth = 0, markA = 0, markName = null;
  let mouthSource = null; // () => loudness 0..1 of the voice playing, or null for random chatter

  function rr(x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function heartPath(cx, cy, w, h) {
    ctx.beginPath();
    for (let i = 0; i <= 72; i++) {
      const t = i / 72 * Math.PI * 2, X = 16 * Math.sin(t) ** 3,
        Y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
      const px = cx + X * w / 33, py = cy - Y * h / 30 + h * .06;
      i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
    }
    ctx.closePath();
  }

  function drawEye(cx, sc, lid, ang, blink, col, now) {
    const w = cur.w * sc, h = Math.max(4, cur.h * sc * (1 - .93 * blink)),
      r = Math.min(cur.r * sc, w / 2, h / 2), hw = w / 2, hh = h / 2;
    ctx.save(); ctx.shadowColor = col; ctx.shadowBlur = 30; ctx.fillStyle = col;
    const hA = cur.heart;
    if (hA < .99) { ctx.globalAlpha = 1 - hA; rr(cx - hw, -hh, w, h, r); ctx.fill(); }
    if (hA > .01) {
      const beat = 1 + .07 * Math.max(0, Math.sin(now / 170));
      ctx.globalAlpha = hA; heartPath(cx, 0, w * 1.08 * beat, h * .95 * beat); ctx.fill();
    }
    ctx.restore();
    // eyelids are painted in the background colour over the glowing eye
    ctx.fillStyle = BG;
    if (lid > .005) {
      const a = ang * Math.min(1, lid * 4), tn = Math.tan(a), yc = -hh + lid * h, m = hw + 50;
      ctx.beginPath(); ctx.moveTo(cx - m, yc - tn * m); ctx.lineTo(cx + m, yc + tn * m);
      ctx.lineTo(cx + m, -hh - 140); ctx.lineTo(cx - m, -hh - 140); ctx.closePath(); ctx.fill();
    }
    if (cur.bot > .005) { // happy crescent: carve the bottom away with an ellipse
      const ry = hh * 1.5, rx = hw * 1.7;
      ctx.beginPath(); ctx.ellipse(cx, hh - cur.bot * h + ry, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
    }
  }

  const areaH = () => Math.max(160, H - bottomInset());

  function draw(now) {
    const t = now / 1000, e = EXPR[shown] || {}, slow = !!e.slow;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = BG; ctx.fillRect(0, 0, canvas.width, canvas.height);
    const aH = areaH(), s = Math.min(W / 620, aH / 440);
    const breath = Math.sin(t * (slow ? 1.1 : 1.8)) * (slow ? 6 : 3), bob = Math.sin(t * 3.2) * 5 * cur.bob;
    ctx.setTransform(s * dpr, 0, 0, s * dpr, W / 2 * dpr, aH / 2 * dpr);
    ctx.rotate(cur.tilt);
    ctx.translate(gx * 55, gy * 38 + cur.yOff + breath + bob);
    const col = `rgb(${cur.col.map(v => Math.round(v))})`;
    const b = blinkAmt(now, slow), sp = 170 - Math.abs(gx) * 10;
    drawEye(-sp, cur.scaleL * (1 + gx * .07), cur.lidL, cur.lidTilt, b, col, now);
    drawEye(sp, cur.scaleR * (1 - gx * .07), cur.lidR, -cur.lidTilt, b, col, now);
    // Mouth sits below the eyes and is sized against them: about 80% of an eye's width
    // when closed, opening to about a third of an eye's height.
    const by = cur.h * .5 + 22, my0 = by + 46;
    ctx.save(); ctx.fillStyle = col; ctx.shadowColor = col; ctx.shadowBlur = 24;
    if (mouthVis > .02) {
      ctx.globalAlpha = mouthVis;
      const mh = 14 + mouth * 50, mw = 120 - mouth * 22;
      rr(-mw / 2, my0 - mh / 2, mw, mh, Math.min(mh, mw) / 2); ctx.fill();
    }
    if (cur.pulse > .02 && mouthVis < .5) { // listening: three bouncing bars where the mouth goes
      for (let i = 0; i < 3; i++) {
        const hgt = 12 + cur.pulse * (18 + 18 * Math.max(0, Math.sin(t * 6 - i * .9)));
        ctx.globalAlpha = cur.pulse * (1 - mouthVis); rr(-50 + i * 38, my0 - hgt / 2, 24, hgt, 12); ctx.fill();
      }
    }
    if (markA > .02 && markName) {
      ctx.globalAlpha = markA; const mx = sp + 80, my = -cur.h * .5 - 40;
      if (markName === '?') { ctx.font = '700 64px system-ui,sans-serif'; ctx.textAlign = 'center'; ctx.fillText('?', mx, my + Math.sin(t * 2.5) * 5); }
      if (markName === 'dots') {
        for (let i = 0; i < 3; i++) {
          const on = ((t * 1.6) % 4) > i + .2; ctx.globalAlpha = markA * (on ? 1 : .2);
          ctx.beginPath(); ctx.arc(mx - 30 + i * 26, my + 10 - i * 12, 7 + i * 2, 0, Math.PI * 2); ctx.fill();
        }
      }
      if (markName === 'z') {
        ctx.textAlign = 'center';
        for (let i = 0; i < 3; i++) {
          const p = ((t * .35) + i / 3) % 1; ctx.globalAlpha = markA * Math.sin(p * Math.PI);
          ctx.font = `700 ${26 + p * 26}px system-ui,sans-serif`; ctx.fillText('z', mx - 40 + p * 50, my + 30 - p * 90);
        }
      }
    }
    ctx.restore();
  }

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    updateSeq(now);
    const e = EXPR[shown] || {}, k = 1 - Math.exp(-dt * (e.slow ? 3.5 : 9));
    for (const key of NUM) cur[key] += (tgt[key] - cur[key]) * k;
    for (let i = 0; i < 3; i++) cur.col[i] += (tgt.col[i] - cur.col[i]) * k;
    const t = now / 1000;
    if (e.gaze) { tgx = e.gaze[0] + Math.sin(t * .7) * .06; tgy = e.gaze[1] + Math.cos(t * .9) * .05; }
    else if (now - lastPtr < 2500) { tgx = pX; tgy = pY; }
    else if (now >= nextSacc) {
      if (Math.random() < .35) { tgx = 0; tgy = 0; } else { tgx = (Math.random() * 2 - 1) * .6; tgy = (Math.random() * 2 - 1) * .4; }
      nextSacc = now + (e.slow ? 3000 : 900) + Math.random() * (e.slow ? 3000 : 2800);
    }
    const gk = 1 - Math.exp(-dt * (e.slow ? 5 : 16)); gx += (tgx - gx) * gk; gy += (tgy - gy) * gk;
    const level = speakOn && mouthSource ? mouthSource() : null;
    if (level !== null && level !== undefined) mouthTgt = Math.min(1, Math.max(0, level));
    else if (speakOn && now >= nextMouth) { mouthTgt = Math.random() < .18 ? 0 : .25 + Math.random() * .75; nextMouth = now + 70 + Math.random() * 90; }
    if (!speakOn) mouthTgt = 0;
    mouth += (mouthTgt - mouth) * (1 - Math.exp(-dt * 22));
    mouthVis += ((speakOn ? 1 : 0) - mouthVis) * (1 - Math.exp(-dt * 8));
    if (e.mark) markName = e.mark;
    markA += ((e.mark ? 1 : 0) - markA) * (1 - Math.exp(-dt * 6));
    draw(now);
    requestAnimationFrame(frame);
  }

  // pointer: eyes follow, tap = poke
  function pointerAt(ev) {
    const a = areaH();
    pX = Math.max(-1, Math.min(1, (ev.clientX - W / 2) / (W / 2)));
    pY = Math.max(-1, Math.min(1, (ev.clientY - a / 2) / (a / 2)));
    lastPtr = performance.now();
  }
  function poke() {
    play([{ name: 'surprised', dur: .35 }, { name: base === 'sleepy' ? 'grumpy' : 'happy', dur: 1.4 }]);
    nextBlink = performance.now() + 500;
  }
  canvas.addEventListener('pointermove', ev => { if (follow) pointerAt(ev); });
  canvas.addEventListener('pointerdown', ev => { pointerAt(ev); poke(); });

  requestAnimationFrame(frame);

  return {
    set,
    get current() { return base; },
    list: () => EMOTIONS.slice(),
    play,               // play([{name:'surprised',dur:.4},{name:'happy',dur:1}]) then return to current
    poke,
    speak: on => { speakOn = !!on; },
    setMouthSource: fn => { mouthSource = typeof fn === 'function' ? fn : null; }, // drive the mouth from audio loudness
    get speaking() { return speakOn; },
    blink: () => { nextBlink = 0; },
    look: (x, y, ms = 2000) => { pX = x; pY = y; lastPtr = performance.now() - 2500 + ms; },
    setFollow: on => { follow = !!on; },
    setColor,           // setColor('purple'); names in COLORS
    get color() { return Object.keys(COLORS).find(k => COLORS[k] === eye) || 'cyan'; },
  };
}

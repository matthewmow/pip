// Draws the falling sand (sand.js) on its own canvas over part of the screen, in one of two modes:
//   hourglass({ startAt, endAt, label }) — a timer: the top bulb empties exactly as time runs out
//   toy() — sand to play with: tilt the phone to pour it, drag a finger through it, tap to splash
// The app says where it may draw (area(): { x, y, w, h } in CSS px) and in what colour.

import { createSand, hourglassShape, setUpHourglass, grainsDue, screenGravity, grainPx, TOY_COLORS } from './sand.js';
import { needsMotionPermission } from './senses.js';

const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const LABEL_ROOM = 34; // px under the hourglass for the time left
const TOY_FILL = .34;  // share of the area the toy fills with sand
const SHADES = 6;

export function createSandView({ canvas, area, color = () => [94, 242, 255], grain = () => 'medium', mayAskMotion = () => true, onTouch = () => {} }) {
  const ctx = canvas.getContext('2d');
  let mode = null, sand = null, shape = null, timer = null, total = 0;
  let box = null, g = 6, dpr = 1, raf = 0, poured = 0, target = 0;
  let grav = { x: 0, y: 1 }, motionOn = false, motionAsked = false, lastActive = 0;
  const tint = (rgb, k) => `rgb(${rgb.map(v => Math.round(Math.min(255, v * k))).join(',')})`;

  // ---------- size and layout ----------
  function measure() {
    const a = area();
    return { x: Math.round(a.x), y: Math.round(a.y), w: Math.max(60, Math.round(a.w)), h: Math.max(80, Math.round(a.h)) };
  }
  function place(b) {
    dpr = Math.min(window.devicePixelRatio || 1, 3);
    Object.assign(canvas.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px` });
    canvas.width = Math.round(b.w * dpr); canvas.height = Math.round(b.h * dpr);
  }
  // (Re)build the grid for the current area and grain size; the toy keeps its grains where it can.
  function build() {
    box = measure(); place(box); g = grainPx(grain());
    if (mode === 'hourglass') {
      const cols = Math.floor(box.w / g), rows = Math.floor((box.h - LABEL_ROOM) / g);
      sand = createSand(cols, rows); shape = hourglassShape(cols, rows);
      const now = Date.now(), left = timer.endAt > timer.startAt ? 1 - (now - timer.startAt) / (timer.endAt - timer.startAt) : 0;
      total = setUpHourglass(sand, shape, { left: Math.max(0, Math.min(1, left)), shades: SHADES }).total;
    } else {
      const old = sand, cols = Math.floor(box.w / g), rows = Math.floor(box.h / g);
      sand = createSand(cols, rows);
      target = Math.round(cols * rows * TOY_FILL);
      if (old) { // carry the grains over, scaled to the new grid (a turn of the phone, a new grain size)
        const grains = []; old.each((x, y, s) => grains.push([x, y, s]));
        grains.sort((a, b) => b[1] - a[1]);
        for (const [x, y, s] of grains.slice(0, target)) {
          let nx = Math.min(cols - 1, Math.floor(x * cols / old.cols)), ny = Math.min(rows - 1, Math.floor(y * rows / old.rows));
          while (ny >= 0 && !sand.free(nx, ny)) ny--;
          if (ny >= 0) sand.add(nx, ny, s);
        }
        poured = Math.max(poured, sand.count);
      }
    }
  }

  // ---------- each frame ----------
  let tick = 0;
  function frame() {
    raf = requestAnimationFrame(frame);
    if (mode === 'hourglass' && tick++ % 2) return; // a timer can run for an hour: 30 frames a second is plenty
    const b = measure();
    if (!box || Math.abs(b.w - box.w) > 2 || Math.abs(b.h - box.h) > 2 || b.x !== box.x || b.y !== box.y || grainPx(grain()) !== g) build();
    if (mode === 'hourglass') {
      sand.gate.budget = grainsDue(total, timer.startAt, timer.endAt, Date.now()) - sand.gate.passed;
      sand.step({ x: 0, y: 1 });
    } else {
      pour();
      sand.step(grav);
    }
    draw();
  }
  // The toy fills itself by pouring coloured bands in from the top, a few grains a frame.
  function pour() {
    if (poured >= target) return;
    const band = Math.min(SHADES - 1, Math.floor(poured / Math.max(1, target / SHADES)));
    const up = -Math.sign(grav.y || 1); // pour in from whichever edge is "up"
    const y = up < 0 ? 0 : sand.rows - 1;
    for (let k = 0; k < Math.max(2, Math.round(sand.cols / 14)) && poured < target; k++) {
      const x = Math.floor(sand.cols * (.2 + Math.random() * .6));
      if (sand.add(x, y, band)) poured++;
    }
  }

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, box.w, box.h);
    const eye = color(), gap = g >= 5 ? 1 : .6, size = g - gap;
    const ox = (box.w - sand.cols * g) / 2, oy = mode === 'hourglass' ? 0 : box.h - sand.rows * g;
    // group grains by colour so the canvas changes fill style a few times a frame, not thousands
    const buckets = new Map();
    sand.each((x, y, s) => {
      const shimmer = (x * 7 + y * 13) % 3; // a little light and dark, like real sand
      const key = s * 3 + shimmer;
      let list = buckets.get(key); if (!list) buckets.set(key, list = []);
      list.push(x, y);
    });
    for (const [key, list] of buckets) {
      const s = Math.floor(key / 3), k = [1, .88, 1.1][key % 3];
      ctx.fillStyle = mode === 'hourglass' ? tint(eye, (1 - s * .07) * k) : tint(hex(TOY_COLORS[s % TOY_COLORS.length]), k);
      for (let i = 0; i < list.length; i += 2) ctx.fillRect(ox + list[i] * g, oy + list[i + 1] * g, size, size);
    }
    if (mode === 'hourglass') drawGlass(ox, eye);
  }
  function drawGlass(ox, eye) {
    const { top, bottom, cx, halfWidth } = shape, px = x => ox + x * g;
    ctx.save();
    ctx.strokeStyle = tint(eye, .9); ctx.lineWidth = 2; ctx.lineJoin = 'round';
    ctx.shadowColor = `rgb(${eye.join(',')})`; ctx.shadowBlur = 10;
    ctx.beginPath();
    for (let y = top; y <= bottom + 1; y++) { const X = px(cx - halfWidth(Math.min(y, bottom)) - .5); if (y === top) ctx.moveTo(X, top * g); else ctx.lineTo(X, y * g); }
    for (let y = bottom + 1; y >= top; y--) ctx.lineTo(px(cx + halfWidth(Math.min(y, bottom)) + .5), y * g);
    ctx.closePath(); ctx.stroke();
    // caps top and bottom
    ctx.lineWidth = 5; ctx.lineCap = 'round';
    for (const y of [top, bottom + 1]) { const w = halfWidth(Math.min(y, bottom)) + 1.5; ctx.beginPath(); ctx.moveTo(px(cx - w), y * g); ctx.lineTo(px(cx + w), y * g); ctx.stroke(); }
    ctx.restore();
    // time left underneath
    const ms = Math.max(0, timer.endAt - Date.now()), t = Math.ceil(ms / 1000);
    const text = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}${timer.label ? ' · ' + timer.label : ''}`;
    ctx.fillStyle = tint(eye, .95); ctx.font = '600 18px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text.length > 40 ? text.slice(0, 39) + '…' : text, box.w / 2, box.h - LABEL_ROOM / 2);
  }
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

  // ---------- tilt ----------
  function onMotion(ev) {
    const r = screenGravity(ev.accelerationIncludingGravity || {}, { flip: isIOS() ? -1 : 1, angle: screen.orientation?.angle ?? window.orientation ?? 0 });
    if (!r) return;
    if (Math.hypot(r.x - grav.x, r.y - grav.y) > .15) lastActive = Date.now();
    grav = { x: grav.x * .7 + r.x * .3, y: grav.y * .7 + r.y * .3 };
  }
  async function startMotion(ask) {
    if (motionOn || typeof DeviceMotionEvent === 'undefined') return;
    if (needsMotionPermission()) {
      if (!ask || motionAsked) return;
      motionAsked = true;
      try { if ((await DeviceMotionEvent.requestPermission()) !== 'granted') return; } catch { return; }
    }
    addEventListener('devicemotion', onMotion); motionOn = true;
  }
  function stopMotion() { removeEventListener('devicemotion', onMotion); motionOn = false; grav = { x: 0, y: 1 }; }

  // ---------- touch (toy only) ----------
  let drag = null;
  const cellAt = ev => {
    const r = canvas.getBoundingClientRect(), ox = (box.w - sand.cols * g) / 2, oy = box.h - sand.rows * g;
    return { x: (ev.clientX - r.left - ox) / g, y: (ev.clientY - r.top - oy) / g };
  };
  canvas.addEventListener('pointerdown', ev => {
    if (mode !== 'toy') return;
    ev.preventDefault(); onTouch(); lastActive = Date.now();
    if (!motionOn && mayAskMotion()) startMotion(true); // iPhones share tilt only after a tap and an Allow
    canvas.setPointerCapture?.(ev.pointerId);
    drag = { ...cellAt(ev), moved: 0, t: performance.now() };
  });
  canvas.addEventListener('pointermove', ev => {
    if (mode !== 'toy' || !drag) return;
    const c = cellAt(ev), dx = c.x - drag.x, dy = c.y - drag.y;
    if (Math.hypot(dx, dy) < .8) return;
    sand.push(Math.round(c.x), Math.round(c.y), dx, dy, Math.max(2, Math.round(22 / g)));
    drag.moved += Math.hypot(dx, dy); drag.x = c.x; drag.y = c.y; lastActive = Date.now();
  });
  const up = () => {
    if (mode === 'toy' && drag && drag.moved < 1.5) sand.splash(Math.round(drag.x), Math.round(drag.y), Math.max(4, Math.round(40 / g)), grav);
    drag = null;
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', () => { drag = null; });

  // ---------- open and close ----------
  function open(m) {
    mode = m; sand = null; box = null; poured = 0;
    canvas.hidden = false;
    canvas.style.pointerEvents = m === 'toy' ? 'auto' : 'none';
    lastActive = Date.now();
    if (!raf) raf = requestAnimationFrame(frame);
  }
  function close() {
    if (!mode) return;
    mode = null; sand = null; timer = null;
    cancelAnimationFrame(raf); raf = 0;
    stopMotion();
    canvas.hidden = true;
  }
  return {
    hourglass({ startAt, endAt, label = '' }) {
      const same = mode === 'hourglass' && timer && timer.endAt === endAt;
      timer = { startAt, endAt, label };
      if (!same) { if (mode) close(); timer = { startAt, endAt, label }; open('hourglass'); }
    },
    toy() {
      if (mode === 'toy') return;
      if (mode) close();
      open('toy');
      startMotion(false); // Android and computers: no permission needed
    },
    close,
    get mode() { return mode; },
    get active() { return mode === 'toy'; },
    get timer() { return timer; },
    get idleMs() { return Date.now() - lastActive; },
    get needsTap() { return mode === 'toy' && !motionOn && needsMotionPermission() && !motionAsked; },
    get grains() { return sand ? sand.count : 0; },
  };
}

// face.js — the animated robot face, drawn on a <canvas>.
// No dependencies. Usage:
//   import { createFace, EMOTIONS } from './face.js';
//   const face = createFace(canvas, { bottomInset: () => 120 });
//   face.set('happy'); face.speak(true); face.look(0.5, -0.2);

const BG = '#000';

const DEF = {
  w: 150, h: 170, r: 46, lidL: 0, lidR: 0, lidTilt: 0, bot: 0,
  scaleL: 1, scaleR: 1, tilt: 0, yOff: 0, heart: 0, bob: 0, pulse: 0, sway: 0, breathe: 0,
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

// Poses: extra face shapes for scripted behaviours (personality.js). Not emotions Claude can
// pick, so they stay out of EMOTIONS. Shown with face.pose(name), on top of the current mood.
const POSES = {
  bored: { lidL: .42, lidR: .42, gaze: [0, .25], yOff: 8 },
  yawn: { lidL: .62, lidR: .62, h: 182, lidTilt: -.15 },
  squint: { lidL: .5, lidR: .5, bot: .2 },
  focused: { lidL: .2, lidR: .2, w: 140, h: 150 },
  wince: { lidL: .72, lidR: .72, h: 150, lidTilt: .1 },
  wide: { w: 168, h: 210, r: 84, scaleL: 1.04, scaleR: 1.04 },
  dance: { bot: .45, bob: 1.6, sway: 1 },
  eyeroll: { lidL: .38, lidR: .38 },
  shrug: { tilt: .1, scaleL: 1.08, scaleR: .94, lidR: .12 },
  cozy: { bot: .35, lidL: .2, lidR: .2 },
  meditate: { lidL: .72, lidR: .72, gaze: [0, .2], yOff: 6, dim: .55, slow: 1, breathe: 1 }, // guided meditation: eyes low, the face breathes
  shy: { scaleL: .8, scaleR: .94, lidL: .3, lidR: .24, bot: .45, gaze: [-.55, .4] }, // thanked or complimented
  doze: { lidL: .78, lidR: .78, gaze: [0, .35], yOff: 14, dim: .6, slow: 1 },
  asleep: { lidL: .93, lidR: .93, gaze: [0, .3], yOff: 16, dim: .5, slow: 1, mark: 'z' },
};
export const POSE_NAMES = Object.keys(POSES);
export const BREATH_SECS = 8; // one slow breath, in and out, for the meditate pose
const NUM = ['w', 'h', 'r', 'lidL', 'lidR', 'lidTilt', 'bot', 'scaleL', 'scaleR', 'tilt', 'yOff', 'heart', 'bob', 'pulse', 'sway', 'breathe'];
export const PROPS = ['glasses', 'book', 'headphones', 'cap', 'partyhat', 'mug', 'sunglasses', 'umbrella', 'scarf'];
// Weather falling past the face: face.sky('rain' | 'snow' | null).
export const SKIES = ['rain', 'snow'];
// Holiday outfits: a hat that stays on (reset() doesn't take it off) until outfit(null). face.outfit('santa').
// Head props a behaviour puts on (party hat, nightcap, headphones, umbrella) hide it for the moment.
export const OUTFITS = ['santa', 'antlers', 'witch', 'pilgrim', 'leprechaun', 'party', 'starhat'];
// Things that rain down over the whole screen for a few seconds: face.burst('confetti' | 'snow').
export const BURSTS = ['confetti', 'snow'];
export const ICONS = ['fish', 'cloud', 'pizza', 'star', 'music', 'heart', 'sun'];

// Eye colours the owner can choose. Moods with their own colour (sad, grumpy, love) keep it.
export const COLORS = {
  cyan: [94, 242, 255],
  blue: [70, 140, 255],
  green: [90, 255, 140],
  purple: [190, 115, 255],
  yellow: [255, 222, 80],
  orange: [255, 150, 60],
  pink: [255, 120, 200],
  red: [255, 85, 85],
  white: [230, 236, 255],
};

function targetFor(name, eye) {
  const e = EXPR[name] || POSES[name] || {}, t = {};
  for (const k of NUM) t[k] = e[k] ?? DEF[k];
  t.col = e.col || (e.dim ? eye.map(v => v * e.dim) : eye);
  return t;
}

export function createFace(canvas, opts = {}) {
  const ctx = canvas.getContext('2d');
  const bottomInset = opts.bottomInset || (() => 0);
  // Room taken from the top, e.g. the row of buttons in landscape, so nothing sits over the eyes.
  const topInset = opts.topInset || (() => 0);
  // Room taken from the sides, e.g. a video on one half of a landscape screen: the face then centres
  // and sizes itself in what is left.
  const sideInset = opts.sideInset || (() => ({ left: 0, right: 0 }));
  const outline = !!opts.outline; // hollow eyes: the sign that this is a test build, not the real Pip
  const onChange = opts.onChange || (() => {});

  let W = 0, H = 0, dpr = 1;
  // The canvas fills the screen. Its own laid-out size is the truth: right after the phone turns,
  // an iPhone can still report the old window size, and drawing with that made the face too big.
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 3);
    const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
    if (w === W && h === H && canvas.width === Math.round(w * dpr)) return;
    W = w; H = h;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  }
  addEventListener('resize', resize);
  // Measure again once the rotation has settled (iOS can take a moment), and whenever the canvas changes size.
  addEventListener('orientationchange', () => { for (const ms of [100, 300, 700]) setTimeout(resize, ms); });
  if (typeof ResizeObserver === 'function') new ResizeObserver(resize).observe(canvas);
  resize();

  // expression state
  let eye = COLORS[opts.color] || DEF.col;
  let base = 'neutral', shown = 'neutral', poseName = null, tgt = targetFor('neutral', eye);
  const cur = Object.assign(targetFor('neutral', eye), { col: [...eye] });
  let seq = [], seqEnd = 0;
  const effective = () => poseName || shown;           // a pose sits on top of the mood
  const retarget = () => { tgt = targetFor(effective(), eye); };
  const setShown = n => { shown = n; retarget(); };
  function setColor(name) {
    if (!COLORS[name]) return false;
    eye = COLORS[name]; retarget(); // fades over like any expression change
    return true;
  }
  function pose(name) { poseName = POSES[name] || EXPR[name] ? name : null; retarget(); }
  // Change the mood a play() sequence returns to, without cutting the sequence short.
  function setBase(name) { if (!EXPR[name]) return false; base = name; if (!seq.length && !seqEnd) setShown(name); onChange(name); return true; }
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
  let blinkT = -1, nextBlink = performance.now() + 1800, holdBlink = false, winkT = -1;
  function blinkAmt(now, slow) {
    if (holdBlink) { blinkT = -1; nextBlink = now + 400; return 0; }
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
  let mouthHold = null;    // 0..1 to hold the mouth open (a yawn), null for normal

  // ---------- extras for behaviours: props, hand, thought bubble, fly, effects ----------
  const propOn = Object.fromEntries(PROPS.map(p => [p, false]));
  const propA = Object.fromEntries(PROPS.map(p => [p, 0]));
  let flipT = -1;                                  // book page flip start (ms), -1 = none
  let hand = null;                                 // { kind, t0, dur, tx, ty }
  let skyKind = null, skyShown = null, skyA = 0;  // falling rain or snow
  let outfitName = null, outfitShown = null, outfitA = 0; // holiday hat (fades out before a change)
  const bursts = [];                               // { kind, t0, dur }: confetti or a snow flurry
  let bubble = { icon: null, a: 0, shown: null };  // thought bubble
  let fly = { on: false, a: 0, x: 0, y: 0, t0: 0 };
  let gum = null;                                  // { t0, grow } bubble-gum bubble
  const fxList = [];                               // { name, t0, dur }
  let drop = 0, dropTgt = 0;                       // 0 = on screen, 1 = hidden below the edge
  let sign = { text: null, shown: '', a: 0 };       // a little banner hanging above the face
  // A clock floating above the face in the eye colour. The face tucks in below it and now and then
  // leans out to one side to peek around it (clk.peekT0 = when the current peek began, -1 = none).
  const hour12 = (() => { try { return !!new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12; } catch { return true; } })();
  const clk = { on: false, a: 0, fmt: hour12 ? '12h' : '24h', sec: false, peekT0: -1, peekDir: 1, nextPeek: 0 };
  const EYE_HALF_GAP = 154; // centre of each eye to the middle of the face (was 170: a little wide)
  const CLOCK_SCALE = .66, CLOCK_FACE_DY = 74, PEEK_MS = 3200;
  const PROP_INK = '#eafcff';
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
    ctx.strokeStyle = col; ctx.lineWidth = 9; ctx.lineJoin = 'round';
    const paint = () => (outline ? ctx.stroke() : ctx.fill());
    const hA = cur.heart;
    if (hA < .99) { ctx.globalAlpha = 1 - hA; rr(cx - hw, -hh, w, h, r); paint(); }
    if (hA > .01) {
      const beat = 1 + .07 * Math.max(0, Math.sin(now / 170));
      ctx.globalAlpha = hA; heartPath(cx, 0, w * 1.08 * beat, h * .95 * beat); paint();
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

  // The face lives in the band between the top and bottom insets: areaTop() is where it starts.
  let topNow = 0;
  const areaTop = () => (topNow = topInset());
  const areaH = () => Math.max(160, H - areaTop() - bottomInset());
  const midY = aH => topNow + aH / 2;
  const areaX = () => { const { left = 0, right = 0 } = sideInset(); return { cx: (left + W - right) / 2, w: Math.max(200, W - left - right) }; };

  function draw(now) {
    const t = now / 1000, e = EXPR[shown] || {}, slow = !!e.slow;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = BG; ctx.fillRect(0, 0, canvas.width, canvas.height);
    const aH = areaH(), ax = areaX(), s = Math.min(ax.w / 620, aH / 440);
    const breath = Math.sin(t * (slow ? 1.1 : 1.8)) * (slow ? 6 : 3), bob = Math.sin(t * 3.2) * 5 * cur.bob;
    const fo = fxOffsets(now);
    ctx.setTransform(s * dpr, 0, 0, s * dpr, ax.cx * dpr, midY(aH) * dpr);
    const ck = clk.a, peek = clockPeek(now);
    if (ck > .02) {
      // the clock steps aside for a sign or a thought bubble hanging above the face
      // the eye colour, undimmed so a sleeping Pip's clock stays readable (moods with their own colour still tint it)
      const lift = Math.min(2, Math.max(1, Math.max(...eye) / Math.max(1, Math.max(...cur.col))));
      drawClock(now, t, `rgb(${cur.col.map(v => Math.min(255, Math.round(v * lift)))})`, ck * (1 - Math.max(sign.a, bubble.a) * .85), peek);
    }
    ctx.translate(0, drop * (aH / s / 2 + 260));
    if (ck > .02) {  // tuck the face in below the clock; lean out sideways and up to peek around it
      ctx.translate(clk.peekDir * peek * 105, ck * CLOCK_FACE_DY - peek * 78);
      ctx.scale(1 - ck * (1 - CLOCK_SCALE), 1 - ck * (1 - CLOCK_SCALE));
      ctx.rotate(-clk.peekDir * peek * .14);
    }
    ctx.rotate(cur.tilt + Math.sin(t * 4.2) * .13 * cur.sway + fo.rot);
    if (cur.breathe > .01) { const k = 1 + Math.sin(t * Math.PI * 2 / BREATH_SECS) * .07 * cur.breathe; ctx.scale(k, k); } // in for 4 s, out for 4 s
    ctx.translate(gx * 55 + fo.x, gy * 38 + cur.yOff + breath + bob + fo.y);
    const col = `rgb(${cur.col.map(v => Math.round(v))})`;
    const b = blinkAmt(now, slow), sp = EYE_HALF_GAP - Math.abs(gx) * 10;
    const wk = winkAmt(now);
    // Whichever eye is smaller (a curious look, a shrug, glancing to one side) shrinks another 10%,
    // eased in over the first few percent of difference so equal eyes stay equal.
    let sL = cur.scaleL * (1 + gx * .07), sR = cur.scaleR * (1 - gx * .07);
    const shrink = 1 - .1 * Math.min(1, Math.abs(sL - sR) / .04);
    if (sL < sR) sL *= shrink; else sR *= shrink;
    drawEye(-sp, sL * fo.squash, cur.lidL, cur.lidTilt, b, col, now);
    drawEye(sp, sR * fo.squash, cur.lidR, -cur.lidTilt, Math.max(b, wk), col, now);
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
      if (markName === 'notes') {
        ctx.textAlign = 'center';
        for (let i = 0; i < 2; i++) {
          const p = ((t * .5) + i / 2) % 1; ctx.globalAlpha = markA * Math.sin(p * Math.PI);
          ctx.font = `700 ${40 + p * 16}px system-ui,sans-serif`;
          ctx.fillText(i ? '\u266B' : '\u266A', mx - 30 + Math.sin(p * 6) * 14 + i * 30, my + 40 - p * 110);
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
    drawExtras(now, t, sp, by, my0, col);
  }

  // ---------- extras ----------
  function winkAmt(now) {
    if (winkT < 0) return 0;
    const d = (now - winkT) / 420;
    if (d >= 1) { winkT = -1; return 0; }
    return d < .3 ? d / .3 : d < .6 ? 1 : 1 - (d - .6) / .4;
  }
  function fxOffsets(now) {
    const o = { x: 0, y: 0, rot: 0, squash: 1 };
    for (let i = fxList.length - 1; i >= 0; i--) {
      const f = fxList[i], p = (now - f.t0) / f.dur;
      if (p >= 1) { fxList.splice(i, 1); continue; }
      const decay = 1 - p;
      if (f.name === 'hiccup') { o.y -= Math.sin(p * Math.PI) * 26; o.squash *= 1 + Math.sin(p * Math.PI) * .06; }
      if (f.name === 'sneeze') { o.y += p < .25 ? -p * 40 : Math.sin(p * 22) * 14 * decay; o.x += Math.sin(p * 31) * 10 * decay; o.squash *= p < .25 ? 1.05 : 1 - .12 * decay; }
      if (f.name === 'nod') o.y += Math.sin(p * Math.PI * 4) * 16 * decay;
      if (f.name === 'shake') o.x += Math.sin(p * Math.PI * 6) * 26 * decay;
      if (f.name === 'jolt') { o.y -= Math.sin(p * Math.PI) * 34; o.squash *= 1 + Math.sin(p * Math.PI) * .1; }
      if (f.name === 'shiver') o.x += Math.sin(p * 90) * 4;
      if (f.name === 'spin') o.rot += (1 - Math.cos(p * Math.PI)) * Math.PI; // one full turn, eased: the world turned
      if (f.name === 'flip') o.squash *= Math.max(.06, Math.abs(Math.cos(p * Math.PI * 4))); // a coin flipping
    }
    return o;
  }
  const stroke = (a, w = 9) => { ctx.globalAlpha = a; ctx.strokeStyle = PROP_INK; ctx.lineWidth = w; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; };
  function drawExtras(now, t, sp, by, my0, col) {
    ctx.save();
    ctx.shadowColor = col; ctx.shadowBlur = 14;
    const et = -cur.h / 2;                         // top of the eyes
    // headphones: a band over the top and cups at the sides
    if (propA.headphones > .02) {
      stroke(propA.headphones * .9, 14);
      ctx.beginPath(); ctx.arc(0, 94, 294, -2.78, -.36); ctx.stroke();
      for (const sx of [-1, 1]) {
        ctx.fillStyle = col; ctx.globalAlpha = propA.headphones * .25; rr(sx * 275 - 23, -60, 46, 100, 20); ctx.fill();
        stroke(propA.headphones * .9, 9); rr(sx * 275 - 23, -60, 46, 100, 20); ctx.stroke();
      }
    }
    // glasses: frames around both eyes, a bridge and arms
    if (propA.glasses > .02) {
      const fw = cur.w + 56, fh = cur.h + 30;
      stroke(propA.glasses * .9, 9);
      for (const sx of [-1, 1]) { rr(sx * sp - fw / 2, -fh / 2 - 6, fw, fh, 38); ctx.stroke(); }
      ctx.beginPath(); ctx.moveTo(-sp + fw / 2, -24); ctx.quadraticCurveTo(0, -52, sp - fw / 2, -24); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-sp - fw / 2, -30); ctx.lineTo(-sp - fw / 2 - 34, -40);
      ctx.moveTo(sp + fw / 2, -30); ctx.lineTo(sp + fw / 2 + 34, -40); ctx.stroke();
    }
    // sleep cap: a droopy nightcap on the right eye with a pompom
    if (propA.cap > .02) {
      const y0 = et - 14 + cur.lidR * cur.h * .6; // sits on the eye: lower when the lids are heavy
      // droops toward the middle so it never runs off the screen edge
      ctx.beginPath(); ctx.moveTo(sp + 100, y0); ctx.quadraticCurveTo(sp + 20, y0 - 170, sp - 172, y0 + 44);
      ctx.quadraticCurveTo(sp - 60, y0 - 70, sp - 100, y0); ctx.closePath();
      ctx.fillStyle = col; ctx.globalAlpha = propA.cap * .22; ctx.fill(); stroke(propA.cap * .9, 8); ctx.stroke();
      rr(sp - 108, y0 - 12, 216, 26, 13); ctx.globalAlpha = propA.cap * .3; ctx.fill(); stroke(propA.cap * .9, 8); ctx.stroke();
      ctx.beginPath(); ctx.arc(sp - 176, y0 + 50, 18, 0, Math.PI * 2); ctx.globalAlpha = propA.cap * .9; ctx.fillStyle = PROP_INK; ctx.fill();
    }
    // holiday outfit: a hat on the left eye (antlers on both), hidden while a behaviour wears something on its head
    const oa = outfitA * (1 - Math.max(propA.partyhat, propA.cap, propA.headphones, propA.umbrella));
    if (oa > .02 && outfitShown) drawOutfit(outfitShown, oa, sp, et, col);
    // party hat: a striped cone on the left eye
    if (propA.partyhat > .02) {
      const y0 = et - 10, bx = -sp;
      ctx.beginPath(); ctx.moveTo(bx - 72, y0); ctx.lineTo(bx - 14, y0 - 160); ctx.lineTo(bx + 72, y0); ctx.closePath();
      ctx.fillStyle = col; ctx.globalAlpha = propA.partyhat * .3; ctx.fill(); stroke(propA.partyhat * .9, 8); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(bx - 52, y0 - 55); ctx.lineTo(bx + 46, y0 - 40); ctx.moveTo(bx - 34, y0 - 108); ctx.lineTo(bx + 20, y0 - 98); ctx.stroke();
      ctx.beginPath(); ctx.arc(bx - 14, y0 - 168, 14, 0, Math.PI * 2); ctx.fillStyle = PROP_INK; ctx.globalAlpha = propA.partyhat; ctx.fill();
    }
    // coffee mug with steam, bottom right
    if (propA.mug > .02) {
      const x = sp + 30, y = by + 20;
      ctx.fillStyle = col; ctx.globalAlpha = propA.mug * .25; rr(x, y, 70, 78, 12); ctx.fill();
      stroke(propA.mug * .9, 8); rr(x, y, 70, 78, 12); ctx.stroke();
      ctx.beginPath(); ctx.arc(x + 74, y + 38, 18, -Math.PI / 2, Math.PI / 2); ctx.stroke();
      stroke(propA.mug * .6, 5);
      for (let i = 0; i < 3; i++) {
        const sx = x + 16 + i * 19, ph = t * 3 + i;
        ctx.beginPath(); ctx.moveTo(sx, y - 8);
        ctx.bezierCurveTo(sx + 10 * Math.sin(ph), y - 26, sx - 10 * Math.sin(ph), y - 40, sx + 4 * Math.sin(ph), y - 56); ctx.stroke();
      }
    }
    // open book where the mouth would be; a page flips over when flipT is set
    if (propA.book > .02) {
      const cy = my0 + 10;
      const page = sx => { ctx.beginPath(); ctx.moveTo(0, cy - 38); ctx.lineTo(sx * 125, cy - 48); ctx.lineTo(sx * 125, cy + 40); ctx.lineTo(0, cy + 48); ctx.closePath(); };
      for (const sx of [-1, 1]) {
        page(sx); ctx.fillStyle = col; ctx.globalAlpha = propA.book * .2; ctx.fill(); stroke(propA.book * .9, 7); ctx.stroke();
        stroke(propA.book * .45, 4);
        for (let i = 0; i < 4; i++) { const ly = cy - 22 + i * 18; ctx.beginPath(); ctx.moveTo(sx * 18, ly - 2); ctx.lineTo(sx * 105, ly - 6); ctx.stroke(); }
      }
      if (flipT >= 0) {
        const p = (now - flipT) / 700;
        if (p >= 1) flipT = -1;
        else { const k = Math.cos(p * Math.PI); page(k); ctx.fillStyle = col; ctx.globalAlpha = propA.book * .35; ctx.fill(); stroke(propA.book * .9, 7); ctx.stroke(); }
      }
    }
    // sunglasses: dark lenses over both eyes with a bright frame
    if (propA.sunglasses > .02) {
      const fw = cur.w + 46, fh = Math.max(70, cur.h * .8);
      for (const sx of [-1, 1]) {
        ctx.save(); ctx.shadowBlur = 0;
        rr(sx * sp - fw / 2, -fh / 2 - 18, fw, fh, 26); ctx.fillStyle = '#05080a'; ctx.globalAlpha = propA.sunglasses * .82; ctx.fill();
        ctx.restore();
        stroke(propA.sunglasses * .9, 9); rr(sx * sp - fw / 2, -fh / 2 - 18, fw, fh, 26); ctx.stroke();
        stroke(propA.sunglasses * .5, 5); ctx.beginPath(); ctx.moveTo(sx * sp - fw / 2 + 18, -fh / 2 - 2); ctx.lineTo(sx * sp - fw / 2 + 40, -fh / 2 - 2); ctx.stroke(); // glint
      }
      stroke(propA.sunglasses * .9, 9);
      ctx.beginPath(); ctx.moveTo(-sp + fw / 2, -30); ctx.quadraticCurveTo(0, -50, sp - fw / 2, -30); ctx.stroke();
    }
    // umbrella: a flattened canopy over the top, handle down between the eyes
    if (propA.umbrella > .02) {
      const cy = et - 22, rx = 190, ry = 92;
      ctx.beginPath(); ctx.ellipse(0, cy, rx, ry, 0, Math.PI, 0);
      for (let i = 4; i >= 0; i--) { const x0 = -rx + i * rx * .4; ctx.quadraticCurveTo(x0 + rx * .2 + (i === 4 ? 0 : 0), cy - 22, x0, cy); }
      ctx.closePath(); ctx.fillStyle = col; ctx.globalAlpha = propA.umbrella * .3; ctx.fill(); stroke(propA.umbrella * .9, 8); ctx.stroke();
      stroke(propA.umbrella * .6, 5);
      for (const x of [-rx * .4, rx * .4]) { ctx.beginPath(); ctx.moveTo(0, cy - ry); ctx.quadraticCurveTo(x * .9, cy - ry * .6, x, cy); ctx.stroke(); }
      stroke(propA.umbrella * .9, 8);
      ctx.beginPath(); ctx.moveTo(0, cy - ry - 18); ctx.lineTo(0, cy - ry); ctx.moveTo(0, cy); ctx.lineTo(0, cy + 70); ctx.arc(-16, cy + 70, 16, 0, Math.PI); ctx.stroke();
    }
    // scarf: a cosy striped band under the face with a tail
    if (propA.scarf > .02) {
      const y = by + 30;
      ctx.beginPath(); rr(-250, y, 500, 46, 23); ctx.fillStyle = col; ctx.globalAlpha = propA.scarf * .3; ctx.fill(); stroke(propA.scarf * .9, 8); ctx.stroke();
      ctx.beginPath(); rr(120, y + 20, 56, 120, 14); ctx.globalAlpha = propA.scarf * .3; ctx.fill(); stroke(propA.scarf * .9, 8); ctx.stroke();
      stroke(propA.scarf * .55, 6);
      for (const x of [-170, -90, -10, 70]) { ctx.beginPath(); ctx.moveTo(x, y + 8); ctx.lineTo(x + 18, y + 38); ctx.stroke(); }
      for (const yy of [y + 62, y + 92]) { ctx.beginPath(); ctx.moveTo(126, yy); ctx.lineTo(170, yy); ctx.stroke(); }
      for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(130 + i * 13, y + 140); ctx.lineTo(130 + i * 13, y + 158); ctx.stroke(); } // fringe
    }
    // thought bubble above the face, with a little picture
    if (bubble.a > .02 && bubble.shown) {
      const a = bubble.a, bx = 0, byy = -122;
      ctx.fillStyle = col;
      for (const [x, y, r] of [[78, -92, 7], [52, -108, 11]]) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.globalAlpha = a * .5; ctx.fill(); }
      // Cloud outline: stroke every puff thickly, then fill them in black so only the outer edge shows.
      ctx.beginPath();
      for (const [x, y, r] of [[-34, 4, 30], [0, -12, 36], [36, 2, 30], [-14, 22, 26], [18, 22, 26]]) { ctx.moveTo(bx + x + r, byy + y); ctx.arc(bx + x, byy + y, r, 0, Math.PI * 2); }
      stroke(a * .8, 12); ctx.stroke();
      ctx.save(); ctx.shadowBlur = 0; ctx.globalAlpha = 1; ctx.fillStyle = BG; ctx.fill(); ctx.restore();
      ctx.fillStyle = col; ctx.globalAlpha = a * .22; ctx.fill();
      drawIcon(bubble.shown, bx, byy + 6, a, col, t);
    }
    // sign: a banner hanging on two strings above the eyes (reminders, timers, notes)
    if (sign.a > .02 && sign.shown) {
      ctx.font = '600 30px system-ui,-apple-system,sans-serif';
      const words = sign.shown.split(' '), lines = [''];
      for (const w of words) {
        const tryLine = lines[lines.length - 1] ? lines[lines.length - 1] + ' ' + w : w;
        if (ctx.measureText(tryLine).width > 380 && lines[lines.length - 1]) { if (lines.length === 2) { lines[1] += '…'; break; } lines.push(w); }
        else lines[lines.length - 1] = tryLine;
      }
      const bw = Math.min(420, Math.max(...lines.map(l => ctx.measureText(l).width)) + 44), bh = 26 + lines.length * 36;
      const top = -cur.h / 2 - 34 - bh;
      stroke(sign.a * .7, 4);
      ctx.beginPath(); ctx.moveTo(-bw / 2 + 24, top); ctx.lineTo(-bw / 2 + 40, top - 400); ctx.moveTo(bw / 2 - 24, top); ctx.lineTo(bw / 2 - 40, top - 400); ctx.stroke();
      ctx.fillStyle = col; ctx.globalAlpha = sign.a * .22; rr(-bw / 2, top, bw, bh, 16); ctx.fill();
      stroke(sign.a * .9, 6); rr(-bw / 2, top, bw, bh, 16); ctx.stroke();
      ctx.globalAlpha = sign.a; ctx.fillStyle = PROP_INK; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      lines.forEach((l, i) => ctx.fillText(l, 0, top + 13 + 18 + i * 36));
      ctx.textBaseline = 'alphabetic';
    }
    // a fly buzzing around the face
    if (fly.a > .02) {
      ctx.globalAlpha = fly.a; ctx.fillStyle = PROP_INK;
      ctx.beginPath(); ctx.arc(fly.x, fly.y, 6, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = fly.a * (.4 + .4 * Math.abs(Math.sin(t * 60)));
      ctx.beginPath(); ctx.ellipse(fly.x - 6, fly.y - 7, 6, 3.5, -.6, 0, Math.PI * 2); ctx.ellipse(fly.x + 6, fly.y - 7, 6, 3.5, .6, 0, Math.PI * 2); ctx.fill();
    }
    // bubble gum: grows from the mouth, then pops
    if (gum) {
      const p = (now - gum.t0) / 2600;
      if (p < .85) {
        const r = 8 + p / .85 * 62;
        ctx.globalAlpha = .75; ctx.fillStyle = 'rgb(255,140,200)'; ctx.shadowColor = 'rgb(255,140,200)';
        ctx.beginPath(); ctx.arc(0, my0, r, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = .6; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(-r * .35, my0 - r * .35, r * .15, 0, Math.PI * 2); ctx.fill();
      } else if (p < 1) {
        const q = (p - .85) / .15; ctx.globalAlpha = 1 - q; ctx.fillStyle = 'rgb(255,140,200)';
        for (let i = 0; i < 10; i++) { const a2 = i / 10 * Math.PI * 2; ctx.beginPath(); ctx.arc(Math.cos(a2) * (40 + q * 60), my0 + Math.sin(a2) * (40 + q * 60), 7 * (1 - q), 0, Math.PI * 2); ctx.fill(); }
      } else gum = null;
    }
    ctx.restore();
    if (hand) drawHand(now, col);
    if (skyA > .02) drawSky(now, col);
    if (bursts.length) drawBursts(now, col);
  }
  function starPath(x, y, r) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) { const rr2 = i % 2 ? r * .45 : r, a2 = -Math.PI / 2 + i * Math.PI / 5; ctx.lineTo(x + Math.cos(a2) * rr2, y + Math.sin(a2) * rr2); }
    ctx.closePath();
  }
  // The holiday hats, drawn in the same glowing line style as the other props.
  function drawOutfit(name, a, sp, et, col) {
    const y0 = et - 10, bx = -sp;
    const fill = (k = .3) => { ctx.fillStyle = col; ctx.globalAlpha = a * k; ctx.fill(); };
    const ink = (k = 1) => { ctx.fillStyle = PROP_INK; ctx.globalAlpha = a * k; ctx.fill(); };
    if (name === 'santa') {          // a floppy cone that droops toward the middle, a fur band and a pompom
      ctx.beginPath(); ctx.moveTo(bx - 74, y0 - 20); ctx.quadraticCurveTo(bx - 30, y0 - 200, bx + 150, y0 - 78);
      ctx.quadraticCurveTo(bx + 40, y0 - 120, bx + 74, y0 - 20); ctx.closePath(); fill(); stroke(a * .9, 8); ctx.stroke();
      ctx.beginPath(); rr(bx - 88, y0 - 30, 176, 34, 17); ink(.55); stroke(a * .9, 8); ctx.stroke();
      ctx.beginPath(); ctx.arc(bx + 156, y0 - 72, 22, 0, Math.PI * 2); ink(.9);
    }
    if (name === 'antlers') {        // a little reindeer: antlers above both eyes
      stroke(a * .9, 10);
      for (const sx of [-1, 1]) {
        const x = sx * sp;
        ctx.beginPath(); ctx.moveTo(x, et - 6); ctx.quadraticCurveTo(x + sx * 20, et - 100, x + sx * 70, et - 170);
        ctx.moveTo(x + sx * 12, et - 66); ctx.lineTo(x - sx * 34, et - 112);
        ctx.moveTo(x + sx * 40, et - 122); ctx.lineTo(x + sx * 4, et - 168);
        ctx.moveTo(x + sx * 30, et - 96); ctx.lineTo(x + sx * 84, et - 110); ctx.stroke();
      }
    }
    if (name === 'witch') {          // a wide brim and a tall cone with a bent tip
      ctx.beginPath(); ctx.ellipse(bx, y0 - 6, 124, 20, 0, 0, Math.PI * 2); fill(); stroke(a * .9, 8); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(bx - 60, y0 - 16); ctx.lineTo(bx - 14, y0 - 140); ctx.quadraticCurveTo(bx + 10, y0 - 200, bx + 70, y0 - 188);
      ctx.quadraticCurveTo(bx + 22, y0 - 160, bx + 62, y0 - 16); ctx.closePath(); fill(); stroke(a * .9, 8); ctx.stroke();
      stroke(a * .7, 6); ctx.beginPath(); ctx.moveTo(bx - 52, y0 - 44); ctx.lineTo(bx + 58, y0 - 44); ctx.stroke();
    }
    if (name === 'pilgrim' || name === 'leprechaun') { // a tapered top hat: a buckle, or a shamrock
      ctx.beginPath(); rr(bx - 100, y0 - 22, 200, 24, 12); fill(); stroke(a * .9, 8); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(bx - 64, y0 - 20); ctx.lineTo(bx - 50, y0 - 156); ctx.lineTo(bx + 50, y0 - 156); ctx.lineTo(bx + 64, y0 - 20); ctx.closePath();
      fill(); stroke(a * .9, 8); ctx.stroke();
      ctx.beginPath(); rr(bx - 60, y0 - 62, 120, 28, 6); fill(.45); stroke(a * .9, 6); ctx.stroke();
      if (name === 'pilgrim') { stroke(a * .95, 6); ctx.beginPath(); rr(bx - 18, y0 - 66, 36, 36, 4); ctx.stroke(); }
      else {
        for (const [dx, dy] of [[0, -12], [-11, 4], [11, 4]]) { ctx.beginPath(); ctx.arc(bx + 34 + dx, y0 - 110 + dy, 11, 0, Math.PI * 2); ink(.9); }
        stroke(a * .9, 5); ctx.beginPath(); ctx.moveTo(bx + 34, y0 - 104); ctx.quadraticCurveTo(bx + 38, y0 - 86, bx + 48, y0 - 80); ctx.stroke();
      }
    }
    if (name === 'starhat') {        // a tall striped top hat with stars on the band (the Fourth of July)
      ctx.beginPath(); rr(bx - 100, y0 - 22, 200, 24, 12); fill(); stroke(a * .9, 8); ctx.stroke();
      ctx.beginPath(); rr(bx - 56, y0 - 176, 112, 158, 10); fill(); stroke(a * .9, 8); ctx.stroke();
      stroke(a * .5, 6); ctx.beginPath(); for (const dx of [-26, 0, 26]) { ctx.moveTo(bx + dx, y0 - 150); ctx.lineTo(bx + dx, y0 - 66); } ctx.stroke();
      ctx.beginPath(); rr(bx - 56, y0 - 62, 112, 36, 6); fill(.45); stroke(a * .9, 6); ctx.stroke();
      for (const dx of [-30, 0, 30]) { starPath(bx + dx, y0 - 44, 11); ink(.95); }
    }
    if (name === 'party') {          // the party hat, kept on
      ctx.beginPath(); ctx.moveTo(bx - 72, y0); ctx.lineTo(bx - 14, y0 - 160); ctx.lineTo(bx + 72, y0); ctx.closePath();
      fill(); stroke(a * .9, 8); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(bx - 52, y0 - 55); ctx.lineTo(bx + 46, y0 - 40); ctx.moveTo(bx - 34, y0 - 108); ctx.lineTo(bx + 20, y0 - 98); ctx.stroke();
      ctx.beginPath(); ctx.arc(bx - 14, y0 - 168, 14, 0, Math.PI * 2); ink();
    }
  }
  function drawIcon(icon, x, y, a, col, t) {
    stroke(a, 5); ctx.fillStyle = col; ctx.globalAlpha = a;
    ctx.save(); ctx.translate(x, y);
    if (icon === 'fish') { ctx.beginPath(); ctx.ellipse(-4, 0, 20, 12, 0, 0, Math.PI * 2); ctx.moveTo(14, 0); ctx.lineTo(28, -10); ctx.lineTo(28, 10); ctx.closePath(); ctx.stroke(); ctx.beginPath(); ctx.arc(-12, -3, 3, 0, Math.PI * 2); ctx.fill(); }
    if (icon === 'cloud') { ctx.beginPath(); ctx.arc(-12, 4, 11, Math.PI * .5, Math.PI * 1.5); ctx.arc(0, -4, 14, Math.PI, 0); ctx.arc(13, 4, 11, Math.PI * 1.5, Math.PI * .5); ctx.closePath(); ctx.stroke(); }
    if (icon === 'pizza') { ctx.beginPath(); ctx.moveTo(-20, -14); ctx.lineTo(20, -14); ctx.lineTo(0, 22); ctx.closePath(); ctx.stroke(); for (const [px, py] of [[-6, -6], [6, -4], [0, 6]]) { ctx.beginPath(); ctx.arc(px, py, 3.5, 0, Math.PI * 2); ctx.fill(); } }
    if (icon === 'star') { ctx.beginPath(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 9 : 21, a2 = -Math.PI / 2 + i * Math.PI / 5; ctx.lineTo(Math.cos(a2) * r, Math.sin(a2) * r); } ctx.closePath(); ctx.stroke(); }
    if (icon === 'music') { ctx.beginPath(); ctx.ellipse(-8, 12, 7, 5, -.4, 0, Math.PI * 2); ctx.fill(); ctx.beginPath(); ctx.moveTo(-2, 11); ctx.lineTo(-2, -16); ctx.quadraticCurveTo(10, -10, 14, -2); ctx.stroke(); }
    if (icon === 'heart') { heartPath(0, 0, 40, 36); ctx.globalAlpha = a * .9; ctx.fill(); }
    if (icon === 'sun') { ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.stroke(); for (let i = 0; i < 8; i++) { const a2 = i * Math.PI / 4 + t; ctx.beginPath(); ctx.moveTo(Math.cos(a2) * 14, Math.sin(a2) * 14); ctx.lineTo(Math.cos(a2) * 21, Math.sin(a2) * 21); ctx.stroke(); } }
    ctx.restore();
  }
  // Rain or snow falling across the whole screen, behind nothing in particular.
  function drawSky(now, col) {
    const aH = areaH(), t = now / 1000, snow = skyShown === 'snow', n = snow ? 70 : 90;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.shadowColor = col; ctx.shadowBlur = snow ? 6 : 0;
    ctx.strokeStyle = PROP_INK; ctx.fillStyle = PROP_INK; ctx.lineWidth = 2; ctx.lineCap = 'round';
    for (let i = 0; i < n; i++) {
      const h1 = (Math.sin(i * 12.9898) * 43758.5453) % 1, h2 = (Math.sin(i * 78.233) * 12543.21) % 1;
      const r1 = Math.abs(h1), r2 = Math.abs(h2);
      const speed = snow ? 40 + r2 * 40 : 420 + r2 * 300, len = snow ? 0 : 14 + r2 * 12;
      let y = (r1 * (aH + 60) + t * speed) % (aH + 60) - 30;
      let x = r2 * W + (snow ? Math.sin(t * (.6 + r1) + i) * 22 : -y * .08);
      ctx.globalAlpha = skyA * (snow ? .55 + r1 * .35 : .28 + r1 * .2);
      if (snow) { ctx.beginPath(); ctx.arc(x, y, 1.6 + r1 * 2.6, 0, Math.PI * 2); ctx.fill(); }
      else { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - len * .15, y + len); ctx.stroke(); }
    }
    ctx.restore();
  }

  // Confetti or a snow flurry falling over everything for a few seconds.
  const CONFETTI = ['#ff5d73', '#ffd166', '#06d6a0', '#4cc9f0', '#b388ff', '#ff9f43'];
  function drawBursts(now, col) {
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const b of bursts) {
      if (b.t0 === null) continue;
      const el = (now - b.t0) / 1000, p = (now - b.t0) / b.dur, fade = Math.min(1, (1 - p) / .25, el / .3), snow = b.kind === 'snow';
      ctx.shadowColor = snow ? col : 'transparent'; ctx.shadowBlur = snow ? 6 : 0;
      for (let i = 0; i < 110; i++) {
        const r1 = Math.abs((Math.sin(i * 12.9898) * 43758.5453) % 1), r2 = Math.abs((Math.sin(i * 78.233) * 12543.21) % 1), r3 = Math.abs((Math.sin(i * 39.425) * 24634.63) % 1);
        const y = el * (snow ? 70 + r2 * 60 : 170 + r2 * 150) - r3 * H * .9 - 20;
        if (y < -20 || y > H + 20) continue;
        const x = r1 * W + Math.sin(el * (1 + r2 * 2) + i) * (snow ? 26 : 18);
        ctx.globalAlpha = fade * (snow ? .6 + r1 * .35 : .9);
        if (snow) { ctx.fillStyle = PROP_INK; ctx.beginPath(); ctx.arc(x, y, 2 + r2 * 3, 0, Math.PI * 2); ctx.fill(); continue; }
        ctx.save(); ctx.translate(x, y); ctx.rotate(el * (2 + r1 * 5) + i); ctx.scale(1, Math.cos(el * (3 + r3 * 4) + i));
        ctx.fillStyle = CONFETTI[i % CONFETTI.length]; ctx.fillRect(-8, -4, 16, 8); ctx.restore();
      }
    }
    ctx.restore();
  }

  // A cartoon mitten that rises from the bottom edge to wave or swat.
  function drawHand(now, col) {
    const p = (now - hand.t0) / hand.dur;
    if (p >= 1) { hand = null; return; }
    const aH = areaH(), ax = areaX(), s = Math.min(ax.w / 620, aH / 440), bottom = aH / s / 2;
    const rise = Math.min(1, p / .18, (1 - p) / .18);  // up, hold, down
    let x = 255, y = bottom + 120 - rise * (bottom - 40), rot = -.2;
    if (hand.kind === 'wave') rot += Math.sin((now - hand.t0) / 1000 * 13) * .45 * Math.min(1, rise * 2);
    if (hand.kind === 'swat') {
      const k = Math.max(0, Math.min(1, (p - .25) / .2)) * (1 - Math.max(0, Math.min(1, (p - .55) / .2)));
      x += (hand.tx - x) * k; y += (hand.ty - y) * k; rot = -.9 * k - .2;
    }
    ctx.save();
    ctx.setTransform(s * dpr, 0, 0, s * dpr, ax.cx * dpr, midY(aH) * dpr);
    ctx.translate(x, y); ctx.rotate(rot);
    ctx.shadowColor = col; ctx.shadowBlur = 14;
    ctx.fillStyle = col; ctx.globalAlpha = .25;
    rr(-38, -110, 76, 100, 34); ctx.fill();
    stroke(.95, 9); rr(-38, -110, 76, 100, 34); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(-44, -58, 14, 24, -.5, 0, Math.PI * 2); ctx.globalAlpha = .25; ctx.fill(); stroke(.95, 8); ctx.stroke();
    rr(-30, -14, 60, 26, 10); ctx.stroke();
    ctx.restore();
  }

  // ---------- floating clock ----------
  // The time as text pieces: the hours and minutes, an AM/PM label (12-hour only) and the seconds (optional).
  function clockParts(date = new Date()) {
    const h = date.getHours(), m = String(date.getMinutes()).padStart(2, '0');
    const twelve = clk.fmt === '12h';
    return {
      hm: `${twelve ? (h % 12 || 12) : String(h).padStart(2, '0')}:${m}`,
      ampm: twelve ? (h < 12 ? 'AM' : 'PM') : '',
      sec: clk.sec ? String(date.getSeconds()).padStart(2, '0') : '',
    };
  }
  // 0..1: how far the face is leaning out to peek around the clock (eases in, holds, eases out).
  function clockPeek(now) {
    if (clk.peekT0 < 0) return 0;
    const p = (now - clk.peekT0) / PEEK_MS;
    if (p >= 1) { clk.peekT0 = -1; return 0; }
    const k = Math.min(1, p / .22, (1 - p) / .22);
    return k * k * (3 - 2 * k);
  }
  function drawClock(now, t, col, alpha, peek) {
    if (alpha < .02) return;
    const { hm, ampm, sec } = clockParts();
    ctx.save();
    // floats: a slow drift, and it shuffles over a little when the face peeks around it
    const enter = 1 - clk.a;
    ctx.translate(Math.sin(t * .6) * 9 - clk.peekDir * peek * 30, -138 + Math.sin(t * 1.1) * 6 - enter * 36);
    ctx.scale(.88 + .12 * clk.a, .88 + .12 * clk.a);
    ctx.font = '700 120px system-ui,-apple-system,"Segoe UI",sans-serif';
    ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    const cell = ctx.measureText('0').width;           // fixed-width digits so the time doesn't wobble
    const cells = [...hm].map(c => (c === ':' ? cell * .5 : cell));
    const total = cells.reduce((a, b) => a + b, 0);
    const side = ampm || sec ? 14 + Math.max(ampm ? 62 : 0, sec ? 52 : 0) : 0;
    let x = -(total + side) / 2;
    ctx.shadowColor = col; ctx.shadowBlur = 30; ctx.fillStyle = col;
    [...hm].forEach((c, i) => {
      ctx.globalAlpha = alpha * (c === ':' && Math.floor(now / 1000) % 2 ? .35 : 1);
      ctx.fillText(c, x + cells[i] / 2, 0);
      x += cells[i];
    });
    ctx.textAlign = 'left'; ctx.shadowBlur = 20; ctx.globalAlpha = alpha * .8;
    if (ampm) { ctx.font = '700 36px system-ui,-apple-system,"Segoe UI",sans-serif'; ctx.fillText(ampm, x + 14, sec ? -26 : 4); }
    if (sec) { ctx.font = '700 44px system-ui,-apple-system,"Segoe UI",sans-serif'; ctx.fillText(sec, x + 14, ampm ? 26 : 4); }
    ctx.restore();
  }

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    updateSeq(now);
    const e = EXPR[effective()] || POSES[effective()] || {}, k = 1 - Math.exp(-dt * (e.slow ? 3.5 : 9));
    for (const key of NUM) cur[key] += (tgt[key] - cur[key]) * k;
    for (let i = 0; i < 3; i++) cur.col[i] += (tgt.col[i] - cur.col[i]) * k;
    const t = now / 1000;
    if (fly.on) {
      const ft = (now - fly.t0) / 1000;
      fly.x = 210 * Math.sin(ft * 1.7) + 50 * Math.sin(ft * 6.3); fly.y = -60 + 90 * Math.sin(ft * 2.6) + 30 * Math.cos(ft * 7.1);
      tgx = Math.max(-1, Math.min(1, fly.x / 230)); tgy = Math.max(-1, Math.min(1, (fly.y + 20) / 140));
    }
    else if (e.gaze) { tgx = e.gaze[0] + Math.sin(t * .7) * .06; tgy = e.gaze[1] + Math.cos(t * .9) * .05; }
    else if (now - lastPtr < 2500) { tgx = pX; tgy = pY; }
    else if (clk.peekT0 >= 0) {
      // peeking around the clock: a look back at it first, then straight out at whoever's there
      if (now - clk.peekT0 < PEEK_MS * .38) { tgx = -clk.peekDir * .5; tgy = -.9; } else { tgx = clk.peekDir * .25; tgy = .05; }
    }
    else if (now >= nextSacc) {
      if (clk.a > .5 && Math.random() < .25) { tgx = (Math.random() * 2 - 1) * .4; tgy = -.9; } // a glance up at the clock
      else if (Math.random() < .35) { tgx = 0; tgy = 0; } else { tgx = (Math.random() * 2 - 1) * .6; tgy = (Math.random() * 2 - 1) * .4; }
      nextSacc = now + (e.slow ? 3000 : 900) + Math.random() * (e.slow ? 3000 : 2800);
    }
    const gk = 1 - Math.exp(-dt * (e.slow ? 5 : 16)); gx += (tgx - gx) * gk; gy += (tgy - gy) * gk;
    const level = speakOn && mouthSource ? mouthSource() : null;
    if (mouthHold !== null) mouthTgt = mouthHold;
    else if (level !== null && level !== undefined) mouthTgt = Math.min(1, Math.max(0, level));
    else if (speakOn && now >= nextMouth) { mouthTgt = Math.random() < .18 ? 0 : .25 + Math.random() * .75; nextMouth = now + 70 + Math.random() * 90; }
    if (!speakOn && mouthHold === null) mouthTgt = 0;
    mouth += (mouthTgt - mouth) * (1 - Math.exp(-dt * (mouthHold !== null ? 6 : 22)));
    mouthVis += ((speakOn || mouthHold !== null ? 1 : 0) - mouthVis) * (1 - Math.exp(-dt * 8));
    const pk = 1 - Math.exp(-dt * 6);
    for (const p of PROPS) propA[p] += ((propOn[p] ? 1 : 0) - propA[p]) * pk;
    if (bubble.icon) bubble.shown = bubble.icon;
    bubble.a += ((bubble.icon ? 1 : 0) - bubble.a) * pk;
    fly.a += ((fly.on ? 1 : 0) - fly.a) * pk;
    if (skyKind) skyShown = skyKind;
    // A new outfit waits for the old one to fade out, so hats never overlap.
    if (outfitShown !== outfitName && outfitA < .03) outfitShown = outfitName;
    outfitA += ((outfitName && outfitShown === outfitName ? 1 : 0) - outfitA) * pk;
    for (let i = bursts.length - 1; i >= 0; i--) { bursts[i].t0 ??= now; if (now - bursts[i].t0 > bursts[i].dur) bursts.splice(i, 1); } // starts on its first frame
    skyA += ((skyKind ? 1 : 0) - skyA) * (1 - Math.exp(-dt * 1.5));
    if (sign.text) sign.shown = sign.text;
    sign.a += ((sign.text ? 1 : 0) - sign.a) * pk;
    clk.a += ((clk.on ? 1 : 0) - clk.a) * (1 - Math.exp(-dt * 3.5));
    if (clk.on && clk.peekT0 < 0 && now >= clk.nextPeek) {
      // peek only when the face is free: not talking, posing, chasing a fly or being touched
      if (!speakOn && !poseName && !fly.on && !hand && now - lastPtr > 2500) {
        clk.peekT0 = now; clk.peekDir = Math.random() < .5 ? -1 : 1; clk.nextPeek = now + 9000 + Math.random() * 9000;
      } else clk.nextPeek = now + 1500;
    }
    drop += (dropTgt - drop) * (1 - Math.exp(-dt * 7));
    if (e.mark) markName = e.mark;
    markA += ((e.mark ? 1 : 0) - markA) * (1 - Math.exp(-dt * 6));
    draw(now);
    requestAnimationFrame(frame);
  }

  // pointer: eyes follow, tap = poke
  function pointerAt(ev) {
    const a = areaH(), ax = areaX();
    pX = Math.max(-1, Math.min(1, (ev.clientX - ax.cx) / (ax.w / 2)));
    pY = Math.max(-1, Math.min(1, (ev.clientY - midY(a)) / (a / 2)));
    lastPtr = performance.now();
  }
  function poke() {
    const grumpy = base === 'sleepy' || poseName === 'asleep' || poseName === 'doze';
    play([{ name: 'surprised', dur: .35 }, { name: grumpy ? 'grumpy' : 'happy', dur: 1.4 }]);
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

    // ---- building blocks for behaviours (see personality.js) ----
    setBase,                                   // change the mood without cutting a play() short
    pose,                                      // pose('yawn') on top of the mood; pose(null) clears
    get posed() { return poseName; },
    prop: (name, on = true) => { if (name in propOn) propOn[name] = !!on; },   // PROPS
    clearProps: () => { for (const p of PROPS) propOn[p] = false; },
    flipPage: () => { flipT = performance.now(); },
    gesture: (kind, ms) => {                   // 'wave' | 'swat'; returns its length in ms
      const dur = ms || (kind === 'swat' ? 1300 : 2000);
      hand = { kind, t0: performance.now(), dur, tx: fly.x, ty: fly.y };
      return dur;
    },
    think: icon => { bubble.icon = ICONS.includes(icon) ? icon : null; }, // thought bubble; null hides
    fly: on => { if (on && !fly.on) fly.t0 = performance.now(); fly.on = !!on; },
    gum: () => { gum = { t0: performance.now() }; return 2600; },
    fx: (name, ms) => { fxList.push({ name, t0: performance.now(), dur: ms || { hiccup: 260, sneeze: 900, nod: 900, shake: 900, jolt: 380, shiver: 1500, spin: 1200, flip: 1000 }[name] || 600 }); },
    wink: () => { winkT = performance.now(); },
    holdBlink: on => { holdBlink = !!on; },
    mouthOpen: v => { mouthHold = v === null || v === undefined ? null : Math.max(0, Math.min(1, v)); },
    hide: amount => { dropTgt = Math.max(0, Math.min(1, amount)); },
    sky: kind => { skyKind = SKIES.includes(kind) ? kind : null; }, // rain or snow falling; not cleared by reset()
    outfit: name => { outfitName = OUTFITS.includes(name) ? name : null; }, // a holiday hat that stays on; not cleared by reset()
    get wearing() { return outfitName; },  // the outfit on now (or null)
    burst: (kind, ms = 5000) => { if (BURSTS.includes(kind)) bursts.push({ kind, t0: null, dur: ms }); }, // confetti or snow; not cleared by reset()
    sign: text => { sign.text = text ? String(text).slice(0, 80) : null; }, // banner above the face; not cleared by reset()
    // A clock floating above the face in the eye colour; the face peeks around it. Not cleared by reset().
    //   clock(true, { format: '24h', seconds: true }) shows it, clock(false) puts it away.
    clock: (on, { format, seconds } = {}) => {
      if (format === '12h' || format === '24h') clk.fmt = format;
      if (typeof seconds === 'boolean') clk.sec = seconds;
      if (on && !clk.on) clk.nextPeek = performance.now() + 3500;
      clk.on = !!on;
    },
    get clockOn() { return clk.on; },
    get clockOptions() { return { format: clk.fmt, seconds: clk.sec }; },
    // Put everything a behaviour may have changed back to normal (mood untouched).
    reset: () => {
      poseName = null; retarget();
      for (const p of PROPS) propOn[p] = false;
      bubble.icon = null; fly.on = false; gum = null; hand = null; flipT = -1;
      holdBlink = false; mouthHold = null; dropTgt = 0; fxList.length = 0;
    },
  };
}

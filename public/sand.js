// Falling sand: a grid of cells, each empty, a wall, or holding one grain. Every frame each grain
// tries to move with gravity, and slides off diagonally when something is in the way, so piles form
// at a natural slope. Gravity can point any way (tilting the phone), and grains speed up as they fall.
//
// Kept free of the DOM so it can be tested; sandview.js draws it and feeds it tilt and touch.

// Grain size in screen points. Fine still shows each grain on a phone; chunky still flows.
export const GRAIN_SIZES = { fine: 4, medium: 6, chunky: 9 };
export const DEFAULT_GRAIN = 'medium';
export const grainPx = name => GRAIN_SIZES[name] || GRAIN_SIZES[DEFAULT_GRAIN];

const DIRS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]]; // 45° apart, screen y down
const ACCEL = 0.35, MAX_SPEED = 7; // cells per frame, gained per frame / at most
const REST_G = 0.2; // gravity weaker than this (a phone lying flat) and nothing moves

export function createSand(cols, rows, { random = Math.random } = {}) {
  const n = cols * rows;
  const cell = new Int32Array(n).fill(-1); // grain index in each cell, or -1
  const wall = new Uint8Array(n);
  const gx = new Int16Array(n), gy = new Int16Array(n), shade = new Uint8Array(n);
  const speed = new Float32Array(n), carry = new Float32Array(n);
  let count = 0;
  // A gate across a row: grains may only cross it downward while budget lasts (the hourglass neck).
  const gate = { row: -1, budget: Infinity, passed: 0 };

  const inside = (x, y) => x >= 0 && y >= 0 && x < cols && y < rows;
  const free = (x, y) => inside(x, y) && !wall[y * cols + x] && cell[y * cols + x] < 0;

  function add(x, y, s = 0) {
    if (!free(x, y) || count >= n) return false;
    const i = count++;
    gx[i] = x; gy[i] = y; shade[i] = s; speed[i] = 0; carry[i] = 0;
    cell[y * cols + x] = i;
    return true;
  }
  function moveTo(i, x, y) {
    cell[gy[i] * cols + gx[i]] = -1;
    gx[i] = x; gy[i] = y;
    cell[y * cols + x] = i;
  }
  // Would this move cross the gate, and is it allowed to?
  function gateOk(fromY, toY) {
    if (gate.row < 0 || !(fromY < gate.row && toY >= gate.row)) return true;
    if (gate.budget <= 0) return false;
    gate.budget--; gate.passed++;
    return true;
  }
  function tryMove(i, d) {
    const [dx, dy] = DIRS[(d + 8) % 8];
    const x = gx[i] + dx, y = gy[i] + dy;
    if (!free(x, y)) return false;
    // a diagonal slip needs one of the two side cells open, so grains can't squeeze between corners
    if (dx && dy && !free(gx[i] + dx, gy[i]) && !free(gx[i], gy[i] + dy)) return false;
    if (!gateOk(gy[i], y)) return false;
    moveTo(i, x, y);
    return true;
  }

  let order = new Uint32Array(0), keys = new Float32Array(0);
  // One frame. g is gravity on the screen (x right, y down); its size is how hard it pulls (1 = flat out).
  function step(g = { x: 0, y: 1 }) {
    const m = Math.hypot(g.x, g.y);
    if (m < REST_G || !count) return 0;
    const ux = g.x / m, uy = g.y / m, pull = Math.min(1, m);
    // farthest along gravity first, so a falling column doesn't block itself
    if (order.length < count) { order = new Uint32Array(n); keys = new Float32Array(n); }
    for (let i = 0; i < count; i++) { order[i] = i; keys[i] = -(gx[i] * ux + gy[i] * uy); }
    const ord = order.subarray(0, count).sort((a, b) => keys[a] - keys[b]);
    // gravity between two of the eight directions: each grain picks one, weighted by the angle
    const k = Math.atan2(uy, ux) / (Math.PI / 4), k0 = Math.floor(k), frac = k - k0;
    let moved = 0;
    for (const i of ord) {
      speed[i] = Math.min(MAX_SPEED, speed[i] + ACCEL * pull);
      carry[i] += speed[i];
      let steps = Math.floor(carry[i]);
      carry[i] -= steps;
      if (!steps) continue;
      let went = false;
      while (steps-- > 0) {
        const d = random() < frac ? k0 + 1 : k0;
        if (tryMove(i, d)) { went = true; continue; }
        const side = random() < .5 ? 1 : -1; // blocked: slide off to one side or the other
        if (tryMove(i, d + side) || tryMove(i, d - side)) { speed[i] *= .7; went = true; continue; }
        speed[i] = 0; carry[i] = 0;
        break;
      }
      if (went) moved++;
    }
    return moved;
  }

  // A finger dragging through the sand: grains near it are shoved along the drag, as far as there's room.
  function push(cx, cy, dx, dy, r = 3) {
    const m = Math.hypot(dx, dy);
    if (m < .01) return 0;
    const d = ((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8, [sx, sy] = DIRS[d];
    const near = [];
    for (let i = 0; i < count; i++) if ((gx[i] - cx) ** 2 + (gy[i] - cy) ** 2 <= r * r) near.push(i);
    near.sort((a, b) => (gx[b] * sx + gy[b] * sy) - (gx[a] * sx + gy[a] * sy)); // the leading edge moves first
    const dist = Math.max(1, Math.min(r * 2, Math.round(m)));
    let moved = 0;
    for (const i of near) {
      let went = 0;
      for (let s = 0; s < dist; s++) {
        // straight ahead if there's room, else bulge out to the sides like sand in front of a finger
        const side = random() < .5 ? 1 : -1;
        const to = [d, d + side, d - side, d + 2 * side, d - 2 * side].map(k => DIRS[(k + 8) % 8]).find(([ex, ey]) => free(gx[i] + ex, gy[i] + ey));
        if (!to) break;
        moveTo(i, gx[i] + to[0], gy[i] + to[1]); went++;
      }
      if (went) { speed[i] = 0; carry[i] = 0; moved++; }
    }
    return moved;
  }

  // A tap: grains near it jump away from the finger (mostly against gravity), then fall back.
  function splash(cx, cy, r = 5, g = { x: 0, y: 1 }) {
    const m = Math.hypot(g.x, g.y) || 1, ux = -g.x / m, uy = -g.y / m; // "up"
    let moved = 0;
    for (let i = 0; i < count; i++) {
      const ox = gx[i] - cx, oy = gy[i] - cy, d = Math.hypot(ox, oy);
      if (d > r) continue;
      const lift = Math.round((r - d) * (.6 + random() * .8));
      const vx = (d ? ox / d : 0) * .6 + ux, vy = (d ? oy / d : 0) * .6 + uy, vm = Math.hypot(vx, vy) || 1;
      let x = gx[i], y = gy[i];
      for (let s = 1; s <= lift; s++) {
        const nx = Math.round(gx[i] + vx / vm * s), ny = Math.round(gy[i] + vy / vm * s);
        if (!free(nx, ny)) break;
        x = nx; y = ny;
      }
      if (x !== gx[i] || y !== gy[i]) { moveTo(i, x, y); speed[i] = 0; carry[i] = 0; moved++; }
    }
    return moved;
  }

  return {
    cols, rows, gate,
    get count() { return count; },
    add, step, push, splash, free,
    setWall: (x, y, on = true) => { if (inside(x, y)) wall[y * cols + x] = on ? 1 : 0; },
    isWall: (x, y) => !inside(x, y) || !!wall[y * cols + x],
    // every grain: fn(x, y, shade)
    each(fn) { for (let i = 0; i < count; i++) fn(gx[i], gy[i], shade[i]); },
    countWhere(fn) { let c = 0; for (let i = 0; i < count; i++) if (fn(gx[i], gy[i])) c++; return c; },
  };
}

// ---------- the hourglass ----------
// Glass inside a cols x rows grid: two bulbs joined by a narrow neck. Returns the glass's walls and
// where things are, for laying out grains and the timer.
export function hourglassShape(cols, rows) {
  const W = Math.max(9, Math.min(cols - 2, Math.round(rows * .62))), H = Math.max(15, rows - 2);
  const top = Math.floor((rows - H) / 2), bottom = top + H - 1, mid = Math.floor((top + bottom) / 2);
  const cx = cols / 2, neck = W >= 40 ? 1.5 : 1; // half the neck's width, in cells
  const half = (bottom - top) / 2;
  const halfWidth = y => {
    const t = Math.min(1, Math.abs(y - mid) / half);
    return neck + (W / 2 - neck) * (1 - (1 - t) ** 2.2); // narrow at the neck, rounding out into bulbs
  };
  const isGlass = (x, y) => y > top && y < bottom && Math.abs(x + .5 - cx) <= halfWidth(y);
  return { cols, rows, top, bottom, mid, cx, W, halfWidth, isGlass };
}

// Fill a sand grid with an hourglass: walls outside the glass, total grains split between the bulbs
// by how much time is left (1 = all in the top). The gate sits just below the neck.
export function setUpHourglass(sand, shape, { fill = .62, left = 1, shades = 6, random = Math.random } = {}) {
  const { cols, rows, mid, isGlass } = shape;
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) sand.setWall(x, y, !isGlass(x, y));
  const topCells = [], bottomCells = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    if (!isGlass(x, y)) continue;
    if (y < mid) topCells.push([x, y]); else if (y > mid) bottomCells.push([x, y]);
  }
  const total = Math.max(1, Math.round(Math.min(topCells.length, bottomCells.length) * fill));
  const upTop = Math.round(total * Math.max(0, Math.min(1, left)));
  topCells.sort((a, b) => b[1] - a[1]);    // settled: the top bulb fills from the neck upward
  bottomCells.sort((a, b) => b[1] - a[1]); // and the bottom one from its floor upward
  for (let i = 0; i < upTop; i++) sand.add(topCells[i][0], topCells[i][1], Math.floor(random() * shades));
  for (let i = 0; i < total - upTop; i++) sand.add(bottomCells[i][0], bottomCells[i][1], Math.floor(random() * shades));
  sand.gate.row = mid + 1; sand.gate.budget = 0; sand.gate.passed = total - upTop;
  return { total };
}

// How many grains should have passed the neck by now, so the top empties exactly as time runs out.
export function grainsDue(total, startAt, endAt, now) {
  if (endAt <= startAt) return total;
  return Math.max(0, Math.min(total, Math.floor(total * (now - startAt) / (endAt - startAt))));
}

// ---------- tilt ----------
// Gravity on the screen from a devicemotion reading (accelerationIncludingGravity), as a vector with
// size about 1 when the phone stands upright and near 0 when it lies flat. flip: -1 on iPhones,
// which report the axes the other way round; angle: the screen's rotation (0, 90, 180, 270).
export function screenGravity({ x, y }, { flip = 1, angle = 0 } = {}) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  x *= flip; y *= flip;
  const a = ((Math.round(angle / 90) * 90) % 360 + 360) % 360;
  const [sx, sy] = a === 90 ? [-y, x] : a === 180 ? [-x, -y] : a === 270 ? [y, -x] : [x, y];
  return { x: -sx / 9.81, y: sy / 9.81 }; // the reading is the push back up, so gravity is the other way
}

// Layered colours for the toy: bands poured one after another, so tilting mixes visible stripes.
export const TOY_COLORS = ['#ffd27a', '#ff9f6b', '#ff6f91', '#c98bff', '#6fb8ff', '#5ef2c4'];

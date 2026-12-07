// senses.js — Pip feels what the phone feels: picked up, set down, shaken, tilted, plugged in,
// low on battery, lights out. No hardware and no Claude calls: it's the phone's own sensors, and
// everything is worked out on the device. The detectors are plain functions (easy to test);
// createSenses() hooks them up to the browser's sensor events.
//
//   const senses = createSenses({ emit: (kind, value) => ... });
//   await senses.start({ ask: true });   // ask: true from a tap, so iPhones can show their motion prompt
//   senses.stop();
//
// Events: 'pickup', 'putdown' (value: ms held), 'shake', 'tilt' (value -1..1: which way is downhill,
// -1 left, 1 right), 'plugged', 'unplugged', 'low', 'critical', 'full', 'dark', 'light'.

const G = 9.81;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ---------- motion ----------
// Feed it accelerometer samples (m/s² including gravity). It watches for a phone that sat still
// for a while and then moved (picked up), hard jolts close together (a shake), a long calm after
// being held (set down) and the screen leaning one way (tilt).
export function createMotionDetector({ emit = () => {} } = {}) {
  let calmSince = null, awaySince = null, rest = null, held = false, heldAt = 0, heldBase = null;
  let peaks = [], lastPeak = -1e9, prev = null, lastTilt = -1e9;
  const last = {};
  const cool = (kind, ms, t) => { if (t - (last[kind] ?? -1e9) < ms) return false; last[kind] = t; return true; };

  // sample: { t (ms), x, y, z }. opts.flip: -1 on iPhones, which report the axes the other way round.
  // opts.angle: screen rotation in degrees (0, 90, 180, 270) so "left" means left on the screen.
  function feed({ t, x, y, z }, { flip = 1, angle = 0 } = {}) {
    if (![t, x, y, z].every(Number.isFinite)) return;
    x *= flip; y *= flip; z *= flip;
    const a = ((Math.round(angle / 90) * 90) % 360 + 360) % 360;
    const [sx, sy] = a === 90 ? [-y, x] : a === 180 ? [-x, -y] : a === 270 ? [y, -x] : [x, y];
    const now = { x, y, z, sx, sy };
    const dev = Math.abs(Math.hypot(x, y, z) - G);
    const jitter = prev ? Math.hypot(x - prev.x, y - prev.y, z - prev.z) : 0;
    prev = now;

    // shake: four hard jolts within a second and a bit
    if (dev > 8 && t - lastPeak > 110) { lastPeak = t; peaks.push(t); }
    peaks = peaks.filter(p => t - p < 1200);
    if (peaks.length >= 4 && cool('shake', 5000, t)) {
      peaks = [];
      if (!held) { held = true; heldAt = t; }
      heldBase = now;
      emit('shake');
    }

    // calm: not accelerating and not changing. Still for a few seconds makes it the resting orientation.
    const calm = dev < .7 && jitter < .6;
    if (calm) calmSince ??= t; else calmSince = null;
    const calmFor = calmSince === null ? 0 : t - calmSince;
    if (!held && calmFor >= 3000) rest = now;

    // picked up: it was resting, and now it has turned a good way or is being moved about
    const turned = rest ? Math.acos(clamp((x * rest.x + y * rest.y + z * rest.z) / ((Math.hypot(x, y, z) * Math.hypot(rest.x, rest.y, rest.z)) || 1), -1, 1)) * 180 / Math.PI : 0;
    if (rest && (turned > 20 || dev > 2)) awaySince ??= t; else awaySince = null;
    if (!held && rest && awaySince !== null && t - awaySince >= (turned > 20 ? 300 : 500) && peaks.length < 2 && cool('pickup', 15000, t)) {
      held = true; heldAt = t; heldBase = now; emit('pickup');
    }
    // set down: held, and now still for two seconds
    if (held && calmFor >= 2000) { held = false; awaySince = null; rest = now; emit('putdown', t - heldAt); }

    // tilt: which way is downhill, measured from where it rests (or from where it was picked up)
    const base = held ? heldBase : rest;
    if (base && dev < 3 && t - lastTilt > 200) {
      const slide = clamp(-(sx - base.sx) / G * 3, -1, 1);
      if (Math.abs(slide) > .25) { lastTilt = t; emit('tilt', slide); }
    }
  }
  return { feed, get held() { return held; } };
}

// ---------- battery ----------
// update({ level: 0..1, charging }) on every change. The first reading only sets the baseline.
export function createBatteryWatcher({ emit = () => {} } = {}) {
  let charging = null, lowArmed = true, critArmed = true, fullSent = false;
  return function update({ level, charging: c }) {
    if (typeof level !== 'number' || typeof c !== 'boolean') return;
    if (charging === null) {
      charging = c; lowArmed = level > .2; critArmed = level > .08; fullSent = c && level >= 1;
      return;
    }
    if (c !== charging) { charging = c; emit(c ? 'plugged' : 'unplugged'); if (!c) fullSent = false; }
    if (c || level > .3) lowArmed = true;
    if (c || level > .15) critArmed = true;
    if (!c && level <= .08 && critArmed) { critArmed = false; lowArmed = false; emit('critical'); }
    else if (!c && level <= .2 && lowArmed) { lowArmed = false; emit('low'); }
    if (c && level >= 1 && !fullSent) { fullSent = true; emit('full'); }
  };
}

// ---------- light ----------
// update(lux, t): 'dark' once the room has been dark for eight seconds, 'light' when it comes back.
export function createLightWatcher({ emit = () => {} } = {}) {
  let darkSince = null, isDark = false;
  return function update(lux, t) {
    if (!Number.isFinite(lux) || !Number.isFinite(t)) return;
    if (lux < 8) {
      darkSince ??= t;
      if (!isDark && t - darkSince >= 8000) { isDark = true; emit('dark'); }
    } else {
      darkSince = null;
      if (isDark && lux > 40) { isDark = false; emit('light'); }
    }
  };
}

// ---------- the browser side ----------
const isIOS = () => typeof navigator !== 'undefined' &&
  (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
export const needsMotionPermission = () => typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function';
export const sensesSupported = () => typeof window !== 'undefined' &&
  (typeof DeviceMotionEvent !== 'undefined' || 'getBattery' in navigator || 'AmbientLightSensor' in window);

export function createSenses({ emit = () => {} } = {}) {
  let cleanups = [], running = false;
  const status = { motion: false, battery: false, light: false, needsTap: false, denied: false };

  async function start({ ask = false } = {}) {
    if (running) return status;
    running = true; cleanups = [];
    // motion: iPhones only share it after a tap-and-allow, so wait for a tap (ask: true)
    if (typeof DeviceMotionEvent !== 'undefined') {
      let ok = true;
      if (needsMotionPermission()) {
        if (!ask) { status.needsTap = true; ok = false; }
        else {
          try { ok = (await DeviceMotionEvent.requestPermission()) === 'granted'; } catch { ok = false; }
          status.needsTap = false; status.denied = !ok;
        }
      }
      if (ok) {
        const det = createMotionDetector({ emit });
        const onMotion = ev => {
          const g = ev.accelerationIncludingGravity;
          if (!g || g.x === null || g.y === null || g.z === null) return; // no sensor (most laptops)
          const angle = (typeof screen !== 'undefined' && screen.orientation?.angle) ?? window.orientation ?? 0;
          det.feed({ t: performance.now(), x: g.x, y: g.y, z: g.z }, { flip: isIOS() ? -1 : 1, angle });
        };
        addEventListener('devicemotion', onMotion);
        cleanups.push(() => removeEventListener('devicemotion', onMotion));
        status.motion = true;
      }
    }
    // battery (Chrome and Android; Safari doesn't share it)
    if (typeof navigator !== 'undefined' && navigator.getBattery) {
      try {
        const b = await navigator.getBattery();
        const watch = createBatteryWatcher({ emit });
        const push = () => watch({ level: b.level, charging: b.charging });
        push();
        for (const n of ['chargingchange', 'levelchange']) { b.addEventListener(n, push); cleanups.push(() => b.removeEventListener(n, push)); }
        status.battery = true;
      } catch { /* not allowed here */ }
    }
    // room light (only a few Android browsers, and only with the sensor switched on)
    if (typeof window !== 'undefined' && 'AmbientLightSensor' in window) {
      try {
        const s = new window.AmbientLightSensor({ frequency: 2 }), watch = createLightWatcher({ emit });
        s.addEventListener('reading', () => watch(s.illuminance, performance.now()));
        s.addEventListener('error', () => {});
        s.start(); cleanups.push(() => { try { s.stop(); } catch { /* already stopped */ } });
        status.light = true;
      } catch { /* blocked by permissions policy or the browser */ }
    }
    return status;
  }
  function stop() {
    for (const c of cleanups) { try { c(); } catch { /* fine */ } }
    cleanups = []; running = false;
    Object.assign(status, { motion: false, battery: false, light: false });
  }
  return { start, stop, status, get running() { return running; } };
}

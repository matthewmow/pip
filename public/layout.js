// Layout rules that depend on how the phone is held, kept free of the DOM so they can be tested.
//
// Landscape on a phone is a desk display. Most of the time nothing needs the typing row, so it
// tucks away and the face gets the whole height. Portrait never changes.

export const TUCK_AFTER_MS = 8000; // idle time before the typing row goes

// Should the typing row (and the buttons along the top) be tucked away right now?
export function barTucked({ landscape, now, lastTouch, busy, listening, ringing, playing, panelOpen, typing }) {
  if (!landscape) return false;
  if (busy || listening || ringing || playing || panelOpen || typing) return false;
  return now - lastTouch >= TUCK_AFTER_MS;
}

// Ease a value toward its target by real elapsed time, so the face's room grows and shrinks smoothly
// however often it's asked (it's read several times a frame) and at any frame rate.
export function easeToward(cur, target, dtMs, tauMs = 140) {
  return cur + (target - cur) * (1 - Math.exp(-Math.max(0, dtMs) / tauMs));
}

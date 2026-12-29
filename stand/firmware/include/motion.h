// Where each servo should be right now. No Arduino code in here, so it can be tested on a computer
// (see test/motion_test.cpp).
#pragma once
#include <math.h>
#include <stddef.h>
#include <stdint.h>

struct Limits { float pan, up, down, degPerSec; };
struct Frame { float pan, tilt; uint32_t ms; };

class Motion {
 public:
  static constexpr size_t MAX_FRAMES = 24;
  float pan = 0, tilt = 0;

  explicit Motion(Limits l) : lim(l) {}

  // Start a new list of moves from wherever the head is now, dropping any that were left.
  void start(const Frame* frames, size_t n, uint32_t now) {
    count = 0; at = 0;
    for (size_t i = 0; i < n && i < MAX_FRAMES; i++) {
      if (!isfinite(frames[i].pan) || !isfinite(frames[i].tilt)) continue;
      queue[count++] = frames[i];
    }
    if (count) begin(now);
  }

  // Call often. Returns true while it's moving.
  bool update(uint32_t now) {
    while (at < count) {
      const uint32_t gone = now - t0;
      if (gone < dur) {
        const float k = 0.5f - 0.5f * cosf((float)M_PI * gone / dur); // ease in and out
        pan = p0 + (p1 - p0) * k; tilt = q0 + (q1 - q0) * k;
        return true;
      }
      pan = p1; tilt = q1;
      if (++at < count) begin(t0 + dur);
    }
    return false;
  }

 private:
  Limits lim;
  Frame queue[MAX_FRAMES];
  size_t count = 0, at = 0;
  uint32_t t0 = 0, dur = 1;
  float p0 = 0, q0 = 0, p1 = 0, q1 = 0;

  static float clamp(float v, float lo, float hi) { return v < lo ? lo : v > hi ? hi : v; }

  void begin(uint32_t now) {
    const Frame& f = queue[at];
    p0 = pan; q0 = tilt; t0 = now;
    p1 = clamp(f.pan, -lim.pan, lim.pan); q1 = clamp(f.tilt, -lim.down, lim.up);
    // The easing peaks at pi/2 times the average speed; take longer rather than go too fast.
    const float far = fmaxf(fabsf(p1 - p0), fabsf(q1 - q0));
    const uint32_t least = (uint32_t)ceilf(far * (float)M_PI / 2 / lim.degPerSec * 1000);
    dur = f.ms > least ? f.ms : least;
    if (dur < 1) dur = 1;
  }
};

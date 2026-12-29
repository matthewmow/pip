// g++ -std=c++17 -I../include motion_test.cpp -o /tmp/motion_test && /tmp/motion_test
#include <cassert>
#include <cmath>
#include <cstdio>
#include "motion.h"

static bool near(float a, float b) { return std::fabs(a - b) < 0.01f; }

int main() {
  const Limits lim{35, 12, 15, 60};
  { // reaches the target, eased, never faster than the limit
    Motion m(lim); Frame f[] = {{500, 500, 1}}; m.start(f, 1, 1000);
    float prev = 0, fastest = 0; uint32_t t = 1000;
    while (m.update(t)) { fastest = std::fmax(fastest, (m.pan - prev) * 100); prev = m.pan; t += 10; }
    assert(near(m.pan, 35) && near(m.tilt, 12)); assert(fastest <= 61); assert(t - 1000 > 900);
  }
  { // frames play in order, each to its own time
    Motion m(lim); Frame f[] = {{5, 0, 1000}, {0, -5, 1000}}; m.start(f, 2, 0);
    m.update(1000); assert(near(m.pan, 5) && near(m.tilt, 0));
    m.update(1500); assert(near(m.pan, 2.5f) && near(m.tilt, -2.5f));
    assert(!m.update(2000)); assert(near(m.pan, 0) && near(m.tilt, -5));
  }
  { // a new move starts from where the head is, with no jump, even as millis() wraps
    Motion m(lim); const uint32_t t = 0xFFFFFF00u; Frame a[] = {{20, 0, 1000}}, b[] = {{0, 0, 1000}};
    m.start(a, 1, t); m.update(t + 500); const float mid = m.pan; assert(near(mid, 10));
    m.start(b, 1, t + 500); m.update(t + 500); assert(near(m.pan, mid));
    m.update(t + 1500); assert(near(m.pan, 0));
  }
  { // nonsense is skipped
    Motion m(lim); Frame f[] = {{NAN, 0, 100}}; m.start(f, 1, 0); assert(!m.update(50)); assert(m.pan == 0);
  }
  puts("motion: ok");
}

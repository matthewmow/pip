// Copy this file to config.h (same folder) and fill it in. config.h is git-ignored: it holds passwords.
#pragma once

// Wi-Fi networks to try; the strongest one found is used. Add or remove lines as needed.
// 2.4 GHz only. Networks with a sign-in page won't work: register the stand's MAC address
// (printed on the serial monitor at start-up) with IT instead.
#define WIFI_NETWORKS        \
  { "work-iot", "password" }, \
  { "home", "password" }

// The pip-stand Worker's address, without https://, and the key you chose for it.
#define STAND_HOST "pip-stand.YOUR-ACCOUNT.workers.dev"
#define STAND_KEY "the-same-long-random-key"

// Signal pins to the two servos.
#define PAN_PIN 4
#define TILT_PIN 5

// Fix-ups once it's built. Trim (degrees) makes "centre" face straight ahead and level.
// Flip an INVERT if that motor goes the wrong way: pan + is the phone turning to ITS left
// (your right as you face it), tilt + is looking up.
#define PAN_TRIM 0
#define TILT_TRIM 0
#define PAN_INVERT false
#define TILT_INVERT false

// How far each servo turns in total, from its listing: 180 for most, 270 for some pan servos.
// If the head turns half as far again as it should, this is why.
#define PAN_RANGE 180
#define TILT_RANGE 180

// How far it may go from centre, and how fast. Gentle on purpose: the phone is held by magnets.
#define PAN_LIMIT 35
#define TILT_UP_LIMIT 12
#define TILT_DOWN_LIMIT 15
#define MAX_DEG_PER_SEC 60

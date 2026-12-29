# Pip's stand

A pan-tilt stand that gives Pip a body: put the phone on it sideways and Pip nods, looks around and dances. Lift the phone off and turn it upright, and the stand goes back to centre and stops.

```
phone (public/stand.js) ── wss ──► pip-stand Worker (stand/worker) ◄── wss ── ESP32 (stand/firmware) ──► two servos
```

Both ends connect out to Cloudflare, so the phone and the stand don't need to be on the same Wi-Fi, or able to see each other. The phone can stay on cellular.

**Not tried on real hardware yet.** The code compiles for the ESP32-S3 and the phone, switchboard and a pretend stand work together on a computer. Angles, speed and how well the magnets hold need testing on the real thing.

## Parts

| Part | Notes |
|---|---|
| ESP32-S3-DevKitC-1 (N8R8) | Any ESP32-S3-DevKitC-1 works |
| Metal pan-tilt kit with two standard-size servos (MG996R, or a 20-25 kg kit such as Yahboom's 2-DOF) | The mini kits with SG90 or MG90S servos are too light for a phone. They must be ordinary PWM servos that run on 5 V. If one turns 270°, set its `RANGE` in `config.h` |
| 5 V supply for the servos, 5 A or more | Never power the servos from the ESP32 |
| 1000 µF capacitor, 10 V or more | Across the servo supply, stripe to minus |
| MagSafe mount with a 1/4"-20 thread that holds the phone sideways, such as the [Ulanzi MagLock](https://www.ulanzi.com/products/maglock-cold-shoe-phone-mount) | Use the phone bare or in a MagSafe case. Set the arm as low as it goes: a tall arm wobbles more, and its hinge relies on friction |
| 1/4"-20 bolt, jumper wires, USB data cable | The bracket may need a hole drilled out for the bolt |
| A heavy or clamped base | Stops it tipping when the phone turns |

## Wiring

| From | To |
|---|---|
| Servo supply + | Both servos' red wires |
| Servo supply − | Both servos' brown wires **and** an ESP32 GND pin |
| ESP32 GPIO 4 | Pan servo's signal wire (orange) |
| ESP32 GPIO 5 | Tilt servo's signal wire (orange) |

The ESP32 gets its own power over USB.

## Set it up

On Windows use `npx.cmd` instead of `npx`. Run these from the repo folder.

1. **Make a key.** Any long random password (30 or more letters and numbers). The same one goes in three places below.
2. **Deploy the switchboard.** Note the address it prints, like `pip-stand.<account>.workers.dev`.
   ```
   npx wrangler deploy --config stand/worker/wrangler.jsonc
   npx wrangler secret put STAND_KEY --config stand/worker/wrangler.jsonc
   ```
3. **Tell Pip about it.** `STAND_HOST` is that address, without `https://`.
   ```
   npx wrangler secret put STAND_HOST
   npx wrangler secret put STAND_KEY
   ```
4. **Flash the ESP32.** Open `stand/firmware` in VS Code with the pioarduino extension. Copy `include/config.example.h` to `include/config.h`, fill in Wi-Fi, address and key, then press Upload.
5. **Fit the arms with no phone on it.** Power everything and let the servos go to centre. Then screw the bracket on so it faces straight ahead and level. Fix small errors with the `TRIM` settings.
6. **Turn it on.** In Pip's settings tick **Move Pip's stand when this phone is on it**, and turn off the iPhone's rotation lock. Turn the phone sideways, wait for "Connected", and press **Wiggle**. Do this with the phone in your hand first, then on the stand.

If a motor goes the wrong way, flip its `INVERT` setting. If the phone slips, lower `MAX_DEG_PER_SEC`.

## Wi-Fi at work

The ESP32 can't use a network with a sign-in page or one that needs your work username, and it needs 2.4 GHz. Ask IT for their network for devices without a browser; they'll want the MAC address, which the board prints on the serial monitor when it starts. List several networks in `config.h` and it uses the strongest one it finds.

## Changing the moves

All the choreography is in `public/stand.js`, so new moves go live with a normal Pip deploy. The limits in `config.h` always win.

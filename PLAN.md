# Robot Face — Plan

Goal: a charming desk companion with a glowing face, voice and memory, powered by Claude through my own API key, on infrastructure I control (Cloudflare + GitHub).

## Milestones

### M1 — Face ✅
- [x] Canvas face: 10 moods, blinking, breathing, idle glances, follows touch, poke reaction
- [x] Speaking mouth, listening indicator, mood marks (?, thinking dots, z's, heart eyes)
- [x] Removed blush cheeks (looked odd)

### M2 — Text brain ✅ built, ⏳ needs first live test
- [x] Worker serves the face and proxies `/api/chat` to Claude; API key stays server-side
- [x] Claude replies through a forced `express` tool → `{ say, emotion, look? }`
- [x] Chat box, caption, fake "talking" timed to reply length, thinking face while waiting
- [x] Access token so strangers can't spend credits
- [x] Tests with mocked Claude
- [ ] Deploy, set secrets, chat with it on the real device
- [ ] Tune personality and name until it feels right (`systemPrompt()` in `src/worker.js`)

Done when: I can type to it on my phone and the replies and faces feel like one character.

### M3 — Voice
- [x] First pass with browser speech (`public/voice.js`): Web Speech recognition in, `speechSynthesis` out, voice picker in settings
- [ ] Decide whether browser speech is good enough or move to Whisper / Deepgram (in) and a hosted voice (out) via the Worker
- [x] Push-to-talk (hold the mic button or hold the face), `listening` face while the mic is open
- [ ] Test voice on the real device (iOS Safari is the shakiest for recognition)
- [ ] Stream Claude's reply and start speaking at the first sentence to cut lag
- [ ] Real mouth sync: drive `face.speak()` from audio playback, replacing the timer
- [ ] Later: wake word or "always listening" mode

Done when: a spoken back-and-forth feels quick enough to be fun (target: talking within ~1.5 s).

### M4 — Memory (Cloudflare D1)
- [ ] D1 tables: conversations, messages, facts
- [ ] After each conversation, Claude writes a short summary and any durable facts
- [ ] Load recent summary + relevant facts into the system prompt
- [ ] A simple page to view and delete what it remembers

Done when: it remembers yesterday's conversation without me repeating it, and I can see and edit what it knows.

### M5 — Eyes (camera)
- [ ] "What am I holding?" — send one camera frame with the message, on request only
- [ ] Optional: notice when someone sits down (cheap local motion check, then one frame to Claude)
- [ ] Keep camera use explicit and visible (indicator on screen)

### M6 — Body (optional)
- [ ] ESP32 + two servos pan-tilt stand (~$20–30) holding the device
- [ ] Face turns toward the speaker; nods and tilts on emotion changes

## Open decisions
- Name and personality (placeholder: Pip)
- Which device it lives on
- Speech providers (M3)
- Model: Haiku for speed and cost vs Sonnet for depth; maybe Haiku by default and Sonnet when asked something hard

## Cost notes
Text chat with Haiku is a fraction of a cent per exchange at these lengths. Voice adds speech provider costs. Camera frames are the expensive part, so they stay on request.

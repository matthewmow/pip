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
- [x] Deploy and set secrets (https://pip.zpkyqv8smn.workers.dev)
- [ ] Chat with it on the real device
- [x] Six selectable personalities and eye colors in settings (`PERSONALITIES` in `src/worker.js`)
- [ ] Settle on a name

Done when: I can type to it on my phone and the replies and faces feel like one character.

### M3 — Voice
- [x] First pass with browser speech (`public/voice.js`): Web Speech recognition in, `speechSynthesis` out, voice picker in settings
- [ ] Decide whether browser speech is good enough or move to Whisper / Deepgram (in) and a hosted voice (out) via the Worker
- [x] Push-to-talk (hold the mic button or hold the face), `listening` face while the mic is open
- [ ] Test voice on the real device (iOS Safari is the shakiest for recognition)
- [x] Stream Claude's reply and start speaking at the first sentence to cut lag (first sentence in ~0.6–0.8 s locally; face changes as soon as the emotion streams in)
- [x] Mouth moves for exactly as long as the audio plays (driven by speech start/end, replacing the timer)
- [ ] Finer mouth sync: open and close on words or loudness instead of random movement (needs word-boundary events or a hosted voice with audio we can analyse)
- [ ] Later: wake word or "always listening" mode

Done when: a spoken back-and-forth feels quick enough to be fun (target: talking within ~1.5 s).

### M4 — Memory (Cloudflare D1)
- [x] D1 tables: conversations, messages, facts (`migrations/0001_memory.sql`, code in `src/memory.js`)
- [x] Facts saved the moment Claude hears them (`remember` / `forget` fields on the `express` tool)
- [x] After each conversation (10 min quiet, Clear, or page closed), Claude writes a short summary and tidies the facts
- [x] Facts + last 3 summaries + the owner's local date and time go into the system prompt
- [x] A page to view, edit, add and delete what it remembers (`/memory`, linked from settings)
- [ ] Apply the migration remotely and deploy; try it over a couple of days
- [ ] Forgetting is fact-level: a deleted fact can linger in an old summary until that conversation is deleted. Consider scrubbing summaries on forget
- [ ] If the fact list grows past ~100, pick relevant facts per message instead of sending them all

Done when: it remembers yesterday's conversation without me repeating it, and I can see and edit what it knows.

### M5 — Eyes (camera)
- [ ] "What am I holding?" — send one camera frame with the message, on request only
- [ ] Optional: notice when someone sits down (cheap local motion check, then one frame to Claude)
- [ ] Keep camera use explicit and visible (indicator on screen)

### M6 — Body (optional)
- [ ] ESP32 + two servos pan-tilt stand (~$20–30) holding the device
- [ ] Face turns toward the speaker; nods and tilts on emotion changes

### Answers and lookups
- [x] Answers questions like an assistant, not just chat (prompt)
- [x] Web search for live info (weather, scores, odds, news) via Anthropic's server-side tool; location from Cloudflare; Pip says "let me check" while it searches
- [ ] Searches take ~5–7 s with Haiku. If that drags, try a dedicated weather API tool (fast, free) or Sonnet for search-heavy questions

## Wishlist
- [ ] Installable desktop app: web app manifest + icons so Edge/Chrome offer "Install Pip", plus Window Controls Overlay so the face fills the title bar and only the min/close buttons show. Hide the chat box in small windows (talk by holding the face). Until then: `msedge --app=<url> --window-size=420,360`

## Open decisions
- Name and personality (placeholder: Pip)
- Which device it lives on
- Speech providers (M3)
- Model: Haiku for speed and cost vs Sonnet for depth; maybe Haiku by default and Sonnet when asked something hard

## Cost notes
Text chat with Haiku is a fraction of a cent per exchange at these lengths. Voice adds speech provider costs. Camera frames are the expensive part, so they stay on request.

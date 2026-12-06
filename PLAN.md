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
- [x] Deploy and set secrets (https://pip.saltmarshai.com)
- [ ] Chat with it on the real device
- [x] Six selectable personalities and eye colors in settings (`PERSONALITIES` in `src/worker.js`)
- [x] Settle on a name: Pip (decided Dec 6, 2026)

Done when: I can type to it on my phone and the replies and faces feel like one character.

### M3 — Voice
- [x] First pass with browser speech (`public/voice.js`): Web Speech recognition in, `speechSynthesis` out, voice picker in settings
- [ ] Speech out: hosted voice via Workers AI Deepgram Aura (planned in M4b). Speech in: decide later whether browser recognition is good enough or move to Deepgram Nova-3 on Workers AI via the Worker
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

### M4b — One Pip everywhere (sign-in, settings sync, one voice) ✅ live Dec 6, 2026 (auto-deploys from main)
Goal: the same Pip, with the same voice, on my personal phone, the dedicated Pip phone, the laptop and any browser. Suggested order: sign-in, then settings sync, then the hosted voice. Memory is already shared (it lives in D1). What's stuck in each browser today: the access token, personality, eye colour, voice, speak-replies toggle and the conversation in progress.

Cloudflare dashboard (me, about 15 minutes):
- [x] Zero Trust: pick a team name (free plan covers under 50 users) — using the existing saltmarshai team
- [x] Login methods: Cloudflare account members policy (existing)
- [x] Protect Pip with an Access application: the Worker's Cloudflare Access option on its workers.dev URL, or a self-hosted app on a custom domain
- [x] Policy: allow only my email; long session (for example 1 month) so the dedicated phone stays signed in
- [x] Copy the application's AUD tag and the team domain into `POLICY_AUD` and `TEAM_DOMAIN` in `wrangler.jsonc`

Code (Claude Code):
- [x] Worker verifies the `Cf-Access-Jwt-Assertion` header on `/api/*` (signature against the team's `/cdn-cgi/access/certs`, plus `aud` and expiry). Keep `ACCESS_TOKEN` as a fallback until every device has switched, then remove it
- [x] Settings in D1: new numbered migration with a `settings` table (key, value, updated_at); `GET` / `PUT /api/settings`; app loads settings at start and saves on change; works when `env.DB` is absent
- [x] Synced everywhere: personality, eye colour, speak replies, hosted voice choice. Stays per device (browser storage): the browser fallback voice and, later, the default home/work profile (M6)
- [x] Settings sheet: drop the token field once Access is on; show the signed-in email and a sign-out link (`/cdn-cgi/access/logout`)
- [ ] Optional: keep the active conversation on the server so a chat can continue on another device
- [x] Tests: JWT accepted and rejected (mocked keys), settings round trip, no-DB fallback
- [x] README: Access setup steps

One voice everywhere (hosted voice through the Worker):
- [x] Add a Workers AI binding (`AI`) in `wrangler.jsonc`. No new account or API key; usage lands on the Cloudflare bill
- [x] `POST /api/tts` behind the same sign-in: text in, audio out via `@cf/deepgram/aura-2-en` ($0.03 per 1k characters; `@cf/deepgram/aura-1` is $0.015 if cost matters). Cap text length per request
- [x] Pick an Aura speaker per personality (or one for all), saved in synced settings
- [x] `public/voice.js`: a hosted speaker behind the existing `say` / `createSpeaker` / `stopSpeaking` / `unlock` API, so the app barely changes. Fetch audio sentence by sentence as the reply streams in, queue playback, prefetch the next sentence while the current one plays
- [x] Mouth sync from audio loudness (Web Audio analyser) instead of speech start/end; closes the M3 finer mouth sync item
- [x] Fallback to the browser voice if TTS fails or is switched off; handle the iOS first-tap audio unlock with the existing gestures
- [x] Cost guard: log characters per day; optional daily cap var
- [ ] Optional, for M5: generate idle sounds (yawn, sigh, hiccup) once and cache them (R2 or KV) instead of paying per play
- [ ] If Aura doesn't sound like Pip, try ElevenLabs (separate account and key as a Worker secret; ~$0.04–0.08 per 1k characters as of Nov 2026). Skip OpenAI gpt-4o-mini-tts: scheduled to retire Jan 6, 2027
- [x] Tests: `/api/tts` auth, length cap and error fallback with the AI binding mocked

Try it (checked live in the desktop browser: sign-in, synced settings and the Aura voice all respond):
- [ ] Sign in on the laptop, personal phone and dedicated phone; change the personality on one and see it on the others
- [ ] Pip sounds identical on all three, and starts talking within the ~1.5 s target
- [ ] iPhone home-screen app: confirm the login redirect works there (if it's finicky, sign in through Safari first)

- [ ] Once every device is signed in through Access, remove the old ACCESS_TOKEN secret (`npx wrangler secret delete ACCESS_TOKEN`)

Done when: any browser I open asks me to sign in once, then shows the same Pip with the same memory, settings and voice.

### M5 — Personality engine (idle life) ✅ built Dec 6, 2026
Pip should feel alive when nobody is talking to it. Suggested order: M6 → M7 → M8 → M9 → M11 (M4b, M5 and M5b done). M10 (hardware) is on hold.

Engine:
- [x] Idle scheduler in the browser: weighted random behaviours with per-behaviour cooldowns, never the same one twice in a row, big ones rare (a dance once a day is a treat; every ten minutes is annoying)
- [x] Boredom timeline: the longer nobody interacts, the more it drifts: people-watching → bored → yawning → dozing → asleep. Any touch, voice or face resets it
- [x] Time-of-day energy: groggy mornings, perky midday, sleepy late; quiet hours where it only dozes; a poke after midnight gets `grumpy`
- [x] Pip knows what it was doing: the current idle activity goes into the system prompt ("you were just reading a book about octopuses") so replies stay in character ("Oh! You startled me — I was at the good part")
- [x] Claude can trigger behaviours: new optional `act` field on `express` (for example `wave`, `dance`, `wink`, `eyeroll`, `nod`), with names shared between worker and face like `EMOTIONS`

Face engine additions (`public/face.js`, extend the API, don't break it):
- [x] `perform(name)` for scripted behaviours (keyframed sequences of moods, gaze, props and marks)
- [x] Props layer drawn over or around the eyes: reading glasses, headphones, sleep cap, party hat, coffee mug, book
- [x] A small cartoon hand that pops up from the bottom edge for waves, gestures and swatting
- [x] Thought bubble with tiny pictures for daydreams

Behaviours:
- [x] Idle routine: people-watching (slow scans, little double-takes), bored sigh, yawn, dozing off and jolting awake
- [x] Reading with glasses: eyes sweep line by line, page flips; the book comes from a local list (no extra API cost) and Claude is told which one
- [x] Wave (idle and on request); waving at someone nearby waits for the camera (M8)
- [x] Dance: bounce and sway with headphones
- [ ] Dance to real music via beat detection once the mic is always on (M7)
- [x] Quirks: hiccups, sneeze (eyes jump), following and swatting an imaginary fly, blowing a bubble, wink, eye-roll at bad jokes
- [x] Daydreams: thought bubble with a fish, cloud, pizza and so on
- [x] Props by occasion: coffee mug in the morning, sleep cap at night, party hat when celebrating
- [ ] Party hat on special days (holidays, a Pip birthday)
- [x] Games: peekaboo (hides below the screen edge and peeks back), staring contest (blinks first, acts annoyed)

- [x] First run, getting to know you: Pip starts asleep ("Tap me to wake me up"); the tap unlocks audio, Pip introduces itself and asks one question at a time (name, what you do, likes, what kind of company), skips what memory already has, saves answers, and sets `onboarded` when done. "Get to know me again" in settings re-runs it
- [x] Test tray (☰) has a button for every behaviour; `?life=fast` runs the idle clock 10x faster

Done when: left alone for an afternoon, Pip is entertaining to glance at and never feels repetitive.

### M5b — Reminders, timers and signs ✅ built Dec 6, 2026
- [x] `remind` field on `express` (text plus due time); new numbered migration with a `reminders` table (id, text, due_at in UTC, created_at, done_at)
- [x] Claude resolves "in 20 minutes", "at 3", "tomorrow morning" from the owner's local time already in the prompt, and confirms back ("Got it, 3 pm")
- [x] When due on an open screen: Pip waves, holds up a sign with the reminder and says it; snooze or done by voice or tap
- [x] Cloudflare Cron Trigger checks for due reminders every minute; if no Pip screen is active (page heartbeat), send a Web Push notification. Pushes carry no payload (VAPID only, keys generated on first use and kept in D1); the service worker fetches the text. On iPhone, add Pip to the Home Screen first, then turn on notifications in settings
- [ ] Turn on notifications on my phone and try a real push (needs the Home Screen app on iPhone)
- [x] Timers: "25-minute focus timer" — Pomodoro buddy with headphones on, countdown sign, a little celebration at the break
- [x] Nudges (opt-in, silent in busy mode): stand up, drink water; "meeting in 5" once M9 lands
- [x] View and delete reminders on the `/memory` page (editing: ask Pip)
- [x] Sign prop from M5: a little sign Pip holds up with short text — reminders, timers, scores, do-not-disturb, jokes
- [ ] Reminders scoped per profile once M6 lands
- [x] App icon, name and manifest, so Install app / Add to Home Screen gives a proper Pip icon
- [x] Tests: storage, cron firing and push fallback with mocks

Done when: "Remind me at 3 to send the newsletter" gets a wave, a sign and a spoken nudge at 3, or a push notification if no Pip screen is open.

### M5c — One Pip per person ✅ built Dec 6, 2026
- [x] Each signed-in person gets their own Pip: memory, conversations, settings, voice, getting-to-know-you, reminders and notifications are kept apart by user id (migration `0004`); existing data belongs to the owner
- [x] The owner (`OWNER_EMAIL`) invites people by email in ⚙ settings and can remove them (removing deletes their Pip's data); anyone else who signs in is told to ask for an invite
- [x] Daily chat cap for invited people (`MEMBER_DAILY_CHATS`, default 150); the hosted-voice cap is per person
- [ ] Let invited people through Cloudflare Access (either add each email to the Access policy, or allow any emailed-code sign-in and let Pip's invite list decide)
- [ ] Invite Ellie

### M6 — Home and work modes
Pip will live at home for testing and on my work desk as a novelty for me and coworkers (not in student sessions), and may go back and forth.

- [ ] Profile switch in settings: `home` / `work` (manual toggle; auto-detecting location is fussy)
- [ ] Memory scoped per profile within each person: add a `profile` column next to `user_id`; only the active profile's memories reach the prompt, so work Pip never mentions home life
- [ ] Per-profile personality, eye colour, voice, idle behaviour set and enrolled faces
- [ ] Work guardrails in the prompt: office-friendly humour, no home topics, no gossip or office politics even when baited
- [ ] Busy mode: one tap (or the calendar, M9) puts on headphones, mutes speech and pauses idle sounds; nothing chimes in during calls or meetings
- [ ] Privacy tap: camera and mic fully off, Pip visibly asleep; easy to reach in both modes
- [ ] Work party tricks: daily fortune or fun fact, quick trivia, rock-paper-scissors, fake-dramatic compliments, guessing someone's mood
- [ ] Running bits per person (needs M8 recognition): small shared jokes remembered per coworker ("Back for more trivia?")

Done when: I can carry the phone between home and work, flip one switch, and get the right Pip with the right memories.

### M7 — Wake word ("Hey Pip Pip")
- [ ] Always-listening wake word on the device with openWakeWord in the browser (onnxruntime-web; browser ports exist). Only after the wake word does audio go to speech-to-text and Claude
- [ ] Train a custom "hey pip pip" model (openWakeWord's Colab or Kaggle notebook, synthetic voices; about an hour). Test false triggers and misses; repeated short syllables can be tricky. Fallback phrase if needed (for example "Hey Pipster")
- [ ] Not Porcupine: Picovoice ended its free tier on June 30, 2026
- [ ] Wake word hands off to the existing push-to-talk path (`voice.js` `listen()`), with the `listening` face
- [ ] Keep the screen on (Screen Wake Lock); iOS pauses mic and camera when the screen locks or the app is backgrounded, so treat the phone as a dedicated, plugged-in Pip
- [ ] Sound reactions from the same mic stream, no AI needed: startle at loud bangs, perk up at voices, beat detection for dancing
- [ ] Respect busy and privacy modes (wake word off when muted)

Done when: I can say "Hey Pip Pip" across the desk and it reliably answers, without random false wake-ups.

### M8 — Eyes (camera) and recognising people
- [ ] "What am I holding?" — send one camera frame with the message, on request only
- [ ] Always-on local presence: cheap on-device motion and face detection (no Claude calls) to notice someone sitting down, someone walking by, or that I'm back after a while
- [ ] Gaze follows the detected face instead of the touch point
- [ ] Face recognition on the device: enrol by saying "this is Matt" (browser face-embedding library); greet by name and pick up where we left off. Expect misses in dim light and at odd angles
- [ ] Faces never leave the device; enrolment is opt-in only; everyone else is just "a visitor"
- [ ] One frame to Claude only on request or meaningful events, never continuous video (cost and privacy)
- [ ] Visible camera-on indicator, and the privacy tap turns it off
- [ ] Check that Dana is comfortable with an always-on camera at home; coworkers opt in at work

Done when: Pip notices me sit down, greets me by name, and looks at whoever is talking, all without streaming video anywhere.

### M9 — Calendar awareness
- [ ] Busy mode automatically during meetings and calls; perks up between them ("That was a long one. Coffee?")
- [ ] Source: a published calendar feed (ICS URL) fetched by the Worker is the simplest route; Microsoft Graph needs an app registration, which at work may need IT approval
- [ ] Only free/busy and titles if needed; no calendar details shown on screen

### M10 — Body (on hold)
**On hold (Dec 2026): no hardware for now.** Kept here for reference; revisit after the software milestones.

- [ ] Pan-tilt stand holding the phone; face turns toward the speaker, nods and tilts on emotion changes and behaviours (waves, dances)
- [ ] Commands go phone → Worker → ESP32 over the internet (WebSocket, likely a Durable Object), not over the local network: campus Wi-Fi isolates devices and its logins are hard for an ESP32, so this works the same at home, at work or on a phone hotspot
- [ ] Recommended parts (about $40–50, prices from Dec 2026 searches):
  - ESP32-S3-DevKitC-1 (~$15; built-in USB makes flashing easy; any ESP32 dev board works)
  - 2× MG90S metal-gear micro servos (~$10 a pair)
  - Pan-tilt bracket for SG90/MG90S servos (~$4–12, for example ShillehTek or SparkFun ROB-14391). Not Adafruit's Mini Pan-Tilt Kit: metal-gear 9g servos don't fit it
  - 5V 3–4A power supply for the servos, separate from the ESP32 (~$10)
  - Small phone clamp and jumper wires (~$10)
- [ ] Risk: micro brackets are rated for light payloads; a phone works if mounted balanced over the tilt axis with gentle movements. Upgrade path: 2× MG996R standard servos on an aluminium MG995/MG996R bracket with a beefier supply (also the route for a tablet)
- [ ] No PCA9685 servo driver needed for two servos

### M11 — Fun pack
- [ ] YouTube: "Pip, play some lo-fi" → find a video (YouTube Data API key as a Worker secret, or Pip's web search) → official embedded player; the face shrinks to a corner or peeks over the video and reacts; pause and stop by voice. Some videos block embedding, and iPhones may start muted without a tap. At work, keep it to short clips
- [ ] Pip's diary: at the end of each day Pip writes a short, funny journal entry from the day's conversation summaries; read it on a `/diary` page; per profile
- [ ] Weather reactions: sunglasses when sunny, umbrella when raining, scarf and shivering when snowing (weather checked a few times a day and cached); seasonal and holiday costumes
- [ ] Growing something: a tiny plant that grows over weeks with daily check-ins; a bird that occasionally lands on Pip's head
- [ ] Game master: 20 questions, would-you-rather, short choose-your-own-adventure stories with matching faces; trivia with a coworker leaderboard at work
- [ ] Photo booth (needs M8 camera): Pip strikes a pose, snaps a picture with you, adds a caption; opt-in, nothing saved without asking
- [ ] Morning hello: the first time Pip sees me each day — weather, first meeting (M9), a fun fact

### Answers and lookups
- [x] Answers questions like an assistant, not just chat (prompt)
- [x] Web search for live info (weather, scores, odds, news) via Anthropic's server-side tool; location from Cloudflare; Pip says "let me check" while it searches
- [ ] Searches take ~5–7 s with Haiku. If that drags, try a dedicated weather API tool (fast, free) or Sonnet for search-heavy questions

## Wishlist
- [ ] Installable desktop app: web app manifest + icons so Edge/Chrome offer "Install Pip", plus Window Controls Overlay so the face fills the title bar and only the min/close buttons show. Hide the chat box in small windows (talk by holding the face). Until then: `msedge --app=<url> --window-size=420,360`

## Open decisions
- Which device it lives on
- Speech providers (M3)
- Model: Haiku for speed and cost vs Sonnet for depth; maybe Haiku by default and Sonnet when asked something hard
- Final wake phrase: "Hey Pip Pip" or a fallback, after testing (M7)
- Calendar source for busy mode: ICS feed vs Microsoft Graph (M9)
- YouTube search: YouTube Data API vs Pip's web search (M11)
- Micro-servo stand vs the sturdier MG996R build (M10, on hold)

## Cost notes
Text chat with Haiku is a fraction of a cent per exchange at these lengths. Voice adds speech provider costs. Camera frames are the expensive part, so they stay on request. The idle engine, wake word, sound reactions, presence detection and face recognition all run on the device and cost nothing per use.

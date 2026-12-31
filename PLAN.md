# Robot Face — Plan

Goal: a charming desk companion with a glowing face, voice and memory, powered by Claude through my own API key, on infrastructure I control (Cloudflare + GitHub).

## Skills
Every ability Pip has is a **skill**: one thing it can do, where it runs (home, work or both) and how it works (`prompt` = instructions for Claude, `tool` = a field of the express tool, `app` = the browser does it). The live list is `SKILLS` in `src/skills.js`; prompt skills put their instructions in the cached part of the system prompt. New abilities get added there and here.

| Skill | Where | How | Status |
|---|---|---|---|
| Chat and answers | both | prompt | ✅ |
| Web search | both | tool | ✅ |
| Memory (remember, forget, summaries) | both, scoped per profile | tool | ✅ |
| Reminders and timers | both, per profile | tool | ✅ |
| Focus sessions (headphones, countdown) | both | tool | ✅ |
| Stretch and water nudges | both | app | ✅ |
| Idle life (bored, naps, reading, dancing, people-watching) | both | app | ✅ |
| Little performances (wave, dance, wink, eyeroll…) | both | tool | ✅ |
| Getting to know you | both | prompt | ✅ |
| Change eye color or personality by asking ("make your eyes pink", "be snarky") | both | tool (`restyle`) | ✅ M6 |
| Hold up a sign (scores, results, punchlines) | both | tool (`sign`) | ✅ M6 |
| Busy mode | both | app | ✅ M6 |
| Sound effects: hiccup, sneeze, bubble pop, yawn, boing, wink ting, page flip, fly buzz, swat, party horn, peekaboo, chiptune dance music, reminder chime, wake-word ding, boop on tap (synthesized, no files; toggle per profile; off in busy/privacy and quiet hours) | both | app | ✅ |
| Privacy mode | both | app | ✅ M6 |
| Fortune or fun fact of the day | both | prompt | ✅ M6 |
| Quick trivia (score on the sign) | both | prompt | ✅ M6 |
| Rock-paper-scissors (Pip's throw picked fairly by the Worker before it sees yours) | both | prompt | ✅ M6 |
| Over-the-top compliments | both | prompt | ✅ M6 |
| Guess the mood | both | prompt | ✅ M6 |
| Wake word "Hey Pip" (on-device) | both | app | 🚧 M7 |
| Look through the camera ("what am I holding?") | both | tool + app | ✅ live, tried on iPhone (M8) |
| Moments: top-of-hour chime, lunch, quitting time, Friday, Monday, midnight, Valentine's, windy, screen turning, Wi-Fi lost/back | both | app | ✅ built Dec 7, needs testing |
| Shh: quiet for a while (`quiet_minutes`) | both | tool + app | ✅ built Dec 7, needs testing |
| Flip a coin, roll a die (`toss`, result chosen by the Worker) | both | tool + app | ✅ built Dec 7, needs testing |
| Shy when thanked or complimented (act `shy`) | both | tool | ✅ built Dec 7, needs testing |
| Songs: plays Christmas carols (Jingle Bells, We Wish You a Merry Christmas, Deck the Halls, Silent Night, Joy to the World) and Happy Birthday, chiptune style on the device; asks your birthday while getting to know you (`songs`) | both | tool + app | ✅ built Dec 7, needs testing |
| Holiday outfits and celebrations: season hats (Santa, witch, pilgrim, leprechaun, party, Fourth of July), "put on your reindeer antlers", acts for each holiday and birthdays, the New Year's countdown, "good night" (`holidays`) | both | tool + app | ✅ built Dec 7, needs testing |
| "What can you do?": offers 3–4 categories, then examples from the one picked (`tour`) | both | prompt | ✅ built Dec 7, needs testing |
| Guided meditation (`meditate`) | both | tool + app | ✅ built Dec 7, needs testing |
| Personal journal (`journal`, `journal_look`, My journal page) | both | tool + app | ✅ built Dec 7, needs testing |
| Sound reactions: startle at a bang (✅), dance to the beat (later) | both | app | 🚧 M7 |
| Tic-tac-toe on screen (tap or say a square; Pip's moves checked in the browser, beatable on purpose, takes turns going first, score on the sign) | both | app + tool (`game`) | ✅ M11 |
| Sand toy (colourful sand pours in; tilt the phone to pour, drag to push, tap to splash; × or "put it away" closes) and timers as an hourglass | both | app + tool (`game: 'sand'`, `stop_game`) | ✅ Dec 31 |
| YouTube videos and music (Claude finds the link with web search; Pip peeks over the video) | both, short clips at work | app + tool (`video`, `stop_video`) | ✅ M11 |
| Pip's diary (one funny entry per day, per profile; Diary page; Pip can read its latest) | per profile | app + prompt | ✅ M11 |
| Weather: rain or snow falls past the face; sunglasses, umbrella or scarf now and then; Pip knows the weather without searching | both | app | ✅ M11 |
| 20 questions, hangman, riddles, story time, mad libs (panel on screen; the app keeps the secret, count and score) | both | tool + app | ✅ |
| Would-you-rather and choose-your-own-adventure stories | both | prompt | ✅ M11 |
| Morning hello (first open of the day, 5am–1pm: weather, a fun fact, today's reminders) | both | app + prompt | ✅ M11 |
| Floating clock: ask for it and it floats above the face in the eye color (12h or 24h, optional seconds); the face tucks in below and now and then leans out to peek around it, still watching and chatting; stays on this device until put away | both | tool (`clock`) + app | ✅ |
| Feels the phone: picked up, set down, shaken (dizzy, grumpier if repeated), a lean slides the eyes downhill, plugged in / unplugged / low / critical / full battery, lights out and back (no Claude calls; iPhones ask for motion once; Safari shares no battery and few browsers share room light) | both | app (`public/senses.js`) | ⏸ off Dec 7 (hit or miss, not on every device); code kept, commented out |
| Photo booth | both | app | M11 (needs M8) |
| "What am I holding?" | both | tool | M8 |
| Calendar awareness | work | tool | M9 |

New skills just work: prompt skills are live on the next message after a deploy, and open screens (including the iPhone home screen app) reload themselves when idle to pick up new app code, keeping the conversation.

Test tools (expression and behaviour tray, number-key shortcuts) show only for the owner, not invited testers.

Ideas for later: let each skill be switched on or off in settings, and show "what can you do?" as a little skills card.

## Device test pass (Dec 2026)
The newest voice work has only been tried in tests and on the laptop. Run this on the dedicated iPhone (Home Screen app, plugged in, landscape) and tick as it passes. When something fails, open settings → Test sound and note what it shows; for follow-ups run `followInfo()` in the console.

**Hosted voice and routing**
- [ ] First reply after opening the app is audible, on the speaker (not the earpiece), with the silent switch on
- [x] Reply right after hold-to-talk is audible; same after "Hey Pip" (both ✅ Dec 7, after fixing the follow-up window cutting replies off)
- [ ] Long reply (ask for a story): no gaps between sentences, mouth moves with the words
- [ ] Turn on airplane mode mid-reply: Pip finishes with the phone's own voice instead of hanging (TTS timeout, 10 s)
- [ ] Leave Pip alone 10+ minutes, then talk: the first reply still plays (audio resume after idle)

**Wake word**
- [ ] First tap after opening arms the mic with at most one permission prompt
- [ ] Hold the face to talk on that very first tap: one prompt, Pip hears you, and the reply isn't routed to the earpiece (start/pause race fix)
- [ ] "Hey Pip" from across the desk, 10 tries: note how many land
- [ ] Ten minutes of normal talk or TV nearby: note any false wake-ups
- [ ] Say "Hey Pip" then nothing: "I didn't catch that" after about 8 s, and the ear button glows again
- [ ] A loud clap: a startle, but no wake

**Follow-ups**
- [x] Ask a question by voice; answer Pip's question back without the wake word (window shortened to 7 s / 4 s)
- [ ] Say "thanks, bye": no follow-up window opens
- [ ] Say nothing after a reply: the window closes quietly, and the wake word works afterwards
- [ ] 20 questions entirely by voice, start to finish
- [ ] Typing a message never opens a follow-up window

**Senses: switched off Dec 7, 2026.** Tested on the iPhone: shake, pick up and set down mostly worked, but it was hit or miss and won't work on every device (Griffin wants Pip on his iPad), so it's off and the setting is gone. The code is commented out, not deleted. The checklist below is kept for if it ever comes back.
**(Old notes)** — iPhone Safari gives web pages motion only: no battery level and no light sensor, so plugged, unplugged, low, critical, full, dark and light can't fire there (they work on Chrome for Android or a laptop). Tap once after opening so iOS can ask for motion access, and make sure Pip isn't busy, private, in a game or a video, or mid-reply (it ignores the senses then)
- [ ] iOS motion prompt appears on a tap (not on the same tap as the mic prompt), and the setting `rf_senses` is on
- [ ] Pick Pip up after it has sat still: a jolt, a happy face and a sign; while asleep (daytime): "Hey! I was napping!"
- [ ] Put it down after holding it 3+ seconds: usually a nod and a sign
- [ ] Shake it: a shake and a sign; shake again within 25 seconds: grumpy, "OKAY. STOP."
- [ ] Tilt it left and right while it sits flat-ish: the eyes slide downhill
- [ ] Nothing fires while you walk around holding it normally, or while it rides in a pocket (false alarms)
- [ ] Nothing fires during a chat, a game, a video, busy mode or privacy mode
- [ ] On a laptop or Android phone only: plug in / unplug the charger, cover the light sensor

**Everything else that holds the mic or the speaker**
- [ ] A reminder rings while the wake word is on, and listening resumes afterwards
- [ ] During a video: "Hey Pip, stop the video" works, the video's own sound doesn't wake Pip, and no follow-up windows open
- [ ] Privacy tap and busy mode: the ear button goes dim and nothing listens
- [ ] A deploy while Pip is idle: it reloads, says it got an upgrade, and the wake word re-arms on the next tap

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
- [x] Alarm bell when a reminder or timer rings: plays even with sound effects off, repeats every 6 s for up to a minute until Done/Snooze; silent in busy and privacy modes
- [x] Timers: "25-minute focus timer" — Pomodoro buddy with headphones on, countdown sign, a little celebration at the break
- [x] Nudges (opt-in, silent in busy mode): stand up, drink water; "meeting in 5" once M9 lands
- [x] View and delete reminders on the `/memory` page (editing: ask Pip)
- [x] Sign prop from M5: a little sign Pip holds up with short text — reminders, timers, scores, do-not-disturb, jokes
- [x] Reminders scoped per profile (M6)
- [x] App icon, name and manifest, so Install app / Add to Home Screen gives a proper Pip icon
- [x] Tests: storage, cron firing and push fallback with mocks

Done when: "Remind me at 3 to send the newsletter" gets a wave, a sign and a spoken nudge at 3, or a push notification if no Pip screen is open.

### M5c — One Pip per person ✅ built Dec 6, 2026
- [x] Each signed-in person gets their own Pip: memory, conversations, settings, voice, getting-to-know-you, reminders and notifications are kept apart by user id (migration `0004`); existing data belongs to the owner
- [x] The owner (`OWNER_EMAIL`) invites people by email in ⚙ settings and can remove them (removing deletes their Pip's data); anyone else who signs in is told to ask for an invite
- [x] Daily chat cap for invited people (`MEMBER_DAILY_CHATS`, default 150); the hosted-voice cap is per person
- [x] Let invited people through Cloudflare Access: anyone can sign in with an emailed code (One-time PIN, "Anyone (Pip invite list decides)" policy), and Pip's invite list decides who gets in
- [x] Invite Ellie (Dec 6, 2026)

### M6 — Home and work modes ✅ built Dec 6, 2026
Pip will live at home for testing and on my work desk as a novelty for me and coworkers (not in student sessions), and may go back and forth.

- [x] Home / Work switch in ⚙ settings, per device (sent to the Worker as the `x-pip-profile` header); a WORK badge shows at the top in work mode
- [x] Memory scoped per profile (migration `0005`): each fact is Home, Work or Both; home Pip sees everything, work Pip only Work and Both. Facts learned at work are Work, at home Home, first-run answers Both. Conversations, summaries and reminders belong to their profile; a work summary can't see, add to or delete home facts. Change any fact's scope on the memory page
- [x] Per-profile personality, eye colour, voice, nudges and brain (work starts with home's until changed); speaking and getting-to-know-you are shared
- [x] Work guardrails in the prompt: coworkers may be talking, office-friendly humour, never home life or anything personal, no gossip, office politics, money, politics or religion even when baited
- [x] Busy mode: one tap (headphones button) puts the headphones on, mutes speech, stops idle behaviours and nudges; reminders show silently
- [x] Privacy mode: one tap (eye button) closes Pip's eyes, turns the mic off and locks the chat until tapped again (camera and wake word will respect it too)
- [x] Work party tricks as skills: fortune or fun fact, trivia with a score sign, fair rock-paper-scissors, dramatic compliments, mood guessing
- [x] Change eye color or personality by asking Pip
- [x] Brain setting (owner only): Quick (Haiku) or Smart (Sonnet, about 20× the cost); stable part of the prompt is cached
- [ ] Mark which of my existing facts work Pip may know (Both) on the memory page
- [ ] Running bits per person (needs M8 recognition): small shared jokes remembered per coworker ("Back for more trivia?")
- [ ] Busy mode from the calendar (M9)

Done when: I can carry the phone between home and work, flip one switch, and get the right Pip with the right memories.

### M7 — Wake word ("Hey Pip") 🚧 Dec 6, 2026
- [x] Always-listening wake word on the device, no training needed: sherpa-onnx open-vocabulary keyword spotting compiled to WebAssembly with the small English GigaSpeech KWS model (int8, built by `.github/workflows/build-wake-word.yml` into `public/wake/`). The phrase is just text in `KEYWORDS` (`public/wake.js`), so a fallback like "Hey Pipster" is a one-line change (`tools/wake/tokens.py`). Only after the wake word does audio go to speech-to-text and Claude
- [x] Not Porcupine (free tier ended June 30, 2026) and no custom openWakeWord training run
- [x] Ear button up top turns it on per device (off by default); glows while listening
- [x] Wake word hands off to the push-to-talk path (`voice.listen`, now with `continuous: false` so it stops when you pause), with the `listening` face
- [x] Paused while Pip listens, talks or rings a reminder, in busy and privacy modes, and while settings are open; only one microphone user at a time
- [x] Keep the screen on (Screen Wake Lock) while it's listening; iOS still pauses the mic when the screen locks or the app is backgrounded, so treat the phone as a dedicated, plugged-in Pip
- [x] Sound reactions from the same mic stream, no AI: a startle at a loud bang
- [x] Tested with synthetic voices: 43 "Hey Pip Pip" clips across 16 Aura speakers caught about 70% (better on lower voices); of 36 other phrases only "Hip hip hooray" and "Hey Pippen" woke it ("Hey Pip" counts as a wake). Tuned: several spellings per phrase (pip/pep/pit), boost 2, threshold 0.2
- [x] Phrase shortened to "Hey Pip" (Dec 7, 2026): the "Pip Pip" spellings are gone, which also removes the "Hip hip hooray" false wake. Worth re-counting hits and false wakes with the shorter phrase
- [ ] If it misses too often in real life: a small streaming speech model (sherpa-onnx streaming zipformer, ~20M params) with "Pip" as a hotword, same Action
- [ ] Try it for real across the desk; tune the phrase or threshold
- [ ] Perk up at voices; beat detection for dancing

Done when: I can say "Hey Pip" across the desk and it reliably answers, without random false wake-ups.

### M8 — Eyes (camera) and recognising people
**The goal (Matt, Dec 7, 2026):** Pip notices someone and says hello on its own, once a day per person, not every time. Hand the phone to Griffin and Pip greets him by name, unprompted; a coworker stops by the desk and Pip knows them. Someone it doesn't recognise gets asked their name (and, with their OK, remembered).

- [x] "What am I holding?" — one photo on request (built Dec 7, 2026): Claude sets the express `camera` field, or tap the camera button. Front camera, camera-on light, 3-2-1 countdown, one ~640 px JPEG with the next message, camera off. Never stored (`src/camera.js`, `public/camera.js`). Blocked in busy and privacy modes; the wake word is paused while the camera is open
- [x] Tried on the iPhone (Dec 7): hold-to-talk "what am I holding?" → the camera opened by itself after Pip's reply (no "Tap to show me" needed), countdown fine, key fob identified correctly, spoken answer and follow-up worked
- [ ] Still to try: asking with "Hey Pip" (no touch at all) and the camera button; something with writing on it
- Note: iOS asked for camera permission the first time, as expected. Check whether the Home Screen app remembers it after a restart (step 2 needs that)

#### The plan from here (written Dec 7, 2026)
Four steps, each one useful on its own and tried on the iPhone before the next. Rules for all of them: frames are processed on the phone and never sent anywhere (only the "what am I holding?" photo ever goes to Claude, and only when asked); face data lives on the device only; a camera-on dot shows whenever the camera is on; busy mode, privacy mode and a hidden or locked screen turn it off.

**Step 2 — Notice people (face detection, no names).** Pip sees *that* someone is there and roughly where, nothing more.
- [ ] Spike first (about 30 min): keep the front camera open while the wake word listens, on the iPhone. Does "Hey Pip" still work? Does Pip's voice stay on the speaker? Does iOS ask again for the camera or mic? If this fails, step 2 waits and the camera stays photo-only
- [ ] Detector: MediaPipe Face Detector (tasks-vision, BlazeFace short-range: a tiny model plus a few MB of WebAssembly, cached like the wake-word model; verify sizes). Vendored under `public/faces/`, no build step. Safari has no built-in FaceDetector API, so this is the route
- [ ] `public/presence.js`: a pure state machine (tested like `senses.js`): frames in → events out: `arrived` (a face for about 1.5 s), `left` (no face for about 10 s), `back` (arrived after 20+ minutes away), plus where the face is. Two or three checks a second, from a small 320 px frame
- [ ] Setting `rf_eyes` (per device, off by default), with the camera-on dot always visible while it's on. Pause it whenever the camera is needed for a photo, and while Pip is busy, private, hidden or in a video
- [ ] React with no Claude call: eyes follow the face instead of the touch point; a little perk-up on `arrived`; on `back` after a long gap, one short spoken hello from Claude ("Welcome back!"), at most once an hour
- [ ] Measure battery and heat over an hour on the plugged-in phone; slow to one check a second if it runs warm
- [ ] Ask Dana about a camera that watches at home (it only notices, nothing is saved or sent) before turning it on there

**Step 3 — Know who it is (recognition, on the device).**
- [ ] Spike: pick a face-embedding model that runs in Safari (candidates: a MobileFaceNet or ArcFace ONNX model with onnxruntime-web, or the Human library). Check speed on the iPhone and how often it confuses two family members
- [ ] Enrol by asking: "Hey Pip, this is Griffin" (or Pip asks, see step 4) → Claude sets a new express field (`enroll: { name }`) → the browser takes about 10 face samples over a few seconds, asking them to turn their head a little, and stores only the numbers (an embedding), never the photos, in IndexedDB on that device
- [ ] Each profile keeps its own list: home faces stay on the home phone, work faces on the work one. A page in settings lists who Pip knows and forgets anyone with one tap
- [ ] Recognition runs only when step 2 says someone `arrived`, not every frame. Below a confidence threshold it is "someone", never a guess
- [ ] Owner enrols family (Griffin is a minor: only with you there); at work, each coworker opts in themselves

**Step 4 — Hello once a day, and asking strangers their name.**
- [ ] When a known face arrives and hasn't been greeted today (stored per person per day on the device), Pip says hello by name, unprompted. The browser sends one chat with `activity: "Griffin just showed up (first time today)"`; Claude writes the hello, so it's warm and varies. One Claude call per person per day
- [ ] Unknown face that stays about 5 seconds and isn't talking to Pip already: "Hi! I don't think we've met. What's your name?" At most once per visit, never while busy or private; at work, gentler and less often
- [ ] After they say their name, Pip asks before remembering: "Want me to remember your face so I can say hi next time?" Only a clear yes enrols (step 3). A no is respected for that visit
- [ ] Hello lines also work when the phone is handed to someone (the face changes): handing it to Griffin gets "Hi Griffin!"

**Decisions to make first**
- Is the camera on all the time the screen is on, or only during the day (like quiet hours)? Suggest: same quiet hours as Pip's sleep (22–6), when it's off
- Home and work: on at both, or home first? Suggest home first, with you and Griffin, then work once it's reliable
- Where the greeting comes from: Claude (warm, varied, a fraction of a cent a day) or fixed lines (free, instant). Suggest Claude, with a fixed line as fallback offline

Done when: Pip notices me sit down, greets me by name once a day, greets Griffin when I hand him the phone, asks a stranger their name, and looks at whoever is talking, all without sending video anywhere.

### M9 — Calendar awareness (on hold)
**On hold (Dec 7, 2026): not sure Pip should read the calendar at all.** Kept for reference.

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

### M11 — Fun pack ✅ built Dec 6, 2026
- [x] YouTube: "Pip, play some lo-fi" → Claude finds a YouTube link with web search → embedded player up top (youtube-nocookie) with Pip peeking over the bottom edge; stop by voice ("stop the video") or the × button. Some videos block embedding, and iPhones may need a tap to start with sound. At work, short clips unless asked for background music
- [x] Pip's diary: one short, funny entry per day per profile, written by Claude from that day's chats when the Diary page is opened (migration `0006`, `src/diary.js`); today's entry is rewritten once there's more to say; Pip can read out its latest entry
- [x] Weather (Open-Meteo, no key, cached 30 min at the edge, located by Cloudflare): rain or snow falls past the face, a "weather" idle behaviour puts on sunglasses, an umbrella or a scarf (with shivers), and the current weather is in the prompt so Pip doesn't need to search for it
- [x] Tic-tac-toe on screen (`public/games.js`): tap or say a square ("top left", "center", "7"), rematch or quit by voice; Pip thinks, takes wins, usually blocks, and is beatable; score kept on the sign and per device
- [x] Game master skills: 20 questions, would-you-rather, short choose-your-own-adventure stories
- [x] Morning hello: the first time a device opens Pip each day (5am–1pm), Pip greets you with the weather, a fun fact and anything coming up
- [x] Idle behaviours spaced out: 50–120 s of calm between them, a quiet minute after any interaction, and slower boredom (bored at 4 min, drowsy at 12, asleep at 25)
- [ ] Growing something: a tiny plant that grows over weeks with daily check-ins; a bird that occasionally lands on Pip's head
- [ ] Seasonal and holiday costumes
- [ ] Trivia leaderboard for coworkers at work (needs M8 recognition, or names)
- [ ] Photo booth (needs M8 camera): Pip strikes a pose, snaps a picture with you, adds a caption; opt-in, nothing saved without asking
- [ ] Morning hello when Pip *sees* you (M8) and with your first meeting (M9)

### M12 — Pip to Pip: friends and messages (planned Dec 7, 2026)
Everyone's Pip runs on this one Worker, and each person is already known by their sign-in email (the members table), so friends are people on this Pip, and nobody ever types or says an email. Who's here: Matt (owner) and Ellie; Griffin and Dana have asked for their own Pips.

**First: invite Griffin and Dana** (Matt, in settings → People: their email and the name Pip should use). Check that the Cloudflare Access policy lets their emails sign in too, or Access stops them before Pip's invite check. Members get `MEMBER_DAILY_CHATS` (150) chats a day.

**Friends**
- [ ] Migration: `friends` (user_id, friend_id, name_for_friend, status pending/accepted, created_at), one row each way, so each side picks their own name for the other ("Dad", "Griffin")
- [ ] Settings → Friends: pick from people on this Pip by name → a request. Their Pip asks next time they're around ("Matt wants to connect Pips. Okay?"), answered by voice (a new express field) or a tap. Both sides must agree
- [ ] The owner sees every friendship and can remove one; a member under 18 (a flag on the member, set by the owner) can only add friends the owner approves
- [ ] Friend names go in the live prompt, so "tell Griffin…" resolves to the right person

**Messages**
- [ ] "Hey Pip, tell Griffin I'm proud of his game today" → express field `message: { to, text }` (to = a friend's name; anything else, Pip says it doesn't know them). Saved in a `messages` table (from, to, text, created_at, delivered_at) with `user_id`, like every table
- [ ] Delivery rides on the existing 30-second `/api/reminders` check-in (no new polling), and a push notification when none of their screens is open (same VAPID path as reminders)
- [ ] Their Pip says "Message from Dad: I'm proud of your game today!" in Pip's voice: the exact words, with only "Message from…" added. Shown as a card too, so it's not missed if the sound is off. Waits while they're busy, private, in a game or a video
- [ ] Replying works naturally ("tell him thanks!"); a "what messages do I have?" question reads any they missed
- [ ] Short (about 300 characters), text only, upbeat; kept 30 days, then deleted
- [ ] Later, with M8 recognition: hold a message until Pip actually sees them, then deliver it
- [ ] Later, only if someone runs their own separate Pip server: friend codes or links between servers (not needed for family)

Done when: I say "tell Griffin dinner's ready" and his Pip says "Message from Dad: dinner's ready!" within a minute, and he can answer back by voice.

### Answers and lookups
- [x] Answers questions like an assistant, not just chat (prompt)
- [x] Web search for live info (weather, scores, odds, news) via Anthropic's server-side tool; location from Cloudflare; Pip says "let me check" while it searches
- [ ] Searches take ~5–7 s with Haiku. If that drags, try a dedicated weather API tool (fast, free) or Sonnet for search-heavy questions

## Trigger wishlist (from Matt, Dec 7, 2026)
Things that could set Pip off, sorted against what exists. **Motion triggers (N1, N3–N7 and anything else that needs the motion sensor) are parked: motion senses were switched off Dec 7.** Status: ✅ built (needs testing) · ◐ partly there (the reaction or the sensing exists, not both) · ⏳ already in a milestone · 🆕 new. "iPhone" notes what Safari allows a web page there.

**Phone**
| # | Trigger | What Pip does | Status | Notes |
|---|---|---|---|---|
| N1 | Laid face-down | Eyes close and it sleeps; "Hello? It's dark!" when flipped back | 🆕 | Easy from the motion sensor (which way gravity points). The existing dark/light version can't run on an iPhone (no light sensor) |
| N2 | Rotated portrait ↔ landscape | Eyes spin: "Whoa, the world turned!" | ✅ | Built Dec 7: the eyes spin (fx `spin`) with a sign; at most every 20 s |
| N3 | A small bump on the desk | Startles, peeks around: "Who's there?" | 🆕 | One sharp jolt while resting; shake needs four. Must not fire when you set the phone down |
| N4 | Slow rocking | Eyes droop, sways to sleep | 🆕 | Slow regular tilt back and forth |
| N5 | Dropped (free-fall, impact) | "AAAH!" then sheepish | 🆕 | Free-fall is easy to spot. Test by dropping it onto a bed |
| N6 | Carried for 30+ seconds | Looks around: "Where are we going?" | ◐ | Pickup and held time exist; the 30-second reaction is new |
| N7 | Plugged in after 9pm | Bedtime: nightcap, sleepy eyes | ◐ | Nightcap after 9pm exists; iPhone can't tell Pip it's plugged in |
| N8 | Wi-Fi drops | Confused, sign "Lost my brain…" | ✅ | Built Dec 7: online/offline events; the sign stays up until it's back |
| N9 | Wi-Fi returns | Relieved: "I'm back!" | ✅ | Built Dec 7 |
| N10 | Screen back after an hour+ away | "Oh, you're back!" and a wave | ◐ | Morning hello covers the first open of the day; the hour-away version is new (and M8's "back" will do it by sight) |

**Time**
| # | Trigger | What Pip does | Status | Notes |
|---|---|---|---|---|
| N11 | Top of the hour | Soft chime, glances at the clock if showing | ✅ | Built Dec 7: 8am–9pm, plus a glance up if the clock is showing |
| N12 | Noon | Lunch thought bubble with a pizza | ✅ | Built Dec 7: 12:00–12:45, pizza bubble and "Lunch time?" |
| N13 | 5pm on a weekday | "Quitting time!" and a celebration | ✅ | Built Dec 7: weekdays 5:00–5:45pm, home and work |
| N14 | Friday afternoon | Party hat and a little dance | ✅ | Built Dec 7: Fridays 1–5pm |
| N15 | Monday morning | Groans, reaches for the coffee mug | ✅ | Built Dec 7: Mondays 7–11am, groan then coffee mug |
| N16 | Midnight | Yawns: "Tomorrow already?" | ✅ | Built Dec 7: 12:00–12:15am, only if Pip is awake |
| N17 | Sunset | Eyes warm toward amber for the evening | 🆕 | Weather data has sunset; tint the eye color gently |
| N18 | Still up after 11pm | "Late night?" gentle nudge | ◐ | A grumpy poke after midnight exists; a kind nudge on first touch after 11 is new |
| N19 | A birthday it knows | Party hat, confetti, a little dance, "Happy birthday!" | ✅ | Built Dec 7: Claude uses act `birthday` once on the day when memory has their birthday |
| N20 | Christmas season | Santa hat | ✅ | Built Dec 7: Santa hat on by itself Dec 1–26; act `christmas` (snow and a dance); Christmas Eve and Christmas Day moments with sleigh bells |
| N21 | Halloween | Witch hat, a "Boo!" | ✅ | Built Dec 7: witch hat Oct 24–31; act and moment `halloween` (hides, pops up, confetti) |
| N22 | New Year's Eve | Countdown on the sign, confetti at midnight | ✅ | Built Dec 7: 10-second countdown from 23:59:50 if Pip is open (wakes it up), then confetti; party hat Dec 31–Jan 1 |
| N23 | Thanksgiving | Pilgrim hat, thankful heart eyes | ✅ | Built Dec 7: pilgrim hat Thanksgiving week; act and moment `thanksgiving` |
| N24 | Valentine's Day | Heart eyes | ✅ | Built Dec 7: heart eyes and a heart bubble once on Feb 14 |

**Weather** (Open-Meteo data is already fetched every 30 minutes)
| # | Trigger | What Pip does | Status | Notes |
|---|---|---|---|---|
| N25 | Thunderstorm | Flinches at lightning flashes, rumble sound | ◐ | Storm → umbrella exists; flashes and rumble are new |
| N26 | Over 95°F | Sweat drop, fanning, sunglasses | ◐ | Sunglasses on clear days exist; heat version new |
| N27 | A sudden big temperature drop | Shivers, scarf | ◐ | Cold → scarf and shivers exist; "sudden drop" needs the last reading kept |
| N28 | First snow of the season | Wide-eyed delight | ◐ | Snow → scarf exists; "first of the season" needs a remembered date |
| N29 | Windy | Eyes sway side to side | ✅ | Built Dec 7: wind ≥ 20 mph (Open-Meteo `wind_speed_10m`), at most every 3 hours |
| N30 | A favorite team plays | Team color; cheers or groans at scores | 🆕 | Bigger: team from memory, schedule and scores by web search, periodic checks cost Claude calls |

**Sound** (needs the always-on mic from the wake word; one mic stream, see the iOS rules)
| # | Trigger | What Pip does | Status | Notes |
|---|---|---|---|---|
| N31 | Music nearby | Bobs to the beat | ⏳ | "Beat detection" in M5 and M7 |
| N32 | Clapping | Takes a bow | ◐ | A loud bang already startles it; tell a clap pattern from a bang |
| N33 | A whistle | Whistles back | 🆕 | A pure tone is easy to spot from the mic stream |
| N34 | Laughter | Laughs along | 🆕 | Needs an on-device sound classifier (one small model covers N34–N36 and N38) |
| N35 | A sneeze | "Bless you!" | 🆕 | Classifier |
| N36 | A cough | "You okay?" | 🆕 | Classifier |
| N37 | Shouting | Winces | ◐ | Loudness exists (startle); "loud for a while" is new |
| N38 | Someone sings | Hums and sways | 🆕 | Classifier |
| N39 | Knocking | Looks toward it: "Come in?" | 🆕 | Knock pattern from the mic stream; may mix up with clapping |
| N40 | Whispering | Whispers back and dims | 🆕 | Hard to detect reliably; low priority |

**Talk** (mostly Claude's judgment, steered by the prompt; the face pieces mostly exist)
| # | Trigger | What Pip does | Status | Notes |
|---|---|---|---|---|
| N41 | "Thank you" | Blushes; eyes shrink and bounce | ✅ | Built Dec 7: act `shy` (new pose); Claude uses it when thanked |
| N42 | "Good night" | Yawns, nightcap, falls asleep | ✅ | Built Dec 7: act `goodnight`; the app puts Pip to sleep once it finishes talking |
| N43 | Frustration or swearing | Calm eyes, offers a breathing break | 🆕 | Prompt guidance; a breathing animation would be new |
| N44 | You tell a joke | Rim-shot, then an eyeroll or a laugh | ◐ | Eyeroll act exists; rim-shot sound new |
| N45 | "How am I doing?" | Sums up today from memory and reminders | ✅ | Works as a normal chat: memory and reminders are in the prompt |
| N46 | You mention a birthday or deadline | Remembers it, brings it up in time | ◐ | Remembering works; bringing it up on its own needs Claude to also set a reminder (prompt nudge) |
| N47 | You sound stressed or sad | Soft eyes, no jokes, listens first | ◐ | Prompt guidance; check how Pip handles it now |
| N48 | A focus session ends | Celebrates and suggests a break | ✅ | "Break time! Nice focus session." |
| N49 | You compliment Pip | Shy: one eye shrinks, looks away | ✅ | Built Dec 7: same act `shy` |
| N50 | You tease Pip | Playfully grumpy | ◐ | Grumpy face exists; Claude decides |
| N51 | Back after days away | "I missed you" and a recap | ◐ | Memory has past chats; the "days away" trigger is new |
| N52 | "Shh" or "quiet" | Mouth closes, dims for 10 minutes | ✅ | Built Dec 7: express `quiet_minutes` turns on busy mode, which ends by itself (`rf_quiet_until`) |
| N53 | "Do a trick" | Picks one it hasn't done today | ◐ | Acts exist; "not today yet" tracking is new |
| N54 | A long chat (10+ turns) | Gets cozy: "Tea break?" | ✅ | Built Dec 7: the browser counts their messages per conversation; the nudge is in the live prompt at 10 and 30 |

**Play**
| # | Trigger | What Pip does | Status | Notes |
|---|---|---|---|---|
| N55 | A fly buzzes by | Tap it to swat it; tally on the sign | ◐ | The fly exists (Pip swats it itself); tapping it and the tally are new |
| N56 | "Play Simon" | Color-sequence memory game | 🆕 | A new on-screen game like tic-tac-toe |
| N57 | "Play hangman" | Word-guess game on screen | ✅ | Built (word games) |
| N58 | "Reaction test" | Tap when the eyes change color | 🆕 | Small on-screen game |
| N59 | "Flip a coin" / "roll the dice" | Animated result | ✅ | Built Dec 7: the Worker picks the result (Claude can't fudge it); a flip or shake, then 🪙/🎲 on the sign |
| N60 | Shake after asking a question | Magic 8-ball answer | ◐ | Shake detection exists; the 8-ball mode is new |
| N61 | "Help me sleep" | Counts sheep and dims | 🆕 | New behaviour; pairs with quiet hours |
| N62 | You play every day | Streak trophy on the sign | 🆕 | A per-device play streak |

**Quick wins** (small, no new sensing): N2, N8, N9, N11, N12–N16, N24, N29, N41/N49, N52, N54, N59 — all built Dec 7, 2026 (`public/moments.js`, new behaviours in `personality.js`, `quiet_minutes` / `toss` / act `shy` in the worker). Test list:
- [ ] Turn the phone between portrait and landscape: the eyes spin, "Whoa, the world turned!"
- [ ] Airplane mode on: "Lost my brain…" stays up; off: "I'm back!"
- [ ] On the hour (8am–9pm): a soft chime
- [ ] "Shh": "Okay, shh", headphones on, back by itself after 10 minutes (or say "shh for 2 minutes" to test)
- [ ] "Flip a coin" and "roll a die": the eyes flip or shake, the sign shows the same result Pip said
- [ ] "Thank you, Pip!" or a compliment: shy face
- [ ] Ten messages in one chat: Pip suggests a tea break, once
- [ ] Lunch, quitting time, Friday, Monday and windy happen on their own at the right times (keep an eye out through the week)
**Bigger projects:** holidays and costumes (N19–N23, new props), a sound classifier (N34–N36, N38), Simon and the reaction test (N56, N58), a favorite team (N30).

## Wishlist
- [x] **Guided meditation** (built Dec 7, 2026): "Hey Pip, let's meditate" → Pip asks how long (1–30 minutes), Claude writes the script in the express `meditate` field, the Worker fits the pauses to the time (`src/meditation.js`), and the browser reads it slowly (`public/meditation.js`) with the eyes low and the whole face breathing (pose `meditate`, 8-second breaths), a chime to start and end, and a timer chip. No mic while it runs; a tap anywhere stops it
  - [ ] Try a 3-minute one on the iPhone: the voice pace, the pauses, the breathing, a tap to stop, and the wake word coming back afterwards
- [x] ~~The Daily Calm~~ dropped (Dec 7): no public API, licensed content
- [x] **Daily journal** (built Dec 7, 2026): "Hey Pip, I want to remember some stuff from today" → a question or two → express `journal` saves it (migration `0007`, `src/journal.js`, per person and profile; home sees all, work only work). "What did I write last week?" / "reflect on my year" → express `journal_look` → the browser asks again with `journalRange` and the entries go in the live prompt for that turn. "My journal" page in settings: grouped by month, delete, download as text
  - [ ] Try it: journal twice in one day (Pip shouldn't repeat), then "what did I write today?", then the journal page
- [ ] Installable desktop app: web app manifest + icons so Edge/Chrome offer "Install Pip", plus Window Controls Overlay so the face fills the title bar and only the min/close buttons show. Hide the chat box in small windows (talk by holding the face). Until then: `msedge --app=<url> --window-size=420,360`

## Ideas to think through (Matt, Dec 31, 2026) — not started
- [x] **Hourglass timer** (built Dec 31): any running timer turns the screen into a pixel-sand hourglass in the eye colour (`public/sand.js` physics, `public/sandview.js` drawing). A gate at the neck lets grains through on schedule (`grainsDue()`), so the top empties exactly at the end; a reload mid-timer rebuilds the split. Pip peeks up from the bottom watching it (portrait) or sits beside it (landscape). Setting: "Show timers as an hourglass". Still to try: flip the phone to restart.
- [x] **Portrait first** (Dec 31): in landscape the face now sits between the top buttons and the bottom controls, and both fade away when Pip is idle (a tap brings them back); captions keep room so they never cover the eyes.
- [x] **Touch toy** (built Dec 31): "Hey Pip, let's play with sand" (express `game: 'sand'`): coloured bands pour in; tilt to pour (iPhone asks for motion access on the first touch), drag to push, tap to splash; × or Escape closes, and it puts itself away after 10 minutes untouched. Grain size setting: Fine 4 pt / Medium 6 pt (default) / Chunky 9 pt. Not built: bouncing logo, dropping balls.
  - [ ] Try on the iPhone: grain sizes, tilt (Allow motion), a 2-minute timer from start to ring
- [ ] **Native iPhone app?** Measured Dec 30 after Haiku thinking was turned off: words in ~1.3 s, voice ~1 s later; the wait is Claude plus the voice service, which a native app wouldn't speed up. What native would fix: the mic and wake word (no Safari mic refusals, can listen while locked/backgrounded), rotation lock, keep-awake, instant on-device voice as an option. Cost: Apple developer account, builds from the Mac Mini, TestFlight for Ellie/Griffin/Daniel. Middle path: a thin native shell (e.g. Capacitor) that loads pip.saltmarshai.com so web updates stay instant, plus native mic/rotation. Decide after a week of `wake_log`.

## Open decisions
- Which device it lives on
- Speech providers (M3)
- Model: Haiku by default; the Brain setting (M6) switches to Sonnet to compare. Maybe Sonnet only for search-heavy or game turns later
- ~~Final wake phrase~~ Decided Dec 7, 2026: "Hey Pip" (the "Pip Pip" spellings were dropped)
- Calendar source for busy mode: ICS feed vs Microsoft Graph (M9)
- YouTube search: YouTube Data API vs Pip's web search (M11)
- Micro-servo stand vs the sturdier MG996R build (M10, on hold)

## Cost notes
Text chat with Haiku 5.5 ($0.10 / $0.50 per million tokens in/out) is about $0.0005 per exchange; Sonnet 5.5 ($2 / $10) about $0.01, less with the prompt cache (Dec 2026 prices). Voice adds speech provider costs. Camera frames are the expensive part, so they stay on request. The idle engine, wake word, sound reactions, presence detection and face recognition all run on the device and cost nothing per use.

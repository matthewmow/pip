# CLAUDE.md

Context for Claude Code working in this repo.

## What this is
A robot face web app with Claude as its brain. One Cloudflare Worker serves static files from `public/` and handles `/api/*`. Roadmap and status live in `PLAN.md`; update its checkboxes as milestones land.

## Stack and conventions
- No build step and no front-end framework: vanilla ES modules in `public/`. Keep it that way unless there's a strong reason.
- `public/face.js` is the face engine. Its returned API (`set`, `speak`, `setMouthSource`, `look`, `play`, `poke`, `blink`, `setFollow`, `setColor`, `current`, `speaking`, plus the behaviour building blocks `setBase`, `pose`, `prop`, `clearProps`, `flipPage`, `gesture`, `think`, `fly`, `gum`, `fx`, `wink`, `holdBlink`, `mouthOpen`, `hide`, `sign`, `clock`, `reset`) is the contract the app depends on; extend it, don't break it. Poses (`POSES`) are face shapes for behaviours only, never emotions.
- `public/personality.js` is Pip's idle life: behaviours (each `{ levels, weight, cooldown, when?, act?, activity?, run(face, wait) }`), a once-a-second scheduler, boredom levels (awake → bored → drowsy → asleep; quiet hours 22–6), and `perform()` for Claude's `act`. A behaviour may only touch the face through the building blocks, and stopping one always calls `face.reset()`.
- `ACTS` in `src/worker.js` must match the behaviours marked `act: true` in `personality.js` (a test enforces this). The browser sends `activity` (what Pip was just doing) and `onboarding` with each chat.
- Emotion names must match between `EXPR` in `public/face.js` and `EMOTIONS` in `src/worker.js` (the worker omits `listening`). A test enforces this.
- Claude is called only from the Worker, never from the browser. Secrets (`ANTHROPIC_API_KEY`, `ACCESS_TOKEN`) are Worker secrets or `.dev.vars` locally; never commit them.
- Claude replies through the forced `express` tool so output is always `{ say, emotion, look? }`. New behaviours (memory writes, camera requests) should be new tool fields or tools, not free-text parsing.
- Replies are spoken aloud: keep the system prompt steering toward short, plain text.

## Updates reach open screens by themselves
- `/api/health` returns `version` (the deploy's id from the `CF_VERSION_METADATA` binding). Open Pip screens check it every 5 minutes and whenever the app comes back to the front, and reload themselves once Pip is idle (not talking, listening, ringing, typing, or touched in the last 45 s). The conversation carries over through `sessionStorage` (`rf_conv`), and Pip says it got an upgrade.
- `public/_headers` sets `Cache-Control: no-cache` so a reload always revalidates (unchanged files are cheap 304s).
- If a new feature has a state that a reload would interrupt (a game in progress, a video playing), add it to `idleEnoughToReload()` in `app.js`.
- Prompt skills (`src/skills.js`) are live on the very next message after a deploy, with no reload at all.

## Commands
- `npm run dev` — local server at http://localhost:8787 (needs `.dev.vars`)
- `npm test` — Worker tests with Claude mocked
- `npm run deploy` — deploy to Cloudflare
- `npm run tail` — live Worker logs

## Memory and streaming
- Memory is D1 (binding `DB`, schema in `migrations/`, code in `src/memory.js`). Every memory path must keep working when `env.DB` is absent.
- Schema changes go in a new numbered migration file; never edit an applied one. Apply with `npx wrangler d1 migrations apply pip-memory --local` / `--remote`.
- The browser uses `stream: true`; the Worker turns Claude's SSE into NDJSON events (`emotion`, `say`, `done`, `error`). Keep `emotion` before `say` in the `express` schema so the face changes first.
- Web search (Anthropic's server-side `web_search` tool) is on unless `WEB_SEARCH` is `"off"`. With it on, `tool_choice` is `auto` so Claude can search first; the prompt insists on ending with `express`, and a plain-text answer is used as a fallback. Haiku takes `web_search_20250305`; newer Sonnet/Opus take `web_search_20260209`.
- `remember` / `forget` never go to the browser (`forBrowser()` strips them).
- `src/worker.js` must export only functions and objects: workerd treats named exports as entrypoints (a test enforces this).

## Home/work profiles and skills
- Each device is home or work (`rf_profile` in the browser, sent as the `x-pip-profile` header by `authHeaders()`; the Worker reads it with `profileFrom()` in `src/profiles.js`). Facts have a `scope` ('home' | 'work' | 'both'); conversations, reminders and presence have a `profile` (migration `0005`). Home sees every fact, work only 'work' and 'both' (`factsVisible()`); every memory query that reads or deletes facts must use it. Per-profile settings (`PROFILE_KEYS` in `settings.js`) are stored as `work.<key>` for work.
- Every ability is a skill in `src/skills.js` (`SKILLS`). Prompt skills add instructions through `skillsPrompt()`, which goes in the cached `stable` part of the system prompt (`systemParts()` in the worker). Anything that changes per turn (time, reminders, the rock-paper-scissors throw) goes in `live`, never `stable`. List new skills in PLAN.md's Skills table too.
- `EYE_COLORS` in `skills.js` must match `COLORS` in `public/face.js` (a test enforces this).
- Games run in the browser (`public/games.js`); Claude starts one with the express `game` field (`GAMES` in `skills.js` must list only games the app runs). Videos: express `video.url` (validated to a YouTube id by `youtubeId()`) and `stop_video`. Weather (`src/weather.js`) and the latest diary entry (`src/diary.js`) go in the live prompt.
- Word games (`public/wordgames.js`): 20 questions, hangman, riddles, a story built together and mad libs. Claude starts or updates one with the express `wordgame` field (`cleanWordGameReply()` in `skills.js` validates it; `WORD_GAMES` must match the module's list, a test enforces this). The browser holds the secret, counts questions and hints, and runs hangman letters and every mad-libs word with no Claude call; `wg.state()` goes with each chat as `wordgame`, and the Worker cleans it (`cleanWordGameState()`) and puts it in the `live` prompt only (it contains secrets). Mad libs never goes to Claude. The typing row stays up while one is open (`gameOn`). Keep Pip upbeat in games: no mean or gross content.
- Brain: the browser sends `brain` ('smart' for Sonnet); `chooseModel()` only honours it for the owner.

## Clock and senses
- The floating clock is a skill: Claude sets the express tool's `clock` field (`{ show, format?, seconds? }`, formats in `CLOCK_FORMATS` in `skills.js`, which `face.js` must understand; a test enforces this). The browser calls `face.clock()`, which draws the time above the face in the eye color, tucks the face in below and peeks around it now and then. It survives reload through `rf_clock` in localStorage, and `reset()` doesn't clear it. The browser sends `clock: true` with each chat while it's showing, so the live prompt can say so.
- `public/senses.js` turns phone sensors into events (pickup, putdown, shake, tilt, plugged, unplugged, low, critical, full, dark, light) with no Claude calls; `feel()` in `app.js` reacts through the face building blocks and signs. The detectors are pure functions with tests in `test/senses.test.js`. The setting is `rf_senses` (per device, default on). iPhones need a tap to grant motion access, so `startSenses()` waits for the first click. Never react while Pip is busy (chatting, game, video, busy or privacy mode).

## Sign-in, settings and voice
- One Pip per person: every route calls `whoIs()` (worker) → `authorize()` then `resolveUser()` (`src/people.js`): uid `'owner'` for `OWNER_EMAIL` (and for token/open mode), the member's email for invited people, else 403 `not_invited`. Every table has `user_id` (migration `0004`; settings and usage have it in the primary key), and every query in `memory.js`, `settings.js` and `reminders.js` takes `uid` and filters by it. New tables and queries must do the same.
- Every `/api` route except `/api/health` goes through `authorize()` in `src/auth.js`: Cloudflare Access JWT (`POLICY_AUD` + `TEAM_DOMAIN`), then the `ACCESS_TOKEN` fallback, else open (local dev). Workers with static assets don't get `ctx.access`, so the JWT is verified by hand with WebCrypto.
- Synced settings: `settings` table (migration `0002`), keys validated in `src/settings.js` (`personality`, `color`, `speak`, `voice`, `onboarded`, `nudges`, `brain`). The browser caches them in localStorage (`SYNCED` map in `app.js`); the fallback browser voice (`rf_voice`) stays per device.
- Reminders (`src/reminders.js`, migration `0003`): Claude sets them with the express tool's `remind` / `timer` / `cancel` fields; the chat handler saves them before the `done` event and returns `reminders` / `cancelled` to the browser. Open screens poll `/api/reminders` every 30 s (which also checks in to `presence`) and ring them; the minute cron (`scheduled`) pushes due reminders only when no screen checked in within 75 s. Pushes are payload-less VAPID (keys generated on first use, stored in `app_kv`); `public/sw.js` fetches `/api/push/pending` for the text.
- Hosted voice: `POST /api/tts` → Workers AI `@cf/deepgram/aura-2-en` (MP3). `voice.js` fetches each sentence as it's pushed, plays via Web Audio, exposes `level()` for the mouth, and falls back to `speechSynthesis` per sentence on any failure (rests 10 min after 429/503). Daily character cap in the `usage` table.

## Follow-ups (keeping a conversation going)
- After Pip answers something you *said* (hold-to-talk or the wake word, not typing), the 400 ms reconciler in `app.js` opens a short speech-recognition window with `startListening({ auto: true, follow })` once Pip has been quiet for `FOLLOW_SETTLE_MS`, so you can keep talking without "Hey Pip Pip". Claude steers it with the express `expect_reply` field: true (about a 9 s window) after a question or offer, false (no window) when the conversation has ended, absent (about a 5 s window). Any message sent clears the pending window; nothing heard closes it silently and the wake word takes the mic back; `FOLLOW_MAX` follow-ups in a row stops a noisy room from looping (games are exempt: while a word game or tic-tac-toe is on, the lines the games speak themselves keep the window going, via `armForGame()`, so mad libs and 20 questions can run entirely by voice). It is a courtesy, so errors are silent (see `window.followInfo()` for the last outcome). Setting `rf_followup` (per device; on at home, off at work by default). It only runs when the wake word is on, and it is one more mic reopen per reply: keep it going through the same reconciler, never a mic of its own.

## Test builds
- A branch on Cloudflare builds as a preview version of the same Worker at `<alias>-pip.<account>.workers.dev` (needs the non-production build command to be `npx wrangler versions upload`, set in the dashboard). Previews share production's D1 and secrets, so keep schema changes out of test branches. `isTestBuild()` in `public/channel.js` (tested) recognises previews and localhost, and `createFace({ outline: true })` then draws the eyes as hollow outlines so a test build is obvious at a glance. Production (`pip.saltmarshai.com` and plain `pip.<account>.workers.dev`) never does.
- Cloudflare Worker Previews (`wrangler preview`, a `previews` block) were tried and dropped as more trouble than they were worth. Test locally (`npm run dev`, `npm test`) and merge to `main`; `stable` is the Beta 1 rollback branch. Do not add a `previews` block.

## Landscape and the desk display
- Portrait is the reference layout and must not change. Landscape on a phone (`(orientation: landscape) and (max-height: 520px)`) is treated as a desk display: after `TUCK_AFTER_MS` of quiet the typing row tucks away (`#bottom.tucked`) and the face gets the whole height (about a third bigger), while the caption stays and floats over the bottom of the face. The rules are the pure functions in `public/layout.js` (tested in `test/layout.test.js`); `updateTuck()` in `app.js` applies them and `bottomInset()` eases the face's room smoothly. Anything new that needs the typing row up (a panel, a game, a prompt) must be added to the `barTucked` inputs.
- Video split: in landscape a playing video takes the left half (`.video` override at the END of `styles.css`, so it beats the base rules) and Pip takes the right half. `face.js` takes `opts.sideInset` (`{left,right}` px, via `areaX()`), so the face scales and centres in what's left and pointer-follow uses the same region; `sideInset()` in `app.js` eases toward half the width while `videoSplit()` is true. In split mode Pip stays fully visible (`face.hide(0)`) and mostly looks toward the video; portrait keeps the old peek-over-the-strip behaviour unchanged.
- The screen stays awake for as long as Pip is open (`holdScreen(true)` on load, on every return to the foreground and on any tap), not only while the wake word listens. It stays on overnight too; quiet hours do not release it.

## One microphone, and iOS audio routing
These rules are what make the wake word and Pip's voice coexist on an iPhone. Breaking any one of them makes Pip go silent, or makes iOS ask for the microphone over and over.
- Only one thing holds the mic at a time: the wake word (`wake.js`) or speech recognition (`voice.listen`). The 400 ms reconciler in `app.js` is the only place that decides which; behaviours and features must not open a mic of their own.
- Holding the mic puts the page in a play-and-record audio session, where iOS routes Pip's own voice to the earpiece (quiet or silent) and lingers there for a moment after the mic closes. No web API forces the speaker while recording, so **the mic is released whenever Pip talks**, and `voice.audioMode('record' | 'play')` names the mode: `'record'` before any `getUserMedia`, `'play'` only once nothing is capturing (setting it while a mic track is live ends that track).
- `wake.js` keeps one AudioContext for the life of the page and suspends it; closing one mid-reply cuts off the reply's own audio.
- iOS only opens the mic inside a user gesture, and the gesture lapses after a few seconds, so `wake.start()` opens the mic *before* loading the ~10 MB model and never runs on page load: `wake.arm()` waits for the first tap (state `'armed'`). A refused resume goes back to `'armed'`, not `'error'`.
- Every spoken reply costs one mic reopen, which can mean a permission prompt. Don't add more: at most one permission request per tap (motion access waits for a later tap than the mic), and keep the settle delay before the wake word takes the mic back. Adding Pip to the Home Screen makes the grant stick.

## Next up
See PLAN.md for the roadmap. Voice, streaming, memory, M4b (Access sign-in, synced settings, hosted voice), M5/M5b (personality, reminders, push), M6 (profiles, skills), M7 (wake word) and M11 (fun pack, word games) are built and live. Deploys run automatically on every push to main via Workers Builds (migrations first). Next: M8 (camera, planned for the evening of 2026-12-07) and M9 (calendar).

## Where we left off (handoff, 2026-12-07)
- Owner: Matt (career coach, builds Pip alone, works on Windows PowerShell: use `npx.cmd`, not `npx`, or `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`). Prefers changes pushed straight to `main` ("just make it go live") and plain, short explanations.
- Live on `main` (merge `e5b7a15`): word games (20 questions, hangman, riddles, story time, mad libs), the follow-up listening window (`expect_reply`, `rf_followup`, games exempt from `FOLLOW_MAX`), landscape video split, outline eyes on localhost only. 105 tests pass.
- **Not yet tried on a real iPhone:** the follow-up window. Test by voice with the wake word on: a plain answer should leave a ~5 s window, a question or offer ~9 s (`window.followInfo()` shows the last outcome). Tune `FOLLOW_SETTLE_MS`, `FOLLOW_WINDOW` and `FOLLOW_GIVE_UP_MS` in `app.js` from what Matt reports.
- **Rollback:** branch `stable` (commit `3bde332`) is Beta 1. A local-only tag `beta-1` exists in the cloud session, not on GitHub; Matt can run `git tag beta-1 3bde332 && git push origin beta-1` himself.
- **Cloudflare previews were tried and abandoned** (Worker Previews needs a `previews` block, per-preview secrets, and the build kept failing). "Builds for Preview branches" is now off in the dashboard. Do not add a `previews` block (an earlier draft had a missing comma that would have broken production deploys). Test with `npm run dev` / `npm test`, then push to `main`. Leftover branches `previews`, `preview-test`, `followup` can be deleted.
- Still open from the mic punch list: F (landscape mic) and G (motion sensors re-enabled after the mic fix) untested; A2 (a tap on the face doesn't open the mic, a hold does) and E (ear icon looks lit after reopening, first tap re-prompts) are minor.
- Not done: Beta 1 note in PLAN.md. Ideas Matt has not approved yet: rest hosted TTS until reset after a 502/quota error; let quiet hours release the screen wake lock; a Cloudflare budget alert; hangman reverse mode (Matt picks the word, Pip guesses). Pip must stay upbeat: no "Pip has a bad day" content.

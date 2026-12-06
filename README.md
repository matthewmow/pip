# Pip, a robot face

A glowing robot face for an old phone, tablet or spare screen, with Claude as its brain. You talk to it; Claude answers and picks the expression the face shows while it "says" the reply.

It runs as one Cloudflare Worker: the Worker serves the face (plain HTML, CSS and JS in `public/`) and handles `/api/chat`, which calls the Claude API with the key kept server-side.

**Live at:** https://pip.saltmarshai.com (also pip.zpkyqv8smn.workers.dev)

**Status:** built: face, text brain, voice, long-term memory, sign-in with settings synced across devices and one hosted voice, the personality engine, reminders and timers, one Pip per person, and home/work modes with busy and privacy modes and party-trick skills. Next: wake word, then calendar, fun pack and camera (pan-tilt stand on hold). Every ability is a skill: see the Skills table in [PLAN.md](PLAN.md).

## Run it locally

```bash
npm install
cp .dev.vars.example .dev.vars   # then paste your Anthropic API key into .dev.vars
npx wrangler d1 migrations apply pip-memory --local   # memory + settings tables in the local database
npm run dev                      # http://localhost:8787 (the hosted voice uses Workers AI remotely, so stay logged in to wrangler)
npm test                         # tests (Claude is mocked, no key needed)
```

## Deploy

**Automatic:** the `pip` Worker is connected to this repo with Cloudflare Workers Builds. Every merge or push to `main` runs `npx wrangler d1 migrations apply pip-memory --remote && npx wrangler deploy`, so database migrations and code ship together. The manual steps below are for a fresh setup or a deploy from your own machine.

```bash
npx wrangler login
npx wrangler secret put ANTHROPIC_API_KEY
npx wrangler d1 migrations apply pip-memory --remote   # first time, and whenever migrations/ changes
npm run deploy
```

### Sign-in (Cloudflare Access)

Access is what stops anyone who finds the URL from spending your API credits, and it gives you the same Pip on every device.

1. Cloudflare dashboard → **Workers & Pages** → **pip** → **Access** tab → **Protect this Worker behind Access**.
2. Scope **All traffic**. Policy: **Cloudflare account members** (just you), or an email policy with only your address.
3. Set a long session (for example 1 month) so a dedicated Pip phone stays signed in. Apply.
4. In **Zero Trust → Access → Applications**, open the Pip app and copy its **AUD tag** and your **team domain** (`https://<team>.cloudflareaccess.com`).
5. Put both in `vars` in `wrangler.jsonc` (`POLICY_AUD`, `TEAM_DOMAIN`; neither is secret) and `npm run deploy`.

The Worker checks the signed `Cf-Access-Jwt-Assertion` header on every `/api` call (signature, audience, issuer, expiry). Settings shows who's signed in and a **Sign out** link.

The old shared `ACCESS_TOKEN` secret still works as a fallback while you switch devices over. Once every device is signed in through Access, remove it: `npx wrangler secret delete ACCESS_TOKEN`.

### Hosted voice

Pip speaks with a Deepgram Aura-2 voice through Workers AI (the `AI` binding), so it sounds the same everywhere. It's billed to your Cloudflare account at $0.03 per 1,000 characters; a typical reply is about 150 characters. `TTS_DAILY_CHARS` caps characters per day (default 30,000); over the cap, or if the voice service fails, Pip falls back to the browser's own voices. Pick the voice in ⚙ settings (40 speakers; default Luna). Set `"TTS": "off"` to always use browser voices.

To use your own domain: Cloudflare dashboard → Workers & Pages → pip → Settings → Domains & Routes → Add custom domain.

On a phone, use "Add to Home Screen" so it opens full screen without browser bars.

## Configuration

| Setting | Where | Default |
|---|---|---|
| `MODEL` | `vars` in `wrangler.jsonc` | `claude-haiku-5-5` (fast, cheap). Try `claude-sonnet-5-5` for a smarter brain. |
| `ROBOT_NAME` | `vars` in `wrangler.jsonc` | `Pip` |
| Personality | Picked in ⚙ settings; defined in `PERSONALITIES` in `src/worker.js` (prompt text plus voice rate/pitch) | Playful |
| Eye color | Picked in ⚙ settings; colors in `COLORS` in `public/face.js` | Cyan |
| `ANTHROPIC_API_KEY` | Worker secret | required |
| `POLICY_AUD`, `TEAM_DOMAIN` | `vars` in `wrangler.jsonc` | empty; set both to require Cloudflare Access sign-in (see above) |
| `ACCESS_TOKEN` | Worker secret | optional fallback while switching to Access; remove afterwards |
| Hosted voice | `AI` binding in `wrangler.jsonc`; `TTS_DAILY_CHARS` (default 30000), `TTS` = `"off"` to disable, `TTS_MODEL` to override | on, Deepgram Aura-2, voice picked in ⚙ settings |
| Synced settings | D1 `settings` table (migration `0002`) | personality, eye color, speak replies, voice follow you to every device; this device's fallback browser voice stays local |
| `WEB_SEARCH` | `vars` in `wrangler.jsonc` (optional) | on; set `"off"` to stop Pip looking things up (billed per search) |
| `EFFORT` | `vars` in `wrangler.jsonc` (optional) | `low`: chat replies are short, so low effort answers fastest |
| Memory | D1 database `pip-memory`, binding `DB` in `wrangler.jsonc` | on; remove the binding to run without memory |

## How it works

```
browser (face, chat box, push-to-talk)
   │  POST /api/chat  { stream: true, messages, conversationId, personality, timezone }
   ▼
Cloudflare Worker ── loads facts + recent summaries from D1 into the system prompt
   │                 └─ Claude Messages API, streamed (forced "express" tool)
   │  newline-delimited JSON: {t:"emotion"} → {t:"say"} pieces → {t:"done"}
   ▼
face changes on the emotion, caption fills in, each finished sentence is sent to
POST /api/tts → Workers AI (Deepgram Aura-2) → MP3, played back to back while the
mouth follows the audio's loudness (browser voices if the hosted voice is off or fails)
(afterwards the Worker saves the exchange and any new facts to D1)
```

Claude must answer through a tool called `express`, so every reply comes back as clean JSON with an emotion from a fixed list. The tool also carries `remember` and `forget` fields, which is how facts get saved the moment you mention them; the browser never sees those fields.

Memory: the browser keeps the last 20 messages as context. In D1, the Worker keeps every message, short facts about you, and a summary of each conversation (written by Claude once a conversation goes quiet for 10 minutes, is cleared, or the page closes). Facts and the last three summaries go into every reply's system prompt. See and edit it all at `/memory`.

## Project layout

```
public/
  index.html   page shell: canvas, caption, chat box, test controls, settings
  face.js      the face engine (no dependencies); createFace() returns the API below
  app.js       chat wiring, push-to-talk, settings, first-run onboarding, test controls, keyboard shortcuts
  personality.js idle behaviours, boredom and sleep, perform() for Claude's act
  voice.js     speech: listen(); say() / createSpeaker() with the hosted voice (Web Audio, prefetch, level()) and browser fallback; sentenceSplitter()
  memory.html  "What Pip remembers" page (+ memory.js)
  styles.css
src/worker.js  static files + /api/chat (streaming) + /api/memory + /api/settings + /api/tts + /api/health
src/auth.js    Cloudflare Access JWT check (and the ACCESS_TOKEN fallback)
src/people.js  who's talking: owner or invited member; invite and remove
src/settings.js synced settings and daily usage counters in D1
src/tts.js     hosted voice: Aura speakers, limits, Workers AI call
src/reminders.js reminders, timers, presence, payload-less web push (VAPID) and the cron
public/sw.js   service worker: shows reminder notifications
public/reminders.js browser side: polling, ringing, notification sign-up
src/memory.js  D1 reads/writes, memory prompt, conversation summaries
migrations/    D1 schema
test/          tests (node:test); memory tests run the real schema on Node's built-in SQLite
```

## Personality

Between conversations Pip has a life of its own (`public/personality.js`): it people-watches, reads with glasses, daydreams, chases a fly, blows bubble gum, has a morning coffee, gets bored, yawns, dozes off and eventually naps (with a nightcap late at night). The longer nobody pays attention, the sleepier it gets; any tap, typing or talking wakes it, and Claude is told what Pip was just doing so it can stay in character. Claude can also add a little performance to a reply (`act`: wave, dance, celebrate, wink, eyeroll, nod, shake, shrug, sneeze, hiccup, peekaboo).

The first time Pip runs it starts asleep. Tap to wake it, and it introduces itself and asks a few questions about you, saving the answers to memory. "Get to know me again" in ⚙ settings runs it again.

Try every behaviour from the test tray (☰ → Behaviours). Add `?life=fast` to the URL to run the idle clock ten times faster.

## More people

Each person who signs in gets their own Pip, with its own memory, settings, voice and reminders. The owner (`OWNER_EMAIL` in `wrangler.jsonc`) invites people by email under ⚙ settings → People, and can remove them (which deletes their Pip's data). Invited people have a daily chat cap (`MEMBER_DAILY_CHATS`, default 150). They also need to get past Cloudflare Access: add their email to the Access policy, or allow any emailed-code sign-in and let Pip's invite list decide.

## Reminders and timers

Ask Pip: "remind me at 3 to send the newsletter", "10 minute timer", "focus for 25 minutes". When a reminder comes due, Pip waves, holds up a sign and says it, with Snooze and Done buttons. Timers count down on the sign; a focus session puts Pip's headphones on and ends with a little celebration. See and delete them on the `/memory` page.

If no Pip screen is open, a cron (every minute) sends a push notification instead. Turn notifications on per device in ⚙ settings (on iPhone, add Pip to the Home Screen first and open it from there). Optional "gentle nudges" (stretch, water) come about every 75 minutes on weekdays, 9 to 6.

## Face API

`face.js` exports `createFace(canvas, { bottomInset, onChange })` and `EMOTIONS`. It's also on `window.face` for poking from the browser console.

```js
face.set('happy')            // neutral happy curious thinking listening surprised sleepy sad grumpy love
face.speak(true)             // mouth moves until speak(false)
face.look(0.6, -0.3, 2000)   // glance (x, y in -1..1) for 2 s
face.play([{ name: 'surprised', dur: 0.4 }, { name: 'happy', dur: 1 }])  // then back to current
face.poke(); face.blink(); face.setFollow(false)
face.setColor('purple')      // cyan blue green purple yellow
face.setMouthSource(voice.level)  // mouth follows audio loudness while speaking (null = random chatter)
face.pose('yawn'); face.prop('glasses'); face.gesture('wave'); face.think('pizza'); face.fx('hiccup'); face.reset()
life.perform('dance')        // personality.js: any behaviour by name (window.life in the console)
```

Test controls: tap ☰. On a keyboard, 1–0 switch moods and space toggles speaking (not while typing).

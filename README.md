# Pip, a robot face

A glowing robot face for an old phone, tablet or spare screen, with Claude as its brain. You talk to it; Claude answers and picks the expression the face shows while it "says" the reply.

It runs as one Cloudflare Worker: the Worker serves the face (plain HTML, CSS and JS in `public/`) and handles `/api/chat`, which calls the Claude API with the key kept server-side.

**Status:** milestones 1–4 built: face, text brain, voice, and long-term memory. Next: personality engine, home/work modes, wake word, camera, and calendar awareness (pan-tilt stand on hold). See [PLAN.md](PLAN.md).

## Run it locally

```bash
npm install
cp .dev.vars.example .dev.vars   # then paste your Anthropic API key into .dev.vars
npx wrangler d1 migrations apply pip-memory --local   # memory tables in the local database
npm run dev                      # http://localhost:8787
npm test                         # tests (Claude is mocked, no key needed)
```

## Deploy

```bash
npx wrangler login
npx wrangler secret put ANTHROPIC_API_KEY
npx wrangler secret put ACCESS_TOKEN     # any long random string
npx wrangler d1 migrations apply pip-memory --remote   # first time, and whenever migrations/ changes
npm run deploy
```

Then open the `*.workers.dev` URL, tap ⚙ and enter the same access token. The token is what stops anyone who finds the URL from spending your API credits. For something stronger, put the Worker behind Cloudflare Access.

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
| `ACCESS_TOKEN` | Worker secret | optional, strongly recommended once deployed |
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
face changes on the emotion, caption fills in, each finished sentence is spoken
(afterwards the Worker saves the exchange and any new facts to D1)
```

Claude must answer through a tool called `express`, so every reply comes back as clean JSON with an emotion from a fixed list. The tool also carries `remember` and `forget` fields, which is how facts get saved the moment you mention them; the browser never sees those fields.

Memory: the browser keeps the last 20 messages as context. In D1, the Worker keeps every message, short facts about you, and a summary of each conversation (written by Claude once a conversation goes quiet for 10 minutes, is cleared, or the page closes). Facts and the last three summaries go into every reply's system prompt. See and edit it all at `/memory`.

## Project layout

```
public/
  index.html   page shell: canvas, caption, chat box, test controls, settings
  face.js      the face engine (no dependencies); createFace() returns the API below
  app.js       chat wiring, push-to-talk, settings, test controls, keyboard shortcuts
  voice.js     browser speech: listen(), say(), createSpeaker() for streamed replies, sentenceSplitter()
  memory.html  "What Pip remembers" page (+ memory.js)
  styles.css
src/worker.js  static files + /api/chat (streaming) + /api/memory + /api/health
src/memory.js  D1 reads/writes, memory prompt, conversation summaries
migrations/    D1 schema
test/          tests (node:test); memory tests run the real schema on Node's built-in SQLite
```

## Face API

`face.js` exports `createFace(canvas, { bottomInset, onChange })` and `EMOTIONS`. It's also on `window.face` for poking from the browser console.

```js
face.set('happy')            // neutral happy curious thinking listening surprised sleepy sad grumpy love
face.speak(true)             // mouth moves until speak(false)
face.look(0.6, -0.3, 2000)   // glance (x, y in -1..1) for 2 s
face.play([{ name: 'surprised', dur: 0.4 }, { name: 'happy', dur: 1 }])  // then back to current
face.poke(); face.blink(); face.setFollow(false)
face.setColor('purple')      // cyan blue green purple yellow
```

Test controls: tap ☰. On a keyboard, 1–0 switch moods and space toggles speaking (not while typing).

# Pip, a robot face

A glowing robot face for an old phone, tablet or spare screen, with Claude as its brain. You talk to it; Claude answers and picks the expression the face shows while it "says" the reply.

It runs as one Cloudflare Worker: the Worker serves the face (plain HTML, CSS and JS in `public/`) and handles `/api/chat`, which calls the Claude API with the key kept server-side.

**Status:** milestone 2 of 6 (text chat with expressions). See [PLAN.md](PLAN.md).

## Run it locally

```bash
npm install
cp .dev.vars.example .dev.vars   # then paste your Anthropic API key into .dev.vars
npm run dev                      # http://localhost:8787
npm test                         # Worker tests (Claude is mocked, no key needed)
```

## Deploy

```bash
npx wrangler login
npx wrangler secret put ANTHROPIC_API_KEY
npx wrangler secret put ACCESS_TOKEN     # any long random string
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

## How it works

```
browser (face + chat box)
   │  POST /api/chat  { messages: [...] }   header: x-access-token
   ▼
Cloudflare Worker ── Claude Messages API (forced "express" tool)
   │  { say: "Oh hi!", emotion: "curious", look?: {x, y} }
   ▼
face.set('curious'), caption shows the line, mouth moves while "speaking"
```

Claude must answer through a tool called `express`, so every reply comes back as clean JSON with an emotion from a fixed list. The conversation lives in the browser tab for now (last 20 messages); memory comes in milestone 4.

## Project layout

```
public/
  index.html   page shell: canvas, caption, chat box, test controls, settings
  face.js      the face engine (no dependencies); createFace() returns the API below
  app.js       chat wiring, push-to-talk, settings, test controls, keyboard shortcuts
  voice.js     browser speech: listen() for speech-to-text, say() for text-to-speech
  styles.css
src/worker.js  static files + /api/chat + /api/health
test/          Worker tests (node:test)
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

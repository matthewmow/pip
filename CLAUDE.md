# CLAUDE.md

Context for Claude Code working in this repo.

## What this is
A robot face web app with Claude as its brain. One Cloudflare Worker serves static files from `public/` and handles `/api/*`. Roadmap and status live in `PLAN.md`; update its checkboxes as milestones land.

## Stack and conventions
- No build step and no front-end framework: vanilla ES modules in `public/`. Keep it that way unless there's a strong reason.
- `public/face.js` is the face engine. Its returned API (`set`, `speak`, `look`, `play`, `poke`, `blink`, `setFollow`, `current`, `speaking`) is the contract the app depends on; extend it, don't break it.
- Emotion names must match between `EXPR` in `public/face.js` and `EMOTIONS` in `src/worker.js` (the worker omits `listening`). A test enforces this.
- Claude is called only from the Worker, never from the browser. Secrets (`ANTHROPIC_API_KEY`, `ACCESS_TOKEN`) are Worker secrets or `.dev.vars` locally; never commit them.
- Claude replies through the forced `express` tool so output is always `{ say, emotion, look? }`. New behaviours (memory writes, camera requests) should be new tool fields or tools, not free-text parsing.
- Replies are spoken aloud: keep the system prompt steering toward short, plain text.

## Commands
- `npm run dev` — local server at http://localhost:8787 (needs `.dev.vars`)
- `npm test` — Worker tests with Claude mocked
- `npm run deploy` — deploy to Cloudflare
- `npm run tail` — live Worker logs

## Next up
M3 voice (see PLAN.md). Browser push-to-talk and speech output are in `public/voice.js`; next is testing on the real device, then streaming replies and swapping in better providers behind the Worker if browser speech falls short. Keep `voice.js`'s `listen` / `say` / `stopSpeaking` API stable so providers can change underneath it.

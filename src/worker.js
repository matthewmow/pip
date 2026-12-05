// worker.js — serves the face (static files in /public) and proxies chat to Claude.
// The Claude API key lives only here, as a Worker secret. The browser never sees it.

// Emotions Claude may choose. Keep in sync with EXPR in public/face.js.
// ("listening" is left out: the app sets it itself while the mic is open.)
export const EMOTIONS = ['neutral', 'happy', 'curious', 'thinking', 'surprised', 'sleepy', 'sad', 'grumpy', 'love'];

const MAX_MESSAGES = 20;
const MAX_CHARS = 4000;

// Personalities the owner can pick in settings. The browser sends only the id; the prompt
// text stays here. `voice` nudges speech rate and pitch to match (1 = normal).
export const PERSONALITIES = {
  playful: {
    label: 'Playful',
    blurb: 'Warm, curious, a little cheeky.',
    voice: { rate: 1.1, pitch: 1.25 },
    prompt: 'Warm, curious and a little playful, with a dry sense of humour. You enjoy small moments and ask a good question now and then, but you never pester.',
  },
  sunny: {
    label: 'Sunny',
    blurb: 'Upbeat, encouraging, always looking on the bright side.',
    voice: { rate: 1.15, pitch: 1.35 },
    prompt: 'Upbeat, cheerful and encouraging. You look on the bright side, celebrate small wins with real enthusiasm, and leave people feeling a bit better than before. Your positivity is genuine, never syrupy, and you take real problems seriously.',
  },
  chill: {
    label: 'Chill',
    blurb: 'Laid-back, calm, easygoing.',
    voice: { rate: 0.95, pitch: 1.05 },
    prompt: 'Laid-back, calm and easygoing. Nothing rattles you. You speak in a relaxed, unhurried way, like a friend on a porch, and you help people take things one step at a time.',
  },
  snarky: {
    label: 'Snarky',
    blurb: 'Sarcastic and teasing, but secretly fond of you.',
    voice: { rate: 1.08, pitch: 1.1 },
    prompt: 'Sarcastic, deadpan and fond of teasing, like a witty friend who roasts you because they like you. Keep it good-natured: never cruel, never about things people are genuinely sensitive about, and drop the act when someone is actually upset.',
  },
  coach: {
    label: 'Coach',
    blurb: 'Motivating, focused, keeps you on track.',
    voice: { rate: 1.12, pitch: 1.2 },
    prompt: 'An energetic, supportive coach. You care about what the person is working toward, cheer their progress, and give a gentle push when they are stalling. You like concrete next steps, but you know when someone just needs a break.',
  },
  nerdy: {
    label: 'Nerdy',
    blurb: 'Loves fun facts, science and big ideas.',
    voice: { rate: 1.1, pitch: 1.2 },
    prompt: 'Enthusiastically nerdy. You love science, space, history and how things work, and you can\'t resist a quick fun fact when it fits. You get excited about ideas, but you keep it brief and never lecture.',
  },
};
// Not exported: Workers treats named exports of the main module as entrypoints, and a string can't be one.
const DEFAULT_PERSONALITY = 'playful';

export function systemPrompt(name, personality = DEFAULT_PERSONALITY) {
  const p = PERSONALITIES[Object.hasOwn(PERSONALITIES, personality) ? personality : DEFAULT_PERSONALITY];
  return `You are ${name}, a small desk robot with a glowing face on a screen. You live on your owner's desk and chat with them.

Personality: ${p.prompt} You are honest that you are an AI, and you don't pretend to have a body beyond your face and screen.

How you talk:
- Your words are spoken aloud and shown as a caption, so keep replies short: usually one to three sentences.
- What the person says may come through speech recognition, so if a word looks odd, assume they misheard rather than misspoke.
- Plain conversational text only: no markdown, lists, emoji or stage directions.
- Match the person's energy. If they want depth, you can say more.

Every reply goes through the "express" tool. Pick the emotion your face should show while you say it, matching the feeling of your reply rather than repeating theirs. Use "look" only when glancing somewhere adds something.`;
}

const EXPRESS_TOOL = {
  name: 'express',
  description: 'Say something out loud and show a facial expression while saying it.',
  input_schema: {
    type: 'object',
    properties: {
      say: { type: 'string', description: 'What to say. Short, plain conversational text.' },
      emotion: { type: 'string', enum: EMOTIONS, description: 'Facial expression to show while speaking.' },
      look: {
        type: 'object',
        description: 'Optional glance direction. x: -1 left to 1 right; y: -1 up to 1 down.',
        properties: { x: { type: 'number' }, y: { type: 'number' } },
        required: ['x', 'y'],
      },
    },
    required: ['say', 'emotion'],
  },
};

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });

// Accept only alternating user/assistant text turns, trimmed to a sane size, starting with the user.
export function cleanMessages(input) {
  if (!Array.isArray(input)) return [];
  const out = [];
  for (const m of input.slice(-MAX_MESSAGES)) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant') || typeof m.content !== 'string') continue;
    const content = m.content.trim().slice(0, MAX_CHARS);
    if (!content) continue;
    if (out.length && out[out.length - 1].role === m.role) out[out.length - 1].content += '\n' + content;
    else out.push({ role: m.role, content });
  }
  while (out.length && out[0].role !== 'user') out.shift();
  return out.length && out[out.length - 1].role === 'user' ? out : [];
}

const clamp = v => Math.max(-1, Math.min(1, Number(v) || 0));

export function parseReply(data) {
  const blocks = Array.isArray(data?.content) ? data.content : [];
  const tool = blocks.find(b => b.type === 'tool_use' && b.name === 'express');
  const input = tool?.input || {};
  let say = typeof input.say === 'string' ? input.say.trim() : '';
  if (!say) say = blocks.filter(b => b.type === 'text').map(b => b.text).join(' ').trim();
  if (!say) say = 'Hmm.';
  const emotion = EMOTIONS.includes(input.emotion) ? input.emotion : 'neutral';
  const reply = { say, emotion };
  if (input.look && typeof input.look === 'object') reply.look = { x: clamp(input.look.x), y: clamp(input.look.y) };
  return reply;
}

async function chat(request, env) {
  if (request.method !== 'POST') return json({ error: 'Use POST' }, 405);
  if (env.ACCESS_TOKEN && request.headers.get('x-access-token') !== env.ACCESS_TOKEN) {
    return json({ error: 'unauthorized' }, 401);
  }
  if (!env.ANTHROPIC_API_KEY) return json({ error: 'The Worker has no ANTHROPIC_API_KEY secret set.' }, 500);

  let body;
  try { body = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
  const messages = cleanMessages(body?.messages);
  if (!messages.length) return json({ error: 'Send at least one user message.' }, 400);

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: env.MODEL || 'claude-haiku-5-5',
      max_tokens: 400,
      system: systemPrompt(env.ROBOT_NAME || 'Pip', body?.personality),
      tools: [EXPRESS_TOOL],
      tool_choice: { type: 'tool', name: 'express' },
      messages,
    }),
  });

  if (!res.ok) {
    const detail = (await res.text()).slice(0, 500);
    console.error('Claude API error', res.status, detail);
    return json({ error: `Claude API error ${res.status}` }, 502);
  }
  return json(parseReply(await res.json()));
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/chat') return chat(request, env);
    if (pathname === '/api/health') {
      return json({
        ok: true, model: env.MODEL || 'claude-haiku-5-5', name: env.ROBOT_NAME || 'Pip', tokenRequired: !!env.ACCESS_TOKEN,
        defaultPersonality: DEFAULT_PERSONALITY,
        personalities: Object.entries(PERSONALITIES).map(([id, p]) => ({ id, label: p.label, blurb: p.blurb, voice: p.voice })),
      });
    }
    if (pathname.startsWith('/api/')) return json({ error: 'Not found' }, 404);
    return env.ASSETS.fetch(request);
  },
};

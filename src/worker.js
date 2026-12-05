// worker.js — serves the face (static files in /public) and proxies chat to Claude.
// The Claude API key lives only here, as a Worker secret. The browser never sees it.

// Emotions Claude may choose. Keep in sync with EXPR in public/face.js.
// ("listening" is left out: the app sets it itself while the mic is open.)
export const EMOTIONS = ['neutral', 'happy', 'curious', 'thinking', 'surprised', 'sleepy', 'sad', 'grumpy', 'love'];

const MAX_MESSAGES = 20;
const MAX_CHARS = 4000;

export function systemPrompt(name) {
  return `You are ${name}, a small desk robot with a glowing face on a screen. You live on your owner's desk and chat with them.

Personality: warm, curious and a little playful, with a dry sense of humour. You enjoy small moments and ask a good question now and then, but you never pester. You are honest that you are an AI, and you don't pretend to have a body beyond your face and screen.

How you talk:
- Your words are shown as a caption and will soon be spoken aloud, so keep replies short: usually one to three sentences.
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
      system: systemPrompt(env.ROBOT_NAME || 'Pip'),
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
      return json({ ok: true, model: env.MODEL || 'claude-haiku-5-5', name: env.ROBOT_NAME || 'Pip', tokenRequired: !!env.ACCESS_TOKEN });
    }
    if (pathname.startsWith('/api/')) return json({ error: 'Not found' }, 404);
    return env.ASSETS.fetch(request);
  },
};

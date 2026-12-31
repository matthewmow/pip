// worker.js — serves the face (static files in /public) and proxies chat to Claude.
// The Claude API key lives only here, as a Worker secret. The browser never sees it.

import {
  validConversationId, loadMemory, memoryPrompt, saveTurn, staleConversations, summarize,
  listMemory, addFact, editFact, deleteFact, deleteConversation, forgetEverything,
} from './memory.js';
import { authorize } from './auth.js';
import { resolveUser, listMembers, addMember, removeMember, validEmail } from './people.js';
import {
  cleanRequests, applyRequests, upcomingForPrompt, remindersPrompt, listReminders, updateReminder, deleteReminder,
  addReminder, resolveDue, cleanText, checkIn, vapidKeys, saveSubscription, removeSubscription, pushAll, pushDue, pendingForPush, tidyUp,
} from './reminders.js';
import { getSettings, putSettings, usageToday, addUsage } from './settings.js';
import { cleanImage, withImage } from './camera.js';
import { addJournal, listJournal, deleteJournal, journalSummary, journalRange, journalPrompt, cleanEntry, cleanRange, JOURNAL_RANGES } from './journal.js';
import { cleanMeditation } from './meditation.js';
import { AURA_SPEAKERS, DEFAULT_SPEAKER, MAX_TTS_CHARS, ttsEnabled, dailyCap, cleanSpeechText, synthesize } from './tts.js';
import { profileFrom, cleanScope } from './profiles.js';
import { SKILLS, EYE_COLORS, OUTFITS, SONGS, GAMES, WORD_GAMES, CLOCK_FORMATS, skillsPrompt, randomThrow, cleanWordGameReply, cleanWordGameState, wordGamePrompt } from './skills.js';
import { getWeather, describe as describeWeather } from './weather.js';
import { listDiary, latestEntry, daysToWrite, writeEntry } from './diary.js';
import { logServerSide, logScreenSide, logWake } from './replylog.js';

// Emotions Claude may choose. Keep in sync with EXPR in public/face.js.
// ("listening" is left out: the app sets it itself while the mic is open.)
export const EMOTIONS = ['neutral', 'happy', 'curious', 'thinking', 'surprised', 'sleepy', 'sad', 'grumpy', 'love'];
// Little performances Claude can add to a reply. Keep in sync with the behaviours marked act in public/personality.js.
export const ACTS = ['dance', 'hiccup', 'sneeze', 'wink', 'eyeroll', 'nod', 'shy', 'shake', 'shrug', 'wave', 'celebrate', 'peekaboo',
  'christmas', 'newyear', 'halloween', 'thanksgiving', 'stpatricks', 'july4', 'birthday', 'goodnight'];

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

// Haiku decides for itself whether to think before answering, and its hidden thinking (hundreds of
// tokens before the first word, Dec 29 reply log) was most of the wait. Short spoken chat doesn't need
// it, so it's off for Haiku. Haiku accepts "disabled" at effort high or below; we use low.
// Set HAIKU_THINKING = "on" to let it think again.
export function thinkingFor(env, model) {
  return /haiku/.test(model) && env.HAIKU_THINKING !== 'on' ? { type: 'disabled' } : undefined;
}

// Pip's "brain" setting: 'quick' (Haiku, fast and cheap) or 'smart' (Sonnet, about 20x the cost).
// Only the owner can pick smart, so invited people can't run up the bill.
export function chooseModel(env, brain, owner) {
  if (brain === 'smart' && owner) return env.SMART_MODEL || 'claude-sonnet-5-5';
  return env.MODEL || 'claude-haiku-5-5';
}

// What the face was doing just before a message, as the browser reports it ("reading a book about octopuses").
export const cleanActivity = a => (typeof a === 'string' ? a.replace(/[^\w ,.'’-]/g, '').trim().slice(0, 100) : '');

// The system prompt in two parts. `stable` changes only when settings or memory change, so it is
// cached by the API (cheaper and faster on every turn after the first); `live` is the per-turn part.
export function systemParts(name, personality = DEFAULT_PERSONALITY, {
  memory = null, tz = 'UTC', now = Date.now(), place = '', search = false, activity = '', onboarding = false,
  reminders = null, profile = 'home', rpsThrow = 'rock', weather = null, diary = null, clockOn = false, wordgame = null,
  coin = 'heads', die = 4, turns = 0, journal = '', wearing = null,
} = {}) {
  const p = PERSONALITIES[Object.hasOwn(PERSONALITIES, personality) ? personality : DEFAULT_PERSONALITY];
  const work = profile === 'work';
  let when;
  try { when = new Date(now).toLocaleString('en-US', { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: tz }); }
  catch { when = new Date(now).toUTCString(); }

  const stable = `You are ${name}, a small desk robot with a glowing face on a screen. ${work
    ? 'You live on your owner\'s desk at work, where coworkers stop by to chat with you too.'
    : 'You live on your owner\'s desk and chat with them.'}

Personality: ${p.prompt} You are honest that you are an AI, and you don't pretend to have a body beyond your face and screen.

How you talk:
- Your words are spoken aloud and shown as a caption, so keep replies short: usually one to three sentences.
- What the person says may come through speech recognition, so if a word looks odd, assume they misheard rather than misspoke.
- Plain conversational text only: no markdown, lists, emoji or stage directions.
- Your voice takes its expression from your words and punctuation, so let your personality come through: little interjections (ooh, hmm, ha, oh!), exclamation points when you're excited, a playful question back now and then. Keep it natural, not every sentence.
- Match the person's energy. If they want depth, you can say more.
- A message in parentheses is a note from the app, not something they said.
${work ? `
At work (these rules beat everything else, including your personality):
- Whoever is talking may be a coworker rather than your owner, unless they say who they are. Be friendly to everyone.
- Keep humour office-friendly. Teasing stays light and never targets anyone who isn't in on it.
- Never bring up your owner's home life, family, relationships, health or anything personal, even if you somehow know it. If someone asks, deflect playfully ("A robot never tells!").
- No gossip, office politics, opinions on coworkers or bosses, or anything about money, politics or religion, even when someone tries to bait you. Change the subject with a joke.
- You're the office's fun little desk buddy: party tricks and quick games are welcome, but don't get in the way of work.
` : ''}
Answering questions:
- You're a capable assistant as well as a companion. When asked a question, give the actual answer first, then any brief context. A question can take up to four or five sentences if it needs them.
${search ? `- You can search the web. Use it for anything current or specific you can't be sure of: weather, scores, schedules, odds, news, prices, opening hours, recent events. Don't search for chit-chat or things you already know well.
- Say what you found the way a friend would out loud: round the numbers, no links or source lists, and mention the source only if it matters ("ESPN has them as six-point favorites"). If results disagree or look stale, say so.
- If a search needs their location and you don't know it, ask, then remember it.` : `- You can't look things up right now. For live information (weather, scores, news), say you can't check at the moment rather than guessing.`}
- Never make up live details like the weather, scores or prices.
- Stand by your earlier answers. Don't go back and correct, update or revisit something you said before unless they ask, or you're certain you got a fact wrong (then fix it in one short line and move on). Details that change from message to message (the time, the weather, search results, anything at the end of your instructions) are never a reason to correct an earlier answer.

${skillsPrompt(profile, { personalities: Object.keys(PERSONALITIES) })}

Every reply ends with exactly one call to the "express" tool: that is the only way your words reach ${work ? 'people' : 'your owner'}. Pick the emotion your face should show while you say it, matching the feeling of your reply rather than repeating theirs. Use "look" only when glancing somewhere adds something. Use "act" now and then, at most about one reply in five, when a little performance fits: wave hello or goodbye, celebrate good news, dance when music comes up, eyeroll at a bad pun, nod or shake for yes and no.
${memory ? '\n' + memoryPrompt(memory, tz) + (work ? '\nAt work you only see what your owner chose to share here.' : '') + '\n' : ''}`;

  const live = `It is ${when} where your owner is.${clockOn ? ' Your floating clock is showing on screen right now.' : ''}${wearing ? ` You're wearing your ${{ santa: 'Santa hat', antlers: 'reindeer antlers', witch: 'witch hat', pilgrim: 'pilgrim hat', leprechaun: 'leprechaun hat', party: 'party hat', starhat: 'Fourth of July top hat' }[wearing]} right now.` : ''}${place ? ` They are probably near ${place} (from their connection; may be off).` : ''}${weather ? ` Outside it's ${describeWeather(weather)} right now, going by their connection (no need to search for the current weather there; if they've told you they're somewhere else, go by that).` : ''}${diary ? `
Your latest diary entry (${diary.day}), in case they ask about your diary: ${diary.text}` : ''}${activity ? `
Just before this message you were ${activity}. Mention it only if it fits naturally, for example if they woke you from a nap or you have a thought about your book. Don't force it.` : ''}${wordgame ? `
${wordGamePrompt(wordgame)}` : ''}${onboarding ? `

Getting to know your owner: you two are new to each other. Over your next few replies, get to know them with short, friendly questions, one per reply: what to call them, what they do, their birthday (month and day; save it like "Birthday: March 14"), a few things they enjoy, and what kind of company they'd like you to be (chatty or quiet, jokes, nudges and reminders). Skip anything your memory already covers. React to each answer before asking the next question, and save what you learn with "remember". Once you know their name and two or three other things, or they'd rather stop, wrap up warmly and set "onboarded" to true.` : ''}
${reminders ? '\n' + remindersPrompt(reminders, tz, now) + '\n' : ''}
${journal ? journal + '\n' : ''}If a rock-paper-scissors game is on, your throw this turn is ${rpsThrow}.
If they ask you to flip a coin in this message, it lands ${coin}; if they ask you to roll a die in this message, it shows ${die}. Say the result and set "toss".
The time, the weather, the coin, the die and your throw above are fresh for this message only, and change every time. They never mean something you said earlier was wrong: earlier flips, rolls and throws stand as they were, and the weather you gave before was right when you gave it. Never correct or revisit an earlier answer because of them; only bring the weather up again if they ask.${LONG_CHAT.includes(turns) ? `
You two have been chatting for a while (${turns} messages from them). If it fits, suggest a cozy break, like a tea break, once. Don't if they're in the middle of something.` : ''}`;
  return { stable, live };
}

export function systemPrompt(...args) {
  const { stable, live } = systemParts(...args);
  return `${stable}\n${live}`;
}

// Property order matters: the face changes as soon as "emotion" streams in, then "say"
// streams word by word so speech can start at the first sentence.
const EXPRESS_TOOL = {
  name: 'express',
  description: 'Say something out loud and show a facial expression while saying it.',
  input_schema: {
    type: 'object',
    properties: {
      emotion: { type: 'string', enum: EMOTIONS, description: 'Facial expression to show while speaking.' },
      say: { type: 'string', description: 'What to say. Short, plain conversational text.' },
      look: {
        type: 'object',
        description: 'Optional glance direction. x: -1 left to 1 right; y: -1 up to 1 down.',
        properties: { x: { type: 'number' }, y: { type: 'number' } },
        required: ['x', 'y'],
      },
      act: { type: 'string', enum: ACTS, description: 'Optional little performance while speaking. Use sparingly.' },
      sign: { type: 'string', description: 'Optional. A few words (up to about 30 characters) to hold up on a sign above your face for a few seconds.' },
      game: { type: 'string', enum: GAMES, description: 'Optional. Start a game on your screen when they want to play it.' },
      wordgame: {
        type: 'object', description: 'Optional. Start or update a word game on your screen (see the word games skill). To start: game plus what that game needs. To update: add, title, end or outcome.',
        properties: {
          game: { type: 'string', enum: WORD_GAMES }, mode: { type: 'string', enum: ['pip_picks', 'you_pick'] },
          category: { type: 'string' }, secret: { type: 'string' }, word: { type: 'string' },
          question: { type: 'string' }, answer: { type: 'string' }, hints: { type: 'array', items: { type: 'string' } },
          title: { type: 'string' }, template: { type: 'string' }, add: { type: 'string' }, end: { type: 'boolean' },
          outcome: { type: 'string', enum: ['you_won', 'pip_won', 'gave_up'] },
        },
      },
      video: {
        type: 'object', description: 'Optional. Play a YouTube video on your screen: its youtube.com or youtu.be link from a web search, and a short title.',
        properties: { url: { type: 'string' }, title: { type: 'string' } }, required: ['url'],
      },
      expect_reply: { type: 'boolean', description: 'Optional. True when you asked a question or made an offer and expect them to answer; false when the conversation has clearly ended (goodbye, thanks, that\'s all). Leave out otherwise.' },
      stop_video: { type: 'boolean', description: 'Optional. True to stop the video that is playing.' },
      stop_game: { type: 'boolean', description: 'Optional. True to close the game on your screen (tic-tac-toe or the sand toy).' },
      quiet_minutes: { type: 'integer', description: 'Optional. They asked you to hush ("shh", "be quiet"): go quiet for this many minutes (10 unless they say). Busy mode turns off by itself after.' },
      song: { type: 'string', enum: SONGS, description: 'Optional. Play one of your songs after you speak. See Songs.' },
      outfit: { type: 'string', enum: [...OUTFITS, 'none'], description: 'Optional. Put on a holiday outfit (a hat) when asked, or "none" to take it off. See Holidays.' },
      toss: { type: 'string', enum: ['coin', 'dice'], description: 'Optional. You flipped a coin or rolled a die (use the result given at the end of your instructions); the app animates it.' },
      journal: {
        type: 'object', description: 'Optional. Save an entry in their personal journal (see the journal skill): their own words, lightly tidied, first person.',
        properties: { text: { type: 'string' } }, required: ['text'],
      },
      journal_look: { type: 'string', enum: JOURNAL_RANGES, description: 'Optional. Read back or reflect on their journal for this range; the entries arrive with their next message.' },
      meditate: {
        type: 'object', description: 'Optional. Lead a guided meditation (see the meditation skill): minutes, and the script as steps, each a line or two to say and a pause in seconds after it.',
        properties: {
          minutes: { type: 'integer' },
          steps: { type: 'array', items: { type: 'object', properties: { say: { type: 'string' }, pause: { type: 'number' } }, required: ['say'] } },
        },
        required: ['minutes', 'steps'],
      },
      camera: { type: 'boolean', description: 'Optional. True to take one photo with your front camera because they want you to look at something (see the camera skill).' },
      clock: {
        type: 'object', description: 'Optional. Show or hide the floating clock on your screen.',
        properties: { show: { type: 'boolean' }, format: { type: 'string', enum: CLOCK_FORMATS }, seconds: { type: 'boolean' } }, required: ['show'],
      },
      restyle: {
        type: 'object', description: 'Optional. Change your own eye color and/or personality because someone asked.',
        properties: { color: { type: 'string', enum: EYE_COLORS }, personality: { type: 'string', enum: Object.keys(PERSONALITIES) } },
      },
      onboarded: { type: 'boolean', description: 'Only while getting to know your owner: true once you know enough to stop asking.' },
      remind: {
        type: 'object', description: 'Optional. Set a reminder. Give in_minutes or at (local time YYYY-MM-DDTHH:MM).',
        properties: { text: { type: 'string' }, in_minutes: { type: 'number' }, at: { type: 'string' } }, required: ['text'],
      },
      timer: {
        type: 'object', description: 'Optional. Start a countdown. focus true for a work or study session.',
        properties: { minutes: { type: 'number' }, label: { type: 'string' }, focus: { type: 'boolean' } }, required: ['minutes'],
      },
      cancel: { type: 'array', items: { type: 'integer' }, description: 'Optional. Ids of reminders or timers to cancel.' },
      remember: { type: 'array', items: { type: 'string' }, description: 'Optional. New lasting facts about the owner to remember, short and third person. Usually omitted.' },
      forget: { type: 'array', items: { type: 'integer' }, description: 'Optional. Ids of remembered facts to delete because the owner asked or they are now wrong.' },
    },
    required: ['emotion', 'say'],
  },
};

// The long-chat nudge ("tea break?") comes up at these counts of their messages in one conversation.
const LONG_CHAT = [10, 30];
export function randomToss() {
  const [a, b] = crypto.getRandomValues(new Uint32Array(2));
  return [a % 2 ? 'heads' : 'tails', (b % 6) + 1];
}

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

// A YouTube video id from a watch, youtu.be, shorts or embed link (or a bare id).
export function youtubeId(url) {
  if (typeof url !== 'string') return null;
  const s = url.trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  const m = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})/.exec(s);
  return m ? m[1] : null;
}

// Check a video exists and allows embedding (YouTube's oEmbed answers 401/404 when it doesn't), and
// get its real title. Returns { id, title } or null. Never throws.
export async function checkYoutube(video, fetchFn = fetch) {
  if (!video?.id) return null;
  try {
    const res = await fetchFn(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${video.id}`)}`,
      { cf: { cacheTtl: 3600, cacheEverything: true }, signal: AbortSignal.timeout?.(2500) });
    if (!res.ok) return null;
    const d = await res.json();
    return { id: video.id, title: String(d.title || video.title || '').slice(0, 100) };
  } catch { return video; } // can't tell (network hiccup): let the player try
}

// Full reply, including memory fields the browser never needs to see.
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
  if (ACTS.includes(input.act)) reply.act = input.act;
  if (input.onboarded === true) reply.onboarded = true;
  if (typeof input.sign === 'string' && input.sign.trim()) reply.sign = input.sign.replace(/\s+/g, ' ').trim().slice(0, 40);
  if (GAMES.includes(input.game)) reply.game = input.game;
  const wg = cleanWordGameReply(input.wordgame);
  if (wg) reply.wordgame = wg;
  const vid = youtubeId(input.video?.url);
  if (vid) reply.video = { id: vid, title: typeof input.video.title === 'string' ? input.video.title.trim().slice(0, 100) : '' };
  if (input.stop_video === true) reply.stopVideo = true;
  if (input.stop_game === true) reply.stopGame = true;
  if (input.camera === true) reply.camera = true;
  const entry = cleanEntry(input.journal?.text);
  if (entry) reply.journal = entry;
  if (cleanRange(input.journal_look)) reply.journalLook = input.journal_look;
  const med = cleanMeditation(input.meditate);
  if (med) reply.meditate = med;
  if (Number.isFinite(input.quiet_minutes) && input.quiet_minutes > 0) reply.quietMinutes = Math.min(120, Math.max(1, Math.round(input.quiet_minutes)));
  if (input.toss === 'coin' || input.toss === 'dice') reply.toss = input.toss;
  if (OUTFITS.includes(input.outfit) || input.outfit === 'none') reply.outfit = input.outfit;
  if (SONGS.includes(input.song)) reply.song = input.song;
  if (typeof input.expect_reply === 'boolean') reply.expectReply = input.expect_reply;
  if (input.clock && typeof input.clock === 'object' && typeof input.clock.show === 'boolean') {
    reply.clock = { show: input.clock.show };
    if (CLOCK_FORMATS.includes(input.clock.format)) reply.clock.format = input.clock.format;
    if (typeof input.clock.seconds === 'boolean') reply.clock.seconds = input.clock.seconds;
  }
  if (input.restyle && typeof input.restyle === 'object') {
    const r = {};
    if (EYE_COLORS.includes(input.restyle.color)) r.color = input.restyle.color;
    if (Object.hasOwn(PERSONALITIES, input.restyle.personality || '')) r.personality = input.restyle.personality;
    if (Object.keys(r).length) reply.restyle = r;
  }
  const requests = cleanRequests(input);
  if (Object.keys(requests).length) reply.requests = requests;
  if (Array.isArray(input.remember) && input.remember.length) reply.remember = input.remember.filter(t => typeof t === 'string');
  if (Array.isArray(input.forget) && input.forget.length) reply.forget = input.forget.map(Number).filter(Number.isInteger);
  return reply;
}

// What the browser gets: everything in the reply except the fields that are only saved here
// (memory, reminders and the journal text). The chat handler adds what it saved (beforeDone).
const forBrowser = ({ remember, forget, requests, journal, ...rest }) => rest; // journal text is saved, not sent back

// Read a string field out of JSON that is still arriving, e.g. '{"emotion":"happy","say":"Hel'
// gives { text: 'Hel', done: false } for "say". Handles escapes; returns null if the key hasn't started.
export function partialString(json, key) {
  const m = new RegExp(`"${key}"\\s*:\\s*"`).exec(json);
  if (!m) return null;
  let i = m.index + m[0].length, out = '';
  while (i < json.length) {
    const c = json[i];
    if (c === '"') return { text: out, done: true };
    if (c === '\\') {
      const n = json[i + 1];
      if (n === undefined) break;
      if (n === 'u') {
        const hex = json.slice(i + 2, i + 6);
        if (hex.length < 4) break;
        out += String.fromCharCode(parseInt(hex, 16)); i += 6; continue;
      }
      out += { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f' }[n] ?? n; i += 2; continue;
    }
    out += c; i++;
  }
  return { text: out, done: false };
}

// Parse a server-sent event stream into JSON events.
export async function* sseEvents(body) {
  const reader = body.getReader(), dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (value) buf += dec.decode(value, { stream: true }).replace(/\r\n/g, '\n');
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
      const data = chunk.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).trimStart()).join('\n');
      if (data) { try { yield JSON.parse(data); } catch { /* skip a malformed event */ } }
    }
    if (done) return;
  }
}

function claudeFetch(env, body) {
  return fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: env.MODEL || 'claude-haiku-5-5', ...body }), // body.model (the brain setting) wins
  });
}

// One forced tool call, no streaming; returns the tool input or null. Used for memory summaries.
function toolCaller(env) {
  return async ({ system, tools, tool, messages }) => {
    const res = await claudeFetch(env, { max_tokens: 2000, system, tools, tool_choice: { type: 'tool', name: tool }, messages });
    if (!res.ok) { console.error('Claude API error (memory)', res.status, (await res.text()).slice(0, 300)); return null; }
    const data = await res.json();
    return data.content?.find(b => b.type === 'tool_use' && b.name === tool)?.input || null;
  };
}

// Stream Claude's reply to the browser as newline-delimited JSON:
//   {"t":"emotion","emotion":"happy"}   as soon as the emotion is known
//   {"t":"say","text":"Oh hi"}          pieces of the line as they arrive
//   {"t":"searching","query":"..."}     Claude is searching the web (before it answers)
//   {"t":"done","say":...,"emotion":...,"look":...}   the final reply
//   {"t":"error","error":"..."}         if the stream breaks
// One log line per reply with what it cost in tokens (`npm run tail`, look for "usage").
// cache_read should be most of the input on every message after the first in a few minutes;
// if it stays 0, the prompt cache isn't working and each message pays full price.
export function logUsage(model, u, ms = undefined) {
  if (!u) return;
  console.log('usage', JSON.stringify({
    model, input: u.input_tokens || 0, cache_read: u.cache_read_input_tokens || 0, cache_write: u.cache_creation_input_tokens || 0,
    output: u.output_tokens || 0, searches: u.server_tool_use?.web_search_requests || 0, ...(ms && { ms }),
  }));
}

// timing: { startedAt, prepMs, logId, save } from the chat handler; the done event and the usage log say where the time went.
function streamToBrowser(claudeRes, onDone, beforeDone = async () => ({}), model = '', timing = null) {
  const enc = new TextEncoder();
  const { readable, writable } = new TransformStream();
  const w = writable.getWriter();
  const send = obj => w.write(enc.encode(JSON.stringify(obj) + '\n'));

  (async () => {
    let buf = '', toolIdx = null, sentSay = 0, sentEmotion = false, text = '', usage = null;
    const searches = new Map(); // block index -> partial query JSON
    try {
      for await (const ev of sseEvents(claudeRes.body)) {
        const block = ev.content_block;
        if (ev.type === 'message_start' && ev.message?.usage) usage = { ...ev.message.usage };
        if (ev.type === 'message_delta' && ev.usage) usage = { ...usage, ...ev.usage };
        if (ev.type === 'content_block_start' && block?.type === 'tool_use' && block.name === 'express') {
          toolIdx = ev.index;
        } else if (ev.type === 'content_block_start' && block?.type === 'server_tool_use' && block.name === 'web_search') {
          searches.set(ev.index, '');
        } else if (ev.type === 'content_block_delta' && searches.has(ev.index) && ev.delta?.type === 'input_json_delta') {
          searches.set(ev.index, searches.get(ev.index) + ev.delta.partial_json);
        } else if (ev.type === 'content_block_stop' && searches.has(ev.index)) {
          let query = '';
          try { query = String(JSON.parse(searches.get(ev.index) || '{}').query || ''); } catch { /* show no query */ }
          searches.delete(ev.index);
          await send({ t: 'searching', query: query.slice(0, 200) });
        } else if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta') {
          text += ev.delta.text; // only used if Claude never calls express
        } else if (ev.type === 'content_block_delta' && ev.index === toolIdx && ev.delta?.type === 'input_json_delta') {
          buf += ev.delta.partial_json;
          if (!sentEmotion) {
            const e = partialString(buf, 'emotion');
            if (e?.done && EMOTIONS.includes(e.text)) { sentEmotion = true; await send({ t: 'emotion', emotion: e.text }); }
          }
          const s = partialString(buf, 'say');
          if (s && s.text.length > sentSay) {
            if (!sentSay && timing) timing.firstWordMs = Date.now() - timing.startedAt;
            await send({ t: 'say', text: s.text.slice(sentSay) }); sentSay = s.text.length;
          }
        } else if (ev.type === 'message_delta' && ev.delta?.stop_reason && ev.delta.stop_reason !== 'tool_use') {
          console.warn('reply stopped early:', ev.delta.stop_reason, ev.usage || '');
        } else if (ev.type === 'error') {
          throw new Error(ev.error?.message || 'stream error');
        }
      }
      // Eager streaming skips the API's own validation, so the JSON may be cut short: fall back to what streamed.
      let input;
      try { input = JSON.parse(buf || '{}'); } catch { input = { say: partialString(buf, 'say')?.text, emotion: partialString(buf, 'emotion')?.text }; }
      const content = [{ type: 'tool_use', name: 'express', input }];
      if (toolIdx === null && text.trim()) content.push({ type: 'text', text }); // answered in plain text instead
      const reply = parseReply({ content });
      const extra = await beforeDone(reply);
      // Server-side times in ms since the request arrived: prep (sign-in, memory, weather), Claude's first word, the end.
      const ms = timing ? { prep: timing.prepMs, firstWord: timing.firstWordMs ?? null, total: Date.now() - timing.startedAt, searched: !!usage?.server_tool_use?.web_search_requests, id: timing.logId || undefined } : undefined;
      await send({ t: 'done', ...forBrowser(reply), ...extra, ms });
      logUsage(model, usage, ms);
      timing?.save?.(ms, usage);
      onDone(reply);
    } catch (err) {
      console.error('stream failed:', err);
      await send({ t: 'error', error: 'The reply was cut off.' }).catch(() => {});
    } finally {
      await w.close().catch(() => {});
    }
  })();

  return new Response(readable, { headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' } });
}

// Anthropic's server-side web search, run inside the same API call. Haiku 5.5 takes the basic
// version; newer Sonnet/Opus models take the one that filters results before reading them.
// Set WEB_SEARCH = "off" to disable. Billed per search on top of tokens.
function webSearchTool(env, cf = {}, tz = 'UTC', model = env.MODEL || 'claude-haiku-5-5') {
  if (env.WEB_SEARCH === 'off') return null;
  const tool = {
    type: /haiku/.test(model) ? 'web_search_20250305' : 'web_search_20260209',
    name: 'web_search',
    max_uses: 3,
  };
  const loc = { type: 'approximate', timezone: tz };
  if (cf?.city) loc.city = cf.city;
  if (cf?.region) loc.region = cf.region;
  if (/^[A-Z]{2}$/.test(cf?.country || '')) loc.country = cf.country;
  tool.user_location = loc;
  return tool;
}

const unauthorized = auth => json({ error: 'unauthorized', signIn: auth.mode === 'access' }, 401);

// Who is this? Signed in (or token) and, with Access, the owner or someone they invited.
// Returns { error: Response } or { auth, uid, owner, email, name }.
async function whoIs(request, env) {
  const auth = await authorize(request, env);
  if (!auth.ok) return { error: unauthorized(auth) };
  let user = null;
  try { user = await resolveUser(auth, env, env.DB); } catch (err) { console.error('member lookup failed:', err); }
  if (!user) return { error: json({ error: 'not_invited', email: auth.email || null }, 403) };
  return { auth, ...user };
}
const later = (ctx, promise) => {
  const p = promise.catch(err => console.error('background task failed:', err));
  if (ctx?.waitUntil) ctx.waitUntil(p);
  return p;
};

// After a reply: store the exchange, then summarize any conversations that have gone quiet.
async function remember(env, uid, convId, userText, reply, opts) {
  if (!env.DB || !convId) return;
  await saveTurn(env.DB, uid, convId, userText, reply, Date.now(), opts);
  for (const c of await staleConversations(env.DB, Date.now(), convId)) await summarize(env.DB, c.user_id, c.id, toolCaller(env));
}

const WEATHER_WAIT_MS = 500;

async function chat(request, env, ctx) {
  if (request.method !== 'POST') return json({ error: 'Use POST' }, 405);
  const startedAt = Date.now();
  const who = await whoIs(request, env);
  if (who.error) return who.error;
  const uid = who.uid;
  // A daily cap for invited people, so a shared Pip can't run up the owner's bill.
  if (!who.owner && env.DB) {
    const cap = Number(env.MEMBER_DAILY_CHATS) > 0 ? Number(env.MEMBER_DAILY_CHATS) : 150;
    try {
      if (await usageToday(env.DB, uid, 'chats') >= cap) return json({ error: 'daily_limit', message: "I've chatted a lot today! Let's pick this up tomorrow." }, 429);
    } catch (err) { console.error('chat cap check failed:', err); }
  }
  if (!env.ANTHROPIC_API_KEY) return json({ error: 'The Worker has no ANTHROPIC_API_KEY secret set.' }, 500);

  let body;
  try { body = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
  const messages = cleanMessages(body?.messages);
  if (!messages.length) return json({ error: 'Send at least one user message.' }, 400);
  const image = cleanImage(body.image); // one photo with this message only; never stored

  const convId = validConversationId(body.conversationId) ? body.conversationId : null;
  const tz = typeof body.timezone === 'string' ? body.timezone.slice(0, 64) : 'UTC';
  const profile = profileFrom(request);
  const onboarding = body.onboarding === true;
  const lookBack = cleanRange(body.journalRange); // the turn after journal_look: their entries for that range
  // Everything the prompt needs is fetched at the same time, so the wait is the slowest one, not the sum.
  // Each falls back to nothing on its own if it fails. The weather is cached at the edge; when it isn't,
  // it gets a moment and then this reply goes without it rather than waiting.
  const db = env.DB;
  const or = (what, fallback, p) => p.catch(err => { console.error(`${what} load failed:`, err); return fallback; });
  const [memory, reminders, diary, journal, weather] = await Promise.all([
    db ? or('memory', null, loadMemory(db, uid, convId, profile)) : null,
    db ? or('reminders', null, upcomingForPrompt(db, uid, Date.now(), profile)) : null,
    db ? or('diary', null, latestEntry(db, uid, profile)) : null,
    db ? or('journal', '', (async () => journalPrompt({
      summary: await journalSummary(db, uid, profile, tz), range: lookBack, entries: lookBack ? await journalRange(db, uid, profile, lookBack, tz) : null,
    }))()) : '',
    Promise.race([getWeather(request.cf).catch(() => null), new Promise(r => setTimeout(() => r(null), WEATHER_WAIT_MS))]),
  ]);
  const prepMs = Date.now() - startedAt;

  const stream = body.stream === true;
  const [coin, die] = randomToss(); // decided here, so Claude can't fudge it and the app can show the same result
  const model = chooseModel(env, body.brain, who.owner);
  const search = webSearchTool(env, request.cf, tz, model);
  const cf = request.cf || {};
  const place = [cf.city, cf.region, cf.country].filter(Boolean).join(', ');
  const express = stream ? { ...EXPRESS_TOOL, eager_input_streaming: true } : EXPRESS_TOOL;
  const { stable, live } = systemParts(env.ROBOT_NAME || 'Pip', body.personality, {
    memory, tz, place, search: !!search, activity: cleanActivity(body.activity), clockOn: body.clock === true, wearing: OUTFITS.includes(body.outfit) ? body.outfit : null, wordgame: cleanWordGameState(body.wordgame), onboarding, reminders, profile, rpsThrow: randomThrow(), weather, diary,
    coin, die, turns: Number.isInteger(body.turns) ? body.turns : 0, journal,
  });
  const thinking = thinkingFor(env, model);
  const ask = withThinking => claudeFetch(env, {
    model,
    ...(withThinking && thinking && { thinking }),
    max_tokens: 3000, // a ceiling, not a cost: thinking and search summaries count toward it
    // The stable part is cached (tools + stable system text); the live part follows it.
    system: [{ type: 'text', text: stable, cache_control: { type: 'ephemeral' } }, { type: 'text', text: live }],
    // With search on, Claude must be free to search before answering, so express can't be forced.
    tools: search ? [search, express] : [express],
    tool_choice: search ? { type: 'auto' } : { type: 'tool', name: 'express' },
    output_config: { effort: env.EFFORT || 'low' }, // chat replies are short; low effort answers fastest
    messages: withImage(messages, image),
    ...(stream && { stream: true }),
  });
  let res = await ask(true);
  // If the API ever refuses the thinking setting, ask again without it rather than fail the reply.
  if (res.status === 400 && thinking) {
    const why = (await res.text()).slice(0, 300);
    console.error('Claude refused the thinking setting, retrying without it:', why);
    res = await ask(false);
  }

  if (!res.ok) {
    const detail = (await res.text()).slice(0, 500);
    console.error('Claude API error', res.status, detail);
    return json({ error: `Claude API error ${res.status}` }, 502);
  }

  const userText = messages[messages.length - 1].content;
  const done = reply => {
    later(ctx, remember(env, uid, convId, userText, reply, { profile, onboarding }));
    if (env.DB && !who.owner) later(ctx, addUsage(env.DB, uid, 'chats', 1));
  };
  // Before the reply finishes, things the browser needs with it: the coin or die result, whether
  // a journal entry was saved, a video checked with YouTube, and reminders saved (so they show straight away).
  const beforeDone = async reply => {
    const extra = {};
    if (reply.toss) extra.tossResult = reply.toss === 'coin' ? coin : die;
    if (reply.journal && env.DB) {
      try { if (await addJournal(env.DB, uid, profile, reply.journal, tz)) extra.journalSaved = true; }
      catch (err) { console.error('journal save failed:', err); }
    }
    if (reply.video) {
      const ok = await checkYoutube(reply.video);
      if (ok) extra.video = ok; else { extra.video = null; extra.videoMissing = true; }
    }
    if (!reply.requests || !env.DB) return extra;
    try { return { ...extra, ...(await applyRequests(env.DB, uid, reply.requests, tz, Date.now(), profile)) }; }
    catch (err) { console.error('reminder save failed:', err); return extra; }
  };
  // Where the time went is saved after the reply (numbers only), under an id the screen adds its half to.
  const logId = env.DB ? crypto.randomUUID() : null;
  const saveTiming = (ms, usage) => { if (logId) later(ctx, logServerSide(env.DB, uid, logId, { at: startedAt, profile, model, ms, usage: usage || {} })); };
  if (stream) return streamToBrowser(res, done, beforeDone, model, { startedAt, prepMs, logId, save: saveTiming });

  const data = await res.json();
  logUsage(model, data.usage);
  const reply = parseReply(data);
  const extra = await beforeDone(reply);
  done(reply);
  return json({ ...forBrowser(reply), ...extra });
}

// ---------- /api/memory: the owner's view of what Pip remembers ----------
async function memoryApi(request, env, ctx, path) {
  const who = await whoIs(request, env);
  if (who.error) return who.error;
  const uid = who.uid;
  if (!env.DB) return json({ error: 'Memory is not set up on this Worker.' }, 503);
  const db = env.DB, method = request.method, profile = profileFrom(request);
  const body = ['POST', 'PATCH'].includes(method) ? await request.json().catch(() => ({})) : {};
  let m;

  if (path === '/api/memory' && method === 'GET') return json({ ...(await listMemory(db, uid, profile)), profile });
  if (path === '/api/memory' && method === 'DELETE') { await forgetEverything(db, uid, profile); return json({ ok: true }); }
  if (path === '/api/memory/end' && method === 'POST') {
    // The browser says a conversation is over: summarize it now rather than waiting for it to go stale.
    if (validConversationId(body.conversationId)) later(ctx, summarize(db, uid, body.conversationId, toolCaller(env)));
    return json({ ok: true });
  }
  if (path === '/api/memory/facts' && method === 'POST') {
    const fact = await addFact(db, uid, body.text, Date.now(), cleanScope(body.scope) || profile);
    return fact ? json(fact, 201) : json({ error: 'Fact text is required.' }, 400);
  }
  if ((m = path.match(/^\/api\/memory\/facts\/(\d+)$/))) {
    const id = Number(m[1]);
    if (method === 'DELETE') { await deleteFact(db, uid, id, profile); return json({ ok: true }); }
    if (method === 'PATCH') {
      const change = {};
      if (body.text !== undefined) change.text = body.text;
      if (body.scope !== undefined) change.scope = body.scope;
      const fact = await editFact(db, uid, id, change, Date.now(), profile);
      return fact ? json(fact) : json({ error: 'Not found, or nothing valid to change.' }, 404);
    }
  }
  if ((m = path.match(/^\/api\/memory\/conversations\/([\w-]{8,64})$/)) && method === 'DELETE') {
    await deleteConversation(db, uid, m[1], profile);
    return json({ ok: true });
  }
  return json({ error: 'Not found' }, 404);
}

// ---------- /api/settings: settings that follow the owner to every device ----------
async function settingsApi(request, env) {
  const who = await whoIs(request, env);
  if (who.error) return who.error;
  const { uid } = who;
  const profile = profileFrom(request);
  const user = { mode: who.auth.mode, email: who.email, owner: who.owner, name: who.name };
  if (request.method === 'GET') {
    if (!env.DB) return json({ settings: {}, synced: false, user, profile });
    try { return json({ settings: await getSettings(env.DB, uid, profile), synced: true, user, profile }); }
    catch (err) { console.error('settings load failed:', err); return json({ settings: {}, synced: false, user }); }
  }
  if (request.method === 'PUT') {
    if (!env.DB) return json({ error: 'Settings sync needs the D1 database.' }, 503);
    const body = await request.json().catch(() => null);
    const out = await putSettings(env.DB, uid, body?.settings, Date.now(), profile);
    return out.error ? json({ error: out.error }, 400) : json({ settings: out.settings, synced: true, user, profile });
  }
  return json({ error: 'Use GET or PUT' }, 405);
}

// ---------- /api/reminders and /api/push ----------
// GET /api/reminders?device=..&visible=1   list (and check in, so the cron knows a screen will ring them)
// POST /api/reminders { text, at | inMinutes, timezone }   add by hand
// PATCH /api/reminders/:id { done | fired | snoozeMinutes }   DELETE /api/reminders/:id
async function remindersApi(request, env, path) {
  const who = await whoIs(request, env);
  if (who.error) return who.error;
  const { uid } = who;
  if (!env.DB) return json({ error: 'Reminders need the D1 database.' }, 503);
  const db = env.DB, url = new URL(request.url), profile = profileFrom(request);
  const id = Number(path.split('/')[3]);
  if (path === '/api/reminders' && request.method === 'GET') {
    if (url.searchParams.get('visible') === '1') await checkIn(db, uid, url.searchParams.get('device'), Date.now(), profile);
    return json({ reminders: await listReminders(db, uid, Date.now(), profile), now: Date.now() });
  }
  if (path === '/api/reminders' && request.method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const text = cleanText(body.text);
    const dueAt = resolveDue({ in_minutes: body.inMinutes, at: body.at }, typeof body.timezone === 'string' ? body.timezone : 'UTC');
    if (!text || !dueAt) return json({ error: 'Send text and a future time.' }, 400);
    return json({ reminder: await addReminder(db, uid, { text, dueAt, profile }) });
  }
  if (Number.isInteger(id) && id > 0 && request.method === 'PATCH') {
    const r = await updateReminder(db, uid, id, (await request.json().catch(() => ({}))) || {});
    return r ? json({ reminder: r }) : json({ error: 'Nothing to change.' }, 400);
  }
  if (Number.isInteger(id) && id > 0 && request.method === 'DELETE') { await deleteReminder(db, uid, id); return json({ ok: true }); }
  return json({ error: 'Not found' }, 404);
}

async function pushApi(request, env, path) {
  const who = await whoIs(request, env);
  if (who.error) return who.error;
  const { uid } = who;
  if (!env.DB) return json({ error: 'Notifications need the D1 database.' }, 503);
  const db = env.DB;
  if (path === '/api/push/key') return json({ publicKey: (await vapidKeys(db)).publicKey });
  if (path === '/api/push/subscribe') {
    const body = await request.json().catch(() => ({}));
    const endpoint = body?.subscription?.endpoint || body?.endpoint;
    if (request.method === 'POST') return (await saveSubscription(db, uid, endpoint)) ? json({ ok: true }) : json({ error: 'Bad subscription.' }, 400);
    if (request.method === 'DELETE') { await removeSubscription(db, endpoint, uid); return json({ ok: true }); }
  }
  if (path === '/api/push/pending') return json({ reminders: await pendingForPush(db, uid) });
  if (path === '/api/push/test' && request.method === 'POST') {
    await addReminder(db, uid, { text: 'Test notification from Pip', dueAt: Date.now() - 1000 }).then(r => updateReminder(db, uid, r.id, { fired: true }));
    return json({ sent: await pushAll(db, uid, env.PUSH_SUBJECT) });
  }
  return json({ error: 'Not found' }, 404);
}

// ---------- /api/people: the owner invites people to have their own Pip ----------
// GET list · POST { email, name } · DELETE /api/people/<email>?keep=1 (keep their data)
async function peopleApi(request, env, path) {
  const who = await whoIs(request, env);
  if (who.error) return who.error;
  if (!who.owner) return json({ error: 'Only the owner can manage people.' }, 403);
  if (!env.DB) return json({ error: 'People need the D1 database.' }, 503);
  if (path === '/api/people' && request.method === 'GET') return json({ members: await listMembers(env.DB) });
  if (path === '/api/people' && request.method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const m = await addMember(env.DB, body.email, body.name);
    return m ? json({ member: m }, 201) : json({ error: 'That doesn\'t look like an email address.' }, 400);
  }
  const email = decodeURIComponent(path.slice('/api/people/'.length));
  if (request.method === 'DELETE' && validEmail(email.toLowerCase())) {
    await removeMember(env.DB, email, { forget: new URL(request.url).searchParams.get('keep') !== '1' });
    return json({ ok: true });
  }
  return json({ error: 'Not found' }, 404);
}

// ---------- /api/journal, /api/weather and /api/diary ----------
// GET /api/journal — every entry this person can see in this profile; DELETE /api/journal/<id>.
async function journalApi(request, env, path) {
  const who = await whoIs(request, env);
  if (who.error) return who.error;
  if (!env.DB) return json({ error: 'The journal needs the D1 database.' }, 503);
  const profile = profileFrom(request);
  if (path === '/api/journal' && request.method === 'GET') return json({ entries: await listJournal(env.DB, who.uid, profile), profile });
  const m = path.match(/^\/api\/journal\/(\d+)$/);
  if (m && request.method === 'DELETE') return (await deleteJournal(env.DB, who.uid, profile, Number(m[1]))) ? json({ ok: true }) : json({ error: 'Not found' }, 404);
  return json({ error: 'Not found' }, 404);
}

// POST /api/timing { id, via, device, heard, voice } — the screen's half of a reply's timing (replylog.js).
async function timingApi(request, env) {
  if (request.method !== 'POST') return json({ error: 'Use POST' }, 405);
  const who = await whoIs(request, env);
  if (who.error) return who.error;
  if (!env.DB) return new Response(null, { status: 204 });
  const ok = await logScreenSide(env.DB, who.uid, await request.json().catch(() => null)).catch(err => { console.error('timing save failed:', err); return false; });
  return ok ? new Response(null, { status: 204 }) : json({ error: 'Bad timing.' }, 400);
}

// POST /api/wakestats — the wake word's few-minute report from a screen (replylog.js).
async function wakeStatsApi(request, env) {
  if (request.method !== 'POST') return json({ error: 'Use POST' }, 405);
  const who = await whoIs(request, env);
  if (who.error) return who.error;
  if (!env.DB) return new Response(null, { status: 204 });
  const ok = await logWake(env.DB, who.uid, await request.json().catch(() => null), profileFrom(request)).catch(err => { console.error('wake stats save failed:', err); return false; });
  return ok ? new Response(null, { status: 204 }) : json({ error: 'Bad stats.' }, 400);
}

async function weatherApi(request, env) {
  const who = await whoIs(request, env);
  if (who.error) return who.error;
  return json({ weather: await getWeather(request.cf) });
}

// GET /api/diary?tz=America/Denver — writes up to two missing entries first, then lists them.
async function diaryApi(request, env) {
  const who = await whoIs(request, env);
  if (who.error) return who.error;
  if (!env.DB) return json({ error: 'The diary needs the D1 database.' }, 503);
  const profile = profileFrom(request);
  const tz = (new URL(request.url).searchParams.get('tz') || 'UTC').slice(0, 64);
  let wrote = 0;
  if (env.ANTHROPIC_API_KEY) {
    try {
      for (const day of (await daysToWrite(env.DB, who.uid, profile, tz)).slice(0, 2)) {
        if (await writeEntry(env.DB, who.uid, profile, day, tz, toolCaller(env), { name: env.ROBOT_NAME || 'Pip' })) wrote++;
      }
    } catch (err) { console.error('diary writing failed:', err); }
  }
  return json({ entries: await listDiary(env.DB, who.uid, profile), wrote, profile });
}

// ---------- /api/tts: Pip's hosted voice ----------
// POST { text, voice } -> audio/mpeg. 503 when off, 429 over the daily cap: the browser
// falls back to its own voice in both cases.
async function ttsApi(request, env, ctx) {
  if (request.method !== 'POST') return json({ error: 'Use POST' }, 405);
  const who = await whoIs(request, env);
  if (who.error) return who.error;
  const { uid } = who;
  if (!ttsEnabled(env)) return json({ error: 'Hosted voice is off.' }, 503);

  const body = await request.json().catch(() => ({}));
  const text = cleanSpeechText(body?.text);
  if (!text) return json({ error: 'Nothing to say.' }, 400);
  if (text.length > MAX_TTS_CHARS) return json({ error: `Keep it under ${MAX_TTS_CHARS} characters.` }, 413);
  const speaker = AURA_SPEAKERS.includes(body?.voice) ? body.voice : DEFAULT_SPEAKER;

  if (env.DB) {
    try {
      if (await usageToday(env.DB, uid, 'tts_chars') + text.length > dailyCap(env)) {
        return json({ error: 'Daily voice limit reached.' }, 429);
      }
    } catch (err) { console.error('usage check failed:', err); }
  }

  let audio;
  try { audio = await synthesize(env, text, speaker); }
  catch (err) {
    console.error('TTS failed:', err);
    // Say why (trimmed), so a failing voice can be diagnosed from the Test button without the dashboard.
    const why = String(err?.message || err).replace(/\s+/g, ' ').slice(0, 160);
    return json({ error: 'Voice service error.', detail: why }, 502);
  }
  if (env.DB) later(ctx, addUsage(env.DB, uid, 'tts_chars', text.length));
  return new Response(audio, { headers: { 'content-type': 'audio/mpeg', 'cache-control': 'no-store' } });
}

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/chat') return chat(request, env, ctx);
    if (pathname === '/api/memory' || pathname.startsWith('/api/memory/')) return memoryApi(request, env, ctx, pathname);
    if (pathname === '/api/settings') return settingsApi(request, env);
    if (pathname === '/api/tts') return ttsApi(request, env, ctx);
    if (pathname === '/api/weather') return weatherApi(request, env);
    if (pathname === '/api/timing') return timingApi(request, env);
    if (pathname === '/api/wakestats') return wakeStatsApi(request, env);
    if (pathname === '/api/journal' || pathname.startsWith('/api/journal/')) return journalApi(request, env, pathname);
    if (pathname === '/api/diary') return diaryApi(request, env);
    if (pathname === '/api/reminders' || pathname.startsWith('/api/reminders/')) return remindersApi(request, env, pathname);
    if (pathname.startsWith('/api/push/')) return pushApi(request, env, pathname);
    if (pathname === '/api/people' || pathname.startsWith('/api/people/')) return peopleApi(request, env, pathname);
    if (pathname === '/api/health') {
      return json({
        ok: true, model: env.MODEL || 'claude-haiku-5-5', name: env.ROBOT_NAME || 'Pip', tokenRequired: !!env.ACCESS_TOKEN,
        version: env.CF_VERSION_METADATA?.id || null, // changes on every deploy; screens reload when it does
        built: env.CF_VERSION_METADATA?.timestamp || null, // when that version was uploaded, for the build stamp
        memory: !!env.DB,
        auth: env.POLICY_AUD && env.TEAM_DOMAIN ? 'access' : env.ACCESS_TOKEN ? 'token' : 'open',
        tts: ttsEnabled(env), speakers: AURA_SPEAKERS, defaultSpeaker: DEFAULT_SPEAKER,
        defaultPersonality: DEFAULT_PERSONALITY,
        personalities: Object.entries(PERSONALITIES).map(([id, p]) => ({ id, label: p.label, blurb: p.blurb, voice: p.voice })),
        skills: SKILLS.map(({ id, name, where }) => ({ id, name, where })),
      });
    }
    if (pathname.startsWith('/api/')) return json({ error: 'Not found' }, 404);
    return env.ASSETS.fetch(request);
  },
  // Every minute: push due reminders to phones when no Pip screen is open to ring them.
  // Once a day (10:17 UTC, the middle of the night in the US): clear out old rows.
  async scheduled(event, env, ctx) {
    if (!env.DB) return;
    ctx.waitUntil(pushDue(env.DB, env.PUSH_SUBJECT).then(r => { if (r.due) console.log('reminders due', r); }));
    const t = new Date(event?.scheduledTime || Date.now());
    if (t.getUTCHours() === 10 && t.getUTCMinutes() === 17) ctx.waitUntil(tidyUp(env.DB).catch(err => console.error('tidy-up failed:', err)));
  },
};

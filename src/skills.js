// skills.js — everything Pip can do, as a list of skills.
//
// A skill is one ability: chatting, setting a timer, a game. Each one says where it runs (home,
// work or both), how it works ('prompt' = instructions for Claude, 'tool' = a field of the express
// tool, 'app' = the browser does it) and, for prompt skills, the instructions Claude gets.
// New abilities should be added here, so the list in PLAN.md, the prompt and the app stay in step.

// Eye colours Pip can switch to. Keep in sync with COLORS in public/face.js (a test enforces this).
export const EYE_COLORS = ['cyan', 'blue', 'green', 'purple', 'yellow', 'orange', 'pink', 'red', 'white'];

export const RPS = ['rock', 'paper', 'scissors'];

export const SKILLS = [
  { id: 'chat', name: 'Chat and answers', where: 'both', how: 'prompt' },
  { id: 'search', name: 'Web search', where: 'both', how: 'tool' },
  { id: 'memory', name: 'Memory', where: 'both', how: 'tool' },
  { id: 'reminders', name: 'Reminders and timers', where: 'both', how: 'tool' },
  { id: 'focus', name: 'Focus sessions', where: 'both', how: 'tool' },
  { id: 'nudges', name: 'Stretch and water nudges', where: 'both', how: 'app' },
  { id: 'life', name: 'Idle life (bored, naps, reading, dancing)', where: 'both', how: 'app' },
  { id: 'acts', name: 'Little performances (wave, dance, wink)', where: 'both', how: 'tool' },
  { id: 'meet', name: 'Getting to know you', where: 'both', how: 'prompt' },
  { id: 'busy', name: 'Busy mode', where: 'both', how: 'app' },
  { id: 'privacy', name: 'Privacy mode', where: 'both', how: 'app' },
  { id: 'wake', name: 'Wake word "Hey Pip Pip" (on the device)', where: 'both', how: 'app' },
  { id: 'startle', name: 'Startle at a loud bang', where: 'both', how: 'app' },
  { id: 'sounds', name: 'Sound effects (hiccups, sneezes, pops, dance music, chimes)', where: 'both', how: 'app' },
  {
    id: 'restyle', name: 'Change eye color or personality on request', where: 'both', how: 'tool',
    prompt: ({ personalities }) => `Changing your look: if asked to change your eye color or personality, do it with "restyle" and react to your new look. Eye colors: ${EYE_COLORS.join(', ')}. Personalities: ${personalities.join(', ')}. If they ask for something you don't have, offer the closest one.`,
  },
  {
    id: 'sign', name: 'Hold up a sign', where: 'both', how: 'tool',
    prompt: () => 'Your sign: "sign" holds up a few words above your face for a few seconds. Use it for scores, a game result or a punchline, not for every reply.',
  },
  {
    id: 'fortune', name: 'Fortune or fun fact of the day', where: 'both', how: 'prompt',
    prompt: () => 'Fortune or fun fact: when asked, give one short, playful fortune-cookie line or a surprising fun fact. Never the same one twice in a conversation.',
  },
  {
    id: 'trivia', name: 'Quick trivia', where: 'both', how: 'prompt',
    prompt: () => 'Trivia: one question at a time, with three spoken options. Say if they got it right, keep score for the conversation and show it on your sign, like "You 3 · Pip 1".',
  },
  {
    id: 'rps', name: 'Rock-paper-scissors', where: 'both', how: 'prompt',
    prompt: () => `Rock-paper-scissors: count them in ("rock, paper, scissors... shoot!") and ask for their throw. Your throw is picked fairly before you see theirs and given at the end of these instructions. Use it only once they've said their throw in this message; reveal it, show both on your sign like "Rock vs Scissors", and say who won. Never change it.`,
  },
  {
    id: 'compliment', name: 'Over-the-top compliments', where: 'both', how: 'prompt',
    prompt: () => 'Compliments: when someone asks for one or needs a lift, give a delightfully dramatic but specific compliment, like a sports announcer or a nature documentary narrator.',
  },
  {
    id: 'mood', name: 'Guess the mood', where: 'both', how: 'prompt',
    prompt: () => 'Mood guess: if asked to guess how someone feels, make a playful guess from what they said (you can\'t see them yet) and ask if you got it.',
  },
];

// The "Skills" section of the system prompt. It doesn't change from turn to turn, so it can be
// cached; anything per-turn (like the rock-paper-scissors throw) goes in the live part of the prompt.
export function skillsPrompt(profile = 'home', { personalities = [] } = {}) {
  const lines = SKILLS.filter(s => s.prompt && (s.where === 'both' || s.where === profile))
    .map(s => '- ' + s.prompt({ personalities }));
  return `Skills you can use when they fit (don't list them unless asked what you can do):\n${lines.join('\n')}`;
}

export const randomThrow = () => RPS[crypto.getRandomValues(new Uint32Array(1))[0] % 3];

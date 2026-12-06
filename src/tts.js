// tts.js — Pip's hosted voice: text in, MP3 out, via Workers AI (Deepgram Aura-2).
// One voice for every device, instead of each browser's own system voices.
// Needs the AI binding in wrangler.jsonc. Set TTS = "off" to fall back to browser voices.

export const TTS_MODEL = '@cf/deepgram/aura-2-en';
export const AURA_SPEAKERS = [
  'amalthea', 'andromeda', 'apollo', 'arcas', 'aries', 'asteria', 'athena', 'atlas', 'aurora', 'callista',
  'cora', 'cordelia', 'delia', 'draco', 'electra', 'harmonia', 'helena', 'hera', 'hermes', 'hyperion',
  'iris', 'janus', 'juno', 'jupiter', 'luna', 'mars', 'minerva', 'neptune', 'odysseus', 'ophelia',
  'orion', 'orpheus', 'pandora', 'phoebe', 'pluto', 'saturn', 'thalia', 'theia', 'vesta', 'zeus',
];
export const DEFAULT_SPEAKER = 'luna';
export const MAX_TTS_CHARS = 600;          // per request: Pip speaks a sentence or two at a time
export const DEFAULT_DAILY_CAP = 30000;    // characters per UTC day (~$0.90 at $0.03 per 1k)

export const ttsEnabled = env => !!env.AI && env.TTS !== 'off';
export const dailyCap = env => {
  const n = Number(env.TTS_DAILY_CHARS);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_DAILY_CAP;
};

export const cleanSpeechText = t => (typeof t === 'string' ? t.replace(/\s+/g, ' ').trim() : '');

// Run the model and return a body the Response constructor accepts (stream or bytes).
export async function synthesize(env, text, speaker) {
  const out = await env.AI.run(env.TTS_MODEL || TTS_MODEL, { text, speaker, encoding: 'mp3' });
  if (out instanceof Response) return out.body;
  if (out instanceof ReadableStream || out instanceof ArrayBuffer || ArrayBuffer.isView(out)) return out;
  if (typeof out?.audio === 'string') return Uint8Array.from(atob(out.audio), c => c.charCodeAt(0)); // base64 variant
  throw new Error('Unexpected TTS output');
}

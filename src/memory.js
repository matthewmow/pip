// memory.js — Pip's long-term memory in Cloudflare D1 (binding: DB).
// Everything here is optional: with no DB binding the Worker behaves as before.

import { factsVisible, convsVisible, cleanProfile, cleanScope } from './profiles.js';

const MAX_FACTS = 100;          // facts given to Claude each turn
const RECENT_SUMMARIES = 3;     // past-conversation summaries given to Claude
const IDLE_MS = 30 * 60 * 1000; // a conversation untouched this long is over and gets summarized
const MAX_FACT_CHARS = 200;
const MAX_SUMMARY_TRIES = 3;      // a summary that keeps failing is left alone until the conversation moves on

export const validConversationId = id => typeof id === 'string' && /^[\w-]{8,64}$/.test(id);
const cleanFact = t => (typeof t === 'string' ? t.trim().replace(/\s+/g, ' ').slice(0, MAX_FACT_CHARS) : '');

// ---------- reading ----------
// Every function takes uid: whose Pip this is ('owner', or an invited person's email).
// profile ('home' | 'work') decides which facts and conversations are visible (see profiles.js).
export async function loadMemory(db, uid, currentId, profile = 'home') {
  const [facts, summaries] = await db.batch([
    db.prepare(`SELECT id, text FROM facts WHERE user_id = ? AND ${factsVisible(profile)} ORDER BY id DESC LIMIT ?`).bind(uid, MAX_FACTS),
    db.prepare(`SELECT id, summary, updated_at FROM conversations
                WHERE user_id = ? AND ${convsVisible(profile)} AND summary IS NOT NULL AND id != ? ORDER BY updated_at DESC LIMIT ?`).bind(uid, currentId || '', RECENT_SUMMARIES),
  ]);
  return { facts: facts.results.reverse(), summaries: summaries.results.reverse() };
}

const dayLabel = (ms, tz) => {
  try { return new Date(ms).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: tz }); }
  catch { return new Date(ms).toISOString().slice(0, 10); }
};

// The part of the system prompt that carries memory. Fact ids let Claude ask to forget one.
export function memoryPrompt({ facts, summaries }, tz) {
  const parts = [];
  if (facts.length) parts.push('What you know about your owner (number in brackets is the fact id):\n' +
    facts.map(f => `- [${f.id}] ${f.text}`).join('\n'));
  if (summaries.length) parts.push('Recent conversations:\n' +
    summaries.map(s => `- ${dayLabel(s.updated_at, tz)}: ${s.summary}`).join('\n'));
  const known = parts.length ? parts.join('\n\n') + '\n\n' : 'You don\'t know anything about your owner yet.\n\n';
  return `${known}Memory:
- Use what you know the way a friend would: bring it up when it fits, ask how things went, but don't recite it.
- When they tell you something lasting about themselves (interests, teams, people and pets, work, plans, important dates), add a short third-person fact to "remember", like "Likes Utah football." Skip small talk and anything you already know.
- If they ask you to forget something, or a fact is now wrong, put its id in "forget" and tell them it's gone.
- The facts are the source of truth. Summaries are background: if a summary mentions something that isn't in the facts, don't bring it up unless they do, since they may have asked you to forget it.`;
}

// ---------- writing ----------
// New facts are scoped to the profile they were learned in; first-run answers (name, interests)
// are scoped 'both' so work Pip knows who you are too.
export async function saveTurn(db, uid, convId, userText, reply, now = Date.now(), { profile = 'home', onboarding = false } = {}) {
  profile = cleanProfile(profile);
  const scope = onboarding ? 'both' : profile;
  // Messages only go into a conversation that belongs to this person.
  const msg = (role, content, at) => db.prepare(`INSERT INTO messages (conversation_id, role, content, created_at)
    SELECT ?1, ?2, ?3, ?4 WHERE EXISTS (SELECT 1 FROM conversations WHERE id = ?1 AND user_id = ?5)`).bind(convId, role, content, at, uid);
  const stmts = [
    db.prepare(`INSERT INTO conversations (id, started_at, updated_at, user_id, profile) VALUES (?1, ?2, ?2, ?3, ?4)
                ON CONFLICT (id) DO UPDATE SET updated_at = ?2, summary_tries = 0 WHERE conversations.user_id = ?3`).bind(convId, now, uid, profile),
    msg('user', userText, now),
    msg('assistant', reply.say, now + 1),
  ];
  for (const t of (reply.remember || []).map(cleanFact).filter(Boolean).slice(0, 5)) {
    stmts.push(db.prepare('INSERT INTO facts (text, created_at, updated_at, conversation_id, user_id, scope) VALUES (?, ?, ?, ?, ?, ?)').bind(t, now, now, convId, uid, scope));
  }
  for (const id of (reply.forget || []).filter(Number.isInteger).slice(0, 10)) {
    stmts.push(db.prepare(`DELETE FROM facts WHERE id = ? AND user_id = ? AND ${factsVisible(profile)}`).bind(id, uid));
  }
  await db.batch(stmts);
}

// ---------- summarizing ----------
const SUMMARY_TOOL = {
  name: 'save_memory',
  description: 'Save what is worth remembering from a finished conversation.',
  input_schema: {
    type: 'object',
    properties: {
      summary: { type: 'string', description: 'One to three sentences, third person, about what the owner talked about and anything worth following up on later. Plain text. Describe the conversation only; don\'t mention the fact list. Leave out anything the owner asked the robot to forget.' },
      new_facts: { type: 'array', items: { type: 'string' }, description: 'Lasting facts about the owner not already in the known facts. Short, third person. Often empty.' },
      outdated_fact_ids: { type: 'array', items: { type: 'integer' }, description: 'Ids of known facts that this conversation shows are wrong or duplicated.' },
    },
    required: ['summary', 'new_facts', 'outdated_fact_ids'],
  },
};

// Conversations that are over (idle, or explicitly ended) but not yet summarized.
// Returns [{ id, user_id }] so each is summarized against its own person's facts.
export async function staleConversations(db, now = Date.now(), exceptId = '') {
  const { results } = await db.prepare(`SELECT id, user_id FROM conversations
      WHERE (summarized_at IS NULL OR summarized_at < updated_at) AND summary_tries < ? AND updated_at < ? AND id != ?
      ORDER BY updated_at LIMIT 2`).bind(MAX_SUMMARY_TRIES, now - IDLE_MS, exceptId).all();
  return results;
}

// Ask Claude to summarize one conversation and tidy the fact list. `callClaude` is injected
// so this file stays free of HTTP details.
export async function summarize(db, uid, convId, callClaude, now = Date.now()) {
  // The conversation's own profile decides which facts it can see, add to and tidy.
  const conv = await db.prepare('SELECT profile FROM conversations WHERE id = ? AND user_id = ?').bind(convId, uid).first();
  const profile = cleanProfile(conv?.profile);
  const [msgs, facts] = await db.batch([
    db.prepare(`SELECT m.role, m.content FROM messages m JOIN conversations c ON c.id = m.conversation_id
                WHERE m.conversation_id = ? AND c.user_id = ? ORDER BY m.id`).bind(convId, uid),
    db.prepare(`SELECT id, text FROM facts WHERE user_id = ? AND ${factsVisible(profile)} ORDER BY id`).bind(uid),
  ]);
  if (msgs.results.length < 2) {
    await db.prepare('UPDATE conversations SET summarized_at = ? WHERE id = ? AND user_id = ?').bind(now, convId, uid).run();
    return null;
  }
  const transcript = msgs.results.map(m => `${m.role === 'user' ? 'Owner' : 'Robot'}: ${m.content}`).join('\n').slice(-20000);
  const known = facts.results.map(f => `[${f.id}] ${f.text}`).join('\n') || '(none)';
  const input = await callClaude({
    system: 'You keep the long-term memory of a small desk robot. Read the conversation between the robot and its owner and save what matters for future chats.',
    tools: [SUMMARY_TOOL],
    tool: SUMMARY_TOOL.name,
    messages: [{ role: 'user', content: `Known facts:\n${known}\n\nConversation:\n${transcript}` }],
  });
  if (!input || typeof input.summary !== 'string') {
    // Claude didn't answer usefully: count it, so a conversation that can't be summarized isn't retried forever.
    await db.prepare('UPDATE conversations SET summary_tries = summary_tries + 1 WHERE id = ? AND user_id = ?').bind(convId, uid).run();
    return null;
  }

  const stmts = [db.prepare('UPDATE conversations SET summary = ?, summarized_at = ?, summary_tries = 0 WHERE id = ? AND user_id = ?').bind(input.summary.trim(), now, convId, uid)];
  for (const t of (input.new_facts || []).map(cleanFact).filter(Boolean).slice(0, 10)) {
    stmts.push(db.prepare('INSERT INTO facts (text, created_at, updated_at, conversation_id, user_id, scope) VALUES (?, ?, ?, ?, ?, ?)').bind(t, now, now, convId, uid, profile));
  }
  for (const id of (input.outdated_fact_ids || []).filter(Number.isInteger).slice(0, 20)) {
    stmts.push(db.prepare(`DELETE FROM facts WHERE id = ? AND user_id = ? AND ${factsVisible(profile)}`).bind(id, uid));
  }
  await db.batch(stmts);
  return input;
}

// ---------- the memory page ----------
// The memory page shows (and edits) only what the current profile can see.
export async function listMemory(db, uid, profile = 'home') {
  const [facts, convs] = await db.batch([
    db.prepare(`SELECT id, text, scope, created_at FROM facts WHERE user_id = ? AND ${factsVisible(profile)} ORDER BY id DESC`).bind(uid),
    db.prepare(`SELECT c.id, c.started_at, c.updated_at, c.summary, c.profile, COUNT(m.id) AS messages
                FROM conversations c LEFT JOIN messages m ON m.conversation_id = c.id
                WHERE c.user_id = ? AND ${convsVisible(profile).replace('profile', 'c.profile')} GROUP BY c.id ORDER BY c.updated_at DESC LIMIT 100`).bind(uid),
  ]);
  return { facts: facts.results, conversations: convs.results };
}

export async function addFact(db, uid, text, now = Date.now(), scope = 'home') {
  const t = cleanFact(text);
  if (!t) return null;
  return db.prepare('INSERT INTO facts (text, created_at, updated_at, user_id, scope) VALUES (?, ?, ?, ?, ?) RETURNING id, text, scope, created_at')
    .bind(t, now, now, uid, cleanScope(scope) || 'home').first();
}

// change: { text?, scope? }. Only facts the profile can see can be changed.
export async function editFact(db, uid, id, change, now = Date.now(), profile = 'home') {
  if (typeof change === 'string') change = { text: change };
  const sets = [], args = [];
  if (change?.text !== undefined) {
    const t = cleanFact(change.text);
    if (!t) return null;
    sets.push('text = ?'); args.push(t);
  }
  if (change?.scope !== undefined) {
    const sc = cleanScope(change.scope);
    if (!sc) return null;
    sets.push('scope = ?'); args.push(sc);
  }
  if (!sets.length) return null;
  return db.prepare(`UPDATE facts SET ${sets.join(', ')}, updated_at = ? WHERE id = ? AND user_id = ? AND ${factsVisible(profile)}
    RETURNING id, text, scope, created_at`).bind(...args, now, id, uid).first();
}

export const deleteFact = (db, uid, id, profile = 'home') =>
  db.prepare(`DELETE FROM facts WHERE id = ? AND user_id = ? AND ${factsVisible(profile)}`).bind(id, uid).run();

export const deleteConversation = (db, uid, id, profile = 'home') => db.batch([
  db.prepare(`DELETE FROM messages WHERE conversation_id = ? AND EXISTS (SELECT 1 FROM conversations WHERE id = ? AND user_id = ? AND ${convsVisible(profile)})`).bind(id, id, uid),
  db.prepare(`DELETE FROM conversations WHERE id = ? AND user_id = ? AND ${convsVisible(profile)}`).bind(id, uid),
]);

// Forget one person's memory. At home that's everything; at work, only work facts and conversations
// (facts shared with home stay).
export function forgetEverything(db, uid, profile = 'home') {
  const work = profile === 'work';
  return db.batch([
    db.prepare(`DELETE FROM messages WHERE conversation_id IN (SELECT id FROM conversations WHERE user_id = ? AND ${convsVisible(profile)})`).bind(uid),
    db.prepare(`DELETE FROM conversations WHERE user_id = ? AND ${convsVisible(profile)}`).bind(uid),
    db.prepare(`DELETE FROM facts WHERE user_id = ? AND ${work ? "scope = 'work'" : '1 = 1'}`).bind(uid),
  ]);
}

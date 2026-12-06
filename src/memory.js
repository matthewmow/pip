// memory.js — Pip's long-term memory in Cloudflare D1 (binding: DB).
// Everything here is optional: with no DB binding the Worker behaves as before.

const MAX_FACTS = 100;          // facts given to Claude each turn
const RECENT_SUMMARIES = 3;     // past-conversation summaries given to Claude
const IDLE_MS = 30 * 60 * 1000; // a conversation untouched this long is over and gets summarized
const MAX_FACT_CHARS = 200;

export const validConversationId = id => typeof id === 'string' && /^[\w-]{8,64}$/.test(id);
const cleanFact = t => (typeof t === 'string' ? t.trim().replace(/\s+/g, ' ').slice(0, MAX_FACT_CHARS) : '');

// ---------- reading ----------
// Every function takes uid: whose Pip this is ('owner', or an invited person's email).
export async function loadMemory(db, uid, currentId) {
  const [facts, summaries] = await db.batch([
    db.prepare('SELECT id, text FROM facts WHERE user_id = ? ORDER BY id DESC LIMIT ?').bind(uid, MAX_FACTS),
    db.prepare(`SELECT id, summary, updated_at FROM conversations
                WHERE user_id = ? AND summary IS NOT NULL AND id != ? ORDER BY updated_at DESC LIMIT ?`).bind(uid, currentId || '', RECENT_SUMMARIES),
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
export async function saveTurn(db, uid, convId, userText, reply, now = Date.now()) {
  // Messages only go into a conversation that belongs to this person.
  const msg = (role, content, at) => db.prepare(`INSERT INTO messages (conversation_id, role, content, created_at)
    SELECT ?1, ?2, ?3, ?4 WHERE EXISTS (SELECT 1 FROM conversations WHERE id = ?1 AND user_id = ?5)`).bind(convId, role, content, at, uid);
  const stmts = [
    db.prepare(`INSERT INTO conversations (id, started_at, updated_at, user_id) VALUES (?1, ?2, ?2, ?3)
                ON CONFLICT (id) DO UPDATE SET updated_at = ?2 WHERE conversations.user_id = ?3`).bind(convId, now, uid),
    msg('user', userText, now),
    msg('assistant', reply.say, now + 1),
  ];
  for (const t of (reply.remember || []).map(cleanFact).filter(Boolean).slice(0, 5)) {
    stmts.push(db.prepare('INSERT INTO facts (text, created_at, updated_at, conversation_id, user_id) VALUES (?, ?, ?, ?, ?)').bind(t, now, now, convId, uid));
  }
  for (const id of (reply.forget || []).filter(Number.isInteger).slice(0, 10)) {
    stmts.push(db.prepare('DELETE FROM facts WHERE id = ? AND user_id = ?').bind(id, uid));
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
      WHERE (summarized_at IS NULL OR summarized_at < updated_at) AND updated_at < ? AND id != ?
      ORDER BY updated_at LIMIT 2`).bind(now - IDLE_MS, exceptId).all();
  return results;
}

// Ask Claude to summarize one conversation and tidy the fact list. `callClaude` is injected
// so this file stays free of HTTP details.
export async function summarize(db, uid, convId, callClaude, now = Date.now()) {
  const [msgs, facts] = await db.batch([
    db.prepare(`SELECT m.role, m.content FROM messages m JOIN conversations c ON c.id = m.conversation_id
                WHERE m.conversation_id = ? AND c.user_id = ? ORDER BY m.id`).bind(convId, uid),
    db.prepare('SELECT id, text FROM facts WHERE user_id = ? ORDER BY id').bind(uid),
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
  if (!input || typeof input.summary !== 'string') return null;

  const stmts = [db.prepare('UPDATE conversations SET summary = ?, summarized_at = ? WHERE id = ? AND user_id = ?').bind(input.summary.trim(), now, convId, uid)];
  for (const t of (input.new_facts || []).map(cleanFact).filter(Boolean).slice(0, 10)) {
    stmts.push(db.prepare('INSERT INTO facts (text, created_at, updated_at, conversation_id, user_id) VALUES (?, ?, ?, ?, ?)').bind(t, now, now, convId, uid));
  }
  for (const id of (input.outdated_fact_ids || []).filter(Number.isInteger).slice(0, 20)) {
    stmts.push(db.prepare('DELETE FROM facts WHERE id = ? AND user_id = ?').bind(id, uid));
  }
  await db.batch(stmts);
  return input;
}

// ---------- the memory page ----------
export async function listMemory(db, uid) {
  const [facts, convs] = await db.batch([
    db.prepare('SELECT id, text, created_at FROM facts WHERE user_id = ? ORDER BY id DESC').bind(uid),
    db.prepare(`SELECT c.id, c.started_at, c.updated_at, c.summary, COUNT(m.id) AS messages
                FROM conversations c LEFT JOIN messages m ON m.conversation_id = c.id
                WHERE c.user_id = ? GROUP BY c.id ORDER BY c.updated_at DESC LIMIT 100`).bind(uid),
  ]);
  return { facts: facts.results, conversations: convs.results };
}

export async function addFact(db, uid, text, now = Date.now()) {
  const t = cleanFact(text);
  if (!t) return null;
  return db.prepare('INSERT INTO facts (text, created_at, updated_at, user_id) VALUES (?, ?, ?, ?) RETURNING id, text, created_at').bind(t, now, now, uid).first();
}

export async function editFact(db, uid, id, text, now = Date.now()) {
  const t = cleanFact(text);
  if (!t) return null;
  return db.prepare('UPDATE facts SET text = ?, updated_at = ? WHERE id = ? AND user_id = ? RETURNING id, text, created_at').bind(t, now, id, uid).first();
}

export const deleteFact = (db, uid, id) => db.prepare('DELETE FROM facts WHERE id = ? AND user_id = ?').bind(id, uid).run();

export const deleteConversation = (db, uid, id) => db.batch([
  db.prepare('DELETE FROM messages WHERE conversation_id = ? AND EXISTS (SELECT 1 FROM conversations WHERE id = ? AND user_id = ?)').bind(id, id, uid),
  db.prepare('DELETE FROM conversations WHERE id = ? AND user_id = ?').bind(id, uid),
]);

// Forget one person's memory (their conversations, messages and facts).
export const forgetEverything = (db, uid) => db.batch([
  db.prepare('DELETE FROM messages WHERE conversation_id IN (SELECT id FROM conversations WHERE user_id = ?)').bind(uid),
  db.prepare('DELETE FROM conversations WHERE user_id = ?').bind(uid),
  db.prepare('DELETE FROM facts WHERE user_id = ?').bind(uid),
]);

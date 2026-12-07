// wordgames.js — the word games Pip plays on screen: 20 questions, hangman, riddles, a story you
// build together and mad libs. Claude starts one through the express "wordgame" field; this module
// holds the secret (so Pip can't forget or change it), keeps count, draws the panel and runs the
// parts that don't need Claude (hangman letters, every mad-libs word). Keep WORD_GAMES in sync with
// src/skills.js (a test checks it).
//
//   const wg = createWordGames({ face, say, sign, ask, onChange, onEnd });
//   wg.apply(reply.wordgame)   // Claude started a game or updated one
//   wg.handleText(text)        // true if handled here (no need to ask Claude)
//   wg.beforeSend(text)        // count a question, add your story line, count a hint
//   wg.state()                 // what Claude needs to know, sent with each chat (or undefined)

export const WORD_GAMES = ['twenty', 'hangman', 'riddle', 'story', 'madlibs'];
export const MAX_WRONG = 6;
export const QUESTIONS = 20;
const pick = a => a[Math.floor(Math.random() * a.length)];

// ---------- pure rules (tested without a browser) ----------

export const cleanWord = w => { const s = String(w ?? '').toLowerCase().trim(); return /^[a-z]{3,14}$/.test(s) ? s : null; };

// h = { word, guessed: [letters], wrong: number }. Returns 'hit' | 'miss' | 'repeat'.
export function guessLetter(h, ch) {
  ch = String(ch).toLowerCase();
  if (!/^[a-z]$/.test(ch)) return 'repeat';
  if (h.guessed.includes(ch)) return 'repeat';
  h.guessed.push(ch);
  if (h.word.includes(ch)) return 'hit';
  h.wrong++;
  return 'miss';
}
export const hangStatus = h => ([...h.word].every(c => h.guessed.includes(c)) ? 'won' : h.wrong >= MAX_WRONG ? 'lost' : 'playing');
export const maskedWord = h => [...h.word].map(c => (h.guessed.includes(c) ? c : '_')).join(' ');

// "e", "letter e", "the letter e", "try e" → "e", otherwise null.
export function parseLetter(text) {
  const m = /^(?:(?:the )?letter |try |how about |is there an? )?([a-z])$/.exec(String(text).toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim());
  return m ? m[1] : null;
}

const BLANK = /\{([^{}]{1,30})\}/g;
export const blanksIn = template => [...String(template).matchAll(BLANK)].map(m => m[1].trim());
export function fillTemplate(template, words, wrap = w => w) {
  let i = 0;
  return String(template).replace(BLANK, () => wrap(words[i++] ?? '…'));
}
// "adjective" → "an adjective", "noun" → "a noun", "plural noun" → "a plural noun".
export const askFor = label => (/^(?:an? |the |some |your )/i.test(label) ? label : `${/^[aeiou]/i.test(label) ? 'an' : 'a'} ${label}`);

// Asking to wrap the story up isn't a line of the story.
const STORY_END = /\b(the end|wrap|ending|end it|end the story|finish)\b/i;
const QUIT = /\b(quit|stop playing|end (the )?game|close (the )?game|i'?m done|no more)\b/;

const LINES = {
  hit: ['Yes! There it is.', 'Ooh, good one!', 'You got one!', 'Nice, that\'s in there.'],
  miss: ['Nope! Pop goes a balloon.', 'Not that one. Pop!', 'Oof, no. Pop!'],
  repeat: ['You already tried that one!', 'That letter\'s used up.'],
  youWon: ['You got it! Nicely done!', 'Yes! You cracked it!'],
  pipWon: ['I win this one! Want another round?', 'Ha, I survived! Another?'],
  word: ['Ooh, nice one!', 'Ha! Perfect.', 'Love it.', 'That\'s a good one.', 'Oh, this is going to be great.'],
};

// ---------- the panel ----------

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

export function createWordGames({ face, say = () => {}, sign = () => {}, ask = () => {}, onChange = () => {}, onEnd = () => {} } = {}) {
  const root = el('div', 'game wg hidden'); root.id = 'wordgame';
  const card = el('div', 'game-card'); card.setAttribute('role', 'dialog');
  const head = el('div', 'game-head'), title = el('span'), scoreEl = el('span', 'game-score'), x = el('button', 'game-x', '×');
  x.type = 'button'; x.setAttribute('aria-label', 'Close game');
  head.append(title, scoreEl, x);
  const body = el('div', 'wg-body'), foot = el('div', 'game-foot wg-foot');
  card.append(head, body, foot); root.append(card); document.body.append(root);

  const TITLES = { twenty: '20 questions', hangman: 'Hangman', riddle: 'Riddle', story: 'Story time', madlibs: 'Mad libs' };
  let cur = null, active = false, done = false, timer = null;
  const scores = (() => { try { return JSON.parse(localStorage.getItem('rf_wg')) || {}; } catch { return {}; } })();
  const score = g => (scores[g] ??= { you: 0, pip: 0 });
  const saveScores = () => { try { localStorage.setItem('rf_wg', JSON.stringify(scores)); } catch { /* fine */ } };
  const scoreText = g => `You ${score(g).you} · Pip ${score(g).pip}`;
  const button = (label, fn, cls = '') => { const b = el('button', cls, label); b.type = 'button'; b.onclick = fn; return b; };
  // Say something once Pip has finished talking (so a game's first prompt doesn't talk over the intro).
  const whenQuiet = fn => {
    clearTimeout(timer); let n = 0;
    const tick = () => { if (!active) return; if (!face.speaking || ++n > 30) fn(); else timer = setTimeout(tick, 300); };
    timer = setTimeout(tick, 500);
  };

  function render() {
    if (!cur) return;
    title.textContent = TITLES[cur.game];
    scoreEl.textContent = ['twenty', 'hangman', 'riddle'].includes(cur.game) ? scoreText(cur.game) : '';
    body.replaceChildren(); foot.replaceChildren();
    RENDER[cur.game]();
  }

  function finish(who, { quiet = false } = {}) { // who: 'you' (they won) | 'pip' | null (no score)
    if (done) return;
    done = true;
    if (who) { score(cur.game)[who]++; saveScores(); sign(scoreText(cur.game), 6000); }
    if (!quiet) { if (who === 'you') face.play([{ name: 'surprised', dur: .5 }, { name: 'happy', dur: 1.2 }]); else if (who === 'pip') face.set('happy'); }
    render();
    onEnd({ game: cur.game, title: TITLES[cur.game], result: who === 'you' ? 'they won' : who === 'pip' ? 'Pip won' : 'finished' });
  }

  const againButton = () => button('Play again', () => ask(`Let's play ${TITLES[cur.game]} again!`), 'game-again');

  const RENDER = {
    hangman() {
      const h = cur, status = hangStatus(h);
      const balloons = el('div', 'wg-balloons');
      for (let i = 0; i < MAX_WRONG; i++) balloons.append(el('span', 'balloon' + (i < h.wrong ? ' popped' : '')));
      const word = el('div', 'wg-word', done || status !== 'playing' ? [...h.word].join(' ') : maskedWord(h));
      body.append(el('div', 'wg-sub', h.category ? `Category: ${h.category}` : 'Guess the word'), balloons, word);
      const kb = el('div', 'wg-keys');
      for (const c of 'abcdefghijklmnopqrstuvwxyz') {
        const b = button(c, () => guess(c), 'wg-key' + (h.guessed.includes(c) ? (h.word.includes(c) ? ' hit' : ' miss') : ''));
        b.disabled = done || h.guessed.includes(c);
        kb.append(b);
      }
      body.append(kb);
      foot.append(el('span', 'game-hint', done ? (status === 'won' ? 'You got it!' : 'The word was shown above.') : 'Tap a letter, or say or type one'));
      if (done) foot.append(againButton());
    },
    twenty() {
      const t = cur;
      body.append(el('div', 'wg-big', done ? 'Game over' : t.asked >= QUESTIONS ? 'Final guess!' : `Question ${Math.min(t.asked + 1, QUESTIONS)} of ${QUESTIONS}`));
      body.append(el('div', 'wg-sub', t.mode === 'pip_picks'
        ? `I\'m thinking of something${t.category ? ` in: ${t.category}` : ''}. Ask me yes or no questions!`
        : `Think of something${t.category ? ` in: ${t.category}` : ''} and answer my questions.`));
      if (done && t.mode === 'pip_picks') body.append(el('div', 'wg-word small', `It was: ${t.secret}`));
      if (done) { foot.append(el('span', 'game-hint', ''), againButton()); return; }
      if (t.mode === 'pip_picks') foot.append(el('span', 'game-hint', 'Ask by voice or typing'), button('I give up', () => ask('I give up. What is it?')));
      else foot.append(...['Yes', 'No', 'Sometimes'].map(a => button(a, () => ask(a))));
    },
    riddle() {
      const r = cur;
      body.append(el('div', 'wg-riddle', r.question));
      if (done) body.append(el('div', 'wg-word small', `Answer: ${r.answer}`));
      if (done) { foot.append(el('span', 'game-hint', ''), againButton()); return; }
      foot.append(el('span', 'game-hint', r.hintsGiven ? `Hints: ${r.hintsGiven}` : 'Say or type your guess'),
        button('Hint', () => ask('Can I have a hint?')), button('Show answer', () => { say(`It's ${r.answer}!`); finish('pip'); }));
    },
    story() {
      const list = el('div', 'wg-story');
      for (const l of cur.lines) list.append(el('p', l.who === 'pip' ? 'pip' : 'you', l.text));
      body.append(done ? el('div', 'wg-big', cur.title || 'Our story') : el('div', 'wg-sub', 'Take turns adding a line. Say "the end" when you\'re ready to wrap up.'), list);
      requestAnimationFrame(() => { list.scrollTop = list.scrollHeight; });
      if (done) foot.append(copyButton(() => `${cur.title ? cur.title + '\n\n' : ''}${cur.lines.map(l => l.text).join(' ')}`), button('New story', () => ask('Let\'s write a new story!'), 'game-again'));
      else foot.append(el('span', 'game-hint', `${cur.lines.length} lines so far`), button('The end', () => ask('Let\'s wrap up the story. Give it an ending!')));
    },
    madlibs() {
      const m = cur;
      if (done) {
        const p = el('p', 'wg-final');
        const parts = m.template.split(BLANK); // text, label, text, label, ...
        parts.forEach((part, i) => { if (i % 2 === 0) p.append(part); else p.append(el('mark', '', m.words[(i - 1) / 2] ?? '…')); });
        body.append(el('div', 'wg-big', m.title || 'Mad libs'), p);
        foot.append(copyButton(() => `${m.title ? m.title + '\n\n' : ''}${fillTemplate(m.template, m.words)}`), button('Another one', () => ask('Let\'s do another mad libs!'), 'game-again'));
        return;
      }
      const need = m.blanks.length;
      body.append(el('div', 'wg-big', `Word ${m.words.length + 1} of ${need}`), el('div', 'wg-sub', `I need ${askFor(m.blanks[m.words.length])}`));
      const chips = el('div', 'wg-chips');
      m.words.forEach(w => chips.append(el('span', 'wg-chip', w)));
      body.append(chips);
      foot.append(el('span', 'game-hint', 'Type it or say it'));
    },
  };

  function copyButton(textFn) {
    const b = button('Copy', async () => {
      try { await navigator.clipboard.writeText(textFn()); b.textContent = 'Copied!'; } catch { b.textContent = 'Couldn\'t copy'; }
      setTimeout(() => { b.textContent = 'Copy'; }, 1800);
    });
    return b;
  }

  // ----- hangman -----
  function guess(ch) {
    if (!active || done || cur.game !== 'hangman') return false;
    const r = guessLetter(cur, ch);
    say(pick(LINES[r]).replace('There it is', `There's ${ch.toUpperCase()}`));
    const s = hangStatus(cur);
    if (s === 'won') { say(pick(LINES.youWon)); finish('you'); } else if (s === 'lost') { say(`Out of balloons! It was ${cur.word}. ${pick(LINES.pipWon)}`); finish('pip'); } else render();
    return true;
  }
  function guessWord(text) {
    const t = String(text).toLowerCase().replace(/^(is it|it'?s|the word is|i guess|i think it'?s|maybe)\s+/, '').replace(/[^a-z ]/g, '').trim();
    if (!t || t.split(/\s+/).length > 1 || t.length !== cur.word.length) return false;
    if (t === cur.word) { cur.guessed = [...new Set([...cur.guessed, ...cur.word])]; say(pick(LINES.youWon)); finish('you'); return true; }
    cur.wrong++;
    say('Nope, not that word. Pop!');
    if (hangStatus(cur) === 'lost') { say(`Out of balloons! It was ${cur.word}.`); finish('pip'); } else render();
    return true;
  }

  // ----- mad libs -----
  const askWord = lead => say(`${lead ? lead + ' ' : ''}Give me ${askFor(cur.blanks[cur.words.length])}.`);
  function takeWord(text) {
    const w = String(text).replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!w) return;
    cur.words.push(w);
    if (cur.words.length < cur.blanks.length) { render(); askWord(pick(LINES.word)); return; }
    done = false; finish(null, { quiet: true });
    face.set('happy');
    say(`Okay, here it is! ${cur.title ? cur.title + '. ' : ''}${fillTemplate(cur.template, cur.words)}`, 'celebrate');
  }

  function close(quiet) {
    clearTimeout(timer);
    const was = active;
    active = false; done = false; cur = null;
    root.classList.add('hidden');
    if (was) { onChange(false); if (!quiet) say('Fun game!'); }
  }
  x.onclick = () => close();

  function start(spec) {
    close(true);
    cur = { game: spec.game };
    if (spec.game === 'hangman') Object.assign(cur, { word: spec.word, category: spec.category || '', guessed: [], wrong: 0 });
    else if (spec.game === 'twenty') Object.assign(cur, { mode: spec.mode, category: spec.category || '', secret: spec.secret || '', asked: 0 });
    else if (spec.game === 'riddle') Object.assign(cur, { question: spec.question, answer: spec.answer, hints: spec.hints || [], hintsGiven: 0 });
    else if (spec.game === 'story') Object.assign(cur, { lines: spec.add ? [{ who: 'pip', text: spec.add }] : [], title: '' });
    else if (spec.game === 'madlibs') Object.assign(cur, { title: spec.title || '', template: spec.template, blanks: blanksIn(spec.template), words: [] });
    active = true; done = false;
    root.classList.remove('hidden');
    onChange(true);
    render();
    if (spec.game === 'madlibs') whenQuiet(() => askWord(''));
  }

  function apply(spec) {
    if (!spec || typeof spec !== 'object') return;
    if (spec.game) { start(spec); return; }
    if (!active || done) return;
    if (cur.game === 'story') {
      if (spec.add) cur.lines.push({ who: 'pip', text: spec.add });
      if (spec.title) cur.title = spec.title;
      if (spec.end) {
        finish(null, { quiet: true });
        try { localStorage.setItem('rf_story', JSON.stringify({ title: cur.title, text: cur.lines.map(l => l.text).join(' '), at: Date.now() })); } catch { /* fine */ }
      } else render();
    } else if ((cur.game === 'twenty' || cur.game === 'riddle') && spec.outcome) {
      finish(spec.outcome === 'you_won' ? 'you' : 'pip');
    }
  }

  return {
    get active() { return active; },
    get playing() { return active && !done; }, // a game is on and not finished
    get game() { return cur?.game; },
    start, apply, close,
    // Your message is about to go to Claude: count it.
    beforeSend(text) {
      if (!active || done) return;
      if (cur.game === 'twenty') { cur.asked++; render(); } else if (cur.game === 'story') { if (!STORY_END.test(text)) { cur.lines.push({ who: 'you', text: String(text).trim().slice(0, 300) }); render(); } } else if (cur.game === 'riddle' && /\bhint\b/i.test(text)) { cur.hintsGiven++; render(); }
    },
    // Spoken or typed while a game is open. Returns true if handled here.
    handleText(text) {
      if (!active) return false;
      const t = String(text).toLowerCase();
      if (QUIT.test(t)) { close(); return true; }
      if (done) return false;
      if (cur.game === 'hangman') { const l = parseLetter(t); return l ? guess(l) : guessWord(t); }
      if (cur.game === 'madlibs') { takeWord(text); return true; }
      return false;
    },
    // What Claude needs to know this turn (secrets included, since only Claude sees them). Undefined when no game is running.
    state() {
      if (!active || done || !cur) return undefined;
      const c = cur;
      switch (c.game) {
        case 'hangman': return { game: 'hangman', word: c.word, category: c.category, guessed: c.guessed.join(''), wrong: c.wrong };
        case 'twenty': return { game: 'twenty', mode: c.mode, category: c.category, secret: c.mode === 'pip_picks' ? c.secret : undefined, asked: c.asked };
        case 'riddle': return { game: 'riddle', question: c.question, answer: c.answer, hints: c.hints, hintsGiven: c.hintsGiven };
        case 'story': return { game: 'story', lines: c.lines.slice(-30) };
        default: return undefined; // mad libs runs entirely here
      }
    },
  };
}

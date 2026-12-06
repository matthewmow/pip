// games.js — games Pip plays on screen. Claude starts one (express "game"); the browser runs it,
// so moves are checked here and Pip can't cheat. Keep GAMES in src/skills.js in sync.
//
//   const ttt = createTicTacToe({ face, say, sign, onChange });
//   ttt.start(); ttt.move(4); ttt.handleText('top left'); ttt.close(); ttt.active

const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
const pick = a => a[Math.floor(Math.random() * a.length)];

export function winner(b) {
  for (const [a, c, d] of LINES) if (b[a] && b[a] === b[c] && b[a] === b[d]) return { mark: b[a], line: [a, c, d] };
  return b.every(Boolean) ? { mark: 'draw', line: [] } : null;
}

// Pip's move: take a win, usually block yours, otherwise centre, corners, sides. Beatable on purpose.
export function pipMove(b, me = 'O', you = 'X', rand = Math.random) {
  const open = b.map((v, i) => (v ? null : i)).filter(i => i !== null);
  const finishing = mark => open.find(i => { const t = [...b]; t[i] = mark; return winner(t)?.mark === mark; });
  const win = finishing(me);
  if (win !== undefined) return win;
  const block = finishing(you);
  if (block !== undefined && rand() < 0.85) return block;
  if (!b[4] && rand() < 0.7) return 4;
  const corners = open.filter(i => [0, 2, 6, 8].includes(i));
  if (corners.length && rand() < 0.7) return corners[Math.floor(rand() * corners.length)];
  return open[Math.floor(rand() * open.length)];
}

// "top left", "middle", "bottom right", "3", "number seven" → 0..8, or null.
const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
export function parseSquare(text) {
  const t = ` ${String(text).toLowerCase().replace(/[^a-z0-9 ]/g, ' ')} `;
  const n = /\b([1-9])\b/.exec(t)?.[1] || Object.entries(WORDS).find(([w]) => t.includes(` ${w} `))?.[1];
  if (n) return Number(n) - 1;
  const row = /\b(top|upper)\b/.test(t) ? 0 : /\b(bottom|lower)\b/.test(t) ? 2 : null;
  const col = /\bleft\b/.test(t) ? 0 : /\bright\b/.test(t) ? 2 : null;
  const mid = /\b(middle|center|centre|mid)\b/.test(t);
  if (row !== null && col !== null) return row * 3 + col;
  if (row !== null && mid) return row * 3 + 1;
  if (col !== null && mid) return 3 + col;
  if (mid && row === null && col === null) return 4;
  return null;
}

const SAY = {
  start: ['You\'re X, go first!', 'Your move, X!', 'Let\'s go! You first.'],
  startPip: ['My turn first this time!', 'I\'ll start. Watch this.'],
  thinking: ['Hmm…', 'Let me think…', 'Ooh, tricky…', 'Okay, okay…'],
  taken: ['That one\'s taken!', 'Someone\'s already there.'],
  pipWins: ['Ha! Three in a row!', 'Gotcha! Rematch?', 'Victory for the robot!'],
  youWin: ['You got me! Rematch?', 'Nooo! Well played.', 'How did you do that?'],
  draw: ['A draw! Great minds.', 'Stalemate! Again?', 'Nobody wins. Rematch?'],
};

export function createTicTacToe({ face, say = () => {}, sign = () => {}, onChange = () => {}, onEnd = () => {} } = {}) {
  const root = document.createElement('div');
  root.id = 'game'; root.className = 'game hidden';
  root.innerHTML = `
    <div class="game-card" role="dialog" aria-label="Tic-tac-toe">
      <div class="game-head"><span>Tic-tac-toe</span><span class="game-score"></span><button type="button" class="game-x" aria-label="Close game">×</button></div>
      <div class="ttt" role="grid">${Array.from({ length: 9 }, (_, i) => `<button type="button" class="cell" data-i="${i}" aria-label="Square ${i + 1}"></button>`).join('')}</div>
      <div class="game-foot"><span class="game-hint">Tap a square or say "top left"</span><button type="button" class="game-again" hidden>Play again</button></div>
    </div>`;
  document.body.append(root);
  const cells = [...root.querySelectorAll('.cell')], scoreEl = root.querySelector('.game-score'), again = root.querySelector('.game-again');
  let board = Array(9).fill(null), turn = 'X', active = false, over = false, pipStarts = false, timer = null;
  const score = (() => { try { return JSON.parse(localStorage.getItem('rf_ttt')) || { you: 0, pip: 0, draw: 0 }; } catch { return { you: 0, pip: 0, draw: 0 }; } })();
  const saveScore = () => { try { localStorage.setItem('rf_ttt', JSON.stringify(score)); } catch { /* fine */ } };
  const scoreText = () => `You ${score.you} · Pip ${score.pip}${score.draw ? ` · Draws ${score.draw}` : ''}`;

  function paint(line = []) {
    cells.forEach((c, i) => {
      c.textContent = board[i] || '';
      c.classList.toggle('x', board[i] === 'X'); c.classList.toggle('o', board[i] === 'O');
      c.classList.toggle('win', line.includes(i));
      c.disabled = !!board[i] || over || turn !== 'X';
    });
    scoreEl.textContent = scoreText();
    again.hidden = !over;
  }

  function finish(w) {
    over = true;
    if (w.mark === 'O') { score.pip++; face.set('happy'); say(pick(SAY.pipWins), 'celebrate'); }
    else if (w.mark === 'X') { score.you++; face.play([{ name: 'surprised', dur: .5 }, { name: 'grumpy', dur: 1.4 }]); say(pick(SAY.youWin)); }
    else { score.draw++; face.set('curious'); say(pick(SAY.draw)); }
    saveScore();
    sign(scoreText());
    paint(w.line);
    onEnd({ result: w.mark === 'O' ? 'Pip won' : w.mark === 'X' ? 'they won' : 'a draw', score: scoreText() });
  }

  function pipTurn() {
    turn = 'O'; paint();
    face.set('thinking'); face.look(0, .6, 1200);
    if (Math.random() < .5) say(pick(SAY.thinking));
    timer = setTimeout(() => {
      if (!active || over) return;
      board[pipMove(board)] = 'O';
      turn = 'X';
      const w = winner(board);
      if (w) return finish(w);
      face.set('curious');
      paint();
    }, 700 + Math.random() * 700);
  }

  function move(i) {
    if (!active || over || turn !== 'X') return false;
    if (board[i]) { say(pick(SAY.taken)); return true; }
    board[i] = 'X';
    const w = winner(board);
    paint();
    if (w) finish(w); else pipTurn();
    return true;
  }

  function newGame() {
    clearTimeout(timer);
    board = Array(9).fill(null); over = false; turn = 'X';
    pipStarts = !pipStarts; // take turns going first
    paint();
    if (pipStarts) { say(pick(SAY.startPip)); setTimeout(pipTurn, 900); } else say(pick(SAY.start));
  }

  cells.forEach(c => c.addEventListener('click', () => move(Number(c.dataset.i))));
  root.querySelector('.game-x').onclick = () => close();
  again.onclick = () => newGame();

  function close() {
    clearTimeout(timer);
    active = false; over = false;
    root.classList.add('hidden');
    onChange(false);
  }

  return {
    get active() { return active; },
    start() {
      active = true; pipStarts = true; // newGame flips it, so you go first
      root.classList.remove('hidden');
      onChange(true);
      newGame();
    },
    move,
    close,
    // Spoken or typed while a game is open. Returns true if handled here (no need to ask Claude).
    handleText(text) {
      if (!active) return false;
      const t = String(text).toLowerCase();
      if (/\b(quit|stop playing|end (the )?game|close (the )?game|i'?m done|no more)\b/.test(t)) { close(); say('Good game!'); return true; }
      if (/\b(again|rematch|new game|another)\b/.test(t)) { newGame(); return true; }
      const sq = parseSquare(t);
      if (sq !== null) { if (over) newGame(); else move(sq); return true; }
      return false;
    },
  };
}

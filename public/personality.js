// personality.js — Pip's life between conversations: idle behaviours, boredom, sleep, and
// little performances Claude can ask for (wave, dance, wink...).
//
//   const life = createLife(face, { isBusy: () => boolean, speed: 1 });
//   life.interact();          // someone tapped, typed or talked: stop, wake up, reset boredom
//   life.perform('dance');    // run one behaviour now
//   life.recentActivity();    // "reading a book about octopuses" — told to Claude with the next message
//
// Behaviours only use the face's building blocks (pose, prop, gesture, think, fx...), and
// stopping one always calls face.reset(), so nothing is ever left half-done on screen.

const STOP = Symbol('stop');
const pick = list => list[Math.floor(Math.random() * list.length)];
const rand = (a, b) => a + Math.random() * (b - a);

// Things to read and daydream about. Claude gets told which, so it can riff on it.
const BOOKS = [
  'a book about octopuses', 'a mystery novel set on a night train', 'a field guide to clouds',
  'a cookbook for robots', 'a history of the paperclip', 'a very dramatic poetry collection',
  'a manual for a toaster', 'a book about how to make friends', 'a space adventure', 'a dictionary, for fun',
];
const DREAMS = [['fish', 'fish'], ['pizza', 'pizza'], ['cloud', 'clouds'], ['star', 'the stars'], ['music', 'a song'], ['heart', 'you'], ['sun', 'a sunny day']];

// Idle levels by minutes since the last interaction (scaled by speed).
// Quiet hours (late night) get drowsy and fall asleep much sooner.
function levelFor(idleMin, hour) {
  const night = hour >= 22 || hour < 6;
  if (night) return idleMin < 1 ? 'awake' : idleMin < 3 ? 'drowsy' : 'asleep';
  return idleMin < 4 ? 'awake' : idleMin < 12 ? 'bored' : idleMin < 25 ? 'drowsy' : 'asleep';
}

// Seconds of calm between idle behaviours, by level. Pip mostly just sits and waits; the little
// bits are a treat, not a show.
const GAPS = { awake: [50, 120], bored: [45, 100], drowsy: [40, 80] };
const FIRST_GAP = 60000; // quiet for a minute after anyone interacts

// weather(): { kind: 'clear'|'cloudy'|'fog'|'rain'|'snow'|'storm', isDay, hot, cold } or null (app.js).
export function createLife(face, { isBusy = () => false, speed = 1, onActivity = () => {}, weather = () => null } = {}) {
  const s = ms => ms / speed;  // scale idle timings (speed > 1 for testing)
  let token = 0, running = null, runningAct = false, restoreBase = null, lastRun = '', activity = null, lastActivity = null, lastActivityAt = 0;
  let lastInteract = Date.now(), nextAt = Date.now() + s(FIRST_GAP), level = 'awake', asleep = false;
  const cooldowns = {};

  const hour = () => new Date().getHours();
  const setActivity = text => { activity = text; if (text) { lastActivity = text; lastActivityAt = Date.now(); } onActivity(text); };

  // ---------- behaviours ----------
  // Each: { levels, weight, cooldown (s), when?(hour), act? (Claude can ask for it), run(f, w) }.
  // run gets the face and wait(ms), which throws STOP if the behaviour was interrupted.
  const B = {
    peoplewatch: {
      levels: ['awake', 'bored'], weight: 6, cooldown: 40, activity: 'people-watching',
      async run(f, w) {
        f.setBase('curious');
        for (let i = 0; i < 4; i++) {
          f.look(rand(-.9, .9), rand(-.3, .4), 2600); await w(rand(1200, 2200));
          if (Math.random() < .3) { f.look(-.9, 0, 500); await w(260); f.play([{ name: 'surprised', dur: .3 }]); await w(500); } // double take
        }
      },
    },
    glance: {
      levels: ['awake'], weight: 4, cooldown: 15,
      async run(f, w) { f.look(pick([-.8, .8]), rand(-.4, .2), 1400); await w(1500); f.blink(); await w(400); },
    },
    sigh: {
      levels: ['bored'], weight: 4, cooldown: 60, activity: 'feeling a bit bored',
      async run(f, w) { f.pose('bored'); await w(2500); f.fx('nod', 700); await w(1500); },
    },
    yawn: {
      levels: ['bored', 'drowsy'], weight: 5, cooldown: 70, activity: 'yawning',
      async run(f, w) {
        f.pose('yawn');
        for (let i = 1; i <= 6; i++) { f.mouthOpen(i / 6); await w(180); }
        await w(900); f.mouthOpen(null); f.pose('squint'); await w(500);
        f.pose(null); f.blink(); await w(300); f.blink(); await w(600);
      },
    },
    doze: {
      levels: ['drowsy'], weight: 6, cooldown: 30, activity: 'dozing off',
      async run(f, w) {
        f.pose('doze'); await w(rand(3500, 6000));
        f.pose('asleep'); await w(rand(1500, 3000));
        f.pose(null); f.fx('jolt'); f.play([{ name: 'surprised', dur: .5 }]); await w(1200); // jolts awake
      },
    },
    reading: {
      levels: ['awake', 'bored'], weight: 4, cooldown: 240, when: h => h >= 7 && h < 22,
      async run(f, w) {
        const book = pick(BOOKS); setActivity(`reading ${book}`);
        f.prop('glasses'); f.prop('book'); f.pose('focused'); await w(700);
        for (let page = 0; page < 3; page++) {
          for (let line = 0; line < 5; line++) {
            const y = .25 + line * .1;
            f.look(-.55, y, 900); await w(350); f.look(.55, y, 1200); await w(1000);
          }
          if (Math.random() < .35) { f.play([{ name: pick(['surprised', 'happy', 'curious']), dur: .9 }]); await w(1000); }
          f.flipPage(); await w(800);
        }
        f.pose(null); await w(400);
      },
    },
    daydream: {
      levels: ['awake', 'bored'], weight: 3, cooldown: 120,
      async run(f, w) {
        const [icon, about] = pick(DREAMS); setActivity(`daydreaming about ${about}`);
        f.look(.1, -.7, 5000); await w(500); f.think(icon); f.setBase('happy'); await w(rand(3500, 5000));
        f.think(null); await w(500);
      },
    },
    dance: {
      levels: ['awake', 'bored'], weight: 2, cooldown: 600, act: true, activity: 'dancing to music in your head',
      async run(f, w, short) { f.prop('headphones'); await w(400); f.pose('dance'); f.setBase('happy'); await w(short ? 4000 : rand(7000, 10000)); f.pose(null); await w(300); },
    },
    hiccup: {
      levels: ['awake', 'bored'], weight: 1, cooldown: 900, act: true, activity: 'having the hiccups',
      async run(f, w) {
        for (let i = 0; i < 3; i++) { await w(rand(700, 1300)); f.fx('hiccup'); f.play([{ name: 'surprised', dur: .25 }]); }
        await w(800);
      },
    },
    sneeze: {
      levels: ['awake', 'bored'], weight: 1, cooldown: 900, act: true, activity: 'sneezing',
      async run(f, w) {
        f.pose('wince'); f.fx('nod', 600); await w(500); f.fx('nod', 600); await w(600);
        f.pose(null); f.fx('sneeze'); f.play([{ name: 'surprised', dur: .5 }, { name: 'happy', dur: .9 }]); await w(1500);
      },
    },
    fly: {
      levels: ['awake', 'bored'], weight: 2, cooldown: 600, activity: 'chasing a fly',
      async run(f, w) {
        f.fly(true); f.setBase('curious'); await w(rand(3500, 5000));
        f.gesture('swat'); await w(550); f.fly(false); f.play([{ name: 'happy', dur: 1.2 }]); await w(1100);
      },
    },
    bubble: {
      levels: ['awake', 'bored'], weight: 2, cooldown: 600, activity: 'blowing a bubble',
      async run(f, w) { f.pose('cozy'); const d = f.gum(); await w(d * .86); f.pose(null); f.play([{ name: 'surprised', dur: .5 }]); await w(900); },
    },
    wink: {
      levels: ['awake'], weight: 1, cooldown: 300, act: true,
      async run(f, w) { f.setBase('happy'); await w(200); f.wink(); await w(700); },
    },
    eyeroll: {
      levels: [], weight: 0, cooldown: 0, act: true,
      async run(f, w) { f.pose('eyeroll'); f.look(-.6, -.6, 500); await w(300); f.look(0, -.9, 500); await w(300); f.look(.6, -.6, 500); await w(400); f.pose(null); },
    },
    nod: { levels: [], weight: 0, cooldown: 0, act: true, async run(f, w) { f.fx('nod'); await w(900); } },
    // Thanked or complimented: one eye shrinks, a glance away, a little bounce.
    shy: { levels: [], weight: 0, cooldown: 0, act: true, async run(f, w) { f.pose('shy'); f.setBase('happy'); await w(500); f.fx('hiccup'); await w(1500); f.pose(null); await w(300); } },
    // Moments (moments.js) and phone events: never picked at random (weight 0), app.js runs them.
    spin: { levels: [], weight: 0, cooldown: 0, async run(f, w) { f.fx('spin'); f.play([{ name: 'surprised', dur: 1.2 }, { name: 'happy', dur: 1 }]); await w(2200); } },
    lunch: { levels: [], weight: 0, cooldown: 0, activity: 'thinking about pizza for lunch', async run(f, w) { f.think('pizza'); f.look(.4, -.6, 1500); f.setBase('happy'); await w(4500); f.think(null); await w(300); } },
    quitting: { levels: [], weight: 0, cooldown: 0, activity: 'celebrating quitting time', async run(f, w) { f.pose('dance'); f.setBase('happy'); await w(3200); f.pose(null); await w(300); } },
    friday: { levels: [], weight: 0, cooldown: 0, activity: 'doing a Friday afternoon dance', async run(f, w) { f.prop('partyhat'); f.pose('dance'); f.setBase('happy'); await w(5000); f.pose(null); await w(300); } },
    monday: {
      levels: [], weight: 0, cooldown: 0, activity: 'groaning about Monday over a coffee',
      async run(f, w) { f.pose('yawn'); f.setBase('grumpy'); await w(1600); f.prop('mug'); f.pose('cozy'); await w(2500); f.setBase('happy'); await w(1200); f.pose(null); },
    },
    midnight: { levels: [], weight: 0, cooldown: 0, async run(f, w) { f.pose('yawn'); await w(1800); f.pose('cozy'); await w(900); f.pose(null); } },
    // Holidays: the celebrations Claude can call (acts) and the big-day moments use. The outfit itself is
    // put on by app.js (it outlasts the behaviour); these are the confetti, snow and the little dance.
    christmas: { levels: [], weight: 0, cooldown: 0, act: true, async run(f, w) { f.setBase('happy'); f.burst('snow', 7000); f.pose('dance'); await w(3200); f.pose(null); f.look(0, -.7, 1500); await w(1500); } },
    christmaseve: { levels: [], weight: 0, cooldown: 0, activity: 'watching the sky for Santa', async run(f, w) { f.setBase('curious'); f.look(.5, -.9, 3000); f.burst('snow', 6000); await w(2500); f.look(-.5, -.9, 2500); await w(2200); f.think('star'); await w(2500); f.think(null); await w(300); } },
    newyear: { levels: [], weight: 0, cooldown: 0, act: true, async run(f, w) { f.setBase('happy'); f.burst('confetti', 7000); f.pose('dance'); await w(3500); f.pose(null); await w(300); } },
    halloween: { levels: [], weight: 0, cooldown: 0, act: true, async run(f, w) { f.hide(1); await w(1200); f.pose('wide'); f.hide(0); f.play([{ name: 'surprised', dur: .5 }, { name: 'happy', dur: 1.5 }]); f.burst('confetti', 4000); await w(1800); f.pose(null); f.wink(); await w(600); } },
    thanksgiving: { levels: [], weight: 0, cooldown: 0, act: true, async run(f, w) { f.setBase('love'); f.think('heart'); await w(3500); f.think(null); f.setBase('happy'); await w(300); } },
    stpatricks: { levels: [], weight: 0, cooldown: 0, act: true, async run(f, w) { f.setBase('happy'); f.burst('confetti', 5000); f.wink(); await w(700); f.pose('dance'); await w(2500); f.pose(null); await w(300); } },
    july4: { levels: [], weight: 0, cooldown: 0, act: true, async run(f, w) { f.setBase('happy'); f.burst('confetti', 7000); f.look(0, -.8, 2500); f.pose('wide'); await w(1500); f.pose('dance'); await w(2500); f.pose(null); await w(300); } },
    birthday: { levels: [], weight: 0, cooldown: 0, act: true, async run(f, w) { f.setBase('happy'); f.burst('confetti', 7000); f.pose('dance'); await w(3500); f.pose(null); await w(300); } },
    // "Good night, Pip": a yawn and a nod off (app.js puts it properly to sleep once it's done talking).
    goodnight: { levels: [], weight: 0, cooldown: 0, act: true, async run(f, w) { f.setBase('sleepy'); f.pose('yawn'); await w(1600); f.pose('doze'); await w(1200); } },
    valentine: { levels: [], weight: 0, cooldown: 0, async run(f, w) { f.setBase('love'); f.think('heart'); await w(4500); f.think(null); await w(300); } },
    windy: { levels: [], weight: 0, cooldown: 0, async run(f, w) { for (let i = 0; i < 4; i++) { f.look(-.8, 0, 450); await w(500); f.look(.8, 0, 450); await w(500); } f.look(0, 0, 400); await w(400); } },
    flip: { levels: [], weight: 0, cooldown: 0, async run(f, w) { f.look(0, -.6, 900); f.fx('flip'); await w(1100); f.look(0, 0, 300); } }, // coin toss
    roll: { levels: [], weight: 0, cooldown: 0, async run(f, w) { f.fx('shake'); await w(500); f.fx('jolt'); await w(700); } },        // dice
    shake: { levels: [], weight: 0, cooldown: 0, act: true, async run(f, w) { f.fx('shake'); await w(900); } },
    shrug: { levels: [], weight: 0, cooldown: 0, act: true, async run(f, w) { f.pose('shrug'); await w(1200); f.pose(null); } },
    wave: {
      levels: ['awake'], weight: 2, cooldown: 300, act: true, activity: 'waving at you',
      async run(f, w) { f.setBase('happy'); const d = f.gesture('wave'); await w(d); },
    },
    celebrate: {
      levels: [], weight: 0, cooldown: 0, act: true,
      async run(f, w) { f.prop('partyhat'); f.pose('dance'); f.setBase('happy'); await w(3500); f.pose(null); await w(300); },
    },
    peekaboo: {
      levels: ['awake', 'bored'], weight: 1, cooldown: 900, act: true, activity: 'playing peekaboo',
      async run(f, w) {
        f.hide(1); await w(rand(1500, 2500));
        f.pose('wide'); f.hide(.55); await w(900); f.hide(1); await w(1200);
        f.hide(0); f.pose(null); f.play([{ name: 'surprised', dur: .4 }, { name: 'happy', dur: 1.2 }]); await w(1600);
      },
    },
    staring: {
      levels: ['awake'], weight: 1, cooldown: 900, activity: 'having a staring contest with you',
      async run(f, w) {
        f.pose('wide'); f.holdBlink(true); f.look(0, 0, 9000); await w(rand(5000, 8000));
        f.holdBlink(false); f.blink(); await w(200); f.blink(); await w(200);
        f.pose(null); f.play([{ name: 'grumpy', dur: 1.5 }]); await w(1600);  // blinked first, lost
      },
    },
    coffee: {
      levels: ['awake', 'bored'], weight: 5, cooldown: 1800, when: h => h >= 6 && h < 10, activity: 'having a morning coffee',
      async run(f, w) {
        f.prop('mug'); f.pose('cozy'); await w(1500);
        for (let i = 0; i < 2; i++) { f.look(.5, .5, 900); await w(900); f.setBase('happy'); await w(1500); }
        f.pose(null); await w(500);
      },
    },
    // Dressing for the weather outside: sunglasses, an umbrella, a scarf.
    weather: {
      levels: ['awake', 'bored'], weight: 5, cooldown: 1500,
      when: () => !!weatherCostume(),
      get activity() { return weatherCostume()?.activity; },
      async run(f, w) {
        const c = weatherCostume();
        if (!c) return;
        f.prop(c.prop); await w(600);
        f.setBase(c.mood); await w(rand(6000, 9000));
        if (c.shiver) { f.fx('shiver'); await w(1600); }
        f.look(rand(-.6, .6), -.4, 1800); await w(rand(4000, 7000));
      },
    },
    shiver: {
      levels: ['awake', 'bored'], weight: 0, cooldown: 900, activity: 'shivering',
      async run(f, w) { f.pose('squint'); f.fx('shiver'); await w(1600); f.pose(null); },
    },
  };
  function weatherCostume() {
    const wx = weather();
    if (!wx) return null;
    if (wx.kind === 'rain' || wx.kind === 'storm') return { prop: 'umbrella', mood: 'curious', activity: 'holding an umbrella because it\'s raining out' };
    if (wx.kind === 'snow') return { prop: 'scarf', mood: 'happy', shiver: true, activity: 'bundled in a scarf because it\'s snowing out' };
    if (wx.cold) return { prop: 'scarf', mood: 'neutral', shiver: true, activity: 'wearing a scarf because it\'s cold out' };
    if (wx.kind === 'clear' && wx.isDay) return { prop: 'sunglasses', mood: 'happy', activity: 'wearing sunglasses because it\'s sunny out' };
    return null;
  }
  // The ones Claude may ask for through the express tool's "act" field (keep in sync with ACTS in src/worker.js).
  const ACTS = Object.keys(B).filter(k => B[k].act);

  // ---------- running ----------
  // After a behaviour: clear its props and poses. Idle behaviours settle back to neutral;
  // a performance for Claude goes back to whatever mood the reply had.
  function cleanup() {
    face.reset();
    if (!asleep) face.setBase(restoreBase || 'neutral');
    restoreBase = null; runningAct = false;
    setActivity(null);
  }

  async function run(name, short = false, act = false) {
    const b = B[name];
    if (!b) return false;
    stop();
    const my = ++token;
    running = name; runningAct = act; restoreBase = act ? face.current : null;
    lastRun = name; cooldowns[name] = Date.now();
    if (b.activity && !act) setActivity(b.activity); // a performance for Claude isn't something Pip was 'up to'
    const wait = ms => new Promise((res, rej) => setTimeout(() => (my === token ? res() : rej(STOP)), ms));
    try { await b.run(face, wait, short); }
    catch (e) { if (e !== STOP) console.error('behaviour failed:', name, e); }
    if (my === token) { running = null; cleanup(); }
    return true;
  }
  function stop() { if (running) { token++; running = null; cleanup(); } }

  function fallAsleep() {
    asleep = true; stop();
    face.reset(); face.pose('asleep'); face.setBase('sleepy');
    if (hour() >= 21 || hour() < 6) face.prop('cap');
    setActivity('napping');
  }
  function wake() {
    if (!asleep) return false;
    asleep = false; face.reset(); face.setBase('neutral'); face.fx('jolt');
    return true;
  }

  function choose() {
    const h = hour(), now = Date.now();
    const options = Object.entries(B).filter(([name, b]) =>
      b.weight > 0 && b.levels.includes(level) && (!b.when || b.when(h)) && name !== lastRun &&
      now - (cooldowns[name] || 0) > b.cooldown * 1000 / speed);
    let total = options.reduce((sum, [, b]) => sum + b.weight, 0), r = Math.random() * total;
    for (const [name, b] of options) { if ((r -= b.weight) <= 0) return name; }
    return null;
  }

  // The scheduler: once a second, if nobody's busy with Pip, maybe start something.
  setInterval(() => {
    if (isBusy()) { if (running && !runningAct) stop(); lastInteract = Date.now(); return; }
    const idleMin = (Date.now() - lastInteract) / 60000 * speed;
    level = levelFor(idleMin, hour());
    if (level === 'asleep') { if (!asleep) fallAsleep(); return; }
    if (running || asleep || Date.now() < nextAt) return;
    const name = choose();
    const gap = GAPS[level] || GAPS.awake;
    nextAt = Date.now() + s(rand(gap[0], gap[1]) * 1000);
    if (name) run(name);
  }, 1000);

  return {
    // Someone tapped, typed, talked or opened settings. Returns true if Pip was asleep.
    interact() {
      lastInteract = Date.now(); nextAt = Date.now() + s(FIRST_GAP); level = 'awake';
      const was = wake();
      stop();
      return was;
    },
    perform(name) { if (asleep) wake(); return run(name, true, true); }, // Claude's "act", or the test buttons
    stop,
    sleepNow: fallAsleep,                                   // e.g. before the very first wake-up
    get asleep() { return asleep; },
    get level() { return level; },
    get running() { return running; },
    // What Pip was up to just before now, for Claude ("reading a field guide to clouds").
    recentActivity() {
      if (activity) return activity;
      if (asleep) return 'napping';
      return Date.now() - lastActivityAt < 90000 ? lastActivity : null;
    },
    behaviours: Object.keys(B),
    acts: ACTS,
  };
}

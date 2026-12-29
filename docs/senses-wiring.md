# Motion senses: the wiring that was taken out

Motion senses (picked up, shaken, tilted, plugged in, low battery, lights out) were switched off on
Dec 7, 2026: too hit or miss, and not every device has the sensors. The detectors and their tests are
still in the repo (`public/senses.js`, `test/senses.test.js`). What was removed in the Dec 29 cleanup
is the wiring below. To bring the feature back, put these pieces back where the notes say.

## `public/app.js`: import, settings sheet lines and the start-up call

```js
// import { createSenses, sensesSupported, needsMotionPermission } from './senses.js'; // motion senses are off, see below
// $('senses').checked = sensesWanted(); // motion senses are off
// $('sensesField').hidden = !sensesSupported(); // motion senses are off
// motion senses are off: ['senses', on => { store.set('rf_senses', on ? '' : 'off'); if (on) { senses.stop(); startSenses(needsMotionPermission()); } else stopSenses(); }],
// startSenses(); // motion senses are off
```

## `public/app.js`: the senses section (it sat just before the "wake-up" section at the end)

```js
// The phone's own sensors (senses.js), so no Claude calls and no cost. On by default; one switch in
// settings turns it off. iPhones ask once, the first time you tap Pip.
const senses = createSenses({ emit: (kind, value) => feel(kind, value) });
let sleptInDark = false, lastFelt = 0;
const sensesWanted = () => store.get('rf_senses') !== 'off';
const FELT = {
  pickup: ['Whoa!', 'Up we go!', 'Wheee!', 'Hello up there!'],
  shake: ['Dizzy!', 'Whoa, whoa, whoa!', 'Easy!', 'Hey, my eyes!'],
  putdown: ['Phew.', 'Thanks!', 'Ahh, solid ground.'],
};
const pickOne = list => list[Math.floor(Math.random() * list.length)];
function feel(kind, value) {
  // Things are only felt when Pip isn't busy with something else (a chat, a game, a video, busy or privacy mode).
  if (!sensesWanted() || priv || dnd || document.visibilityState !== 'visible' || busy || mic || talking() || cameraOn || meditating() || gameOn || videoOn || ringing || !sheet.classList.contains('hidden')) return;
  const hour = new Date().getHours(), awake = (hour >= 7 && hour < 22) || Date.now() - lastTouch < 120000;
  const wasAsleep = life.asleep;
  switch (kind) {
    case 'tilt':
      if (!wasAsleep) face.look(value, .1, 600); // the eyes slide downhill
      return;
    case 'pickup':
      if (!awake && wasAsleep) return;
      lastFelt = Date.now(); heldActivity = 'being picked up';
      life.interact(); face.fx('jolt');
      if (wasAsleep) { face.play([{ name: 'surprised', dur: .5 }, { name: 'grumpy', dur: 2.2 }]); holdSign('Hey! I was napping!', 3500); }
      else { face.play([{ name: 'surprised', dur: .5 }, { name: 'happy', dur: 2 }]); holdSign(pickOne(FELT.pickup), 2500); }
      return;
    case 'putdown':
      if (value < 3000 || !awake) return;
      lastFelt = Date.now(); life.interact();
      if (Math.random() < .6) { face.fx('nod'); holdSign(pickOne(FELT.putdown), 2200); }
      return;
    case 'shake': {
      if (!awake && wasAsleep) return;
      const again = Date.now() - lastFelt < 25000;
      lastFelt = Date.now(); heldActivity = 'being shaken around'; life.interact();
      face.fx('shake');
      face.play(again ? [{ name: 'surprised', dur: .4 }, { name: 'grumpy', dur: 3 }] : [{ name: 'surprised', dur: .5 }, { name: 'sad', dur: 1.5 }]);
      holdSign(again ? 'OKAY. STOP.' : pickOne(FELT.shake), 3000);
      return;
    }
    case 'plugged':
      lastFelt = Date.now(); face.play([{ name: 'happy', dur: 2.2 }]); face.fx('nod'); holdSign('Ahh, power!', 2500); return;
    case 'unplugged':
      face.play([{ name: 'curious', dur: 2 }]); holdSign('Unplugged?', 2200); return;
    case 'low':
      face.play([{ name: 'sad', dur: 3 }]); holdSign('Battery low…', 4000); return;
    case 'critical':
      face.play([{ name: 'sad', dur: 4 }]); face.fx('shiver'); holdSign('Please charge me!', 5000); return;
    case 'full':
      face.play([{ name: 'happy', dur: 2.5 }]); holdSign('Fully charged!', 3000); return;
    case 'dark':
      if (!wasAsleep) { sleptInDark = true; life.sleepNow(); }
      return;
    case 'light':
      if (sleptInDark) { sleptInDark = false; life.interact(); face.play([{ name: 'surprised', dur: .5 }, { name: 'happy', dur: 1.5 }]); holdSign('Good morning!', 3000); }
      return;
  }
}
// iPhones only share motion after a tap, so the first tap on Pip asks (once).
async function startSenses(ask = false) {
  if (!sensesWanted() || !sensesSupported()) return;
  const st = await senses.start({ ask });
  if (st.needsTap) {
    const once = () => {
      // One permission prompt per tap: if the wake word is still waiting for a tap to open the
      // microphone with, let it have this one and ask about motion on the next.
      if (wakeOn && (wake.state === 'armed' || wake.state === 'loading')) { addEventListener('click', once, { capture: true, once: true }); return; }
      senses.stop(); startSenses(true);
    };
    addEventListener('click', once, { capture: true, once: true });
  }
}
function stopSenses() { senses.stop(); }
window.feel = feel; // feel('shake') from the console
```

## `public/index.html`: the settings switch (after the follow-up switch)

```html
<label id="sensesField" class="check"><input id="senses" type="checkbox"> Feel being picked up, shaken, tilted or plugged in</label>
```

## `src/skills.js`: the skill entry

```js
{ id: 'senses', name: 'Feels being picked up, shaken, tilted, plugged in or low on battery', where: 'both', how: 'app' },
```

Also add the senses check back to the shared busy check so Pip never reacts mid-chat, game or video.

// sounds.js — Pip's little sound effects, synthesized with Web Audio (no audio files).
//
//   const sfx = createSounds({ allowed: () => true });
//   sfx.unlock();          // call from a tap: browsers only allow sound after a user gesture
//   sfx.play('hiccup');    // one-shot effects (see SOUNDS)
//   const stop = sfx.loop('dance');   // loops: 'dance' music, 'buzz' for the fly
//   sfx.stopAll();

export const SOUNDS = ['hiccup', 'sneeze', 'pop', 'boop', 'boing', 'brr', 'yawn', 'swat', 'ting', 'page', 'horn', 'chime', 'ding', 'peek', 'jingle', 'tada'];

export function createSounds({ allowed = () => true, volume = 0.35, onPlay = () => {} } = {}) {
  let ctx = null, master = null;
  const loops = new Set();

  function ac() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = volume;
      master.connect(ctx.destination);
    }
    return ctx;
  }
  const ok = () => { if (!allowed() || !ac() || ctx.state !== 'running') return false; onPlay(); return true; };

  // ---------- building blocks ----------
  // A tone that glides from f0 to f1 with a quick attack and an exponential fade.
  function tone({ type = 'sine', f0, f1 = f0, at = 0, dur = 0.15, gain = 0.5, attack = 0.005, vibrato = 0 }) {
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    if (vibrato) {
      const lfo = ctx.createOscillator(), lg = ctx.createGain();
      lfo.frequency.value = vibrato; lg.gain.value = f0 * 0.04;
      lfo.connect(lg).connect(o.frequency); lfo.start(t); lfo.stop(t + dur + 0.05);
    }
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(master);
    o.start(t); o.stop(t + dur + 0.05);
  }
  let noiseBuf = null;
  // Filtered noise: a breath, a "choo", a page, a pop.
  function noise({ at = 0, dur = 0.2, gain = 0.4, type = 'bandpass', f0 = 2000, f1 = f0, q = 1, attack = 0.005 }) {
    if (!noiseBuf) {
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const t = ctx.currentTime + at;
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = noiseBuf; src.loop = true;
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(master);
    src.start(t); src.stop(t + dur + 0.05);
  }

  // ---------- the effects ----------
  const FX = {
    hiccup: () => { tone({ f0: 380, f1: 1100, dur: 0.09, gain: 0.5 }); noise({ dur: 0.05, gain: 0.15, f0: 3000 }); },
    sneeze: () => {
      tone({ type: 'triangle', f0: 420, f1: 560, dur: 0.35, gain: 0.25, attack: 0.08 });          // ah…
      tone({ type: 'triangle', f0: 520, f1: 720, at: 0.45, dur: 0.35, gain: 0.3, attack: 0.08 }); // ah…
      noise({ at: 0.95, dur: 0.45, gain: 0.6, f0: 5000, f1: 1500, q: 0.7 });                       // CHOO
      tone({ type: 'square', f0: 300, f1: 120, at: 0.95, dur: 0.12, gain: 0.08 });
    },
    pop: () => { noise({ dur: 0.07, gain: 0.7, type: 'highpass', f0: 1200 }); tone({ f0: 900, f1: 200, dur: 0.08, gain: 0.35 }); },
    boop: () => tone({ f0: 660, f1: 330, dur: 0.07, gain: 0.25 }),
    boing: () => tone({ type: 'triangle', f0: 180, f1: 520, dur: 0.35, gain: 0.35, vibrato: 18 }),
    brr: () => { noise({ dur: 0.9, gain: 0.25, f0: 400, q: 2 }); tone({ type: 'sawtooth', f0: 110, dur: 0.9, gain: 0.05, vibrato: 22 }); },
    yawn: () => { tone({ type: 'triangle', f0: 520, f1: 260, dur: 1.4, gain: 0.2, attack: 0.25, vibrato: 5 }); noise({ dur: 1.2, gain: 0.08, f0: 800, attack: 0.3 }); },
    swat: () => { noise({ dur: 0.18, gain: 0.35, f0: 600, f1: 3000, q: 0.8 }); noise({ at: 0.17, dur: 0.06, gain: 0.7, type: 'lowpass', f0: 1500 }); },
    ting: () => { tone({ f0: 1760, dur: 0.4, gain: 0.25 }); tone({ f0: 2637, at: 0.06, dur: 0.35, gain: 0.15 }); },
    page: () => noise({ dur: 0.22, gain: 0.25, f0: 1800, f1: 4000, q: 0.6, attack: 0.04 }),
    horn: () => {
      tone({ type: 'sawtooth', f0: 330, f1: 660, dur: 0.5, gain: 0.18, attack: 0.03 });
      [0.55, 0.65, 0.75].forEach((at, i) => tone({ f0: 1568 + i * 220, at, dur: 0.25, gain: 0.15 }));
    },
    chime: () => { tone({ f0: 880, dur: 0.6, gain: 0.3 }); tone({ f0: 1318, at: 0.18, dur: 0.8, gain: 0.3 }); },
    // An alarm: a bright three-note bell, twice. Rings even when sound effects are off.
    alarm: () => {
      for (const at of [0, 0.9]) {
        [[1046, 0], [1318, 0.14], [1568, 0.28]].forEach(([f, d]) => { tone({ f0: f, at: at + d, dur: 0.55, gain: 0.45 }); tone({ f0: f * 2, at: at + d, dur: 0.3, gain: 0.12 }); });
      }
    },
    ding: () => { tone({ f0: 1046, dur: 0.25, gain: 0.25 }); tone({ f0: 1568, at: 0.09, dur: 0.3, gain: 0.25 }); },
    // sleigh bells: quick bright shakes in a little rhythm
    jingle: () => { for (const [i, at] of [0, .16, .32, .56, .72].entries()) { noise({ at, dur: .12, gain: .22, type: 'highpass', f0: 6000 }); tone({ f0: 2093 + (i % 2) * 300, at, dur: .18, gain: .1 }); } },
    // a little fanfare: two quick notes up to a held one
    tada: () => { tone({ type: 'triangle', f0: 523, dur: .12, gain: .3 }); tone({ type: 'triangle', f0: 659, at: .12, dur: .12, gain: .3 }); tone({ type: 'triangle', f0: 784, at: .24, dur: .6, gain: .32, vibrato: 4 }); tone({ f0: 1046, at: .24, dur: .6, gain: .15 }); },
    peek: () => { tone({ f0: 500, f1: 900, dur: 0.12, gain: 0.3 }); tone({ f0: 700, f1: 1300, at: 0.13, dur: 0.14, gain: 0.3 }); },
  };

  // ---------- loops ----------
  // A little chiptune groove for dancing, and a fly's buzz.
  const LOOPS = {
    dance(stopped) {
      const bpm = 118, beat = 60 / bpm, bass = [110, 110, 165, 147], mel = [440, 523, 659, 587, 523, 659, 784, 659];
      let i = 0;
      const step = () => {
        if (stopped()) return;
        if (ok()) {
          if (i % 2 === 0) tone({ type: 'triangle', f0: bass[(i / 2) % 4], dur: beat * 0.9, gain: 0.35 });
          noise({ dur: 0.05, gain: i % 2 ? 0.12 : 0.25, type: 'highpass', f0: i % 2 ? 7000 : 2500 }); // hats and snare-ish
          if (i % 4 === 0) tone({ f0: 120, f1: 50, dur: 0.15, gain: 0.5 });                           // kick
          tone({ type: 'square', f0: mel[i % 8], dur: beat * 0.4, gain: 0.07 });
        }
        i++;
        setTimeout(step, beat * 500);
      };
      step();
    },
    buzz(stopped) {
      const step = () => {
        if (stopped()) return;
        if (ok()) tone({ type: 'sawtooth', f0: 210 + Math.random() * 60, f1: 230 + Math.random() * 60, dur: 0.32, gain: 0.04, attack: 0.08, vibrato: 30 });
        setTimeout(step, 300);
      };
      step();
    },
  };

  // A song from songs.js: notes is [[frequency or 0 for a rest, beats], ...]. A square lead over a
  // triangle and a soft octave below, chiptune style. Plays even with sound effects off (it was asked
  // for). Returns stop(); onNote(freq, seconds) fires as each note starts, onEnd(finished) once.
  function song(notes, { bpm = 120, onNote = () => {}, onEnd = () => {} } = {}) {
    const beat = 60 / bpm;
    let i = 0, stopped = false, timer = null;
    if (ac() && ctx.state !== 'running') ctx.resume().catch(() => {});
    const step = () => {
      if (stopped) return;
      if (i >= notes.length) { stopped = true; onEnd(true); return; }
      const [f, beats] = notes[i++], dur = beats * beat;
      if (f && ctx) {
        try {
          tone({ type: 'square', f0: f, dur: dur * .9, gain: .06, attack: .01 });
          tone({ type: 'triangle', f0: f, dur: dur * .95, gain: .24, attack: .01 });
          tone({ type: 'triangle', f0: f / 2, dur: dur * .9, gain: .1, attack: .02 });
        } catch { /* audio hiccup of its own */ }
      }
      onNote(f, dur);
      timer = setTimeout(step, dur * 1000);
    };
    step();
    return () => { if (stopped) return; stopped = true; clearTimeout(timer); onEnd(false); };
  }

  return {
    song,
    unlock() { const c = ac(); if (c && c.state !== 'running') c.resume().catch(() => {}); },
    play(name) { if (FX[name] && ok()) { try { FX[name](); } catch { /* audio hiccup of its own */ } } },
    // For things you asked for, like an alarm: ignores the sound-effects setting and quiet hours.
    playAlways(name) {
      if (!FX[name] || !ac()) return;
      if (ctx.state !== 'running') ctx.resume().catch(() => {});
      try { FX[name](); } catch { /* audio hiccup of its own */ }
    },
    loop(name) {
      if (!LOOPS[name]) return () => {};
      const h = { on: true };
      loops.add(h);
      LOOPS[name](() => !h.on);
      return () => { h.on = false; loops.delete(h); };
    },
    stopAll() { for (const h of loops) h.on = false; loops.clear(); },
  };
}

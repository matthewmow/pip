// sound-hooks.js — gives the face's building blocks their sounds. The face doesn't know about sound,
// and behaviours only touch the face, so wrapping the building blocks here means every behaviour
// (and anything added later) gets its sound for free.
//
//   const { stopMusic } = hookSounds(face, sfx, { singing: () => boolean });
//
// singing(): true while a song is playing, so Pip's dance groove never starts under it.

export function hookSounds(face, sfx, { singing = () => false } = {}) {
  const hook = (name, after) => {
    const orig = face[name];
    face[name] = (...a) => { const r = orig(...a); try { after(...a); } catch { /* never break the face for a sound */ } return r; };
  };
  let music = null, buzz = null, gumTimer = null;
  const stopMusic = () => { music?.(); music = null; };
  hook('fx', n => sfx.play({ hiccup: 'hiccup', sneeze: 'sneeze', jolt: 'boing', shiver: 'brr' }[n]));
  hook('gum', () => { clearTimeout(gumTimer); gumTimer = setTimeout(() => sfx.play('pop'), 2600 * 0.85); });
  hook('wink', () => sfx.play('ting'));
  hook('flipPage', () => sfx.play('page'));
  hook('gesture', kind => { if (kind === 'swat') setTimeout(() => sfx.play('swat'), 350); });
  hook('pose', name => {
    if (name === 'yawn') sfx.play('yawn');
    // Pip's own dance groove, but never under a song (two tunes at once).
    if (name === 'dance' && !singing()) music ??= sfx.loop('dance'); else stopMusic();
  });
  hook('prop', (name, on = true) => { if (name === 'partyhat' && on) sfx.play('horn'); });
  hook('fly', on => { if (on) buzz ??= sfx.loop('buzz'); else { buzz?.(); buzz = null; } });
  hook('hide', amount => { if (amount === 0) sfx.play('peek'); });
  hook('reset', () => { stopMusic(); buzz?.(); buzz = null; clearTimeout(gumTimer); });
  return { stopMusic };
}

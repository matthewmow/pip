// activity.js — what Pip is in the middle of, and the rules that depend on it. Kept free of the DOM
// so the rules can be tested (test/activity.test.js).
//
// app.js describes the moment as a plain object (see `snapshot()` there):
//   doing    everything Pip can be busy with right now, by name (true = in progress):
//            chatting, hearing, talking, camera, meditating, singing, countdown, ringing, waking,
//            game, video, settings
//   quiet    busy or privacy mode is on
//   visible  the page is showing
//   plus a few extras some rules need (asleep, focusing, wakeOn, typing, sinceTouch).
//
// A new feature that Pip shouldn't be interrupted in adds ONE name to `doing` in app.js, and every
// rule here picks it up. A rule that should carry on regardless lists that name as an exception.

export const DOING = ['chatting', 'hearing', 'talking', 'camera', 'meditating', 'singing', 'countdown', 'ringing', 'waking', 'game', 'video', 'settings'];

// Is Pip in the middle of anything (other than the listed exceptions)?
export const isDoing = (doing, except = []) => Object.keys(doing).some(k => doing[k] && !except.includes(k));

// Idle life (behaviours, boredom, naps) holds still: anything going on, a focus session, or a quiet mode.
export const lifeBusy = s => isDoing(s.doing) || !!s.focusing || !!s.quiet;

// A little unprompted moment (the hour chime, a nudge, a weather costume line) may play.
// wakeOk: worth waking a napping Pip for.
export const freeForMoment = (s, wakeOk = false) => !s.quiet && s.visible && !isDoing(s.doing) && (wakeOk || !s.asleep);

// The wake word should be holding the microphone. It keeps listening through a game, a video and
// the New Year countdown, so "Hey Pip" still works there.
export const WAKE_THROUGH = ['game', 'video', 'countdown'];
export const wakeWanted = s => !!s.wakeOn && !s.quiet && s.visible && !isDoing(s.doing, WAKE_THROUGH);

// An update may reload the page: nothing going on, nothing half-typed, and nobody touched it lately.
// (Quiet modes don't hold an update back.)
export const RELOAD_QUIET_MS = 45000;
export const idleEnoughToReload = s => !isDoing(s.doing) && !s.typing && s.sinceTouch > RELOAD_QUIET_MS;

// A loud bang may startle Pip: not in a quiet mode or in the middle of something (a game or video is fine).
export const mayStartle = s => !s.quiet && !isDoing(s.doing, ['game', 'video']);

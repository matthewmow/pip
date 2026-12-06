// profiles.js — home and work modes.
// Each device is set to home or work (the browser sends it as the x-pip-profile header).
// Within each person, memory, reminders and some settings are kept per profile:
//   - Home Pip sees every fact. Work Pip sees only facts scoped 'work' or 'both', so it never
//     brings up home life in front of coworkers.
//   - Conversations and reminders belong to the profile they happened in.

export const PROFILES = ['home', 'work'];
export const FACT_SCOPES = ['home', 'work', 'both'];

export const cleanProfile = p => (p === 'work' ? 'work' : 'home');
export const cleanScope = s => (FACT_SCOPES.includes(s) ? s : null);
export const profileFrom = request => cleanProfile(request.headers.get('x-pip-profile'));

// SQL conditions (fixed strings, never user input) for what a profile can see.
export const factsVisible = profile => (profile === 'work' ? "scope IN ('work', 'both')" : '1 = 1');
export const convsVisible = profile => (profile === 'work' ? "profile = 'work'" : '1 = 1');

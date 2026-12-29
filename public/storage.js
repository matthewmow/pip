// storage.js — small wrappers over the browser's storage that never throw (private windows and
// locked-down browsers refuse it), so the rest of the app can read and write without try/catch.

// localStorage: settings and state kept on this device. '' means "not set"; setting '' removes it.
export const store = {
  get(k) { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
  set(k, v) { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch { /* storage unavailable */ } },
  // A JSON value, or `fallback` if it's missing or unreadable.
  json(k, fallback = null) { try { return JSON.parse(this.get(k) || 'null') ?? fallback; } catch { return fallback; } },
};

// sessionStorage (JSON values): things that should survive a reload but not a closed tab.
export const session = {
  get(k) { try { return JSON.parse(sessionStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
};

-- Reminders, timers and push notifications.

-- A reminder or timer. Times are ms since epoch (UTC).
CREATE TABLE reminders (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  text       TEXT NOT NULL,
  kind       TEXT NOT NULL DEFAULT 'reminder' CHECK (kind IN ('reminder', 'timer')),
  focus      INTEGER NOT NULL DEFAULT 0,      -- timers: a focus session (headphones on)
  due_at     INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  fired_at   INTEGER,                         -- shown on a screen or pushed to a phone
  done_at    INTEGER                          -- dismissed or cancelled
);
CREATE INDEX reminders_due ON reminders (done_at, due_at);

-- Phones and browsers that turned on notifications.
CREATE TABLE push_subscriptions (
  endpoint   TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);

-- Which Pip screens are open and visible right now (they check in every 30 s).
CREATE TABLE presence (
  device    TEXT PRIMARY KEY,
  last_seen INTEGER NOT NULL
);

-- Small app values, such as the push signing keys generated on first use.
CREATE TABLE app_kv (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

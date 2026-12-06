-- Settings that follow the owner to every device, and a small usage log for cost guards.

-- One row per setting (personality, eye color, speak replies, voice). Values are short strings.
CREATE TABLE settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at INTEGER NOT NULL          -- ms since epoch
);

-- Daily counters, e.g. ('2026-12-06', 'tts_chars', 1834). Days are UTC.
CREATE TABLE usage (
  day    TEXT NOT NULL,
  kind   TEXT NOT NULL,
  amount INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, kind)
);

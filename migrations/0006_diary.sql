-- Pip's diary: one short, funny entry per day per person and profile, written from that day's chats.
CREATE TABLE diary (
  user_id    TEXT NOT NULL,
  profile    TEXT NOT NULL DEFAULT 'home',
  day        TEXT NOT NULL,              -- local date, YYYY-MM-DD
  text       TEXT NOT NULL,
  messages   INTEGER NOT NULL DEFAULT 0, -- how many messages it was written from (rewritten when more arrive)
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, profile, day)
);

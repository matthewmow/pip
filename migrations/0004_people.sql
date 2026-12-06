-- One Pip per person. Everyone signs in with Cloudflare Access; each person's memory, settings,
-- reminders and notifications are kept apart by user_id. Everything that existed before belongs
-- to the owner ('owner'). Other people are listed in members, managed by the owner in settings.

ALTER TABLE conversations ADD COLUMN user_id TEXT NOT NULL DEFAULT 'owner';
ALTER TABLE facts ADD COLUMN user_id TEXT NOT NULL DEFAULT 'owner';
ALTER TABLE reminders ADD COLUMN user_id TEXT NOT NULL DEFAULT 'owner';
ALTER TABLE push_subscriptions ADD COLUMN user_id TEXT NOT NULL DEFAULT 'owner';
ALTER TABLE presence ADD COLUMN user_id TEXT NOT NULL DEFAULT 'owner';
CREATE INDEX conversations_user ON conversations (user_id, updated_at);
CREATE INDEX facts_user ON facts (user_id);
CREATE INDEX reminders_user ON reminders (user_id, done_at, due_at);

-- settings and usage get the person in their primary keys
CREATE TABLE settings_new (
  user_id    TEXT NOT NULL,
  key        TEXT NOT NULL,
  value      TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, key)
);
INSERT INTO settings_new (user_id, key, value, updated_at) SELECT 'owner', key, value, updated_at FROM settings;
DROP TABLE settings;
ALTER TABLE settings_new RENAME TO settings;

CREATE TABLE usage_new (
  day     TEXT NOT NULL,
  user_id TEXT NOT NULL,
  kind    TEXT NOT NULL,
  amount  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, user_id, kind)
);
INSERT INTO usage_new (day, user_id, kind, amount) SELECT day, 'owner', kind, amount FROM usage;
DROP TABLE usage;
ALTER TABLE usage_new RENAME TO usage;

-- People the owner has invited (by the email they sign in with).
CREATE TABLE members (
  email    TEXT PRIMARY KEY,
  name     TEXT NOT NULL DEFAULT '',
  added_at INTEGER NOT NULL
);

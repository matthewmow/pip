-- Personal journal: what each person wants to remember from their day, in their own words.
-- Written through Pip ("I want to remember today"), read back or reflected on later.
-- Per person (user_id) and profile; home sees every entry, work only work entries.
CREATE TABLE journal (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    TEXT NOT NULL,
  profile    TEXT NOT NULL DEFAULT 'home',
  day        TEXT NOT NULL,              -- local date, YYYY-MM-DD
  text       TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX journal_user_day ON journal (user_id, day);

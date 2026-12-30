-- How long each reply took, to find out where a slow one spent its time. Numbers only: no words
-- from the conversation are stored. The Worker writes its half (prep, Claude, tokens); the screen
-- adds when the first word and the voice arrived. Rows are deleted after 14 days (tidyUp).
CREATE TABLE reply_log (
  id          TEXT PRIMARY KEY,           -- random, made by the Worker and sent with the reply
  user_id     TEXT NOT NULL,
  at          INTEGER NOT NULL,           -- ms since epoch, when the request arrived
  profile     TEXT,
  model       TEXT,
  prep_ms     INTEGER,                    -- sign-in, memory, weather
  first_ms    INTEGER,                    -- Claude's first word, from when the request arrived
  total_ms    INTEGER,                    -- the whole reply streamed
  searched    INTEGER,                    -- 1 if it searched the web
  tokens_in   INTEGER, tokens_cached INTEGER, tokens_out INTEGER,
  via         TEXT,                       -- 'voice' or 'typed' (from the screen)
  device      TEXT,                       -- e.g. 'iPhone app', 'Windows'
  heard_ms    INTEGER,                    -- screen: first word shown, from when it was sent
  voice_ms    INTEGER                     -- screen: voice started; null if speaking is off
);
CREATE INDEX reply_log_at ON reply_log (at);

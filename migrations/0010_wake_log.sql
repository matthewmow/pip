-- How the wake word did, a few minutes at a time per device, to tell "Pip wasn't listening" from
-- "Pip didn't recognise it". Numbers only, never audio or words. Deleted after 14 days (tidyUp).
CREATE TABLE wake_log (
  user_id     TEXT NOT NULL,
  device      TEXT,
  at          INTEGER NOT NULL,   -- ms since epoch, when the report arrived
  profile     TEXT,
  sensitivity TEXT,               -- normal | high | max
  listening_s INTEGER,            -- seconds the mic was open for "Hey Pip"
  paused_s    INTEGER,            -- seconds handed over (Pip talking or listening to a question)
  armed_s     INTEGER,            -- seconds on but deaf, waiting for a tap
  speech      INTEGER,            -- bursts of speech the mic heard while listening
  wakes       INTEGER,            -- times "Hey Pip" was recognised
  refused     INTEGER,            -- times the phone refused to reopen the mic without a tap
  gain        REAL                -- average boost given to quiet speech
);
CREATE INDEX wake_log_at ON wake_log (at);

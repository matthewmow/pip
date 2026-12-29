-- How many times summarizing a conversation has failed in a row. After three, the Worker stops
-- retrying it on every message (each retry is a Claude call); a new message starts the count over.
ALTER TABLE conversations ADD COLUMN summary_tries INTEGER NOT NULL DEFAULT 0;

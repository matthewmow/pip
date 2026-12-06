-- Home and work modes. Each device is set to home or work; within each person, memory and
-- reminders are kept per profile so work Pip never brings up home life.
--   facts.scope: 'home' | 'work' | 'both'. Home Pip sees every fact; work Pip sees 'work' and 'both'.
--   conversations.profile and reminders.profile: where they happened, 'home' | 'work'.
--   presence.profile: which profile a screen is showing, so a work screen doesn't ring home reminders.
-- Everything that existed before is home.

ALTER TABLE facts ADD COLUMN scope TEXT NOT NULL DEFAULT 'home';
ALTER TABLE conversations ADD COLUMN profile TEXT NOT NULL DEFAULT 'home';
ALTER TABLE reminders ADD COLUMN profile TEXT NOT NULL DEFAULT 'home';
ALTER TABLE presence ADD COLUMN profile TEXT NOT NULL DEFAULT 'home';

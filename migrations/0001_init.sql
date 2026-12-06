-- D1 schema for Meditations (Ancient Greek) Telegram bot
-- Free-tier friendly, parameterized SQLite queries only

CREATE TABLE IF NOT EXISTS users (
  telegram_id INTEGER PRIMARY KEY,
  main_message_id INTEGER,
  current_ref TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS saved (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  ref TEXT NOT NULL,
  saved_at INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE(user_id, ref),
  FOREIGN KEY (user_id) REFERENCES users(telegram_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_saved_user_order
  ON saved(user_id, saved_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS bag (
  user_id INTEGER NOT NULL,
  ref TEXT NOT NULL,
  PRIMARY KEY (user_id, ref),
  FOREIGN KEY (user_id) REFERENCES users(telegram_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS processed_updates (
  update_id INTEGER PRIMARY KEY,
  processed_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_processed_updates_at
  ON processed_updates(processed_at);

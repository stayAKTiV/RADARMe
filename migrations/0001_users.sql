-- RADARMe users schema.
-- Applied once with `wrangler d1 migrations apply radarme-users --remote`.
-- Replaces the per-isolate ensureSchema() DDL that ran on every cold start.

CREATE TABLE IF NOT EXISTS users (
  id             TEXT PRIMARY KEY,
  email          TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash  TEXT NOT NULL,
  display_name   TEXT NOT NULL,
  role           TEXT NOT NULL DEFAULT 'artist' CHECK (role IN ('artist','admin')),
  created_at     INTEGER NOT NULL,
  updated_at     INTEGER NOT NULL,
  username       TEXT,
  artist_role    TEXT NOT NULL DEFAULT '',
  city           TEXT NOT NULL DEFAULT '',
  genres         TEXT NOT NULL DEFAULT '[]',
  onboarded_at   INTEGER,
  email_verified INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS users_email_idx ON users (email);
CREATE UNIQUE INDEX IF NOT EXISTS users_username_idx ON users (username);

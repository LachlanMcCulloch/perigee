CREATE TABLE readers (
  id TEXT PRIMARY KEY NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'reader')),
  timezone TEXT NOT NULL,
  settings_version INTEGER NOT NULL DEFAULT 1,
  preferences TEXT NOT NULL DEFAULT '{}'
);
--> statement-breakpoint
CREATE TABLE identities (
  reader_id TEXT NOT NULL REFERENCES readers(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  PRIMARY KEY (reader_id, id)
);
--> statement-breakpoint
CREATE TABLE sessions (
  reader_id TEXT NOT NULL REFERENCES readers(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  PRIMARY KEY (reader_id, id)
);
--> statement-breakpoint
CREATE TABLE devices (
  reader_id TEXT NOT NULL REFERENCES readers(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  token_hash TEXT UNIQUE,
  expires_at INTEGER,
  revoked_at INTEGER,
  last_success INTEGER,
  PRIMARY KEY (reader_id, id)
);
--> statement-breakpoint
CREATE TABLE device_grants (
  reader_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  grant_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (reader_id, device_id),
  FOREIGN KEY (reader_id, device_id) REFERENCES devices(reader_id, id) ON DELETE CASCADE
);

CREATE TABLE sync_positions (
  reader_id TEXT NOT NULL REFERENCES readers(id),
  sequence INTEGER NOT NULL,
  cursor TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY(reader_id,sequence)
);
CREATE INDEX sync_expiry ON sync_positions(expires_at);

CREATE TABLE tombstones (
  reader_id TEXT NOT NULL REFERENCES readers(id),
  kind TEXT NOT NULL, id TEXT NOT NULL, removed_at INTEGER NOT NULL,
  PRIMARY KEY(reader_id,kind,id)
);
CREATE INDEX trash_expiry ON meaning_state(trash_at);

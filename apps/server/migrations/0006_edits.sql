CREATE TABLE meaning_state (
  reader_id TEXT NOT NULL, meaning_id TEXT NOT NULL, revision INTEGER NOT NULL,
  definition TEXT NOT NULL, tags TEXT NOT NULL, status TEXT NOT NULL, trash_at INTEGER,
  PRIMARY KEY(reader_id,meaning_id),
  FOREIGN KEY(reader_id,meaning_id) REFERENCES meanings(reader_id,id) ON DELETE CASCADE
);
CREATE TABLE edits (
  reader_id TEXT NOT NULL, id TEXT NOT NULL, meaning_id TEXT NOT NULL,
  payload TEXT NOT NULL, state TEXT NOT NULL,
  PRIMARY KEY(reader_id,id),
  FOREIGN KEY(reader_id,meaning_id) REFERENCES meanings(reader_id,id) ON DELETE CASCADE
);

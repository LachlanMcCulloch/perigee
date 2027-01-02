CREATE TABLE orbit_settings (
  reader_id TEXT PRIMARY KEY REFERENCES readers(id),
  origin TEXT NOT NULL, library_id INTEGER NOT NULL, api_key TEXT NOT NULL
);
CREATE TABLE orbit_matches (
  reader_id TEXT NOT NULL REFERENCES orbit_settings(reader_id) ON DELETE CASCADE,
  book_key TEXT NOT NULL, remote_id INTEGER NOT NULL,
  PRIMARY KEY(reader_id,book_key)
);

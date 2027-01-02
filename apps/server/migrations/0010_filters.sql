CREATE TABLE saved_filters(
  reader_id TEXT NOT NULL REFERENCES readers(id), name TEXT NOT NULL, criteria TEXT NOT NULL,
  PRIMARY KEY(reader_id,name)
);

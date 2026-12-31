CREATE TABLE disabled_readers (
  reader_id TEXT PRIMARY KEY REFERENCES readers(id) ON DELETE CASCADE
);

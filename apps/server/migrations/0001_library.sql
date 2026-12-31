CREATE TABLE entries(
      reader_id TEXT NOT NULL REFERENCES readers(id), id TEXT, lemma TEXT NOT NULL,
      PRIMARY KEY(reader_id,id), UNIQUE(reader_id,lemma));
    CREATE TABLE meanings(
      reader_id TEXT NOT NULL, id TEXT, entry_id TEXT, definition TEXT, part_of_speech TEXT,
      PRIMARY KEY(reader_id,id), UNIQUE(reader_id,entry_id,definition),
      FOREIGN KEY(reader_id,entry_id) REFERENCES entries(reader_id,id));
    CREATE TABLE events(
      server_sequence INTEGER PRIMARY KEY AUTOINCREMENT, reader_id TEXT NOT NULL, event_id TEXT,
      entity_id TEXT, device_id TEXT, kind TEXT, occurred_at TEXT, received_at TEXT, payload TEXT,
      UNIQUE(reader_id,event_id),
      FOREIGN KEY(reader_id,entity_id) REFERENCES meanings(reader_id,id),
      FOREIGN KEY(reader_id,device_id) REFERENCES devices(reader_id,id));
    CREATE INDEX history ON events(reader_id,entity_id,kind,occurred_at);
    CREATE TABLE schedules(
      reader_id TEXT NOT NULL, meaning_id TEXT, due_at TEXT, card TEXT,
      PRIMARY KEY(reader_id,meaning_id),
      FOREIGN KEY(reader_id,meaning_id) REFERENCES meanings(reader_id,id));
    CREATE INDEX due ON schedules(reader_id,due_at);

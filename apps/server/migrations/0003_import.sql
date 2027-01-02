CREATE TABLE imports (
  reader_id TEXT NOT NULL REFERENCES readers(id), id TEXT NOT NULL,
  device_id TEXT, digest TEXT NOT NULL, snapshot BLOB NOT NULL,
  added INTEGER NOT NULL, skipped INTEGER NOT NULL,
  PRIMARY KEY(reader_id,id),
  FOREIGN KEY(reader_id,device_id) REFERENCES devices(reader_id,id)
);
CREATE UNIQUE INDEX snapshot_source ON imports(reader_id,coalesce(device_id,''),digest);
CREATE TABLE legacy_rows (
  reader_id TEXT NOT NULL, import_id TEXT NOT NULL, event_id TEXT NOT NULL, source_fields TEXT NOT NULL,
  PRIMARY KEY(reader_id,import_id,event_id),
  FOREIGN KEY(reader_id,import_id) REFERENCES imports(reader_id,id),
  FOREIGN KEY(reader_id,event_id) REFERENCES events(reader_id,event_id)
);

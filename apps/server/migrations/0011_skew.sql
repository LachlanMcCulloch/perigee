CREATE TABLE adjusted_times(
  reader_id TEXT NOT NULL, event_id TEXT NOT NULL, original_time TEXT NOT NULL,
  PRIMARY KEY(reader_id,event_id),
  FOREIGN KEY(reader_id,event_id) REFERENCES events(reader_id,event_id) ON DELETE CASCADE
);

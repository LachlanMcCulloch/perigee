CREATE TABLE orbit_servers (origin TEXT PRIMARY KEY NOT NULL);
ALTER TABLE orbit_matches RENAME TO old_orbit_matches;
ALTER TABLE orbit_settings RENAME TO old_orbit_settings;
CREATE TABLE orbit_settings (
  reader_id TEXT NOT NULL REFERENCES readers(id) ON DELETE CASCADE,
  id TEXT NOT NULL, origin TEXT NOT NULL, library_id INTEGER NOT NULL,
  api_key TEXT NOT NULL, name TEXT NOT NULL,
  PRIMARY KEY(reader_id,id), UNIQUE(reader_id,origin,library_id)
);
CREATE TABLE orbit_matches (
  reader_id TEXT NOT NULL, connection_id TEXT NOT NULL,
  book_key TEXT NOT NULL, remote_id INTEGER NOT NULL,
  PRIMARY KEY(reader_id,connection_id,book_key),
  FOREIGN KEY(reader_id,connection_id) REFERENCES orbit_settings(reader_id,id) ON DELETE CASCADE
);
INSERT INTO orbit_settings SELECT reader_id,lower(hex(randomblob(16))),origin,library_id,api_key,'Library ' || library_id FROM old_orbit_settings;
INSERT INTO orbit_matches SELECT m.reader_id,s.id,m.book_key,m.remote_id FROM old_orbit_matches m JOIN orbit_settings s ON s.reader_id=m.reader_id;
DROP TABLE old_orbit_matches;
DROP TABLE old_orbit_settings;

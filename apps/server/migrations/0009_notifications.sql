CREATE TABLE notification_preferences(reader_id TEXT PRIMARY KEY REFERENCES readers(id) ON DELETE CASCADE, settings TEXT NOT NULL);
CREATE TABLE notification_deliveries(reader_id TEXT NOT NULL REFERENCES readers(id) ON DELETE CASCADE, channel TEXT NOT NULL, kind TEXT NOT NULL, occurrence TEXT NOT NULL, available_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, sent_at INTEGER, PRIMARY KEY(reader_id,channel,kind,occurrence));
CREATE INDEX notification_deliveries_pending ON notification_deliveries(available_at) WHERE sent_at IS NULL;
CREATE TABLE push_devices(reader_id TEXT NOT NULL REFERENCES readers(id) ON DELETE CASCADE, endpoint TEXT PRIMARY KEY, subscription TEXT NOT NULL);

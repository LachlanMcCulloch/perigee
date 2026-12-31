CREATE TABLE regroupings (sequence INTEGER PRIMARY KEY AUTOINCREMENT, reader_id TEXT NOT NULL REFERENCES readers(id), operation_id TEXT NOT NULL, request TEXT NOT NULL, moves TEXT NOT NULL, undone INTEGER NOT NULL DEFAULT 0 CHECK(undone IN (0,1)), UNIQUE(reader_id,operation_id));
CREATE INDEX regrouping_history ON regroupings(reader_id,sequence);

# Logical SQLite schema
Use stable opaque IDs generated offline, UTC instants and explicit IANA reader timezones. All reader-owned rows include reader_id. Use composite foreign keys (reader_id, id) throughout. Enable foreign keys on every connection. Test migration rollback on an independent copy.

| Relation | Fields and constraints |
|---|---|
| readers, identities | id, role, timezone, settings_version, preferences. Unique issuer+subject or local username |
| sessions, devices | reader_id, id, hashed token, scope, expiry, revoked_at, last_success, client_version |
| books | id, source, external_id, title, author, cover_ref. Unique source identity per reader |
| entries, forms | id, lemma, language, status, trash_at, revision. Forms retain surface and grouping override |
| meanings | id, entry_id, selected_sense, definition, part_of_speech, source, revision, lifecycle |
| occurrences | id, entry_id, optional meaning_id, book_id, original_word, before, after, original_definition, device_id, captured_at, source_event_id |
| imports, legacy_rows | device_id, snapshot_digest, private_blob_ref, schema_version, source_key, source_fields. Deduplicate by device and stable source key |
| events | event_id, device_id, entity_id, kind, occurred_at, received_at, payload, base_revision, server_sequence. Unique reader+event_id |
| schedules | meaning_id, scheduler_version, parameter_set, complete FSRS card JSON, due_at, last_sequence. Rebuildable |
| tags, entry_tags, collections | name, membership pairs, validated filter JSON |
| outbox, jobs, conflicts, tombstones | state, attempts, next_run, cursor, conflicting revisions, minimal deletion markers |

Index reader with due_at, book, normalized form, captured_at and server_sequence. Full text results must be owner-scoped. Preserve distinct histories on splits and merges, never silently relabel existing review events. Purge trashed text, cached indexes and payload copies after retention. Document backup expiry separately.

Trash retention is 30 days from the first transition to Trash. At startup and hourly the server removes expired meanings, review/capture payloads, edit and grouping history for those meanings, and legacy row mappings. It invalidates affected pull cursors and retains minimal ID tombstones. Independent backups and the original immutable KOReader snapshot remain private historical copies and are outside the library purge. Operators must manage snapshot and backup retention separately.

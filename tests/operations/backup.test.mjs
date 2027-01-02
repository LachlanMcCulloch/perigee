import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import { migrate } from '../../apps/server/database.ts'

const cliPath = fileURLToPath(new URL('../../apps/server/backup.ts', import.meta.url))

test('backup captures WAL changes and restores a schedule to a new private file', t => {
  const dir = mkdtempSync(join(tmpdir(), 'perigee-backup-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const source = join(dir, 'source.sqlite')
  const backup = join(dir, 'backup.sqlite')
  const restored = join(dir, 'restored.sqlite')
  const writer = new DatabaseSync(source)
  try {
    migrate(writer)
    writer.exec(`PRAGMA journal_mode = WAL;
      INSERT INTO readers (id, role, timezone) VALUES ('reader', 'reader', 'UTC');
      INSERT INTO entries VALUES ('reader', 'entry', 'perigee');
      INSERT INTO meanings VALUES ('reader', 'synthetic', 'entry', 'nearest point', 'noun');
      INSERT INTO schedules VALUES ('reader', 'synthetic', '2026-01-01T10:00:00Z', '{"stability":2.5}');`)
    execFileSync(process.execPath, [cliPath, 'backup', source, backup])
    writer.exec('DELETE FROM schedules')
    execFileSync(process.execPath, [cliPath, 'restore', backup, restored])
    const db = new DatabaseSync(restored, { readOnly: true })
    try {
      const row = db.prepare('SELECT * FROM schedules').get()
      assert.equal(row.meaning_id, 'synthetic')
      assert.equal(row.due_at, '2026-01-01T10:00:00Z')
      assert.deepEqual(JSON.parse(row.card), { stability: 2.5 })
    } finally {
      db.close()
    }
    assert.equal(statSync(backup).mode & 0o777, 0o600)
    assert.equal(statSync(restored).mode & 0o777, 0o600)
    assert.equal(spawnSync(process.execPath, [cliPath, 'restore', backup, source]).status, 1)
    assert.equal(writer.prepare('SELECT count(*) AS count FROM schedules').get().count, 0)
  } finally {
    writer.close()
  }
})

test('invalid databases fail without publishing a destination or leaving temporary files', t => {
  const dir = mkdtempSync(join(tmpdir(), 'perigee-backup-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const source = join(dir, 'invalid.sqlite')
  writeFileSync(source, 'synthetic invalid database')
  const db = new DatabaseSync(join(dir, 'invalid-fk.sqlite'))
  db.exec(`PRAGMA foreign_keys = OFF;
    CREATE TABLE parents (id INTEGER PRIMARY KEY);
    CREATE TABLE children (parent_id INTEGER REFERENCES parents(id));
    INSERT INTO children VALUES (1);`)
  db.close()
  for (const name of ['invalid.sqlite', 'invalid-fk.sqlite']) {
    assert.equal(spawnSync(process.execPath, [cliPath, 'backup', join(dir, name), join(dir, 'backup.sqlite')]).status, 1)
  }
  assert.deepEqual(readdirSync(dir).sort(), ['invalid-fk.sqlite', 'invalid.sqlite'])
})

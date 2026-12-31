import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { readMigrationFiles } from 'drizzle-orm/migrator'

export function transaction<T>(db: DatabaseSync, operation: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = operation()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export function migrate(db: DatabaseSync) {
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000')
  const migrations = readMigrationFiles({
    migrationsFolder: fileURLToPath(new URL('./migrations', import.meta.url)),
  })
  transaction(db, () => {
    db.exec('CREATE TABLE IF NOT EXISTS __drizzle_migrations (created_at INTEGER PRIMARY KEY, hash TEXT NOT NULL)')
    const recorded = db.prepare('SELECT hash FROM __drizzle_migrations WHERE created_at = ?')
    const record = db.prepare('INSERT INTO __drizzle_migrations (created_at, hash) VALUES (?, ?)')
    const newest = db.prepare('SELECT max(created_at) AS latest FROM __drizzle_migrations').get()?.latest
    if (typeof newest === 'number' && !migrations.some(migration => migration.folderMillis === newest)) {
      throw new Error('The database migration version is unknown to this server.')
    }
    for (const migration of migrations) {
      const applied = recorded.get(migration.folderMillis)
      if (applied) {
        if (applied.hash !== migration.hash) throw new Error('An applied database migration has changed.')
        continue
      }
      for (const sql of migration.sql) db.exec(sql)
      record.run(migration.folderMillis, migration.hash)
    }
  })
}

export function openDatabase(path: string): DatabaseSync {
  const db = new DatabaseSync(path)
  try {
    migrate(db)
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

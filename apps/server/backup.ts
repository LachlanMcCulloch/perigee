import { link, lstat, mkdtemp, open, realpath, rm, stat } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { backup, DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'

function verify(db: DatabaseSync) {
  const results = db.prepare('PRAGMA integrity_check').all()
  if (results.length !== 1 || results[0].integrity_check !== 'ok') {
    throw new Error('SQLite integrity check failed.')
  }
  if (db.prepare('PRAGMA foreign_key_check').get()) {
    throw new Error('SQLite foreign key check failed.')
  }
}

export async function copyDatabase(source: string, destination: string): Promise<void> {
  const sourcePath = await realpath(source)
  if (!(await stat(sourcePath)).isFile()) throw new Error('The source must be a SQLite file.')
  const destinationPath = join(await realpath(dirname(resolve(destination))), basename(resolve(destination)))
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    try {
      await lstat(destinationPath + suffix)
      throw new Error('The destination or a SQLite sidecar already exists.')
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error
    }
  }
  const directory = await mkdtemp(join(dirname(destinationPath), '.perigee-backup-'))
  const temporary = join(directory, 'snapshot.sqlite')
  try {
    const file = await open(temporary, 'wx', 0o600)
    await file.close()
    const sourceDb = new DatabaseSync(sourcePath, { readOnly: true })
    try {
      await backup(sourceDb, temporary)
    } finally {
      sourceDb.close()
    }
    const snapshot = new DatabaseSync(temporary, { readOnly: true })
    try {
      verify(snapshot)
    } finally {
      snapshot.close()
    }
    const verified = await open(temporary, 'r')
    try {
      await verified.sync()
    } finally {
      await verified.close()
    }
    await link(temporary, destinationPath)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [operation, source, destination, ...extra] = process.argv.slice(2)
  if ((operation !== 'backup' && operation !== 'restore') || !source || !destination || extra.length) {
    console.error('Usage: node apps/server/backup.ts backup|restore SOURCE DESTINATION')
    process.exitCode = 1
  } else {
    try {
      await copyDatabase(source, destination)
    } catch {
      console.error('SQLite copy failed. Check the source, destination and file permissions.')
      process.exitCode = 1
    }
  }
}

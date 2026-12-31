import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { promisify } from 'node:util'
import { z } from 'zod'
import { reader } from '@perigee/shared'
import { transaction } from './database.ts'

const deriveKey = promisify(scrypt)
const passwordLength = 64
const username = z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9_.@-]{0,127}$/)
const password = z.string().min(12).max(256)
export const loginInput = z.strictObject({ username, password: z.string().min(1).max(256) })
export const setupInput = z.strictObject({ username, password, timezone: reader.shape.timezone.default('UTC') })
export const tokenInput = z.string().regex(/^[A-Za-z0-9_-]{43}$/)
const unknownAccountSalt = randomBytes(16)
const unknownAccountHash = randomBytes(passwordLength)

export class HttpError extends Error {
  readonly statusCode: number
  readonly code: string

  constructor(statusCode: number, code: string, message: string) {
    super(message)
    this.statusCode = statusCode
    this.code = code
  }
}

export function token(): string {
  return randomBytes(32).toString('base64url')
}

export function tokenHash(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

export async function hashPassword(value: string): Promise<string> {
  const salt = randomBytes(16)
  const key = await deriveKey(value, salt, passwordLength) as Buffer
  return [salt.toString('hex'), key.toString('hex')].join(':')
}

export async function createLocalReader(
  db: DatabaseSync,
  input: z.input<typeof setupInput>,
  role: 'admin' | 'reader' = 'reader',
  authorize?: () => void,
): Promise<string> {
  const credentials = setupInput.parse(input)
  const hash = await hashPassword(credentials.password)
  const readerId = randomUUID()
  return transaction(db, () => {
    authorize?.()
    if (role === 'admin' && db.prepare('SELECT 1 FROM readers LIMIT 1').get()) {
      throw new HttpError(409, 'already_configured', 'Setup is already complete.')
    }
    if (db.prepare('SELECT 1 FROM identities WHERE username = ?').get(credentials.username)) {
      throw new HttpError(409, 'username_taken', 'That username is already in use.')
    }
    db.prepare('INSERT INTO readers (id, role, timezone) VALUES (?, ?, ?)')
      .run(readerId, role, credentials.timezone)
    db.prepare('INSERT INTO identities (reader_id, id, username, password_hash) VALUES (?, ?, ?, ?)')
      .run(readerId, randomUUID(), credentials.username, hash)
    return readerId
  })
}

export async function authenticate(db: DatabaseSync, input: z.output<typeof loginInput>): Promise<string> {
  const row = db.prepare('SELECT reader_id, password_hash FROM identities WHERE username = ?')
    .get(input.username) as { reader_id: string, password_hash: string } | undefined
  const stored = row?.password_hash.split(':')
  const salt = stored ? Buffer.from(stored[0], 'hex') : unknownAccountSalt
  const expected = stored ? Buffer.from(stored[1], 'hex') : unknownAccountHash
  const key = await deriveKey(input.password, salt, passwordLength) as Buffer
  if (!timingSafeEqual(expected, key) || !row ||
      !db.prepare('SELECT 1 FROM identities WHERE reader_id=? AND password_hash=?').get(row.reader_id, row.password_hash)) {
    throw new HttpError(401, 'invalid_credentials', 'Invalid username or password.')
  }
  return row.reader_id
}

import rateLimit from '@fastify/rate-limit'
import { randomUUID, timingSafeEqual } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import cookie from '@fastify/cookie'
import fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify'
import { device, id } from '@perigee/shared'
import { z } from 'zod'
import { openDatabase, transaction } from './database.ts'
import { registerOidc, type OidcOptions } from './oidc.ts'
import { authenticate, createLocalReader, HttpError, loginInput, setupInput, token, tokenHash, tokenInput } from './identity.ts'

const sessionCookie = 'perigee_session'
const sessionLifetime = 30 * 24 * 60 * 60
const deviceLifetime = 365 * 24 * 60 * 60
const grantLifetime = 15 * 60
const scopes = new Set(['capture', 'import', 'sync:status'])
const setupRequest = setupInput.extend({ bootstrapToken: z.string().min(1).max(512) })

export type DeviceScope = 'capture' | 'import' | 'sync:status'
export type Principal = {
  readerId: string
  id: string
  kind: 'session' | 'device'
}
export type AppOptions = {
  databasePath?: string
  secureCookies?: boolean
  webOrigin?: string
  bootstrapToken?: string
  oidc?: OidcOptions
}

declare module 'fastify' {
  interface FastifyInstance {
    db: DatabaseSync
    principal(request: FastifyRequest, scope?: DeviceScope): Principal
  }
}

function parse<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data)
  if (!result.success) throw new HttpError(400, 'invalid_request', 'The request fields are invalid.')
  return result.data
}

export function createApp(options: AppOptions = {}): FastifyInstance {
  const webOrigin = options.webOrigin
  if (webOrigin !== undefined && ((!webOrigin.startsWith('https://') && !['http://localhost:4317', 'http://localhost:5173'].includes(webOrigin)) || new URL(webOrigin).origin !== webOrigin)) {
    throw new Error('The web origin must be an HTTPS origin without a path or a supported localhost origin.')
  }
  const app = fastify({ bodyLimit: 1024 * 1024 })
  const authenticatedDevices = new WeakMap<FastifyRequest, Principal>()
  const db = openDatabase(options.databasePath ?? ':memory:')
  const secure = options.secureCookies ?? true
  const cookieOptions = { path: '/', secure, httpOnly: true, sameSite: 'strict' as const }
  const bootstrapHash = options.bootstrapToken && Buffer.from(tokenHash(options.bootstrapToken))
  app.decorate('db', db)
  app.register(cookie)
  app.register(rateLimit, { global:false, max:15, timeWindow:'1 minute' })
  app.addHook('onClose', async () => db.close())
  app.setErrorHandler((error, request, reply) => {
    const statusCode = error && typeof error === 'object' && 'statusCode' in error &&
      typeof error.statusCode === 'number' && error.statusCode >= 400 && error.statusCode < 600
      ? error.statusCode : 500
    const code = error instanceof HttpError ? error.code : statusCode < 500 ? 'invalid_request' : 'internal_error'
    const message = error instanceof HttpError ? error.message : statusCode < 500
      ? 'The request could not be processed.' : 'The server could not process the request.'
    return reply.code(statusCode).send({ code, message, requestId: request.id })
  })
  app.setNotFoundHandler((request, reply) => reply.code(404).send({
    code: 'not_found', message: 'The requested resource was not found.', requestId: request.id,
  }))
  app.addHook('onRequest', async (request, reply) => {
    if (!request.url.startsWith('/api/v1/')) return
    reply.header('Cache-Control', 'no-store')
    if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return
    const { origin, 'sec-fetch-site': fetchSite } = request.headers
    const expectedOrigin = webOrigin ?? `${secure ? 'https' : request.protocol}://${request.host}`
    if (fetchSite === 'cross-site' || (origin !== undefined && origin !== expectedOrigin)) {
      throw new HttpError(403, 'cross_origin_request', 'This request must come from the same origin.')
    }
  })

  app.addHook('preHandler', async request => {
    const expected=request.headers['x-perigee-reader']
    if (expected !== undefined && expected !== app.principal(request).readerId) {
      throw new HttpError(403, 'account_changed', 'Account changed. Reload before continuing.')
    }
  })

  app.addHook('onResponse', async (request, reply) => {
    const principal = authenticatedDevices.get(request)
    if (principal && reply.statusCode < 400) {
      db.prepare('UPDATE devices SET last_success = ? WHERE reader_id = ? AND id = ?')
        .run(Date.now(), principal.readerId, principal.id)
    }
  })

  app.decorate('principal', function (request: FastifyRequest, scope?: DeviceScope): Principal {
    const authorization = request.headers.authorization
    const kind = authorization === undefined ? 'session' : 'device'
    const credentials = kind === 'device'
      ? /^Bearer ([A-Za-z0-9_-]+)$/i.exec(authorization ?? '')?.[1]
      : request.cookies?.[sessionCookie]
    if (!tokenInput.safeParse(credentials).success || !credentials) {
      throw new HttpError(401, 'unauthenticated', 'Sign in or connect a device first.')
    }
    const table = kind === 'session' ? 'sessions' : 'devices'
    const row = db.prepare(`SELECT reader_id, id FROM ${table}
      WHERE token_hash = ? AND revoked_at IS NULL AND expires_at > ?`)
      .get(tokenHash(credentials), Date.now()) as { reader_id: string, id: string } | undefined
    if (!row) throw new HttpError(401, 'unauthenticated', 'This credential is expired or revoked.')
    if (kind === 'device' && (!scope || !scopes.has(scope))) {
      throw new HttpError(403, 'missing_scope', 'This action requires a reader session.')
    }
    const principal: Principal = { readerId: row.reader_id, id: row.id, kind }
    if (kind === 'device') authenticatedDevices.set(request, principal)
    return principal
  })

  function issueSession(reply: FastifyReply, readerId: string) {
    const session = token()
    db.prepare('INSERT INTO sessions (reader_id, id, token_hash, expires_at) VALUES (?, ?, ?, ?)')
      .run(readerId, randomUUID(), tokenHash(session), Date.now() + sessionLifetime * 1000)
    reply.setCookie(sessionCookie, session, { ...cookieOptions, maxAge: sessionLifetime })
  }

  app.after(() => {
  app.post('/api/v1/setup', {config:{rateLimit:{max:15,timeWindow:'1 minute'}}}, async (request, reply) => {
    const result = setupRequest.safeParse(request.body)
    if (!result.success) {
      const field = result.error.issues[0]?.path[0]
      const message = field === 'password' ? 'Use a password with 12 to 256 characters.'
        : field === 'username' ? 'Use 1 to 128 letters or numbers, starting with a letter or number. You may also use . _ @ and -.'
        : field === 'timezone' ? 'Check your device time zone and try again.'
        : field === 'bootstrapToken' ? 'Enter the bootstrap token from your setup file.'
        : 'Check the setup fields and try again.'
      throw new HttpError(400, 'invalid_request', message)
    }
    const { bootstrapToken, ...credentials } = result.data
    if (!bootstrapHash || !timingSafeEqual(bootstrapHash, Buffer.from(tokenHash(bootstrapToken)))) {
      throw new HttpError(403, 'invalid_bootstrap_token', 'A valid bootstrap token is required.')
    }
    const readerId = await createLocalReader(db, credentials, 'admin')
    issueSession(reply, readerId)
    return reply.code(201).send({ readerId })
  })

  app.post('/api/v1/sessions', {config:{rateLimit:{max:15,timeWindow:'1 minute'}}}, async (request, reply) => {
    const readerId = await authenticate(db, parse(loginInput, request.body))
    issueSession(reply, readerId)
    return reply.code(201).send({ readerId })
  })

  app.get('/api/v1/session', async request => ({ readerId: app.principal(request).readerId }))

  app.post('/api/v1/logout', async (request, reply) => {
    const { readerId, id: sessionId } = app.principal(request)
    db.prepare('UPDATE sessions SET revoked_at = ? WHERE reader_id = ? AND id = ?')
      .run(Date.now(), readerId, sessionId)
    return reply.clearCookie(sessionCookie, cookieOptions).code(204).send()
  })

  app.post('/api/v1/admin/readers', async (request, reply) => {
    const { readerId } = app.principal(request)
    if (db.prepare('SELECT role FROM readers WHERE id = ?').get(readerId)?.role !== 'admin') {
      throw new HttpError(403, 'missing_scope', 'This action requires an administrator.')
    }
    const createdId = await createLocalReader(db, parse(setupInput, request.body))
    return reply.code(201).send({ readerId: createdId })
  })

  app.post('/api/v1/devices', async (request, reply) => {
    const { readerId } = app.principal(request)
    const { name } = parse(z.strictObject({ name: device.shape.name }), request.body)
    const deviceId = randomUUID()
    const grant = token()
    const expiresAt = Date.now() + grantLifetime * 1000
    transaction(db, () => {
      db.prepare('INSERT INTO devices (reader_id, id, name) VALUES (?, ?, ?)').run(readerId, deviceId, name)
      db.prepare('INSERT INTO device_grants (reader_id, device_id, grant_hash, expires_at) VALUES (?, ?, ?, ?)')
        .run(readerId, deviceId, tokenHash(grant), expiresAt)
    })
    return reply.code(201).send({ deviceId, grant, expiresAt: new Date(expiresAt).toISOString() })
  })

  app.post('/api/v1/devices/exchange', {config:{rateLimit:{max:15,timeWindow:'1 minute'}}}, async (request, reply) => {
    const { grant } = parse(z.strictObject({ grant: tokenInput }), request.body)
    const credential = token()
    const now = Date.now()
    const expiresAt = now + deviceLifetime * 1000
    const deviceId = transaction(db, () => {
      const row = db.prepare('DELETE FROM device_grants WHERE grant_hash = ? AND expires_at > ? RETURNING reader_id, device_id')
        .get(tokenHash(grant), now) as { reader_id: string, device_id: string } | undefined
      if (!row) throw new HttpError(401, 'invalid_grant', 'This enrolment grant is expired or invalid.')
      const changed = db.prepare('UPDATE devices SET token_hash = ?, expires_at = ? WHERE reader_id = ? AND id = ? AND revoked_at IS NULL')
        .run(tokenHash(credential), expiresAt, row.reader_id, row.device_id)
      if (!changed.changes) throw new HttpError(401, 'invalid_grant', 'This enrolment grant is expired or invalid.')
      return row.device_id
    })
    return reply.code(201).send({ deviceId, token: credential, expiresAt: new Date(expiresAt).toISOString() })
  })

  app.delete('/api/v1/devices/:id', async (request, reply) => {
    const { readerId } = app.principal(request)
    const { id: deviceId } = parse(z.strictObject({ id }), request.params)
    transaction(db, () => {
      const result = db.prepare('UPDATE devices SET revoked_at = coalesce(revoked_at, ?) WHERE reader_id = ? AND id = ?')
        .run(Date.now(), readerId, deviceId)
      if (!result.changes) throw new HttpError(404, 'not_found', 'The device was not found.')
      db.prepare('DELETE FROM device_grants WHERE reader_id = ? AND device_id = ?').run(readerId, deviceId)
    })
    return reply.code(204).send()
  })
  })
  if (options.oidc) {
    try {
      registerOidc(app, options.oidc, secure, issueSession)
    } catch (error) {
      db.close()
      throw error
    }
  }
  return app
}

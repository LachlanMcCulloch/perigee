import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { transaction } from './database.ts'
import { createLocalReader, hashPassword, HttpError, setupInput } from './identity.ts'

const change = z.discriminatedUnion('action', [
  z.strictObject({ action: z.enum(['enable','disable','revoke','promote','demote']) }),
  z.strictObject({ action: z.literal('reset'), password: setupInput.shape.password }),
  z.strictObject({ action: z.literal('delete'), confirmation: z.string() }),
])

export function registerAccounts(app: FastifyInstance) {
  const db = app.db
  function admin(request: FastifyRequest) {
    const { readerId } = app.principal(request)
    if (db.prepare('SELECT role FROM readers WHERE id=?').get(readerId)?.role !== 'admin') {
      throw new HttpError(403, 'missing_scope', 'This action requires an administrator.')
    }
    return readerId
  }

  const profile = 'SELECT r.id, i.username, r.role FROM readers r JOIN identities i ON i.reader_id=r.id'
  app.get('/api/v1/account', request => db.prepare(profile + ' WHERE r.id=?').get(app.principal(request).readerId))
  app.get('/api/v1/admin/readers', request => {
    admin(request)
    return db.prepare(`SELECT r.id, i.username, r.role, d.reader_id IS NOT NULL AS disabled
      FROM readers r JOIN identities i ON i.reader_id=r.id LEFT JOIN disabled_readers d ON d.reader_id=r.id
      ORDER BY i.username`).all()
  })

  app.post('/api/v1/admin/readers', async (request, reply) => {
    admin(request)
    const input = setupInput.safeParse(request.body)
    if (!input.success) throw new HttpError(400, 'invalid_request', 'Check the username and password.')
    const readerId = await createLocalReader(db, input.data, 'reader', () => admin(request))
    return reply.code(201).send({ readerId })
  })

  app.post<{Params:{id:string}}>('/api/v1/admin/readers/:id', async (request, reply) => {
    admin(request)
    const { id } = request.params
    const parsed = change.safeParse(request.body)
    if (!parsed.success) throw new HttpError(400, 'invalid_request', 'Check the account details.')
    const input = parsed.data
    const hash = input.action === 'reset' ? await hashPassword(input.password) : undefined
    transaction(db, () => {
      // Recheck the session and role after asynchronous password hashing.
      if (admin(request) === id) throw new HttpError(409, 'self', 'Another administrator must manage your account.')
      const target = db.prepare(profile + ' WHERE r.id=?').get(id)
      if (!target) throw new HttpError(404, 'missing', 'Account no longer exists.')
      if (input.action === 'delete') {
        if (input.confirmation !== target.username) throw new HttpError(400, 'confirmation', 'Type the exact username.')
        // Remove non-cascading dependencies in foreign key order. All remaining rows cascade.
        for (const table of ['legacy_rows','imports','events','schedules','meanings','entries',
          'regroupings','sync_positions','orbit_settings','tombstones','saved_filters']) {
          db.prepare(`DELETE FROM ${table} WHERE reader_id=?`).run(id)
        }
        db.prepare('DELETE FROM readers WHERE id=?').run(id)
        return
      }
      if (input.action === 'enable') {
        db.prepare('DELETE FROM disabled_readers WHERE reader_id=?').run(id)
        return
      }
      if (input.action === 'disable') db.prepare('INSERT OR IGNORE INTO disabled_readers VALUES (?)').run(id)
      if (input.action === 'reset' && hash) db.prepare('UPDATE identities SET password_hash=? WHERE reader_id=?').run(hash,id)
      if (input.action === 'promote' || input.action === 'demote') {
        db.prepare('UPDATE readers SET role=? WHERE id=?').run(input.action === 'promote' ? 'admin' : 'reader',id)
      }
      db.prepare('DELETE FROM sessions WHERE reader_id=?').run(id)
      db.prepare('DELETE FROM push_devices WHERE reader_id=?').run(id)
      if (input.action === 'disable' || input.action === 'revoke' || input.action === 'reset') {
        db.prepare('DELETE FROM device_grants WHERE reader_id=?').run(id)
        db.prepare('UPDATE devices SET revoked_at=? WHERE reader_id=? AND revoked_at IS NULL').run(Date.now(),id)
      }
    })
    return reply.code(204).send()
  })
}

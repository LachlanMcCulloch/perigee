import { meaningPatch } from '@perigee/shared'
import type { FastifyInstance } from 'fastify'
import { capture, event, id, type Event } from '@perigee/shared'
import { replay } from '@perigee/scheduling'
import { z } from 'zod'
import { transaction } from './database.ts'
import { HttpError } from './identity.ts'

const entrySchema = z.strictObject({ id, lemma: z.string().min(1).max(1024) })
const meaningSchema = z.strictObject({
  id,
  entryId: id,
  definition: z.string().max(8192),
  state: meaningPatch.optional(),
  partOfSpeech: z.string().max(256).nullable(),
})
const eventSchema = z.strictObject({
  meaningId: id,
  payload: z.union([capture, event]),
})
const backupSchema = z.strictObject({
  v: z.literal(1),
  entries: z.array(entrySchema),
  meanings: z.array(meaningSchema),
  events: z.array(eventSchema),
})
const importSchema = z.strictObject({
  mode: z.enum(['preview', 'restore']),
  backup: backupSchema,
})
type Backup = z.infer<typeof backupSchema>

function unique<T>(records: readonly T[], key: (item: T) => string): boolean {
  return new Set(records.map(key)).size === records.length
}

function validReferences(backup: Backup): boolean {
  const entries = new Set(backup.entries.map(entry => entry.id))
  const meanings = new Set(backup.meanings.map(meaning => meaning.id))
  const events = new Map(backup.events.map(row => [row.payload.id, row]))
  return entries.size === backup.entries.length &&
    meanings.size === backup.meanings.length &&
    events.size === backup.events.length &&
    unique(backup.entries, entry => entry.lemma) &&
    unique(backup.meanings, meaning => JSON.stringify([meaning.entryId, meaning.definition])) &&
    backup.meanings.every(meaning => entries.has(meaning.entryId)) &&
    backup.events.every(({ meaningId, payload }) => {
      if (!meanings.has(meaningId)) return false
      if ('word' in payload) return true
      if (payload.entityId !== meaningId) return false
      if (payload.type === 'review') return true
      const target = events.get(payload.payload.eventId)
      return target?.meaningId === meaningId && 'type' in target.payload && target.payload.type === 'review'
    })
}

function csvCell(value: unknown): string {
  const text = String(value ?? '')
  // Quoting alone does not stop spreadsheet formula evaluation.
  const safe = /^[\u0000-\u0020]*[=+@-]|^[\t\r\n]/u.test(text) ? "'" + text : text
  return '"' + safe.replaceAll('"', '""') + '"'
}

export function registerPortability(app: FastifyInstance) {
  const db = app.db
  app.get('/api/v1/exports/json', async (request, reply) => {
    const { readerId } = app.principal(request)
    const backup = transaction(db, () => ({
      v: 1,
      entries: db.prepare('SELECT id,lemma FROM entries WHERE reader_id=? ORDER BY id').all(readerId),
      meanings: db.prepare(`
        SELECT m.id,m.entry_id AS entryId,m.definition,m.part_of_speech AS partOfSpeech,
          s.definition AS edited,s.tags,s.status
        FROM meanings m LEFT JOIN meaning_state s ON s.reader_id=m.reader_id AND s.meaning_id=m.id
        WHERE m.reader_id=? ORDER BY m.id`).all(readerId).map(({edited,tags,status,...row})=>
          status ? {...row,state:{definition:edited,tags:JSON.parse(String(tags)),status}} : row),
      events: db.prepare(`
        SELECT entity_id AS meaningId,payload FROM events
        WHERE reader_id=? ORDER BY server_sequence`).all(readerId)
        .map(row => ({ meaningId: row.meaningId, payload: JSON.parse(String(row.payload)) })),
    }))
    return reply.header('Content-Disposition', 'attachment; filename="perigee.json"').send(backup)
  })

  app.get('/api/v1/exports/csv', async (request, reply) => {
    const { readerId } = app.principal(request)
    const rows = db.prepare(`
      SELECT e.lemma,coalesce(s.definition,m.definition) AS definition,m.part_of_speech AS partOfSpeech FROM meanings m
      LEFT JOIN meaning_state s ON s.reader_id=m.reader_id AND s.meaning_id=m.id
      JOIN entries e ON e.reader_id=m.reader_id AND e.id=m.entry_id
      WHERE m.reader_id=? ORDER BY e.lemma,m.definition,m.id`).all(readerId)
    const lines = ['lemma,definition,part_of_speech',
      ...rows.map(row => [row.lemma, row.definition, row.partOfSpeech].map(csvCell).join(','))]
    return reply.type('text/csv; charset=utf-8')
      .header('Content-Disposition', 'attachment; filename="perigee.csv"')
      .send(lines.join('\r\n') + '\r\n')
  })

  app.post('/api/v1/imports/personal', { bodyLimit: 32 * 1024 * 1024 }, async request => {
    const { readerId } = app.principal(request)
    const parsed = importSchema.safeParse(request.body)
    if (!parsed.success || !validReferences(parsed.data.backup)) {
      throw new HttpError(400, 'invalid_backup', 'The personal backup is invalid.')
    }
    const { mode, backup } = parsed.data
    const counts = {
      entries: backup.entries.length,
      meanings: backup.meanings.length,
      events: backup.events.length,
    }

    return transaction(db, () => {
      const deleted=db.prepare("SELECT 1 FROM tombstones WHERE reader_id=? AND kind=? AND id=?")
      if(backup.meanings.some(m=>deleted.get(readerId,"meaning",m.id)) || backup.events.some(e=>deleted.get(readerId,"event",e.payload.id))) {
        throw new HttpError(409,"removed_records","This backup contains permanently removed records.")
      }
      const canRestore = !db.prepare('SELECT 1 FROM entries WHERE reader_id=? LIMIT 1').get(readerId)
      if (mode === 'preview') return { v: 1, mode, canRestore, counts }
      if (!canRestore) throw new HttpError(409, 'library_not_empty', 'Restore requires an empty library.')

      const insertEntry = db.prepare('INSERT INTO entries (reader_id,id,lemma) VALUES (?,?,?)')
      const insertMeaning = db.prepare(`
        INSERT INTO meanings (reader_id,id,entry_id,definition,part_of_speech) VALUES (?,?,?,?,?)`)
      const insertEvent = db.prepare(`
        INSERT INTO events (reader_id,event_id,entity_id,kind,occurred_at,received_at,payload)
        VALUES (?,?,?,?,?,?,?)`)
      const insertSchedule = db.prepare(`
        INSERT INTO schedules (reader_id,meaning_id,due_at,card) VALUES (?,?,?,?)`)
      for (const entry of backup.entries) insertEntry.run(readerId, entry.id, entry.lemma)
      for (const meaning of backup.meanings) {
        insertMeaning.run(readerId, meaning.id, meaning.entryId, meaning.definition, meaning.partOfSpeech)
        if (meaning.state) {
          const {definition,tags,status}=meaning.state
          db.prepare('INSERT INTO meaning_state VALUES(?,?,1,?,?,?,?)')
            .run(readerId,meaning.id,definition,JSON.stringify(tags),status,status==='trash'?Date.now():null)
        }
      }
      const history = new Map<string, Event[]>()
      const receivedAt = new Date().toISOString()
      for (const { meaningId, payload } of backup.events) {
        if ('word' in payload) {
          insertEvent.run(readerId, payload.id, meaningId, 'capture', payload.capturedAt, receivedAt, JSON.stringify(payload))
        } else {
          insertEvent.run(readerId, payload.id, meaningId, payload.type, payload.occurredAt, receivedAt, JSON.stringify(payload))
          const reviews = history.get(meaningId) ?? []
          reviews.push(payload)
          history.set(meaningId, reviews)
        }
      }
      for (const [meaningId, reviews] of history) {
        const card = replay(reviews)
        insertSchedule.run(readerId, meaningId, card?.due.toISOString() ?? null, JSON.stringify(card))
      }
      return { v: 1, mode, counts }
    })
  })
}

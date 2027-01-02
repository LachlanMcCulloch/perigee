import { randomUUID } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { id } from '@perigee/shared'
import { z } from 'zod'
import { transaction } from './database.ts'
import { HttpError } from './identity.ts'

const moveRequest = z.strictObject({
  id,
  moves: z.array(z.strictObject({ meaningId: id, fromEntryId: id })).min(1).max(100)
    .refine(moves => new Set(moves.map(move => move.meaningId)).size === moves.length),
  target: z.union([
    z.strictObject({ entryId: id }),
    z.strictObject({ lemma: z.string().trim().max(256).transform(value => value.normalize().toLowerCase())
      .pipe(z.string().min(1).max(256)) }),
  ]),
})
const undoRequest = z.strictObject({ undoId: id })

type Move = { meaningId: string; fromEntryId: string; toEntryId: string }
type Operation = { sequence: number; request: string; moves: string; undone: number }

function missing() {
  return new HttpError(404, 'not_found', 'The requested resource was not found.')
}

function conflict(message: string) {
  return new HttpError(409, 'regroup_conflict', message)
}

export function registerGrouping(app: FastifyInstance) {
  const { db } = app
  const getOperation = db.prepare('SELECT sequence, request, moves, undone FROM regroupings WHERE reader_id=? AND operation_id=?')
  const getMeaning = db.prepare('SELECT entry_id, definition FROM meanings WHERE reader_id=? AND id=?')
  const conflictingDefinition = db.prepare('SELECT 1 FROM meanings WHERE reader_id=? AND entry_id=? AND definition IS ?')
  const updateMeaning = db.prepare('UPDATE meanings SET entry_id=? WHERE reader_id=? AND id=?')

  function applyMove(readerId: string, { meaningId, fromEntryId, toEntryId }: Move) {
    const meaning = getMeaning.get(readerId, meaningId)
    if (!meaning) throw missing()
    if (meaning.entry_id !== fromEntryId || fromEntryId === toEntryId) {
      throw conflict('The meaning is no longer in the expected source entry, or the target is the source.')
    }
    if (conflictingDefinition.get(readerId, toEntryId, meaning.definition)) {
      throw conflict('The target entry already contains this definition.')
    }
    updateMeaning.run(toEntryId, readerId, meaningId)
  }

  app.post('/api/v1/entries/regroup', async request => {
    const { readerId } = app.principal(request)
    const regroup = moveRequest.safeParse(request.body)
    const undo = undoRequest.safeParse(request.body)
    if (!regroup.success && !undo.success) {
      throw new HttpError(400, 'invalid_request', 'The request fields are invalid.')
    }

    return transaction(db, () => {
      if (undo.success) {
        const { undoId } = undo.data
        const operation = getOperation.get(readerId, undoId) as Operation | undefined
        if (!operation) throw missing()
        const moves = JSON.parse(operation.moves) as Move[]
        if (!operation.undone) {
          const laterOperation = db.prepare(`
            SELECT 1 FROM regroupings AS r JOIN json_each(r.moves) AS later
            JOIN json_each(?) AS original ON later.value ->> 'meaningId' = original.value ->> 'meaningId'
            WHERE r.reader_id=? AND r.sequence>? AND r.undone=0 LIMIT 1
          `).get(operation.moves, readerId, operation.sequence)
          if (laterOperation) throw conflict('Undo subsequent regroupings of these meanings first.')
          for (const move of moves) {
            applyMove(readerId, { ...move, fromEntryId: move.toEntryId, toEntryId: move.fromEntryId })
          }
          db.prepare('UPDATE regroupings SET undone=1 WHERE reader_id=? AND operation_id=?').run(readerId, undoId)
        }
        return { id: undoId, moves, undone: true }
      }

      if (!regroup.success) throw new Error('Missing validated regroup request')
      const { id: operationId, moves: requestedMoves, target } = regroup.data
      const serialized = JSON.stringify(regroup.data)
      const previous = getOperation.get(readerId, operationId) as Operation | undefined
      if (previous) {
        if (previous.request !== serialized) throw conflict('This operation ID already belongs to another request.')
        return { id: operationId, moves: JSON.parse(previous.moves) as Move[], undone: !!previous.undone }
      }

      let toEntryId: string
      if ('entryId' in target) {
        toEntryId = target.entryId
        if (!db.prepare('SELECT 1 FROM entries WHERE reader_id=? AND id=?').get(readerId, toEntryId)) throw missing()
      } else {
        if (db.prepare('SELECT 1 FROM entries WHERE reader_id=? AND lemma=?').get(readerId, target.lemma)) {
          throw conflict('An entry already has this lemma. Select the existing entry as the target.')
        }
        toEntryId = randomUUID()
        db.prepare('INSERT INTO entries (reader_id,id,lemma) VALUES (?,?,?)').run(readerId, toEntryId, target.lemma)
      }

      const moves = requestedMoves.map(move => ({ ...move, toEntryId }))
      for (const move of moves) applyMove(readerId, move)
      db.prepare('INSERT INTO regroupings (reader_id,operation_id,request,moves) VALUES (?,?,?,?)')
        .run(readerId, operationId, serialized, JSON.stringify(moves))
      return { id: operationId, moves, undone: false }
    })
  })
}

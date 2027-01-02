import assert from 'node:assert/strict'
import test from 'node:test'
import { createApp } from '../../apps/server/index.ts'
import { registerGrouping } from '../../apps/server/grouping.ts'
import { registerLibrary } from '../../apps/server/library.ts'

test('regroup moves whole meanings atomically, preserves history, and supports owner-scoped undo', async t => {
  const bootstrapToken = 'fixture-bootstrap'
  const app = createApp({ bootstrapToken })
  registerLibrary(app)
  registerGrouping(app)
  t.after(() => app.close())

  const post = (path, payload, headers) => app.inject({
    url: '/api/v1/' + path, method: 'POST', payload, headers,
  })
  const password = 'synthetic test password'
  const setup = await post('setup', { bootstrapToken, username: 'first', password })
  const owner = { cookie: setup.headers['set-cookie'].split(';')[0] }
  const second = await post('admin/readers', { username: 'second', password }, owner)
  assert.equal(second.statusCode, 201)
  const login = await post('sessions', { username: 'second', password })
  const other = { cookie: login.headers['set-cookie'].split(';')[0] }

  const capture = (id, word, definition) => ({
    v: 1, id, source: 'manual', word, definition, capturedAt: '2026-01-01T00:00:00Z',
    context: { before: 'synthetic before', after: 'synthetic after' },
  })
  const captures = await post('captures', { v: 1, items: [
    capture('capture-1', 'first-word', 'meaning A'),
    capture('capture-2', 'first-word', 'meaning A'),
    capture('capture-3', 'first-word', 'meaning B'),
    capture('capture-4', 'second-word', 'meaning B'),
  ] }, owner)
  assert.deepEqual(captures.json().items.map(item => item.status), Array(4).fill('accepted'))
  await post('captures', { v: 1, items: [capture('foreign', 'foreign-entry', 'private sense')] }, other)
  const locate = (lemma, definition) => app.db.prepare(`
    SELECT m.id AS meaningId, m.entry_id AS fromEntryId
    FROM meanings m JOIN entries e ON e.id=m.entry_id AND e.reader_id=m.reader_id
    WHERE e.lemma=? AND m.definition=?
  `).get(lemma, definition)
  const a = locate('first-word', 'meaning A')
  const b = locate('first-word', 'meaning B')
  const destination = { entryId: locate('second-word', 'meaning B').fromEntryId }
  const foreign = { entryId: locate('foreign-entry', 'private sense').fromEntryId }
  const review = {
    v: 1, id: 'review-a', type: 'review', entityId: a.meaningId,
    occurredAt: '2026-01-01T12:00:00Z', baseRevision: 0,
    payload: { rating: 'good', mode: 'scheduled', schedulerVersion: '5.2.3' },
  }
  const push = await post('sync/push', { v: 1, items: [review] }, owner)
  assert.equal(push.json().items[0].status, 'accepted')
  const snapshot = () => ({
    events: app.db.prepare('SELECT * FROM events ORDER BY server_sequence').all(),
    schedules: app.db.prepare('SELECT * FROM schedules ORDER BY meaning_id').all(),
  })
  const baseline = snapshot()
  assert.equal(baseline.events.filter(row => row.entity_id === a.meaningId && row.kind === 'capture').length, 2)

  const regroup = (body, headers = owner) => post('entries/regroup', body, headers)
  assert.equal((await regroup({ id: 'missing', moves: [a], target: foreign })).statusCode, 404)
  assert.equal((await regroup({ id: 'foreign', moves: [a], target: { lemma: 'no-access' } }, other)).statusCode, 404)
  assert.equal((await regroup({ id: 'collision', moves: [a, b], target: destination })).statusCode, 409)
  assert.deepEqual(locate('first-word', 'meaning A'), a)

  const split = { id: 'split', moves: [a], target: { lemma: '  Split word  ' } }
  const splitResponse = await regroup(split)
  assert.equal(splitResponse.statusCode, 200, splitResponse.body)
  assert.deepEqual((await regroup(split)).json(), splitResponse.json())
  const moved = locate('split word', 'meaning A')
  assert.equal(moved.meaningId, a.meaningId)
  assert.equal((await regroup({ undoId: 'split' }, other)).statusCode, 404)

  assert.equal((await regroup({ id: 'merge', moves: [moved], target: destination })).statusCode, 200)
  assert.equal(locate('second-word', 'meaning A').meaningId, a.meaningId)
  assert.equal((await regroup({ undoId: 'split' })).statusCode, 409)
  assert.equal((await regroup({ undoId: 'merge' })).json().undone, true)
  assert.deepEqual(locate('split word', 'meaning A'), moved)
  const undo = await regroup({ undoId: 'split' })
  assert.equal(undo.statusCode, 200, undo.body)
  assert.equal(undo.json().undone, true)
  assert.deepEqual((await regroup({ undoId: 'split' })).json(), undo.json())
  assert.equal((await regroup(split)).json().undone, true)
  assert.deepEqual(locate('first-word', 'meaning A'), a)
  assert.deepEqual(snapshot(), baseline)
})

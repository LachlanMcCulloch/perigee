import assert from 'node:assert/strict'
import test from 'node:test'
import { createApp } from '../../apps/server/index.ts'
import { registerLibrary } from '../../apps/server/library.ts'
import { registerPortability } from '../../apps/server/portability.ts'

test('personal exports isolate readers and restore validated histories with replay', async t => {
  const bootstrapToken = 'synthetic-bootstrap'
  const app = createApp({ bootstrapToken })
  registerLibrary(app)
  registerPortability(app)
  t.after(() => app.close())
  const post = (path, payload, headers) =>
    app.inject({ url: '/api/v1/' + path, method: 'POST', payload, headers })
  const get = (path, headers) => app.inject({ url: '/api/v1/' + path, headers })
  const password = 'synthetic fixture password'
  const setup = await post('setup', { bootstrapToken, username: 'source', password })
  const owner = { cookie: setup.headers['set-cookie'].split(';')[0] }
  await post('admin/readers', { username: 'destination', password }, owner)
  const login = await post('sessions', { username: 'destination', password })
  const recipient = { cookie: login.headers['set-cookie'].split(';')[0] }
  const capture = {
    v: 1, id: 'capture', source: 'manual', word: '=fixture',
    definition: '+a "quoted" definition', capturedAt: '2026-01-01T00:00:00Z',
  }
  const captureResult = await post('captures', { v: 1, items: [capture] }, owner)
  assert.equal(captureResult.json().items[0].status, 'accepted')
  const { id: entityId } = (await get('entries', owner)).json().items[0]
  const review = {
    v: 1, id: 'review', type: 'review', entityId, baseRevision: 0,
    occurredAt: '2026-01-01T00:01:00Z',
    payload: { rating: 'good', mode: 'scheduled', schedulerVersion: '5.2.3' },
  }
  const missed = { ...review, id: 'missed', payload: { ...review.payload, rating: 'again' } }
  const undo = {
    v: 1, id: 'undo', type: 'undo', entityId, baseRevision: 0,
    occurredAt: '2026-01-01T00:02:00Z', payload: { eventId: missed.id },
  }
  const events = await post('sync/push', { v: 1, items: [review, missed, undo] }, owner)
  assert.deepEqual(events.json().items.map(item => item.status), ['accepted', 'accepted', 'accepted'])
  const patch={definition:capture.definition,tags:["fixture"],status:"known"}
  await post("meanings/edit",{v:1,id:"edit",entityId,baseRevision:0,patch},owner)
  const source = await get('exports/json', owner)
  assert.equal(source.statusCode, 200)
  assert.match(source.headers['content-disposition'], /attachment/)
  const backup = source.json()
  assert.deepEqual(backup.meanings[0].state,patch)
  const csv = await get('exports/csv', owner)
  assert.match(csv.headers['content-type'], /^text\/csv/)
  assert.ok(csv.body.includes(`"'=fixture","'+a ""quoted"" definition",""`))
  assert.deepEqual((await get('exports/json', recipient)).json(),
    { v: 1, entries: [], meanings: [], events: [] })
  assert.equal((await get('exports/json')).statusCode, 401)
  const enroll = await post('devices', { name: 'Fixture device' }, owner)
  const exchange = await post('devices/exchange', { grant: enroll.json().grant })
  const device = { authorization: 'Bearer ' + exchange.json().token }
  assert.equal((await get('exports/json', device)).statusCode, 403)

  const importBackup = (mode, data = backup, session = recipient) =>
    post('imports/personal', { mode, backup: data }, session)
  const preview = await importBackup('preview')
  assert.deepEqual(preview.json(), {
    v: 1, mode: 'preview', canRestore: true, counts: { entries: 1, meanings: 1, events: 4 },
  })
  assert.deepEqual((await get('entries', recipient)).json().items, [])
  const invalid = [
    { ...backup, v: 2 },
    { ...backup, readerId: 'someone' },
    { ...backup, meanings: [{ ...backup.meanings[0], entryId: 'missing' }] },
    { ...backup, events: [...backup.events, backup.events[0]] },
    {
      ...backup,
      events: backup.events.map(row => row.payload.id === undo.id
        ? { ...row, payload: { ...undo, payload: { eventId: capture.id } } }
        : row),
    },
  ]
  for (const data of invalid) assert.equal((await importBackup('restore', data)).statusCode, 400)
  assert.deepEqual((await get('entries', recipient)).json().items, [])
  assert.equal((await importBackup('restore', backup, device)).statusCode, 403)
  const restored = await importBackup('restore')
  assert.equal(restored.statusCode, 200, restored.body)
  assert.deepEqual((await get('exports/json', recipient)).json(), backup)
  const restoredItem = (await get('entries', recipient)).json().items[0]
  assert.equal(restoredItem.dueAt, (await get('entries', owner)).json().items[0].dueAt)
  assert.ok(restoredItem.dueAt)
  assert.equal((await importBackup('preview')).json().canRestore, false)
  assert.equal((await importBackup('restore')).statusCode, 409)
})

import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { recordBackupFailure, registerAlerts, runAlerts } from '../../apps/server/alerts.ts'
import { createApp } from '../../apps/server/index.ts'
import { record } from '../../apps/server/library.ts'
import { items } from '../contracts/fixtures.mjs'

const bootstrapToken = 'synthetic-alert-bootstrap'
const password = 'synthetic alert password'
const path = '/api/v1/notification-preferences'
const instant = value => new Date(value)
const cookie = response => ({ cookie: response.headers['set-cookie'].split(';')[0] })
const adminPreferences = {
  channels: ['ntfy'], timezone: 'America/New_York', deliveryTime: '22:30',
  quietHours: { start: '22:00', end: '07:00' }, outstandingReviews: true,
  missedGoal: false, backupFailure: true,
}

function start(databasePath) {
  const app = createApp({ databasePath, bootstrapToken })
  registerAlerts(app)
  return app
}

async function setup(app) {
  const admin = await app.inject({ method: 'POST', url: '/api/v1/setup', payload: {
    username: 'admin', password, bootstrapToken, timezone: 'America/New_York',
  } })
  assert.equal(admin.statusCode, 201)
  const reader = { username: 'reader', password, timezone: 'UTC' }
  const created = await app.inject({ method: 'POST', url: '/api/v1/admin/readers', headers: cookie(admin), payload: reader })
  assert.equal(created.statusCode, 201)
  const login = await app.inject({ method: 'POST', url: '/api/v1/sessions', payload: { username: reader.username, password } })
  assert.equal(login.statusCode, 201)
  return { admin: cookie(admin), reader: cookie(login), adminId: admin.json().readerId, readerId: created.json().readerId }
}

async function save(app, headers, payload) {
  return app.inject({ method: 'PUT', url: path, headers, payload })
}

function capture(db, owner, capturedAt = '2026-03-07T10:00:00Z') {
  assert.equal(record(db, owner, null, { ...items[0], capturedAt }), 'accepted')
}

test('notification preferences are opt-in, validated, and owner-scoped', async t => {
  const app = start()
  t.after(() => app.close())
  const { admin, reader, adminId } = await setup(app)
  assert.equal((await app.inject({ url: path })).statusCode, 401)
  assert.deepEqual((await app.inject({ url: path, headers: admin })).json(), {
    ...adminPreferences, channels: [], deliveryTime: '18:00', quietHours: null,
  })
  assert.equal((await save(app, reader, adminPreferences)).statusCode, 400)
  assert.equal((await save(app, admin, { ...adminPreferences, channels: ['ntfy', 'ntfy'] })).statusCode, 400)
  assert.equal((await save(app, admin, { ...adminPreferences, timezone: 'Invalid/Zone' })).statusCode, 400)
  assert.equal((await save(app, admin, { ...adminPreferences, deliveryTime: '24:00' })).statusCode, 400)
  assert.equal((await save(app, admin, { ...adminPreferences, quietHours: { start: '00:00', end: '00:00' } })).statusCode, 400)
  assert.equal((await save(app, admin, adminPreferences)).statusCode, 200)
  assert.deepEqual((await app.inject({ url: path, headers: admin })).json(), adminPreferences)
  assert.deepEqual((await app.inject({ url: path, headers: reader })).json(), {
    ...adminPreferences, channels: [], timezone: 'UTC', deliveryTime: '18:00', quietHours: null, backupFailure: false,
  })
  assert.equal((await app.inject({ url: path, headers: { ...reader, 'x-perigee-reader': adminId } })).statusCode, 403)
})

test('night quiet hours defer daily reminders, ignore ineligible meanings, and deduplicate each channel', async t => {
  const app = start()
  t.after(() => app.close())
  const { admin, reader, adminId, readerId } = await setup(app)
  capture(app.db, adminId)
  capture(app.db, readerId)
  const delivered = []
  const transport = async alert => delivered.push(alert)
  await runAlerts(app.db, transport, instant('2026-03-08T00:00:00Z'))
  assert.equal(delivered.length, 0)

  assert.equal((await save(app, admin, { ...adminPreferences, channels: ['ntfy', 'smtp'] })).statusCode, 200)
  assert.equal((await save(app, reader, {
    ...adminPreferences, channels: ['smtp'], timezone: 'UTC', quietHours: null, deliveryTime: '10:00',
    outstandingReviews: false, missedGoal: true, backupFailure: false,
  })).statusCode, 200)
  app.db.prepare(`INSERT INTO meaning_state(reader_id,meaning_id,revision,definition,tags,status)
    SELECT reader_id,id,1,definition,'[]','suspended' FROM meanings WHERE reader_id=?`).run(readerId)

  await runAlerts(app.db, transport, instant('2026-03-08T06:59:00Z'))
  await runAlerts(app.db, transport, instant('2026-03-08T10:59:00Z'))
  assert.equal(delivered.length, 0)
  const sevenAfterSpringForward = instant('2026-03-08T11:00:00Z')
  await runAlerts(app.db, transport, sevenAfterSpringForward)
  await runAlerts(app.db, transport, new Date(+sevenAfterSpringForward + 60_000))
  assert.deepEqual(delivered.map(({ readerId, channel, kind }) => ({ readerId, channel, kind })), [
    { readerId: adminId, channel: 'ntfy', kind: 'outstandingReviews' },
    { readerId: adminId, channel: 'smtp', kind: 'outstandingReviews' },
  ])
  app.db.prepare("UPDATE meaning_state SET status='active' WHERE reader_id=?").run(readerId)
  await runAlerts(app.db, transport, new Date(+sevenAfterSpringForward + 120_000))
  assert.equal(delivered.length, 3)
  assert.equal(delivered[2].readerId, readerId)
  assert.equal(delivered[2].kind, 'missedGoal')
})

test('backup failure delivery respects role and quiet hours and retries across a restart', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'perigee-alerts-'))
  const databasePath = join(dir, 'synthetic.sqlite')
  let app = start(databasePath)
  t.after(async () => { await app.close(); rmSync(dir, { recursive: true, force: true }) })
  const { admin, reader, adminId } = await setup(app)
  const failureTime = instant('2026-01-01T04:00:00Z')
  recordBackupFailure(app.db, 'before-opt-in', failureTime)
  assert.equal((await save(app, admin, adminPreferences)).statusCode, 200)
  assert.equal((await save(app, reader, { ...adminPreferences, backupFailure: false })).statusCode, 200)
  recordBackupFailure(app.db, 'synthetic-job-1', failureTime)
  recordBackupFailure(app.db, 'synthetic-job-1', failureTime)
  const attempts = []
  const failed = async alert => { attempts.push(alert); throw new Error('synthetic temporary failure') }
  await runAlerts(app.db, failed, failureTime)
  assert.equal(attempts.length, 0)
  const startOfDelivery = instant('2026-01-01T12:00:00Z')
  await Promise.all([runAlerts(app.db, failed, startOfDelivery), runAlerts(app.db, failed, startOfDelivery)])
  assert.equal(attempts.length, 1)
  await app.close()
  app = start(databasePath)
  const success = async alert => attempts.push(alert)
  await runAlerts(app.db, success, new Date(+startOfDelivery + 59_000))
  assert.equal(attempts.length, 1)
  await runAlerts(app.db, success, new Date(+startOfDelivery + 60_000))
  await runAlerts(app.db, success, new Date(+startOfDelivery + 3_600_000))
  assert.equal(attempts.length, 2)
  assert.deepEqual(attempts[0], attempts[1])
  assert.equal(attempts[1].readerId, adminId)
  assert.equal(attempts[1].kind, 'backupFailure')
  assert.doesNotMatch(JSON.stringify(attempts[1]), /synthetic-job-1/)
})

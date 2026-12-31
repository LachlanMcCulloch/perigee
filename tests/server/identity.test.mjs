import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createApp } from '../../apps/server/index.ts'
import { migrate } from '../../apps/server/database.ts'

const bootstrapToken = 'synthetic-bootstrap-token'
const owner = { username: 'owner', password: 'synthetic-owner-pass', timezone: 'America/New_York' }
const second = { username: 'reader', password: 'synthetic-reader-pass', timezone: 'Pacific/Auckland' }
const cookieHeader = response => ({ cookie: response.cookies[0].name + '=' + response.cookies[0].value })
const deviceHeader = token => ({ authorization: 'Bearer ' + token })

function request(app, method, route, payload, headers) {
  return app.inject({ method, url: '/api/v1' + route, payload, headers })
}

test('setup is protected, transactional and single use across restarts', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'perigee-identity-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const options = { databasePath: join(directory, 'perigee.sqlite'), bootstrapToken }
  const app = createApp(options)
  try {
    assert.equal((await request(app, 'POST', '/setup', { ...owner, bootstrapToken: 'wrong' })).statusCode, 403)
    assert.equal((await request(app, 'POST', '/setup', { ...owner, bootstrapToken, role: 'admin' })).statusCode, 400)
    assert.equal((await request(app, 'POST', '/setup', { ...owner, bootstrapToken }, { origin: 'https://other.example' })).statusCode, 403)
    const attempts = await Promise.all([
      request(app, 'POST', '/setup', { ...owner, bootstrapToken }),
      request(app, 'POST', '/setup', { ...second, bootstrapToken }),
    ])
    assert.deepEqual(attempts.map(result => result.statusCode).sort(), [201, 409])
    const created = attempts.find(result => result.statusCode === 201)
    assert.equal((await request(app, 'GET', '/session')).statusCode, 401)
    const session = await request(app, 'GET', '/session', undefined, cookieHeader(created))
    assert.deepEqual(session.json(), { readerId: created.json().readerId })
    assert.equal(session.headers['cache-control'], 'no-store')
    assert.match(created.headers['set-cookie'], /Secure/)
    assert.match(created.headers['set-cookie'], /HttpOnly/)
    assert.match(created.headers['set-cookie'], /SameSite=Strict/)
    assert.equal(app.db.prepare('SELECT count(*) AS count FROM readers').get().count, 1)
    await app.close()
    const restarted = createApp(options)
    t.after(() => restarted.close())
    assert.equal((await request(restarted, 'POST', '/setup', { ...owner, bootstrapToken })).statusCode, 409)
    assert.equal((await request(restarted, 'POST', '/logout', undefined, cookieHeader(created))).statusCode, 204)
    assert.equal((await request(restarted, 'GET', '/session', undefined, cookieHeader(created))).statusCode, 401)
    assert.equal((await request(restarted, 'POST', '/logout', undefined, cookieHeader(created))).statusCode, 401)
  } finally {
    await app.close()
  }
})

test('second owner cannot revoke the first owner’s device or create accounts', async t => {
  const app = createApp({ bootstrapToken })
  t.after(() => app.close())
  app.get('/api/v1/probe', req => app.principal(req, 'capture'))
  app.get('/api/v1/session-probe', req => app.principal(req))
  const created = await request(app, 'POST', '/setup', { ...owner, bootstrapToken })
  const firstHeaders = cookieHeader(created)
  const account = await request(app, 'POST', '/admin/readers', second, firstHeaders)
  assert.equal(account.statusCode, 201)
  assert.equal((await request(app, 'POST', '/admin/readers', second, firstHeaders)).statusCode, 409)
  assert.equal((await request(app, 'POST', '/sessions', { username: second.username, password: 'invalid' })).statusCode, 401)
  const login = await request(app, 'POST', '/sessions', { username: second.username, password: second.password })
  assert.equal(login.json().readerId, account.json().readerId)
  const secondHeaders = cookieHeader(login)
  assert.equal((await request(app, 'POST', '/admin/readers', owner, secondHeaders)).statusCode, 403)
  const issued = await request(app, 'POST', '/devices', { name: 'Synthetic device' }, firstHeaders)
  assert.equal(issued.statusCode, 201)
  const { deviceId, grant } = issued.json()
  const path = '/devices/' + deviceId
  assert.equal((await request(app, 'DELETE', path, undefined, secondHeaders)).statusCode, 404)
  const exchanges = await Promise.all([
    request(app, 'POST', '/devices/exchange', { grant }),
    request(app, 'POST', '/devices/exchange', { grant }),
  ])
  assert.deepEqual(exchanges.map(result => result.statusCode).sort(), [201, 401])
  const { token } = exchanges.find(result => result.statusCode === 201).json()
  const authenticated = deviceHeader(token)
  const principal = await request(app, 'GET', '/probe', undefined, authenticated)
  assert.deepEqual(principal.json(), { kind: 'device', id: deviceId, readerId: created.json().readerId })
  assert.equal((await request(app, 'GET', '/session-probe', undefined, authenticated)).statusCode, 403)
  assert.equal((await request(app, 'DELETE', path, undefined, firstHeaders)).statusCode, 204)
  assert.equal((await request(app, 'GET', '/probe', undefined, authenticated)).statusCode, 401)
  const pending = (await request(app, 'POST', '/devices', { name: 'Unpaired device' }, secondHeaders)).json()
  assert.equal((await request(app, 'DELETE', '/devices/' + pending.deviceId, undefined, secondHeaders)).statusCode, 204)
  assert.equal((await request(app, 'POST', '/devices/exchange', { grant: pending.grant })).statusCode, 401)
})

test('initial migration is atomic and enforces composite foreign keys', () => {
  const db = new DatabaseSync(':memory:')
  try {
    db.exec('CREATE TABLE identities (sentinel INTEGER)')
    assert.throws(() => migrate(db), /already exists/)
    assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name IN ('readers', '__drizzle_migrations')").all().length, 0)
    db.exec('DROP TABLE identities')
    migrate(db)
    migrate(db)
    assert.equal(db.prepare('SELECT count(*) AS count FROM __drizzle_migrations WHERE created_at = 1767225600000').get().count, 1)
    db.exec("INSERT INTO readers (id, role, timezone) VALUES ('first', 'reader', 'UTC'), ('second', 'reader', 'UTC')")
    db.exec("INSERT INTO devices (reader_id, id, name) VALUES ('first', 'device', 'Synthetic device')")
    assert.throws(() => db.exec("INSERT INTO device_grants VALUES ('second', 'device', 'hash', 0)"), /FOREIGN KEY/)
  } finally {
    db.close()
  }
})

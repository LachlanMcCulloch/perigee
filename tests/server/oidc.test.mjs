import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import test from 'node:test'
import { createApp } from '../../apps/server/index.ts'

const clientId = 'synthetic-client'
const clientSecret = 'synthetic-client-secret'
const bootstrapToken = 'synthetic-bootstrap-token'
const callback = '/api/v1/oidc/callback'
const redirectUri = 'http://127.0.0.1:3000' + callback

async function provider(t) {
  const keys = await generateKeyPair('RS256')
  const otherKeys = await generateKeyPair('RS256')
  const publicJwk = { ...await exportJWK(keys.publicKey), kid: 'synthetic-key', alg: 'RS256', use: 'sig' }
  const codes = new Map()
  let issuer
  let exchanges = 0
  const server = createServer(async (request, response) => {
    response.setHeader('content-type', 'application/json')
    if (request.url === '/.well-known/openid-configuration') {
      response.end(JSON.stringify({
        issuer,
        authorization_endpoint: issuer + '/authorize',
        token_endpoint: issuer + '/token',
        jwks_uri: issuer + '/jwks',
        id_token_signing_alg_values_supported: ['RS256'],
        code_challenge_methods_supported: ['S256'],
      }))
    } else if (request.url === '/jwks') {
      response.end(JSON.stringify({ keys: [publicJwk] }))
    } else if (request.url === '/token') {
      exchanges += 1
      let body = ''
      for await (const part of request) body += part
      const params = new URLSearchParams(body)
      const issued = codes.get(params.get('code'))
      codes.delete(params.get('code'))
      const challenge = createHash('sha256').update(params.get('code_verifier') ?? '').digest('base64url')
      const basicAuth = /^Basic (.+)$/.exec(request.headers.authorization ?? '')
      const [username, password] = basicAuth
        ? Buffer.from(basicAuth[1], 'base64').toString().split(':').map(decodeURIComponent)
        : []
      if (!issued || issued.challenge !== challenge || params.get('redirect_uri') !== redirectUri ||
          username !== clientId || password !== clientSecret) {
        response.statusCode = 400
        response.end(JSON.stringify({ error: 'invalid_grant' }))
        return
      }
      const idToken = await new SignJWT({ nonce: issued.nonce, email: 'owner@example.test', email_verified: true })
        .setProtectedHeader({ alg: 'RS256', kid: publicJwk.kid })
        .setIssuer(issuer).setSubject(issued.subject).setAudience(clientId)
        .setIssuedAt().setExpirationTime('5m')
        .sign(issued.invalidSignature ? otherKeys.privateKey : keys.privateKey)
      response.end(JSON.stringify({ access_token: 'synthetic-access', token_type: 'Bearer', id_token: idToken }))
    } else {
      response.statusCode = 404
      response.end('{}')
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())))
  issuer = 'http://127.0.0.1:' + server.address().port
  return {
    issuer,
    codes,
    exchanges: () => exchanges,
  }
}

function namedCookie(response, name) {
  const cookie = response.cookies.find(cookie => cookie.name === name)
  assert.ok(cookie, 'expected cookie ' + name)
  return cookie.name + '=' + cookie.value
}

test('OIDC verifies one-time browser state, PKCE and provider signature before signing in a linked reader', async t => {
  const op = await provider(t)
  const app = createApp({
    bootstrapToken,
    secureCookies: false,
    oidc: { issuer: op.issuer, clientId, clientSecret, redirectUri, allowInsecureHttp: true },
  })
  t.after(() => app.close())
  app.get('/api/v1/probe', req => app.principal(req))
  const setup = await app.inject({
    method: 'POST', url: '/api/v1/setup',
    payload: { username: 'owner@example.test', password: 'synthetic-owner-password', bootstrapToken },
  })
  assert.equal(setup.statusCode, 201)
  const cookie = namedCookie(setup, 'perigee_session')
  const readerId = setup.json().readerId
  const link = { method: 'POST', url: '/api/v1/admin/oidc-links', payload: { subject: 'matched', readerId } }
  assert.equal((await app.inject(link)).statusCode, 401)
  assert.equal((await app.inject({ ...link, headers: { cookie } })).statusCode, 204)
  assert.equal((await app.inject({ ...link, headers: { cookie } })).statusCode, 409)

  async function begin(code, subject, invalidSignature = false) {
    const response = await app.inject('/api/v1/oidc/start')
    assert.equal(response.statusCode, 302)
    const authorization = new URL(response.headers.location)
    assert.equal(authorization.origin, op.issuer)
    assert.equal(authorization.pathname, '/authorize')
    assert.equal(authorization.searchParams.get('redirect_uri'), redirectUri)
    assert.equal(authorization.searchParams.get('code_challenge_method'), 'S256')
    const state = authorization.searchParams.get('state')
    op.codes.set(code, {
      subject, invalidSignature,
      nonce: authorization.searchParams.get('nonce'),
      challenge: authorization.searchParams.get('code_challenge'),
    })
    return {
      url: callback + '?' + new URLSearchParams({ code, state }),
      headers: { cookie: namedCookie(response, 'perigee_oidc_flow') },
    }
  }

  const first = await begin('first-code', 'matched')
  const wrongState = await app.inject({ ...first, url: callback + '?code=first-code&state=wrong' })
  assert.equal(wrongState.statusCode, 400)
  assert.equal(wrongState.json().code, 'invalid_oidc_state')
  assert.equal((await app.inject(first.url)).statusCode, 400)
  assert.equal(op.exchanges(), 0)
  const authenticated = await app.inject(first)
  assert.equal(authenticated.statusCode, 303)
  assert.equal(authenticated.headers.location, '/')
  const probe = await app.inject({ url: '/api/v1/probe', headers: { cookie: namedCookie(authenticated, 'perigee_session') } })
  assert.equal(probe.json().readerId, readerId)
  assert.equal((await app.inject(first)).statusCode, 400)
  assert.equal(op.exchanges(), 1)

  const signature = await app.inject(await begin('bad-signature', 'matched', true))
  assert.equal(signature.statusCode, 401)
  const unlinked = await app.inject(await begin('unlinked-code', 'unlinked'))
  assert.equal(unlinked.statusCode, 403)
  assert.equal(unlinked.json().code, 'oidc_identity_unlinked')
  assert.equal(app.db.prepare('SELECT count(*) AS count FROM readers').get().count, 1)
  assert.equal(app.db.prepare('SELECT count(*) AS count FROM sessions').get().count, 2)
})

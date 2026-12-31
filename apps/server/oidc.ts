import type { FastifyInstance, FastifyReply } from 'fastify'
import * as oidc from 'openid-client'
import { z } from 'zod'
import { id } from '@perigee/shared'
import { HttpError, token } from './identity.ts'

export type OidcOptions = {
  issuer: string
  clientId: string
  clientSecret: string
  redirectUri: string
  allowInsecureHttp?: boolean
}

const callbackPath = '/api/v1/oidc/callback'
const flowCookie = 'perigee_oidc_flow'
const flowLifetime = 5 * 60
const flowLimit = 1024
const linkInput = z.strictObject({ readerId: id, subject: z.string().min(1).max(255) })
type Flow = { state: string, nonce: string, verifier: string, expiresAt: number }

function isLoopback(url: URL) {
  return ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
}

function validateUrl(url: URL, local: boolean) {
  if (url.username || url.password || url.search || url.hash ||
      (url.protocol !== 'https:' && !(local && url.protocol === 'http:' && isLoopback(url)))) {
    throw new Error('OIDC requires an HTTPS URL without credentials, search or fragments.')
  }
}

export function registerOidc(
  app: FastifyInstance,
  options: OidcOptions,
  secureCookies: boolean,
  issueSession: (reply: FastifyReply, readerId: string) => void,
) {
  const issuer = new URL(options.issuer)
  const redirectUri = new URL(options.redirectUri)
  const local = options.allowInsecureHttp === true
  validateUrl(issuer, local)
  validateUrl(redirectUri, local)
  if (local && (!isLoopback(issuer) || !isLoopback(redirectUri))) {
    throw new Error('Insecure OIDC development configuration requires loopback URLs.')
  }
  if (redirectUri.pathname !== callbackPath || !options.clientId || !options.clientSecret) {
    throw new Error('OIDC requires the configured callback path, client ID and client secret.')
  }

  const flows = new Map<string, Flow>()
  const flowOptions = { path: callbackPath, secure: secureCookies, httpOnly: true, sameSite: 'lax' as const }
  app.addHook('onClose', async () => flows.clear())

  let discovery: Promise<oidc.Configuration> | undefined
  function configuration() {
    discovery ??= oidc.discovery(issuer, options.clientId, {
      client_secret: options.clientSecret,
      id_token_signed_response_alg: 'RS256',
    }, oidc.ClientSecretBasic(), {
      timeout: 10,
      execute: local
        ? [oidc.allowInsecureRequests, oidc.enableNonRepudiationChecks]
        : [oidc.enableNonRepudiationChecks],
      [oidc.customFetch]: (url, request) => {
        const target = new URL(url)
        if (target.protocol !== 'https:' && !(local && target.protocol === 'http:' && isLoopback(target))) {
          throw new Error('OIDC provider endpoint requires HTTPS.')
        }
        const body = request.body instanceof Uint8Array ? Uint8Array.from(request.body) : request.body
        return fetch(url, { ...request, body })
      },
    }).catch(() => {
      discovery = undefined
      throw new HttpError(503, 'oidc_unavailable', 'Single sign-on is temporarily unavailable.')
    })
    return discovery
  }

  app.get('/api/v1/oidc/start', async (_request, reply) => {
    const config = await configuration()
    const now = Date.now()
    for (const [key, flow] of flows) {
      if (flow.expiresAt <= now) flows.delete(key)
    }
    if (flows.size >= flowLimit) {
      reply.header('Retry-After', flowLifetime)
      throw new HttpError(429, 'oidc_busy', 'Try single sign-on again in a few minutes.')
    }
    const flowId = token()
    const state = oidc.randomState()
    const nonce = oidc.randomNonce()
    const verifier = oidc.randomPKCECodeVerifier()
    flows.set(flowId, { state, nonce, verifier, expiresAt: now + flowLifetime * 1000 })
    const authorizationUrl = oidc.buildAuthorizationUrl(config, {
      redirect_uri: redirectUri.href,
      scope: 'openid',
      code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
      code_challenge_method: 'S256',
      state,
      nonce,
    })
    return reply.setCookie(flowCookie, flowId, { ...flowOptions, maxAge: flowLifetime })
      .redirect(authorizationUrl.href)
  })

  app.get(callbackPath, async (request, reply) => {
    const flowId = request.cookies[flowCookie]
    const flow = flowId && flows.get(flowId)
    const currentUrl = new URL(redirectUri)
    currentUrl.search = request.url.slice(callbackPath.length)
    if (!flowId || !flow || flow.expiresAt <= Date.now() || currentUrl.searchParams.get('state') !== flow.state) {
      throw new HttpError(400, 'invalid_oidc_state', 'Restart single sign-on and try again.')
    }
    flows.delete(flowId)
    reply.clearCookie(flowCookie, flowOptions)
    const config = await configuration()
    let claims
    try {
      const tokens = await oidc.authorizationCodeGrant(config, currentUrl, {
        expectedState: flow.state,
        expectedNonce: flow.nonce,
        pkceCodeVerifier: flow.verifier,
      })
      claims = tokens.claims()
    } catch {
      throw new HttpError(401, 'invalid_oidc_response', 'The sign-in response could not be verified.')
    }
    const linked = claims && app.db.prepare('SELECT reader_id FROM oidc_identities WHERE issuer = ? AND subject = ?')
      .get(claims.iss, claims.sub)
    if (typeof linked?.reader_id !== 'string') {
      throw new HttpError(403, 'oidc_identity_unlinked', 'This single sign-on identity has not been linked.')
    }
    issueSession(reply, linked.reader_id)
    return reply.redirect('/', 303)
  })

  app.post('/api/v1/admin/oidc-links', async (request, reply) => {
    const { readerId } = app.principal(request)
    if (app.db.prepare('SELECT role FROM readers WHERE id = ?').get(readerId)?.role !== 'admin') {
      throw new HttpError(403, 'missing_scope', 'This action requires an administrator.')
    }
    const input = linkInput.safeParse(request.body)
    if (!input.success) throw new HttpError(400, 'invalid_request', 'The request fields are invalid.')
    const { readerId: targetReader, subject } = input.data
    if (!app.db.prepare('SELECT 1 FROM readers WHERE id = ?').get(targetReader)) {
      throw new HttpError(404, 'not_found', 'The reader was not found.')
    }
    const config = await configuration()
    const result = app.db.prepare(`INSERT INTO oidc_identities (issuer, subject, reader_id)
      VALUES (?, ?, ?) ON CONFLICT(issuer, subject) DO NOTHING`)
      .run(config.serverMetadata().issuer, subject, targetReader)
    if (!result.changes) throw new HttpError(409, 'oidc_identity_already_linked', 'This identity is already linked.')
    return reply.code(204).send()
  })
}

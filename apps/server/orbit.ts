import { z } from 'zod'

export interface OrbitConfig {
  /** Trusted BookOrbit origin configured by the deployment. */
  origin: string
  libraryId: number
  /** Use a read-only BookOrbit API key scoped upstream to this library. */
  apiKey: string
}

export interface LocalOrbitBook {
  title: string
  author?: string
  externalId?: string
}

export interface OrbitBook {
  id: number
  title: string | null
  authors: readonly string[]
  isbn13: string | null
  hasCover: boolean
  pageCount: number | null
  readingProgress: number | null
  deepLink: string
}

export type OrbitMatch =
  | { status: 'unmatched' }
  | { status: 'ambiguous'; candidates: readonly OrbitBook[] }
  | { status: 'matched'; book: OrbitBook; by: 'identifier' | 'title-author' | 'title' | 'confirmation' }

export interface OrbitCover {
  contentType: string
  bytes: Uint8Array
}

export interface OrbitLibrary {
  readonly count: number
  match(local: LocalOrbitBook, confirmedBookId?: number): OrbitMatch
  cover(bookId: number): Promise<OrbitCover | null>
}

const positiveId = z.int().positive()
const configSchema = z.object({
  origin: z.url(),
  libraryId: positiveId,
  apiKey: z.string().min(1).max(512).regex(/^[!-~]+$/)
})
const pageSize = 200
const maxPages = 100
const pageSchema = z.object({
  items: z.array(z.object({
    id: positiveId,
    libraryId: positiveId.optional(),
    title: z.string().nullable(),
    authors: z.array(z.string()),
    isbn13: z.string().nullable(),
    hasCover: z.boolean(),
    pageCount: z.int().nonnegative().nullable(),
    readingProgress: z.number().nullable()
  })).max(pageSize),
  page: z.int().nonnegative(),
  size: z.literal(pageSize),
  total: z.int().nonnegative().max(pageSize * maxPages)
})
const maxBodyBytes = 4 * 1024 * 1024
const timeoutMs = 5000
const coverTypes = new Set(['image/avif', 'image/gif', 'image/jpeg', 'image/png', 'image/webp'])

function normalizeName(value: string) {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
}

function titleWords(value: string) {
  return normalizeName(value).normalize('NFD').replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
    .normalize('NFC').replace(/['’ʻ]/gu, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()
}

function authorWords(value: string) {
  const parts = value.split(',').map(part => part.trim())
  return titleWords(parts.length === 2 ? parts.reverse().join(' ') : value).replace(/ /g, '')
}

function titleForms(title: string, authors: readonly string[]) {
  const names = authors.map(authorWords).filter(Boolean)
  const filename = /\.(?:epub|kepub|pdf|mobi|azw3?|fb2|djvu|cb[rz])$/iu
  const stem = title.trim().replace(filename, '').replace(/\.kepub$/iu, '')
  const displayTitle = stem.replace(/_/g, ' ')
  const titleWithoutAuthor = displayTitle.replace(/^(.+?)\s+[-–—]\s+(.+)$/u, (original, first: string, last: string) => {
    if (names.includes(authorWords(first))) return last
    if (names.includes(authorWords(last))) return first
    return original
  })
  const titleWithoutSeries = titleWithoutAuthor.replace(/\s*[([][^)\]]*\b(?:book|volume|vol\.?|part)\s+#?\d+[^)\]]*[)\]]$/iu, '')
  const mainTitle = titleWithoutSeries.split(/:\s*|\s+[(\[]/, 1)[0]
  return {
    forms: [...new Set([titleWords(titleWithoutSeries), titleWords(mainTitle), titleWords(title)].filter(Boolean))],
    // An unrecognized filename segment can be another author's name.
    allowShortened: stem === title.trim() || titleWithoutAuthor !== displayTitle || !/\s+[-–—]\s+/u.test(displayTitle)
  }
}

const connectorWords = new Set(['a', 'an', 'and', 'for', 'in', 'of', 'on', 'the', 'to'])

function shortenedTitle(left: string, right: string) {
  const [shorter, longer] = [left, right].map(title => title.split(' ').filter(word => !connectorWords.has(word)))
    .sort((a, b) => a.length - b.length)
  if (shorter.length < 3 || shorter.length / longer.length < 0.6 || shorter[0] !== longer[0]) return false
  let index = 0
  for (const word of longer) if (word === shorter[index]) index++
  return index === shorter.length
}

function normalizeIsbn(value: string) {
  const digits = value.trim().replace(/^isbn(?:[- ]?(?:10|13))?\s*[: -]\s*/i, '').replace(/[-\s]/g, '')
  if (/^\d{9}[\dX]$/i.test(digits)) {
    const checksum = [...digits].reduce((sum, digit, index) => sum + (digit.toUpperCase() === 'X' ? 10 : Number(digit)) * (10 - index), 0)
    if (checksum % 11 !== 0) return null
    const prefix = '978' + digits.slice(0, 9)
    const sum = [...prefix].reduce((total, digit, index) => total + Number(digit) * (index % 2 === 0 ? 1 : 3), 0)
    return prefix + ((10 - sum % 10) % 10)
  }
  return /^(?:978|979)\d{10}$/.test(digits) ? digits : null
}

export function matchOrbitBook(local: LocalOrbitBook, books: readonly OrbitBook[], confirmedBookId?: number): OrbitMatch {
  const orbitId = /^bookorbit-([1-9]\d*)$/i.exec(local.externalId ?? '')?.[1]
  const isbn = normalizeIsbn(local.externalId ?? '')
  const identifiers = books.filter(book =>
    String(book.id) === orbitId || (isbn !== null && book.isbn13 !== null && normalizeIsbn(book.isbn13) === isbn)
  )
  const title = normalizeName(local.title)
  const author = normalizeName(local.author ?? '')
  const by = identifiers.length ? 'identifier' : author ? 'title-author' : 'title'
  const candidates = identifiers.length ? identifiers : books.filter(book =>
    title && book.title && normalizeName(book.title) === title &&
    (!author || book.authors.some(name => normalizeName(name) === author) || normalizeName(book.authors.join(', ')) === author)
  )
  if (candidates.length === 1) return { status: 'matched', book: candidates[0], by }
  const possible = [...candidates]
  if (possible.length === 0 && title) {
    const shortened: OrbitBook[] = []
    const normalizedAuthor = authorWords(author)
    for (const book of books) {
      if (!book.title) continue
      if (author && ![...book.authors, book.authors.join(', ')].some(name => authorWords(name) === normalizedAuthor)) continue
      const localTitle = titleForms(local.title, book.authors)
      const remoteTitle = titleForms(book.title, book.authors)
      if (localTitle.forms.some(form => remoteTitle.forms.includes(form))) possible.push(book)
      else if (localTitle.allowShortened && remoteTitle.allowShortened &&
        localTitle.forms.some(form => remoteTitle.forms.some(remote => shortenedTitle(form, remote)))) shortened.push(book)
    }
    possible.push(...shortened)
  }
  if (possible.length === 0) return { status: 'unmatched' }
  const confirmed = possible.find(book => book.id === confirmedBookId)
  if (confirmed) return { status: 'matched', book: confirmed, by: 'confirmation' }
  return { status: 'ambiguous', candidates: possible }
}

async function readBody(response: Response) {
  if (!response.body) return null
  if (Number(response.headers.get('content-length')) > maxBodyBytes) {
    await response.body.cancel()
    return null
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      length += value.length
      if (length > maxBodyBytes) {
        await reader.cancel()
        return null
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  return Buffer.concat(chunks, length)
}

export function validOrbitOrigin(origin: string, localHttp = false): boolean {
  const url = URL.parse(origin)
  if (!url || url.origin !== origin) return false
  return url.protocol === 'https:' || (localHttp && url.protocol === 'http:')
}

const libraryChoices = z.array(z.object({ id: z.int().positive(), name: z.string().trim().min(1) }))

export async function discoverLibraries(origin: string, apiKey: string, fetcher: typeof fetch, localHttp: boolean) {
  if (!validOrbitOrigin(origin, localHttp)) return null
  try {
    const response = await fetcher(new URL('/api/v1/libraries', origin), {
      headers: { 'X-Api-Key': apiKey }, redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
    })
    if (!response.ok) {
      await response.body?.cancel()
      return [401,403].includes(response.status) ? 'denied' : null
    }
    const bytes = await readBody(response)
    if (!bytes) return null
    // Strip upstream folder paths and other metadata before returning choices.
    return libraryChoices.parse(JSON.parse(bytes.toString('utf8'))).sort((a,b)=>a.name.localeCompare(b.name))
  } catch { return null }
}

/**
 * The catalog and cover requests follow BookOrbit public source revision
 * 432432a74c60ad8ee2b0a53db5cfb01d665eaa2c. The caller owns reader-scoped
 * configuration lookup and must build a fresh snapshot after it changes.
 */
export async function loadOrbitLibrary(config?: OrbitConfig, fetcher: typeof fetch = fetch, localHttp = false, onFailure?: (status: number) => void): Promise<OrbitLibrary | null> {
  const validated = configSchema.safeParse(config)
  if (!validated.success) return null
  const { origin, libraryId, apiKey } = validated.data
  if (!validOrbitOrigin(origin, localHttp)) return null
  const endpoint = new URL(origin)

  async function request(path: string, signal: AbortSignal, body?: object) {
    const response = await fetcher(new URL(path, endpoint.origin), {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'X-Api-Key': apiKey, 'Content-Type': 'application/json' } : { 'X-Api-Key': apiKey },
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'error',
      signal
    })
    if (response.ok) return response
    onFailure?.(response.status)
    await response.body?.cancel()
    return null
  }

  const books = new Map<number, OrbitBook>()
  const listSignal = AbortSignal.timeout(timeoutMs)
  let expectedTotal: number | undefined
  try {
    // POST is read-safe in BookOrbit and uses the library viewer permission.
    for (let page = 0; page < maxPages; page++) {
      const response = await request(`/api/v1/libraries/${libraryId}/books`, listSignal, {
        pagination: { page, size: pageSize }
      })
      if (!response) return null
      const bytes = await readBody(response)
      if (!bytes) return null
      const payload = pageSchema.safeParse(JSON.parse(bytes.toString('utf8')))
      if (!payload.success) return null
      const { items, total, page: responsePage } = payload.data
      expectedTotal ??= total
      if (responsePage !== page || total !== expectedTotal || items.length !== Math.min(pageSize, total - books.size)) return null
      for (const { libraryId: reportedLibrary, ...item } of items) {
        if ((reportedLibrary !== undefined && reportedLibrary !== libraryId) || books.has(item.id)) return null
        books.set(item.id, { ...item, deepLink: new URL(`/book/${item.id}`, endpoint.origin).href })
      }
      if (books.size === total) break
    }
  } catch {
    return null
  }
  if (books.size !== expectedTotal) return null

  const catalog = [...books.values()]
  return {
    count: catalog.length,
    match: (local, confirmedBookId) => matchOrbitBook(local, catalog, confirmedBookId),
    async cover(bookId) {
      if (!books.get(bookId)?.hasCover) return null
      try {
        const response = await request(`/api/v1/books/${bookId}/cover?size=display`, AbortSignal.timeout(timeoutMs))
        if (!response) return null
        const contentType = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase()
        if (!contentType || !coverTypes.has(contentType)) {
          await response.body?.cancel()
          return null
        }
        const bytes = await readBody(response)
        return bytes?.length ? { contentType, bytes } : null
      } catch {
        return null
      }
    }
  }
}

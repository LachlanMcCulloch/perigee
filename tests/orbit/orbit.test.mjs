import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadOrbitLibrary } from '../../apps/server/orbit.ts'

const config = { origin: 'https://orbit.example.test', libraryId: 7, apiKey: 'synthetic_key' }
const book = (id, fields = {}) => ({
  id, libraryId: 7, title: 'Glass Gardens', authors: ['A. Reader'], isbn13: null,
  hasCover: true, pageCount: 128, readingProgress: 0.25, ...fields
})
const catalogPage = (items, page = 0, total = items.length) => Response.json({ items, total, page, size: 200 })

test('walks only the configured library and matches identifiers before names', async () => {
  const fillers = Array.from({ length: 198 }, (_, index) => book(index + 10, { title: 'Something Else' }))
  const calls = []
  const library = await loadOrbitLibrary(config, async (url, init) => {
    calls.push({ url: url.href, ...init })
    const { pagination } = JSON.parse(init.body)
    return pagination.page === 0
      ? catalogPage([book(1), book(2), ...fillers], 0, 201)
      : catalogPage([book(3, { title: 'Different Title', isbn13: '9780306406157' })], 1, 201)
  })
  assert.deepEqual(calls.map(({ url, method, redirect, headers, body }) => ({ url, method, redirect, headers, body })), [0, 1]
    .map(page => ({
      url: 'https://orbit.example.test/api/v1/libraries/7/books', method: 'POST', redirect: 'error',
      headers: { 'X-Api-Key': 'synthetic_key', 'Content-Type': 'application/json' },
      body: JSON.stringify({ pagination: { page, size: 200 } })
    })))

  const local = { title: '  GLASS   GARDENS ', author: 'Ａ. Reader' }
  const ambiguous = library.match(local)
  assert.equal(ambiguous.status, 'ambiguous')
  assert.deepEqual(ambiguous.candidates.map(item => item.id), [1, 2])
  assert.equal(library.match(local, 3).status, 'ambiguous')
  assert.equal(library.match(local, 2).by, 'confirmation')
  assert.equal(library.match(local, 2).book.id, 2)
  assert.equal(library.match({ title: local.title }).status, 'ambiguous')
  assert.equal(library.match({ title: local.title }, 2).by, 'confirmation')
  assert.equal(library.match({ title: ' different TITLE ' }).by, 'title')
  assert.equal(library.match({ title: 'Different Title', author: 'Other' }).status, 'unmatched')

  for (const externalId of ['bookorbit-3', '978-0-306-40615-7', 'ISBN-10: 0-306-40615-2']) {
    const match = library.match({ ...local, externalId }, 2)
    assert.equal(match.by, 'identifier')
    assert.equal(match.book.id, 3)
    assert.equal(match.book.deepLink, 'https://orbit.example.test/book/3')
    assert.equal(match.book.pageCount, 128)
    assert.equal(match.book.readingProgress, 0.25)
  }
  assert.equal(library.match({ title: 'Unknown', externalId: '0306406153' }).status, 'unmatched')
  assert.equal(library.match({ ...local, title: 'Different Title' }).by, 'title-author')
})

test('rejects incomplete, inconsistent and out-of-library catalogs', async () => {
  for (const items of [
    [book(1, { libraryId: 9 })],
    [book(1), book(1)]
  ]) {
    assert.equal(await loadOrbitLibrary(config, async () => catalogPage(items)), null)
  }
  assert.equal(await loadOrbitLibrary(config, async () => catalogPage([book(1)], 0, 201)), null)
  const sharedIsbn = '9780306406157'
  const library = await loadOrbitLibrary(config, async () =>
    catalogPage([book(1, { isbn13: sharedIsbn }), book(2, { isbn13: sharedIsbn })]))
  assert.equal(library.match({ title: 'Anything', externalId: sharedIsbn }).status, 'ambiguous')
})

test('fetches only catalog covers and falls back for absent, forbidden or unsafe responses', async () => {
  const paths = []
  const library = await loadOrbitLibrary(config, async (url, init) => {
    if (init.method === 'POST') return catalogPage([book(1), book(2), book(3, { hasCover: false }), book(4), book(5)])
    assert.equal(init.redirect, 'error')
    assert.equal(init.headers['X-Api-Key'], 'synthetic_key')
    assert.equal(url.origin, config.origin)
    paths.push(url.pathname + url.search)
    if (url.pathname.endsWith('/1/cover')) {
      return new Response(new Uint8Array([137, 80, 78, 71]), { headers: { 'Content-Type': 'image/png' } })
    }
    if (url.pathname.endsWith('/2/cover')) return new Response(null, { status: 403 })
    if (url.pathname.endsWith('/4/cover')) return new Response('<svg/>', { headers: { 'Content-Type': 'image/svg+xml' } })
    throw new Error('synthetic disconnect')
  })
  const image = await library.cover(1)
  assert.equal(image.contentType, 'image/png')
  assert.deepEqual([...image.bytes], [137, 80, 78, 71])
  for (const id of [2, 3, 4, 5, 999]) assert.equal(await library.cover(id), null)
  assert.deepEqual(paths, [1, 2, 4, 5].map(id => `/api/v1/books/${id}/cover?size=display`))
})

test('keeps disabled, rejected and offline configurations disconnected', async () => {
  let calls = 0
  const noRequest = async () => {
    calls++
    return new Response(null, { status: 503 })
  }
  assert.equal(await loadOrbitLibrary(undefined, noRequest), null)
  for (const origin of [
    'http://orbit.example.test', 'https://orbit.example.test/path',
    'https://user:password@orbit.example.test', 'https://orbit.example.test/?redirect=true'
  ]) {
    assert.equal(await loadOrbitLibrary({ ...config, origin }, noRequest), null)
  }
  assert.equal(calls, 0)
  assert.equal(await loadOrbitLibrary(config, async () => new Response(null, { status: 401 })), null)
  assert.equal(await loadOrbitLibrary(config, async () => Response.redirect('https://elsewhere.test')), null)
  assert.equal(await loadOrbitLibrary(config, async () => new Response('invalid JSON')), null)
  assert.equal(await loadOrbitLibrary(config, async () => { throw new Error('synthetic outage') }), null)
})

test('keeps reader-provided snapshots and cover access isolated', async () => {
  const otherConfig = { origin: config.origin, libraryId: 8, apiKey: 'another_synthetic_key' }
  const transport = async (url, init) => {
    const key = init.headers['X-Api-Key']
    if (key === config.apiKey) {
      assert.equal(url.pathname, '/api/v1/libraries/7/books')
      return catalogPage([book(7)])
    }
    assert.equal(key, otherConfig.apiKey)
    assert.equal(url.pathname, '/api/v1/libraries/8/books')
    return catalogPage([book(8, { libraryId: 8 })])
  }
  const [first, second] = await Promise.all([loadOrbitLibrary(config, transport), loadOrbitLibrary(otherConfig, transport)])
  const local = { title: 'Glass Gardens', author: 'A. Reader' }
  assert.equal(first.match(local).book.id, 7)
  assert.equal(second.match(local).book.id, 8)
  assert.equal(await first.cover(8), null)
  assert.equal(await second.cover(7), null)
})

test('suggests title variants for confirmation without overriding exact matches', async () => {
  const library = await loadOrbitLibrary(config, async () => catalogPage([
    book(1, { title: 'The Copper Bridge' }),
    book(2, { title: 'The Traveler’s Atlas' }),
    book(3, { title: 'The Quiet Orchard', authors: ['J. M. Writer'] }),
    book(4, { title: 'We Are Stars' }),
    book(5, { title: 'Design Methods in the Coastal Workshop' }),
    book(6, { title: 'The Copper Bridge: A History' }),
    book(7, { title: 'The Quiet Orchard', authors: ['Different Author'] }),
  ]))
  assert.equal(library.match({title: 'The Copper Bridge'}).book.id, 1)
  assert.equal(library.match({title: 'The Copper Bridge: A History'}).book.id, 6)
  for (const [title, ids] of [
    ['The Copper Bridge: Revised Edition', [1, 6]],
    ["The Traveler's Atlas", [2]],
    ['J. M. Writer - The Quiet Orchard', [3]],
    ['We Are Stars (Bright Series Book 1)', [4]],
    ['We Are Stars (We Shine) (Bright Series Book 1)', [4]],
    ['Design Methods Coastal', [5]],
  ]) {
    const candidate = library.match({title})
    assert.equal(candidate.status, 'ambiguous', title)
    assert.deepEqual(candidate.candidates.map(book => book.id), ids, title)
    const confirmed = library.match({title}, ids[0])
    assert.equal(confirmed.by, 'confirmation', title)
    assert.equal(confirmed.book.id, ids[0], title)
  }
  assert.equal(library.match({title: "The Traveler's Atlas", author: 'Different Author'}).status, 'unmatched')
  assert.equal(library.match({title: 'Coastal Workshop'}).status, 'unmatched')
  assert.equal(library.match({title: 'Dictionary lookup'}).status, 'unmatched')
})

test('ranks normalized KOReader filenames ahead of shortened title suggestions', async () => {
  const library = await loadOrbitLibrary(config, async () => catalogPage([
    book(1, { title: 'Café Tales from the Copper Bridge', authors: ['María Reader'] }),
    book(2, { title: 'Café Tales Copper Bridge', authors: ['María Reader'] }),
    book(3, { title: 'Café Tales Copper Bridge', authors: ['Other Author'] }),
  ]))
  for (const local of [
    { title: 'Cafe_Tales_Copper_Bridge - Maria_Reader.kepub.epub' },
    { title: 'Cafe_Tales_Copper_Bridge.epub', author: 'Reader, Maria' },
  ]) {
    const result = library.match(local)
    assert.equal(result.status, 'ambiguous')
    assert.deepEqual(result.candidates.map(candidate => candidate.id), [2, 1])
    assert.equal(library.match(local, 1).by, 'confirmation')
    assert.equal(library.match(local, 3).status, 'ambiguous')
  }
})

import { useEffect, useState } from 'react'

type OrbitBook = {
  id: number
  title: string | null
  authors: string[]
  isbn13: string | null
  hasCover: boolean
  pageCount: number | null
  readingProgress: number | null
  deepLink: string
}
type Match = { status: 'unmatched' } | { status: 'ambiguous'; candidates: OrbitBook[] } | { status: 'matched'; book: OrbitBook; by: 'identifier' | 'title-author' | 'confirmation' }
type Book = { id: string; book: { title: string; author?: string; externalId?: string }; lookups: number; meanings: number; match: Match }
type Library = { httpOrigin?: string; enabled: boolean; configured: boolean; connected: boolean; items: Book[] }

async function errorMessage(response: Response) {
  const body = await response.json().catch(() => null)
  return body?.message ?? body?.error?.message ?? 'The request could not be completed.'
}

function Cover({ id, title, hasCover }: { id: string; title: string; hasCover: boolean }) {
  const [failed, setFailed] = useState(false)
  return hasCover && !failed
    ? <img src={`/api/v1/books/${encodeURIComponent(id)}/cover`} alt={`Cover of ${title}`} loading="lazy" onError={() => setFailed(true)} style={{ width: '100%', aspectRatio: '.68', objectFit: 'cover', borderRadius: 4, background: 'var(--soft)' }} />
    : <div aria-label={`No cover available for ${title}`} role="img" style={{ aspectRatio: '.68', display: 'grid', placeItems: 'center', borderRadius: 4, padding: 12, textAlign: 'center', background: 'var(--soft)', border: '1px solid var(--line)', font: 'italic 16px Georgia, serif' }}>{title}</div>
}

export function Books({ readerId }: { readerId: string }) {
  const [library, setLibrary] = useState<Library | null>(null)
  const [libraryId, setLibraryId] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  async function load() {
    const response = await fetch('/api/v1/books')
    if (!response.ok) throw new Error(await errorMessage(response))
    setLibrary(await response.json() as Library)
  }
  useEffect(() => { void load().catch(error => setNotice(error instanceof Error ? error.message : 'Could not load book integration.')) }, [])

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setNotice('')
    try {
      const response = await fetch('/api/v1/integrations/bookorbit', {
        method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Perigee-Reader': readerId },
        body: JSON.stringify({ libraryId: Number(libraryId), apiKey }),
      })
      if (!response.ok) throw new Error(await errorMessage(response))
      setApiKey('')
      await load()
      setNotice('BookOrbit library connected.')
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not connect BookOrbit.') }
    finally { setBusy(false) }
  }

  async function disconnect() {
    setBusy(true)
    setNotice('')
    try {
      const response = await fetch('/api/v1/integrations/bookorbit', { method: 'DELETE', headers: { 'X-Perigee-Reader': readerId } })
      if (!response.ok) throw new Error(await errorMessage(response))
      await load()
      setNotice('BookOrbit disconnected.')
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not disconnect BookOrbit.') }
    finally { setBusy(false) }
  }

  async function confirmMatch(book: Book, candidate: OrbitBook) {
    if (!confirm(`Link “${book.book.title}” to “${candidate.title ?? 'Untitled'}” by ${candidate.authors.join(', ') || 'unknown author'}?`)) return
    setBusy(true)
    setNotice('')
    try {
      const response = await fetch(`/api/v1/books/${encodeURIComponent(book.id)}/match`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Perigee-Reader': readerId },
        body: JSON.stringify({ remoteId: candidate.id }),
      })
      if (!response.ok) throw new Error(await errorMessage(response))
      await load()
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not confirm this match.') }
    finally { setBusy(false) }
  }

  return <section>
    <h2>BookOrbit</h2>
    <p>Connect a read-only library to match books and show covers. Your API key is stored by Perigee and never displayed again.</p>
    {library && !library.enabled && <p className="notice">BookOrbit is not enabled by this Perigee server.</p>}
    {library?.httpOrigin && <p className="notice">The connection to {library.httpOrigin} is unencrypted. Your API key and book data travel in plain text. Only connect on a trusted home network with a read-only key.</p>}
    {library?.enabled && <>
      {library.configured && <p role="status">{library.connected ? 'Connected' : 'Saved configuration could not be reached.'}</p>}
      <form onSubmit={event => void save(event)}>
        <label>BookOrbit library ID<input type="number" min="1" step="1" required value={libraryId} onChange={event => setLibraryId(event.target.value)} /></label>
        <label>Read-only API key<input type="password" required autoComplete="new-password" value={apiKey} onChange={event => setApiKey(event.target.value)} /></label>
        <button className="secondary" disabled={busy}>{busy ? 'Saving…' : 'Connect library'}</button>
      </form>
      {library.configured && <button className="link" disabled={busy} onClick={() => void disconnect()}>Disconnect BookOrbit</button>}
    </>}
    {library?.items.length ? <>
      <h3>Books in your Perigee library</h3>
      <p>{library.items.length} books · {library.items.reduce((sum, item) => sum + item.lookups, 0)} lookups · {library.items.reduce((sum, item) => sum + item.meanings, 0)} meanings</p>
      <div className="shelf">
        {library.items.map(item => {
          const match = item.match
          const remote = match.status === 'matched' ? match.book : null
          const choices = match.status === 'ambiguous' ? match.candidates : []
          return <article key={item.id}>
            {remote ? <a href={remote.deepLink} target="_blank" rel="noreferrer"><Cover id={item.id} title={remote.title ?? item.book.title} hasCover={remote.hasCover} /></a>
              : <Cover id={item.id} title={item.book.title} hasCover={false} />}
            <strong>{item.book.title}</strong>
            {item.book.author && <small>{item.book.author}</small>}
            <small>{item.lookups} lookups · {item.meanings} meanings</small>
            {remote ? <p><a href={remote.deepLink} target="_blank" rel="noreferrer">{remote.title ?? 'Open matched book'}</a></p>
              : choices.length ? <><p>Several BookOrbit books match. Confirm the right one:</p>{choices.map(candidate => <button className="link" key={candidate.id} disabled={busy} onClick={() => void confirmMatch(item, candidate)}>{candidate.title ?? 'Untitled'} · {candidate.authors.join(', ') || 'Unknown author'}</button>)}</>
                : <small>{library.connected ? 'No match found' : 'BookOrbit unavailable'}</small>}
          </article>
        })}
      </div>
    </> : library && <p>No books have been captured yet.</p>}
    {notice && <p role="status">{notice}</p>}
  </section>
}

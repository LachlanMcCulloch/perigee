import { request, describe } from './api'
import { BookOrbitSetup } from './bookorbit-setup'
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
type Match = { status: 'unmatched' } | { status: 'ambiguous'; candidates: OrbitBook[] } | { status: 'matched'; book: OrbitBook; by: 'identifier' | 'title-author' | 'title' | 'confirmation' }
type Book = { id: string; book: { title: string; author?: string; externalId?: string }; lookups: number; meanings: number; match: Match }
type Connection = { id: string; name: string; origin: string; libraryId: number }
type Library = { bookCount?: number; connectionError?: string; connections: Connection[]; connectionId?: string; servers: string[]; presets: string[]; admin: boolean; enabled: boolean; configured: boolean; connected: boolean; items: Book[] }

async function errorMessage(response: Response) {
  const body = await response.json().catch(() => null)
  return body?.message ?? body?.error?.message ?? 'The request could not be completed.'
}

function Cover({ id, title, hasCover, query }: { query: string; id: string; title: string; hasCover: boolean }) {
  const [failed, setFailed] = useState(false)
  return hasCover && !failed
    ? <img className="orbit-thumbnail" src={`/api/v1/books/${encodeURIComponent(id)}/cover${query}`} alt="" loading="lazy" onError={() => setFailed(true)} />
    : <span className="orbit-thumbnail" aria-hidden="true">{Array.from(title.trim())[0]?.toLocaleUpperCase() ?? '·'}</span>
}

export function Books({ readerId }: { readerId: string }) {
  const [library, setLibrary] = useState<Library | null>(null)
  const [mode, setMode] = useState<'view'|'edit'|'add'|'servers'>('view')
  const [destination,setDestination] = useState('')
  const [address,setAddress] = useState('')
  const [allowHttp,setAllowHttp] = useState(false)
  const current = library?.connections.find(row=>row.id===library.connectionId)
  const origin = mode==='edit' ? current?.origin : destination || library?.servers[0]
  const query = current ? '?connection='+encodeURIComponent(current.id) : ''
  const [busy, setBusy] = useState(false)
  const [testResult,setTestResult] = useState('')
  const [notice, setNotice] = useState('')
  const [review, setReview] = useState<{bookId:string; candidateId:number} | null>(null)

  async function load(id='') {
    const response = await fetch('/api/v1/books'+(id ? '?connection='+encodeURIComponent(id) : ''),{headers:{'X-Perigee-Reader':readerId}})
    if (!response.ok) throw new Error(await errorMessage(response))
    const next=await response.json() as Library
    setLibrary(next)
    return next
  }
  useEffect(() => { void load().catch(error => setNotice(error instanceof Error ? error.message : 'Could not load book integration.')) }, [])

  async function testConnection() {
    if(!current || busy) return
    setBusy(true)
    setNotice('')
    setTestResult('Testing connection…')
    try {
      const result=await load(current.id)
      setTestResult(result.connected
        ? 'Connection successful. '+current.name+' · '+result.bookCount+' '+(result.bookCount===1 ? 'book' : 'books')+' available.'
        : 'Connection failed. '+result.connectionError)
    } catch(e) {
      setTestResult('Connection test failed. '+describe(e))
    } finally { setBusy(false) }
  }

  function open(next: typeof mode) {
    setReview(null)
    setNotice('')
    setTestResult('')
    setMode(next)
    setDestination('')
    setAddress('')
    setAllowHttp(false)
  }
  async function changeServer(remove=false, value=address) {
    setBusy(true)
    setNotice('')
    try {
      const origin=value.trim().replace(/\/$/,'')
      await request('integrations/bookorbit/servers',{origin,allowHttp,remove},readerId)
      await load(current?.id)
      open(remove ? 'view' : 'add')
      if(!remove) setDestination(origin)
    } catch(e) { setNotice(describe(e)) }
    finally { setBusy(false) }
  }
  async function switchTo(id:string, connectedName?:string) {
    setReview(null)
    setTestResult('')
    setBusy(true)
    setNotice('')
    try {
      await load(id)
      if(connectedName) setNotice('Connected to '+connectedName+'.')
    }
    catch(e) { setNotice(e instanceof Error ? e.message : 'Could not load library.') }
    finally { setBusy(false) }
  }
  async function disconnect() {
    if(!current || !confirm('Disconnect '+current.name+' on '+current.origin+'? Its confirmed matches will be removed. Your vocabulary will stay in Perigee.')) return
    setTestResult('')
    setBusy(true)
    setNotice('')
    try {
      const response = await fetch('/api/v1/integrations/bookorbit'+query, { method: 'DELETE', headers: { 'X-Perigee-Reader': readerId } })
      if (!response.ok) throw new Error(await errorMessage(response))
      await load()
      setNotice('Library disconnected.')
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not disconnect BookOrbit.') }
    finally { setBusy(false) }
  }

  async function confirmMatch(book: Book, candidate: OrbitBook) {
    if (busy) return
    setBusy(true)
    setNotice('')
    try {
      const response = await fetch(`/api/v1/books/${encodeURIComponent(book.id)}/match${query}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Perigee-Reader': readerId },
        body: JSON.stringify({ remoteId: candidate.id }),
      })
      if (!response.ok) throw new Error(await errorMessage(response))
      await load(current?.id)
      setReview(null)
      setNotice(`Linked to “${candidate.title ?? 'Untitled'}”.`)
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not confirm this match.') }
    finally { setBusy(false) }
  }

  return <section>
    <h2>BookOrbit</h2>
    {library && (mode==='servers' || (!library.enabled && !current && library.admin) ? <>
      <h3>BookOrbit servers</h3>
      <p>Server addresses are available to all readers. Each reader connects with their own key.</p>
      {library.servers.map(server=><div className="spread" key={server}>
        <span>{server}</span>
        {library.presets.includes(server) ? <small>Environment</small> :
          <button disabled={busy} className="link" onClick={()=>void changeServer(true,server)}>Remove</button>}
      </div>)}
      <form onSubmit={e=>{e.preventDefault(); void changeServer()}}>
        <label>Server address<input type="url" required placeholder="https://books.example.com" value={address}
          onChange={e=>{setAddress(e.target.value);setAllowHttp(false);setNotice('')}}/></label>
        {address.startsWith('http:') && <label><span><input type="checkbox" required checked={allowHttp} onChange={e=>setAllowHttp(e.target.checked)}/> Allow unencrypted HTTP for this trusted server</span>
          <small>API keys and book data will travel in plain text.</small></label>}
        <button className="primary" disabled={busy}>Add server</button>
        {(library.enabled || current) && <button type="button" className="link" disabled={busy} onClick={()=>open('view')}>Done</button>}
      </form>
    </> : mode==='view' && current ? <>
      <label>Connected library<select value={current.id} disabled={busy} onChange={e=>void switchTo(e.target.value)}>
        {library.connections.map(row=><option key={row.id} value={row.id}>{row.name} · {new URL(row.origin).host}</option>)}
      </select></label>
      <p role="status">{library.connected ? 'Connected' : 'Unavailable'} · {current.origin}</p>
      <button className="link" disabled={busy} onClick={()=>void testConnection()}>Test connection</button>
      {testResult && <p className="notice" role="status">{testResult}</p>}
      {library.enabled && <button className="secondary" disabled={busy} onClick={()=>open('add')}>Add another library</button>}
      {library.servers.includes(current.origin) && <button className="link" disabled={busy} onClick={()=>open('edit')}>Change library or key</button>}
      <button className="link" disabled={busy} onClick={()=>void disconnect()}>Disconnect library</button>
      {library.admin && <button className="setting-row" disabled={busy} onClick={()=>open('servers')}>Manage servers <span aria-hidden="true">›</span></button>}
    </> : library.enabled && origin ? <>
      {mode==='edit' ? <p>{origin}</p> : <label>BookOrbit server<select value={origin} onChange={e=>setDestination(e.target.value)}>
        {library.servers.map(server=><option key={server}>{server}</option>)}
      </select></label>}
      {origin.startsWith('http://') && <p className="notice">HTTP sends your API key and book data in plain text. Use a read-only key on a trusted home network.</p>}
      <BookOrbitSetup key={origin} readerId={readerId} origin={origin}
        connectionId={mode==='edit' ? current?.id : undefined} currentId={mode==='edit' ? current?.libraryId : undefined}
        onCancel={current ? ()=>open('view') : undefined}
        onConnected={(name,id)=>{
          open('view')
          void switchTo(id,name)
        }}/>
      {library.admin && <button className="link" onClick={()=>open('servers')}>Manage servers</button>}
    </> : <p>Ask an administrator to add a BookOrbit server.</p>)}
    {notice && <p role="status">{notice}</p>}
    {mode==='view' && (current || !library?.admin) && (library?.items.length ? <>
      <h3>Book matches</h3>
      <p>{library.items.filter(item => item.match.status === 'ambiguous').length} to review · {library.items.filter(item => item.match.status === 'matched').length} linked · {library.items.length} books</p>
      <div className="orbit-match-list">
        {library.items.map(item => {
          const match = item.match
          const remote = match.status === 'matched' ? match.book : null
          const choices = match.status === 'ambiguous' ? match.candidates : []
          const expanded = choices.length > 0 && review?.bookId === item.id
          const selected = choices.find(candidate => candidate.id === review?.candidateId)
          const title = remote?.title ?? item.book.title
          const panelId = 'orbit-match-' + item.id
          return <article key={item.id}>
            <div className="orbit-match-row">
              <Cover key={query} query={query} id={item.id} title={title} hasCover={!!remote?.hasCover} />
              <div className="orbit-match-book">
                {remote ? <a href={remote.deepLink} target="_blank" rel="noreferrer"><strong>{title}</strong></a> : <strong>{title}</strong>}
                <small>{(remote?.authors.join(', ') || item.book.author) && `${remote?.authors.join(', ') || item.book.author} · `}{item.lookups} {item.lookups === 1 ? 'lookup' : 'lookups'} · {item.meanings} {item.meanings === 1 ? 'meaning' : 'meanings'}</small>
                <small>{remote ? (match.status === 'matched' && match.by === 'identifier' ? 'Linked by identifier' : 'Linked') : choices.length ? 'Needs review' : library.connected ? 'No match found' : 'BookOrbit unavailable'}</small>
              </div>
              {choices.length > 0 && <button type="button" className="secondary" disabled={busy} aria-expanded={expanded} aria-controls={expanded ? panelId : undefined}
                onClick={() => setReview(expanded ? null : {bookId:item.id,candidateId:choices[0].id})}>{expanded ? 'Hide suggestions' : 'Review match'}</button>}
            </div>
            {expanded && <form id={panelId} className="orbit-match-panel" onSubmit={event => { event.preventDefault(); if (selected) void confirmMatch(item, selected) }}>
              <fieldset disabled={busy}>
                <legend>BookOrbit editions</legend>
                {choices.map(candidate => <label className="orbit-match-option" key={candidate.id}>
                  <input type="radio" name={panelId} checked={selected?.id === candidate.id} onChange={() => setReview({bookId:item.id,candidateId:candidate.id})} />
                  <span><strong>{candidate.title ?? 'Untitled'}</strong><small>{candidate.authors.join(', ') || 'Unknown author'}{candidate.pageCount ? ` · ${candidate.pageCount} pages` : ''}{candidate.isbn13 ? ` · ISBN ${candidate.isbn13}` : ''}</small></span>
                </label>)}
              </fieldset>
              <div className="orbit-match-actions">
                <button className="link" type="button" disabled={busy} onClick={() => setReview(null)}>Skip for now</button>
                <button className="primary" disabled={busy || !selected}>Link selected edition</button>
              </div>
            </form>}
          </article>
        })}
      </div>
    </> : library && <p>No books have been captured yet.</p>)}
  </section>
}

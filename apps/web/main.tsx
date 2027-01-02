import { BookSources, bookKey, sourceBooks } from './sources'
import { Settings } from './settings'
import { MeaningEditor } from './editor'
import type { Mutation } from '../../packages/sync/index.ts'
import {dailyQueue} from '@perigee/scheduling'
import type { SavedFilter,MeaningPatch } from '@perigee/shared'
import { ReaderCache } from '../../packages/sync/index.ts'
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  void navigator.serviceWorker.register('/sw.js')
}
import { createRoot } from 'react-dom/client'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ApiError, describe, request, write } from './api'
import type { Entry, Event, Library } from './api'
import { Review } from './review'
import type { Rating } from './review'
import { Auth, CaptureForm, Dashboard, Heatmap, WordDetails, WordRows } from './views'
import { Icon, Orbit } from './visuals'
import { appPaths, pagePaths, resolveRoute, settingsPaths, signInDestination, type Page, type SettingsPanel } from './routes.ts'
import './styles.css'

const pages = Object.keys(pagePaths) as Page[]
type Theme = 'system' | 'light' | 'dark'
type ReviewEvent = Extract<Event, { type: 'review' }>
type Session = { entries: Entry[]; attempts: ReviewEvent[]; practice: boolean; initialReviewed: number }

const icons = { Today: 'today', Library: 'library', Activity: 'activity', Capture: 'capture', Settings: 'settings' } as const

function savedTheme(): Theme {
  try {
    const value = localStorage.getItem('perigee-theme')
    if (value === 'light' || value === 'dark') return value
  } catch { /* storage may be disabled */ }
  return 'system'
}

function App() {
  const [library, setLibrary] = useState<Library | null>()
  const [loadError, setLoadError] = useState('')
  const [pathname, setPathname] = useState(() => location.pathname)
  const { page, panel } = resolveRoute(pathname)
  const [theme, setTheme] = useState<Theme>(savedTheme)
  const [systemDark, setSystemDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)
  const [query, setQuery] = useState('')
  const [stateFilter,setStateFilter]=useState<SavedFilter['status']>('')
  const [source,setSource]=useState<SavedFilter['source']>('')
  const [tag,setTag]=useState('')
  const [filterName,setFilterName]=useState('')
  const [book, setBook] = useState('')
  const [selected, setSelected] = useState('')
  const [mobileDetail, setMobileDetail] = useState(false)
  const [session, setSession] = useState<Session>()
  const [pendingCount, setPendingCount] = useState(0)
  const [saveError, setSaveError] = useState('')
  const [notice, setNotice] = useState('')
  const [signingOut, setSigningOut] = useState(false)
  const cache = useRef<ReaderCache | null>(null)
  const saving = useRef(false)
  const outbox = useRef<Mutation[]>([])
  const retries=useRef(0)
  const retryTimer=useRef<number|undefined>(undefined)
  const recovering = useRef(false)
  const flushing = useRef<Promise<boolean> | null>(null)
  const main = useRef<HTMLElement>(null)

  const dark = theme === 'dark' || (theme === 'system' && systemDark)

  useEffect(() => {
    const query = matchMedia('(prefers-color-scheme: dark)')
    const change = () => setSystemDark(query.matches)
    query.addEventListener('change', change)
    return () => query.removeEventListener('change', change)
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    try { localStorage.setItem('perigee-theme', theme) } catch { /* storage may be disabled */ }
  }, [theme, dark])

  useEffect(() => {
    document.body.classList.toggle('reviewing', !!session)
  }, [!!session])

  async function restore(readerId:string, source?:Library) {
    if (cache.current?.readerId !== readerId) {
      cache.current?.close()
      cache.current = new ReaderCache(readerId)
    }
    const db = cache.current
    const state = await db.update(source)
    if (db !== cache.current) throw new Error('Account changed')
    localStorage.setItem('perigee-reader',readerId)
    outbox.current = state.pending
    setPendingCount(state.pending.length)
    setLibrary(state.library)
    setLoadError('')
    if (state.pending.length && navigator.onLine) void flush()
    return state.library
  }

  async function refresh() {
    const next = await request<Library>('entries')
    return restore(next.readerId,next)
  }

  async function load() {
    try {
      await refresh()
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        localStorage.removeItem('perigee-reader')
        setLibrary(null)
        return
      }
      const previous = localStorage.getItem('perigee-reader')
      if (previous && error instanceof TypeError) {
        try { await restore(previous); return } catch { /* unavailable local cache */ }
      }
      setLoadError(describe(error))
    }
  }

  useEffect(() => { void load() }, [])

  useEffect(() => {
    if (library === null && pathname !== '/sign-in') {
      const destination = appPaths.some(path => path === pathname) && pathname !== '/'
      replacePath(destination ? '/sign-in?' + new URLSearchParams({next: pathname}) : '/sign-in')
    } else if (library && pathname === '/sign-in') {
      replacePath(signInDestination(location.search))
    }
  }, [library, pathname])

  useEffect(() => {
    const onPopState = () => updateNavigation(location.pathname)
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  function flush() {
    if (flushing.current) return flushing.current
    if (!outbox.current.length) return Promise.resolve(true)
    flushing.current = pushChanges().finally(() => { flushing.current = null })
    return flushing.current
  }

  async function pushChanges() {
    try {
      do {
        while (outbox.current.length) {
          const db = cache.current
          const item = outbox.current[0]
          if (!db || db.readerId !== localStorage.getItem('perigee-reader')) throw Error('Account changed')
          if ('patch' in item) {
            const result=await request<{status:string}>('meanings/edit',item,db.readerId)
            if(result.status==='conflict') setNotice('Two versions saved. Choose a version in Library.')
          } else await write('sync/push', item, db.readerId)
          await db.acknowledge(item.id,'accepted')
          outbox.current = outbox.current.filter(e=>e.id!==item.id)
          setPendingCount(outbox.current.length)
        }
        setSaveError('')
        await refresh()
      } while (outbox.current.length)
      retries.current=0
      if (recovering.current) {
        recovering.current = false
        setFeedback(current => current === 'Retrying…' ? current : 'Changes synced')
      }
      window.clearTimeout(retryTimer.current)
      return true
    } catch (error) {
      recovering.current = true
      setSaveError(describe(error))
      if(navigator.onLine && (!(error instanceof ApiError) || error.status>=500 || error.status===429)){
        const wait=Math.min(60000,1000*2**Math.min(retries.current++,6))
        window.clearTimeout(retryTimer.current)
        retryTimer.current=window.setTimeout(()=>void flush(),wait*(1+Math.random()*.25))
      }
      return false
    }
  }

  useEffect(() => {
    function beforeUnload(event: BeforeUnloadEvent) {
      if (outbox.current.length) {
        event.preventDefault()
        event.returnValue = ''
      }
    }
    function onAccountChange(event:StorageEvent){
      if(event.key==='perigee-reader' && cache.current && cache.current.readerId!==event.newValue){
        cache.current.close()
        location.reload()
      }
    }
    function resume(){
      if(document.visibilityState==='visible' && cache.current && navigator.onLine) {
        if(outbox.current.length) void flush()
        else void load()
      }
    }
    document.addEventListener('visibilitychange',resume)
    window.addEventListener('storage',onAccountChange)
    function disconnected() { setOffline(true); setFeedback('') }
    function reconnected() {
      setOffline(false)
      if (cache.current) void retrySave()
      else resume()
    }
    window.addEventListener('offline', disconnected)
    window.addEventListener('online', reconnected)
    window.addEventListener('beforeunload', beforeUnload)
    return () => {
      window.clearTimeout(retryTimer.current)
      document.removeEventListener('visibilitychange',resume)
      window.removeEventListener('storage',onAccountChange)
      window.removeEventListener('offline', disconnected)
      window.removeEventListener('online', reconnected)
      window.removeEventListener('beforeunload', beforeUnload)
    }
  }, [])

  async function queue(event: Mutation) {
    if (!cache.current || saving.current) return false
    saving.current = true
    try {
      const state = await cache.current.update(undefined,event)
      setNotice(current => current.startsWith('Review was not saved.') ? '' : current)
      setLibrary(state.library)
      outbox.current = state.pending
      setPendingCount(state.pending.length)
      void flush()
      return true
    } catch {
      setNotice('Review was not saved. Check device storage and retry.')
      return false
    } finally { saving.current = false }
  }

  function updateNavigation(path: string) {
    setSession(undefined)
    setPathname(path)
    setNotice('')
    if (resolveRoute(path).page === 'Library') setMobileDetail(false)
    requestAnimationFrame(() => main.current?.focus())
  }

  function replacePath(url: string) {
    history.replaceState(null, '', url)
    setPathname(location.pathname)
  }

  function navigate(path: string) {
    if (location.pathname !== path || location.search) history.pushState(null, '', path)
    updateNavigation(path)
  }

  function go(next: Page) {
    navigate(pagePaths[next])
  }

  function openSettings(next?: SettingsPanel) {
    navigate(next ? settingsPaths[next] : pagePaths.Settings)
  }

  function select(id: string) {
    go('Library')
    setSelected(id)
    setMobileDetail(true)
  }

  function filter(title: string) {
    go('Library')
    setTag(''); setStateFilter(''); setSource(''); setQuery('')
    setBook(title)
    setSelected('')
  }

  function start(snapshot: Library, practiceEntry?: Entry) {
    const entries = practiceEntry ? [practiceEntry] : snapshot.batch.flatMap(id => {
      const entry = snapshot.items.find(item => item.id === id)
      return entry ? [entry] : []
    })
    if (!entries.length) return
    setSession({ entries, attempts: [], practice: !!practiceEntry, initialReviewed: snapshot.reviewed })
    requestAnimationFrame(() => main.current?.focus())
  }

  async function rate(rating: Rating) {
    if (!session) return
    const entry = session.entries[session.attempts.length]
    if (!entry) return
    const event: ReviewEvent = {
      v: 1, id: crypto.randomUUID(), type: 'review', entityId: entry.id, occurredAt: new Date().toISOString(),
      baseRevision: 0, payload: { rating, mode: session.practice ? 'practice' : 'scheduled', schedulerVersion: '5.2.3' },
    }
    if (await queue(event)) setSession({ ...session, attempts: [...session.attempts, event] })
  }

  async function undo() {
    if (!session) return
    const previous = session.attempts.at(-1)
    if (!previous) return
    if (await queue({
      v: 1, id: crypto.randomUUID(), type: 'undo', entityId: previous.entityId, occurredAt: new Date().toISOString(),
      baseRevision: 0, payload: { eventId: previous.id },
    })) setSession({ ...session, attempts: session.attempts.slice(0, -1) })
  }

  async function nextBatch() {
    if (pendingCount || flushing.current) return
    try { start(await refresh()) } catch (error) { setSaveError(describe(error)) }
  }

  async function logout() {
    setSigningOut(true)
    setNotice('')
    try {
      if (saving.current || flushing.current || pendingCount) throw Error('Pending reviews')
      const registration=await navigator.serviceWorker?.getRegistration()
      const subscription=await registration?.pushManager?.getSubscription()
      if(subscription && library){
        const response=await fetch('/api/v1/push-devices',{method:'DELETE',
          headers:{'Content-Type':'application/json','X-Perigee-Reader':library.readerId},
          body:JSON.stringify({endpoint:subscription.endpoint})})
        if(!response.ok) throw new ApiError(response.status,'Could not disconnect notifications.')
        await subscription.unsubscribe()
      }
      await request('logout', {},library?.readerId)
      localStorage.removeItem('perigee-reader')
      await cache.current?.logout()
      cache.current = null
      setLibrary(null)
      setTag(''); setStateFilter(''); setSource(''); setFilterName('')
      setQuery('')
      setBook('')
      setSelected('')
      setSession(undefined)
      setSaveError('')
      replacePath('/sign-in')
    } catch (error) {
      setNotice(describe(error))
    } finally {
      setSigningOut(false)
    }
  }

  async function saveDetails(item:Entry,patch:MeaningPatch,resolves?:string){
    const saved=await queue({v:1,id:crypto.randomUUID(),entityId:item.id,baseRevision:item.revision,patch,resolves})
    if(!saved) throw new ApiError(400,'Could not save details. Check your tags and device storage.')
    setNotice('Changes saved on this device.')
  }

  const undone=new Set(library?.events.flatMap(e=>e.type==='undo'?[e.payload.eventId]:[]))
  const latest=library?.events.findLast(e=>e.type==='review' && !undone.has(e.id))
  const latestWord=library?.items.find(i=>i.id===latest?.entityId)

  const shelf = useMemo(() => sourceBooks(library?.items ?? []), [library?.items])
  const books = [...new Set(shelf.map(({book})=>book.title))]
  const signature = page==='Settings' ? '' : shelf.map(({book})=>bookKey(book)).sort().join('\n')
  function practiseBook(entries:Entry[]) {
    if(!library) return
    const active=entries.filter(entry=>entry.status==='active')
    if(!active.length) {
      const title=entries[0]?.capture.book?.title
      if(title) filter(title)
      setNotice('This book has no active words to practise.')
      return
    }
    setNotice('')
    setSession({entries:active,attempts:[],practice:true,initialReviewed:library.reviewed})
    window.scrollTo(0,0)
    requestAnimationFrame(()=>main.current?.focus())
  }
  const filtered = library?.items.filter(item =>
    (stateFilter ? item.status===stateFilter : item.status!=='trash') &&
    (!tag || item.tags.includes(tag)) &&
    item.occurrences.some(c=>(!book || c.book?.title===book) && (!source || source===c.source)) &&
    [item.lemma,item.definition,...item.tags,...item.occurrences.flatMap(c=>[c.word,c.book?.title,c.book?.author])]
      .some(value => value?.toLowerCase().includes(query.trim().toLowerCase()))) ?? []
  function applyFilter(value?:SavedFilter){
    setQuery(value?.query??'');setBook(value?.book??'');setStateFilter(value?.status??'')
    setSource(value?.source??'');setTag(value?.tag??'');setFilterName(value?.name??'')
  }
  async function saveFilter(remove=false){
    if(!library) return
    try{
      if(remove){
        const response=await fetch('/api/v1/filters/'+encodeURIComponent(filterName),{method:'DELETE',headers:{'X-Perigee-Reader':library.readerId}})
        if(!response.ok) throw new ApiError(response.status,'Unable to remove filter.')
        setFilterName('')
      } else await request('filters',{name:filterName.trim(),query,book,status:stateFilter,tag,source},library.readerId)
      await refresh()
    }catch(error){setNotice(describe(error))}
  }
  function filteredSession(practice:boolean){
    if(!library) return
    const active=filtered.filter(item=>item.status==='active')
    const {batch}=dailyQueue({events:library.events,now:new Date(),timeZone:library.timeZone,
      candidates:library.items.map(item=>({meaningId:item.id,capturedAt:item.capture.capturedAt})),
      eligibleMeaningIds:new Set(active.map(item=>item.id))})
    const entries=practice?active.slice(0,5):active.filter(item=>batch.includes(item.id)).sort((a,b)=>batch.indexOf(a.id)-batch.indexOf(b.id))
    if(!entries.length){setNotice('No matching words are ready.');return}
    setSession({entries,attempts:[],practice,initialReviewed:library.reviewed})
  }
  const detail = filtered.find(word => word.id === selected) ?? filtered[0]

  const [showSaving, setShowSaving] = useState(false)
  const pending = pendingCount > 0
  useEffect(() => {
    if (!pending) {
      setShowSaving(false)
      return
    }
    const timer = window.setTimeout(() => setShowSaving(true), 350)
    return () => window.clearTimeout(timer)
  }, [pending])

  const [offline, setOffline] = useState(!navigator.onLine)
  const [feedback, setFeedback] = useState('')
  const retrying = feedback === 'Retrying…'
  useEffect(() => {
    if (!feedback || retrying) return
    const timer = window.setTimeout(() => setFeedback(''), 2500)
    return () => window.clearTimeout(timer)
  }, [feedback, retrying])

  async function retrySave() {
    if (retrying) return
    setFeedback('Retrying…')
    const queued = outbox.current.length > 0
    const result = flushing.current ?? (queued ? flush() : refresh().then(
      () => { recovering.current = false; setSaveError(''); return true },
      error => { setSaveError(describe(error)); return false }
    ))
    const [ok] = await Promise.all([result, new Promise(resolve => setTimeout(resolve, 400))])
    setFeedback(ok ? (queued ? 'Changes synced' : 'Library refreshed') : 'Retry failed')
  }

  const synced = feedback === 'Changes synced' || feedback === 'Library refreshed'
  const status = retrying ? 'Syncing' : offline ? 'Offline' : saveError ? 'Sync issue'
    : pending ? (showSaving ? 'Syncing' : '') : synced ? feedback : ''

  return <div className={library ? 'shell' : 'signed-out'}>
    {library && <div className="sync-announcement" role="status">{status}</div>}
    <header className="header">
      {library ? <button className="brand" onClick={() => go('Today')} aria-label="Perigee Home"><Orbit className="brand-mark" /><span>Perigee</span></button> :
        <div className="brand"><Orbit className="brand-mark" />Perigee</div>}
      {library && <>
        <nav aria-label="Main navigation">{pages.map(destination => <button key={destination} aria-current={page === destination && !session ? 'page' : undefined} onClick={() => go(destination)}><Icon name={icons[destination]} />{destination === 'Capture' ? 'Add word' : destination}</button>)}</nav>
        {!!books.length && <div className="sources"><span className="eyebrow">Source books</span>
          {books.map((title, index) => <button key={title} className={page === 'Library' && book === title ? 'selected' : ''} onClick={() => filter(title)}><i data-spine={index % 3} />{title}</button>)}
        </div>}
      </>}
      <div className="account">
        {library && !status && <span className="sync-space" aria-hidden="true" />}
        {library && status && <>
          <button className="icon-button sync-orbit" data-state={status === 'Syncing' ? 'busy' : synced && !offline && !saveError ? 'done' : 'warning'}
            popoverTarget="sync-details" aria-label={status + ' — sync details'}>
            <svg width="28" height="28" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              <circle cx="16" cy="16" r="11.5" opacity=".55" />
              <g className="satellite"><circle cx="23" cy="7" r="2.5" fill="currentColor" stroke="none" /></g>
              {status === 'Offline' ? <path d="M10 22 22 10"/> : status === 'Sync issue' ? <path d="M16 10v7m0 4v.5"/>
                : status === 'Syncing' ? <circle cx="16" cy="16" r="4" fill="currentColor"/> : <path className="sync-check" d="m10 16 4 4 8-9"/>}
            </svg>
          </button>
          <div popover="auto" id="sync-details">
            <strong>{status === 'Offline' ? 'You’re offline' : status}</strong>
            {offline && <p>Perigee will try again when you’re back online.</p>}
            {!offline && saveError && <p>{saveError}</p>}
            {pending && <p>{pendingCount} {pendingCount === 1 ? 'change' : 'changes'} waiting to sync</p>}
            {(offline || saveError || retrying) && <button className="link" disabled={retrying} onClick={retrySave}>Try now</button>}
            <span role="status">{!synced && feedback}</span>
          </div>
        </>}
        {library && <button className="avatar" aria-label="Account settings" onClick={() => go('Settings')}><Icon name="account" /></button>}
        <button className="icon-button" onClick={() => setTheme(dark ? 'light' : 'dark')} aria-label={dark ? 'Use light theme' : 'Use dark theme'}><Icon name={dark ? 'sun' : 'moon'} /></button>
      </div>
    </header>
    <main ref={main} className={session ? 'review-main' : ''} tabIndex={-1}>
      {library === undefined && (loadError ? <div role="alert"><p>{loadError}</p><button className="secondary" onClick={load}>Try again</button></div> : <p role="status">Opening Perigee…</p>)}
      {library === null && <Auth />}
      {library && <BookSources key={library.readerId} readerId={library.readerId} signature={signature}>
        {notice && <p className="notice" role="status">{notice}</p>}
        {session ? <Review backLabel={page==='Today' ? 'Today' : mobileDetail ? 'Word' : 'Library'} entries={session.entries} step={session.attempts.length} previous={session.attempts.at(-1)?.payload.rating as Rating | undefined}
          leave={() => { setSession(undefined); requestAnimationFrame(() => main.current?.focus()) }}
          rate={rate} undo={undo} practice={session.practice} next={nextBatch} today={library.reviewed} goal={library.goal}
          more={!session.practice && !pendingCount && library.batch.some(id => !session.entries.some(item => item.id === id))} />
        : page === 'Today' ? <Dashboard library={library} shelf={shelf} practiseBook={practiseBook}
          start={() => { start(library) }} browse={() => go('Library')} select={select} showActivity={() => go('Activity')} />
        : page === 'Library' ? <>
          <div className="spread library-heading"><h1>Library</h1><button className="link" onClick={() => go('Capture')}>＋ Add word</button></div>
          <div className={'splitview' + (mobileDetail && detail ? ' viewing-word' : '')}>
            <section className="word-list">
              <div className="filters"><label>Search words<input type="search" placeholder="Word, meaning or book" value={query} onChange={event => setQuery(event.target.value)} /></label>
                <label>State<select value={stateFilter} onChange={event=>setStateFilter(event.target.value as SavedFilter['status'])}>
                  <option value="">All except trash</option>
                  {['active','known','suspended','ignored','trash'].map(s=><option key={s} value={s}>{s}</option>)}
                </select></label>
                <label>Source book<select value={book} onChange={event => setBook(event.target.value)}><option value="">All books</option>{books.map(title => <option key={title}>{title}</option>)}</select></label></div>
              <details><summary>Collections and practice</summary>
                <label>Tag<select value={tag} onChange={e=>setTag(e.target.value)}><option value="">All tags</option>
                  {[...new Set(library.items.flatMap(i=>i.tags))].sort().map(t=><option key={t}>{t}</option>)}</select></label>
                <label>Source<select value={source} onChange={e=>setSource(e.target.value as SavedFilter['source'])}>
                  <option value="">All sources</option><option value="manual">Manual</option><option value="koreader">KOReader</option><option value="import">Import</option></select></label>
                <label>Collection name<input maxLength={64} value={filterName} onChange={e=>setFilterName(e.target.value)}/></label>
                <button className="secondary" disabled={!filterName.trim()} onClick={()=>saveFilter()}>Save filters</button>
                <button className="link" onClick={()=>applyFilter()}>Clear</button>
                {library.filters?.map(f=><p key={f.name}><button className="link" onClick={()=>applyFilter(f)}>{f.name}</button>
                  {filterName===f.name&&<button className="secondary" onClick={()=>saveFilter(true)}>Remove collection</button>}</p>)}
                <p><button className="secondary" onClick={()=>filteredSession(false)}>Review matching words</button>
                <button className="link" onClick={()=>filteredSession(true)}>Free practice</button></p>
              </details>
              {filtered.length ? <WordRows relativeDate items={filtered} select={select} selected={detail?.id} /> : <p>{library.items.length ? 'No words match your search.' : 'Your library is empty.'}</p>}
            </section>
            {detail && <div className="inspector"><button className="mobile-back link" onClick={() => { setMobileDetail(false); main.current?.focus() }}>‹　Library</button><WordDetails item={detail} practice={() => start(library, detail)} />
              {library.conflicts.filter(e=>e.entityId===detail.id).map(e=><section className="notice" key={e.id}>
                <h3>Another version</h3><p>{e.patch.definition}</p><p>{e.patch.status} · {e.patch.tags.join(', ')}</p>
                <button className="secondary" onClick={()=>void saveDetails(detail,e.patch,e.id).catch(err=>setNotice(describe(err)))}>Use this version</button>
                <button className="link" onClick={()=>void saveDetails(detail,{definition:detail.definition,status:detail.status,tags:detail.tags},e.id).catch(err=>setNotice(describe(err)))}>Keep current</button>
              </section>)}
              <details><summary>Edit meaning and tags</summary><MeaningEditor key={detail.id} item={detail} save={patch=>saveDetails(detail,patch)} /></details></div>}
          </div>
        </> : page === 'Activity' ? <section className="form-page"><span className="eyebrow">Review history</span><h1>Learning activity</h1><Heatmap library={library} annual />
          {!!library.adjustedTimes?.length && <p className="notice">Some reviews were dated in the future. Perigee used the server receipt time. Check the clock on your device.</p>}
          {latest && latestWord && <button className="secondary" onClick={()=>void queue({
            v:1,id:crypto.randomUUID(),type:'undo',entityId:latest.entityId,baseRevision:0,
            occurredAt:new Date().toISOString(),payload:{eventId:latest.id}
          })}>Undo last rating for {latestWord.lemma}</button>}</section>
        : page === 'Capture' ? <CaptureForm readerId={library.readerId} saved={async () => { await refresh(); go('Library'); applyFilter(); setSelected(''); setNotice('Word saved.') }} />
        : <Settings key={library.readerId} readerId={library.readerId} panel={panel} openPanel={openSettings} refresh={refresh} signOut={
          <button className="secondary sign-out" onClick={logout} disabled={signingOut || pendingCount > 0}>{signingOut ? 'Signing out…' : 'Sign out'}</button>
        }>
          <label>Appearance<select value={theme} onChange={event => setTheme(event.target.value as Theme)}><option value="system">Follow system</option><option value="light">Equinox · Light</option><option value="dark">Eclipse · Dark</option></select></label>
        </Settings>}
      </BookSources>}
    </main>
  </div>
}

createRoot(document.getElementById('root')!).render(<App />)

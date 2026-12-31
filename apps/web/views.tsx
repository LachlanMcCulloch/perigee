import { BulkCapture } from './bulk'
import { activity } from '../../packages/scheduling/activity.ts'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError, describe, request, write } from './api'
import type { Capture, Entry, Library } from './api'
import { Passage } from './review'
import { Orbit } from './visuals'

export function Auth({ ready }: { ready: () => Promise<void> }) {
  const [setup, setSetup] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const [visible, setVisible] = useState(false)
  const [caps, setCaps] = useState(false)
  const [invalid, setInvalid] = useState('')

  function clearError() {
    setError('')
    setInvalid('')
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    const credentials = { username: String(fields.get('username')).trim(), password: String(fields.get('password')) }
    function reject(field: string, message: string) {
      setInvalid(field)
      setError(message)
      form.querySelector<HTMLInputElement>(`[name="${field}"]`)?.focus()
    }
    if (!credentials.username) return reject('username', 'Enter your username.')
    if (!/^[a-z0-9][a-z0-9_.@-]{0,127}$/.test(credentials.username.toLowerCase())) {
      return reject('username', 'Start with a letter or number. Use up to 128 characters including A–Z, 0–9, dots, underscores, @ or hyphens. No spaces.')
    }
    if (!credentials.password) return reject('password', 'Enter your password.')
    if (credentials.password.length < 12 || credentials.password.length > 256) {
      return reject('password', 'Use a password with 12 to 256 characters.')
    }
    if (setup && !String(fields.get('bootstrapToken')).trim()) {
      return reject('bootstrapToken', 'Enter the bootstrap token from your setup file.')
    }
    let accepted = false
    setBusy(true)
    clearError()
    try {
      await request(setup ? 'setup' : 'sessions', setup ? {
        ...credentials,
        bootstrapToken: String(fields.get('bootstrapToken')).trim(),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      } : credentials)
      accepted = true
      setVisible(false)
      setSetup(false)
      await ready()
    } catch (error) {
      const status = error instanceof ApiError ? error.status : 0
      if (accepted) {
        setError(status === 401
          ? 'Your details were accepted, but your session could not be verified. Open Perigee in its own tab, allow cookies for this site and sign in again.'
          : 'Your details were accepted, but your library could not load. Check your connection and reload the page.')
      } else if (status === 401 && !setup) {
        setError('Incorrect username or password. Check the spelling and capital letters in your password. Include any spaces you used during setup.')
      } else if (status === 429) {
        setError('Too many attempts. Wait a minute before trying again.')
      } else if (status >= 500) {
        setError('Perigee is temporarily unavailable. Try again in a few minutes.')
      } else if (status === 403 && (!setup || (error instanceof ApiError && error.message.includes('same origin')))) {
        setError('Perigee could not verify this page’s address. Open the original link in a new tab. If this continues, ask the administrator to check the site address.')
      } else if (setup && status === 409) {
        setError('Setup is already complete. Choose Back to sign in and use your existing username and password.')
      } else {
        setError(describe(error))
      }
    } finally {
      setBusy(false)
    }
  }

  return <section className="auth-card">
    <Orbit />
    <span className="eyebrow">Words worth returning to</span>
    <h1>{setup ? 'Set up Perigee' : 'Sign in to Perigee'}</h1>
    <form onSubmit={submit} noValidate onChange={clearError}>
      <label>Username<input autoComplete="username" autoCapitalize="none" spellCheck={false} name="username" required
        aria-invalid={invalid === 'username'} aria-describedby={invalid === 'username' ? 'auth-error' : undefined} /></label>
      <div className="password-field">
        <label htmlFor="password">Password</label>
        <button className="link" type="button" onClick={() => setVisible(!visible)}>{visible ? 'Hide password' : 'Show password'}</button>
        <input id="password" autoComplete={setup ? 'new-password' : 'current-password'} type={visible ? 'text' : 'password'}
          name="password" required autoCapitalize="none" spellCheck={false} aria-invalid={invalid === 'password'}
          aria-describedby={invalid === 'password' ? 'password-hint auth-error' : 'password-hint'}
          onKeyDown={e => setCaps(e.getModifierState('CapsLock'))} onKeyUp={e => setCaps(e.getModifierState('CapsLock'))}
          onBlur={() => setCaps(false)} />
        <small id="password-hint">Use 12 to 256 characters. Passwords are case-sensitive.</small>
        {caps && <small role="status">Caps Lock is on.</small>}
      </div>
      {setup && <label>Bootstrap token<input autoComplete="off" type="password" name="bootstrapToken" required
        aria-invalid={invalid === 'bootstrapToken'} aria-describedby={invalid === 'bootstrapToken' ? 'auth-error' : undefined} /></label>}
      {error && <p className="notice" id="auth-error" role="alert">{error}</p>}
      <button className="primary" disabled={busy}>{busy ? 'Connecting…' : setup ? 'Create account' : 'Sign in'}</button>
    </form>
    <button className="link" onClick={() => { setSetup(!setup); setVisible(false); clearError() }} disabled={busy}>
      {setup ? 'Back to sign in' : 'First-time setup'}
    </button>
  </section>
}

export function CaptureForm({ saved,readerId }: { readerId:string; saved: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [pending, setPending] = useState<Capture>()
  const [accepted, setAccepted] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    const get = (key: string) => String(fields.get(key) ?? '').trim()
    const item: Capture = pending ?? {
      v: 1,
      id: crypto.randomUUID(),
      capturedAt: new Date().toISOString(),
      source: 'manual',
      word: get('word'),
      ...(get('definition') && { definition: get('definition') }),
      ...(get('book') && { book: { title: get('book') } }),
      ...((get('before') || get('after')) && { context: { before: get('before') ? get('before') + ' ' : '', after: get('after') ? ' ' + get('after') : '' } }),
    }
    if (!item.word) {
      setNotice('Enter a word.')
      return
    }
    setBusy(true)
    setNotice('')
    setPending(item)
    try {
      if (!accepted) {
        await write('captures', item,readerId)
        setAccepted(true)
      }
      await saved()
      form.reset()
      setPending(undefined)
      setAccepted(false)
    } catch (error) {
      setNotice(describe(error))
    } finally {
      setBusy(false)
    }
  }

  return <section className="form-page">
    <span className="eyebrow">Library</span><h1>Add a word</h1>
    <BulkCapture readerId={readerId} saved={saved} />
    <form onSubmit={submit}>
      <label>Word<input name="word" maxLength={256} required readOnly={!!pending} /></label>
      <label>Definition <small>optional</small><textarea name="definition" rows={3} maxLength={8192} readOnly={!!pending} /></label>
      <label>Book title <small>optional</small><input name="book" maxLength={256} readOnly={!!pending} /></label>
      <fieldset><legend>Reading context <small>optional</small></legend>
        <label>Before the word<textarea name="before" rows={2} maxLength={8191} readOnly={!!pending} /></label>
        <label>After the word<textarea name="after" rows={2} maxLength={8191} readOnly={!!pending} /></label>
      </fieldset>
      {notice && <p className="notice" role="alert">{notice}</p>}
      <button className="primary" disabled={busy}>{busy ? 'Saving…' : accepted ? 'Refresh library' : pending ? 'Retry saving' : 'Save word'}</button>
    </form>
  </section>
}

export function WordRows({ items, select, selected }: { items: Entry[]; select: (id: string) => void; selected?: string }) {
  return items.map(item => <button key={item.id} onClick={() => select(item.id)} className={'word-row' + (item.id === selected ? ' selected' : '')} aria-current={item.id === selected || undefined}>
    <span>{item.lemma}</span><small>{item.capture.book?.title ?? (item.capture.source === 'manual' ? 'Manual entry' : '')}　›</small>
  </button>)
}

export function WordDetails({ item, practice }: { item: Entry; practice: () => void }) {
  return <section className="word-details">
    <h1 className="term">{item.lemma}</h1>
    {item.partOfSpeech && <span className="eyebrow">{item.partOfSpeech}</span>}
    <p className="definition">{item.definition || 'No definition available.'}</p>
    <Passage entry={item} />
    {item.capture.book && <cite>{item.capture.book.title}</cite>}
    <button className="secondary" onClick={practice}>Practise this word →</button>
  </section>
}

export function Heatmap({ library, annual=false }: { library: Library, annual?:boolean }) {
  const stats=activity(library.events,library.timeZone,new Date())
  const shown=stats.days.slice(annual ? 0 : -126)
  return <>
    <div className="heatmap" style={annual?{gridTemplateColumns:'repeat(53,minmax(0,1fr))',gap:2}:undefined}
      role="img" aria-label={stats.lifetime+' active days recorded. Chart shows the last '+shown.length+' days.'}>
      {shown.map(({date,count})=><span key={date} className={count?'active':''} title={date+' · '+count+' reviews'} />)}
    </div>
    <p className="dim">{stats.current} day streak · {stats.lifetime} active days</p>
    {annual && <p>Longest streak {stats.longest} days · {stats.week} of the last 7 days · {stats.month} of the last 30 days</p>}
  </>
}

export function Dashboard({ library, start, browse, select, books, filter, showActivity }: {
  library: Library
  start: () => void
  browse: () => void
  select: (id: string) => void
  books: string[]
  filter: (book: string) => void
  showActivity: () => void
}) {
  const hour = new Date().getHours()
  return <>
    <span className="eyebrow">Today</span>
    <h1>Good {hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'}</h1>
    <div className="dashboard-grid">
      <div className="goal">
        <Orbit />
        <span className="eyebrow">Daily goal</span>
        <div className="big">{library.reviewed}<small>of {library.goal}</small></div>
        <progress aria-label="Daily review goal" value={Math.min(library.reviewed, library.goal)} max={library.goal} />
        <button className="primary" onClick={library.batch.length ? start : browse}>{library.batch.length ? 'Continue review　→' : 'Browse library　→'}</button>
        {!library.batch.length && <p className="dim">{library.items.length ? 'You’re caught up for today.' : 'Add a word to begin your collection.'}</p>}
      </div>
      <section className="recent">
        <div className="spread"><h2 className="eyebrow">Recent discoveries</h2><button className="link" onClick={browse}>View all　›</button></div>
        {library.items.length ? <WordRows select={select} items={library.items.slice(0, 4)} /> : <p>Your saved words will appear here.</p>}
      </section>
      <dl className="metrics">
        <div><dt>Words saved</dt><dd>{library.items.length}</dd></div>
        <div><dt>In review</dt><dd>{library.items.filter(item => item.dueAt).length}</dd></div>
        <div><dt>Active days</dt><dd>{activity(library.events,library.timeZone,new Date()).lifetime}</dd></div>
      </dl>
    </div>
    <div className="lower">
      <section><div className="spread"><h2 className="eyebrow">From your books</h2><button className="link" onClick={browse}>Browse library　›</button></div>
        {books.length ? <div className="shelf">{books.slice(0, 3).map(book => <button key={book} onClick={() => filter(book)}><span className="cover">{book}</span><small>{library.items.filter(item => item.capture.book?.title === book).length} words</small></button>)}</div> : <p>Save a word with a book title to start your bookshelf.</p>}
      </section>
      <section><div className="spread"><h2 className="eyebrow">Learning activity</h2><button className="link" onClick={showActivity}>View activity　›</button></div><Heatmap library={library} /></section>
    </div>
  </>
}

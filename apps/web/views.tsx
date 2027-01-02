import { BookSource, CoverArt, bookKey, type sourceBooks } from './sources'
import { BulkCapture } from './bulk'
import { activity } from '../../packages/scheduling/activity.ts'
import { authIssue, FieldError } from './validation'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError, describe, request, write } from './api'
import type { Capture, Entry, Library } from './api'
import { Passage } from './review'
import { addedLabel, addedTitle } from './dates'
import { Orbit } from './visuals'
import { signInDestination } from './routes.ts'

export function Auth() {
  const [setup, setSetup] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const [visible, setVisible] = useState(false)
  const [caps, setCaps] = useState(false)
  const [issues, setIssues] = useState<Record<string, string>>({})
  const [canCreate, setCanCreate] = useState(false)
  const [system, setSystem] = useState(false)

  function check(input: HTMLInputElement, reveal: boolean) {
    const message = authIssue(input.name, input.value)
    input.setCustomValidity(message)
    if (reveal || issues[input.name]) setIssues(old => ({ ...old, [input.name]: message }))
    if (setup) setCanCreate(!!input.form?.matches(':valid'))
  }

  function field(name: string) {
    return {
      name, required: true, readOnly: busy,
      'aria-invalid': !!issues[name],
      'aria-describedby': issues[name] ? name + '-error' : name === 'bootstrapToken' ? 'setup-help' : undefined,
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    const fields = new FormData(form)
    const credentials = { username: String(fields.get('username')).trim(), password: String(fields.get('password')) }
    for (const input of form.querySelectorAll('input')) check(input, true)
    if (!form.reportValidity()) return
    let accepted = false
    setBusy(true)
    setError('')
    try {
      const account = await request<{ readerId: string }>(setup ? 'setup' : 'sessions', setup ? {
        ...credentials,
        bootstrapToken: String(fields.get('bootstrapToken')).trim(),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      } : credentials)
      accepted = true
      // Confirm the cookie before leaving the form, then discard the login document.
      const session = await request<{ readerId: string }>('session')
      if (session.readerId !== account.readerId) throw new ApiError(401, 'Session mismatch')
      window.location.replace(signInDestination(window.location.search))
    } catch (error) {
      if (accepted) {
        setVisible(false)
        setSetup(false)
      }
      const status = error instanceof ApiError ? error.status : 0
      setSystem(accepted || !status || status >= 500 || status === 429)
      if (setup && !accepted && error instanceof ApiError && error.code === 'invalid_bootstrap_token') {
        setIssues({ bootstrapToken: 'This setup key is invalid. Check the latest key and try again.' })
        setCanCreate(false)
        const token = form.querySelector<HTMLInputElement>('[name=bootstrapToken]')
        token?.setCustomValidity('Invalid setup key')
        token?.focus()
      } else if (accepted) {
        setError(status === 401
          ? 'Your details were accepted, but your session could not be verified. Open Perigee in its own tab, allow cookies for this site and sign in again.'
          : 'Your details were accepted, but your library could not load. Check your connection and reload the page.')
      } else if (status === 401 && !setup) {
        setError('Incorrect username or password. Check the spelling and capital letters in your password. Include any spaces you used during setup.')
      } else if (status === 429) {
        setError('Too many attempts. Wait a minute before trying again.')
      } else if (status >= 500) {
        setError('Perigee is temporarily unavailable. Try again in a few minutes.')
      } else if (error instanceof ApiError && error.code === 'disabled') {
        setError('This account is disabled. Contact your administrator to restore access.')
      } else if (status === 403 && (!setup || (error instanceof ApiError && error.message.includes('same origin')))) {
        setError('Perigee could not verify this page’s address. Open the original link in a new tab. If this continues, ask the administrator to check the site address.')
      } else if (setup && status === 409) {
        setError('Setup is already complete. Choose Back to sign in and use your existing username and password.')
      } else {
        setError(describe(error))
      }
      setBusy(false)
    }
  }

  return <section className="auth-card">
    <Orbit />
    <span className="eyebrow">Words worth returning to</span>
    <h1>{setup ? 'Set up Perigee' : 'Sign in to Perigee'}</h1>
    <form onSubmit={submit}
      onInput={event => {
        if (event.target instanceof HTMLInputElement) {
          setError('')
          check(event.target, false)
        }
      }}
      onBlur={event => {
        if (event.target instanceof HTMLInputElement && !(event.target.validity.customError && issues[event.target.name])) check(event.target, true)
      }}
      onInvalid={event => {
        event.preventDefault()
        const input = event.target
        if (input instanceof HTMLInputElement) {
          if (!input.validity.customError) check(input, true)
          else setIssues(old => ({ ...old, [input.name]: input.validationMessage }))
          input.form?.querySelector<HTMLInputElement>('input:invalid')?.focus()
        }
      }}>
      <div className="auth-field">
        <label htmlFor="username">Username</label>
        <input id="username" autoComplete="username" autoCapitalize="none" spellCheck={false} {...field('username')} />
        <FieldError name="username" message={issues.username} />
      </div>
      <div className="password-field">
        <label htmlFor="password">Password</label>
        <button className="link" type="button" onClick={() => setVisible(!visible)}>{visible ? 'Hide password' : 'Show password'}</button>
        <input id="password" autoComplete={setup ? 'new-password' : 'current-password'} type={visible ? 'text' : 'password'}
          {...field('password')} autoCapitalize="none" spellCheck={false}
          onKeyDown={e => setCaps(e.getModifierState('CapsLock'))} onKeyUp={e => setCaps(e.getModifierState('CapsLock'))}
          onBlur={() => setCaps(false)} />
        <FieldError name="password" message={issues.password} />
        {caps && <small role="status">Caps Lock is on.</small>}
      </div>
      {setup && <div className="auth-field">
        <label htmlFor="bootstrapToken">Setup key</label>
        <input id="bootstrapToken" autoComplete="off" data-1p-ignore="true" type="password" {...field('bootstrapToken')} />
        <small id="setup-help">Only the first administrator needs this key. If you started Perigee locally, copy it from the terminal. Otherwise, ask whoever runs your server.</small>
        <FieldError name="bootstrapToken" message={issues.bootstrapToken} />
      </div>}
      {error && <p className="notice" data-system={system} id="auth-error" role="alert">{error}</p>}
      <button className="primary" disabled={busy || (setup && !canCreate)} aria-busy={busy}>{busy ? 'Connecting…' : setup ? 'Create account' : 'Sign in'}</button>
    </form>
    <button className="link" onClick={() => { setSetup(!setup); setVisible(false); setIssues({}); setError(''); setCanCreate(false) }} disabled={busy}>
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

export function WordRows({ items, select, selected, relativeDate }: { items: Entry[]; select: (id: string) => void; selected?: string; relativeDate?: boolean }) {
  return items.map(item => <button key={item.id} onClick={() => select(item.id)} className={'word-row' + (item.id === selected ? ' selected' : '')} aria-current={item.id === selected || undefined}>
    {item.capture.book ? <CoverArt mini book={item.capture.book}/> :
      <span className="word-initial" aria-hidden="true">{Array.from(item.lemma.trim())[0]?.toUpperCase()}</span>}
    <span className="row-term">{item.lemma}</span><small>{item.capture.book?.title ?? (item.capture.source === 'manual' ? 'Manual entry' : 'No book')}{item.addedAt && <> · {relativeDate ? addedLabel(item.addedAt) : 'Added '+addedTitle(item.addedAt)}</>}　›</small>
  </button>)
}

export function WordDetails({ item, practice }: { item: Entry; practice: () => void }) {
  return <section className="word-details">
    <div className="word-heading"><h1 className="term">{item.lemma}</h1>{item.addedAt && <time className="added-date" dateTime={item.addedAt}>Added {addedTitle(item.addedAt)}</time>}</div>
    {item.partOfSpeech && <span className="eyebrow">{item.partOfSpeech}</span>}
    <p className="definition">{item.definition || 'No definition available.'}</p>
    <Passage entry={item} />
    <BookSource book={item.capture.book} link/>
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

export function Dashboard({ library, start, browse, select, shelf, practiseBook, showActivity }: {
  library: Library
  start: () => void
  browse: () => void
  select: (id: string) => void
  shelf: ReturnType<typeof sourceBooks>
  practiseBook: (entries: Entry[]) => void
  showActivity: () => void
}) {
  const [expanded, setExpanded] = useState(false)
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
      <section><div className="spread"><h2 className="eyebrow">From your books</h2>
          {shelf.length > 3
            ? <button className="link" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? 'Show fewer' : 'All books (' + shelf.length + ')'}</button>
            : <button className="link" onClick={browse}>Browse library　›</button>}</div>
        {shelf.length ? <div className="shelf">{(expanded ? shelf : shelf.slice(0,3)).map(({book,entries}) =>
          <button key={bookKey(book)} aria-label={'Practise words from '+book.title+(book.author?' by '+book.author:'')} onClick={()=>practiseBook(entries)}>
            <CoverArt book={book}/>
            <small>{entries.length} {entries.length===1?'word':'words'}</small>
          </button>)}</div> : <p>Save a word with a book title to start your bookshelf.</p>}
      </section>
      <section><div className="spread"><h2 className="eyebrow">Learning activity</h2><button className="link" onClick={showActivity}>View activity　›</button></div><Heatmap library={library} /></section>
    </div>
  </>
}

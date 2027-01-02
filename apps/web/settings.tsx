import { lazy, Suspense, useEffect, useState, type ReactNode, type FormEvent } from 'react'
import { request, describe } from './api'
import type { SettingsPanel } from './routes.ts'

import { Notifications } from './notifications'
import { Devices } from './devices'
import { Transfer } from './transfer'

const Books = lazy(()=>import('./books').then(module=>({default:module.Books})))

type Profile = { id: string; username: string; role: 'admin' | 'reader' }
type Account = Profile & { disabled: number }
const labels = {
  create: 'Create account', reset: 'Reset password', revoke: 'Revoke sessions',
  enable: 'Enable account', disable: 'Disable account', promote: 'Make administrator',
  demote: 'Make reader', delete: 'Delete account',
}
type Action = keyof typeof labels
const warnings: Record<Action,string> = {
  create: 'New readers start with a private, empty library.',
  reset: 'This replaces the local password, signs out all sessions and disconnects reading devices.',
  revoke: 'This signs out all sessions and disconnects reading devices. The reader can sign in again.',
  enable: 'This restores sign-in access. Reading devices must be paired again.',
  disable: 'This blocks sign-in and disconnects reading devices. The library is preserved.',
  promote: 'Administrators can manage all other accounts. This reader will need to sign in again.',
  demote: 'This removes administrator access and signs the reader out.',
  delete: 'This permanently removes the account, library, review history and imports from the server. Backups and offline copies may remain.',
}

function Accounts({readerId}:{readerId:string}) {
  const [rows,setRows] = useState<Account[]>()
  const [target,setTarget] = useState<Account>()
  const [action,setAction] = useState<Action>()
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [notice,setNotice] = useState('')
  const path = 'admin/readers'
  const load = () => request<Account[]>(path,undefined,readerId).then(setRows).catch(e=>{
    setRows(undefined)
    setError(describe(e))
  })
  useEffect(()=>{ void load() },[readerId])

  function select(row?:Account, next?:Action) {
    setError('')
    setNotice('')
    setAction(next)
    setTarget(row)
  }
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!action || busy) return
    const fields = new FormData(event.currentTarget)
    const password = fields.get('password')
    if (password !== fields.get('repeat')) return setError('The passwords do not match.')
    const body = action === 'create' ? {username:fields.get('username'),password,timezone:Intl.DateTimeFormat().resolvedOptions().timeZone}
      : action === 'reset' ? {action,password} : action === 'delete' ? {action,confirmation:fields.get('confirmation')} : {action}
    setBusy(true)
    setError('')
    try {
      await request(target ? path+'/'+target.id : path,body,readerId)
      select()
      setNotice(action === 'create' ? 'Account created.' : action === 'delete' ? 'Account deleted.' : action === 'revoke' ? 'Sessions revoked.' : 'Account updated.')
      await load()
    } catch(e) { setError(describe(e)) }
    finally { setBusy(false) }
  }

  const options:Action[] = target?.disabled ? ['enable','reset','delete']
    : ['reset','revoke',target?.role === 'admin' ? 'demote' : 'promote','disable','delete']
  return <section>
    {notice && <p role="status">{notice}</p>}
    {target && <h3>{target.username}</h3>}
    {action ? <form onSubmit={submit} autoComplete="off">
      <p>{warnings[action]}</p>
      {action === 'create' && <label>Username<input name="username" required maxLength={128} pattern="[a-zA-Z0-9][a-zA-Z0-9_.@\-]*" data-1p-ignore="true"/>
        <small>Start with a letter or number. You can also use dots, underscores, @ and hyphens.</small></label>}
      {(action === 'create' || action === 'reset') && <>
        <label>New password<input type="password" name="password" required minLength={12} maxLength={256} autoComplete="new-password" data-1p-ignore="true"/>
          <small>Use 12 to 256 characters.</small></label>
        <label>Confirm password<input type="password" name="repeat" required autoComplete="new-password" data-1p-ignore="true"/></label>
      </>}
      {action === 'delete' && <label>Type {target?.username} to confirm<input name="confirmation" required autoCapitalize="none"/></label>}
      <button className={action === 'delete' ? 'primary destructive' : 'primary'} disabled={busy}>{busy ? 'Saving…' : labels[action]}</button>
      <button type="button" className="link" disabled={busy} onClick={()=>select(target)}>Cancel</button>
    </form> : target ? <>
      {options.map(option=><button key={option} className="setting-row" onClick={()=>select(target,option)}>{labels[option]}</button>)}
      <button className="link" onClick={()=>select()}>Back to accounts</button>
    </> : rows ? <>
      <button className="secondary" onClick={()=>select(undefined,'create')}>Create account</button>
      {rows.map(row=><button key={row.id} className="setting-row" disabled={readerId===row.id} onClick={()=>select(row)}>
        <span>{row.username}{row.id===readerId && ' (you)'}</span>
        <small>{row.disabled ? 'Disabled · ' : ''}{row.role==='admin' ? 'Administrator' : 'Reader'}</small>
      </button>)}
    </> : !error && <p>Loading accounts…</p>}
    {error && <p className="notice" role="alert">{error}</p>}
  </section>
}

const panelLabels: Record<SettingsPanel, string> = {
  devices: 'Reading devices',
  notifications: 'Notifications',
  bookorbit: 'BookOrbit',
  transfer: 'Import, export and restore',
  accounts: 'Manage accounts',
}

type SettingsProps = {
  readerId: string
  panel?: SettingsPanel
  openPanel: (panel?: SettingsPanel) => void
  refresh: () => Promise<unknown>
  children: ReactNode
  signOut: ReactNode
}

export function Settings({readerId,panel,openPanel,refresh,children,signOut}:SettingsProps) {
  const [profile,setProfile] = useState<Profile | null>()
  useEffect(()=>{
    let active = true
    const load = () => {
      void request<Profile>('account',undefined,readerId).then(account => {
        if (active) setProfile(account)
      }).catch(() => {
        if (active) setProfile(previous => previous ?? null)
      })
    }
    load()
    window.addEventListener('online', load)
    return () => {
      active = false
      window.removeEventListener('online', load)
    }
  },[readerId])
  const panels:Record<SettingsPanel,ReactNode> = {
    devices: <Devices/>,
    notifications: <Notifications readerId={readerId}/>,
    bookorbit: <Suspense fallback={<p role="status">Loading BookOrbit…</p>}><Books readerId={readerId}/></Suspense>,
    transfer: <Transfer refresh={refresh} readerId={readerId}/>,
    accounts: profile?.role === 'admin' ? <Accounts readerId={readerId}/>
      : profile === undefined ? <p role="status">Checking account access…</p>
      : profile === null ? <p role="alert">Account access is unavailable. Check your connection.</p>
      : <p role="alert">Account management requires an administrator.</p>,
  }
  function open(next?: SettingsPanel) {
    openPanel(next)
    window.scrollTo(0,0)
    requestAnimationFrame(()=>document.querySelector<HTMLElement>('.settings h1')?.focus())
  }
  return <section className="form-page settings">
    {panel && <button className="link" onClick={()=>open()}>‹ All settings</button>}
    <h1 tabIndex={-1}>{panel ? panelLabels[panel] : 'Settings'}</h1>
    {panel ? panels[panel] : <>
      {profile && <p>{profile.username} · {profile.role==='admin' ? 'Administrator' : 'Reader'}</p>}
      {children}
      {(Object.keys(panelLabels) as SettingsPanel[]).filter(name => name !== 'accounts' || profile?.role === 'admin')
        .map(name=><button key={name} className="setting-row" onClick={()=>open(name)}>{panelLabels[name]}<span aria-hidden="true">›</span></button>)}
      <a href="/wordnet-license">WordNet 3.1 licence</a>
      {signOut}
    </>}
  </section>
}

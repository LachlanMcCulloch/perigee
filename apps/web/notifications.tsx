import { useEffect, useState } from 'react'

type Channel = 'webPush' | 'ntfy' | 'smtp'
type Preferences = {
  channels: Channel[]
  timezone: string
  deliveryTime: string
  quietHours: null | { start: string; end: string }
  outstandingReviews: boolean
  missedGoal: boolean
  backupFailure: boolean
}
type Options = { admin: boolean; ntfy: boolean; smtp: boolean; webPush: string | null }
const defaults: Preferences = { channels: [], timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', deliveryTime: '09:00', quietHours: null, outstandingReviews: true, missedGoal: true, backupFailure: true }

async function errorMessage(response: Response) {
  const body = await response.json().catch(() => null)
  return body?.message ?? body?.error?.message ?? 'The request could not be completed.'
}

function applicationKey(value: string): ArrayBuffer {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4)
  const raw = atob(padded)
  const bytes = new Uint8Array(new ArrayBuffer(raw.length))
  for (let index = 0; index < raw.length; index++) bytes[index] = raw.charCodeAt(index)
  return bytes.buffer
}

export function Notifications({ readerId }: { readerId: string }) {
  const [preferences, setPreferences] = useState<Preferences>(defaults)
  const [options, setOptions] = useState<Options | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    void Promise.all([
      fetch('/api/v1/notification-preferences').then(async response => {
        if (!response.ok) throw new Error(await errorMessage(response))
        setPreferences(await response.json() as Preferences)
      }),
      fetch('/api/v1/notification-options').then(async response => {
        if (!response.ok) throw new Error(await errorMessage(response))
        setOptions(await response.json() as Options)
      }),
    ]).then(() => setLoaded(true)).catch(error => setNotice(error instanceof Error ? error.message : 'Could not load notification settings.'))
  }, [])

  function patch(change: Partial<Preferences>) { setPreferences(current => ({ ...current, ...change })) }
  function channel(channel: Channel, enabled: boolean) {
    patch({ channels: enabled ? [...new Set([...preferences.channels, channel])] : preferences.channels.filter(item => item !== channel) })
  }
  function reminder(key: 'outstandingReviews' | 'missedGoal' | 'backupFailure', enabled: boolean) { patch({ [key]: enabled }) }

  async function save() {
    if (!loaded || !options) return
    setBusy(true)
    setNotice('')
    try {
      const currentPush = await navigator.serviceWorker?.ready.then(registration => registration.pushManager?.getSubscription() ?? null).catch(() => null)
      const wantsPush = preferences.channels.includes('webPush')
      if (wantsPush) {
        if (!options.webPush) throw new Error('Web push is not configured by this server.')
        if (!('serviceWorker' in navigator) || !('PushManager' in window)) throw new Error('This browser does not support web push.')
        const registration = await navigator.serviceWorker.ready
        const subscription = currentPush ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: applicationKey(options.webPush) })
        if (!currentPush) {
          const response = await fetch('/api/v1/push-devices', {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Perigee-Reader': readerId }, body: JSON.stringify(subscription),
          })
          if (!response.ok) throw new Error(await errorMessage(response))
        }
      } else if (currentPush) {
        const response = await fetch('/api/v1/push-devices', {
          method: 'DELETE', headers: { 'Content-Type': 'application/json', 'X-Perigee-Reader': readerId }, body: JSON.stringify({ endpoint: currentPush.endpoint }),
        })
        if (!response.ok) throw new Error(await errorMessage(response))
        await currentPush.unsubscribe()
      }
      const response = await fetch('/api/v1/notification-preferences', {
        method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Perigee-Reader': readerId }, body: JSON.stringify(preferences),
      })
      if (!response.ok) throw new Error(await errorMessage(response))
      setNotice('Notification preferences saved.')
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not save notification settings.') }
    finally { setBusy(false) }
  }

  const channelAvailable = (value: Channel) => value === 'webPush' ? !!options?.webPush : value === 'ntfy' ? !!options?.ntfy : !!options?.smtp
  const channelLabel = (value: Channel) => value === 'webPush' ? 'Web push' : value === 'ntfy' ? 'ntfy' : 'Email'

  return <section>
    <h2>Notifications</h2>
    <p>Choose reminders and delivery times. Perigee only saves preferences here; it does not send test messages.</p>
    {options?.admin && <p className="notice">Some delivery options are managed by the server administrator.</p>}
    {loaded && <>
      <fieldset>
        <legend>Delivery channels</legend>
        {(['webPush', 'ntfy', 'smtp'] as const).map(value => <label key={value}>
          <span><input type="checkbox" checked={preferences.channels.includes(value)} disabled={busy || !channelAvailable(value)} onChange={event => channel(value, event.target.checked)} /> {channelLabel(value)}</span>
          {!channelAvailable(value) && <small>Not configured on this server</small>}
        </label>)}
      </fieldset>
      <label>Time zone<input value={preferences.timezone} placeholder="America/New_York" onChange={event => patch({ timezone: event.target.value })} /></label>
      <label>Daily delivery time<input type="time" value={preferences.deliveryTime} onChange={event => patch({ deliveryTime: event.target.value })} /></label>
      <label><span><input type="checkbox" checked={preferences.quietHours !== null} onChange={event => patch({ quietHours: event.target.checked ? { start: '22:00', end: '08:00' } : null })} /> Quiet hours</span></label>
      {preferences.quietHours && <div className="spread">
        <label>Quiet starts<input type="time" value={preferences.quietHours.start} onChange={event => patch({ quietHours: { ...preferences.quietHours!, start: event.target.value } })} /></label>
        <label>Quiet ends<input type="time" value={preferences.quietHours.end} onChange={event => patch({ quietHours: { ...preferences.quietHours!, end: event.target.value } })} /></label>
      </div>}
      <fieldset>
        <legend>Reminders</legend>
        <label><span><input type="checkbox" checked={preferences.outstandingReviews} onChange={event => reminder('outstandingReviews', event.target.checked)} /> Outstanding reviews</span></label>
        <label><span><input type="checkbox" checked={preferences.missedGoal} onChange={event => reminder('missedGoal', event.target.checked)} /> Missed daily goal</span></label>
        <label><span><input type="checkbox" checked={preferences.backupFailure} onChange={event => reminder('backupFailure', event.target.checked)} /> Backup failure</span></label>
      </fieldset>
      <button className="secondary" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save notification preferences'}</button>
    </>}
    {notice && <p role="status">{notice}</p>}
  </section>
}

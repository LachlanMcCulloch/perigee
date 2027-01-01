import { useEffect, useRef, useState } from 'react'
import { describe, request } from './api'

type Choice = { id: number; name: string }
type Props = {
  readerId: string
  currentId?: number
  connectionId?: string
  origin: string
  onConnected: (name: string, id: string) => void
  onCancel?: () => void
}

export function BookOrbitSetup({readerId,currentId,connectionId,origin,onConnected,onCancel}: Props) {
  const [key,setKey] = useState('')
  const [choices,setChoices] = useState<Choice[]>()
  const [selection,setSelection] = useState('')
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const picker = useRef<HTMLSelectElement>(null)
  const selected = choices?.find(item=>String(item.id)===selection)
  const path = 'integrations/bookorbit'
  useEffect(()=>{ if (choices) picker.current?.focus() },[choices])

  async function advance() {
    if (busy) return
    setBusy(true)
    setError('')
    const credentials = {origin,connectionId,apiKey:key.trim() || undefined}
    try {
      if (!choices) {
        const list = await request<Choice[]>(path+'/libraries',credentials,readerId)
        if (!list.length) {
          setError('This key has no visible libraries. Grant it read access to a library in BookOrbit and try again.')
          return
        }
        setSelection(list.length===1 ? String(list[0].id) : '')
        setChoices(list)
        return
      }
      if (!selected) return
      const response = await fetch('/api/v1/'+path,{
        method:'PUT', headers:{'Content-Type':'application/json','X-Perigee-Reader':readerId},
        body:JSON.stringify({...credentials,libraryId:selected.id,name:selected.name}),
      })
      if (!response.ok) {
        const body = await response.json().catch(()=>null)
        setError(body?.message ?? 'Could not connect this library. Try again.')
        return
      }
      setKey('')
      onConnected(selected.name,response.headers.get('X-BookOrbit-Connection') ?? '')
    } catch (e) { setError(describe(e)) }
    finally { setBusy(false) }
  }

  return <form className="orbit-setup" autoComplete="off" onSubmit={event=>{event.preventDefault(); void advance()}}>
    <div className="eyebrow" role="status">Step {choices ? 2 : 1} of 2 · {choices ? 'Choose a library' : 'Connect BookOrbit'}</div>
    {choices ? <label>Library
      <select ref={picker} disabled={busy} required value={selection} onChange={event=>{setSelection(event.target.value); setError('')}}>
        <option value="" disabled>Choose a library</option>
        {choices.map(item=><option key={item.id} value={item.id}>{item.name}{item.id===currentId ? ' (current)' : ''}</option>)}
      </select>
    </label> : <label>Read-only API key
      <input type="password" autoComplete="off" data-1p-ignore="true" required={!currentId} maxLength={512}
        placeholder={currentId ? 'Use saved key' : 'Paste your BookOrbit key'} value={key} disabled={busy}
        onChange={event=>{setKey(event.target.value); setError('')}}/>
      <small>{currentId ? 'Leave blank to use your saved key, or paste a replacement.' : 'Perigee saves this key only when you connect a library.'}</small>
    </label>}
    {error && <p className="notice" role="alert">{error}</p>}
    <button className="primary" disabled={busy || (choices ? !selected : !currentId && !key.trim())}>
      {choices ? busy ? 'Connecting…' : 'Connect library' : busy ? 'Finding libraries…' : 'Find libraries'}
    </button>
    <div className="spread">
      {choices && <button type="button" className="link" disabled={busy} onClick={()=>{setChoices(undefined); setError('')}}>Back</button>}
      {onCancel && <button type="button" className="link" disabled={busy} onClick={onCancel}>Cancel</button>}
    </div>
  </form>
}

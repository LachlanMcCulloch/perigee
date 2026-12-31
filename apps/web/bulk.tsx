import { useState } from 'react'
import { captures } from '@perigee/shared'
import { request,describe,type Capture } from './api'

export function BulkCapture({readerId,saved}:{readerId:string,saved:()=>Promise<void>}){
  const [text,setText]=useState('')
  const [busy,setBusy]=useState(false)
  const [pending,setPending]=useState<Capture[]>()
  const [notice,setNotice]=useState('')
  async function save(){
    const items=pending??text.split(/\r?\n/).map(line=>line.trim()).filter(Boolean).map(line=>{
      const [word,...definition]=line.split('\t')
      return {v:1,id:crypto.randomUUID(),source:'manual',word:word.trim(),capturedAt:new Date().toISOString(),
        ...(definition.length?{definition:definition.join(' ')}:{})}
    })
    const batch=captures.safeParse({v:1,items})
    if(!batch.success) {setNotice('Enter 1–100 words, each up to 256 characters.');return}
    setBusy(true)
    setPending(batch.data.items)
    try{
      const response=await request<{items:{id:string,status:string}[]}>('captures',batch.data,readerId)
      if(!items.every(item=>response.items.some(ack=>ack.id===item.id&&['accepted','duplicate'].includes(ack.status)))){
        setNotice('Some words are still waiting. Retry to check their status.')
        return
      }
      await saved()
    } catch(error){setNotice(describe(error))}
    finally {setBusy(false)}
  }
  return <details><summary>Paste several words</summary>
    <label>One word per line. Add a tab before an optional definition.
      <textarea rows={6} value={text} readOnly={!!pending} onChange={e=>setText(e.target.value)} />
    </label>
    <button className="secondary" disabled={busy} onClick={save}>{pending?'Retry import':'Save words'}</button>
    {notice&&<p role="alert">{notice}</p>}
  </details>
}

import { useEffect, useState } from 'react'
import { request, describe } from './api'

type Device = {id:string,name:string,paired:number,lastSuccess:number|null}
export function Devices() {
  const [devices,setDevices]=useState<Device[]>([])
  const [notice,setNotice]=useState('')
  const [busy,setBusy]=useState(false)
  async function refresh(){setDevices(await request<Device[]>('devices'))}
  useEffect(()=>{void refresh().catch(error=>setNotice(describe(error)))},[])
  async function perform(action:()=>Promise<void>){
    setBusy(true)
    setNotice('')
    try { await action() }
    catch(error){ setNotice(describe(error)) }
    finally {
      try { await refresh() } catch(error){setNotice(describe(error))}
      setBusy(false)
    }
  }
  async function download(){
    const {grant}=await request<{grant:string}>('devices',{name:'KOReader'})
    const response=await fetch('/api/v1/plugin',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({grant})})
    if(!response.ok){
      setNotice('Download failed. Check the server’s PUBLIC_ORIGIN and revoke the unused pairing.')
      return
    }
    const link=document.createElement('a')
    link.href=URL.createObjectURL(await response.blob())
    link.download='perigee.koplugin.zip'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),60000)
    setNotice('Unzip into KOReader’s plugins folder and restart KOReader within 15 minutes. Keep this download private.')
  }
  return <section>
    <h2>Reading devices</h2>
    <p>Each download pairs one device with your library.</p>
    <button className="secondary" disabled={busy} onClick={()=>perform(download)}>Download KOReader plugin</button>
    {notice && <p role="status">{notice}</p>}
    {devices.map(device=><p key={device.id}>{device.name} · {device.id.slice(0,6)} · {device.paired?'Paired':'Waiting for pairing'}
      {device.lastSuccess && ' · '+new Date(device.lastSuccess).toLocaleString()}　<button className="link" disabled={busy} onClick={()=>perform(async()=>{
        if(!confirm('Revoke this device? Unsent lookups will remain on the device.')) return
        const response=await fetch('/api/v1/devices/'+device.id,{method:'DELETE'})
        if(!response.ok) setNotice('Could not revoke this device.')
      })}>Revoke</button></p>)}
  </section>
}

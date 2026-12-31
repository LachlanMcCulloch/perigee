import type { Event } from '@perigee/shared'

// Calendar ordinals are independent of 23/25-hour daylight saving days.
export function activity(events:readonly Event[],timeZone:string,now:Date){
  const calendar=new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'})
  const day=(instant:Date)=>{
    const fields=Object.fromEntries(calendar.formatToParts(instant).map(p=>[p.type,p.value]))
    return Date.UTC(+fields.year,+fields.month-1,+fields.day)/86400000
  }
  const today=day(now)
  const undone=new Set(events.flatMap(e=>e.type==='undo'?[e.payload.eventId]:[]))
  const counts=new Map<number,number>()
  for(const e of events){
    if(e.type!=='review'||undone.has(e.id)) continue
    const ordinal=day(new Date(e.occurredAt))
    if(ordinal<=today) counts.set(ordinal,(counts.get(ordinal)??0)+1)
  }
  let longest=0,run=0,previous=-Infinity
  for(const ordinal of [...counts.keys()].sort((a,b)=>a-b)){
    run=previous===ordinal-1?run+1:1
    previous=ordinal
    longest=Math.max(longest,run)
  }
  const days=Array.from({length:365},(_,i)=>{
    const ordinal=today-364+i
    return {date:new Date(ordinal*86400000).toISOString().slice(0,10),count:counts.get(ordinal)??0}
  })
  const active=(n:number)=>days.slice(-n).filter(d=>d.count>0).length
  return {days,current:previous>=today-1?run:0,longest,lifetime:counts.size,week:active(7),month:active(30)}
}

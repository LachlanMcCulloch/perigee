import { Dexie, type Table } from 'dexie'
import { dailyQueue, replay } from '@perigee/scheduling'
import { event, id, type Event, type Capture } from '@perigee/shared'

export type Library = {
  readerId:string
  timeZone:string
  items:{id:string,lemma:string,definition:string,partOfSpeech:string|null,capture:Capture,dueAt:string|null}[]
  batch:string[]
  reviewed:number
  goal:number
  events:Event[]
}

function project(source:Library, pending:Event[], now:Date):Library {
  const byId=new Map(source.events.map(e=>[e.id,e]))
  for(const item of pending) {
    const existing=byId.get(item.id)
    if(existing && JSON.stringify(event.parse(existing))!==JSON.stringify(event.parse(item))) throw Error('Event conflict')
    byId.set(item.id,item)
  }
  const events=[...byId.values()]
  const changed=new Set(pending.map(e=>e.entityId))
  const items=source.items.map(item=>{
    if(!changed.has(item.id)) return item
    const card=replay(events.filter(e=>e.entityId===item.id))
    return {...item,dueAt:card?.due.toISOString()??null}
  })
  const candidates=items.map(item=>({meaningId:item.id,capturedAt:item.capture.capturedAt}))
  return {...source,items,events,...dailyQueue({events,candidates,now,timeZone:source.timeZone,goal:source.goal})}
}

export class ReaderCache extends Dexie {
  readonly readerId:string
  private declare library:Table<Library,string>
  private declare pending:Table<Event,number>

  constructor(readerId:string) {
    super('perigee-v1-'+id.parse(readerId))
    this.readerId=readerId
    this.version(1).stores({library:'readerId',pending:'++,&id'})
  }

  async update(source?:Library, mutation?:Event, now=new Date()) {
    return this.transaction('rw',this.library,this.pending,async()=>{
      const base=source ?? await this.library.get(this.readerId)
      if(!base || base.readerId!==this.readerId) throw Error('Reader unavailable')
      if(mutation) {
        const item=event.parse(mutation)
        if(!base.items.some(entry=>entry.id===item.entityId)) throw Error('Unknown meaning')
        await this.pending.add(item)
      }
      const pending=await this.pending.toArray()
      const library=project(base,pending,now)
      await this.library.put(library)
      return {library,pending}
    })
  }

  async acknowledge(eventId:string,status:string) {
    if(status!=='accepted' && status!=='duplicate') throw Error('Sync needs attention')
    await this.pending.where('id').equals(eventId).delete()
  }

  async logout() {
    await this.transaction('rw',this.pending,this.library,async()=>{
      if(await this.pending.count()) throw Error('Sync pending reviews before signing out')
      await this.library.clear()
    })
    this.close()
  }
}

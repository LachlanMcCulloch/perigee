import { Dexie, type Table } from 'dexie'
import { dailyQueue, replay } from '@perigee/scheduling'
import { edit, type Edit, type MeaningPatch, event, id, type Event, type Capture } from '@perigee/shared'

export type Entry=MeaningPatch & {
  id:string
  entryId:string
  revision:number
  lemma:string
  partOfSpeech:string|null
  capture:Capture
  addedAt:string
  dueAt:string|null
  occurrences:Capture[]
  senses:{definition:string,partOfSpeech:string,synonyms?:readonly string[]}[]
}
export type Mutation=Event|Edit
export type Library = {
  adjustedTimes?:{id:string,original:string}[]
  filters?:import("@perigee/shared").SavedFilter[]
  conflicts:Edit[]
  readerId:string
  timeZone:string
  items:Entry[]
  batch:string[]
  reviewed:number
  goal:number
  events:Event[]
}

function project(source:Library, pending:Mutation[], now:Date):Library {
  const byId=new Map(source.events.map(e=>[e.id,e]))
  for(const item of pending) {
    if ("patch" in item) continue
    const existing=byId.get(item.id)
    if(existing && source.adjustedTimes?.some(t=>t.id===item.id && t.original===item.occurredAt)) continue
    if(existing && JSON.stringify(event.parse(existing))!==JSON.stringify(event.parse(item))) throw Error('Event conflict')
    byId.set(item.id,item)
  }
  const events=[...byId.values()]
  const changed=new Set(pending.map(e=>e.entityId))
  const items=source.items.map(saved=>{
    let item={...saved,revision:saved.revision??0,status:saved.status??'active',tags:saved.tags??[],
      occurrences:saved.occurrences??[saved.capture],senses:saved.senses??[]}
    for(const action of pending) {
      if('patch' in action && action.entityId===item.id && action.baseRevision===item.revision){
        item={...item,...action.patch,revision:item.revision+1}
      }
    }
    if(!changed.has(item.id)) return item
    const card=replay(events.filter(e=>e.entityId===item.id))
    return {...item,dueAt:card?.due.toISOString()??null}
  })
  const candidates=items.map(item=>({meaningId:item.id,capturedAt:item.capture.capturedAt}))
  const eligibleMeaningIds=new Set(items.filter(i=>i.status==="active").map(i=>i.id))
  return {...source,conflicts:source.conflicts??[],items,events,...dailyQueue({events,candidates,eligibleMeaningIds,now,timeZone:source.timeZone,goal:source.goal})}
}

export class ReaderCache extends Dexie {
  readonly readerId:string
  private declare library:Table<Library,string>
  private declare pending:Table<Mutation,number>

  constructor(readerId:string) {
    super('perigee-v1-'+id.parse(readerId))
    this.readerId=readerId
    this.version(1).stores({library:'readerId',pending:'++,&id'})
  }

  async update(source?:Library, mutation?:Mutation, now=new Date()) {
    return this.transaction('rw',this.library,this.pending,async()=>{
      const base=source ?? await this.library.get(this.readerId)
      if(!base || base.readerId!==this.readerId) throw Error('Reader unavailable')
      if(mutation) {
        const item='patch' in mutation ? edit.parse(mutation) : event.parse(mutation)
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

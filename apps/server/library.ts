import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { FastifyInstance } from 'fastify'
import { savedFilter, captures, push, event, type Capture, type Event } from '@perigee/shared'
import { lookupEnglish as lookup } from '../../packages/dictionary/wordnet.ts'
import { dailyQueue, replay } from '@perigee/scheduling'

import { registerEdits } from './edits.ts'
import { transaction } from './database.ts'

export function record(db:DatabaseSync, owner:string, device:string|null, item:Capture|Event) {
  if(db.prepare("SELECT 1 FROM tombstones WHERE reader_id=? AND kind='event' AND id=?").get(owner,item.id)) return 'duplicate'
  const previous=db.prepare(`SELECT payload,device_id,original_time FROM events LEFT JOIN adjusted_times USING(reader_id,event_id)
    WHERE reader_id=? AND event_id=?`).get(owner,item.id)
  if(previous) {
    const saved=JSON.parse(String(previous.payload))
    if(previous.original_time) saved.occurredAt=previous.original_time
    return JSON.stringify(saved)===JSON.stringify(item) && previous.device_id===device ? 'duplicate':'conflict'
  }
  const received=new Date()
  const adjusted=!('word' in item) && Date.parse(item.occurredAt)>received.valueOf()+300000 ? item.occurredAt : null
  if(adjusted && !('word' in item)) item={...item,occurredAt:received.toISOString()}
  const json=JSON.stringify(item)
  let meaning:string
  if('word' in item) {
    const {lemma,senses}=lookup(item.word) ?? {lemma:item.word.trim().normalize().toLowerCase(),senses:[]}
    if(item.source==='koreader' && db.prepare(`SELECT 1 FROM entries e
      JOIN meanings m ON m.entry_id=e.id AND e.reader_id=m.reader_id
      JOIN meaning_state s ON s.meaning_id=m.id AND s.reader_id=m.reader_id
      WHERE e.reader_id=? AND e.lemma=? AND s.status='ignored'`).get(owner,lemma)) return 'accepted'
    const definition=item.definition?.trim() || senses[0]?.definition || ''
    db.prepare('INSERT OR IGNORE INTO entries VALUES(?,?,?)').run(owner,randomUUID(),lemma)
    const entry=String(db.prepare('SELECT id FROM entries WHERE reader_id=? AND lemma=?').get(owner,lemma)!.id)
    db.prepare('INSERT OR IGNORE INTO meanings VALUES(?,?,?,?,?)')
      .run(owner,randomUUID(),entry,definition,item.definition ? null : senses[0]?.partOfSpeech ?? null)
    meaning=String(db.prepare('SELECT id FROM meanings WHERE reader_id=? AND entry_id=? AND definition=?').get(owner,entry,definition)!.id)
  } else {
    meaning=item.entityId
    if(!db.prepare('SELECT 1 FROM meanings WHERE reader_id=? AND id=?').get(owner,meaning)) return 'rejected'
    if(item.type==='undo' && !db.prepare("SELECT 1 FROM events WHERE reader_id=? AND entity_id=? AND kind='review' AND event_id=?")
      .get(owner,meaning,item.payload.eventId)) return 'rejected'
  }
  db.prepare('INSERT INTO events(reader_id,event_id,entity_id,device_id,kind,occurred_at,received_at,payload) VALUES(?,?,?,?,?,?,?,?)')
    .run(owner,item.id,meaning,device,'word' in item?'capture':item.type,
      'word' in item?item.capturedAt:item.occurredAt,received.toISOString(),json)
  if(adjusted) db.prepare('INSERT INTO adjusted_times VALUES(?,?,?)').run(owner,item.id,adjusted)
  if(!('word' in item)) {
    const history=db.prepare("SELECT payload FROM events WHERE reader_id=? AND entity_id=? AND kind!='capture'")
      .all(owner,meaning).map(row=>event.parse(JSON.parse(String(row.payload))))
    const card=replay(history)
    db.prepare('INSERT OR REPLACE INTO schedules VALUES(?,?,?,?)')
      .run(owner,meaning,card?.due.toISOString()??null,JSON.stringify(card))
  }
  return 'accepted'
}

export function registerLibrary(app:FastifyInstance) {
  const db=app.db
  registerEdits(app)
  app.post('/api/v1/filters',async(req,reply)=>{
    const {readerId}=app.principal(req)
    const input=savedFilter.safeParse(req.body)
    if(!input.success) return reply.code(400).send({code:'invalid_filter',message:'Check the filter fields.',requestId:req.id})
    db.prepare('INSERT OR REPLACE INTO saved_filters VALUES(?,?,?)').run(readerId,input.data.name,JSON.stringify(input.data))
    return reply.code(204).send()
  })
  app.delete<{Params:{name:string}}>('/api/v1/filters/:name',async(req,reply)=>{
    const {readerId}=app.principal(req)
    db.prepare('DELETE FROM saved_filters WHERE reader_id=? AND name=?').run(readerId,req.params.name)
    return reply.code(204).send()
  })
  for(const path of ['captures','sync/push']) {
    app.post('/api/v1/'+path,async(request,reply)=>{
      const principal=app.principal(request,path==='captures'?'capture':undefined)
      const parsed=(path==='captures'?captures:push).safeParse(request.body)
      if(!parsed.success) return reply.code(400).send({code:'invalid_batch',message:'Invalid batch',requestId:request.id})
      const device=principal.kind==='device'?principal.id:null
      return transaction(db,()=>({
        v:1,items:parsed.data.items.map(item=>({
          v:1,id:item.id,status:record(db,principal.readerId,device,item)
        }))
      }))
    })
  }
  app.get('/api/v1/entries',async request=>{
    const {readerId}=app.principal(request)
    const timeZone=String(db.prepare('SELECT timezone FROM readers WHERE id=?').get(readerId)!.timezone)
    const occurrences=new Map<string,Capture[]>()
    for(const row of db.prepare("SELECT entity_id,payload FROM events WHERE reader_id=? AND kind='capture' ORDER BY occurred_at DESC,server_sequence DESC").iterate(readerId)){
      const key=String(row.entity_id)
      const list=occurrences.get(key)??[]
      list.push(JSON.parse(String(row.payload)))
      occurrences.set(key,list)
    }
    const conflicts=db.prepare("SELECT payload FROM edits WHERE reader_id=? AND state='conflict'").all(readerId).map(row=>JSON.parse(String(row.payload)))
    const items=db.prepare(`SELECT m.id,e.id AS entryId,e.lemma,coalesce(ms.definition,m.definition) AS definition,m.part_of_speech AS partOfSpeech,
      coalesce(ms.revision,0) AS revision,coalesce(ms.status,'active') AS status,ms.tags,
      s.due_at AS dueAt, c.payload,
      (SELECT min(added.occurred_at) FROM events added WHERE added.reader_id=m.reader_id
        AND added.entity_id=m.id AND added.kind='capture') AS addedAt
      FROM meanings m JOIN entries e ON e.reader_id=m.reader_id AND e.id=m.entry_id
      LEFT JOIN meaning_state ms ON ms.reader_id=m.reader_id AND ms.meaning_id=m.id
      LEFT JOIN schedules s ON s.reader_id=m.reader_id AND s.meaning_id=m.id
      JOIN events c ON c.server_sequence=(
        SELECT server_sequence FROM events WHERE reader_id=m.reader_id AND entity_id=m.id
        AND kind='capture' ORDER BY occurred_at DESC,server_sequence DESC LIMIT 1)
      WHERE m.reader_id=? ORDER BY c.occurred_at DESC`).all(readerId)
      .map(({payload,addedAt,...row})=>{
        const capture=JSON.parse(String(payload)) as Capture
        const senses=lookup(capture.word)?.senses??[]
        const selected=senses.find(s=>s.definition===row.definition)
        return {...row,status:row.status,id:String(row.id),capture,addedAt:String(addedAt),senses,occurrences:occurrences.get(String(row.id)),
          tags:JSON.parse(String(row.tags??'[]')),partOfSpeech:selected?.partOfSpeech??(row.revision?null:row.partOfSpeech)}
      })
    const events=db.prepare("SELECT payload FROM events WHERE reader_id=? AND kind!='capture' ORDER BY server_sequence")
      .all(readerId).map(row=>event.parse(JSON.parse(String(row.payload))))
    const candidates=items.map(item=>({meaningId:item.id,capturedAt:item.capture.capturedAt}))
    const adjustedTimes=db.prepare('SELECT event_id AS id,original_time AS original FROM adjusted_times WHERE reader_id=?').all(readerId)
    const filters=db.prepare('SELECT criteria FROM saved_filters WHERE reader_id=? ORDER BY name').all(readerId)
      .map(row=>savedFilter.parse(JSON.parse(String(row.criteria))))
    const eligibleMeaningIds=new Set(items.filter(item=>item.status==='active').map(item=>item.id))
    return {readerId,timeZone,items,events,conflicts,filters,adjustedTimes,...dailyQueue({candidates,events,now:new Date(),timeZone,eligibleMeaningIds})}
  })
}

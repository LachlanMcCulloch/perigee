import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { FastifyInstance } from 'fastify'
import { captures, push, event, type Capture, type Event } from '@perigee/shared'
import { lookup } from '@perigee/dictionary'
import { dailyQueue, replay } from '@perigee/scheduling'

import { transaction } from './database.ts'

export function record(db:DatabaseSync, owner:string, device:string|null, item:Capture|Event) {
  const previous=db.prepare('SELECT payload,device_id FROM events WHERE reader_id=? AND event_id=?').get(owner,item.id)
  const json=JSON.stringify(item)
  if(previous) return previous.payload===json && previous.device_id===device ? 'duplicate':'conflict'
  let meaning:string
  if('word' in item) {
    const {lemma,senses}=lookup(item.word) ?? {lemma:item.word.trim().normalize().toLowerCase(),senses:[]}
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
      'word' in item?item.capturedAt:item.occurredAt,new Date().toISOString(),json)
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
  for(const path of ['captures','sync/push']) {
    app.post('/api/v1/'+path,async(request,reply)=>{
      const principal=app.principal(request,path==='captures'?'capture':undefined)
      const expected=request.headers['x-perigee-reader']
      if(expected!==undefined && expected!==principal.readerId) return reply.code(403).send({code:'account_changed',message:'Account changed',requestId:request.id})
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
    const items=db.prepare(`SELECT m.id,e.id AS entryId,e.lemma,m.definition,m.part_of_speech AS partOfSpeech,
      s.due_at AS dueAt, c.payload
      FROM meanings m JOIN entries e ON e.reader_id=m.reader_id AND e.id=m.entry_id
      LEFT JOIN schedules s ON s.reader_id=m.reader_id AND s.meaning_id=m.id
      JOIN events c ON c.server_sequence=(
        SELECT server_sequence FROM events WHERE reader_id=m.reader_id AND entity_id=m.id
        AND kind='capture' ORDER BY occurred_at DESC,server_sequence DESC LIMIT 1)
      WHERE m.reader_id=? ORDER BY c.occurred_at DESC`).all(readerId)
      .map(({payload,...row})=>({...row,id:String(row.id),capture:JSON.parse(String(payload)) as Capture}))
    const events=db.prepare("SELECT payload FROM events WHERE reader_id=? AND kind!='capture' ORDER BY server_sequence")
      .all(readerId).map(row=>event.parse(JSON.parse(String(row.payload))))
    const candidates=items.map(item=>({meaningId:item.id,capturedAt:item.capture.capturedAt}))
    return {readerId,timeZone,items,events,...dailyQueue({candidates,events,now:new Date(),timeZone})}
  })
}

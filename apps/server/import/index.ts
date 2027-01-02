import { createHash, randomUUID } from 'node:crypto'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import multipart from '@fastify/multipart'
import type { FastifyInstance } from 'fastify'
import { capture } from '@perigee/shared'
import { transaction } from '../database.ts'
import { record } from '../library.ts'
import { HttpError } from '../identity.ts'

const digest=(data:Buffer|string)=>createHash('sha256').update(data).digest('hex')
const invalid=()=>new HttpError(400,'invalid_snapshot','Provide a consistent KOReader vocabulary snapshot.')
const limit=16*1024*1024

function rows(bytes:Buffer) {
  if(bytes.length>limit || bytes.subarray(0,16).toString()!=='SQLite format 3\0') throw invalid()
  const dir=mkdtempSync(join(tmpdir(),'perigee-import-'))
  try {
    const path=join(dir,'snapshot')
    writeFileSync(path,bytes,{mode:0o600})
    const db=new DatabaseSync(path,{readOnly:true})
    try {
      db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON')
      const tables=db.prepare("SELECT name FROM pragma_table_list WHERE schema='main' AND type='table'").all().map(r=>r.name)
      if(!tables.includes('vocabulary') || db.prepare('PRAGMA integrity_check(1)').get()?.integrity_check!=='ok') throw invalid()
      const columns=db.prepare('PRAGMA table_info(vocabulary)').all().map(r=>r.name)
      if(!columns.includes('word')) throw invalid()
      const fields=['word','title_id','create_time','review_time','due_time','review_count','streak_count','prev_context','next_context','highlight']
        .filter(name=>columns.includes(name)).map(name=>'v.'+name)
      const title=tables.includes('title') && columns.includes('title_id')
      const query=`SELECT ${fields.join(',')}${title?',t.name AS title':''} FROM vocabulary v
        ${title?'LEFT JOIN title t ON t.id=v.title_id':''} LIMIT 50001`
      const result=db.prepare(query).all()
      if(result.length>50000) throw invalid()
      return result
    } finally { db.close() }
  } catch { throw invalid() }
  finally { rmSync(dir,{recursive:true}) }
}

export function importSnapshot(db:DatabaseSync,owner:string,device:string|null,bytes:Buffer) {
  const hash=digest(bytes)
  const known=db.prepare('SELECT id FROM imports WHERE reader_id=? AND device_id IS ? AND digest=?').get(owner,device,hash)
  if(known) return String(known.id)
  const data=rows(bytes)
  const job=randomUUID()
  return transaction(db,()=>{
    db.prepare('INSERT INTO imports VALUES(?,?,?,?,?,0,0)').run(owner,job,device,hash,bytes)
    const importedAt=Date.now()
    const previousCapture=db.prepare("SELECT occurred_at FROM events WHERE reader_id=? AND event_id=? AND kind='capture'")
    let added=0
    for(const row of data) {
      const id='legacy_'+digest(JSON.stringify([device,row.word]))
      if(db.prepare("SELECT 1 FROM tombstones WHERE reader_id=? AND kind='event' AND id=?").get(owner,id)) continue
      const date=row.create_time==null?new Date(previousCapture.get(owner,id)?.occurred_at as string ?? importedAt):new Date(Number(row.create_time)*1000)
      if(!Number.isFinite(date.valueOf())) throw invalid()
      const parsed=capture.safeParse({v:1,id,source:'import',word:row.word,capturedAt:date.toISOString(),
        context:row.prev_context || row.next_context ? {before:row.prev_context??'',after:row.next_context??''}:undefined,
        book:row.title ? {title:row.title}:undefined})
      if(!parsed.success) throw invalid()
      const status=record(db,owner,device,parsed.data)
      if(status==='accepted') added++
      if(status==='conflict') throw new HttpError(409,'source_changed','The existing capture differs from this snapshot.')
      db.prepare('INSERT INTO legacy_rows VALUES(?,?,?,?)').run(owner,job,id,JSON.stringify(row))
    }
    db.prepare('UPDATE imports SET added=?,skipped=? WHERE reader_id=? AND id=?').run(added,data.length-added,owner,job)
    return job
  })
}

export function registerImports(app:FastifyInstance) {
  app.register(multipart,{limits:{files:1,parts:2,fileSize:limit}})
  app.post('/api/v1/imports/koreader',async(req,reply)=>{
    const user=app.principal(req,'import')
    const file=await req.file()
    if(!file) throw invalid()
    const bytes=await file.toBuffer()
    const owner=app.principal(req,'import')
    if(owner.id!==user.id) throw invalid()
    const jobId=importSnapshot(app.db,user.readerId,user.kind==='device'?user.id:null,bytes)
    return reply.code(202).send({jobId})
  })
  for(const suffix of ['','/snapshot']) {
    app.get<{Params:{id:string}}>('/api/v1/imports/:id'+suffix,async(req,reply)=>{
      const user=app.principal(req,suffix?undefined:'import')
      const row=app.db.prepare('SELECT added,skipped,device_id'+(suffix?',snapshot':'')+' FROM imports WHERE reader_id=? AND id=?')
        .get(user.readerId,req.params.id)
      if(!row || (user.kind==='device' && row.device_id!==user.id)) throw new HttpError(404,'not_found','Import unavailable.')
      if(suffix) return reply.type('application/octet-stream').send(Buffer.from(row.snapshot as Uint8Array))
      return {state:'complete',added:row.added,skipped:row.skipped}
    })
  }
}

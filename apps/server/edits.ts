import type { FastifyInstance } from 'fastify'
import {edit} from '@perigee/shared'
import {transaction} from './database.ts'
import {HttpError} from './identity.ts'

export function registerEdits(app:FastifyInstance){
  const db=app.db
  app.post('/api/v1/meanings/edit',async(req,reply)=>{
    const {readerId}=app.principal(req)
    const parsed=edit.safeParse(req.body)
    if(!parsed.success) throw new HttpError(400,'invalid_edit','Check the meaning and tags.')
    const {entityId,id,baseRevision,patch,resolves}=parsed.data
    const payload=JSON.stringify(parsed.data)
    const result=transaction(db,()=>{
      const prior=db.prepare('SELECT payload,state FROM edits WHERE reader_id=? AND id=?').get(readerId,id)
      if(prior){
        if(prior.payload!==payload) throw new HttpError(409,'duplicate_id','Edit identifier was already used.')
        return prior.state
      }
      const current=db.prepare(`SELECT s.revision,s.status,s.trash_at FROM meanings m
        LEFT JOIN meaning_state s ON s.reader_id=m.reader_id AND s.meaning_id=m.id
        WHERE m.reader_id=? AND m.id=?`).get(readerId,entityId)
      if(!current) throw new HttpError(404,'not_found','Meaning unavailable.')
      const conflict=(current.revision??0)!==baseRevision
      if(!conflict && resolves){
        const changed=db.prepare("UPDATE edits SET state='resolved' WHERE reader_id=? AND meaning_id=? AND id=? AND state='conflict'")
          .run(readerId,entityId,resolves)
        if(!changed.changes) throw new HttpError(409,'resolved','This conflict is no longer open.')
      }
      const state=conflict?'conflict':'accepted'
      db.prepare('INSERT INTO edits VALUES(?,?,?,?,?)').run(readerId,id,entityId,payload,state)
      if(!conflict){
        const trash=patch.status==='trash' ? (current.trash_at??Date.now()) : null
        db.prepare('INSERT OR REPLACE INTO meaning_state VALUES(?,?,?,?,?,?,?)')
          .run(readerId,entityId,baseRevision+1,patch.definition,JSON.stringify([...new Set(patch.tags)]),patch.status,trash)
      }
      return state
    })
    if(result==='conflict') return reply.code(202).send({v:1,id,status:result})
    return {v:1,id,status:result}
  })
}

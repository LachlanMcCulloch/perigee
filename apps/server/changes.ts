import type { FastifyInstance } from 'fastify'
import { cursor } from '@perigee/shared'
import { z } from 'zod'
import { HttpError,token } from './identity.ts'
import { transaction } from './database.ts'

const query=z.strictObject({after:cursor.optional(),limit:z.coerce.number().int().min(1).max(100).default(100)})
export function registerChanges(app:FastifyInstance){
  const db=app.db
  app.get('/api/v1/sync/pull',async request=>{
    const {readerId}=app.principal(request)
    const params=query.safeParse(request.query)
    if(!params.success) throw new HttpError(400,'invalid_query','Invalid cursor or limit.')
    const {after,limit}=params.data
    return transaction(db,()=>{
      const now=Date.now()
      const position=after ? db.prepare('SELECT sequence FROM sync_positions WHERE reader_id=? AND cursor=? AND expires_at>?')
        .get(readerId,after,now)?.sequence : 0
      if(typeof position!=='number') throw new HttpError(409,'cursor_expired','Refresh the library and replay pending changes.')
      const rows=db.prepare(`SELECT server_sequence,entity_id,payload FROM events
        WHERE reader_id=? AND server_sequence>? ORDER BY server_sequence LIMIT ?`).all(readerId,position,limit+1)
      const more=rows.length>limit
      if(more) rows.pop()
      const sequence=rows.at(-1)?.server_sequence??position
      db.prepare('DELETE FROM sync_positions WHERE expires_at<=?').run(now)
      const next=db.prepare(`INSERT INTO sync_positions VALUES(?,?,?,?)
        ON CONFLICT(reader_id,sequence) DO UPDATE SET expires_at=excluded.expires_at RETURNING cursor`)
        .get(readerId,sequence,token(),now+30*86400000)!.cursor
      return {v:1,cursor:next,more,items:rows.map(row=>({meaningId:row.entity_id,event:JSON.parse(String(row.payload))}))}
    })
  })
}

import { readFileSync } from 'node:fs'
import type { FastifyInstance } from 'fastify'
import { strToU8,zipSync } from 'fflate'
import { z } from 'zod'
import { HttpError, tokenInput, tokenHash } from './identity.ts'

export function registerPlugin(app:FastifyInstance,origin?:string) {
  if(origin && (new URL(origin).origin!==origin || !origin.startsWith('https://'))) throw Error('PUBLIC_ORIGIN must be an HTTPS origin without a path')
  app.get('/api/v1/devices',async req=>{
    const {readerId}=app.principal(req)
    return app.db.prepare(`SELECT id,name,last_success AS lastSuccess,token_hash IS NOT NULL AS paired
      FROM devices WHERE reader_id=? AND revoked_at IS NULL`).all(readerId)
  })
  app.route({url:'/api/v1/plugin',method:['GET','POST'],handler:async(req,reply)=>{
    const {readerId}=app.principal(req)
    const files:Record<string,Uint8Array>={}
    for(const name of ['main.lua','_meta.lua','README.md']) {
      files['perigee.koplugin/'+name]=readFileSync(new URL('../../plugins/perigee.koplugin/'+name,import.meta.url))
    }
    files['perigee.koplugin/LICENSE']=readFileSync(new URL('../../LICENSE',import.meta.url))
    if(req.method==='POST'){
      if(!origin) throw new HttpError(503,'missing_origin','Configure PUBLIC_ORIGIN to pair a reader.')
      const parsed=z.strictObject({grant:tokenInput}).safeParse(req.body)
      if(!parsed.success) throw new HttpError(400,'invalid_request','A pairing grant is required.')
      const {grant}=parsed.data
      const row=app.db.prepare('SELECT device_id FROM device_grants WHERE reader_id=? AND grant_hash=? AND expires_at>?')
        .get(readerId,tokenHash(grant),Date.now())
      if(!row) throw new HttpError(404,'not_found','Pairing grant unavailable.')
      files['perigee.koplugin/enrolment.lua']=strToU8(`return {server_url="${origin}",grant="${grant}",deviceId="${row.device_id}"}\n`)
    }
    return reply.type('application/zip').header('Content-Disposition','attachment; filename="perigee.koplugin.zip"')
      .send(Buffer.from(zipSync(files)))
  }})
}

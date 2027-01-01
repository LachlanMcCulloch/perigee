import {createHash,randomUUID} from 'node:crypto'
import type {FastifyInstance,FastifyRequest} from 'fastify'
import {z} from 'zod'
import type {Capture} from '@perigee/shared'
import {discoverLibraries,loadOrbitLibrary,validOrbitOrigin,type OrbitConfig} from './orbit.ts'
import {transaction} from './database.ts'
import {HttpError} from './identity.ts'

type Book=NonNullable<Capture['book']>
type Connection=OrbitConfig & {id:string,name:string}
const credentials=z.strictObject({origin:z.string().optional(),connectionId:z.string().optional(),name:z.string().trim().min(1).max(512).optional(),libraryId:z.int().positive(),apiKey:z.string().regex(/^[!-~]{1,512}$/).optional()})
const choice=z.strictObject({remoteId:z.int().positive()})
function unavailable(){return new HttpError(404,'not_found','Book unavailable.')}
export function registerBooks(app:FastifyInstance,origin?:string,fetcher:typeof fetch=fetch,localHttp=false){
  const db=app.db
  const presets=[...new Set((origin??'').split(',').map(value=>value.trim()).filter(Boolean))]
  if(presets.some(value=>!validOrbitOrigin(value,localHttp))) throw Error('Use an HTTPS BookOrbit origin or explicitly enable local HTTP for a .home.arpa host.')
  const path='/api/v1/integrations/bookorbit'
  const admin=(id:string)=>db.prepare('SELECT role FROM readers WHERE id=?').get(id)?.role==='admin'
  function servers(){
    return [...new Set([...presets,...db.prepare('SELECT origin FROM orbit_servers ORDER BY origin').all().map(row=>String(row.origin))])]
  }
  app.post(path+'/servers', (req,reply)=>{
    if(!admin(app.principal(req).readerId)) throw new HttpError(403,'admin','Only administrators can manage servers.')
    const parsed=z.strictObject({origin:z.string().max(512),allowHttp:z.boolean().optional(),remove:z.boolean().optional()}).safeParse(req.body)
    if(!parsed.success) throw new HttpError(400,'invalid','Check the server address.')
    const {origin,allowHttp,remove}=parsed.data
    if(remove){
      if(presets.includes(origin)) throw new HttpError(409,'preset','Remove this server from the environment settings.')
      if(db.prepare('SELECT 1 FROM orbit_settings WHERE origin=?').get(origin)) throw new HttpError(409,'in_use','Disconnect all libraries on this server first.')
      db.prepare('DELETE FROM orbit_servers WHERE origin=?').run(origin)
    } else {
      if(!validOrbitOrigin(origin,allowHttp)) throw new HttpError(400,'invalid','Enter an HTTPS server address without a path. HTTP requires a .home.arpa address and explicit consent.')
      if(!presets.includes(origin)) db.prepare('INSERT OR IGNORE INTO orbit_servers VALUES(?)').run(origin)
    }
    return reply.code(204).send()
  })
  function connections(owner:string){
    return db.prepare('SELECT id,name,origin,library_id AS libraryId,api_key AS apiKey FROM orbit_settings WHERE reader_id=? ORDER BY rowid')
      .all(owner).map(row=>({id:String(row.id),origin:String(row.origin),name:String(row.name),apiKey:String(row.apiKey),libraryId:Number(row.libraryId)}))
  }
  function selected(owner:string,req:FastifyRequest){
    const id=(req.query as {connection?:unknown}).connection
    const rows=connections(owner)
    if(id===undefined && rows.length<=1) return rows[0]
    const found=rows.find(row=>row.id===id)
    if(!found) throw unavailable()
    return found
  }
  function active(config?:Connection){
    return config && servers().includes(config.origin) ? config : undefined
  }
  function local(owner:string,connection?:string){
    const books=new Map<string,{id:string,book:Book,lookups:number,meanings:Set<string>,confirmed?:number}>()
    const confirmed=new Map(db.prepare('SELECT book_key,remote_id FROM orbit_matches WHERE reader_id=? AND connection_id=?').all(owner,connection??'')
      .map(row=>[String(row.book_key),Number(row.remote_id)]))
    for(const row of db.prepare(`SELECT entity_id,payload FROM events e LEFT JOIN meaning_state s
      ON e.reader_id=s.reader_id AND e.entity_id=s.meaning_id
      WHERE e.reader_id=? AND e.kind='capture' AND coalesce(s.status,'active')!='trash'`).iterate(owner)){
      const {book}=JSON.parse(String(row.payload)) as Capture
      if(!book) continue
      const id=createHash('sha256').update(JSON.stringify(book)).digest('hex')
      const entry=books.get(id)??{id,book,lookups:0,meanings:new Set<string>(),confirmed:confirmed.get(id)}
      entry.lookups++
      entry.meanings.add(String(row.entity_id))
      books.set(id,entry)
    }
    return books
  }
  function resolve(readerId:string,input:{connectionId?:string,origin?:string,apiKey?:string}){
    const rows=connections(readerId)
    const current=input.connectionId ? rows.find(row=>row.id===input.connectionId)
      : !input.origin && rows.length===1 ? rows[0] : undefined
    const allowed=servers()
    const origin=input.origin??current?.origin??(allowed.length===1 ? allowed[0] : undefined)
    if(!origin || !allowed.includes(origin) || (input.connectionId && !current) || (current && current.origin!==origin))
      throw new HttpError(400,'config','Choose an approved BookOrbit server.')
    const apiKey=input.apiKey??current?.apiKey
    if(!apiKey) throw new HttpError(400,'missing_key','Enter a BookOrbit API key.')
    return {origin,apiKey,current}
  }
  app.post(path+'/libraries',async req=>{
    const {readerId}=app.principal(req)
    const input=credentials.pick({apiKey:true,origin:true,connectionId:true}).safeParse(req.body)
    if(!input.success) throw new HttpError(400,'config','Check your BookOrbit API key.')
    const {origin,apiKey}=resolve(readerId,input.data)
    const choices=await discoverLibraries(origin,apiKey,fetcher,true)
    if(choices==='denied') throw new HttpError(403,'denied','BookOrbit denied access. Check the key and its library permissions.')
    if(!choices) throw new HttpError(503,'unavailable','Could not load libraries. Check that Perigee can reach BookOrbit and try again.')
    return choices
  })
  app.put(path,async(req,reply)=>{
    const {readerId}=app.principal(req)
    const input=credentials.safeParse(req.body)
    if(!input.success) throw new HttpError(400,'config','Check BookOrbit configuration.')
    const {origin,apiKey,current}=resolve(readerId,input.data)
    const {libraryId,name}=input.data
    if(!await loadOrbitLibrary({origin,libraryId,apiKey},fetcher,true)) throw new HttpError(503,'disconnected','Cannot verify this library.')
    const id=transaction(db,()=>{
      const rows=connections(readerId)
      const previous=rows.find(row=>row.id===current?.id)
      if(!servers().includes(origin) || (current && (previous?.apiKey!==current.apiKey || previous.libraryId!==current.libraryId)))
        throw new HttpError(409,'changed','BookOrbit settings changed. Reopen Settings and try again.')
      const same=rows.find(row=>row.origin===origin && row.libraryId===libraryId)
      if(same && same.id!==current?.id) throw new HttpError(409,'duplicate','This library is already connected.')
      const label=name??same?.name??('Library '+libraryId)
      if(current){
        if(!same) db.prepare('DELETE FROM orbit_matches WHERE reader_id=? AND connection_id=?').run(readerId,current.id)
        db.prepare('UPDATE orbit_settings SET api_key=?,library_id=?,name=? WHERE reader_id=? AND id=?').run(apiKey,libraryId,label,readerId,current.id)
        return current.id
      }
      const id=randomUUID()
      db.prepare('INSERT INTO orbit_settings VALUES(?,?,?,?,?,?)').run(readerId,id,origin,libraryId,apiKey,label)
      return id
    })
    return reply.header('X-BookOrbit-Connection',id).code(204).send()
  })
  app.delete(path,async(req,reply)=>{
    const {readerId}=app.principal(req)
    const config=selected(readerId,req)
    if(config) db.prepare('DELETE FROM orbit_settings WHERE reader_id=? AND id=?').run(readerId,config.id)
    return reply.code(204).send()
  })
  app.get('/api/v1/books',async req=>{
    const {readerId}=app.principal(req)
    const rows=connections(readerId)
    const config=(req.query as {connection?:string}).connection===undefined ? rows[0] : selected(readerId,req)
    const available=servers()
    const approved=active(config)
    let failure='Check the server address and network, then try again.'
    const catalog=await loadOrbitLibrary(approved,fetcher,true,status=>{
      if(status===401 || status===403) failure='Check the API key and its permission to read this library.'
      else if(status===404) failure='Check that the selected library still exists.'
      else failure='BookOrbit returned HTTP '+status+'. Try again later.'
    })
    return {servers:available,presets,admin:admin(readerId),connectionId:config?.id,
      connections:rows.map(({id,origin,libraryId,name})=>({id,origin,libraryId,name})),
      libraryId:config?.libraryId,httpOrigin:(config?.origin??available[0])?.startsWith('http://') ? config?.origin??available[0] : undefined,
      bookCount:catalog?.count,connectionError:config && !catalog ? (approved ? failure : 'Ask an administrator to enable this server.') : undefined,
      enabled:!!available.length,configured:!!config,connected:!!catalog,
      items:[...local(readerId,config?.id).values()].map(({confirmed,meanings,...item})=>({
        ...item,meanings:meanings.size,match:catalog?.match(item.book,confirmed)??{status:'unmatched'}
      }))}
  })
  app.post<{Params:{id:string}}>('/api/v1/books/:id/match',async(req,reply)=>{
    const {readerId}=app.principal(req)
    const config=active(selected(readerId,req))
    if(!config) throw unavailable()
    const book=local(readerId,config.id).get(req.params.id)
    const parsed=choice.safeParse(req.body)
    if(!book || !parsed.success) throw unavailable()
    const catalog=await loadOrbitLibrary(config,fetcher,true)
    const result=catalog?.match(book.book,parsed.data.remoteId)
    if(result?.status!=='matched'||result.by!=='confirmation'||!connections(readerId).some(row=>row.id===config.id && row.apiKey===config.apiKey && row.libraryId===config.libraryId)) throw unavailable()
    db.prepare('INSERT OR REPLACE INTO orbit_matches VALUES(?,?,?,?)').run(readerId,config.id,book.id,result.book.id)
    return reply.code(204).send()
  })
  app.get<{Params:{id:string}}>('/api/v1/books/:id/cover',async(req,reply)=>{
    const {readerId}=app.principal(req)
    const config=active(selected(readerId,req))
    if(!config) throw unavailable()
    const book=local(readerId,config.id).get(req.params.id)
    if(!book) throw unavailable()
    const catalog=await loadOrbitLibrary(config,fetcher,true)
    const result=catalog?.match(book.book,book.confirmed)
    if(result?.status!=='matched') throw unavailable()
    const cover=await catalog?.cover(result.book.id)
    if(!cover) throw unavailable()
    return reply.header('X-Content-Type-Options','nosniff').type(cover.contentType).send(Buffer.from(cover.bytes))
  })
}

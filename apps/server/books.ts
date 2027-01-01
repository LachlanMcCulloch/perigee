import {createHash} from 'node:crypto'
import type {FastifyInstance} from 'fastify'
import {z} from 'zod'
import type {Capture} from '@perigee/shared'
import {discoverLibraries,loadOrbitLibrary,validOrbitOrigin,type OrbitConfig} from './orbit.ts'
import {transaction} from './database.ts'
import {HttpError} from './identity.ts'

type Book=NonNullable<Capture['book']>
const credentials=z.strictObject({libraryId:z.int().positive(),apiKey:z.string().regex(/^[!-~]{1,512}$/).optional()})
const choice=z.strictObject({remoteId:z.int().positive()})
function unavailable(){return new HttpError(404,'not_found','Book unavailable.')}
export function registerBooks(app:FastifyInstance,origin?:string,fetcher:typeof fetch=fetch,localHttp=false){
  const db=app.db
  if(origin && !validOrbitOrigin(origin,localHttp)) throw Error('Use an HTTPS BookOrbit origin or explicitly enable local HTTP for a .home.arpa host.')
  function settings(owner:string){
    return db.prepare('SELECT origin,library_id AS libraryId,api_key AS apiKey FROM orbit_settings WHERE reader_id=? AND origin=?')
      .get(owner,origin??'') as OrbitConfig|undefined
  }
  function local(owner:string){
    const books=new Map<string,{id:string,book:Book,lookups:number,meanings:Set<string>,confirmed?:number}>()
    const confirmed=new Map(db.prepare('SELECT book_key,remote_id FROM orbit_matches WHERE reader_id=?').all(owner)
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
  const path='/api/v1/integrations/bookorbit'
  function keyFor(readerId:string, apiKey?:string) {
    const key = apiKey ?? settings(readerId)?.apiKey
    if (!key) throw new HttpError(400,'missing_key','Enter a BookOrbit API key.')
    return key
  }
  app.post(path+'/libraries',async req=>{
    const {readerId}=app.principal(req)
    const input=credentials.pick({apiKey:true}).safeParse(req.body)
    if(!origin || !input.success) throw new HttpError(400,'config','Check your BookOrbit API key.')
    const choices=await discoverLibraries(origin,keyFor(readerId,input.data.apiKey),fetcher,localHttp)
    if(choices==='denied') throw new HttpError(403,'denied','BookOrbit denied access. Check the key and its library permissions.')
    if(!choices) throw new HttpError(503,'unavailable','Could not load libraries. Check that Perigee can reach BookOrbit and try again.')
    return choices
  })
  app.put(path,async(req,reply)=>{
    const {readerId}=app.principal(req)
    const input=credentials.safeParse(req.body)
    if(!origin || !input.success) throw new HttpError(400,'config','Check BookOrbit configuration.')
    const config={origin,libraryId:input.data.libraryId,apiKey:keyFor(readerId,input.data.apiKey)}
    if(!await loadOrbitLibrary(config,fetcher,localHttp)) throw new HttpError(503,'disconnected','Cannot verify this library.')
    transaction(db,()=>{
      const current=settings(readerId)
      if (!input.data.apiKey && current?.apiKey !== config.apiKey) {
        throw new HttpError(409,'changed','BookOrbit settings changed. Reopen Settings and try again.')
      }
      if (current?.libraryId === config.libraryId) {
        db.prepare('UPDATE orbit_settings SET api_key=? WHERE reader_id=?').run(config.apiKey,readerId)
        return
      }
      db.prepare('DELETE FROM orbit_settings WHERE reader_id=?').run(readerId)
      db.prepare('INSERT INTO orbit_settings VALUES(?,?,?,?)').run(readerId,origin,config.libraryId,config.apiKey)
    })
    return reply.code(204).send()
  })
  app.delete(path,async(req,reply)=>{
    const {readerId}=app.principal(req)
    db.prepare('DELETE FROM orbit_settings WHERE reader_id=?').run(readerId)
    return reply.code(204).send()
  })
  app.get('/api/v1/books',async req=>{
    const {readerId}=app.principal(req)
    const config=settings(readerId)
    const catalog=await loadOrbitLibrary(config,fetcher,localHttp)
    return {libraryId:config?.libraryId,httpOrigin:origin?.startsWith('http://') ? origin : undefined,enabled:!!origin,configured:!!config,connected:!!catalog,
      items:[...local(readerId).values()].map(({confirmed,meanings,...item})=>({
        ...item,meanings:meanings.size,match:catalog?.match(item.book,confirmed)??{status:'unmatched'}
      }))}
  })
  app.post<{Params:{id:string}}>('/api/v1/books/:id/match',async(req,reply)=>{
    const {readerId}=app.principal(req)
    const book=local(readerId).get(req.params.id)
    const parsed=choice.safeParse(req.body)
    if(!book || !parsed.success) throw unavailable()
    const config=settings(readerId)
    const catalog=await loadOrbitLibrary(config,fetcher,localHttp)
    const result=catalog?.match(book.book,parsed.data.remoteId)
    if(result?.status!=='matched'||result.by!=='confirmation'||settings(readerId)?.apiKey!==config?.apiKey) throw unavailable()
    db.prepare('INSERT OR REPLACE INTO orbit_matches VALUES(?,?,?)').run(readerId,book.id,result.book.id)
    return reply.code(204).send()
  })
  app.get<{Params:{id:string}}>('/api/v1/books/:id/cover',async(req,reply)=>{
    const {readerId}=app.principal(req)
    const book=local(readerId).get(req.params.id)
    if(!book) throw unavailable()
    const catalog=await loadOrbitLibrary(settings(readerId),fetcher,localHttp)
    const result=catalog?.match(book.book,book.confirmed)
    if(result?.status!=='matched') throw unavailable()
    const cover=await catalog?.cover(result.book.id)
    if(!cover) throw unavailable()
    return reply.header('X-Content-Type-Options','nosniff').type(cover.contentType).send(Buffer.from(cover.bytes))
  })
}

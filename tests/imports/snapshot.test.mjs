import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync,readFileSync,rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createApp } from '../../apps/server/index.ts'
import { registerImports } from '../../apps/server/import/index.ts'

test('bounded multipart snapshot retains backup, historical fields and missing titles',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'snapshot-'))
  const path=join(dir,'vocabulary')
  const app=createApp({bootstrapToken:'synthetic'})
  registerImports(app)
  t.after(async()=>{await app.close();rmSync(dir,{recursive:true})})
  const db=new DatabaseSync(path)
  db.exec(`CREATE TABLE title(id INTEGER PRIMARY KEY,name TEXT);
    INSERT INTO title VALUES(1,'The Glass Coast');
    CREATE TABLE vocabulary(word TEXT PRIMARY KEY,title_id INTEGER,review_count INTEGER,prev_context TEXT);
    INSERT INTO vocabulary VALUES('running',1,9,'still '),('tide',NULL,1,NULL)`)
  db.close()
  const bytes=readFileSync(path)
  const login=await app.inject({method:'POST',url:'/api/v1/setup',payload:{username:'reader',password:'fixture password',bootstrapToken:'synthetic'}})
  const cookie=login.headers['set-cookie'].split(';')[0]
  const post=(data,auth={cookie})=>app.inject({method:'POST',url:'/api/v1/imports/koreader',
    headers:{...auth,'content-type':'multipart/form-data; boundary=fixture'},
    payload:Buffer.concat([Buffer.from('--fixture\r\nContent-Disposition: form-data; name="file"; filename="source.db"\r\n\r\n'),data,Buffer.from('\r\n--fixture--\r\n')])})
  assert.equal((await post(Buffer.from('invalid'))).statusCode,400)
  const response=await post(bytes)
  assert.equal(response.statusCode,202,response.body)
  const {jobId}=response.json()
  assert.equal((await post(bytes)).json().jobId,jobId)
  const get=suffix=>app.inject({url:'/api/v1/imports/'+jobId+suffix,headers:{cookie}})
  assert.equal((await get('')).json().added,2)
  assert.deepEqual((await get('/snapshot')).rawPayload,bytes)
  assert.equal(app.db.prepare('SELECT count(*) n FROM events').get().n,2)
  const history=app.db.prepare('SELECT source_fields FROM legacy_rows').all().map(row=>JSON.parse(row.source_fields))
  assert.equal(history.find(r=>r.word==='running').review_count,9)
  assert.equal(history.find(r=>r.word==='tide').title,null)
  const enrolment=await app.inject({method:'POST',url:'/api/v1/devices',headers:{cookie},payload:{name:'Synthetic Kindle'}})
  assert.equal(enrolment.statusCode,201)
  const exchange=await app.inject({method:'POST',url:'/api/v1/devices/exchange',payload:{grant:enrolment.json().grant}})
  assert.equal(exchange.statusCode,201)
  const authorization='Bearer '+exchange.json().token
  const fromKindle=await post(bytes,{authorization})
  assert.equal(fromKindle.statusCode,202,fromKindle.body)
  assert.equal((await post(bytes,{authorization})).json().jobId,fromKindle.json().jobId)
  assert.deepEqual((await app.inject({url:'/api/v1/imports/'+fromKindle.json().jobId+'/snapshot',headers:{cookie}})).rawPayload,bytes)
})

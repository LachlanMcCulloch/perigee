import test from 'node:test'
import assert from 'node:assert/strict'
import {createApp} from '../../apps/server/index.ts'
import {registerLibrary} from '../../apps/server/library.ts'
import {registerBooks} from '../../apps/server/books.ts'
import {items} from '../contracts/fixtures.mjs'
test('BookOrbit credentials, matches and covers never cross readers',async t=>{
  const app=createApp({bootstrapToken:'fixture'})
  registerLibrary(app)
  t.after(()=>app.close())
  let offline=false
  const apiKey='synthetic-key'
  const title='Glass Gardens'
  const author='A. Reader'
  registerBooks(app,'https://orbit.example.test',async(url,options)=>{
    if(offline) throw Error('offline')
    assert.equal(options.headers['X-Api-Key'],apiKey)
    if(url.pathname.endsWith('/cover')) return new Response(new Uint8Array([1,2,3]),{headers:{'content-type':'image/jpeg'}})
    return Response.json({items:[1,2].map(id=>({id,libraryId:7,title,authors:[author],isbn13:null,
      hasCover:true,pageCount:200,readingProgress:0.4})),total:2,page:0,size:200})
  })
  let cookie
  const call=(path,payload,method=payload?'POST':'GET')=>app.inject({method,url:'/api/v1/'+path,payload,headers:cookie?{cookie}:{}})
  const password='fixture-password'
  const setup=await call('setup',{username:'one',password,bootstrapToken:'fixture'})
  cookie=setup.headers['set-cookie'].split(';')[0]
  await call('captures',{v:1,items:items.map(item=>({...item,book:{title,author}}))})
  const path='integrations/bookorbit'
  assert.equal((await call(path,{libraryId:7,apiKey},'PUT')).statusCode,204)
  const response=await call('books')
  assert.equal(response.body.includes(apiKey),false)
  const [book]=response.json().items
  assert.equal(book.lookups,2)
  assert.equal(book.match.status,'ambiguous')
  const cover='books/'+book.id+'/cover'
  assert.equal((await call(cover)).statusCode,404)
  assert.equal((await call('books/'+book.id+'/match',{remoteId:1})).statusCode,204)
  assert.equal((await call(cover)).statusCode,200)
  assert.equal((await call(path,{libraryId:7,apiKey},'PUT')).statusCode,204)
  assert.equal((await call(cover)).statusCode,200,'reconnecting the same library preserves confirmed matches')
  offline=true
  assert.equal((await call('books')).json().items[0].lookups,2)
  offline=false
  await call('admin/readers',{username:'two',password})
  cookie=(await call('sessions',{username:'two',password})).headers['set-cookie'].split(';')[0]
  assert.equal((await call(cover)).statusCode,404)
  assert.deepEqual((await call('books')).json().items,[])
})

test('home HTTP requires explicit opt-in and stays pinned to the configured origin',async t=>{
  const app=createApp({bootstrapToken:'fixture'})
  t.after(()=>app.close())
  const origin='http://books.home.arpa:8080'
  assert.throws(()=>registerBooks(app,origin),/HTTPS/)
  for(const bad of ['http://books.home.arpa.example.com','http://external.test','http://books.home.arpa/path','http://user@books.home.arpa']) {
    assert.throws(()=>registerBooks(app,bad,fetch,true),/HTTPS/)
  }
  registerBooks(app,origin,async(url,options)=>{
    assert.equal(url.origin,origin)
    assert.equal(options.redirect,'error')
    return Response.json({items:[],total:0,page:0,size:200})
  },true)
  const setup=await app.inject({method:'POST',url:'/api/v1/setup',payload:{username:'one',password:'fixture-password',bootstrapToken:'fixture'}})
  const headers={cookie:setup.headers['set-cookie'].split(';')[0]}
  const saved=await app.inject({method:'PUT',url:'/api/v1/integrations/bookorbit',headers,payload:{libraryId:7,apiKey:'synthetic'}})
  assert.equal(saved.statusCode,204)
  const books=(await app.inject({url:'/api/v1/books',headers})).json()
  assert.equal(books.httpOrigin,origin)
  assert.equal(books.connected,true)
})

test('discovery exposes only permitted names and IDs, saves only on confirmation and scopes saved keys',async t=>{
  const app=createApp({bootstrapToken:'fixture'})
  t.after(()=>app.close())
  registerBooks(app,'https://orbit.example.test',async(url,options)=>{
    if(url.pathname!=='/api/v1/libraries') return Response.json({items:[],total:0,page:0,size:200})
    assert.equal(options.redirect,'error')
    const key=options.headers['X-Api-Key']
    if(key==='invalid') return new Response(null,{status:401})
    if(key==='empty') return Response.json([])
    if(key==='offline') throw Error('offline')
    return Response.json([{id:8,name:'Fiction',folders:[{path:'private'}],key}])
  })
  const path='/api/v1/integrations/bookorbit'
  const password='fixture-password'
  const setup=await app.inject({method:'POST',url:'/api/v1/setup',payload:{username:'first',password,bootstrapToken:'fixture'}})
  const headers={cookie:setup.headers['set-cookie'].split(';')[0]}
  const list=payload=>app.inject({method:'POST',url:path+'/libraries',headers,payload})
  assert.equal((await list({apiKey:'invalid'})).statusCode,403)
  assert.equal((await list({apiKey:'offline'})).statusCode,503)
  assert.deepEqual((await list({apiKey:'empty'})).json(),[])
  assert.deepEqual((await list({apiKey:'synthetic'})).json(),[{id:8,name:'Fiction'}])
  assert.equal((await list({})).statusCode,400)
  assert.equal((await app.inject({method:'PUT',url:path,headers,payload:{libraryId:8,apiKey:'synthetic'}})).statusCode,204)
  assert.deepEqual((await list({})).json(),[{id:8,name:'Fiction'}])
  const payload={username:'second',password}
  await app.inject({method:'POST',url:'/api/v1/admin/readers',headers,payload})
  const session=await app.inject({method:'POST',url:'/api/v1/sessions',payload})
  headers.cookie=session.headers['set-cookie'].split(';')[0]
  assert.equal((await list({})).statusCode,400)
})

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
  offline=true
  assert.equal((await call('books')).json().items[0].lookups,2)
  offline=false
  await call('admin/readers',{username:'two',password})
  cookie=(await call('sessions',{username:'two',password})).headers['set-cookie'].split(';')[0]
  assert.equal((await call(cover)).statusCode,404)
  assert.deepEqual((await call('books')).json().items,[])
})

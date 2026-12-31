import {registerChanges} from '../../apps/server/changes.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from '../../apps/server/index.ts'
import { registerLibrary } from '../../apps/server/library.ts'
import { items,review } from '../contracts/fixtures.mjs'

test('device capture, review, restart, lost ack, isolation and undo',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'perigee-'))
  const bootstrapToken='fixture-secret'
  function start(){
    const app=createApp({bootstrapToken,databasePath:join(dir,'test.sqlite')})
    registerLibrary(app)
    registerChanges(app)
    return app
  }
  let app=start()
  t.after(async()=>{await app.close();rmSync(dir,{recursive:true})})
  const call=(path,payload,headers={})=>app.inject({
    url:'/api/v1/'+path,method:payload?'POST':'GET',headers,payload
  })
  const password='synthetic password'
  const setup=await call('setup',{username:'reader',password,bootstrapToken})
  const session={cookie:setup.headers['set-cookie'].split(';')[0]}
  const {grant}= (await call('devices',{name:'Kindle'},session)).json()
  const {token}= (await call('devices/exchange',{grant})).json()
  const device={authorization:'Bearer '+token}
  const batch=(item)=>({v:1,items:[item]})
  const lookup={...items[1],word:'running'}
  const send=async(path,item,headers)=>(await call(path,batch(item),headers)).json().items[0].status
  assert.equal(await send('captures',lookup,device),'accepted')
  assert.equal(await send('captures',{...lookup,word:'changed'},device),'conflict')
  const library=async(headers=session)=>(await call('entries',undefined,headers)).json()
  const first=await library()
  assert.equal(first.items[0].lemma,'run')
  assert.deepEqual(first.items[0].capture,lookup)
  const rated={...review,entityId:first.batch[0],occurredAt:new Date().toISOString()}
  assert.equal(await send('sync/push',rated,session),'accepted')
  const page=(await call('sync/pull?limit=1',undefined,session)).json()
  assert.equal(page.more,true)
  assert.deepEqual(page.items[0].event,lookup)
  const next='sync/pull?after='+page.cursor
  const saved=await library()
  assert.ok(saved.items[0].dueAt)
  await app.close()
  app=start()
  assert.equal(await send('captures',lookup,device),'duplicate')
  assert.equal(await send('sync/push',rated,session),'duplicate')
  assert.deepEqual(await library(),saved)
  const secondPage=(await call(next,undefined,session)).json()
  assert.deepEqual(secondPage.items.map(item=>item.event),[rated])
  assert.equal(secondPage.more,false)
  assert.equal((await call(next,undefined,device)).statusCode,403)
  const second={username:'second',password}
  await call('admin/readers',second,session)
  const login=await call('sessions',second)
  const other={cookie:login.headers['set-cookie'].split(';')[0]}
  assert.equal(await send('sync/push',rated,other),'rejected')
  assert.deepEqual((await library(other)).items,[])
  assert.equal((await call(next,undefined,other)).statusCode,409)
  app.db.prepare('UPDATE sync_positions SET expires_at=0').run()
  assert.equal((await call(next,undefined,session)).json().code,'cursor_expired')
  const undo={...rated,id:'undo',type:'undo',payload:{eventId:rated.id}}
  assert.equal(await send('sync/push',undo,session),'accepted')
  assert.equal((await library()).items[0].dueAt,null)
  const future={...rated,id:"future",occurredAt:"2099-01-01T00:00:00Z"}
  assert.equal(await send("sync/push",future,session),"accepted")
  assert.equal(await send("sync/push",future,session),"duplicate")
  const adjusted=await library()
  assert.deepEqual(adjusted.adjustedTimes,[{id:"future",original:future.occurredAt}])
  assert.ok(Date.parse(adjusted.events.at(-1).occurredAt)<=Date.now())
})

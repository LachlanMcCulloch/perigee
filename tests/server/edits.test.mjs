import {purgeExpired} from '../../apps/server/retention.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import {createApp} from '../../apps/server/index.ts'
import {registerLibrary} from '../../apps/server/library.ts'
import {items} from '../contracts/fixtures.mjs'

test('two writers retain conflicts, restore scheduling and preserve original text',async t=>{
  const app=createApp({bootstrapToken:'fixture'})
  registerLibrary(app)
  t.after(()=>app.close())
  let cookie
  const post=(path,payload,headers={})=>app.inject({url:'/api/v1/'+path,method:'POST',headers:{...cookie?{cookie}:{},...headers},payload})
  const auth=await post('setup',{username:'reader',password:'fixture password',bootstrapToken:'fixture'})
  cookie=auth.headers['set-cookie'].split(';')[0]
  const get=async()=> (await app.inject({url:'/api/v1/entries',headers:{cookie}})).json()
  await post('captures',{v:1,items})
  const filter={name:"Trees",tag:"spring",source:"koreader",status:"active",query:"",book:""}
  assert.equal((await post("filters",{...filter,readerId:"other"})).statusCode,400)
  assert.equal((await post("filters",filter)).statusCode,204)
  assert.deepEqual((await get()).filters,[filter])
  const original=(await get()).items[0]
  const edit={v:1,id:'one',entityId:original.id,baseRevision:0,patch:{definition:'foliage',tags:['spring'],status:'suspended'}}
  const path='meanings/edit'
  assert.equal((await post(path,edit,{'x-perigee-reader':'other'})).statusCode,403)
  assert.equal((await post(path,edit)).json().status,'accepted')
  assert.equal((await post(path,edit)).json().status,'accepted')
  const other={...edit,id:'two',patch:{definition:'pages',tags:['books'],status:'active'}}
  assert.equal((await post(path,other)).json().status,'conflict')
  const current=await get()
  assert.deepEqual(current.batch,[])
  assert.equal(current.items[0].revision,1)
  assert.equal(current.items[0].definition,'foliage')
  assert.deepEqual(current.conflicts,[other])
  assert.equal((await post(path,{...other,id:'three',resolves:'two',baseRevision:1})).statusCode,200)
  const resolved=await get()
  assert.deepEqual(resolved.conflicts,[])
  assert.deepEqual(resolved.batch,[original.id])
  assert.deepEqual(resolved.items[0].occurrences,original.occurrences)
  assert.deepEqual(resolved.items[0].tags,['books'])
  const trash={...edit,id:"trash",baseRevision:2,patch:{...edit.patch,status:"trash"}}
  await post(path,trash)
  const now=Date.now()
  assert.equal(purgeExpired(app.db,now+29*86400000),0)
  assert.equal(purgeExpired(app.db,now+31*86400000),1)
  assert.equal((await post(path,{...edit,id:"stale"})).statusCode,404)
  await post("captures",{v:1,items})
  assert.deepEqual((await get()).items,[])
  assert.equal(app.db.prepare("SELECT count(*) n FROM edits").get().n,0)
})

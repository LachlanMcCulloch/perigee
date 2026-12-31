import test from 'node:test'
import assert from 'node:assert/strict'
import { unzipSync,strFromU8 } from 'fflate'
import { createApp } from '../../apps/server/index.ts'
import { registerPlugin } from '../../apps/server/plugin.ts'
test('archive enrolment is owner-only, single use and bound to configured origin',async t=>{
  const app=createApp({bootstrapToken:'fixture'})
  t.after(()=>app.close())
  registerPlugin(app,'https://reader.example')
  const post=(path,payload,cookie)=>app.inject({method:'POST',url:'/api/v1/'+path,payload,headers:cookie?{cookie}:{}})
  const password='synthetic-password'
  const admin=await post('setup',{username:'one',password,bootstrapToken:'fixture'})
  const cookie=admin.headers['set-cookie'].split(';')[0]
  const {grant}= (await post('devices',{name:'Kindle'},cookie)).json()
  const download=await post('plugin',{grant},cookie)
  assert.equal(download.statusCode,200)
  const archive=unzipSync(download.rawPayload)
  assert.ok(archive['perigee.koplugin/main.lua'])
  const file=strFromU8(archive['perigee.koplugin/enrolment.lua'])
  assert.ok(file.includes(grant) && file.includes('https://reader.example') && !file.includes(password))
  await post('admin/readers',{username:'two',password},cookie)
  const other=await post('sessions',{username:'two',password})
  assert.equal((await post('plugin',{grant},other.headers['set-cookie'].split(';')[0])).statusCode,404)
  assert.equal((await post('devices/exchange',{grant})).statusCode,201)
  assert.equal((await post('plugin',{grant},cookie)).statusCode,404)
})

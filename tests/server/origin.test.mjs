import test from 'node:test'
import assert from 'node:assert/strict'
import {createApp} from '../../apps/server/index.ts'

test('accept setup through a host-rewriting proxy only from the configured web origin',async t=>{
  const origin='https://reader.example.test'
  const app=createApp({webOrigin:origin,bootstrapToken:'fixture'})
  t.after(()=>app.close())
  const setup=(extra={})=>app.inject({method:'POST',url:'/api/v1/setup',
    headers:{host:'127.0.0.1:3000',origin,'sec-fetch-site':'same-origin',...extra},
    payload:{username:'fixture',password:'synthetic password',bootstrapToken:'fixture'}})
  for (const headers of [{origin:'https://127.0.0.1:3000'},{origin:'null'},
    {origin:'https://other.example.test','x-forwarded-host':'other.example.test'},
    {'sec-fetch-site':'cross-site'}]) {
    assert.equal((await setup(headers)).json().code,'cross_origin_request')
  }
  const result=await setup()
  assert.equal(result.statusCode,201)
  assert.match(result.headers['set-cookie'],/Secure/)
  assert.equal((await setup()).statusCode,409)
})

test('setup identifies invalid fields without echoing submitted values',async t=>{
  const app=createApp({bootstrapToken:'fixture'})
  t.after(()=>app.close())
  const submit=patch=>app.inject({method:'POST',url:'/api/v1/setup',payload:{
    username:'reader',password:'abcdefghijkl',bootstrapToken:'fixture',...patch}})
  for(const [patch,reason] of [[{password:'abcdefghijk'},/12 to 256/],[{timezone:'bad-zone'},/time zone/],[{username:'bad name'},/letter or number/]]){
    const res=await submit(patch)
    assert.equal(res.statusCode,400)
    assert.match(res.json().message,reason)
    assert.ok(!res.body.includes(Object.values(patch)[0]))
  }
  assert.equal((await submit({})).statusCode,201)
})

test('local launcher accepts only its configured origin and retains secure cookies',async t=>{
  const origin='http://localhost:4317'
  assert.throws(()=>createApp({webOrigin:'http://example.org'}),/HTTPS/)
  const app=createApp({webOrigin:origin,bootstrapToken:'fixture'})
  t.after(()=>app.close())
  const setup=value=>app.inject({method:'POST',url:'/api/v1/setup',headers:{origin:value},
    payload:{username:'fixture',password:'synthetic password',bootstrapToken:'fixture'}})
  assert.equal((await setup('http://localhost:4318')).statusCode,403)
  const response=await setup(origin)
  assert.equal(response.statusCode,201)
  assert.match(response.headers['set-cookie'],/Secure/)
})

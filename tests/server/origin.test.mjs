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

import test from 'node:test'
import assert from 'node:assert/strict'
import {createApp} from '../../apps/server/index.ts'
test('throttle credential endpoints with retry instructions',async t=>{
 const app=createApp()
 t.after(()=>app.close())
 for(const path of ['sessions','setup','devices/exchange']){
  let result
  for(let attempt=0;attempt<16;attempt++) result=await app.inject({method:'POST',url:'/api/v1/'+path,payload:{}})
  assert.equal(result.statusCode,429)
  assert.ok(Number(result.headers['retry-after'])>0)
 }
})

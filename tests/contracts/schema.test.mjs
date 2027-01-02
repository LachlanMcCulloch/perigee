import test from 'node:test'
import assert from 'node:assert/strict'
import * as s from '@perigee/shared'
import {readers,devices,items,review,crossOwner} from './fixtures.mjs'
test('v1 wire round trips',()=>{
 for(const [schema,...values] of [[s.reader,...readers],[s.device,...devices],[s.captures,{v:1,items}],[s.push,{v:1,items:[review]}],[s.response,{v:1,items:[{v:1,id:'one',status:'accepted'}]}],[s.cursor,'abcdef0123456789']])
 for(const value of values) assert.deepEqual(schema.parse(JSON.parse(JSON.stringify(value))),value)
})
test('reject invalid writes and duplicate identifiers',()=>{
 for(const patch of [{v:2},{word:' '},{capturedAt:'yesterday'},crossOwner,{context:{before:'',after:'',extra:true}}])
 assert.throws(()=>s.capture.parse({...items[0],...patch}))
 assert.throws(()=>s.push.parse({v:1,items:[review,review]}))
 assert.throws(()=>s.event.parse({...review,payload:{...review.payload,rating:'great'}}))
})

import 'fake-indexeddb/auto'
import test from 'node:test'
import assert from 'node:assert/strict'
import {ReaderCache} from '../../packages/sync/index.ts'
import {items,review} from '../contracts/fixtures.mjs'
import {replay} from '@perigee/scheduling'
test('atomic projection, restart, lost reply, owner isolation and logout',async()=>{
  const source={readerId:'a',timeZone:'UTC',items:[{id:review.entityId,capture:items[0]}],events:[],goal:20}
  let cache=new ReaderCache('a')
  await cache.update(source)
  await cache.update(undefined,review)
  cache.close()
  cache=new ReaderCache('a')
  const {library,pending}=await cache.update()
  assert.deepEqual(pending,[review])
  assert.equal(library.items[0].dueAt,replay([review]).due.toISOString())
  assert.equal((await cache.update({...source,events:[review]})).library.events.length,1)
  await assert.rejects(cache.update({...source,readerId:'b'}))
  await assert.rejects(cache.acknowledge(review.id,'conflict'))
  await assert.rejects(cache.logout())
  await cache.acknowledge(review.id,'duplicate')
  await cache.logout()
  await assert.rejects(new ReaderCache('a').update())
})
test('suspended offline meaning stays out of the queue after restart',async()=>{
 const source={readerId:'c',timeZone:'UTC',items:[{id:'leaf',capture:items[0]}],events:[],goal:20}
 const cache=new ReaderCache('c')
 const edit={v:1,id:'edit',entityId:'leaf',baseRevision:0,patch:{status:'suspended',tags:['trees'],definition:'a leaf'}}
 await cache.update(source,edit)
 cache.close()
 const reopened=new ReaderCache('c')
 const {library,pending}=await reopened.update()
 assert.equal(library.items[0].revision,1)
 assert.deepEqual(library.batch,[])
 assert.deepEqual(pending,[edit])
 await reopened.acknowledge('edit','accepted')
 await reopened.logout()
})

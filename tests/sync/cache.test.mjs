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

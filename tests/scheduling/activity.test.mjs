import test from 'node:test'
import assert from 'node:assert/strict'
import {activity} from '../../packages/scheduling/activity.ts'
import {review} from '../contracts/fixtures.mjs'
test('activity uses reader calendar across DST, practice, grace until midnight and undo',()=>{
 const events=['2026-03-08T04:30Z','2026-03-08T06:30Z','2026-03-09T04:30Z'].map((occurredAt,i)=>({...review,id:String(i),occurredAt,payload:{...review.payload,mode:'practice'}}))
 const now=new Date('2026-03-10T18:00Z')
 const stats=activity(events,'America/New_York',now)
 assert.deepEqual([stats.current,stats.longest,stats.week,stats.month,stats.lifetime],[3,3,3,3,3])
 assert.equal(activity(events,'UTC',now).current,2)
 assert.equal(activity([...events,{type:'undo',payload:{eventId:'1'}}],'America/New_York',now).current,1)
 assert.equal(activity(events,'America/New_York',new Date('2026-03-11T04:00Z')).current,0)
})

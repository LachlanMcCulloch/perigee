import test from 'node:test'
import assert from 'node:assert/strict'
import {fsrs, createEmptyCard, Rating} from 'ts-fsrs'
test('replay two ratings without random interval fuzz',()=>{
  const scheduler=fsrs({enable_fuzz:false})
  const start=new Date('2026-01-01T00:00:00Z')
  const replay=()=>[Rating.Again,Rating.Good].reduce((card,rating,i)=>
    scheduler.next(card,new Date(+start+i*60000),rating).card,createEmptyCard(start))
  assert.equal(replay().reps,2)
  assert.equal(replay().due.toISOString(),"2026-01-02T00:01:00.000Z")
  assert.deepEqual(replay(),replay())
})

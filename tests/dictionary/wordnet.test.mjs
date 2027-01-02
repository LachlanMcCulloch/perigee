import test from 'node:test'
import assert from 'node:assert/strict'
import {lookupEnglish} from '../../packages/dictionary/wordnet.ts'
test('offline WordNet offsets resolve real glosses and inflections',()=>{
  const bank=lookupEnglish('Bank')
  assert.ok(bank.senses.length>5)
  assert.ok(bank.senses.some(s=>s.partOfSpeech==='verb'))
  assert.match(lookupEnglish('perigee').senses[0].definition,/orbit/)
  assert.equal(lookupEnglish('running').lemma,'run')
  assert.equal(lookupEnglish('mice').lemma,'mouse')
  assert.equal(lookupEnglish("red").lemma,"red")
  assert.equal(lookupEnglish('qzwxblrp'),undefined)
})

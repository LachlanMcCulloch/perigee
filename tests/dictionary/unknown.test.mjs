import test from 'node:test'
import assert from 'node:assert/strict'
import { lookup } from '@perigee/dictionary'
test('ordinary property names are not dictionary data',()=>{
  for (const word of ['constructor','__proto__']) assert.equal(lookup(word),undefined)
})

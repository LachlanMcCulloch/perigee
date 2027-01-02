import test from 'node:test'
import assert from 'node:assert/strict'
import { lookup } from '../../packages/dictionary/index.ts'

test('local lookup returns all senses with definitions and parts of speech', () => {
  const result = lookup('bank')
  assert.equal(result.lemma, 'bank')
  assert.equal(result.senses.length, 3)
  assert.deepEqual(result.senses.map(({ partOfSpeech }) => partOfSpeech), ['noun', 'noun', 'verb'])
  assert.ok(result.senses.every(({ definition }) => definition.length > 0))
})

test('surface forms resolve without changing captured spelling', () => {
  const captured = { word: 'Running' }
  const result = lookup(captured.word)
  assert.equal(result.lemma, 'run')
  assert.equal(captured.word, 'Running')
  assert.equal(lookup('mice').lemma, 'mouse')
})

test('lookup trims and folds case and returns undefined for unsupported input', () => {
  assert.equal(lookup(' BANK ').lemma, 'bank')
  assert.equal(lookup('unknown'), undefined)
  assert.equal(lookup('  '), undefined)
})

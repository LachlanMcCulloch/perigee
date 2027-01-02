import assert from 'node:assert/strict'
import test from 'node:test'
import { dailyQueue, replay, schedulerVersion } from '@perigee/scheduling'
import { event } from '@perigee/shared'

function review(id, entityId, occurredAt, rating = 'good', mode = 'scheduled') {
  return event.parse({
    v: 1, id, entityId, occurredAt, baseRevision: 0, type: 'review',
    payload: { rating, mode, schedulerVersion },
  })
}

function undo(id, entityId, eventId, occurredAt) {
  return event.parse({
    v: 1, id, entityId, occurredAt, baseRevision: 0, type: 'undo',
    payload: { eventId },
  })
}

test('replays by UTC instant and event ID across duplicate delivery and reload', () => {
  const again = review('a', 'word', '2026-01-01T00:00:00Z', 'again')
  const good = review('b', 'word', '2026-01-01T00:01:00Z')
  const expected = replay([again, good])
  assert.equal(expected.reps, 2)
  assert.equal(expected.due.toISOString(), '2026-01-02T00:01:00.000Z')
  assert.deepEqual(replay(JSON.parse(JSON.stringify([good, again, good]))), expected)

  const tiedGood = review('b', 'word', again.occurredAt)
  const swappedIds = [{ ...tiedGood, id: 'a' }, { ...again, id: 'b' }]
  assert.deepEqual(replay([tiedGood, again]), replay([again, tiedGood]))
  assert.notDeepEqual(replay([tiedGood, again]), replay(swappedIds))
  const fractionalAgain = { ...again, id: 'c', occurredAt: '2026-01-01T00:00:00.0001Z' }
  const fractionalGood = { ...tiedGood, occurredAt: '2026-01-01T00:00:00.0002Z' }
  assert.deepEqual(replay([fractionalGood, fractionalAgain]), replay([tiedGood, again]))
})

test('undo rebuilds the schedule and free practice contributes activity only', () => {
  const again = review('a', 'word', '2026-01-01T00:00:00Z', 'again')
  const good = review('b', 'word', '2026-01-01T00:01:00Z')
  const practice = review('p', 'word', '2026-01-01T00:02:00Z', 'easy', 'practice')
  const reverse = undo('undo-b', 'word', good.id, '2026-01-01T00:03:00Z')
  assert.deepEqual(replay([reverse, practice, good, again]), replay([again]))
  assert.equal(replay([practice, reverse, good]), null)
  assert.equal(replay([]), null)

  const foreignUndo = undo('foreign', 'other', good.id, '2026-01-01T00:03:00Z')
  const input = {
    candidates: [{ meaningId: 'word', capturedAt: '2026-01-01T00:00:00Z' }],
    now: new Date('2026-01-01T00:04:00Z'),
    timeZone: 'UTC',
  }
  const practiceOnly = dailyQueue({ ...input, events: [practice, good, reverse] })
  assert.deepEqual(practiceOnly.available, ['word'])
  assert.equal(practiceOnly.reviewed, 0)
  assert.equal(practiceOnly.firstAttemptRecall, null)
  assert.equal(practiceOnly.activeToday, true)
  assert.equal(dailyQueue({ ...input, events: [good, foreignUndo] }).reviewed, 1)
})

test('takes due cards first, mixes introductions and preserves the daily cap across batches', () => {
  const candidates = [
    { meaningId: 'due', capturedAt: '2025-01-01T00:00:00Z' },
    ...Array.from({ length: 5 }, (_, i) => ({
      meaningId: 'recent-' + i, capturedAt: `2026-03-08T07:00:0${i}Z`,
    })),
    ...Array.from({ length: 3 }, (_, i) => ({
      meaningId: 'old-' + i, capturedAt: `2026-02-01T00:00:0${i}Z`,
    })),
  ]
  const oldReview = review('old', 'due', '2026-02-15T00:00:00Z')
  const now = new Date('2026-03-08T08:00:00Z')
  const input = { candidates, now, timeZone: 'America/New_York', events: [oldReview] }
  const queue = dailyQueue(input)
  assert.deepEqual(queue.available, ['due', 'recent-4', 'recent-3', 'recent-2', 'old-0', 'old-1'])
  assert.deepEqual(queue.batch, queue.available.slice(0, 5))
  assert.equal(queue.goal, 20)

  const afterBatch = queue.batch.map((meaningId, i) =>
    review('batch-' + i, meaningId, now.toISOString()))
  assert.deepEqual(dailyQueue({ ...input, events: [oldReview, ...afterBatch] }).available, ['old-1'])

  const onlyRecent = new Set(candidates.filter(candidate => candidate.meaningId.startsWith('recent')).map(candidate => candidate.meaningId))
  assert.deepEqual(dailyQueue({ ...input, eligibleMeaningIds: onlyRecent }).available,
    ['recent-4', 'recent-3', 'recent-2', 'recent-1', 'recent-0'])
  const allIntroduced = [...afterBatch, review('rest', 'old-1', now.toISOString())]
  assert.deepEqual(dailyQueue({ ...input, events: [oldReview, ...allIntroduced] }).available, [])
})

test('counts local first attempts once across DST and serves due misses beyond the goal', () => {
  const now = new Date('2026-03-09T03:30:00Z') // March 8 at 23:30 in New York
  const candidates = [
    { meaningId: 'repeat', capturedAt: '2026-02-01T00:00:00Z' },
    { meaningId: 'before-midnight', capturedAt: '2026-02-01T00:00:00Z' },
  ]
  const events = [
    review('a', 'repeat', '2026-03-08T05:00:00Z', 'again'),
    review('b', 'repeat', '2026-03-08T07:05:00Z', 'good'),
    review('c', 'before-midnight', '2026-03-08T04:59:59Z', 'again'),
    review('d', 'other-collection', '2026-03-09T03:00:00Z', 'easy', 'practice'),
  ]
  const input = { candidates, events, now, timeZone: 'America/New_York', goal: 1 }
  const queue = dailyQueue(input)
  assert.equal(queue.reviewed, 1)
  assert.equal(queue.firstAttemptRecall, 0)
  assert.deepEqual(queue.available, ['before-midnight'])
  assert.equal(dailyQueue({ ...input, now: new Date('2026-03-09T04:00:00Z') }).reviewed, 0)
  const afterUndo = dailyQueue({
    ...input, events: [...events, undo('undo-a', 'repeat', 'a', '2026-03-09T03:01:00Z')],
  })
  assert.equal(afterUndo.reviewed, 1)
  assert.equal(afterUndo.firstAttemptRecall, 1)
})

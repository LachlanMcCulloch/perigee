import { createEmptyCard, fsrs, Rating, type Card, type Grade } from 'ts-fsrs'
import type { Event } from '../shared/index.ts'

export const schedulerVersion = '5.2.3'
const scheduler = fsrs({ enable_fuzz: false })
const ratings = {
  again: Rating.Again,
  hard: Rating.Hard,
  good: Rating.Good,
  easy: Rating.Easy,
} satisfies Record<string, Grade>

type Review = Extract<Event, { type: 'review' }>

function compare(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}

function orderEvents(left: Event, right: Event): number {
  const byTime = Date.parse(left.occurredAt) - Date.parse(right.occurredAt)
  if (byTime !== 0) return byTime
  // Match the v1 UTC timestamp precision even beyond JavaScript's milliseconds.
  const fraction = (instant: string) => (instant.split('.')[1] ?? '').replace(/0*Z$/, '')
  return compare(fraction(left.occurredAt), fraction(right.occurredAt)) || compare(left.id, right.id)
}

function reviewHistory(events: readonly Event[]): Review[] {
  const unique = new Map(events.map(event => [event.id, event]))
  const undone = new Set<string>()
  for (const event of unique.values()) {
    if (event.type !== 'undo') continue
    const target = unique.get(event.payload.eventId)
    if (target?.type === 'review' && target.entityId === event.entityId) undone.add(target.id)
  }

  return [...unique.values()]
    .filter((event): event is Review => event.type === 'review' && !undone.has(event.id))
    .sort(orderEvents)
}

function schedule(reviews: readonly Review[]): Card | null {
  let card: Card | null = null
  for (const review of reviews) {
    if (review.payload.mode !== 'scheduled') continue
    const at = new Date(review.occurredAt)
    card = scheduler.next(card ?? createEmptyCard(at), at, ratings[review.payload.rating]).card
  }
  return card
}

/** Rebuild one meaning's scheduled card from its validated, owner-scoped v1 events. */
export function replay(events: readonly Event[]): Card | null {
  if (new Set(events.map(event => event.entityId)).size > 1) {
    throw new RangeError('Replay requires events for a single meaning')
  }
  return schedule(reviewHistory(events))
}

export interface QueueCandidate {
  meaningId: string
  capturedAt: string
}

export interface DailyQueueInput {
  /** The owner's candidate catalog, including meanings introduced earlier today. */
  candidates: readonly QueueCandidate[]
  /** Validated event history for this owner across collections. */
  events: readonly Event[]
  now: Date
  timeZone: string
  /** Restrict review eligibility by lifecycle or collection while retaining daily history. */
  eligibleMeaningIds?: ReadonlySet<string>
  goal?: number
  batchSize?: number
}

export interface DailyQueue {
  available: string[]
  batch: string[]
  reviewed: number
  firstAttemptRecall: number | null
  activeToday: boolean
  goal: number
}

const recentWindow = 7 * 24 * 60 * 60 * 1000

function isRecent(capturedAt: string, at: Date | number): boolean {
  const age = Number(at) - Date.parse(capturedAt)
  return age >= 0 && age <= recentWindow
}

/** Build the current queue and progress without mutating the catalog or history. */
export function dailyQueue({
  candidates,
  events,
  now,
  timeZone,
  eligibleMeaningIds,
  goal = 20,
  batchSize = 5,
}: DailyQueueInput): DailyQueue {
  const day = new Intl.DateTimeFormat('en', { timeZone, dateStyle: 'short' })
  const today = day.format(now)
  const history = reviewHistory(events.filter(event => Date.parse(event.occurredAt) <= +now))
  const byMeaning = new Map<string, Review[]>()
  const firstAttempts = new Map<string, Review>()
  let activeToday = false
  for (const review of history) {
    const isToday = day.format(new Date(review.occurredAt)) === today
    if (isToday) activeToday = true
    if (review.payload.mode !== 'scheduled') continue
    const reviews = byMeaning.get(review.entityId) ?? []
    reviews.push(review)
    byMeaning.set(review.entityId, reviews)
    if (isToday && !firstAttempts.has(review.entityId)) firstAttempts.set(review.entityId, review)
  }

  const catalog = new Map(candidates.map(candidate => [candidate.meaningId, candidate]))
  const due: { meaningId: string; time: number }[] = []
  const recent: QueueCandidate[] = []
  const historical: QueueCandidate[] = []
  let introduced = 0
  let recentIntroduced = 0
  let historicalIntroduced = 0
  for (const [meaningId, reviews] of byMeaning) {
    const first = Date.parse(reviews[0].occurredAt)
    if (day.format(first) !== today) continue
    introduced++
    const candidate = catalog.get(meaningId)
    if (!candidate) continue
    if (isRecent(candidate.capturedAt, first)) recentIntroduced++
    else historicalIntroduced++
  }

  for (const candidate of catalog.values()) {
    const { meaningId, capturedAt } = candidate
    if (eligibleMeaningIds && !eligibleMeaningIds.has(meaningId)) continue
    const reviews = byMeaning.get(meaningId)
    if (reviews) {
      const card = schedule(reviews)
      if (card && +card.due <= +now) due.push({ meaningId, time: +card.due })
    } else if (Date.parse(capturedAt) <= +now) {
      (isRecent(capturedAt, now) ? recent : historical).push(candidate)
    }
  }

  due.sort((a, b) => a.time - b.time || compare(a.meaningId, b.meaningId))
  recent.sort((a, b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt) || compare(a.meaningId, b.meaningId))
  historical.sort((a, b) => Date.parse(a.capturedAt) - Date.parse(b.capturedAt) || compare(a.meaningId, b.meaningId))

  const slots = Math.max(0, 5 - introduced)
  const recentQuota = Math.min(slots, Math.max(0, 3 - recentIntroduced), recent.length)
  const historicalQuota = Math.min(slots - recentQuota, Math.max(0, 2 - historicalIntroduced), historical.length)
  const newCandidates = [
    ...recent.slice(0, recentQuota),
    ...historical.slice(0, historicalQuota),
    ...recent.slice(recentQuota),
    ...historical.slice(historicalQuota),
  ].slice(0, slots)
  const available = [
    ...due.map(candidate => candidate.meaningId),
    ...newCandidates.map(candidate => candidate.meaningId),
  ]
  const recalled = [...firstAttempts.values()]
    .filter(review => review.payload.rating === 'good' || review.payload.rating === 'easy').length
  return {
    available,
    batch: available.slice(0, batchSize),
    reviewed: firstAttempts.size,
    firstAttemptRecall: firstAttempts.size ? recalled / firstAttempts.size : null,
    activeToday,
    goal,
  }
}

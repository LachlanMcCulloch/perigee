import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { FastifyInstance } from 'fastify'
import { dailyQueue } from '@perigee/scheduling'
import { event } from '@perigee/shared'
import { z } from 'zod'
import { transaction } from './database.ts'
import { HttpError } from './identity.ts'

const channel = z.enum(['webPush', 'ntfy', 'smtp'])
type Channel = z.infer<typeof channel>
type Kind = 'outstandingReviews' | 'missedGoal' | 'backupFailure'

const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/)
const timezone = z.string().max(100).regex(/^[A-Za-z][A-Za-z0-9_+/-]*$/).refine(value => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value })
    return true
  } catch {
    return false
  }
})
const preferences = z.strictObject({
  channels: z.array(channel).max(3).refine(values => new Set(values).size === values.length),
  timezone,
  deliveryTime: time,
  quietHours: z.strictObject({ start: time, end: time }).refine(value => value.start !== value.end).nullable(),
  outstandingReviews: z.boolean(),
  missedGoal: z.boolean(),
  backupFailure: z.boolean(),
})
type Preferences = z.infer<typeof preferences>
type Reader = { id: string; role: 'admin' | 'reader'; timezone: string; settings: string | null }
type Delivery = { reader_id: string; channel: Channel; kind: Kind; occurrence: string; attempts: number }

export type AlertTransport = (alert: {
  id: string
  readerId: string
  channel: Channel
  kind: Kind
  title: string
  body: string
}) => Promise<void>

function settingsFor(reader: Reader): Preferences {
  const settings: Preferences = reader.settings ? preferences.parse(JSON.parse(reader.settings)) : {
    channels: [],
    timezone: reader.timezone,
    deliveryTime: '18:00',
    quietHours: null,
    outstandingReviews: true,
    missedGoal: false,
    backupFailure: reader.role === 'admin',
  }
  if (reader.role !== 'admin') settings.backupFailure = false
  return settings
}

export function registerAlerts(app: FastifyInstance) {
  const db = app.db
  const path = '/api/v1/notification-preferences'
  const findReader = (id: string) => db.prepare(`
    SELECT r.id,r.role,r.timezone,p.settings FROM readers r
    LEFT JOIN notification_preferences p ON p.reader_id=r.id WHERE r.id=?
  `).get(id) as Reader
  app.get(path, async request => settingsFor(findReader(app.principal(request).readerId)))
  app.put(path, async request => {
    const reader = findReader(app.principal(request).readerId)
    const parsed = preferences.safeParse(request.body)
    if (!parsed.success || (reader.role !== 'admin' && parsed.data.backupFailure)) {
      throw new HttpError(400, 'invalid_notification_preferences', 'The notification preferences are invalid.')
    }
    const settings = parsed.data
    transaction(db, () => {
      db.prepare(`
        INSERT INTO notification_preferences(reader_id,settings) VALUES(?,?)
        ON CONFLICT(reader_id) DO UPDATE SET settings=excluded.settings
      `).run(reader.id, JSON.stringify(settings))
      // Retain delivery keys so toggling settings never repeats an occurrence.
      const pending = db.prepare('SELECT channel,kind,occurrence FROM notification_deliveries WHERE reader_id=? AND sent_at IS NULL')
        .all(reader.id) as Pick<Delivery, 'channel' | 'kind' | 'occurrence'>[]
      const cancel = db.prepare(`UPDATE notification_deliveries SET sent_at=?
        WHERE reader_id=? AND channel=? AND kind=? AND occurrence=? AND sent_at IS NULL`)
      for (const item of pending) {
        if (!settings.channels.includes(item.channel) || !settings[item.kind]) {
          cancel.run(Date.now(), reader.id, item.channel, item.kind, item.occurrence)
        }
      }
    })
    return settings
  })
}

function localTime(now: Date, timeZone: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit',
    minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now).map(({ type, value }) => [type, value]))
  return { date: [parts.year, parts.month, parts.day].join('-'), time: [parts.hour, parts.minute].join(':') }
}

function isQuiet(time: string, hours: Preferences['quietHours']) {
  if (!hours) return false
  return hours.start < hours.end
    ? time >= hours.start && time < hours.end
    : time >= hours.start || time < hours.end
}

function enrolled(db: DatabaseSync) {
  return (db.prepare(`SELECT r.id,r.role,r.timezone,p.settings FROM notification_preferences p
    JOIN readers r ON r.id=p.reader_id WHERE NOT EXISTS (SELECT 1 FROM disabled_readers WHERE reader_id=r.id)`).all() as Reader[]).map(reader => ({
    id: reader.id,
    settings: settingsFor(reader),
  })).filter(reader => reader.settings.channels.length > 0)
}

function enqueue(db: DatabaseSync, readerId: string, channels: Channel[], kind: Kind, occurrence: string, now: Date) {
  const insert = db.prepare(`INSERT INTO notification_deliveries(reader_id,channel,kind,occurrence,available_at)
    VALUES(?,?,?,?,?) ON CONFLICT(reader_id,channel,kind,occurrence) DO NOTHING`)
  for (const channel of channels) insert.run(readerId, channel, kind, occurrence, +now)
}

export function recordBackupFailure(db: DatabaseSync, failureId: string, now = new Date()) {
  transaction(db, () => {
    for (const { id, settings } of enrolled(db)) {
      if (settings.backupFailure) enqueue(db, id, settings.channels, 'backupFailure', failureId, now)
    }
  })
}

function currentQueue(db: DatabaseSync, readerId: string, timeZone: string, now: Date) {
  const candidates = db.prepare(`
    SELECT e.entity_id AS meaningId,max(e.occurred_at) AS capturedAt
    FROM events e LEFT JOIN meaning_state ms ON ms.reader_id=e.reader_id AND ms.meaning_id=e.entity_id
    WHERE e.reader_id=? AND e.kind='capture' AND coalesce(ms.status,'active')='active'
    GROUP BY e.entity_id
  `).all(readerId) as { meaningId: string; capturedAt: string }[]
  const events = db.prepare("SELECT payload FROM events WHERE reader_id=? AND kind!='capture' ORDER BY server_sequence")
    .all(readerId).map(row => event.parse(JSON.parse(String(row.payload))))
  return dailyQueue({ candidates, events, now, timeZone })
}

const messages = {
  outstandingReviews: { title: 'Perigee review reminder', body: 'You have reviews available.' },
  missedGoal: { title: 'Perigee daily goal', body: 'Your review goal is still open today.' },
  backupFailure: { title: 'Perigee backup failed', body: 'Check the server backup job.' },
}
const minute = 60_000
const lease = 5 * minute

export async function runAlerts(db: DatabaseSync, deliver: AlertTransport, now = new Date()) {
  const readers = enrolled(db).map(reader => ({
    ...reader,
    local: localTime(now, reader.settings.timezone),
  })).filter(reader => !isQuiet(reader.local.time, reader.settings.quietHours))
  const ready = new Map<string, { date: string; kinds: Set<Kind>; channels: Channel[] }>()
  transaction(db, () => {
    for (const { id, settings, local } of readers) {
      const kinds = new Set<Kind>()
      if (settings.backupFailure) kinds.add('backupFailure')
      ready.set(id, { date: local.date, kinds, channels: settings.channels })
      const deliveryTime = settings.quietHours && isQuiet(settings.deliveryTime, settings.quietHours)
        ? settings.quietHours.end : settings.deliveryTime
      if (local.time < deliveryTime || (!settings.outstandingReviews && !settings.missedGoal)) continue
      const queue = currentQueue(db, id, settings.timezone, now)
      if (!queue.available.length) continue
      if (settings.outstandingReviews) kinds.add('outstandingReviews')
      if (settings.missedGoal && queue.reviewed < queue.goal) kinds.add('missedGoal')
      for (const kind of kinds) {
        if (kind !== 'backupFailure') enqueue(db, id, settings.channels, kind, local.date, now)
      }
    }
  })

  const pending = db.prepare(`SELECT reader_id,channel,kind,occurrence,attempts
    FROM notification_deliveries WHERE sent_at IS NULL AND available_at<=?
    ORDER BY available_at,reader_id,channel,kind,occurrence`).all(+now) as Delivery[]
  const claim = db.prepare(`UPDATE notification_deliveries SET available_at=?,attempts=attempts+1
    WHERE reader_id=? AND channel=? AND kind=? AND occurrence=? AND sent_at IS NULL AND available_at<=? AND attempts=?`)
  const sent = db.prepare(`UPDATE notification_deliveries SET sent_at=?
    WHERE reader_id=? AND channel=? AND kind=? AND occurrence=? AND sent_at IS NULL AND attempts=?`)
  const retry = db.prepare(`UPDATE notification_deliveries SET available_at=?
    WHERE reader_id=? AND channel=? AND kind=? AND occurrence=? AND sent_at IS NULL AND attempts=?`)
  for (const item of pending) {
    const reader = ready.get(item.reader_id)
    if (!reader?.channels.includes(item.channel)) continue
    if (item.kind !== 'backupFailure' && item.occurrence !== reader.date) {
      // A daily reminder never describes a day that has already ended.
      sent.run(+now, item.reader_id, item.channel, item.kind, item.occurrence, item.attempts)
      continue
    }
    if (!reader.kinds.has(item.kind)) continue
    const key = [item.reader_id, item.channel, item.kind, item.occurrence] as const
    if (!claim.run(+now + lease, ...key, +now, item.attempts).changes) continue
    const id = createHash('sha256').update(JSON.stringify(key)).digest('hex')
    try {
      await deliver({ id, readerId: item.reader_id, channel: item.channel, kind: item.kind, ...messages[item.kind] })
    } catch {
      const delay = Math.min(360, 2 ** Math.min(item.attempts, 9)) * minute
      retry.run(+now + delay, ...key, item.attempts + 1)
      continue
    }
    sent.run(+now, ...key, item.attempts + 1)
  }
}

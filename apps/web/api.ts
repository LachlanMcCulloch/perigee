import type { Capture, Event } from '../../packages/shared/index.ts'

export type { Capture, Event }

export interface Entry {
  id: string
  lemma: string
  definition: string
  partOfSpeech: string | null
  capture: Capture
  dueAt: string | null
}

export interface Library {
  timeZone: string
  readerId: string
  items: Entry[]
  batch: string[]
  reviewed: number
  goal: number
  events: Event[]
}

export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export async function request<T>(path: string, body?: object, readerId?:string): Promise<T> {
  const result = await fetch('/api/v1/' + path, body ? {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(readerId ? {'X-Perigee-Reader':readerId} : {}) },
    body: JSON.stringify(body),
  } : undefined)
  if (!result.ok) {
    const body = await result.json().catch(() => null)
    const message = body?.message ?? body?.error?.message
    throw new ApiError(result.status, typeof message === 'string' ? message : 'The server could not complete the request.')
  }
  return result.status === 204 ? undefined as T : result.json()
}

export async function write(path: 'captures' | 'sync/push', item: Capture | Event, readerId?:string) {
  const { items } = await request<{ items: { id: string; status: string }[] }>(path, { v: 1, items: [item] }, readerId)
  const status = items.find(ack => ack.id === item.id)?.status
  if (status !== 'accepted' && status !== 'duplicate') {
    throw new ApiError(409, 'The server could not save this change.')
  }
}

export function describe(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 401) return 'Sign in to continue.'
    return error.message
  }
  return 'Could not reach Perigee. Check your connection and try again.'
}

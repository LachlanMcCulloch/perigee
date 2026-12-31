import { z } from 'zod'

export const revision = 1
const v = z.literal(revision)
export const id = z.string().regex(/^[A-Za-z0-9_-]{1,96}$/)
const instant = z.iso.datetime({local:false, offset:false}).refine(s => s.endsWith('Z'))
const text = z.string().max(8192)
const word = z.string().max(256).refine(s => !!s.trim())
const timezone = z.string().max(80).refine(timeZone => {
  try { new Intl.DateTimeFormat('en',{timeZone}); return !/^[+-]/.test(timeZone) }
  catch { return false }
})
export const reader = z.strictObject({v,id,role:z.enum(['admin','reader']),timezone})
export const device = z.strictObject({v,id,readerId:id,name:word})
export const capture = z.strictObject({
  v,id,source:z.enum(['koreader','manual','import']),word,capturedAt:instant,
  context:z.strictObject({before:text,after:text}).optional(),
  definition:text.optional(),book:z.strictObject({title:word,author:word.optional(),externalId:id.optional()}).optional()
})
const base = {v,id,entityId:id,occurredAt:instant,baseRevision:z.int().nonnegative()}
export const review = z.strictObject({...base,type:z.literal('review'),payload:z.strictObject({
  rating:z.enum(['again','hard','good','easy']),mode:z.enum(['scheduled','practice']),
  schedulerVersion:z.literal('5.2.3')
})})
export const event = z.discriminatedUnion('type',[review,z.strictObject({...base,
  type:z.literal('undo'),payload:z.strictObject({eventId:id})})])
export const cursor = z.string().regex(/^[A-Za-z0-9_-]{16,256}$/)
export const acknowledgement = z.strictObject({v,id,status:z.enum(['accepted','duplicate','conflict','rejected'])})
function batch<T extends z.ZodType<{id:string}>>(schema:T) {
  return z.strictObject({v,items:z.array(schema).min(1).max(100)
    .refine(items=>new Set(items.map(item=>item.id)).size===items.length)})
}
export const captures = batch(capture)
export const push = batch(event)
export const response = batch(acknowledgement)
export type Capture = z.infer<typeof capture>
export type Event = z.infer<typeof event>
export type Reader = z.infer<typeof reader>

export const meaningPatch=z.strictObject({
  definition:text,
  tags:z.array(z.string().trim().min(1).max(64)).max(64),
  status:z.enum(['active','known','suspended','ignored','trash'])
})
export const edit=z.strictObject({
  v,id,entityId:id,baseRevision:z.int().nonnegative(),patch:meaningPatch,
  resolves:id.optional()
})
export type MeaningPatch=z.infer<typeof meaningPatch>
export type Edit=z.infer<typeof edit>

export const savedFilter=z.strictObject({
  name:z.string().trim().min(1).max(64),
  query:z.string().max(256),
  book:z.string().max(256),
  status:z.union([meaningPatch.shape.status,z.literal('')]),
  tag:z.string().max(64),
  source:z.union([capture.shape.source,z.literal('')])
})
export type SavedFilter=z.infer<typeof savedFilter>

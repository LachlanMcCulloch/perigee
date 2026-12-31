import type {FastifyInstance} from 'fastify'
import nodemailer from 'nodemailer'
import * as push from 'web-push'
import {z} from 'zod'
import {HttpError} from './identity.ts'
import type {AlertTransport} from './alerts.ts'

const https=z.url().refine(value=>{
  const u=new URL(value)
  return u.protocol==='https:' && !u.username && !u.password && !u.hash
})
const endpoint=https.refine(value=>['https://fcm.googleapis.com','https://updates.push.services.mozilla.com',
  'https://web.push.apple.com'].includes(new URL(value).origin))
const subscription=z.strictObject({endpoint,expirationTime:z.number().nullable().optional(),
  keys:z.strictObject({p256dh:z.string().regex(/^[\w-]{87}$/),auth:z.string().regex(/^[\w-]{22}$/)})})
const settings=z.strictObject({
  readers:z.record(z.string(),z.strictObject({ntfy:https.optional(),email:z.email().optional()})).default({}),
  smtp:z.strictObject({url:z.url().refine(url=>url.startsWith('smtps://')),from:z.email()}).optional(),
  vapid:z.strictObject({subject:z.string().startsWith('mailto:'),publicKey:z.string(),privateKey:z.string()}).optional()
})

export function registerDelivery(app:FastifyInstance,input:unknown={}):AlertTransport{
  const result=settings.safeParse(input)
  if(!result.success) throw Error('Invalid notification configuration')
  const {readers,smtp,vapid}=result.data
  const mail=smtp && nodemailer.createTransport(smtp.url)
  const db=app.db
  app.get('/api/v1/notification-options',async req=>{
    const {readerId}=app.principal(req)
    const admin=db.prepare("SELECT role FROM readers WHERE id=?").get(readerId)?.role==='admin'
    return {admin,ntfy:!!readers[readerId]?.ntfy,smtp:!!(smtp && readers[readerId]?.email),webPush:vapid?.publicKey??null}
  })
  app.post('/api/v1/push-devices',async(req,reply)=>{
    const {readerId}=app.principal(req)
    const parsed=subscription.safeParse(req.body)
    if(!vapid || !parsed.success) throw new HttpError(400,'invalid_subscription','Push subscription unavailable.')
    const saved=db.prepare(`INSERT INTO push_devices VALUES(?,?,?) ON CONFLICT(endpoint)
      DO UPDATE SET subscription=excluded.subscription WHERE reader_id=excluded.reader_id`)
      .run(readerId,parsed.data.endpoint,JSON.stringify(parsed.data))
    if(!saved.changes) throw new HttpError(409,'already_registered','Remove the previous subscription first.')
    return reply.code(204).send()
  })
  app.delete('/api/v1/push-devices',async(req,reply)=>{
    const {readerId}=app.principal(req)
    const parsed=z.strictObject({endpoint}).safeParse(req.body)
    if(!parsed.success) throw new HttpError(400,'invalid_subscription','Invalid subscription.')
    db.prepare('DELETE FROM push_devices WHERE reader_id=? AND endpoint=?').run(readerId,parsed.data.endpoint)
    return reply.code(204).send()
  })
  return async alert=>{
    const target=readers[alert.readerId]
    if(alert.channel==='ntfy' && target?.ntfy){
      const response=await fetch(target.ntfy,{method:'POST',body:alert.body,headers:{Title:alert.title},
        redirect:'error',signal:AbortSignal.timeout(10000)})
      await response.body?.cancel()
      if(response.ok) return
    } else if(alert.channel==='smtp' && mail && smtp && target?.email){
      await mail.sendMail({from:smtp.from,to:target.email,subject:alert.title,text:alert.body})
      return
    } else if(alert.channel==='webPush' && vapid){
      const devices=db.prepare('SELECT subscription FROM push_devices WHERE reader_id=?').all(alert.readerId)
      for(const device of devices){
        const sub=subscription.parse(JSON.parse(String(device.subscription)))
        try{
          await push.sendNotification(sub,JSON.stringify({title:alert.title,body:alert.body}),{vapidDetails:vapid,TTL:3600,timeout:10000})
        } catch(error){
          if(!(error instanceof push.WebPushError && [404,410].includes(error.statusCode))) throw error
          db.prepare('DELETE FROM push_devices WHERE reader_id=? AND endpoint=?').run(alert.readerId,sub.endpoint)
        }
      }
      if(devices.length) return
    }
    throw Error('Notification destination unavailable')
  }
}

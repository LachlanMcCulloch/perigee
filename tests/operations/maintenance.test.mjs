import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from '../../apps/server/index.ts'
import { dailyBackup } from '../../apps/server/maintenance.ts'
import { registerDelivery } from '../../apps/server/delivery.ts'

test('daily rotation keeps manual backups and does not rotate on failure',async t=>{
  const root=await mkdtemp(join(tmpdir(),'perigee-rotation-'))
  const db=join(root,'test.sqlite')
  const app=createApp({databasePath:db})
  t.after(async()=>{await app.close();await rm(root,{recursive:true})})
  const dir=join(root,'snapshots')
  const date=day=>new Date(Date.UTC(2026,0,day))
  await dailyBackup(db,dir,date(1),2)
  await writeFile(join(dir,'manual.sqlite'),'fixture')
  await dailyBackup(db,dir,date(2),2)
  await assert.rejects(dailyBackup(join(root,'missing'),dir,date(3),2))
  assert.equal((await readdir(dir)).length,3)
  await dailyBackup(db,dir,date(3),2)
  await dailyBackup(db,dir,date(3),2)
  assert.deepEqual((await readdir(dir)).sort(),['manual.sqlite','perigee-daily-2026-01-02.sqlite','perigee-daily-2026-01-03.sqlite'])
})

test('delivery options hide destinations and reject untrusted push origins',async t=>{
  const app=createApp({bootstrapToken:'fixture'})
  t.after(()=>app.close())
  const deliver=registerDelivery(app,{vapid:{subject:'mailto:example@example.test',publicKey:'fixture',privateKey:'private-fixture'}})
  const setup=await app.inject({method:'POST',url:'/api/v1/setup',payload:{username:'reader',password:'synthetic-password',bootstrapToken:'fixture'}})
  const headers={cookie:setup.headers['set-cookie'].split(';')[0]}
  const options=await app.inject({url:'/api/v1/notification-options',headers})
  assert.deepEqual(options.json(),{admin:true,ntfy:false,smtp:false,webPush:'fixture'})
  const response=await app.inject({url:'/api/v1/push-devices',method:'POST',headers,payload:{
    endpoint:'https://other.example.test/api',keys:{p256dh:'a'.repeat(87),auth:'a'.repeat(22)}}})
  assert.equal(response.statusCode,400)
  await assert.rejects(deliver({channel:'ntfy',readerId:setup.json().readerId}))
})

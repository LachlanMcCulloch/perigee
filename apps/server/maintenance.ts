import type { FastifyInstance } from 'fastify'
import { mkdir,readdir,unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { copyDatabase } from './backup.ts'
import { recordBackupFailure,runAlerts } from './alerts.ts'
import { registerDelivery } from './delivery.ts'
import { HttpError } from './identity.ts'

export async function dailyBackup(database:string,folder:string,now:Date,keep=7){
  if(!Number.isSafeInteger(keep)||keep<1) throw Error('Invalid retention count')
  await mkdir(folder,{recursive:true,mode:0o700})
  const name='perigee-daily-'+now.toISOString().slice(0,10)+'.sqlite'
  const files=(await readdir(folder,{withFileTypes:true})).filter(entry=>
    entry.isFile() && /^perigee-daily-\d{4}-\d{2}-\d{2}\.sqlite$/.test(entry.name)
  ).map(entry=>entry.name).sort()
  if(files.includes(name)) return
  await copyDatabase(database,join(folder,name))
  for(const expired of files.slice(0,Math.max(0,files.length+1-keep))) await unlink(join(folder,expired))
}

export function maintenance(app:FastifyInstance,database:string,folder?:string,config?:unknown){
  const deliver=registerDelivery(app,config)
  let running:Promise<void>|undefined
  let lastBackup=''
  const tick=async()=>{
    const now=new Date()
    const day=now.toISOString().slice(0,10)
    if(folder && lastBackup!==day){
      try{
        await dailyBackup(database,folder,now)
        lastBackup=day
      }catch {
        recordBackupFailure(app.db,day,now)
        app.log.error('Daily backup failed')
      }
    }
    if(config) await runAlerts(app.db,deliver,now)
  }
  const start=()=>{
    if(!running) running=tick().catch(()=>app.log.error('Scheduled maintenance failed')).finally(()=>{running=undefined})
  }
  app.post('/api/v1/admin/backups',async(req,reply)=>{
    const {readerId}=app.principal(req)
    if(app.db.prepare('SELECT role FROM readers WHERE id=?').get(readerId)?.role!=='admin')
      throw new HttpError(403,'admin_only','Administrator access required.')
    if(!folder) throw new HttpError(503,'unconfigured','Set BACKUP_DIRECTORY first.')
    await mkdir(folder,{recursive:true,mode:0o700})
    const id=crypto.randomUUID()
    try {await copyDatabase(database,join(folder,'manual-'+id+'.sqlite'))}
    catch {
      recordBackupFailure(app.db,id)
      throw new HttpError(503,'backup_failed','The backup could not be verified.')
    }
    return reply.code(201).send({id})
  })
  if(folder||config){
    const timer=setInterval(start,60000).unref()
    app.addHook('onReady',async()=>{start()})
    app.addHook('preClose',async()=>{clearInterval(timer);await running})
  }
}

import { maintenance } from './maintenance.ts'
import { registerAlerts } from './alerts.ts'
import { purgeExpired } from './retention.ts'
import { registerBooks } from './books.ts'
import { readFileSync } from 'node:fs'
import { registerPortability } from './portability.ts'
import { registerChanges } from './changes.ts'
import { registerPlugin } from './plugin.ts'
import { registerGrouping } from './grouping.ts'
import { registerImports } from './import/index.ts'
import {registerShell} from './shell.ts'
import { createApp } from './index.ts'
import { registerLibrary } from './library.ts'

const app=createApp({
  webOrigin:process.env.WEB_ORIGIN || process.env.PUBLIC_ORIGIN || undefined,
  oidc:process.env.OIDC_ISSUER ? {
    issuer:process.env.OIDC_ISSUER, clientId:process.env.OIDC_CLIENT_ID ?? "",
    clientSecret:process.env.OIDC_CLIENT_SECRET ?? "", redirectUri:process.env.OIDC_REDIRECT_URI ?? ""
  } : undefined,
  databasePath:process.env.DATABASE_PATH ?? 'perigee.sqlite',
  bootstrapToken:process.env.BOOTSTRAP_TOKEN
})
purgeExpired(app.db)
const retentionTimer=setInterval(()=>purgeExpired(app.db),3600000).unref()
app.addHook("onClose",async()=>clearInterval(retentionTimer))
registerLibrary(app)
registerAlerts(app)
const notificationFile=process.env.NOTIFICATION_CONFIG
maintenance(app,process.env.DATABASE_PATH??"perigee.sqlite",process.env.BACKUP_DIRECTORY,notificationFile ? JSON.parse(readFileSync(notificationFile,"utf8")) : undefined)
registerImports(app)
registerGrouping(app)
registerChanges(app)
registerBooks(app,[process.env.BOOKORBIT_ORIGIN,process.env.BOOKORBIT_ORIGINS].filter(Boolean).join(','),fetch,(process.env.BOOKORBIT_ALLOW_HTTP ?? process.env.BOOKORBIT_ALLOW_HOME_HTTP) === '1')
registerPortability(app)
registerPlugin(app,process.env.PUBLIC_ORIGIN)
app.get('/wordnet-license',async (_,reply)=>reply.type('text/plain').send(readFileSync(new URL('../../packages/dictionary/WORDNET-LICENSE.txt',import.meta.url))))
app.get("/health", async () => ({ok:true}))
if (process.env.PERIGEE_API_ONLY !== '1') registerShell(app)
await app.listen({host:process.env.HOST ?? '127.0.0.1',port:Number(process.env.PORT ?? 3000)})

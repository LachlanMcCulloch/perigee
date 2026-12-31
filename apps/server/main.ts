import { fileURLToPath } from 'node:url'
import serve from '@fastify/static'
import { createApp } from './index.ts'
import { registerLibrary } from './library.ts'

const app=createApp({
  databasePath:process.env.DATABASE_PATH ?? 'perigee.sqlite',
  bootstrapToken:process.env.BOOTSTRAP_TOKEN
})
registerLibrary(app)
app.get("/health", async () => ({ok:true}))
await app.register(serve,{root:fileURLToPath(new URL('../web/dist/',import.meta.url))})
await app.listen({host:process.env.HOST ?? '127.0.0.1',port:Number(process.env.PORT ?? 3000)})

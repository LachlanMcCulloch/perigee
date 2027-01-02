import {readFileSync,readdirSync} from 'node:fs'
import type {FastifyInstance} from 'fastify'
import {appPaths} from '../web/routes.ts'

const mime:Record<string,string>={
  html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',
  css:'text/css; charset=utf-8',svg:'image/svg+xml',webmanifest:'application/manifest+json'
}

// Register only known build assets. No request data is ever used as a file path.
export function registerShell(app:FastifyInstance){
  const root=new URL('../web/dist/',import.meta.url)
  const assets=readdirSync(new URL('assets/',root),{withFileTypes:true})
    .filter(f=>f.isFile() && /^[a-zA-Z0-9_-]+\.(js|css)$/.test(f.name))
    .map(f=>'assets/'+f.name)
  for(const path of ['index.html','sw.js','app.webmanifest','icon.svg',...assets]){
    const content=readFileSync(new URL(path,root))
    const contentType=mime[path.split('.').at(-1)!]
    for(const route of path==='index.html'?[...appPaths,'/index.html','/sign-in']:['/'+path]){
      app.get(route,async(_,reply)=>reply.type(contentType)
        .header('X-Content-Type-Options','nosniff')
        .header('Referrer-Policy','no-referrer')
        .header('Cache-Control',route==='/sign-in'?'no-store':path.startsWith('assets/')?'public, max-age=31536000, immutable':'no-cache')
        .send(content))
    }
  }
}

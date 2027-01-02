import { readdirSync, writeFileSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { appPaths } from './routes.ts'
const files=['/','/icon.svg','/app.webmanifest',...readdirSync('dist/assets').map(name=>'/assets/'+name)]
const hash=createHash('sha256').update(JSON.stringify(appPaths))
for(const path of files) hash.update(readFileSync('dist'+(path==='/'?'/index.html':path)))
writeFileSync('dist/sw.js',`
const version='perigee-shell-${hash.digest('hex')}'
const files=${JSON.stringify(files)}
const routes=${JSON.stringify([...appPaths,'/index.html'])}
self.addEventListener("push", event=>{
  if(!event.data) return
  const {title,body}=event.data.json()
  event.waitUntil(self.registration.showNotification(title,{body,icon:"/icon.svg"}))
})
self.addEventListener("notificationclick",event=>{event.notification.close();event.waitUntil(clients.openWindow("/"))})
self.addEventListener('install',event=>event.waitUntil(caches.open(version).then(cache=>cache.addAll(files)).then(()=>self.skipWaiting())))
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>
  Promise.all(keys.filter(key=>key.startsWith('perigee-shell-') && key!==version).map(key=>caches.delete(key))))))
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url)
  if(event.request.method!=='GET' || url.origin!==self.location.origin) return
  if(event.request.mode==='navigate' && routes.includes(url.pathname)){
    event.respondWith(fetch(event.request,{cache:'no-cache'}).then(async response=>{
      if(response.status<500) return response
      return (await caches.match('/',{cacheName:version})) || response
    }).catch(async error=>{
      const saved=await caches.match('/',{cacheName:version})
      if(saved) return saved
      throw error
    }))
    return
  }
  if(files.includes(url.pathname))
    event.respondWith(caches.open(version).then(cache=>cache.match(url.pathname)).then(hit=>hit || fetch(event.request)))
})
`)

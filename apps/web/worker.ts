import { readdirSync, writeFileSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
const files=['/','/icon.svg','/app.webmanifest',...readdirSync('dist/assets').map(name=>'/assets/'+name)]
const hash=createHash('sha256')
for(const path of files) hash.update(readFileSync('dist'+(path==='/'?'/index.html':path)))
writeFileSync('dist/sw.js',`
const version='perigee-shell-${hash.digest('hex')}'
const files=${JSON.stringify(files)}
self.addEventListener("push", event=>{
  if(!event.data) return
  const {title,body}=event.data.json()
  event.waitUntil(self.registration.showNotification(title,{body,icon:"/icon.svg"}))
})
self.addEventListener("notificationclick",event=>{event.notification.close();event.waitUntil(clients.openWindow("/"))})
self.addEventListener('install',event=>event.waitUntil(caches.open(version).then(cache=>cache.addAll(files))))
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>
  Promise.all(keys.filter(key=>key.startsWith('perigee-shell-') && key!==version).map(key=>caches.delete(key))))))
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url)
  if(event.request.method==='GET' && url.origin===self.location.origin && files.includes(url.pathname))
    event.respondWith(caches.open(version).then(cache=>cache.match(url.pathname)).then(hit=>hit || fetch(event.request)))
})
`)

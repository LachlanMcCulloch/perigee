import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {chromium} from 'playwright-core'
import serve from '@fastify/static'
import {createApp} from '../../apps/server/index.ts'
import {registerLibrary} from '../../apps/server/library.ts'
import {registerPlugin} from '../../apps/server/plugin.ts'
import {replay} from '@perigee/scheduling'

const app=createApp({bootstrapToken:'synthetic',secureCookies:false})
registerLibrary(app)
registerPlugin(app)
await app.register(serve,{root:fileURLToPath(new URL('../../apps/web/dist/',import.meta.url))})
const address=await app.listen({host:'127.0.0.1',port:0})
const browser=await chromium.launch({executablePath:process.env.CHROMIUM??'/usr/bin/chromium'})
try {
  const page=await browser.newPage({hasTouch:true})
  page.setDefaultTimeout(12000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  const click=name=>page.getByRole('button',{name}).first().click()
  await page.goto(address)
  await click('First-time setup')
  await page.fill('[name=username]','fixture')
  await page.fill('[name=password]','synthetic-password')
  await page.fill('[name=bootstrapToken]','synthetic')
  await click('Create account')
  await click('Add word')
  await page.fill('[name=word]','running')
  await click('Save word')
  await page.waitForSelector('text=Word saved.')
  await click('Today')
  await page.waitForFunction(async()=>!!(await navigator.serviceWorker.getRegistration())?.active)
  await page.reload()
  await click('Continue review')
  await page.keyboard.press('Space')
  await page.waitForSelector('text=Got it')
  await page.context().setOffline(true)
  await page.keyboard.press('ArrowRight')
  await page.waitForSelector('.end')
  await page.reload()
  await page.waitForSelector('text=Saving 1 change')
  const local=await page.evaluate(async()=>{
    const request=indexedDB.open('perigee-v1-'+localStorage.getItem('perigee-reader'))
    const db=await new Promise(resolve=>request.onsuccess=()=>resolve(request.result))
    const read=db.transaction('library').objectStore('library').getAll()
    const rows=await new Promise(resolve=>read.onsuccess=()=>resolve(read.result))
    db.close()
    return rows[0]
  })
  assert.equal(local.reviewed,1)
  assert.equal(local.items[0].dueAt,replay(local.events).due.toISOString())
  await page.context().setOffline(false)
  await page.waitForSelector('text=Saving 1 change',{state:'hidden'})
  const entries=async()=>page.evaluate(async()=> (await (await fetch('/api/v1/entries')).json()))
  assert.deepEqual((await entries()).events,local.events)
  await page.setViewportSize({width:390,height:844})
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'})
  await page.waitForSelector('html[data-theme="dark"]')
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await page.reload()
  await click('Activity')
  await click('Undo last rating')
  await click('Today')
  await click('Continue review')
  await page.locator('.mobile-reveal').tap()
  await page.getByRole('button',{name:'Got it'}).tap()
  await page.waitForSelector('.end')
  await page.waitForFunction(async()=> (await (await fetch('/api/v1/entries')).json()).events.length===3)
  assert.equal((await entries()).reviewed,1)
  assert.deepEqual(errors,[])
  console.log('Chromium offline restart, Node schedule parity, reconnect and mobile dark layout passed')
} finally {
  await browser.close()
  await app.close()
}

// Run against npm run dev in a clean, disposable checkout with a fresh UAT database.
import { chromium } from 'playwright-core'
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const file = 'apps/web/views.tsx'
const source = readFileSync(file, 'utf8')
const updated = source.replace('Sign in to Perigee', 'Live reload check')
assert.notEqual(updated, source)
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium' })
try {
  const page = await browser.newPage()
  await page.goto('http://localhost:5173/sign-in')
  await page.fill('[name=username]', 'fixture')
  writeFileSync(file, updated)
  await page.getByText('Live reload check').waitFor({ timeout: 12000 })
  assert.equal(await page.inputValue('[name=username]'), 'fixture')
  console.log('React Fast Refresh preserved form input')
} finally {
  if (readFileSync(file, 'utf8') === updated) writeFileSync(file, source)
  await browser.close()
}

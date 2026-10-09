import { chromium } from 'playwright'
import { existsSync } from 'node:fs'
const URL = 'http://localhost:4173'
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
await page.route('**/api/imagine/*', (r) => r.fulfill({ status: 200, body: '{"configured":false}' }))
await page.route(/pollinations\.ai/, (r) => r.fulfill({ status: 403 }))
const input = page.getByRole('textbox', { name: 'Your thought' })
const say = async (t: string, wait = 2800) => { await input.fill(t); await input.press('Enter'); await page.waitForTimeout(wait) }
await page.goto(URL, { waitUntil: 'networkidle' })
await say('I want to design a lightweight drone that can carry a 20-pound payload for 40 minutes', 4000)
await say('run it')
console.log('sim-card visible:', await page.locator('.sim-card').isVisible())
await page.screenshot({ path: '/tmp/feas-01-drone.png' })
await say('what if battery energy density increases 20%', 1500)
await say('run it')
await page.screenshot({ path: '/tmp/feas-02-density.png' })
await say("what's the dominant constraint")
await page.screenshot({ path: '/tmp/feas-03-dominant.png' })
await say('show me three architectures', 3500)
console.log('possibilities:', await page.locator('.possibility').count())
await say('start over', 1000)
await say('i want a travel mug that keeps coffee above 140°F for 8 hours, weighs under 300g, and costs less than $15 to manufacture', 4000)
await say('run it')
await page.screenshot({ path: '/tmp/feas-04-mug.png' })
await say('start over', 1000)
await say('i want to open a 30-room boutique hotel in oxford', 4000)
await say('what occupancy breaks even')
await page.screenshot({ path: '/tmp/feas-05-hotel.png' })
console.log('ERRORS:', errors.length ? errors : 'none')
await browser.close()

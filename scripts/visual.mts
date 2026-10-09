// visual audit — capture the spatial channel at key beats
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
const say = async (t: string, wait = 3500) => { await input.fill(t); await input.press('Enter'); await page.waitForTimeout(wait) }
const shot = async (name: string) => page.screenshot({ path: `/tmp/vis-${name}.png` })

await page.goto(URL, { waitUntil: 'networkidle' })
await say('i want a premium sparkling water brand', 5000)
await say('make the bottle white')
await say('make the liquid red')
await say('give it a silver cap')
await shot('01-bottle')
await say('put it on a marble counter')
await shot('02-marble')
await say('turn it around')
await shot('03-back')
await say('put it in a grocery store')
await shot('04-grocery')
await say('make it nighttime')
await shot('05-night')
await say('start over', 1200)
await say('i want to open a small italian restaurant in oxford', 5000)
await say("there's a marble bar")
await say('make the bar longer')
await shot('06-restaurant')
await say('make it nighttime')
await shot('07-restaurant-night')
await say('show me the interior')
await shot('08-interior')
console.log('ERRORS:', errors.length ? errors : 'none')
await browser.close()

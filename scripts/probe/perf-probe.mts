import { chromium } from 'playwright'
import { existsSync } from 'node:fs'
const chromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const launch = (args: string[] = []) => chromium.launch({
  headless: true, args: ['--enable-unsafe-swiftshader', ...args],
  ...(existsSync(chromePath) ? { executablePath: chromePath } : {}),
})
const rafProbe = (ms: number) => `new Promise(res => {
  let n = 0; const t0 = performance.now()
  const tick = () => { n++; if (performance.now() - t0 < ${ms}) requestAnimationFrame(tick); else res(n / ${ms / 1000}) }
  requestAnimationFrame(tick)
})`
const statsProbe = (ms: number) => `new Promise(res => {
  const info = globalThis.__plaza?.renderer?.info
  let n = 0; const t0 = performance.now()
  const tick = () => { n++; if (performance.now() - t0 < ${ms}) requestAnimationFrame(tick); else res({ fps: +(n / ${ms / 1000}).toFixed(1), calls: info?.render?.calls, tris: info?.render?.triangles }) }
  requestAnimationFrame(tick)
})`
for (const [tag, args] of [['swiftshader', []], ['angle', ['--use-gl=angle']]] as const) {
  const b = await launch(args as string[])
  const p = await b.newPage()
  console.log(`${tag} blank RAF fps:`, await p.evaluate(rafProbe(2000)))
  await p.goto('http://localhost:5199/center', { waitUntil: 'domcontentloaded' })
  await p.waitForFunction(() => (globalThis as any).__plaza, { timeout: 20000 }).catch(() => null)
  await p.waitForTimeout(2500)
  console.log(`${tag} /center:`, JSON.stringify(await p.evaluate(statsProbe(3000))))
  await b.close()
}

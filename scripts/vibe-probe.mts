import { chromium } from '@playwright/test';
import { existsSync, mkdirSync } from 'node:fs';
const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();
await page.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) => r.fulfill({ status: 503, body: '{}' }));
await page.goto('http://localhost:5199/play');
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
await page.evaluate((t) => { const im = (window as any).__imagine; im.engine['working'].seed = 1; im.engine.type(t); }, 'a lush valley');
await page.waitForFunction('!!window.__imagine.engine["working"]?.generation?.spec', undefined, { timeout: 20000 });
await page.waitForTimeout(3500);   // SHORT wait — the transient window
await page.evaluate(`(async () => {
  const im = window.__imagine; const w = im.engine['working']; const gen = w.generation;
  const { naturalHeight } = await import('/src/world/terrain.ts');
  const ground = (x, z) => naturalHeight(gen.spec, gen.seed, w.deltas?.terrain ?? [], x, z, w.deltas?.regions);
  const v = im.view();
  const cx = 448, cz = 448;
  v.camera.position.set(cx, Math.max(ground(cx, cz) + 250, 250), cz);
  v.look.yaw = Math.atan2(448, 448); v.look.pitch = -0.42;
})()`);
await page.waitForTimeout(1200);   // catch it early
mkdirSync('/tmp/vibe-probe', { recursive: true });
await page.screenshot({ path: '/tmp/vibe-probe/lush-early.png' });
const dump = await page.evaluate(`(() => {
  const v = window.__imagine.view();
  const out = [];
  const tmp = { set: () => {} };
  v.scene.traverse((o) => {
    if (!o.isMesh && !o.isPoints && !o.isSprite && !o.isInstancedMesh) return;
    const p = o.getWorldPosition ? o.getWorldPosition(new (o.position.constructor)()) : o.position;
    const pr = p.clone().project(v.camera);
    if (pr.z < 1 && Math.abs(pr.x) < 1.3 && Math.abs(pr.y) < 1.3) {
      out.push({ type: o.type, geo: o.geometry?.type, pos: o.position.toArray().map(n => Math.round(n)),
        name: o.name || o.parent?.name || '', userData: JSON.stringify(o.userData).slice(0, 80),
        sx: +pr.x.toFixed(2), sy: +pr.y.toFixed(2), mat: o.material?.type });
    }
  });
  return out.slice(0, 60);
})()`);
console.log(JSON.stringify(dump, null, 0).slice(0, 3000));
await browser.close();

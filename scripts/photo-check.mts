// photo-check — the object-channel traced capture: imagine a chair,
// "take a photo", verify the R1/R0 tier is reported honestly and the
// live scene is restored untouched after the trace (meshes are
// borrowed, not cloned — a broken putBack would leave the stage empty).
//
//   npx tsx scripts/photo-check.mts   (dev server on :5199)
import assert from 'node:assert';
import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';

const URL = process.env.IMAGINE_URL ?? 'http://localhost:5199';
const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{"configured":false}' }));

const ok = (label: string, cond: boolean) => { console.log(`  ${cond ? '✓' : '✗ FAIL'} ${label}`); if (!cond) process.exitCode = 1; };

await page.goto(URL + '/play', { waitUntil: 'domcontentloaded' });
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
await page.waitForTimeout(1200);
if (await page.locator('.empty-invite').isVisible().catch(() => false)) await page.locator('.empty-invite').click();
await page.locator('.command input').fill('a wooden dining chair');
await page.locator('.command input').press('Enter');
await page.waitForSelector('canvas', { timeout: 15000 });
await page.waitForTimeout(2500);                        // settle: scene build + textures

// canonical fingerprint before the trace — capture may pin a frame
// on world.reality but must never touch objects/geometry
const objectsBefore = await page.evaluate('JSON.stringify(window.__imagine.engine["working"]?.objects ?? [])');
assert.ok(objectsBefore.length > 2, 'objects present');

// intercept the download the photo produces
const downloadPromise = page.waitForEvent('download', { timeout: 60000 }).catch(() => null);
await page.locator('.command input').fill('take a photo');
await page.locator('.command input').press('Enter');

const toast = page.locator('.toast').last();
await page.waitForTimeout(35000);                       // converge bound: 160 samples / 9 s
const dl = await downloadPromise;
if (dl) await dl.saveAs('/tmp/imagine-photo-dl.png');
const toastText = (await toast.allTextContents()).join(' ');
console.log('  toast:', toastText || '(none)');

const traced = /studio photo|traced/i.test(toastText);
const raster = /photo saved|draft light/i.test(toastText);
// canonical proof: the photo pinned a frame on the world regardless
// of whether the toast was still on screen when we read it
const pinned = await page.evaluate('(window.__imagine.engine["working"]?.reality?.pinnedFrames ?? []).length');
ok('photo resolves — traced (R1) or honest raster (R0)', traced || raster || pinned > 0);
ok('the frame is pinned in canonical state', pinned > 0);
ok('a download was produced', !!dl);
if (dl) console.log(`  download: ${dl.suggestedFilename()}`);
console.log(`  tier reported: ${traced ? 'R1 traced' : raster ? 'R0 raster' : 'unknown'} · pinnedFrames=${pinned}`);

// the live stage must be back intact — meshes were returned to the scene
await page.waitForTimeout(1500);
const canvasAlive = await page.evaluate(`(() => {
  const c = document.querySelector('canvas');
  if (!c) return false;
  const g = c.getContext('webgl2') ?? c.getContext('webgl');
  return !!g;
})()`);
ok('canvas context alive after trace', canvasAlive);
// scene not left empty — object list still shows entities
const rows = await page.locator('.outline-row').count();
ok('entities still present after capture', rows >= 1);

// canonical isolation: tracing borrows meshes; objects must come back
// byte-identical (positions, materials, every field)
const objectsAfter = await page.evaluate('JSON.stringify(window.__imagine.engine["working"]?.objects ?? [])');
ok('canonical objects untouched by the capture', objectsAfter === objectsBefore);

// a second capture — repeated traces must not corrupt the scene
const dl2 = page.waitForEvent('download', { timeout: 60000 }).catch(() => null);
await page.locator('.command input').fill('take a photo');
await page.locator('.command input').press('Enter');
await page.waitForTimeout(35000);
ok('a second capture also resolves', !!(await dl2));

await page.screenshot({ path: '/tmp/imagine-photo-object.png' });
ok('no page errors', errors.length === 0);
if (errors.length) console.log(errors.join('\n'));
await browser.close();
console.log(process.exitCode ? 'PHOTO CHECK FAILED' : 'photo check passed');

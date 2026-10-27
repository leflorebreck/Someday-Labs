// ─────────────────────────────────────────────────────────────
// REALISM SHOTS — six representative creations at three distances
// (wide / mid / macro) for the hard realism gate's before/after
// comparison. Provider endpoints are mocked; no paid requests.
//
//   npx vite --port 5199        (dev server)
//   npx tsx scripts/realism-shots.mts [before|after]
// ─────────────────────────────────────────────────────────────
import { chromium } from '@playwright/test';
import { existsSync, mkdirSync } from 'node:fs';

const phase = process.argv[2] ?? 'before';
const outDir = `docs/screens/realism/${phase}`;
mkdirSync(outDir, { recursive: true });

const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs: string[] = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.addInitScript(() => { (globalThis as any).__IMAGINE_CONSTRUCT = true; });
await page.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) =>
  r.fulfill({ status: 503, contentType: 'application/json', body: '{"configured":false}' }));

const scenes: { name: string; idea: string }[] = [
  { name: 'cafe', idea: 'a small café with a marble bar and a round table' },
  { name: 'perfume', idea: 'a luxury perfume bottle' },
  { name: 'watch', idea: 'a mechanical wristwatch' },
  { name: 'rocket', idea: 'a two-stage rocket' },
  { name: 'chair', idea: 'a wooden dining chair' },
];

const shots = async (name: string) => {
  const canvas = page.locator('canvas.spatial-canvas');
  const box = (await canvas.boundingBox())!;
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  await page.screenshot({ path: `${outDir}/${name}-wide.png` });
  for (const [dist, delta] of [['mid', -900], ['macro', -2000]] as const) {
    await page.mouse.move(cx, cy);
    await page.mouse.wheel(0, delta as number);
    await page.waitForTimeout(900);
    await page.screenshot({ path: `${outDir}/${name}-${dist}.png` });
  }
};

// traced phase — the same viewpoints, but each frame is the PNG the
// photo command downloads: R1 converged GI on the live scene, not a
// screenshot of the raster canvas. Falls back to R0 pixels honestly
// if tracing is unavailable (the tier is in the filename it would
// have used — we record what we actually got).
const tracedShots = async (name: string) => {
  const canvas = page.locator('canvas.spatial-canvas');
  const box = (await canvas.boundingBox())!;
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const snap = async (dist: string) => {
    const dl = page.waitForEvent('download', { timeout: 45000 });
    await page.locator('.command input').fill('take a photo');
    await page.locator('.command input').press('Enter');
    const d = await dl;
    await d.saveAs(`${outDir}/${name}-${dist}.png`);
    const tier = /-r1\.png$/i.test(d.suggestedFilename()) ? 'R1' : /-r0\.png$/i.test(d.suggestedFilename()) ? 'R0' : '?';
    if (tier !== 'R1') console.log(`  ⚠ ${name}-${dist}: ${d.suggestedFilename()}`);
    return tier;
  };
  const tiers: string[] = [];
  tiers.push(await snap('wide'));
  for (const [dist, delta] of [['mid', -900], ['macro', -2000]] as const) {
    await page.mouse.move(cx, cy);
    await page.mouse.wheel(0, delta as number);
    await page.waitForTimeout(900);
    tiers.push(await snap(dist));
  }
  return tiers;
};

for (const s of scenes) {
  await page.goto('http://localhost:5199/play?idea=' + encodeURIComponent(s.idea));
  await page.waitForSelector('canvas.spatial-canvas', { timeout: 20000 });
  await page.waitForTimeout(3500); // let materials/env settle
  if (phase === 'traced') {
    const tiers = await tracedShots(s.name);
    console.log(`${s.name} ✓ [${tiers.join('/')}]`);
  } else {
    await shots(s.name);
    console.log(`${s.name} ✓`);
  }
}

// one generated world vista — terrain, water, vegetation, sky
await page.goto('http://localhost:5199/play?world=alpine-lake');
await page.waitForSelector('canvas.spatial-canvas', { timeout: 20000 });
await page.waitForTimeout(6000);
const wb = (await page.locator('canvas.spatial-canvas').boundingBox())!;
if (phase === 'traced') {
  // WorldView only traces when world.reality.tier is engaged —
  // "studio quality" flips it before the photo converges
  await page.locator('.command input').fill('studio quality');
  await page.locator('.command input').press('Enter');
  await page.waitForTimeout(5000);                  // BVH build + first samples
  const snap = async (dist: string) => {
    const dl = page.waitForEvent('download', { timeout: 45000 });
    await page.locator('.command input').fill('take a photo');
    await page.locator('.command input').press('Enter');
    const d = await dl;
    await d.saveAs(`${outDir}/alpine-${dist}.png`);
    if (!/-r1\.png$/i.test(d.suggestedFilename())) console.log(`  ⚠ alpine-${dist}: ${d.suggestedFilename()}`);
  };
  await snap('wide');
  await page.mouse.move(wb.x + wb.width / 2, wb.y + wb.height / 2);
  await page.mouse.wheel(0, -600);                 // gentler: -1400 put the camera inside terrain
  await page.waitForTimeout(1200);
  await snap('mid');
} else {
  await page.screenshot({ path: `${outDir}/alpine-wide.png` });
  await page.mouse.move(wb.x + wb.width / 2, wb.y + wb.height / 2);
  await page.mouse.wheel(0, -1400);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${outDir}/alpine-mid.png` });
}
console.log('alpine ✓');

console.log('errors:', errs.length ? errs.slice(0, 4) : 'none');
console.log(`realism ${phase}: ${scenes.length * 3 + 2} captures → ${outDir}`);
await browser.close();

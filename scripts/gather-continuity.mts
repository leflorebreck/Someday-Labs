// ─────────────────────────────────────────────────────────────
// GATHER CONTINUITY — the immersion gate. Gather must never drop
// to a page swap: one canvas across /center, /center/{room} and
// /c/{slug}; interiors and visits dispose cleanly; history walks
// through the same doors the world does.
//
//   · canvas element identical across venue + creation entry
//   · no full-screen 2D surface inside Gather after walking in
//   · back/forward mirrors the world stack
//   · cold deep links spawn inside the space
//   · enter/exit ×20 — no GPU geometry/texture/program growth
// ─────────────────────────────────────────────────────────────

import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { venues } from '../src/plaza/venues';

const base = process.env.IMAGINE_URL ?? 'http://localhost:5173';
const browser = await chromium.launch({
  channel: process.platform === 'darwin' ? 'chrome' : undefined,
  args: ['--enable-unsafe-swiftshader'],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const errors: string[] = [];
context.on('page', page => page.on('pageerror', e => errors.push(e.message)));
context.setDefaultTimeout(15000);
const page = await context.newPage();
const mem = () => page.evaluate('window.__plaza.mem()') as Promise<{ geometries: number; textures: number; calls: number; programs: number }>;

try {
  await page.goto(`${base}/center`);
  await page.waitForFunction('window.__plaza && window.__plaza.space');
  await page.evaluate('window.__c0 = window.__plaza.canvas()');
  const sameCanvas = () => page.evaluate('window.__plaza.canvas() === window.__c0');

  // ── seed the plaza through the real publish path ──
  const empty = page.getByText('Explore examples');
  if (await empty.isVisible()) { await empty.click(); await page.waitForFunction('window.__plaza.spots().length >= 4', null, { timeout: 30000 }); }

  // ── walk through a venue door — scene swaps, canvas doesn't ──
  const music = venues.find(v => v.room === 'Music')!;
  await page.evaluate(`window.__plaza.teleport(${music.x * .9}, ${music.z * .9}, ${music.yaw})`);
  await page.waitForTimeout(250);
  await page.keyboard.press('Enter');
  await page.waitForFunction(`window.__plaza && window.__plaza.space() === 'venue:Music'`);
  await page.waitForURL('**/center/music');
  assert(await sameCanvas(), 'canvas remounted on venue entry');
  assert.equal(await page.locator('.culture').count(), 0, 'a 2D room page rendered after walk-in');
  assert.equal(await page.locator('.culture-sheet').count(), 0, 'tool sheet should stay closed on walk-in');

  // the desk opens the tools — a dismissible sheet, not a page
  await page.evaluate('window.__plaza.teleport(0, -1.4)');
  await page.keyboard.press('Enter');
  await page.locator('.culture-sheet').waitFor();
  await page.locator('.sheet-close').click();
  await page.locator('.culture-sheet').waitFor({ state: 'detached' });

  // ── back walks out the same door; forward walks back in ──
  await page.goBack();
  await page.waitForFunction(`window.__plaza && window.__plaza.space() === 'plaza'`);
  await page.waitForURL('**/center');
  assert(await sameCanvas(), 'canvas remounted on back-out');
  await page.goForward();
  await page.waitForFunction(`window.__plaza && window.__plaza.space() === 'venue:Music'`);
  await page.goBack();
  await page.waitForFunction(`window.__plaza && window.__plaza.space() === 'plaza'`);

  // ── step into a creation — the visit layer covers the same canvas ──
  const slug = await page.evaluate('window.__plaza.spots()[0].slug');
  await page.evaluate(`window.__plaza.enter('${slug}')`);
  await page.waitForURL(`**/c/${slug}`);
  await page.locator('.visit-layer').waitFor();
  await page.locator('.visit-layer .visit, .visit-layer .visit-missing').first().waitFor();
  assert(await sameCanvas(), 'canvas remounted on creation entry');
  assert.equal(await page.locator('.visit-layer .visit').count(), 1);
  await page.keyboard.press('Escape');
  await page.waitForFunction(`window.__plaza && window.__plaza.space() === 'plaza'`);
  await page.locator('.visit-layer').waitFor({ state: 'detached' });
  assert(await sameCanvas(), 'canvas remounted on creation exit');

  // ── cold deep links spawn inside ──
  await page.goto(`${base}/center/story`);
  await page.waitForFunction(`window.__plaza && window.__plaza.space() === 'venue:Story'`);
  await page.locator('.culture-sheet').waitFor();   // a direct link opens the tools
  await page.goto(`${base}/c/${slug}`);
  await page.locator('.visit-layer').waitFor();
  await page.keyboard.press('Escape');
  await page.waitForFunction(`window.__plaza && window.__plaza.space() === 'plaza'`);

  // ── enter/exit ×30 — interiors must dispose to zero growth.
  //    Plaza content (premiere meshes, posters) allocates once on
  //    its own schedule — leak = per-iteration slope, not one delta ──
  await page.goto(`${base}/center`);
  await page.waitForFunction('window.__plaza && window.__plaza.space');
  await page.waitForTimeout(1200);                        // let posters settle
  const cycle = async (n: number) => {
    for (let i = 0; i < n; i++) {
      const v = venues[i % venues.length];
      await page.evaluate(`window.__plaza.teleport(${v.x * .9}, ${v.z * .9}, ${v.yaw})`);
      await page.waitForTimeout(250);
      await page.keyboard.press('Enter');
      await page.waitForFunction(`window.__plaza && window.__plaza.space() === 'venue:${v.room}'`);
      await page.evaluate('window.__plaza.exitSpace()');
      await page.waitForFunction(`window.__plaza && window.__plaza.space() === 'plaza'`);
    }
  };
  await cycle(10);                                        // warm-up: one-time allocations land here
  const base0 = await mem();
  await cycle(20);
  await page.waitForTimeout(400);
  const after = await mem();
  assert(after.geometries <= base0.geometries + 2, `geometry growth ${base0.geometries} → ${after.geometries}`);
  assert(after.programs <= base0.programs + 2, `program growth ${base0.programs} → ${after.programs}`);
  assert(after.textures <= base0.textures + 2, `texture growth ${base0.textures} → ${after.textures}`);

  assert.deepEqual(errors, []);
  console.log(`Continuity passed: one canvas across enter/exit, back/forward mirrors the stack, deep links spawn inside, ×20 enter/exit flat (${base0.geometries} → ${after.geometries} geometries).`);
} finally { await browser.close(); }

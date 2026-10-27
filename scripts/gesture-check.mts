import { chromium } from '@playwright/test';
const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
import { existsSync } from 'node:fs';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
const errs: string[] = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.addInitScript(() => { (globalThis as any).__IMAGINE_CONSTRUCT = true; });
await page.route(/pollinations\.ai|googleapis\.com/, (r) => r.fulfill({ status: 403, body: '{}' }));
await page.goto('http://localhost:5199/legacy');
const input = page.getByRole('textbox', { name: 'Your thought' });
await input.fill('imagine a small café with a marble bar and a round table');
await input.press('Enter');
await page.waitForTimeout(2500);
const canvas = page.locator('canvas.spatial-canvas');
await canvas.waitFor({ timeout: 15000 });
await page.waitForTimeout(800);
const box = (await canvas.boundingBox())!;

// scan a coarse grid for a movable entity — pointerdown + small move;
// if a drag catches, the gesture chip appears
const chip = page.locator('.select-chip.gesture');
let grabbed = false;
outer:
for (let gy = 0.3; gy <= 0.85; gy += 0.11) {
  for (let gx = 0.2; gx <= 0.85; gx += 0.11) {
    const x = box.x + box.width * gx, y = box.y + box.height * gy;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 10, y + 6, { steps: 2 });
    if (await chip.count()) {
      console.log('grabbed:', await chip.textContent());
      await page.screenshot({ path: '/tmp/imagine-drag-mid.png' });
      // sweep while holding — if a canonical drop target appears, release on it
      let dropped = false;
      for (let sx = -160; sx <= 420 && !dropped; sx += 60) {
        for (let sy = -80; sy <= 220 && !dropped; sy += 50) {
          await page.mouse.move(x + sx, y + sy, { steps: 3 });
          const label = (await chip.count()) ? await chip.textContent() : '';
          if (label && /set .* on /.test(label)) {
            console.log('drop target:', label);
            dropped = true;
          }
        }
      }
      if (!dropped) console.log('no canonical drop target in sweep — releasing as move');
      await page.mouse.up();
      grabbed = true;
      break outer;
    }
    await page.mouse.up();
    await page.waitForTimeout(120);
  }
}
console.log('grabbed an entity:', grabbed);
await page.waitForTimeout(1400); // let the commit coalesce + persist
const world = await page.evaluate(() => {
  const raw = localStorage.getItem('imagine.history.v1');
  if (!raw) return null;
  const h = JSON.parse(raw);
  const node = h.nodes.find((n: any) => n.id === h.headId);
  return { objects: (node?.world?.objects ?? []).map((o: any) => ({ name: o.name, offset: o.offset, on: o.placedOn, v: o.v })) };
});
console.log('world objects:', JSON.stringify(world));
await page.screenshot({ path: '/tmp/imagine-drag-done.png' });

// second pass: shift-drag → rotate, then alt-drag → duplicate.
// deselect first so adornment hits don't shadow entity hits.
const scan = async (mods: { alt?: boolean; shift?: boolean }, expect: RegExp) => {
  await page.mouse.click(box.x + box.width * 0.03, box.y + box.height * 0.05);
  await page.waitForTimeout(150);
  for (let gy = 0.3; gy <= 0.85; gy += 0.11) {
    for (let gx = 0.2; gx <= 0.85; gx += 0.11) {
      const x = box.x + box.width * gx, y = box.y + box.height * gy;
      if (mods.shift) await page.keyboard.down('Shift');
      if (mods.alt) await page.keyboard.down('Alt');
      await page.mouse.move(x, y); await page.mouse.down();
      await page.mouse.move(x + 60, y + 20, { steps: 4 });
      const label = (await chip.count()) ? await chip.textContent() : null;
      const caught = !!label && expect.test(label);
      console.log(`${mods.alt ? 'alt' : 'shift'}-drag@${gx.toFixed(2)},${gy.toFixed(2)}:`, label ?? 'no catch');
      await page.mouse.up();
      await page.keyboard.up('Shift'); await page.keyboard.up('Alt');
      if (caught) return true;
      await page.waitForTimeout(80);
    }
  }
  return false;
};
const rotated = await scan({ shift: true }, /turning/);
await page.waitForTimeout(1400);
const duped = await scan({ alt: true }, /another|carrying/);
await page.waitForTimeout(1400);
const after = await page.evaluate(() => {
  const h = JSON.parse(localStorage.getItem('imagine.history.v1') ?? 'null');
  const node = h?.nodes.find((n: any) => n.id === h.headId);
  return (node?.world?.objects ?? []).map((o: any) => ({ name: o.name, rot: o.rotateY, off: o.offset, on: o.placedOn, v: o.v }));
});
console.log('rotate caught:', rotated, '| dup caught:', duped);
console.log('after:', JSON.stringify(after));
await page.screenshot({ path: '/tmp/imagine-gestures.png' });
console.log('pageerrors:', errs.length ? errs : 'none');
await browser.close();
console.log(grabbed ? 'GESTURE OK' : 'GESTURE: nothing grabbed');

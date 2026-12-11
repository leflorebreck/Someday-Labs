// Live QA: real assembly endpoint, real 3D channel; image provider
// mocked to a tiny PNG so campaign requests don't burn quota.
import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
import type { ImaginationState } from '../src/core/types';

const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'] , ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));
// stub only the image channel — keep /api/imagine/assemble + status real
await page.route('**/api/imagine/represent', (route) => route.fulfill({
  status: 200, contentType: 'application/json',
  body: JSON.stringify({ image: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' }),
}));

const input = page.getByRole('textbox', { name: 'Your thought' });
const say = async (text: string, wait = 1500) => { await input.fill(text); await input.press('Enter'); await page.waitForTimeout(wait); };
const world = () => page.evaluate(() => {
  const h = JSON.parse(localStorage.getItem('imagine.history.v1') ?? '{}');
  return h.nodes?.find((n: { id: string }) => n.id === h.headId)?.world as ImaginationState | undefined;
});
const status = () => page.locator('.thought-status').textContent().catch(() => '');
const shot = (name: string) => page.screenshot({ path: `/tmp/qa-${name}.png` });

const only = process.argv[2];
const flows: Record<string, { open: string; steps: string[] }> = {
  espresso: {
    open: 'i want to design a premium espresso machine',
    steps: ['make it narrower', 'use brushed stainless steel', 'add walnut accents', 'move the controls to the front', 'make it more understated', 'put it on a marble kitchen counter', 'show me the back', 'give me three directions', 'compare them', 'go back'],
  },
  perfume: {
    open: 'i want to create a luxury perfume',
    steps: ['make the bottle taller', 'use smoked glass', 'make the cap brushed silver', 'make the liquid amber', 'put it in a luxury hotel bathroom', 'give me three directions', 'go back'],
  },
  watch: {
    open: 'i want to design a luxury watch',
    steps: ['make the case thinner', 'make the dial black', 'use brushed titanium', 'give it a dark brown leather strap', 'put it on a walnut desk', 'show me the back', 'give me three directions'],
  },
  chair: {
    open: 'i want to design a premium lounge chair',
    steps: ['make the back taller', 'use walnut', 'make the upholstery cream', 'make it less bulky', 'put it in a modern living room', 'give me three directions'],
  },
  headphones: {
    open: 'i want to design premium headphones',
    steps: ['make the ear cups matte black', 'use brushed aluminum', 'put it on a walnut desk', 'give me three directions'],
  },
  lamp: {
    open: 'i want to design a luxury desk lamp',
    steps: ['make the arm longer', 'use brass', 'put it in a study', 'give me three directions'],
  },
};

try {
  await page.goto('http://localhost:5173/legacy');
  await page.waitForTimeout(800);
  for (const [key, flow] of Object.entries(flows)) {
    if (only && key !== only) continue;
    console.log(`\n=== ${key.toUpperCase()} ===`);
    await say('start over', 900);
    const t0 = Date.now();
    await say(flow.open, 3000);
    // the opening commits only after the assemble round-trip — poll
    let w1 = await world();
    while ((!w1 || !w1.objects?.some((o) => o.form)) && Date.now() - t0 < 120000) {
      await page.waitForTimeout(3000);
      w1 = await world();
      if (w1?.subject && !w1.objects.some((o) => o.form) && (await status()) === 'Your current view') break; // fell back to basic preview
    }
    w1 = w1!;
    const comps = (w1.objects ?? []).filter((o) => o.form);
    console.log(`subject: ${w1.subject} | kind: ${w1.subjectKind} | components with form: ${comps.length} | assemble ${Date.now() - t0}ms`);
    console.log('  names:', comps.map((c) => `${c.name}(${c.form!.shape}${c.parent && c.parent !== w1.subjectId ? '←' + (w1.objects.find((p) => p.id === c.parent)?.name ?? c.parent) : ''})`).join(', '));
    const canvas = await page.locator('.spatial-canvas').isVisible().catch(() => false);
    console.log(`  spatial canvas: ${canvas} | status: ${await status()}`);
    await shot(`${key}-1-open`);
    for (let i = 0; i < flow.steps.length; i++) {
      await say(flow.steps[i], 2600);
      const w = (await world())!;
      const locs = w.objects.filter((o) => o.location).map((o) => `${o.name}:${o.location}`);
      const branchInfo = `branches:${Object.keys(w.branches ?? {}).length} ver:${(w as { version?: number }).version ?? '?'}`;
      console.log(`  [${flow.steps[i]}] subject:${w.subjectId === w1.subjectId ? 'SAME' : 'CHANGED!'} objs:${w.objects.length} ${locs.length ? 'loc[' + locs.join(',') + ']' : ''} ${branchInfo} status:${await status()}`);
    }
    await shot(`${key}-2-final`);
  }
  console.log('\npage errors:', errors.length ? errors : 'none');
} finally {
  await browser.close();
}

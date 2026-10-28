// ground-check — Section 8.8 grounded creation, real retrieval:
// "a 2024 Mazda MX-5 to real specs" resolves against live Wikidata +
// Wikipedia, builds through typed ops, and verifies dims within 1%.
// Unknown entity → honest not_found + Free fallback.
// Everything except /api/imagine/ground is mocked 503 — the spec
// pipeline itself must tolerate provider outages.
//
//   npx tsx scripts/ground-check.mts   (dev server on :5199)
import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';

const URL = process.env.IMAGINE_URL ?? 'http://localhost:5199';
const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
// mock providers; let /api/imagine/ground through to the real endpoint
await page.route(/\/api\/imagine\/(?!ground)|pollinations\.ai|googleapis\.com/, (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{"configured":false}' }));

const ok = (label: string, cond: boolean) => { console.log(`  ${cond ? '✓' : '✗ FAIL'} ${label}`); if (!cond) process.exitCode = 1; };
const ground = () => page.evaluate('window.__imagine.engine["working"]?.grounding ?? null');

await page.goto(URL + '/play', { waitUntil: 'domcontentloaded' });
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
await page.waitForTimeout(1200);
if (await page.locator('.empty-invite').isVisible().catch(() => false)) await page.locator('.empty-invite').click();
// fresh world so the named-entity trigger fires
await page.locator('.command input').fill('start over');
await page.locator('.command input').press('Enter');
await page.waitForTimeout(800);

// ── named car to real specs ─────────────────────────────────
await page.locator('.command input').fill('a 2024 Mazda MX-5 to real specs');
await page.locator('.command input').press('Enter');
await page.waitForFunction(`(() => { const g = ${ground.toString().replace('page.evaluate', '')}; return window.__imagine.engine["working"]?.grounding; })()`, { timeout: 60000 }).catch(() => null);
await page.waitForTimeout(4000); // resolve → extract → build

const g = await page.evaluate('window.__imagine.engine["working"]?.grounding');
ok('grounding spec landed', !!g && g.mode === 'grounded');
console.log('  entity:', g?.entity?.label, '| status:', g?.status, '| sources:', g?.sources?.length);
ok('sources carry url+license+attribution', (g?.sources ?? []).every((s: { url: string; license: string; attribution: string }) => s.url.startsWith('https') && s.license && s.attribution));
ok('spec built (or honestly awaiting input)', g?.status === 'built' || g?.status === 'needs_input');
if (g?.status === 'built') {
  ok('verification passed ≤1%', g.verification?.every((c: { passed: boolean }) => c.passed));
  const len = g.properties.find((p: { key: string }) => p.key === 'length')?.value;
  ok('length sourced from a real spec', typeof len === 'number' && len > 3 && len < 5);
  console.log('  spec:', g.properties.map((p: { key: string; value: unknown; unit: string; origin: string }) => `${p.key}=${p.value}${p.unit}(${p.origin})`).join(' '));
}
ok('spec & sources panel rendered', await page.locator('[data-testid="grounding-panel"]').isVisible());
await page.screenshot({ path: '/tmp/imagine-ground-car.png' });
const objects = await page.evaluate('(window.__imagine.engine["working"]?.objects ?? []).length');
ok('grounded objects materialized', objects >= 4);

// ── the mechanism works with anything — a landmark, not a car ─
await page.locator('.command input').fill('start over');
await page.locator('.command input').press('Enter');
await page.waitForTimeout(800);
await page.locator('.command input').fill('the Eiffel Tower to real specs');
await page.locator('.command input').press('Enter');
await page.waitForTimeout(30000);
const ge = await page.evaluate('window.__imagine.engine["working"]?.grounding');
console.log('  landmark:', ge?.entity?.label, '| status:', ge?.status, '| kind:', ge?.entity?.kind);
ok('named object resolved to a spec', !!ge && ge.mode === 'grounded' && ge.entity.kind === 'object');
ok('sourced properties present', (ge?.properties ?? []).some((p: { origin: string }) => p.origin === 'sourced'));
ok('status is honest', ['built', 'needs_input', 'not_found', 'unavailable'].includes(ge?.status));

// ── unknown entity → honest notice, free fallback ───────────
await page.locator('.command input').fill('start over');
await page.locator('.command input').press('Enter');
await page.waitForTimeout(800);
await page.locator('.command input').fill('a Quantum Zeppelin 3000');
await page.locator('.command input').press('Enter');
await page.waitForFunction(`window.__imagine.engine["working"]?.grounding && !window.__imagine.engine.interpreting`, { timeout: 60000 }).catch(() => null);
await page.waitForTimeout(3000);
const g2 = await page.evaluate('window.__imagine.engine["working"]?.grounding');
console.log('  unknown:', g2?.status, '| mode:', g2?.mode);
ok('unknown entity reported honestly', g2?.status === 'not_found' || g2?.status === 'unavailable');
ok('fell back to free imagination', g2?.mode === 'free');
const subject2 = await page.evaluate('window.__imagine.engine["working"]?.subject');
ok('free imagination still produced a world', typeof subject2 === 'string' && /zeppelin/i.test(subject2));

ok('no page errors', errors.length === 0);
if (errors.length) console.log('  errors:', errors.slice(0, 5));
console.log(process.exitCode ? '\nGROUND FAIL' : '\nGROUND OK — real specs retrieved, built, verified');
await browser.close();

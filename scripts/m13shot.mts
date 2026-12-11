// M13 — two browser pages share a space through the shell.
import { chromium, expect } from '@playwright/test';
import { existsSync } from 'node:fs';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const errs: string[] = [];
const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
// P12 — the shared-world gate is founder-owned; the probe stands in
// for an approved build so the collab journey still exercises
await ctx.addInitScript(() => { (globalThis as { __IMAGINE_SHARED_WORLD?: boolean }).__IMAGINE_SHARED_WORLD = true; });
await ctx.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));
const mk = async () => {
  const page = await ctx.newPage();   // one context — BroadcastChannel spans its pages
  page.on('pageerror', (e) => errs.push(e.stack ?? e.message));
  return page;
};

// host — open a world, press Together → invite
const host = await mk();
await host.goto('http://localhost:5199/play?world=desert-mesa');
await host.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
await host.waitForTimeout(5000);
await host.getByRole('button', { name: 'Together' }).click();
await host.getByRole('button', { name: 'Come look at this with me' }).click();
const link = await host.locator('input[aria-label="Invite link"]').inputValue();
expect(link).toContain('?space=');
console.log('invite:', link);
await host.screenshot({ path: '/tmp/m13-together.png' });

// joiner — the link lands them inside the shared idea
const guest = await mk();
await guest.goto(link.replace('5173', '5199').replace(/https?:\/\/[^/]+/, 'http://localhost:5199'));
await guest.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
await guest.waitForTimeout(8000); // sync arrives + world mounts
const gSeed = await guest.evaluate('window.__imagine.engine["working"].generation?.seed ?? null');
const hSeed = await host.evaluate('window.__imagine.engine["working"].generation?.seed ?? null');
console.log('seeds — host:', hSeed, 'guest:', gSeed);
expect(gSeed).toBe(hSeed);
await guest.screenshot({ path: '/tmp/m13-joined.png' });

// presence — host sees the guest (the popover is still open from the invite)
await host.waitForTimeout(3000);
if (!(await host.locator('.togetherpop').isVisible())) await host.getByRole('button', { name: 'Together' }).click();
const peers = await host.locator('.togetherpop .peer').count();
console.log('peers visible to host:', peers);
expect(peers).toBeGreaterThanOrEqual(2);

// an utterance from the guest lands on the host's world
const before = await host.evaluate('window.__imagine.engine["working"].time?.dateTime ?? null');
const gInput = guest.getByRole('textbox', { name: 'Command' });
await gInput.fill('make it night');
await gInput.press('Enter');
await host.waitForTimeout(5000);
const hHour = await host.evaluate('window.__imagine.engine["working"].time?.dateTime ?? null');
console.log('host time after guest command:', before, '→', hHour);
expect(hHour).not.toBeNull();
expect(hHour).not.toBe(before); // the guest's "make it night" landed on the host

// commons — the joined space is remembered on the guest's library
await guest.goto('http://localhost:5199/library');
await guest.waitForTimeout(800);
await expect(guest.getByText('Commons')).toBeVisible();
await guest.screenshot({ path: '/tmp/m13-commons.png' });

console.log('pageerrors:', errs.length ? errs.slice(0, 4) : 'none');
expect(errs).toEqual([]);
await browser.close();
console.log('M13 OK');

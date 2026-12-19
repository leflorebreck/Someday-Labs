import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { venues } from '../src/plaza/venues';

const base = process.env.IMAGINE_URL ?? 'http://localhost:5173';
const browser = await chromium.launch({ channel: process.platform === 'darwin' ? 'chrome' : undefined });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const errors: string[] = [];
context.on('page', page => page.on('pageerror', e => errors.push(e.message)));
context.setDefaultTimeout(12000);
const page = await context.newPage();
const click = (name: string) => page.locator(`:text-is("${name}"):visible`).first().click();
try {
  await page.goto(`${base}/center`);
  await page.waitForFunction('!!window.__plaza');
  for (const v of venues) {
    await page.evaluate(`window.__plaza.teleport(${v.x * .8}, ${v.z * .8}, ${v.yaw})`);
    await page.keyboard.down('w');
    await page.waitForFunction('window.__plaza.pos()[1] > .6');
    await page.keyboard.up('w');
    await page.getByText(`Enter ${v.room}`).waitFor();
  }
  await page.keyboard.press('Enter');
  await page.waitForURL('**/center/orchestra');
  // walked in — the room is 3D; the tools open at the podium
  await page.waitForFunction(`window.__plaza.space?.() === 'venue:Orchestra'`);
  assert.equal(await page.locator('.culture').count(), 0, 'no 2D page after walk-in');
  await page.evaluate('window.__plaza.teleport(0, -1.6)');   // the podium
  await page.keyboard.press('Enter');
  await page.locator('.culture-sheet .room-orchestra').waitFor();
  await click('Music');
  await click('Record piano');
  await click('Record notes');
  for (const n of ['D', 'E', 'C', 'G', 'A', 'High C', 'D', 'E']) {
    await page.getByRole('button', { name: n, exact: true }).click();
  }
  await page.reload();
  await page.getByRole('button', { name: 'Beat 1: D' }).waitFor();
  await click('Orchestra');
  await click('Play score');
  await click('Winds');
  await click('Stop');
  await click('Story');
  await click('Write');
  await page.getByLabel('Chapter text').fill('Nell heard the bell.');
  await click('Done writing');
  await click('Turn this chapter into a scene');
  await click('Add to film');
  await click('Scene 4');
  await page.getByText('Nell heard the bell.').waitFor();
  await click('Direct scene 4');
  await page.getByLabel('Camera direction').fill('move closer');
  await click('Direct');
  await click('Move earlier');
  await click('Premiere');
  await click('Gather');
  await click('Take a seat');
  await click('Invite');
  const guest = await context.newPage();
  await guest.goto(await page.getByLabel('Invitation link').inputValue());
  await page.getByText('Invite (1)').waitFor();
  await click('Play film');
  await guest.waitForFunction('document.querySelector("input[type=range]")?.valueAsNumber > .3');
  await click('Pause');
  await guest.getByText('Play film').waitFor();
  const time = (await guest.locator('input[type=range]').inputValue());
  assert.equal(time, await page.locator('input[type=range]').inputValue());
  await guest.getByText('Applaud · 0').click();
  await page.getByText('Applaud · 1').waitFor();
  await click('Save to Yours');
  await click('Remix');
  await page.getByText('Premiere', { exact: true }).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  for (const v of venues) {
    await click(v.room);
    await page.locator(`.room-${v.room.toLowerCase()}`).waitFor();
    assert(await page.evaluate(() => {
      const main = document.querySelector('main')!;
      return main.scrollWidth <= main.clientWidth;
    }), `overflow in ${v.room}`);
  }
  await click('Project ⌄');
  await click('Open Yours');
  await page.getByRole('heading', { name: 'Culture projects' }).waitFor();
  assert.equal(await page.locator('[aria-label="Culture projects"] .card').count(), 3);
  assert.deepEqual(errors, []);
  console.log('Culture passed: walkable venues, recording, story to film, premiere, synchronized seats, applause, remix, mobile, Yours.');
} finally { await browser.close(); }

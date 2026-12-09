// Phase 5b walkthrough screenshots — the first-person read of a
// built room, rendered through the same renderer the live view uses.
// Each shot steps the real avatar capsule (src/core/avatar) against
// the room's real colliders (src/space/walk) — the doorway spawn,
// wall gaps, and furniture blocking are exactly what a walker gets.
//   npx vite --port 5199   then   npx tsx scripts/spaces-walk-shots.mts
// Writes docs/screens/phase5/.
import { chromium } from '@playwright/test';
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';

const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage();
await page.goto('http://localhost:5199/play');
await page.waitForSelector('body', { timeout: 15000 });
await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
await new Promise((r) => setTimeout(r, 2000));

const outDir = new URL('../docs/screens/phase5/', import.meta.url).pathname;
mkdirSync(outDir, { recursive: true });

// build a world from an utterance chain, then render the walked pose
const shot = async (utterances: string[], walkSec: number, yaw = 0, pitch = 0.02): Promise<string> => {
  const run = () => page.evaluate(async ([texts, secs, dyaw, dpitch]) => {
    const { emptyWorld, applyIntents } = await import('/src/core/world.ts');
    const { interpret } = await import('/src/core/interpreter.ts');
    const { buildScene } = await import('/src/space/scene.ts');
    const { renderSceneSnapshot } = await import('/src/space/render.ts');
    const { roomWalls, furnitureSegs, doorSpawn, centerSpawn, WALK_EYE } = await import('/src/space/walk.ts');
    const { bodyFrom, stepAvatar } = await import('/src/core/avatar.ts');
    let w = emptyWorld(1);
    for (const t of texts as string[]) {
      const { intents, scope } = interpret(t, { mode: w.mode, hasSubject: !!w.subject, world: w });
      w = applyIntents(w, intents, scope ?? []);
    }
    const scene = buildScene(w);
    if (!scene.room?.openings?.length) return 'no-room';
    const walls = [...roomWalls(scene.room), ...furnitureSegs(w.space!)];
    const spawn = doorSpawn(scene.room) ?? centerSpawn(scene.room);
    const heading = spawn.heading + (dyaw as number);
    let body = bodyFrom({ position: spawn.position, heading, mode: 'walk' });
    // walk forward through real collision — the same step the live view runs
    const steps = Math.round((secs as number) * 60);
    for (let i = 0; i < steps; i++)
      body = stepAvatar(body, { forward: 1, strafe: 0, up: 0, sprint: false, yaw: heading }, 1 / 60, () => 0, { gravity: 9.81 }, -Infinity, walls);
    const [x, , z] = body.position;
    // look where the walker looks — toward the room's heart, pitched
    // by the caller (a real walk frames the room, not the near wall)
    return await renderSceneSnapshot(w, 1100, 680, {
      position: [x, WALK_EYE, z],
      target: [0, WALK_EYE - 0.25 + (dpitch as number) * 4, 0],
      fov: 62,
    }) ?? 'null';
  }, [utterances, walkSec, yaw, pitch] as const);
  const first = await run() as string;
  // the first call can race the shared renderer's env compile — one retry
  if (first === 'null') { await new Promise((r) => setTimeout(r, 800)); return await run() as string; }
  return first;
};

const save = (u: string, name: string) => {
  if (!u.startsWith('data:')) { console.log(`  ✗ ${name}: ${u}`); return; }
  writeFileSync(`${outDir}${name}.png`, Buffer.from(u.split(',')[1], 'base64'));
  console.log(`  ✓ ${name}`);
};

// the doorway threshold — where "step inside" puts you
save(await shot(['a cafe'], 0), 'walk-cafe-door');
// three seconds in — furniture around you, collision proven
save(await shot(['a cafe'], 3), 'walk-cafe-inside');
// a speakeasy read — mood lighting at eye height
save(await shot(['a speakeasy bar'], 2.4), 'walk-speakeasy');
// a gallery — long sightline down the room
save(await shot(['an art gallery'], 0.9), 'walk-gallery');
// after an edit — the bigger room, same session, re-derived colliders
save(await shot(['a reading room', 'make the room bigger', 'add a window facing east'], 1.6), 'walk-reading-edited');
// looking up — ceiling character at first person
save(await shot(['an art deco lobby'], 1.2, 0, 0.35), 'walk-deco-lookup');

console.log('wrote', outDir);
await browser.close();

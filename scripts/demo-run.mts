// ─────────────────────────────────────────────────────────────
// DEMO RUN — one command that starts the dev server (if needed) and
// runs a curated set of the demo/journey scripts.
//
//   npx tsx scripts/demo-run.mts [set]
//
// Sets:
//   quick     photo-check + worldshot + demo            (~6 min)
//   realism   photo-check + realism-shots traced        (~15 min, R1 GI captures)
//   journeys  marble-playback + loop-check + assembly + collab  (~15 min)
//   all       everything above                          (~35 min)
//
// A running server on :5199 is reused; otherwise vite is spawned,
// waited on, and killed when done. Everything mocks providers —
// zero paid requests.
// ─────────────────────────────────────────────────────────────
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';

const PORT = 5199;
const URL = `http://localhost:${PORT}`;

const SETS: Record<string, { label: string; cmd: string[][] }> = {
  quick: {
    label: 'photo + worlds + investor flow',
    cmd: [
      ['npx', 'tsx', 'scripts/photo-check.mts'],
      ['npx', 'tsx', 'scripts/worldshot.mts'],
      ['npx', 'tsx', 'scripts/demo.mts'],
    ],
  },
  realism: {
    label: 'traced photo + six-scene GI captures',
    cmd: [
      ['npx', 'tsx', 'scripts/photo-check.mts'],
      ['npx', 'tsx', 'scripts/realism-shots.mts', 'traced'],
    ],
  },
  journeys: {
    label: 'interactive journeys',
    cmd: [
      ['npx', 'tsx', 'scripts/marble-playback.mts'],
      ['npx', 'tsx', 'scripts/loop-check.mts'],
      ['npx', 'tsx', 'scripts/assembly-check.mts'],
      ['npx', 'tsx', 'scripts/collab.mts'],
    ],
  },
};

const pick = process.argv[2] ?? 'quick';
const cmds = pick === 'all'
  ? [...SETS.quick.cmd, ...SETS.realism.cmd.slice(1), ...SETS.journeys.cmd]
  : SETS[pick]?.cmd;
if (!cmds) {
  console.error(`unknown set "${pick}" — use: ${Object.keys(SETS).join(' | ')} | all`);
  process.exit(1);
}

const alive = async () => (await fetch(URL, { signal: AbortSignal.timeout(2000) }).catch(() => null))?.ok === true;

let server: ChildProcess | null = null;
if (await alive()) {
  console.log(`reusing dev server on ${URL}`);
} else {
  console.log(`starting vite on :${PORT}…`);
  server = spawn('npx', ['vite', '--port', String(PORT)], { stdio: 'pipe' });
  const t0 = Date.now();
  while (!(await alive())) {
    if (Date.now() - t0 > 30000) { console.error('server did not come up in 30 s'); server.kill(); process.exit(1); }
    await new Promise((r) => setTimeout(r, 500));
  }
  console.log('server up');
}
process.on('exit', () => server?.kill());

let failed = 0;
for (const cmd of cmds) {
  console.log(`\n═══ ${cmd.slice(2).join(' ')} ═══`);
  const r = spawnSync(cmd[0], cmd.slice(1), { stdio: 'inherit' });
  if (r.status !== 0) { failed++; console.log(`  ✗ FAILED (exit ${r.status})`); }
}
server?.kill();
console.log(failed ? `\n${failed} demo script(s) failed` : '\nall demo scripts passed');
process.exit(failed ? 1 : 0);

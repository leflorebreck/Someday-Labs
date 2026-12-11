// VERIFY — the full offline gate in one command: architecture
// boundaries, the 60s demo regression, the acceptance suite, a
// typecheck+build, and lint. Browser probes (shell-smoke, m*shot,
// a11y) stay separate — they need a live dev server.

import { spawnSync } from 'node:child_process';

const steps: [string, string[]][] = [
  ['boundaries', ['tsx', 'scripts/boundaries.mts']],
  ['smoke', ['tsx', 'scripts/smoke.ts']],
  ['acceptance', ['tsx', 'scripts/acceptance.ts']],
  ['phase4', ['tsx', 'scripts/phase4-tests.mts']],
  ['phase6', ['tsx', 'scripts/phase6-tests.mts']],
  ['phase7', ['tsx', 'scripts/phase7-tests.mts']],
  ['phase8', ['tsx', 'scripts/phase8-tests.mts']],
  ['phase9', ['tsx', 'scripts/phase9-tests.mts']],
  ['phase10', ['tsx', 'scripts/phase10-tests.mts']],
  ['phase12', ['tsx', 'scripts/phase12-tests.mts']],
  ['spaces-s5', ['tsx', 'scripts/spaces-s5.mts']],
  ['spaces-s6', ['tsx', 'scripts/spaces-s6.mts']],
  ['spaces-s7', ['tsx', 'scripts/spaces-s7.mts']],
  ['publish', ['tsx', 'scripts/publish-tests.mts']],
  ['build', ['run', 'build']],
  ['lint', ['run', 'lint']],
  ['copylint', ['tsx', 'scripts/copylint.mts']],
  ['contrast', ['tsx', 'scripts/contrast.mts']],
  ['firstlight', ['tsx', 'scripts/firstlight.mts']],
  ['intro-truth', ['tsx', 'scripts/intro-truth.mts']],
];

let failed = 0;
for (const [name, args] of steps) {
  const t0 = Date.now();
  const cmd = name === 'build' || name === 'lint' ? 'npm' : 'npx';
  const r = spawnSync(cmd, args, { stdio: 'inherit', cwd: process.cwd() });
  const ms = ((Date.now() - t0) / 1000).toFixed(1);
  if (r.status !== 0) { console.error(`\n✗ ${name} failed (${ms}s)`); failed++; }
  else console.log(`✓ ${name} (${ms}s)`);
}
if (failed) { console.error(`\n${failed} step(s) failed`); process.exit(1); }
console.log('\nVERIFY OK — offline gate green');

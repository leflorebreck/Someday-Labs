// ─────────────────────────────────────────────────────────────
// BOUNDARIES — enforces the layer map from ADR-0004.
// A layer may only import the layers listed for it. Existing
// violations are grandfathered FILE-BY-FILE below — they may be
// refactored away but no NEW upward edge may appear.
//
//   npx tsx scripts/boundaries.mts
// ─────────────────────────────────────────────────────────────

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '../src');

// allowed import targets per layer (the layer may also import itself)
const LAYERS: Record<string, string[]> = {
  core: [],
  validation: ['core'],
  speech: ['core'],
  collab: ['core'],
  generation: ['core'],
  develop: ['core'],
  construct: ['core'],
  sim: ['core', 'construct'],
  optimize: ['core', 'sim'],
  motion: ['core', 'construct'],
  space: ['core', 'construct', 'motion'],
  state: ['core', 'develop', 'sim', 'construct', 'generation', 'motion', 'space', 'speech', 'collab', 'validation', 'optimize', 'idea', 'domains', 'accuracy'],  // +accuracy (Phase 3b): engine runs the twin silhouette gate — ADR 0004 note
  shell: ['core', 'state', 'sim', 'space', 'speech', 'collab', 'generation', 'world', 'accuracy', 'idea', 'domains', 'data', 'realize', 'share', 'plaza'],  // +realize (Phase 4): the purchase bar + exports live in realize; +share (P1): the unveil/visit surface lives in share; +plaza (one-world P1): the Center mounts at /center — ADR 0004 note
  plaza: ['core', 'share', 'state', 'shell', 'space'],   // one-world milestone: the Center, districts, dock, universal input — reads the store + projects, wraps the /c/ visit route, reuses walk collider helpers — ADR 0004 note
  share: ['core', 'shell', 'collab', 'state', 'space', 'world', 'idea'],   // P1 — publishing milestone: SnapshotStore + the Unveiling; reads the shell's payload codec + kit, mounts first-person views
  realize: ['core', 'idea', 'space', 'accuracy', 'data'],  // exports-from-state + order ledger + pay handlers — measurement + scene factory shared with accuracy/space
  // world-engine layers (M3+): generators are pure over core
  world: ['core', 'avatar', 'space'],   // the renderer drives the pure avatar controller + reuses the entity→mesh factory for placed objects
  avatar: ['core'],
  reality: ['core', 'world', 'generation', 'space'],
  packs: ['core', 'world'],
  accuracy: ['core', 'space', 'idea'],   // +idea (Phase 3b): the twin comparator measures an idea's compiled world — ADR 0004 note
  idea: ['core'],               // Object Slice idea state + edit grammar — pure, no DOM, no view   // measurement harness — consumes canonical types + the real mesh factory, pure/deterministic, no DOM
  data: ['core', 'idea'],       // static curated content (starting points) — no runtime imports needed beyond types
  domains: ['core', 'idea'],    // DomainRegistry — domain intelligence modules, pure
  sdk: ['core', 'state'],
  app: ['core', 'state', 'sim', 'space', 'speech', 'collab', 'generation', 'shell', 'develop', 'motion', 'validation'],
};

// ── grandfathered edges — pre-M1 violations, file-by-file.
//    Adding an entry here requires an ADR note; removing them is
//    the direction of travel. ──
const GRANDFATHERED: [string, string][] = [
  ['core/hash.ts', 'construct'],
  ['core/interpreter.ts', 'construct'],
  ['core/interpreter.ts', 'sim'],
  ['core/interpreter.ts', 'packs'],   // Phase B: pack affordances gate utterance→sim-run — ADR 0004 note
  ['core/manipulate.ts', 'sim'],
  ['core/types.ts', 'develop'],
  ['core/world.ts', 'construct'],
  ['core/world.ts', 'develop'],
  ['core/world.ts', 'optimize'],
  ['core/world.ts', 'sim'],
  ['core/world.ts', 'state'],
  ['sim/run.ts', 'state'],
  ['sim/run.ts', 'world'],   // Phase 12: the drive solver lives in world/ so the live view and the rerun share it — ADR 0004 note
  ['construct/chairAssembly.ts', 'sim'],
  ['construct/domains.ts', 'sim'],
  ['construct/launcherAssembly.ts', 'sim'],
  ['construct/marbleAssembly.ts', 'sim'],
  ['construct/rocketAssembly.ts', 'sim'],
  ['construct/towerAssembly.ts', 'sim'],
];

function* walk(dir: string): Generator<string> {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (/\.(ts|tsx)$/.test(e)) yield p;
  }
}

const layerOf = (file: string) => (file.includes('/') ? file.split('/')[0] : 'app');
const resolveLayer = (rel: string, spec: string): string | null => {
  // normalize '../x/y' against the file's dir → 'x/y' → layer 'x'
  const dir = dirname(rel);
  const parts = join(dir, spec).split('/');
  const target = parts[0] === 'src' ? parts[1] : parts[0];
  // check whether the path resolves into a layer directory —
  // '../types' from develop/providers is develop/types.ts, same layer
  try {
    const p = join(SRC, target);
    if (statSync(p).isDirectory()) return target;
  } catch { /* file, not dir */ }
  return null;
};
const allowed = new Set(GRANDFATHERED.map(([f, l]) => `${f}→${l}`));
const violations: string[] = [];
const IMPORT = /from\s+['"](\.\.[^'"]*)['"]/g;
const SIDE_EFFECT = /import\s+['"](\.\.[^'"]*)['"]/g;

for (const abs of walk(SRC)) {
  const rel = abs.slice(SRC.length + 1);
  const layer = layerOf(rel);
  if (!LAYERS[layer]) { violations.push(`${rel} — unknown layer "${layer}"`); continue; }
  const src = readFileSync(abs, 'utf8');
  for (const re of [IMPORT, SIDE_EFFECT]) {
    for (const m of src.matchAll(re)) {
      const spec = m[1];
      if (!spec.startsWith('..')) continue;
      const target = resolveLayer(rel, spec);
      if (!target || target === layer) continue;
      if (!LAYERS[target]) { violations.push(`${rel} → ${spec} — unknown layer "${target}"`); continue; }
      if (!LAYERS[layer].includes(target) && !allowed.has(`${rel}→${target}`))
        violations.push(`${rel} → ${spec} — ${layer} may not import ${target}`);
    }
  }
}

if (violations.length) {
  console.error('boundary violations:');
  for (const v of violations) console.error('  ' + v);
  console.error(`\n${violations.length} violation(s) — see docs/adr/0004-module-boundaries.md`);
  process.exit(1);
}
console.log(`boundaries ok — ${Object.keys(LAYERS).length} layers, ${GRANDFATHERED.length} grandfathered edges`);

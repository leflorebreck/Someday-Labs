// ══ SPACES S8 — verification: the full benchmark + every bar ════
// docs/product/spaces.md §11 S8 + §9 benchmark + §10 bars.
// Verification only — failures are recorded, never patched.
// DOM-free, zero provider calls:
//   · LANE — all 30 prompts through the real say() path land their
//     intended lane: 1–23 → SpaceSpec, 24–30 → world-generate; an
//     object-ask probe confirms the third lane still routes
//   · DETERMINISM — same prompt + same seed → byte-identical spec
//   · DISTINCTNESS — zero duplicate signatures, zero legacy rooms
//   · PLAUSIBILITY — §10.5 asserts on every built spec
//   · FOUR DIRECTIONS — per prompt: spaces get real re-readings
//     (redirectSpace lens + hashed seed); worlds get what the engine
//     actually produces for 'alternate' — verified, not assumed
//   · SPEED — say() latency per prompt + parametric-edit latency,
//     measured on the engine path (render cost lives in the shots run)
//   · WALK — spawn + colliders per built space; entrySpotFor per world
// Writes eval/spaces/s8.json.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { interpret } from '../src/core/interpreter';
import { applyIntents, emptyWorld, cloneWorld, type WorldState } from '../src/core/world';
import { buildScene } from '../src/space/scene';
import { spaceProblems, spaceDirections, type SpaceSpec } from '../src/core/spaceSpec';
import { canonicalJSON } from '../src/core/hash';
import { roomWalls, partitionSegs, slabEdgeSegs, annexSegs, furnitureSegs, doorSpawn, centerSpawn, roomWalkable, WALK_RADIUS } from '../src/space/walk';
import { bodyFrom, stepAvatar, type ColliderSeg } from '../src/core/avatar';
import { settlementsFor } from '../src/world/settlements';
import { entrySpotFor } from '../src/world/entry';
import { naturalHeight } from '../src/world/terrain';
import { applyDirection } from '../src/state/engine';

const bench = JSON.parse(readFileSync(new URL('../eval/spaces/benchmark.json', import.meta.url), 'utf8')) as {
  prompts: { id: number; category: string; text: string }[];
};

const say = (w: WorldState, t: string) => {
  const t0 = performance.now();
  const { intents, scope } = interpret(t, { mode: w.mode, hasSubject: !!w.subject, world: w });
  const next = applyIntents(w, intents, scope);
  return { next, intents, ms: performance.now() - t0 };
};

let failures = 0;
const checks: { label: string; pass: boolean }[] = [];
const ok = (label: string, cond: boolean) => { checks.push({ label, pass: cond }); console.log(`  ${cond ? '✓' : '✗ FAIL'} ${label}`); if (!cond) failures++; };
const p50 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
const p95 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.ceil(xs.length * 0.95) - 1)] ?? 0;

// the spec fingerprint — identity + layout + DNA, not bytes of prose
const sigOf = (spec: SpaceSpec) => canonicalJSON({
  sh: spec.shell,
  f: spec.furnishing.map((f) => [f.concept, ...f.transform.position.map((v) => +v.toFixed(2)), +f.transform.yaw.toFixed(2)]),
  dna: spec.dna,
});
const dnaOf = (spec: SpaceSpec) => canonicalJSON(spec.dna);
const layoutOf = (spec: SpaceSpec) => canonicalJSON({ sh: spec.shell, f: spec.furnishing.length });
const worldKey = (w: WorldState) => canonicalJSON({ spec: w.generation?.spec, seed: w.generation?.seed });

// ═══ 1 · the full benchmark — lane, state, determinism, speed ════
console.log('═══ SPACES S8 — the 30-prompt benchmark, end to end ═══');
interface Row {
  id: number; category: string; text: string; lane: string; intents: string[];
  buildState: string; problems: string[]; deterministic: boolean;
  sayMs: number; signature?: string; nodes: number;
}
const rows: Row[] = [];
const worlds = new Map<number, WorldState>();
const sigs = new Map<string, number>();
const worldSigs = new Map<string, number>();

for (const p of bench.prompts) {
  const wantSpace = p.id <= 23;
  const seed = p.id * 977;
  const a = say(emptyWorld(seed), p.text);
  const b = say(emptyWorld(seed), p.text);
  const w = a.next;
  worlds.set(p.id, w);
  const spec = w.space as SpaceSpec | undefined;
  const gen = w.generation?.spec;
  const lane = spec ? 'space' : gen ? 'world' : 'none';
  const deterministic = wantSpace
    ? canonicalJSON(a.next.space) === canonicalJSON(b.next.space)
    : worldKey(a.next) === worldKey(b.next);
  const problems: string[] = [];
  if (wantSpace) {
    if (!spec) problems.push('no space spec — the space lane never engaged');
    else if (spec.buildState !== 'built' && spec.buildState !== 'approximation')
      problems.push(`not built: ${spec.buildState}`);
    if (gen) problems.push('world-generate leaked into a space ask');
    if (spec) problems.push(...spaceProblems(spec));
    if (spec && (spec.buildState === 'built' || spec.buildState === 'approximation')) {
      const s = sigOf(spec);
      if (sigs.has(s)) problems.push(`duplicate signature with prompt ${sigs.get(s)}`);
      sigs.set(s, p.id);
    }
  } else {
    if (!gen) problems.push('no generation.spec — the world lane never engaged');
    if (spec?.shell) problems.push('a space shell leaked into a world ask');
    if (gen) {
      const s = worldKey(w);
      if (worldSigs.has(s)) problems.push(`duplicate world with prompt ${worldSigs.get(s)}`);
      worldSigs.set(s, p.id);
    }
  }
  if (!deterministic) problems.push('non-deterministic build (same seed, different bytes)');
  rows.push({
    id: p.id, category: p.category, text: p.text, lane,
    intents: a.intents.map((i) => i.type),
    buildState: spec?.buildState ?? (gen ? 'world' : 'none'),
    problems, deterministic, sayMs: +a.ms.toFixed(1),
    signature: spec ? sigOf(spec).slice(0, 60) : undefined,
    nodes: buildScene(w).nodes.length,
  });
  console.log(`  #${String(p.id).padStart(2)} ${lane.padEnd(5)} ${String(rows.at(-1)!.buildState).padEnd(13)} ${a.ms.toFixed(0).padStart(4)}ms${problems.length ? ' ⚠ ' + problems.join('; ') : ''}`);
}
const spaceRows = rows.filter((r) => r.id <= 23);
const worldRows = rows.filter((r) => r.id > 23);
ok('prompts 1–23 all land the space lane, built/approximation', spaceRows.every((r) => r.lane === 'space' && (r.buildState === 'built' || r.buildState === 'approximation')));
ok('prompts 24–30 all land the world lane', worldRows.every((r) => r.lane === 'world'));
ok('zero legacy-room results', rows.every((r) => {
  const room = buildScene(worlds.get(r.id)!).room;
  return !(room && !room.openings && room.width === 6 && room.height === 3.2);
}));
ok('all 30 deterministic (same seed → same bytes)', rows.every((r) => r.deterministic));
ok('all 23 space signatures distinct', spaceRows.every((r) => !r.problems.some((p) => p.startsWith('duplicate'))));
ok('plausibility asserts pass on every built spec', spaceRows.every((r) => !r.problems.some((p) => !p.startsWith('duplicate'))));

// the third lane — no benchmark prompt is an object ask, so probe it
// directly; the lane split only means anything if all three route
console.log('\n═══ SPACES S8 — lane probe: objects ═══');
for (const t of ['a chrome espresso machine', 'a mountain bike']) {
  const r = say(emptyWorld(42), t);
  const routed = !!r.next.subject && !r.next.space && !r.next.generation?.spec;
  ok(`"${t}" → object lane (subject "${r.next.subject}", no space/world)`, routed);
}

// ═══ 2 · four directions — every result, four readings ═══════════
console.log('\n═══ SPACES S8 — four directions per result ═══');
const dirRows: Record<string, unknown>[] = [];
for (const p of bench.prompts) {
  const w = worlds.get(p.id)!;
  const spec = w.space as SpaceSpec | undefined;
  if (spec?.draft) {
    const dirs = spaceDirections(spec, w.seed);
    const prob: string[] = [];
    const sset = new Set(dirs.map((d) => sigOf(d.spec)));
    const dset = new Set(dirs.map((d) => dnaOf(d.spec)));
    const lset = new Set(dirs.map((d) => layoutOf(d.spec)));
    if (dirs.length !== 4) prob.push(`${dirs.length} directions, expected 4`);
    if (sset.size !== 4) prob.push(`only ${sset.size}/4 distinct signatures`);
    if (dset.size !== 4) prob.push(`only ${dset.size}/4 distinct DNA`);
    if (lset.size !== 4) prob.push(`only ${lset.size}/4 distinct layouts`);
    for (const d of dirs) {
      if (d.spec.buildState !== 'built' && d.spec.buildState !== 'approximation') prob.push(`"${d.name}" → ${d.spec.buildState}`);
      prob.push(...spaceProblems(d.spec).map((x) => `"${d.name}": ${x}`));
    }
    ok(`#${p.id} four directions — 4 distinct specs, DNA and layouts${prob.length ? ' ⚠ ' + prob.join('; ') : ''}`, prob.length === 0);
    dirRows.push({ id: p.id, kind: 'space', names: dirs.map((d) => d.name), problems: prob });
  } else if (w.generation?.spec) {
    // what the engine ACTUALLY produces for 'alternate' on a world:
    // runControl clones the world, randomizes w.seed and calls the
    // REAL applyDirection — which re-reads generation (the spec keeps
    // the stated setting, the seed takes the direction's hash). Verify.
    const alt = interpret('give me four directions', { mode: w.mode, hasSubject: !!w.subject, world: w });
    const isAlternate = alt.intents.length === 1 && alt.intents[0].type === 'alternate' && (alt.intents[0] as { count: number }).count === 4;
    const base = worldKey(w);
    const labels = ['Warm and low', 'Bright and open', 'Dark and dense', 'Pared back'];
    const variants = labels.map((name, i) => {
      const v = cloneWorld(w);
      v.seed = 111111 + i;                    // the engine's random re-seed
      applyDirection(v, name);                // the engine's real direction path
      return v;
    });
    const identical = variants.every((v) => worldKey(v) === base)
      || new Set(variants.map((v) => worldKey(v))).size !== variants.length;
    // the lever that DOES exist: the same ask re-drawn on a new seed
    const redraws = [101, 202, 303, 404].map((s) => worldKey(say(emptyWorld(s), p.text).next));
    const redrawsDistinct = new Set(redraws).size === 4;
    ok(`#${p.id} "give me four directions" emits alternate ×4`, isAlternate);
    ok(`#${p.id} four directions produce FOUR DIFFERENT WORLDS`, !identical);
    if (identical) console.log(`    ⚠ all four branches are byte-identical worlds — only the branch label differs; re-seeding the ask gives ${new Set(redraws).size}/4 distinct worlds`);
    dirRows.push({ id: p.id, kind: 'world', names: labels, identicalWorld: identical, redrawsDistinct });
  } else {
    ok(`#${p.id} four directions`, false);
    dirRows.push({ id: p.id, kind: 'none', problems: ['no spec to redirect'] });
  }
}
ok('all 23 space prompts produce four real directions', dirRows.filter((r) => r.kind === 'space').every((r) => (r.problems as string[]).length === 0));
ok('all 7 world prompts produce four real directions', dirRows.filter((r) => r.kind === 'world').every((r) => r.identicalWorld === false));

// ═══ 3 · speed — the engine-side numbers ═════════════════════════
console.log('\n═══ SPACES S8 — speed bar (engine path, DOM-free) ═══');
const singleMs = rows.filter((r) => r.id <= 15).map((r) => r.sayMs);
const multiMs = rows.filter((r) => r.id >= 16 && r.id <= 23).map((r) => r.sayMs);
const worldMs = worldRows.map((r) => r.sayMs);
console.log(`  single-room p50 ${p50(singleMs)}ms · multi-room p50 ${p50(multiMs)}ms · world-spec p50 ${p50(worldMs)}ms`);
ok('single-room interpret+build p50 ≤ 10000ms', p50(singleMs) <= 10000);
ok('multi-room interpret+build p50 ≤ 20000ms', p50(multiMs) <= 20000);
ok('world spec p50 ≤ 15000ms (streaming continues after)', p50(worldMs) <= 15000);

// parametric edits — the §10.8 ≤1s bar, measured on applyIntents
const editBench = worlds.get(16)!; // the two-bedroom apartment
const editSamples: { t: string; ms: number }[] = [];
for (const t of ['make the ceiling taller', 'swap the oak floor for walnut', 'add a window facing east', 'wider', 'the walls are sage']) {
  const r = say(editBench, t);
  editSamples.push({ t, ms: +r.ms.toFixed(1) });
  ok(`edit "${t}" ${r.ms.toFixed(1)}ms ≤ 1000ms`, r.ms <= 1000);
}
console.log(`  parametric-edit p95 ${p95(editSamples.map((e) => e.ms))}ms`);

// ═══ 4 · walk — colliders + spawn on every built space ═══════════
console.log('\n═══ SPACES S8 — walk bar: spawn + colliders ═══');
const segCross = (a: [number, number], b: [number, number], s: ColliderSeg) => {
  const d = (p: number[], q: number[], r: number[]) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const p1 = [a[0], a[1]], p2 = [b[0], b[1]], q1 = [s.x0, s.z0], q2 = [s.x1, s.z1];
  return d(q1, q2, p1) * d(q1, q2, p2) < 0 && d(p1, p2, q1) * d(p1, p2, q2) < 0;
};
const walkRows: Record<string, unknown>[] = [];
for (const p of bench.prompts.slice(0, 23)) {
  const w = worlds.get(p.id)!;
  const scene = buildScene(w);
  const spec = w.space!;
  const prob: string[] = [];
  if (!roomWalkable(scene.room)) { prob.push('scene room not walkable'); ok(`#${p.id} walk — ${prob.join(';')}`, false); walkRows.push({ id: p.id, problems: prob }); continue; }
  const room = scene.room!;
  const walls = [...roomWalls(room), ...partitionSegs(room), ...slabEdgeSegs(room), ...annexSegs(room), ...furnitureSegs(spec)];
  const spawn = doorSpawn(room) ?? centerSpawn(room);
  const [sx, , sz] = spawn.position;
  const inShell = Math.abs(sx) <= room.width / 2 + 0.01 && Math.abs(sz) <= room.depth / 2 + 0.01;
  if (!inShell) prob.push(`spawn outside shell (${sx.toFixed(2)}, ${sz.toFixed(2)})`);
  const furnClear = furnitureSegs(spec).every((s) => {
    const dx = s.x1 - s.x0, dz = s.z1 - s.z0;
    const len2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((sx - s.x0) * dx + (sz - s.z0) * dz) / len2));
    return Math.hypot(sx - (s.x0 + dx * t), sz - (s.z0 + dz * t)) >= WALK_RADIUS - 0.01;
  });
  if (!furnClear) prob.push('spawn inside a furnishing solid');
  // three seconds forward through real collision — count any step
  // whose displacement segment crosses a collider (that's clipping)
  let body = bodyFrom({ position: spawn.position, heading: spawn.heading, mode: 'walk' });
  let clipped = 0;
  for (let i = 0; i < 180; i++) {
    const prev: [number, number] = [body.position[0], body.position[2]];
    body = stepAvatar(body, { forward: 1, strafe: 0, up: 0, sprint: false, yaw: spawn.heading }, 1 / 60, () => 0, { gravity: 9.81 }, -Infinity, walls);
    const cur: [number, number] = [body.position[0], body.position[2]];
    for (const s of walls) if (segCross(prev, cur, s)) clipped++;
  }
  if (clipped) prob.push(`walker clipped through ${clipped} collider crossing(s)`);
  ok(`#${p.id} walk — spawn inside + clear, 3s walk, ${walls.length} colliders, ${clipped} clips${prob.length ? ' ⚠ ' + prob.join('; ') : ''}`, prob.length === 0);
  walkRows.push({ id: p.id, spawn: spawn.position.map((v) => +v.toFixed(2)), colliders: walls.length, clips: clipped, problems: prob });
}

// worlds — the first-person entry the "Be" tab uses
console.log('\n═══ SPACES S8 — walk bar: world spawn (entrySpotFor) ═══');
for (const p of bench.prompts.slice(23)) {
  const w = worlds.get(p.id)!;
  const gen = w.generation!;
  const ground = (x: number, z: number) => naturalHeight(gen.spec!, gen.seed, w.deltas?.terrain ?? [], x, z, w.deltas?.regions);
  const sea = w.laws?.seaLevel ?? gen.spec!.water.seaLevel;
  const settlements = settlementsFor(gen.spec!, gen.seed, ground, sea);
  const size = (gen.spec!.scale === 'planet' ? 4_000_000 : gen.spec!.scale === 'continent' ? 400_000 : gen.spec!.scale === 'region' ? 40_000 : 4_000);
  const voidFloor = gen.spec!.biome === 'floating-islands' ? -Infinity : -Infinity;
  const spot = entrySpotFor(ground, sea, settlements, size, gen.seed, voidFloor);
  const dry = spot.position[1] > sea + 0.4;
  ok(`#${p.id} entry spot dry + walkable at ${spot.position[1].toFixed(0)}m (sea ${sea})`, dry);
  walkRows.push({ id: p.id, entry: spot.position.map((v) => +v.toFixed(1)), sea, settlements: settlements.length, dry });
}

// ═══ write ═══
mkdirSync(new URL('../eval/spaces', import.meta.url), { recursive: true });
writeFileSync(new URL('../eval/spaces/s8.json', import.meta.url), JSON.stringify({
  generated: new Date().toISOString(),
  checks, failures,
  benchmark: rows,
  directions: dirRows,
  speed: { singleMs: p50(singleMs), multiMs: p50(multiMs), worldMs: p50(worldMs), editMs: editSamples, editP95: p95(editSamples.map((e) => e.ms)) },
  walk: walkRows,
}, null, 2));
console.log(`\n${failures ? `✗ ${failures} S8 failures` : '✓ SPACES S8 OK'} — wrote eval/spaces/s8.json`);
process.exit(failures ? 1 : 0);

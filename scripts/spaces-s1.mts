// ══ SPACES S1 — distinctness + plausibility scorer ═══════════════
// docs/product/spaces.md §11: prompts 1–15 must each produce a
// DIFFERENT room — zero legacy-room results; prompts 16–30 may be
// honest approximation/needs_input. Asserts §10.5 plausibility:
// door ≥0.8m clear, walkway ≥0.9m, no interpenetration, windows on
// exterior walls only. Writes eval/spaces/s1.json.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { interpret } from '../src/core/interpreter';
import { applyIntents, emptyWorld } from '../src/core/world';
import { buildScene } from '../src/space/scene';
import { spaceProblems, type SpaceSpec } from '../src/core/spaceSpec';
import { canonicalJSON } from '../src/core/hash';

const bench = JSON.parse(readFileSync(new URL('../eval/spaces/benchmark.json', import.meta.url), 'utf8')) as {
  prompts: { id: number; category: string; text: string }[];
};

const say = (w: ReturnType<typeof emptyWorld>, t: string, seed = 1000) => {
  const { intents, scope } = interpret(t, { mode: w.mode, hasSubject: !!w.subject, world: w });
  const next = applyIntents(w, intents, scope);
  next.seed = seed; // pin — the harness controls the seed, not the interpreter
  return next;
};

interface Row {
  id: number; category: string; text: string;
  buildState?: string; signature?: string; problems: string[];
  notes: string[]; nodes: number; room?: { w: number; d: number; h: number };
  legacy: boolean;
}
const rows: Row[] = [];
const signatures = new Map<string, number>();

for (const p of bench.prompts) {
  const w = say(emptyWorld(p.id * 977), p.text);
  const spec = w.space as SpaceSpec | undefined;
  // world-asks (village/oasis/archipelago) now generate a real
  // WorldSpec via the S6 lane — an honest outcome, not a miss
  const worldSpec = w.generation?.spec;
  const scene = buildScene(w);
  const legacy = !!scene.room && !scene.room.openings && scene.room.width === 6 && scene.room.height === 3.2;
  const problems = spec ? spaceProblems(spec) : worldSpec ? [] : ['no space spec — utterance never reached the space path'];
  // determinism: build twice, identical output byte-for-byte
  const det = canonicalJSON(buildScene(w)) === canonicalJSON(scene);
  if (!det) problems.push('non-deterministic scene');
  const sig = spec ? canonicalJSON({ sh: spec.shell, f: spec.furnishing.map((f) => [f.concept, ...f.transform.position.map((v) => +v.toFixed(2)), +f.transform.yaw.toFixed(2)]), dna: spec.dna }) : undefined;
  // needs_input specs carry an empty shell by design — distinctness is
  // a claim about what got BUILT, so only real builds register
  if (sig && spec && (spec.buildState === 'built' || spec.buildState === 'approximation')) {
    if (signatures.has(sig)) problems.push(`duplicate signature with prompt ${signatures.get(sig)}`);
    signatures.set(sig, p.id);
  }
  rows.push({
    id: p.id, category: p.category, text: p.text,
    buildState: spec?.buildState ?? (worldSpec ? 'world' : 'none'),
    signature: sig?.slice(0, 80), problems, notes: spec?.buildNotes ?? [],
    nodes: scene.nodes.length,
    room: scene.room ? { w: scene.room.width, d: scene.room.depth, h: scene.room.height } : undefined,
    legacy,
  });
}

let failures = 0;
const ok = (label: string, cond: boolean) => { console.log(`  ${cond ? '✓' : '✗ FAIL'} ${label}`); if (!cond) failures++; };

console.log('═══ SPACES S1 — 1–15 build distinct rooms, zero legacy ═══');
const first15 = rows.slice(0, 15);
for (const r of first15)
  console.log(`  #${r.id} ${r.buildState} ${r.room ? `${r.room.w}×${r.room.d}×${r.room.h}` : '—'} ${r.nodes} nodes${r.problems.length ? ' ⚠ ' + r.problems.join('; ') : ''}`);
ok('prompts 1–15 all produce a space spec', first15.every((r) => r.buildState === 'built' || r.buildState === 'approximation'));
ok('zero legacy-room results', rows.every((r) => !r.legacy));
ok('all 15 signatures distinct', first15.every((r) => !r.problems.some((p) => p.startsWith('duplicate signature'))));
ok('plausibility asserts pass (doors/walkways/overlap)', first15.every((r) => r.problems.length === 0));

console.log('\n═══ SPACES S1 — 16–30 honest, never crashed ═══');
for (const r of rows.slice(15))
  console.log(`  #${r.id} ${r.buildState} ${r.room ? `${r.room.w}×${r.room.d}` : 'no shell'} — ${r.notes[0] ?? ''}${r.problems.length ? ' ⚠ ' + r.problems.join('; ') : ''}`);
ok('16–30 all have a spec (built/approximation/needs_input/world)', rows.slice(15).every((r) => ['built', 'approximation', 'needs_input', 'world'].includes(r.buildState ?? '')));

mkdirSync(new URL('../eval/spaces', import.meta.url), { recursive: true });
writeFileSync(new URL('../eval/spaces/s1.json', import.meta.url), JSON.stringify({ generated: new Date().toISOString(), rows }, null, 2));
console.log(`\n${failures ? `${failures} FAILURES` : 'all clear'} — wrote eval/spaces/s1.json`);
process.exit(failures ? 1 : 0);

// ══ VIBE-CHECK — tone words must drive the world, not tint it ══
//   · ≥6 vibe phrases land resolved spec.vibe vectors with the right
//     field signatures (relief / fog / veg / palette / dead / ruins)
//   · same noun + same seed + different vibe → measurably different
//     spec fields AND measurably different generated worlds (height
//     range, veg counts, biome mix — not palette swaps)
//   · composition: two vibe words stack; stated weather/time always
//     outranks the vibe's implied defaults
//   · determinism: same prompt+seed → byte-identical world + tiles
//   · honesty: unknown words carry no invented meaning
//   · budget: generation stays inside the fixture-light/perf bar
// DOM-free, zero provider calls. Writes eval/vibe.json.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { interpret } from '../src/core/interpreter';
import { applyIntents, emptyWorld, type WorldState } from '../src/core/world';
import { generateTile } from '../src/world/generate';
import { vegSpots, type VegSpecies } from '../src/world/vegetation';
import { naturalHeight, terrainParamsFor, TERRAIN_PARAMS } from '../src/world/terrain';
import { validateSpec, vibeVector, vibeOf, EARTH_LAWS } from '../src/core/worldmodel';
import { canonicalJSON } from '../src/core/hash';
import { MAX_FIXTURE_LIGHTS } from '../src/space/render';

const bench = JSON.parse(readFileSync(new URL('../eval/spaces/benchmark.json', import.meta.url), 'utf8')) as { prompts: { id: number }[] };
void bench;

const say = (w: WorldState, t: string) => {
  const { intents, scope } = interpret(t, { mode: w.mode, hasSubject: !!w.subject, world: w });
  return applyIntents(w, intents, scope);
};

let failures = 0;
const checks: { label: string; pass: boolean }[] = [];
const ok = (label: string, cond: boolean) => { checks.push({ label, pass: cond }); console.log(`  ${cond ? '✓' : '✗ FAIL'} ${label}`); if (!cond) failures++; };

const worldOf = (t: string, seed = 1) => say(emptyWorld(seed), t);
const specOf = (t: string, seed = 1) => worldOf(t, seed).generation!.spec!;
const vibeOfText = (t: string) => vibeOf(specOf(t));

console.log('═══ VIBE — the words land on the spec ═══');
const rows: Record<string, { words: string[]; relief: number; fog: number; veg: number; sat: number; dead: number; ruins: number; rugged: number; water: number; contrast: number }> = {};
const snap = (name: string, t: string) => {
  const v = vibeOfText(t);
  rows[name] = { words: v.words, relief: v.relief, fog: v.fog, veg: v.veg, sat: v.sat, dead: v.dead, ruins: v.ruins, rugged: v.rugged, water: v.water, contrast: v.contrast };
  return v;
};

{ // 1 · desolate — stripped dry hard world
  const s = specOf('a desolate canyon'), v = vibeOf(s);
  ok('desolate: word recorded', v.words.includes('desolate'));
  ok(`desolate: veg stripped (×${v.veg.toFixed(2)})`, v.veg < 0.3 && v.dead > 0.4);
  ok(`desolate: palette drained (sat ×${v.sat.toFixed(2)})`, v.sat < 0.7);
  ok(`desolate: implied weather '${s.weather}'`, s.weather === 'dust');
  ok(`desolate: moisture dropped (${s.climate.moisture})`, (s.climate.moisture ?? 0.5) < 0.35);
}
{ // 2 · lush — choked green watered world
  const s = specOf('a lush valley'), v = vibeOf(s);
  ok(`lush: veg choked (×${v.veg.toFixed(2)})`, v.veg > 1.8 && v.sat > 1.2);
  ok(`lush: moisture rose (${s.climate.moisture})`, (s.climate.moisture ?? 0) > 0.7);
  ok(`lush: standing water implied (${s.water.lakes} lakes)`, s.water.lakes >= 1);
  ok(`lush: softer relief (×${v.relief.toFixed(2)})`, v.relief < 0.9);
}
{ // 3 · eerie — fog + dead stands + dusk
  const s = specOf('an eerie forest'), v = vibeOf(s);
  ok(`eerie: thick fog (×${v.fog.toFixed(2)})`, v.fog > 2);
  ok(`eerie: fog weather + dusk (${s.weather}, ${s.time})`, s.weather === 'fog' && +(s.time ?? '').slice(11, 13) >= 18);
  ok(`eerie: dead stands biased (${v.dead.toFixed(2)})`, v.dead > 0.3);
}
{ // 4 · majestic — high rugged relief, golden
  const s = specOf('a majestic mountain valley'), v = vibeOf(s);
  ok(`majestic: relief ×${v.relief.toFixed(2)} rugged ${v.rugged.toFixed(2)}`, v.relief > 1.4 && v.rugged > 0.4);
  const h = +(s.time ?? '').slice(11, 13);
  ok(`majestic: low golden sun (${h}:xx)`, h >= 17 && h <= 19);
}
{ // 5 · serene — soft, watered, calm light
  const s = specOf('a serene valley'), v = vibeOf(s);
  ok(`serene: low relief + low contrast (×${v.relief.toFixed(2)}, ${v.contrast.toFixed(2)})`, v.relief < 0.85 && v.contrast < -0.2);
  ok(`serene: lakes earned (${s.water.lakes})`, s.water.lakes >= 2);
  const h = +(s.time ?? '').slice(11, 13);
  ok(`serene: morning (${h}:xx)`, h >= 7 && h <= 10);
}
{ // 6 · ancient overgrown — ruins + reclamation
  const s = specOf('an ancient overgrown forest'), v = vibeOf(s);
  ok('ancient+overgrown: both words kept', v.words.includes('ancient') && v.words.includes('overgrown'));
  ok(`ancient+overgrown: ruins ${v.ruins.toFixed(2)} veg ×${v.veg.toFixed(2)}`, v.ruins > 0.5 && v.veg > 2);
}
{ // 7 · harsh — hard light, sparse
  const v = snap('harsh', 'a harsh desert world');
  ok(`harsh: contrast ${v.contrast.toFixed(2)} veg ×${v.veg.toFixed(2)}`, v.contrast > 0.4 && v.veg < 0.5);
}
{ // 8 · neon — night city saturation
  const s = specOf('a neon city'), v = vibeOf(s);
  ok(`neon: night + saturated (${s.time}, ×${v.sat.toFixed(2)})`, +(s.time ?? '').slice(11, 13) >= 21 && v.sat > 1.4);
  ok('neon city: the city lands as a settlement', s.settlements[0]?.size === 'city');
}
{ // 9 · plain — no vibe words, identity
  const s = specOf('a valley');
  ok('plain valley: no vibe invented', s.vibe === undefined);
}

// ═══ 2 · same noun, different vibe → a DIFFERENT world ═══════════
console.log('\n═══ VIBE — same noun, different world ═══');
{
  const field = (t: string) => {
    const spec = specOf(t);
    let mn = Infinity, mx = -Infinity;
    for (let j = -6; j <= 6; j++) for (let i = -6; i <= 6; i++) {
      const h = naturalHeight(spec, 1, [], i * 90, j * 90);
      if (h < mn) mn = h; if (h > mx) mx = h;
    }
    return mx - mn;
  };
  const dMaj = Math.abs(field('a majestic valley') - field('a serene valley'));
  ok(`majestic vs serene valley: relief range differs by ${Math.round(dMaj)}m`, dMaj > 40);
  const p = specOf('a majestic valley'), q = specOf('a serene valley');
  ok(`terrain params differ (amp ${terrainParamsFor(p).amp.toFixed(0)} vs ${terrainParamsFor(q).amp.toFixed(0)})`,
    terrainParamsFor(p).amp !== terrainParamsFor(q).amp || terrainParamsFor(p).micro !== terrainParamsFor(q).micro);
}
{
  // vegetation — lush forest vs desolate forest on the same tile
  const lush = specOf('a lush forest'), bare = specOf('a desolate forest');
  const tiles = [{ x: 1, z: 1, level: 1 }, { x: 2, z: 1, level: 1 }, { x: 1, z: 2, level: 1 }, { x: 0, z: 1, level: 1 }];
  const count = (spec: typeof lush) => {
    const by: Partial<Record<VegSpecies, number>> = {};
    for (const tile of tiles) {
      const r = generateTile({ spec, seed: 1, deltas: { terrain: [], water: [], regions: [] }, tile });
      for (const s of vegSpots(spec, 1, EARTH_LAWS, [], r.tile, r.moisture, r.biome)) by[s.species] = (by[s.species] ?? 0) + 1;
    }
    return by;
  };
  const a = count(lush), b = count(bare);
  const ta = (a.conifer ?? 0) + (a.broadleaf ?? 0) + (a.palm ?? 0);
  const tb = (b.conifer ?? 0) + (b.broadleaf ?? 0) + (b.palm ?? 0);
  ok(`lush forest vs desolate forest: ${ta} vs ${tb} trees`, ta > tb * 3 + 5);
  ok(`desolate forest: dead stands appear (${b.dead ?? 0})`, (b.dead ?? 0) > 0);
  ok(`lush forest: cover thickens (${a.grass ?? 0} grass)`, (a.grass ?? 0) > (b.grass ?? 0));
}
{
  // biome mix differs — the moisture shift reclasses real ground cells
  const a = specOf('a lush valley'), b = specOf('a desolate valley');
  let diff = 0;
  for (const tile of [{ x: 0, z: 0, level: 1 }, { x: 1, z: 1, level: 1 }, { x: 2, z: 1, level: 1 }, { x: 1, z: 2, level: 1 }, { x: -1, z: 1, level: 1 }, { x: 1, z: -1, level: 1 }]) {
    const r1 = generateTile({ spec: a, seed: 1, deltas: { terrain: [], water: [], regions: [] }, tile });
    const r2 = generateTile({ spec: b, seed: 1, deltas: { terrain: [], water: [], regions: [] }, tile });
    for (let i = 0; i < r1.biome.length; i++) if (r1.biome[i] !== r2.biome[i]) diff++;
  }
  ok(`lush vs desolate valley: ${diff} biome cells reclassed`, diff > 20);
  ok(`climate moisture shifted (${a.climate.moisture} vs ${b.climate.moisture})`,
    Math.abs((a.climate.moisture ?? 0.5) - (b.climate.moisture ?? 0.5)) > 0.3);
}
{
  // stones + ruins land as real scatter
  const rugged = specOf('a rugged wild canyon'), ruins = specOf('an ancient overgrown forest');
  let stones = 0, ru = 0;
  for (const tile of [{ x: 0, z: 0, level: 1 }, { x: 1, z: 0, level: 1 }, { x: 0, z: 1, level: 1 }, { x: -1, z: 0, level: 1 }]) {
    const r1 = generateTile({ spec: rugged, seed: 1, deltas: { terrain: [], water: [], regions: [] }, tile });
    stones += vegSpots(rugged, 1, EARTH_LAWS, [], r1.tile, r1.moisture, r1.biome).filter((s) => s.species === 'stone').length;
    const r2 = generateTile({ spec: ruins, seed: 1, deltas: { terrain: [], water: [], regions: [] }, tile });
    ru += vegSpots(ruins, 1, EARTH_LAWS, [], r2.tile, r2.moisture, r2.biome).filter((s) => s.species === 'ruin').length;
  }
  ok(`rugged canyon: ${stones} stones scattered`, stones > 3);
  ok(`ancient overgrown: ${ru} ruin stubs`, ru > 0);
}
{
  // dead-stand conversion — a dead world keeps snags, not foliage
  const s = specOf('a dead haunted forest');
  const tile = { x: 1, z: 1, level: 1 };
  const r = generateTile({ spec: s, seed: 1, deltas: { terrain: [], water: [], regions: [] }, tile });
  const spots = vegSpots(s, 1, EARTH_LAWS, [], r.tile, r.moisture, r.biome);
  const trees = spots.filter((x) => ['conifer', 'broadleaf', 'dead'].includes(x.species));
  const deadFrac = trees.filter((x) => x.species === 'dead').length / Math.max(1, trees.length);
  ok(`dead haunted forest: ${(deadFrac * 100).toFixed(0)}% snags`, deadFrac > 0.25);
}

// ═══ 3 · composition — words stack, stated still wins ════════════
console.log('\n═══ VIBE — composition ═══');
{
  const both = vibeOfText('a desolate majestic canyon');
  const d = vibeOfText('a desolate canyon'), m = vibeOfText('a majestic canyon');
  ok(`desolate+majestic: relief ${both.relief.toFixed(2)} > either alone`, both.relief > d.relief && both.relief > m.relief);
  ok(`desolate+majestic: rugged ${both.rugged.toFixed(2)} stacks`, both.rugged > d.rugged && both.rugged > m.rugged);
  ok('desolate+majestic: the dry palette survives', both.sat < m.sat);
  const s = specOf('a lush serene valley');
  const ls = vibeOf(s);
  ok(`lush+serene: veg ×${ls.veg.toFixed(2)} stacks over lush alone`, ls.veg > vibeOfText('a lush valley').veg);
  ok(`lush+serene: water earns lakes (${s.water.lakes})`, s.water.lakes >= 3);
}
{
  // stated beats implied — "eerie forest at noon in the snow" keeps noon+snow
  const s = specOf('an eerie forest at noon in the snow');
  ok('stated time wins over the vibe', s.time === '2025-06-21T12:00:00');
  ok('stated weather wins over the vibe', s.weather === 'snow');
  // a stated lake keeps its own count — vibe water never floods it
  const s2 = specOf('a serene valley with a lake');
  ok('stated water outranks the vibe (1 stated lake)', s2.water.lakes === 1);
}

// ═══ 4 · determinism + honesty ═══════════════════════════════════
console.log('\n═══ VIBE — determinism + honesty ═══');
for (const t of ['a desolate canyon', 'a lush valley', 'an eerie forest']) {
  const a = worldOf(t), b = worldOf(t);
  const same = canonicalJSON({ g: a.generation, d: a.deltas, t: a.time, w: a.weather })
    === canonicalJSON({ g: b.generation, d: b.deltas, t: b.time, w: b.weather });
  const spec = a.generation!.spec!;
  const r1 = generateTile({ spec, seed: 1, deltas: a.deltas!, tile: { x: 2, z: 2, level: 1 } });
  const r2 = generateTile({ spec, seed: 1, deltas: a.deltas!, tile: { x: 2, z: 2, level: 1 } });
  const spots1 = JSON.stringify(vegSpots(spec, 1, EARTH_LAWS, a.deltas!.terrain, r1.tile, r1.moisture, r1.biome));
  const spots2 = JSON.stringify(vegSpots(spec, 1, EARTH_LAWS, a.deltas!.terrain, r2.tile, r2.moisture, r2.biome));
  const tileSame = r1.height.toString() === r2.height.toString() && r1.biome.toString() === r2.biome.toString();
  ok(`"${t.slice(0, 30)}": byte-identical world + tile + veg`, same && tileSame && spots1 === spots2);
}
{
  const a = specOf('a lush valley', 1), b = specOf('a lush valley', 2);
  let hDiff = 0;
  for (let i = 0; i < 40; i++) hDiff = Math.max(hDiff, Math.abs(naturalHeight(a, 1, [], i * 60, i * 37) - naturalHeight(b, 2, [], i * 60, i * 37)));
  ok('different seed → different world', hDiff > 1);
}
{
  // unknown words — no invented meaning, honestly reported
  const s = specOf('a zorblax canyon');
  ok('unknown words: no vibe invented', s.vibe === undefined);
  ok('unknown words: the canyon still lands', s.terrain === 'canyon');
  const r = vibeVector('a perfectly zorblax field');
  ok('vibeVector: no match → null', r === null);
  const dupe = vibeVector('a lush lush lush valley');
  ok('repeated words apply once', dupe!.words.length === 1);
}
{
  // spec-update: a mood re-word re-reads the vibe
  const w = worldOf('a canyon');
  const w2 = applyIntents(w, [{ type: 'spec-update', patch: { mood: 'eerie' } }]);
  const v = w2.generation?.spec?.vibe;
  ok('spec-update mood → vibe re-read', !!v && v.words.includes('eerie'));
  // validation holds the band — an out-of-range hand vibe is rejected
  const bad = validateSpec({ ...w.generation!.spec!, vibe: { ...vibeOfText('a desolate canyon'), relief: 9 } });
  ok('out-of-range vibe rejected', !bad.spec);
  const good = validateSpec(w2.generation!.spec!);
  ok('the live vibe validates', !!good.spec);
}

// ═══ 5 · budget — the new work stays inside the fixture bar ══════
console.log('\n═══ VIBE — budget ═══');
{
  const spec = specOf('a lush overgrown forest');   // heaviest veg
  const t0 = Date.now();
  const r = generateTile({ spec, seed: 1, deltas: { terrain: [], water: [], regions: [] }, tile: { x: 1, z: 1, level: 1 } });
  const t1 = Date.now();
  const spots = vegSpots(spec, 1, EARTH_LAWS, [], r.tile, r.moisture, r.biome);
  const t2 = Date.now();
  console.log(`    L1 tile ${t1 - t0}ms · veg ${t2 - t1}ms · ${spots.length} spots`);
  ok(`tile gen ${t1 - t0}ms < 900ms`, t1 - t0 < 900);
  ok(`veg pass ${t2 - t1}ms < 300ms`, t2 - t1 < 300);
  ok(`instance budget: ${spots.length} spots < 3000`, spots.length < 3000);
  ok(`fixture-light budget holds (${MAX_FIXTURE_LIGHTS})`, MAX_FIXTURE_LIGHTS > 0 && MAX_FIXTURE_LIGHTS <= 12);
}
{
  // micro-relief is real relief — the same spec's own params carry it
  const s = specOf('a majestic canyon'), p = terrainParamsFor(s);
  ok(`micro-relief present (${p.micro.toFixed(1)}m)`, p.micro > 0.5);
  ok(`majestic amp ${p.amp.toFixed(0)} > base ${TERRAIN_PARAMS.canyon.amp}`, p.amp > TERRAIN_PARAMS.canyon.amp);
}

// ═══ write ═══
mkdirSync(new URL('../eval', import.meta.url), { recursive: true });
writeFileSync(new URL('../eval/vibe.json', import.meta.url), JSON.stringify({
  generated: new Date().toISOString(),
  checks, failures, vibeRows: rows,
}, null, 2));
console.log(`\n${failures ? `✗ ${failures} VIBE failures` : '✓ VIBE OK'} — ${checks.length} checks, wrote eval/vibe.json`);
process.exit(failures ? 1 : 0);

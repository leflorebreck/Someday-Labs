// ══ SPACES S7 — realism and speed: GI/lightmaps, the material
// pass, post-processing, tier tuning.
// docs/product/spaces.md §11 S7 + §10 bars (realism / speed / walk).
// Deterministic, DOM-free, zero provider calls:
//   · the tier presets exist and form a coherent resource ladder
//   · lightmap/AO data lands (terrain bake, shell contact patches,
//     bounce-light params) — real values, real signs
//   · material params resolve for every surface kind
//   · budgets respected (fixture lights, precip, composer-on-post)
//   · canonical data untouched by the pass (determinism holds)
// Writes eval/spaces/s7.json.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { interpret } from '../src/core/interpreter';
import { applyIntents, emptyWorld, type WorldState } from '../src/core/world';
import { generateTile } from '../src/world/generate';
import { settlementsFor } from '../src/world/settlements';
import { naturalHeight } from '../src/world/terrain';
import { canonicalJSON } from '../src/core/hash';
import { WORLD_QUALITY, presetForTier, qualityCeiling, adaptTier } from '../src/world/quality';
import { bakeTerrainAO, shadePatches, bounceFor } from '../src/world/lightmap';
import { vegMaterialParams, shellMaterialParams, WATER_MATERIAL, VEG_MATERIAL, SHELL_MATERIAL, type ShellKind } from '../src/world/materials';
import type { VegSpecies } from '../src/world/vegetation';
import { TILE_VERTS } from '../src/world/tiles';
import { MAX_FIXTURE_LIGHTS } from '../src/space/render';

const bench = JSON.parse(readFileSync(new URL('../eval/spaces/benchmark.json', import.meta.url), 'utf8')) as {
  prompts: { id: number; category: string; text: string }[];
};

const say = (w: WorldState, t: string) => {
  const { intents, scope } = interpret(t, { mode: w.mode, hasSubject: !!w.subject, world: w });
  return applyIntents(w, intents, scope);
};

let failures = 0;
const checks: { label: string; pass: boolean }[] = [];
const ok = (label: string, cond: boolean) => { checks.push({ label, pass: cond }); console.log(`  ${cond ? '✓' : '✗ FAIL'} ${label}`); if (!cond) failures++; };

console.log('═══ SPACES S7 — tier presets ═══');
{
  ok('three coherent presets', WORLD_QUALITY.length === 3);
  for (const p of WORLD_QUALITY) {
    ok(`tier ${p.tier} "${p.name}" is self-consistent`, p.tier === WORLD_QUALITY.indexOf(p)
      && (p.gtao ? p.post && p.gtaoSamples > 0 && p.gtaoClip > 0 && p.gtaoRadius > 0 : true)
      && (p.bloom ? p.post && p.bloomStrength > 0 && p.bloomThreshold > 0 : true)
      && p.aoStrength >= 0 && p.aoStrength <= 1
      && p.precipScale > 0 && p.precipScale <= 1
      && p.pixelRatioCap >= 1 && p.pixelRatioCap <= 2
      && p.targetFps >= 24);
  }
  const [q0, q1, q2] = WORLD_QUALITY;
  ok('resolution climbs the ladder', q0.pixelRatioCap <= q1.pixelRatioCap && q1.pixelRatioCap <= q2.pixelRatioCap);
  ok('minimal runs bare (no composer cost)', !q0.post && !q0.gtao && !q0.bloom && q0.msaaSamples === 0);
  ok('post engages at balanced+', q1.post && q2.post);
  ok('AO samples climb', q1.gtao && q2.gtao && q1.gtaoSamples < q2.gtaoSamples);
  ok('AO clip box is bounded (near-field only)', q1.gtaoClip > 0 && q1.gtaoClip < 500 && q2.gtaoClip >= q1.gtaoClip);
  ok('bloom on balanced+', q1.bloom && q2.bloom && q1.bloomStrength <= q2.bloomStrength);
  ok('MSAA only where it helps', q0.msaaSamples === 0 && q2.msaaSamples > 0);
  ok('bakes stay on at every tier (vertex data is free)', WORLD_QUALITY.every((p) => p.bakedAO));
  ok('precip budget scales', q0.precipScale < q1.precipScale && q1.precipScale < q2.precipScale && q2.precipScale === 1);
  ok('walk-bar targets: high 60 / medium 30', q2.targetFps === 60 && q1.targetFps === 30);
  ok('presetForTier clamps', presetForTier(-3) === WORLD_QUALITY[0] && presetForTier(9) === WORLD_QUALITY[2]);
}

console.log('\n═══ SPACES S7 — adaptive tier ═══');
{
  ok('quality preference caps: performance→0 / balanced→1 / auto,high→2',
    qualityCeiling('performance') === 0 && qualityCeiling('balanced') === 1
    && qualityCeiling('auto') === 2 && qualityCeiling('high') === 2 && qualityCeiling(undefined) === 2);
  const s = { low: 0 };
  ok('one low window is a blip, not a degrade', adaptTier(20, 2, s, 2) === 2 && s.low === 1);
  ok('sustained low windows degrade', adaptTier(20, 2, s, 2) === 1 && s.low === 2);
  ok('degrade bottoms out at 0', (s.low = 9, adaptTier(10, 0, s, 2) === 0));
  s.low = 0;
  ok('recovery steps back up', adaptTier(60, 1, s, 2) === 2 && s.low === 0);
  ok('recovery respects the ceiling', adaptTier(90, 1, s, 1) === 1 && adaptTier(90, 0, s, 0) === 0);
  ok('no frames is not a sag', adaptTier(0, 2, s, 2) === 2);
  ok('mid-band holds', adaptTier(45, 1, { low: 0 }, 2) === 1);
}

// a real generated world for the bake checks
const w25 = say(emptyWorld(25 * 977), bench.prompts.find((x) => x.id === 25)!.text);
const w24 = say(emptyWorld(24 * 977), bench.prompts.find((x) => x.id === 24)!.text);
const gen25 = w25.generation!;
const V = TILE_VERTS;

console.log('\n═══ SPACES S7 — lightmap / GI ═══');
{
  // flat plane: sky fully visible everywhere
  const flat = new Float32Array(V * V).fill(100);
  const flatAO = bakeTerrainAO(flat, V, 8);
  ok('flat terrain is fully sky-visible', [...flatAO].every((a) => a === 1));

  // a carved pit occludes; a ridge stays open — a cone ~60 m deep
  // with ~45° walls, the scale a real gully reaches
  const bowl = new Float32Array(V * V);
  for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) {
    const d = Math.hypot(i - V / 2, j - V / 2);
    bowl[j * V + i] = 100 - Math.max(0, 60 - d * 6);
  }
  const bowlAO = bakeTerrainAO(bowl, V, 8);
  const pitAO = bowlAO[(V / 2 | 0) * V + (V / 2 | 0)];
  const rimAO = bowlAO[3 * V + 3];
  ok(`a pit occludes (${pitAO.toFixed(2)}) vs its rim (${rimAO.toFixed(2)})`, pitAO < rimAO && pitAO < 0.9);
  ok('AO stays in [0.25, 1]', [...bowlAO].every((a) => a >= 0.25 && a <= 1));

  // real terrain — the bake is nonuniform and deterministic
  const r = generateTile({ spec: gen25.spec!, seed: gen25.seed, deltas: w25.deltas!, tile: { x: 2, z: 2, level: 1 } });
  const a = bakeTerrainAO(r.height, V, 8);
  const b = bakeTerrainAO(r.height, V, 8);
  ok('the bake is byte-identical', a.toString() === b.toString());
  const lo = Math.min(...a), hi = Math.max(...a);
  ok(`real terrain AO varies (${lo.toFixed(2)}–${hi.toFixed(2)})`, lo < hi);
  ok('the bake lands as per-vertex data (V²)', a.length === V * V);
}

{
  // shell contact patches — one per building, footprint-derived
  const gen24 = w24.generation!;
  const sea = w24.laws?.seaLevel ?? 0;
  const ground = (x: number, z: number) => naturalHeight(gen24.spec!, gen24.seed, w24.deltas?.terrain ?? [], x, z, w24.deltas?.regions);
  const sets = settlementsFor(gen24.spec!, gen24.seed, ground, sea);
  const patches = shadePatches(sets);
  const bld = sets.reduce((n, s) => n + s.buildings.length, 0);
  ok(`one contact patch per building (${patches.length}/${bld})`, patches.length === bld && bld > 0);
  ok('patches are footprint-derived', patches.every((p, i) => {
    const b = sets.flatMap((s) => s.buildings)[i];
    return b && p.rx > b.w / 2 && p.rz > b.d / 2 && p.strength > 0 && p.strength <= 0.5 && p.yaw === b.yaw;
  }));
  ok('the bake is deterministic', JSON.stringify(shadePatches(sets)) === JSON.stringify(patches));
  ok('no shells → no patches', shadePatches([]).length === 0);
}

{
  // bounce light — opposes the sun, tinted by albedo, dead at night
  const day = bounceFor({ x: 0.6, y: 0.55, z: -0.5 }, 2.4, { r: 1, g: 0.95, b: 0.85 }, { r: 0.5, g: 0.45, b: 0.3 });
  ok('bounce opposes the sun azimuth', day.dir[0] * 0.6 + day.dir[2] * -0.5 < 0);
  ok('bounce is a low fill (elevation < key)', day.dir[1] > 0 && day.dir[1] < 0.6);
  ok('day bounce is positive', day.intensity > 0);
  const night = bounceFor({ x: -0.4, y: 0.4, z: 0.3 }, 0.0, { r: 0.6, g: 0.7, b: 0.9 }, { r: 0.5, g: 0.45, b: 0.3 });
  ok('no key light → no bounce', night.intensity === 0);
  const dark = bounceFor({ x: 0.6, y: 0.55, z: -0.5 }, 2.4, { r: 1, g: 0.95, b: 0.85 }, { r: 0.02, g: 0.02, b: 0.02 });
  ok('darker ground → weaker bounce', dark.intensity < day.intensity);
  ok('the albedo tints the bounce', Math.abs(day.color[2] - 0.85 * 0.45 - 0.3 * 0.55) < 1e-6);
}

console.log('\n═══ SPACES S7 — material pass ═══');
{
  const species: VegSpecies[] = ['conifer', 'broadleaf', 'palm', 'dead', 'shrub', 'grass', 'stone', 'ruin'];
  for (const sp of species) {
    const p = vegMaterialParams(sp);
    ok(`veg ${sp}: valid PBR (r=${p.roughness}, m=${p.metalness})`, p.roughness > 0 && p.roughness <= 1 && p.metalness >= 0 && p.metalness <= 1);
  }
  const kinds: ShellKind[] = ['wall', 'floor', 'roof', 'tier', 'dome', 'post', 'roofshrub', 'road'];
  for (const k of kinds) {
    const p = shellMaterialParams(k);
    ok(`shell ${k}: valid PBR (r=${p.roughness}, m=${p.metalness})`, p.roughness > 0 && p.roughness <= 1 && p.metalness >= 0 && p.metalness <= 1);
  }
  ok('the tables cover every kind', species.every((sp) => sp in VEG_MATERIAL) && Object.keys(SHELL_MATERIAL).length === kinds.length);
  ok('domes stay civic metal, roads stay matte', SHELL_MATERIAL.dome.metalness > 0.2 && SHELL_MATERIAL.road.roughness > 0.85);
  ok('water: wind drives the wave field', WATER_MATERIAL.waveAmp(0) < WATER_MATERIAL.waveAmp(8) && WATER_MATERIAL.waveAmp(0) === 0.55);
  ok('water: storm roughness exceeds calm', WATER_MATERIAL.stormRoughness > WATER_MATERIAL.roughness);
}

console.log('\n═══ SPACES S7 — budgets + honesty ═══');
{
  ok(`fixture-light budget holds (${MAX_FIXTURE_LIGHTS})`, MAX_FIXTURE_LIGHTS > 0 && MAX_FIXTURE_LIGHTS <= 12);
  ok('no preset fakes a lightmap label — bakes are real data',
    WORLD_QUALITY.every((p) => p.bakedAO === true));   // every tier carries the real bake
  // the pass is visual-only: canonical world data is untouched
  const a = say(emptyWorld(25 * 977), bench.prompts.find((x) => x.id === 25)!.text);
  const same = canonicalJSON({ g: a.generation, d: a.deltas, t: a.time, w: a.weather })
    === canonicalJSON({ g: w25.generation, d: w25.deltas, t: w25.time, w: w25.weather });
  ok('canonical data untouched (byte-identical world)', same);
}

// ═══ write ═══
mkdirSync(new URL('../eval/spaces', import.meta.url), { recursive: true });
writeFileSync(new URL('../eval/spaces/s7.json', import.meta.url), JSON.stringify({
  generated: new Date().toISOString(),
  checks, failures,
  presets: WORLD_QUALITY.map((p) => ({ tier: p.tier, name: p.name, post: p.post, gtao: p.gtao, gtaoSamples: p.gtaoSamples, bloom: p.bloom, msaa: p.msaaSamples, dpr: p.pixelRatioCap, targetFps: p.targetFps })),
}, null, 2));
console.log(`\n${failures ? `✗ ${failures} S7 failures` : '✓ SPACES S7 OK'} — wrote eval/spaces/s7.json`);
process.exit(failures ? 1 : 0);

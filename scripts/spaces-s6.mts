// ══ SPACES S6 — worlds: terrain→vegetation→water→sky→towns→landmarks
// docs/product/spaces.md §11 S6 pass bar:
//   · prompts 24–30 produce generated worlds AND the scene data agrees
//     with the spec: vegetation instances for vegetated worlds, water
//     coverage where stated (ocean / lakes / rivers), sky state from
//     spec.time/weather, settlements ≥ the stated count, landmarks
//     present when stated
//   · two runs byte-identical — spec, tiles, vegetation, landmarks
//   · streaming: the wanted set follows the camera; far tiles unload
// DOM-free, zero provider calls. Writes eval/spaces/s6.json.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { interpret } from '../src/core/interpreter';
import { applyIntents, emptyWorld, type WorldState } from '../src/core/world';
import { generateTile } from '../src/world/generate';
import { vegSpots } from '../src/world/vegetation';
import { settlementsFor } from '../src/world/settlements';
import { landmarksFor } from '../src/world/landmarks';
import { lakesFor } from '../src/world/water';
import { entrySpotFor } from '../src/world/entry';
import { naturalHeight } from '../src/world/terrain';
import { TileStreamer } from '../src/world/stream';
import { EARTH_LAWS, SCALE_METERS } from '../src/core/worldmodel';
import { canonicalJSON } from '../src/core/hash';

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

// helpers over a generated world
const genOf = (w: WorldState) => w.generation!;
const groundOf = (w: WorldState) => (x: number, z: number) =>
  naturalHeight(genOf(w).spec!, genOf(w).seed, w.deltas?.terrain ?? [], x, z, w.deltas?.regions);
const seaOf = (w: WorldState) => w.laws?.seaLevel ?? genOf(w).spec!.water.seaLevel;
const vegCount = (w: WorldState, tiles: { x: number; z: number; level: number }[]) => {
  const gen = genOf(w);
  let trees = 0, cover = 0, scatter = 0;
  for (const t of tiles) {
    const r = generateTile({ spec: gen.spec!, seed: gen.seed, deltas: w.deltas!, tile: t });
    for (const s of vegSpots(gen.spec!, gen.seed, w.laws ?? EARTH_LAWS, w.deltas?.terrain ?? [], r.tile, r.moisture, r.biome)) {
      if (s.species === 'grass' || s.species === 'shrub') cover++;
      else if (s.species === 'stone' || s.species === 'ruin') scatter++;   // rocks ≠ trees
      else trees++;
    }
  }
  return { trees, cover, scatter };
};
// scan a grid of L1 tiles over the world for water coverage + rivers
const waterStats = (w: WorldState) => {
  const gen = genOf(w);
  const size = SCALE_METERS[gen.spec!.scale];
  const m = 512; // L1 tile meters
  const lim = Math.floor(size / m);
  let water = 0, river = 0, cells = 0;
  for (let tz = 0; tz <= lim; tz++) for (let tx = 0; tx <= lim; tx++) {
    const r = generateTile({ spec: gen.spec!, seed: gen.seed, deltas: w.deltas!, tile: { x: tx, z: tz, level: 1 } });
    for (let i = 0; i < r.biome.length; i++) {
      cells++;
      if (r.biome[i] === 0) water++;
      if (r.flow[i] > 90 && r.height[i] > (Number.isFinite(r.water[i]) ? r.water[i] : -Infinity) + 0.35) river++;
    }
  }
  return { waterFrac: water / cells, riverCells: river };
};

// ═══ 1 · prompts 24–30 — every world ask produces a world ════
console.log('═══ SPACES S6 — worlds (prompts 24–30) ═══');
const ids = [24, 25, 26, 27, 28, 29, 30];
const worlds = new Map<number, WorldState>();
const rows: { id: number; terrain?: string; biomes?: string[]; water: { frac: number; rivers: number }; settlements: number; veg: { trees: number; cover: number } }[] = [];
for (const id of ids) {
  const p = bench.prompts.find((x) => x.id === id)!;
  const w = say(emptyWorld(id * 977), p.text);
  worlds.set(id, w);
  const spec = w.generation?.spec;
  const sets = spec ? settlementsFor(spec, w.generation!.seed, groundOf(w), seaOf(w)) : [];
  const bld = sets.reduce((a, s) => a + s.buildings.length, 0);
  const centerTiles = [{ x: 1, z: 1, level: 1 }, { x: 2, z: 1, level: 1 }, { x: 1, z: 2, level: 1 }, { x: 2, z: 2, level: 1 }];
  const veg = w.generation ? vegCount(w, centerTiles) : { trees: 0, cover: 0 };
  const ws = w.generation ? waterStats(w) : { waterFrac: 0, riverCells: 0 };
  rows.push({ id, terrain: spec?.terrain, biomes: spec?.biomes, water: { frac: ws.waterFrac, rivers: ws.riverCells }, settlements: bld, veg });
  ok(`#${id} "${p.text.slice(0, 44)}…" → world (${spec?.terrain ?? 'NONE'}, ${spec?.biomes.join('/') ?? '-'}, ${bld} buildings${ws.waterFrac ? `, ${(ws.waterFrac * 100).toFixed(0)}% water` : ''})`,
    !!spec && !!w.generation);
}

// ═══ 2 · the scene agrees with the spec ═══════════════════════
console.log('\n═══ SPACES S6 — scene reads ═══');
const W = (id: number) => worlds.get(id)!;
const S = (id: number) => genOf(W(id)).spec!;

// — vegetation: forest/jungle worlds grow trees + cover —
const r24 = rows.find((r) => r.id === 24)!, r25 = rows.find((r) => r.id === 25)!, r28 = rows.find((r) => r.id === 28)!;
ok(`#28 forest: trees grow (${r28.veg.trees} on 4 tiles)`, r28.veg.trees > 20);
ok(`#28 forest: ground cover (${r28.veg.cover} spots)`, r28.veg.cover > 30);
ok(`#24 mountains: some vegetation (${r24.veg.trees + r24.veg.cover})`, r24.veg.trees + r24.veg.cover > 0);
ok(`#25 desert: no trees (${r25.veg.trees}), scrub stays (${r25.veg.cover})`, r25.veg.trees === 0 && r25.veg.cover > 0);
ok(`#26 archipelago: vegetation on the islands (${rows.find((r) => r.id === 26)!.veg.trees})`, rows.find((r) => r.id === 26)!.veg.trees > 10);

// — water coverage matches the spec —
ok(`#27 coastal town: the sea is real (${(r27f(rows) * 100).toFixed(0)}% water)`, r27f(rows) > 0.05);
function r27f(rs: typeof rows) { return rs.find((r) => r.id === 27)!.water.frac; }
// the oasis lake: lakesFor places it near the town — its tile holds water
{
  const w = W(25), gen = genOf(w), lakes = lakesFor(gen.spec!, gen.seed, w.deltas?.regions ?? []);
  ok('#25 oasis: the spec lake exists', lakes.length >= 1);
  if (lakes.length) {
    const m = 512;
    const r = generateTile({ spec: gen.spec!, seed: gen.seed, deltas: w.deltas!, tile: { x: Math.floor(lakes[0].x / m), z: Math.floor(lakes[0].z / m), level: 1 } });
    const wet = r.biome.filter((b) => b === 0).length;
    ok(`#25 oasis: the lake tile holds water (${wet} cells)`, wet > 0);
    // and it sits near the town it serves
    const sets = settlementsFor(gen.spec!, gen.seed, groundOf(w), seaOf(w));
    const near = sets.length ? Math.hypot(lakes[0].x - sets[0].x, lakes[0].z - sets[0].z) < sets[0].radius * 2.2 : true;
    ok('#25 oasis: the spring is beside the town', near);
  }
}
// rivers ride the carved channels where stated
ok(`#24 rivers: carved channels carry water (${rows.find((r) => r.id === 24)!.water.rivers} cells)`, rows.find((r) => r.id === 24)!.water.rivers > 30);
ok('#26 floating: no mid-air ocean', !S(26).water.ocean);

// — sky state matches spec.time/weather —
{
  const h24 = new Date(W(24).time!.dateTime).getHours();
  ok(`#24 night: ${h24}:xx is dark`, h24 >= 22 || h24 < 4);
  ok(`#24 snow: weather state is '${W(24).weather?.state}'`, W(24).weather?.state === 'snow');
  const h26 = new Date(W(26).time!.dateTime).getHours();
  ok(`#26 sunrise: ${h26}:xx is dawn`, h26 >= 4 && h26 <= 7);
}

// — settlement count ≥ stated count; stated styles land —
{
  const n = (id: number) => S(id).settlements.reduce((a, s) => a + s.count, 0);
  const b = (id: number) => rows.find((r) => r.id === id)!.settlements;
  ok(`#24 village ≥ ${n(24)} stated (got ${b(24)})`, b(24) >= n(24));
  ok(`#25 town ≥ ${n(25)} stated (got ${b(25)})`, b(25) >= n(25));
  ok(`#27 town ≥ ${n(27)} stated (got ${b(27)})`, b(27) >= n(27));
  ok(`#29 city ≥ ${n(29)} stated (got ${b(29)})`, b(29) >= n(29));
  ok('#28 tea house is a single structure', b(28) === 1);
  ok('#30 the ridge hotel is a single structure', b(30) === 1);
  // stated styles survive into the layout
  const style25 = settlementsFor(S(25), genOf(W(25)).seed, groundOf(W(25)), seaOf(W(25)))[0]?.style;
  const style27 = settlementsFor(S(27), genOf(W(27)).seed, groundOf(W(27)), seaOf(W(27)))[0]?.style;
  const style24 = settlementsFor(S(24), genOf(W(24)).seed, groundOf(W(24)), seaOf(W(24)))[0]?.style;
  ok(`#25 oasis town is adobe (${style25})`, style25 === 'adobe');
  ok(`#27 is a coastal town (${style27})`, style27 === 'coastal');
  ok(`#24 mountain village is alpine (${style24})`, style24 === 'alpine');
}

// — landmarks present when stated —
{
  // ocean needs a real sea level — an unstated-sea spec lowers it
  // to −300, so the fixture states both halves of the contract
  const spec = { ...S(24), landmarks: [{ kind: 'volcano' }, { kind: 'waterfall' }, { kind: 'lighthouse' }, { kind: 'natural-arch' }], water: { ...S(24).water, ocean: true, seaLevel: 0 } };
  const seed = 4242;
  const ground = (x: number, z: number) => naturalHeight(spec, seed, [], x, z, []);
  const lms = landmarksFor(spec, seed, ground, spec.water.seaLevel);
  const kinds = lms.map((l) => l.kind).sort();
  ok(`landmarks land: ${kinds.join(', ') || 'none'}`, ['lighthouse', 'natural-arch', 'volcano', 'waterfall'].every((k) => kinds.includes(k)));
  const vol = lms.find((l) => l.kind === 'volcano');
  ok('the volcano carries real relief', !!vol?.relief && vol.relief.height > 100);
  // relief reaches the heightfield — ground at the cone beats base
  if (vol?.relief) {
    const { heightAt } = await import('../src/world/terrain');
    const withRelief = heightAt(spec, seed, [], vol.x, vol.z, []);
    const without = naturalHeight(spec, seed, [], vol.x, vol.z, []);
    ok(`the cone rises (${Math.round(without)}→${Math.round(withRelief)}m)`, withRelief > without + 50);
  }
  const falls = lms.find((l) => l.kind === 'waterfall');
  ok(`the waterfall measured a real drop (${Math.round(falls?.drop ?? 0)}m)`, (falls?.drop ?? 0) >= 10);
}

// — first-person entry: dry, walkable, facing the world —
for (const id of ids) {
  const w = W(id), gen = genOf(w), spec = gen.spec!;
  const sets = settlementsFor(spec, gen.seed, groundOf(w), seaOf(w));
  const e = entrySpotFor(groundOf(w), seaOf(w), sets, SCALE_METERS[spec.scale], gen.seed,
    spec.terrain === 'floating-islands' ? -40 : -Infinity);
  const y = groundOf(w)(e.position[0], e.position[2]);
  const sea = seaOf(w);
  ok(`#${id} entry: dry walkable ground (${Math.round(y)}m)`, y >= sea - 0.2 && Number.isFinite(y) && (spec.terrain !== 'floating-islands' || y > -40));
}

// ═══ 3 · determinism — same ask, same world, byte-identical ══
console.log('\n═══ SPACES S6 — determinism ═══');
for (const id of ids) {
  const p = bench.prompts.find((x) => x.id === id)!;
  const a = say(emptyWorld(id * 977), p.text);
  const b = say(emptyWorld(id * 977), p.text);
  const same = canonicalJSON({ g: a.generation, d: a.deltas, t: a.time, w: a.weather, s: a.spawn })
    === canonicalJSON({ g: b.generation, d: b.deltas, t: b.time, w: b.weather, s: b.spawn });
  const gen = a.generation!;
  const t1 = generateTile({ spec: gen.spec!, seed: gen.seed, deltas: a.deltas!, tile: { x: 2, z: 2, level: 1 } });
  const t2 = generateTile({ spec: gen.spec!, seed: gen.seed, deltas: a.deltas!, tile: { x: 2, z: 2, level: 1 } });
  const tileSame = ['height', 'flow', 'temp', 'moisture', 'water'].every((k) =>
    (t1 as unknown as Record<string, ArrayLike<number>>)[k].toString() === (t2 as unknown as Record<string, ArrayLike<number>>)[k].toString())
    && t1.biome.toString() === t2.biome.toString();
  ok(`#${id} byte-identical world + tile`, same && tileSame);
}

// ═══ 4 · streaming — the wanted set follows the camera ════════
console.log('\n═══ SPACES S6 — streaming ═══');
{
  const w = W(24), gen = genOf(w);
  const streamer = new TileStreamer(1);   // main-thread path — same bytes
  const req = { spec: gen.spec!, seed: gen.seed, laws: w.laws ?? EARTH_LAWS, deltas: { terrain: w.deltas!.terrain, water: w.deltas!.water, regions: w.deltas!.regions ?? [] } };
  const bounds = SCALE_METERS[gen.spec!.scale];
  streamer.update(req, 100, 100, bounds);
  const near = new Set(streamer.wanted);
  ok('near camera wants fine tiles', [...near].some((k) => k.startsWith('0:')));
  const r = await new Promise<import('../src/world/generate').TileResult | null>((res) => {
    const off = streamer.onTile((t) => { off(); res(t); });
    streamer.update(req, 100, 100, bounds);
    setTimeout(() => res(null), 4000);
  });
  ok('a wanted tile generates on the main thread', !!r);
  // move far — the old tile set unloads from wanted
  streamer.update(req, bounds - 100, bounds - 100, bounds);
  const far = streamer.wanted;
  const dropped = [...near].filter((k) => !far.has(k));
  ok(`far camera unloads ${dropped.length}/${near.size} old tiles`, dropped.length >= near.size * 0.5);
  ok('far camera still wants its own fine tiles', [...far].some((k) => k.startsWith('0:')));
  streamer.dispose();
}

// ═══ write ═══
mkdirSync(new URL('../eval/spaces', import.meta.url), { recursive: true });
writeFileSync(new URL('../eval/spaces/s6.json', import.meta.url), JSON.stringify({
  generated: new Date().toISOString(),
  checks, failures,
  worlds: rows.map((r) => ({
    id: r.id, terrain: r.terrain, biomes: r.biomes,
    waterFrac: +r.water.frac.toFixed(3), riverCells: r.water.rivers,
    buildings: r.settlements, vegTrees: r.veg.trees, vegCover: r.veg.cover,
    spec: worlds.get(r.id)?.generation?.spec ?? null,
  })),
}, null, 2));
console.log(`\n${failures ? `✗ ${failures} S6 failures` : '✓ SPACES S6 OK'} — wrote eval/spaces/s6.json`);
process.exit(failures ? 1 : 0);

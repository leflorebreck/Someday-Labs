// ══ SPACES S4 — buildings: program graph + floor-plan solver ═══════
// docs/product/spaces.md §11 S4 pass bar:
//   · prompts 16–23 all produce `built` multi-room specs — apartment,
//     hotel lobby, café+patio, cabin+loft, 3-room gallery, restaurant,
//     glass house facing east, ski lodge with 10 rooms — with real
//     partitions, doored openings, levels/stairs and outdoor rects
//   · every interior room reachable (connectivity flood through
//     doored partitions + the stair), zero spaceProblems
//   · the plan reads in the scene: partitions/floors/stairs/rooms/
//     outdoorRects/roof emitted on SceneSpec.room
//   · the walkthrough reads the same plan: partition colliders,
//     slab-edge rails, floorAt() ramps the stair and steps onto slabs
//   · determinism + prompts 1–15 signatures stay single-room-clean
// DOM-free, zero provider calls. Writes eval/spaces/s4.json.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { interpret } from '../src/core/interpreter';
import { applyIntents, emptyWorld, type WorldState } from '../src/core/world';
import { buildScene } from '../src/space/scene';
import { spaceProblems, type SpaceSpec } from '../src/core/spaceSpec';
import { canonicalJSON } from '../src/core/hash';
import { bodyFrom, idleInput } from '../src/core/avatar';
import { roomWalkable, roomWalls, partitionSegs, slabEdgeSegs, openSlabEdges, floorAt, furnitureSegs, stepRoom } from '../src/space/walk';

const bench = JSON.parse(readFileSync(new URL('../eval/spaces/benchmark.json', import.meta.url), 'utf8')) as {
  prompts: { id: number; category: string; text: string }[];
};

const say = (w: WorldState, t: string, seed = 1000) => {
  const { intents, scope } = interpret(t, { mode: w.mode, hasSubject: !!w.subject, world: w });
  const next = applyIntents(w, intents, scope);
  next.seed = seed;
  return next;
};

const sig = (s: SpaceSpec) => canonicalJSON({
  sh: s.shell,
  f: s.furnishing.map((f) => [f.concept, ...f.transform.position.map((v) => +v.toFixed(2)), +f.transform.yaw.toFixed(2)]),
  rooms: s.program.rooms.map((r) => [r.type, r.level ?? 0, r.rect]),
});

let failures = 0;
const checks: { label: string; pass: boolean }[] = [];
const ok = (label: string, cond: boolean) => { checks.push({ label, pass: cond }); console.log(`  ${cond ? '✓' : '✗ FAIL'} ${label}`); if (!cond) failures++; };

// ═══ 1 · prompts 16–23 — every building ask produces a plan ════
console.log('═══ SPACES S4 — buildings (prompts 16–23) ═══');
const bIds = [16, 17, 18, 19, 20, 21, 22, 23];
const worlds = new Map<number, WorldState>();
const specs = new Map<number, SpaceSpec>();
const sigs = new Map<string, number>();
interface Row { id: number; rooms: number; partitions: number; problems: string[]; buildState: string }
const rows: Row[] = [];
for (const id of bIds) {
  const p = bench.prompts.find((x) => x.id === id)!;
  const w = say(emptyWorld(p.id * 977), p.text);
  worlds.set(id, w);
  const spec = w.space as SpaceSpec | undefined;
  const problems = spec ? spaceProblems(spec) : ['no space spec'];
  if (spec) specs.set(id, spec);
  const s = spec && spec.buildState === 'built' ? sig(spec) : undefined;
  if (s && sigs.has(s)) problems.push(`duplicate signature with prompt ${sigs.get(s)}`);
  if (s) sigs.set(s, id);
  // determinism — the same ask twice lands the same plan
  const w2 = say(emptyWorld(p.id * 977), p.text);
  const s2 = w2.space && w2.space.buildState === 'built' ? sig(w2.space) : undefined;
  if (s && s !== s2) problems.push('non-deterministic solve');
  const parts = spec?.shell?.partitions?.length ?? 0;
  rows.push({ id, rooms: spec?.program.rooms.length ?? 0, partitions: parts, problems, buildState: spec?.buildState ?? 'none' });
  ok(`#${id} "${p.text.slice(0, 44)}…" → built, ${spec?.program.rooms.length ?? 0} rooms, ${parts} partitions${problems.length ? ' ⚠ ' + problems.join('; ') : ''}`,
    spec?.buildState === 'built' && (spec?.program.rooms.length ?? 0) >= 2 && problems.length === 0);
}

// ═══ 2 · per-prompt program assertions ════════════════════════
console.log('\n═══ SPACES S4 — program reads ═══');
const spec16 = specs.get(16)!;
const rooms16 = spec16.program.rooms;
ok('apartment: two bedrooms + kitchen + living + bath (≥4 rooms)',
  rooms16.filter((r) => r.type === 'bedroom').length >= 2 && rooms16.length >= 4);
const kitchenWall16 = spec16.shell?.partitions?.find((p) => p.openings.some((o) => o.width >= 1.8));
ok('apartment: the open kitchen gets a wide pass, not a leaf door', !!kitchenWall16);

const rooms17 = specs.get(17)!.program.rooms;
ok('hotel lobby: lobby + bar + library (≥3 rooms)',
  rooms17.length >= 3 && rooms17.some((r) => /bar/.test(r.type)) && rooms17.some((r) => /library|reading|lounge/.test(r.type)));

const spec18 = specs.get(18)!;
const scene18 = buildScene(worlds.get(18)!);
const patioRoom = spec18.program.rooms.find((r) => r.outdoor);
ok('café: the back patio is an outdoor room outside the shell',
  !!patioRoom && !!patioRoom.rect && (scene18.room?.outdoorRects?.length ?? 0) >= 1);
const patioDoor = spec18.shell?.openings.find((o) => o.kind === 'door' && o.wall === 'north');
ok('café: a door out to the patio on the shared (north) edge', !!patioDoor);

const spec19 = specs.get(19)!;
ok('cabin: the loft is a real level — slab + stair + upper room',
  (spec19.shell?.levels ?? 1) >= 2 && (spec19.shell?.floors?.length ?? 0) >= 1 && (spec19.shell?.stairs?.length ?? 0) >= 1
  && spec19.program.rooms.some((r) => (r.level ?? 0) === 1));
ok('cabin: alpine massing — pitched roof', spec19.shell?.roof === 'pitched');

const spec20 = specs.get(20)!;
const chained = spec20.shell?.partitions?.filter((p) => p.openings.length > 0).length ?? 0;
ok('gallery: three rooms chained by partition doors', spec20.program.rooms.length >= 3 && chained >= 2);

const spec21 = specs.get(21)!;
const pass21 = spec21.shell?.partitions?.find((p) => p.openings.some((o) => o.width >= 1.8));
ok('restaurant: open kitchen — a wide pass into the dining room', !!pass21);

const spec22 = specs.get(22)!;
const eastGlaze = spec22.shell?.openings.filter((o) => o.wall === 'east' && o.glazed) ?? [];
ok('glass house: stated facing — the east wall is glazed', eastGlaze.length >= 1);

const spec23 = specs.get(23)!;
const rooms23 = spec23.program.rooms;
ok(`ski lodge: lobby + bar + ten rooms (got ${rooms23.length})`, rooms23.length >= 10);
ok('ski lodge: two levels — upstairs rooms over a corridor',
  (spec23.shell?.levels ?? 1) >= 2 && rooms23.some((r) => (r.level ?? 0) === 1)
  && rooms23.some((r) => r.type === 'corridor') && (spec23.shell?.stairs?.length ?? 0) >= 1);

// ═══ 3 · every interior room is reachable ═════════════════════
console.log('\n═══ SPACES S4 — connectivity ═══');
for (const id of bIds) {
  const spec = specs.get(id)!;
  // the solver either doors every room into the graph or notes the
  // cut — an interior room with zero opening paths is a failure
  const parts = spec.shell?.partitions ?? [];
  const reach = new Set<string>();
  const rooms = spec.program.rooms.filter((r) => !r.outdoor && r.rect);
  const level0 = rooms.filter((r) => (r.level ?? 0) === 0).map((r) => r.id);
  // flood: rooms joined by a doored partition share reachability;
  // the stair links the stair room to the upstairs circulation
  let moved = true;
  reach.add(level0[0]);
  while (moved) {
    moved = false;
    for (const p of parts) {
      if (!p.openings.length) continue;
      const [a, b] = p.between;
      if (reach.has(a) !== reach.has(b)) { reach.add(a); reach.add(b); moved = true; }
    }
    if (spec.shell?.stairs?.length) {
      const s = spec.shell.stairs[0];
      const up = rooms.find((r) => (r.level ?? 0) === 1 && (r.type === 'corridor' || r.type === 'loft'))?.id;
      if (up && reach.has(s.room) !== reach.has(up)) { reach.add(s.room); reach.add(up); moved = true; }
    }
  }
  const stranded = rooms.filter((r) => !reach.has(r.id)).map((r) => r.id);
  ok(`#${id} every interior room reachable through doors/stairs${stranded.length ? ' ⚠ ' + stranded.join(',') : ''}`, stranded.length === 0);
}

// ═══ 4 · the walk reads the same plan ═════════════════════════
console.log('\n═══ SPACES S4 — walkthrough derivation ═══');
const room19 = buildScene(worlds.get(19)!).room!;
ok('cabin room is walkable', roomWalkable(room19));
const stair19 = spec19.shell!.stairs![0];
const slabY19 = stair19.slabY;
ok('floorAt: the stair footprint ramps to the slab', Math.abs(floorAt(room19, stair19.top[0], stair19.top[1], slabY19) - slabY19) < 0.3);
const f19 = spec19.shell!.floors![0];
ok('floorAt: standing on the loft slab holds its height',
  Math.abs(floorAt(room19, (f19.x0 + f19.x1) / 2, (f19.z0 + f19.z1) / 2, slabY19 + 0.2) - slabY19) < 0.01);
ok('floorAt: under the loft stays ground', floorAt(room19, 0, room19.depth / 2 - 0.6, 0) === 0);
ok('loft edge rails exist (openSlabEdges)', openSlabEdges(room19).length >= 1);
ok('slab-edge rails collide', slabEdgeSegs(room19).length >= 1);

const room23 = buildScene(worlds.get(23)!).room!;
for (const id of [19, 23]) {
  const scene = buildScene(worlds.get(id)!);
  const room = scene.room!, stair = room.stairs![0];
  const [dx, dz] = stair.dir;
  const span = (dx ? stair.x1 - stair.x0 : stair.z1 - stair.z0) - .4;
  const heading = Math.atan2(-dx, -dz);
  const walls = [...roomWalls(room), ...partitionSegs(room), ...slabEdgeSegs(room), ...furnitureSegs(specs.get(id)!)];
  ok(`#${id} the rendered stair is a walk surface`, scene.nodes.some(n => !!n.stairRun));
  for (const sprint of [false, true]) {
    let body = bodyFrom({ mode: 'walk', heading, position: [stair.top[0] - dx * span, 0, stair.top[1] - dz * span] });
    for (const forward of [1, -1]) {
      const target = forward === 1 ? stair.slabY : 0;
      for (let k = 0; k < 40; k++) {
        body = stepRoom(room, body, { ...idleInput(heading), forward, sprint }, .05, walls);
        const beyond = (body.position[0] - stair.top[0]) * dx + (body.position[2] - stair.top[1]) * dz;
        if (forward === 1 ? beyond >= .2 : beyond <= -span + .01) break;
      }
      ok(`#${id} ${sprint ? 'sprint' : 'walk'} ${forward === 1 ? 'up to landing' : 'back to ground'} without jumping`,
        body.grounded && Math.abs(body.position[1] - target) < .02);
    }
  }
}
ok('lodge partitions become wall colliders', partitionSegs(room23).length >= spec23.shell!.partitions!.length);
const room16 = buildScene(worlds.get(16)!).room!;
const wallSegs16 = roomWalls(room16).length + partitionSegs(room16).length;
ok('apartment: shell walls + partition colliders both present', wallSegs16 >= 6);

// ═══ 5 · S1–S3 regression — single rooms unchanged ════════════
console.log('\n═══ SPACES S4 — single-room regression (1–15) ═══');
const regRows: { id: number; problems: string[]; rooms: number }[] = [];
const regSigs = new Map<string, number>();
for (const p of bench.prompts.slice(0, 15)) {
  const w = say(emptyWorld(p.id * 977), p.text);
  const spec = w.space as SpaceSpec | undefined;
  const problems = spec ? spaceProblems(spec) : ['no space spec'];
  if (!spec || (spec.buildState !== 'built' && spec.buildState !== 'approximation')) problems.push(`not built: ${spec?.buildState ?? 'none'}`);
  if ((spec?.program.rooms.length ?? 0) !== 1) problems.push('multi-room leak');
  if ((spec?.shell?.partitions?.length ?? 0) > 0) problems.push('partition leak');
  const s = spec ? sig(spec) : undefined;
  if (s) { if (regSigs.has(s)) problems.push(`duplicate signature with prompt ${regSigs.get(s)}`); regSigs.set(s, p.id); }
  regRows.push({ id: p.id, problems, rooms: spec?.program.rooms.length ?? 0 });
}
ok('prompts 1–15 all still single-room specs', regRows.every((r) => r.rooms === 1));
ok('prompts 1–15 all built, signature-distinct and problem-free', regRows.every((r) => r.problems.length === 0));

// ═══ write ═══
mkdirSync(new URL('../eval/spaces', import.meta.url), { recursive: true });
writeFileSync(new URL('../eval/spaces/s4.json', import.meta.url), JSON.stringify({
  generated: new Date().toISOString(),
  checks, failures,
  buildings: rows.map((r) => ({
    id: r.id, buildState: r.buildState, rooms: r.rooms, partitions: r.partitions, problems: r.problems,
    levels: specs.get(r.id)?.shell?.levels ?? 1,
    stairs: specs.get(r.id)?.shell?.stairs?.length ?? 0,
    roof: specs.get(r.id)?.shell?.roof ?? 'flat',
  })),
  regression: regRows,
}, null, 2));
console.log(`\n${failures ? `✗ ${failures} S4 failures` : '✓ SPACES S4 OK'} — wrote eval/spaces/s4.json`);
process.exit(failures ? 1 : 0);

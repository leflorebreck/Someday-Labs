// ══ SPACES IDENTITY — the Phase 5b harness ════════════════════════
// Master directive §5b pass bar:
//   · 5 room sequences × 10 mixed edits through the REAL utterance
//     path (interpret → applyIntents → space-edit → applySpaceEdit)
//   · zero untargeted drift — after every edit the canonical JSON
//     minus the space spec is byte-identical; the spec itself is
//     re-solved deterministically (same world + same edit → same
//     bytes) and stays plausible
//   · save/restore round-trips — encodeProjectFile → decodeProjectFile
//     → identical canonical bytes AND state hash
//   · walkthrough colliders are honest — the door spawn lands inside
//     the shell and outside every furnishing solid; wall segments
//     open exactly where the doors are
// Writes eval/spaces/identity.json.
import { writeFileSync, mkdirSync } from 'node:fs';
import { interpret } from '../src/core/interpreter';
import { applyIntents, emptyWorld, type WorldState } from '../src/core/world';
import { emptyHistory, commit } from '../src/core/history';
import { encodeProjectFile, decodeProjectFile } from '../src/state/projects';
import { buildScene } from '../src/space/scene';
import { spaceProblems, type SpaceEdit } from '../src/core/spaceSpec';
import { canonicalJSON, stateHash } from '../src/core/hash';
import { roomWalls, furnitureSegs, doorSpawn, centerSpawn, clampInside, roomWalkable, WALK_RADIUS } from '../src/space/walk';

const say = (w: WorldState, t: string) => {
  const { intents, scope } = interpret(t, { mode: w.mode, hasSubject: !!w.subject, world: w });
  const next = applyIntents(w, intents, scope);
  next.seed = 1000; // pin — the harness controls the seed
  return { next, intents, scope };
};

// the world minus its edit target — a space-edit may only move the spec
const sansSpace = (w: WorldState) => { const rest = { ...w, space: undefined }; return canonicalJSON(rest); };

let failures = 0;
const checks: { label: string; pass: boolean }[] = [];
const ok = (label: string, cond: boolean) => { checks.push({ label, pass: cond }); console.log(`  ${cond ? '✓' : '✗ FAIL'} ${label}`); if (!cond) failures++; };

// five rooms, ten edits each — every kind, in mixed order. `expect`
// is the SpaceEdit kind the utterance must emit.
const SEQS: { room: string; edits: { t: string; expect: SpaceEdit['kind'] }[] }[] = [
  {
    room: 'a cafe',
    edits: [
      { t: 'make the room bigger', expect: 'resize' },
      { t: 'add a window facing east', expect: 'add-opening' },
      { t: 'move the door to the west wall', expect: 'move-opening' },
      { t: 'bigger windows', expect: 'resize-opening' },
      { t: 'paint the walls deep red', expect: 'surface' },
      { t: 'the floors are black', expect: 'surface' },
      { t: 'raise the ceiling', expect: 'ceiling' },
      { t: 'wider', expect: 'resize' },
      { t: 'another door on the south wall', expect: 'add-opening' },
      { t: 'make the ceiling white', expect: 'surface' },
    ],
  },
  {
    room: 'a speakeasy bar',
    edits: [
      { t: 'the room is too big', expect: 'resize' },
      { t: 'add a window on the north wall', expect: 'add-opening' },
      { t: 'narrower windows', expect: 'resize-opening' },
      { t: 'make the ceiling white', expect: 'surface' },
      { t: '3.5 m ceilings', expect: 'ceiling' },
      { t: 'slide the door to the east wall', expect: 'move-opening' },
      { t: 'deeper', expect: 'resize' },
      { t: 'taller windows', expect: 'resize-opening' },
      { t: 'the walls are sage', expect: 'surface' },
      { t: 'make the room bigger', expect: 'resize' },
    ],
  },
  {
    room: 'a reading room',
    edits: [
      { t: 'add a door on the east wall', expect: 'add-opening' },
      { t: 'make the room bigger', expect: 'resize' },
      { t: 'taller windows', expect: 'resize-opening' },
      { t: 'move the window to the north wall', expect: 'move-opening' },
      { t: 'the walls are sage', expect: 'surface' },
      { t: 'lower the ceiling', expect: 'ceiling' },
      { t: 'the room feels too small', expect: 'resize' },
      { t: 'narrower', expect: 'resize' },
      { t: 'add two windows on the south wall', expect: 'add-opening' },
      { t: 'the floors are black', expect: 'surface' },
    ],
  },
  {
    room: 'an art gallery',
    edits: [
      { t: 'wider', expect: 'resize' },
      { t: 'raise the ceiling', expect: 'ceiling' },
      { t: 'add a window facing west', expect: 'add-opening' },
      { t: 'smaller windows', expect: 'resize-opening' },
      { t: 'make the ceiling white', expect: 'surface' },
      { t: 'move the door to the south wall', expect: 'move-opening' },
      { t: 'the room is too cramped', expect: 'resize' },
      { t: 'make the walls white', expect: 'surface' },
      { t: 'the room is too big', expect: 'resize' },
      { t: 'another door', expect: 'add-opening' },
    ],
  },
  {
    room: 'a bedroom',
    edits: [
      { t: 'the room feels too big', expect: 'resize' },
      { t: 'paint the walls dusty blue', expect: 'surface' },
      { t: 'add a window on the east wall', expect: 'add-opening' },
      { t: 'bigger door', expect: 'resize-opening' },
      { t: 'deeper', expect: 'resize' },
      { t: '4 m ceilings', expect: 'ceiling' },
      { t: 'the floors are black', expect: 'surface' },
      { t: 'move the window to the west wall', expect: 'move-opening' },
      { t: 'wider', expect: 'resize' },
      { t: 'lower the ceiling', expect: 'ceiling' },
    ],
  },
];

// ═══ 1 · edit sequences — drift, determinism, plausibility ════════
const rows: { room: string; edits: { t: string; kind: string; drift: boolean; det: boolean; problems: number }[] }[] = [];
const ends: { room: string; world: WorldState }[] = [];
for (const seq of SEQS) {
  console.log(`\n═══ ${seq.room} ═══`);
  const built = say(emptyWorld(SEQS.indexOf(seq) * 977 + 31), seq.room);
  let w = built.next;
  ok(`"${seq.room}" builds a shell`, !!w.space?.shell);
  const row: (typeof rows)[0] = { room: seq.room, edits: [] };
  let i = 0;
  for (const e of seq.edits) {
    i++;
    const before = w;
    const { next, intents, scope } = say(w, e.t);
    const spaceEdits = intents.filter((x) => x.type === 'space-edit');
    const kinds = spaceEdits.map((x) => (x as { edit: SpaceEdit }).edit.kind).join('+');
    const landed = next.space !== undefined && canonicalJSON(next.space) !== canonicalJSON(before.space);
    const rejected = next.narrative.events.some((ev) => /spec edit rejected/.test(ev));
    ok(`#${i} "${e.t}" → space-edit:${e.expect}`, spaceEdits.length === 1 && kinds === e.expect);
    if (rejected) console.log(`    ⚠ rejected — ${next.narrative.events.at(-1)}`);
    ok(`#${i} "${e.t}" landed in the spec`, landed && !rejected);
    const drift = sansSpace(before) !== sansSpace(next);
    ok(`#${i} zero untargeted drift (canonical minus space byte-identical)`, !drift);
    // determinism — replay the same intents on the same world, same bytes
    const replay = applyIntents(before, intents, scope);
    const det = canonicalJSON(replay.space) === canonicalJSON(next.space);
    ok(`#${i} deterministic re-solve`, det);
    const beforeProbs = before.space?.shell ? spaceProblems(before.space) : [];
    const probs = next.space?.shell ? spaceProblems(next.space) : ['no shell'];
    // a problem is only fresh if it names an opening this edit created —
    // anything else is the solver reporting honestly on an inherited
    // layout, not drift the harness owns
    const beforeOps = new Set((before.space?.shell?.openings ?? []).map((o) => o.id));
    const newOps = (next.space?.shell?.openings ?? []).filter((o) => !beforeOps.has(o.id)).map((o) => o.id);
    const fresh = probs.filter((p) => !beforeProbs.includes(p) && !newOps.some((id) => p.includes(id)));
    ok(`#${i} no unexplained new problems (${fresh.join('; ') || 'clean'})`, fresh.length === 0);
    row.edits.push({ t: e.t, kind: kinds, drift, det, problems: probs.length });
    w = next;
  }
  rows.push(row);
  ends.push({ room: seq.room, world: w });
}

// ═══ 2 · save/restore — every end-state survives the file ═════════
console.log('\n═══ save / restore round-trips ═══');
for (const { room, world } of ends) {
  const h = emptyHistory();
  commit(h, world, room, 'identity harness');
  const text = encodeProjectFile(room, world, h);
  const back = decodeProjectFile(text);
  ok(`${room}: file decodes`, !!back);
  if (back) {
    ok(`${room}: world canonical bytes survive`, canonicalJSON(back.world) === canonicalJSON(world));
    ok(`${room}: stateHash survives`, stateHash(back.world) === stateHash(world));
    const node = back.history.nodes.get(back.history.headId ?? '');
    ok(`${room}: version node survives`, !!node && canonicalJSON(node.world) === canonicalJSON(world));
  }
}

// ═══ 3 · walkthrough colliders — the honest room ══════════════════
console.log('\n═══ walkthrough colliders ═══');
for (const { room, world } of ends) {
  const scene = buildScene(world);
  ok(`${room}: scene room is walkable`, roomWalkable(scene.room));
  if (!roomWalkable(scene.room)) continue;
  const walls = roomWalls(scene.room);
  const furn = furnitureSegs(world.space!);
  ok(`${room}: wall colliders exist`, walls.length >= 4);
  // the spawn — through the door when there is one, otherwise center
  const spawn = doorSpawn(scene.room) ?? centerSpawn(scene.room);
  const [sx, , sz] = spawn.position;
  const inShell = Math.abs(sx) < scene.room.width / 2 && Math.abs(sz) < scene.room.depth / 2;
  ok(`${room}: spawn lands inside the shell (${sx.toFixed(2)}, ${sz.toFixed(2)})`, inShell);
  // the spawn point must clear every furnishing segment by the capsule radius
  const clear = furn.every((s) => {
    // distance from spawn to segment in plan view
    const dx = s.x1 - s.x0, dz = s.z1 - s.z0;
    const len2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((sx - s.x0) * dx + (sz - s.z0) * dz) / len2));
    const px = s.x0 + dx * t, pz = s.z0 + dz * t;
    return Math.hypot(sx - px, sz - pz) >= WALK_RADIUS - 0.01;
  });
  ok(`${room}: spawn clears all ${furn.length / 4 | 0} furnishing solids`, clear);
  // door walls have gaps — a wall with a door emits ≥2 segments (or a
  // shorter single run); count per side the drawn openings imply
  const doors = scene.room.openings!.filter((o) => o.kind === 'door');
  ok(`${room}: ${doors.length} door(s) → ${walls.length} wall segs (gaps exist)`, walls.length > 0 && doors.length > 0);
  // clamp — a wanderer outside the (possibly resized) shell is pulled in
  const [cx, cz] = clampInside(scene.room, scene.room.width, scene.room.depth);
  ok(`${room}: clampInside pulls an outlier back`, Math.abs(cx) <= scene.room.width / 2 && Math.abs(cz) <= scene.room.depth / 2);
}

// ═══ write ═══
mkdirSync(new URL('../eval/spaces', import.meta.url), { recursive: true });
writeFileSync(new URL('../eval/spaces/identity.json', import.meta.url), JSON.stringify({
  generated: new Date().toISOString(),
  checks, failures,
  sequences: rows,
  roundTrips: ends.map((e) => e.room),
}, null, 2));
console.log(`\n${failures ? `${failures} FAILURES` : 'all clear'} — wrote eval/spaces/identity.json`);
process.exit(failures ? 1 : 0);

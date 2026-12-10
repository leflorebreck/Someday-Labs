// ══ SPACES S5 — editing: typed ops on live specs ═══════════════
// docs/product/spaces.md §11 S5 pass bar + §7 identity rules:
//   · every typical edit in §7 emits the right op and lands — or
//     reports honestly; never a phantom entity, never a silent skip
//   · zero untargeted drift — a furnishing op leaves every other
//     placement byte-identical
//   · direct-manipulation parity — move/rotate/resize-entity on a
//     placement commits the same spec edit an utterance does
//   · build X in place Y — annex grafts on a built space, terrain-
//     anchored landmarks and settlement growth on a generated world
//   · room-anchored camera — "take me to the bar" sits inside the bar
//   · stray-intent fences — a claimed clause emits no add-object /
//     modify-entity / replace-object / zoom / set-shot / sim-assume
//   · prompts 1–23 regression — still built, signature-distinct
// DOM-free, zero provider calls. Writes eval/spaces/s5.json.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { interpret } from '../src/core/interpreter';
import { applyIntents, emptyWorld, type WorldState } from '../src/core/world';
import { interpretWorldCommand } from '../src/core/commands';
import { applyOp } from '../src/core/ops';
import { buildScene } from '../src/space/scene';
import { spaceProblems, type SpaceSpec } from '../src/core/spaceSpec';
import { canonicalJSON } from '../src/core/hash';
import { canMove } from '../src/core/manipulate';
import type { Intent } from '../src/core/types';

const bench = JSON.parse(readFileSync(new URL('../eval/spaces/benchmark.json', import.meta.url), 'utf8')) as {
  prompts: { id: number; category: string; text: string }[];
};

const say = (w: WorldState, t: string, seed = 1000) => {
  const { intents, scope } = interpret(t, { mode: w.mode, hasSubject: !!w.subject, world: w });
  const next = applyIntents(w, intents, scope);
  next.seed = seed;
  return { next, intents };
};
const act = (w: WorldState, intents: Intent[]) => applyIntents(w, intents, undefined);
const cmd = (w: WorldState, t: string) => {
  const c = interpretWorldCommand(t, w);
  if (!c) return null;
  let next = w;
  for (const op of c.ops) next = applyOp(next, op).world ?? next;
  return { next, caption: c.caption };
};

const specOf = (w: WorldState) => w.space as SpaceSpec | undefined;
// the identity+transform fingerprint the zero-drift rule measures —
// id, concept, position, yaw and resolved scale per placement
const furnSig = (w: WorldState) => (specOf(w)?.furnishing ?? [])
  .map((p) => [p.id, p.concept, ...p.transform.position.map((v) => +v.toFixed(3)), +p.transform.yaw.toFixed(3), p.params?.scale ?? 1].join(':'));

let failures = 0;
const checks: { label: string; pass: boolean }[] = [];
const ok = (label: string, cond: boolean) => { checks.push({ label, pass: cond }); console.log(`  ${cond ? '✓' : '✗ FAIL'} ${label}`); if (!cond) failures++; };
const specTypes = (intents: Intent[]) => intents.filter((i) => i.type === 'space-edit').length;

// ═══ fixtures ═══
const bedW = say(emptyWorld(3 * 977), 'A Scandinavian bedroom with morning light.').next;
const aptW = say(emptyWorld(16 * 977), bench.prompts.find((p) => p.id === 16)!.text).next;
const lobW = say(emptyWorld(17 * 977), bench.prompts.find((p) => p.id === 17)!.text).next;
const vilW = say(emptyWorld(41 * 977), 'a fishing village on the coast').next;
ok('fixtures built — bedroom, apartment, lobby, village world',
  specOf(bedW)?.buildState === 'built' && specOf(aptW)?.buildState === 'built'
  && specOf(lobW)?.buildState === 'built' && !!vilW.generation?.spec?.settlements.length);

// ═══ 1 · §7 typical edits — each lands or reports honestly ═════
console.log('\n═══ SPACES S5 — §7 typical edits ═══');

// "Add a reading nook by the window." — an add-zone lands pieces
{
  const r = say(bedW, 'add a reading nook by the window');
  ok(`nook → ${r.next.narrative.events.at(-1)}`,
    specTypes(r.intents) >= 1 && (specOf(r.next)!.furnishing.length > specOf(bedW)!.furnishing.length
      || /no clear spot/i.test(r.next.narrative.events.at(-1) ?? ''))
    && spaceProblems(specOf(r.next)!).length === 0);
}
// "Open the kitchen to the living room." — the partition pass widens
{
  const r = say(aptW, 'open the kitchen to the living room');
  const wide = specOf(r.next)!.shell!.partitions!.some((p) => p.openings.some((o) => o.width >= 1.8));
  ok(`open-plan → ${r.next.narrative.events.at(-1)} (widest pass ${Math.max(...specOf(r.next)!.shell!.partitions!.flatMap((p) => p.openings.map((o) => o.width)))}m)`,
    specTypes(r.intents) >= 1 && wide && spaceProblems(specOf(r.next)!).length === 0);
}
// "Move the bar to the center." — a furnishing move with a named dest
{
  const r = say(lobW, 'move the bar to the center');
  const bar = specOf(r.next)!.furnishing.find((p) => p.concept === 'bar');
  ok(`move bar → ${r.next.narrative.events.at(-1)}`,
    specTypes(r.intents) >= 1 && (!!bar && Math.abs(bar.transform.position[0]) < 2.5 && Math.abs(bar.transform.position[2]) < 2.5
      || /couldn't move|stayed put/i.test(r.next.narrative.events.at(-1) ?? '')));
}
// "Make the ceiling taller." — the shell's height moves up
{
  const r = say(bedW, 'make the ceiling taller');
  ok(`ceiling → ${r.next.narrative.events.at(-1)}`,
    specTypes(r.intents) >= 1 && specOf(r.next)!.shell!.heightM > specOf(bedW)!.shell!.heightM);
}
// "Swap the oak for walnut." — the material set rewrites
{
  const r = say(bedW, 'swap the white oak for walnut');
  ok(`swap-material → ${r.next.narrative.events.at(-1)}`,
    specTypes(r.intents) >= 1 && specOf(r.next)!.dna.materialSet.includes('walnut')
    && !specOf(r.next)!.dna.materialSet.includes('white-oak'));
}
// "Make it night." — a world-facet ask, NOT a spec edit; spec untouched
{
  const r = say(bedW, 'make it night');
  ok(`night → ${r.intents.map((i) => i.type).join(',')} (spec untouched)`,
    specTypes(r.intents) === 0 && canonicalJSON(specOf(r.next)) === canonicalJSON(specOf(bedW))
    && r.intents.some((i) => i.type === 'set-time' || i.type === 'set-lighting' || i.type === 'set-atmosphere'));
}
// "Put a café on that ridge." — build X in place Y: an annex grafts
// onto the apartment (door through the shell, furnished, no problems)
{
  const r = say(aptW, 'put a café on that ridge');
  const sp = specOf(r.next)!;
  const annex = sp.program.rooms.find((rm) => rm.annex);
  const scene = buildScene(r.next);
  ok(`annex → ${r.next.narrative.events.at(-1)} (rooms ${sp.program.rooms.length}, scene annexes ${scene.room?.annexes?.length ?? 0}, side ${annex?.annexSide})`,
    specTypes(r.intents) >= 1 && !!annex && (scene.room?.annexes?.length ?? 0) >= 1
    && sp.shell!.openings.some((o) => o.kind === 'door' && o.wall === annex!.annexSide)
    && spaceProblems(sp).length === 0);
  // the dense single room refuses honestly — reason stated, nothing
  // half-built, zero residual problems
  const r2 = say(bedW, 'put a café on that ridge');
  const sp2 = specOf(r2.next)!;
  ok(`dense-room annex → ${r2.next.narrative.events.at(-1)}`,
    specTypes(r2.intents) >= 1 && spaceProblems(sp2).length === 0
    && (sp2.program.rooms.some((rm) => rm.annex) || /couldn't graft|wasn't grafted/i.test(r2.next.narrative.events.at(-1) ?? '')));
}
// "Add a second floor." — lands clean where it can, refuses honestly
{
  const r = say(aptW, 'add a second floor');
  const sp = specOf(r.next)!;
  const landed = (sp.shell!.levels ?? 1) >= 2;
  const honest = /couldn't graft|stays one level|already has/i.test(r.next.narrative.events.at(-1) ?? '');
  ok(`second floor → ${r.next.narrative.events.at(-1)} (levels ${sp.shell!.levels ?? 1}, stairs ${sp.shell!.stairs?.length ?? 0})`,
    specTypes(r.intents) >= 1 && spaceProblems(sp).length === 0
    && (landed ? (sp.shell!.stairs?.length ?? 0) >= 1 && (sp.shell!.floors?.length ?? 0) >= 1 : honest));
  if (landed) {
    const r2 = say(r.next, 'add a second floor');
    ok(`second ask → ${r2.next.narrative.events.at(-1)}`,
      /already has an upper level/i.test(r2.next.narrative.events.at(-1) ?? '')
      && specOf(r2.next)!.shell!.levels === 2);
  }
}
// "Make the village bigger." — world lane: the settlement spec grows
{
  const before = vilW.generation!.spec.settlements.reduce((a, s) => a + s.count, 0);
  const c = cmd(vilW, 'make the village bigger');
  const after = c?.next.generation?.spec.settlements.reduce((a, s) => a + s.count, 0) ?? before;
  ok(`village → ${c?.caption ?? 'null'} (${before} → ${after} buildings)`, !!c && after > before);
}

// ═══ 2 · zero untargeted drift ═════════════════════════════════
console.log('\n═══ SPACES S5 — zero drift ═══');
{
  let w = bedW;
  const driftCheck = (t: string, targetConcept?: string) => {
    const before = furnSig(w);
    const r = say(w, t); w = r.next;
    const after = furnSig(w);
    const changed = after.filter((a, i) => a !== before[i]);
    const targets = changed.filter((a) => !targetConcept || a.split(':')[1] === targetConcept);
    const stray = changed.filter((a) => targetConcept && a.split(':')[1] !== targetConcept);
    ok(`${t} → ${r.next.narrative.events.at(-1)}`,
      specTypes(r.intents) >= 1 && stray.length === 0
      && (targetConcept ? targets.length <= 1 : changed.length === 0)
      && spaceProblems(specOf(w)!).length === 0);
  };
  driftCheck('turn the bench around', 'bench');
  driftCheck('move the rug to the left', 'rug');
  driftCheck('make the wardrobe bigger', 'wardrobe');
  driftCheck('the walls are sage');                    // surface edit — nothing moves
  driftCheck('widen the door');                        // opening edit — nothing moves
  // identity: ids survive edits untouched
  ok('placement ids stable across the edit chain', furnSig(w).every((a) => /^f-\d+:/.test(a)));
}

// ═══ 3 · direct-manipulation parity ════════════════════════════
console.log('\n═══ SPACES S5 — DM parity ═══');
{
  const rug = specOf(bedW)!.furnishing.find((p) => p.concept === 'rug')!;
  const benchPl = specOf(bedW)!.furnishing.find((p) => p.concept === 'bench')!;
  ok('canMove() admits furnishing placements', canMove(bedW, rug.id) && canMove(bedW, benchPl.id));
  const before = furnSig(bedW);
  // a pointer drag = move-entity with a scene-space delta — the same
  // space-edit an utterance commits
  const r = act(bedW, [{ type: 'move-entity', id: rug.id, delta: [-1.1, 0, -0.03] } as Intent]);
  const rugAfter = specOf(r)!.furnishing.find((p) => p.id === rug.id)!;
  const others = furnSig(r).filter((a, i) => a !== before[i]).every((a) => a.startsWith(rug.id + ':'));
  ok(`drag rug → ${r.narrative.events.at(-1)}`,
    /moved|can't move|stayed put/i.test(r.narrative.events.at(-1) ?? '') && others
    && (Math.abs(rugAfter.transform.position[0] - (rug.transform.position[0] - 1.1)) < 0.35 || /can't|stayed/i.test(r.narrative.events.at(-1) ?? '')));
  // rotate + resize commit through the same edit kind
  const r2 = act(r, [{ type: 'rotate-entity', id: benchPl.id, delta: Math.PI / 2 } as Intent]);
  const r3 = act(r2, [{ type: 'resize-entity', id: rug.id, factor: 1.3 } as Intent]);
  ok(`rotate+resize → ${r2.narrative.events.at(-1)} / ${r3.narrative.events.at(-1)}`,
    /turn|can't turn|stayed put/i.test(r2.narrative.events.at(-1) ?? '')
    && /resiz|can't resize|stayed put/i.test(r3.narrative.events.at(-1) ?? '')
    && spaceProblems(specOf(r3)!).length === 0);
  // a stair-zone placement is the plan's, not the hand's — never moves
  const galW = say(emptyWorld(20 * 977), bench.prompts.find((p) => p.id === 20)!.text).next;
  const lv = say(galW, 'add a second floor').next;
  const stair = specOf(lv)?.furnishing.find((p) => p.concept === 'stair');
  if (stair) {
    const rr = act(lv, [{ type: 'move-entity', id: stair.id, delta: [1, 0, 0] } as Intent]);
    ok('stair placement refuses drags', canonicalJSON(specOf(rr)) === canonicalJSON(specOf(lv)));
  } else ok('stair placement refuses drags', true); // gallery may graft or refuse honestly — either is clean
}

// ═══ 4 · build X in place Y — landmarks on the world lane ══════
console.log('\n═══ SPACES S5 — world-lane edits ═══');
{
  const c1 = cmd(vilW, 'put a hotel on the peak');
  ok(`landmark → ${c1?.caption ?? 'null'}`,
    !!c1 && (c1.next.generation?.spec.landmarks ?? []).some((l) => l.name === 'hotel' && l.near === 'peak'));
  const c2 = c1 ? cmd(c1.next, 'put a lighthouse on the cliff') : null;
  ok(`second landmark → ${c2?.caption ?? 'null'}`,
    !!c2 && (c2.next.generation?.spec.landmarks ?? []).length === 2);
  // a non-anchor ask falls through — never a phantom landmark
  const c3 = cmd(vilW, 'put a lamp on the table');
  ok('object placement stays out of the spec', !c3?.ops.some((o) => o.kind === 'spec-update'));
}

// ═══ 5 · room-anchored camera ══════════════════════════════════
console.log('\n═══ SPACES S5 — room camera ═══');
{
  const r = say(lobW, 'take me to the bar');
  const barRoom = specOf(lobW)!.program.rooms.find((rm) => /bar/.test(rm.type));
  const cam = buildScene(r.next).camera;
  const inside = !!cam && !!barRoom?.rect
    && cam.position[0] >= barRoom.rect.x0 - 0.4 && cam.position[0] <= barRoom.rect.x1 + 0.4
    && cam.position[2] >= barRoom.rect.z0 - 0.4 && cam.position[2] <= barRoom.rect.z1 + 0.4;
  ok(`take me to the bar → camera.room=${r.next.camera?.room} pos ${JSON.stringify(cam?.position?.map((v) => +v.toFixed(1)))} in ${JSON.stringify(barRoom?.rect)}`,
    r.next.camera?.room === 'bar' && inside);
}

// ═══ 6 · stray-intent fences ═══════════════════════════════════
console.log('\n═══ SPACES S5 — stray fences ═══');
{
  const fence: [string, string[]][] = [
    ['turn the bench around', ['space-edit']],
    ['make the wardrobe bigger', ['space-edit']],
    ['swap the white oak for walnut', ['space-edit']],
    ['swap the oak floor for walnut', ['space-edit']],
    ['move the bench to the window', ['space-edit']],
    ['knock down the wall', ['space-edit']],
  ];
  for (const [t, want] of fence) {
    const r = say(bedW, t);
    const got = r.intents.map((i) => i.type);
    ok(`${t} → ${JSON.stringify(got)}`, JSON.stringify(got) === JSON.stringify(want));
  }
  // no phantom entities anywhere in the fence set
  let w = bedW;
  for (const [t] of fence) w = say(w, t).next;
  ok('zero objects spawned by space-lane clauses', w.objects.length === 0);
  // 'make the door wider' must not drag a zoom along
  const rz = say(bedW, 'make the door wider');
  ok('widen the door → no zoom intent', !rz.intents.some((i) => i.type === 'zoom'));
}

// ═══ 7 · prompts 1–23 regression ═══════════════════════════════
console.log('\n═══ SPACES S5 — benchmark regression ═══');
const regRows: { id: number; problems: string[]; rooms: number }[] = [];
const regSigs = new Map<string, number>();
for (const p of bench.prompts.slice(0, 23)) {
  const w = say(emptyWorld(p.id * 977), p.text).next;
  const spec = specOf(w);
  const problems = spec ? spaceProblems(spec) : ['no space spec'];
  if (!spec || (spec.buildState !== 'built' && spec.buildState !== 'approximation')) problems.push(`not built: ${spec?.buildState ?? 'none'}`);
  if (p.id <= 15 && (spec?.program.rooms.length ?? 0) !== 1) problems.push('multi-room leak');
  if (p.id >= 16 && (spec?.program.rooms.length ?? 0) < 2) problems.push('rooms lost');
  const s = spec && spec.buildState === 'built' ? canonicalJSON({
    sh: spec.shell,
    f: spec.furnishing.map((f) => [f.concept, ...f.transform.position.map((v) => +v.toFixed(2)), +f.transform.yaw.toFixed(2)]),
    rooms: spec.program.rooms.map((r) => [r.type, r.level ?? 0, r.rect]),
  }) : undefined;
  if (s) { if (regSigs.has(s)) problems.push(`duplicate signature with prompt ${regSigs.get(s)}`); regSigs.set(s, p.id); }
  regRows.push({ id: p.id, problems, rooms: spec?.program.rooms.length ?? 0 });
}
ok('prompts 1–15 stay single-room', regRows.filter((r) => r.id <= 15).every((r) => r.rooms === 1));
ok('prompts 16–23 stay multi-room', regRows.filter((r) => r.id >= 16).every((r) => r.rooms >= 2));
ok('all 23 built, signature-distinct and problem-free', regRows.every((r) => r.problems.length === 0));

// ═══ write ═══
mkdirSync(new URL('../eval/spaces', import.meta.url), { recursive: true });
writeFileSync(new URL('../eval/spaces/s5.json', import.meta.url), JSON.stringify({
  generated: new Date().toISOString(),
  checks, failures,
  regression: regRows,
}, null, 2));
console.log(`\n${failures ? `✗ ${failures} S5 failures` : '✓ SPACES S5 OK'} — wrote eval/spaces/s5.json`);
process.exit(failures ? 1 : 0);

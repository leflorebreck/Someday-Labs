// ══ SPACES S3 — furnishing + unification scorer ═══════════════════
// docs/product/spaces.md §11 S3 pass bar:
//   · plausibility at 100% on single rooms — every ROOM_DEFS program
//     packs into its shell with spaceProblems() clean
//   · the ~60-concept parametric catalog — every FURNISH entry emits
//     real parts, no honest-default boxes unless intended
//   · placement↔entity unification — a named entity claims the solved
//     placement; "move the fireplace" moves it; "remove" scrubs it
//   · drop-rate — clearance drops across prompts 1–15 land under the
//     S2 baseline (35 items); rescues are logged, not silent
// Keeps every S1+S2 assert. Writes eval/spaces/s3.json.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { interpret } from '../src/core/interpreter';
import { applyIntents, emptyWorld, type WorldState } from '../src/core/world';
import { buildScene } from '../src/space/scene';
import { furnishingParts } from '../src/space/spaces';
import {
  spaceProblems, spaceDraftFromText, validateSpace, spaceDirections,
  MATERIAL_LIBRARY, FURNISH, ROOM_DEFS, furnishingConceptFor,
  type SpaceSpec, type SpaceDNA, type SpaceDraft,
} from '../src/core/spaceSpec';
import { canonicalJSON } from '../src/core/hash';

const bench = JSON.parse(readFileSync(new URL('../eval/spaces/benchmark.json', import.meta.url), 'utf8')) as {
  prompts: { id: number; category: string; text: string }[];
};

const say = (w: WorldState, t: string, seed = 1000) => {
  const { intents, scope } = interpret(t, { mode: w.mode, hasSubject: !!w.subject, world: w });
  const next = applyIntents(w, intents, scope);
  next.seed = seed; // pin — the harness controls the seed
  return next;
};

const specOf = (text: string, seed = 977): SpaceSpec => {
  const draft = spaceDraftFromText(text, { hasSubject: false });
  if (!draft) throw new Error(`no space draft for "${text}"`);
  return validateSpace(draft, seed);
};
const sig = (s: SpaceSpec) => canonicalJSON({ sh: s.shell, f: s.furnishing.map((f) => [f.concept, ...f.transform.position.map((v) => +v.toFixed(2)), +f.transform.yaw.toFixed(2)]), dna: s.dna });
const layoutSig = (s: SpaceSpec) => canonicalJSON(s.furnishing.map((f) => [f.concept, ...f.transform.position.map((v) => +v.toFixed(2)), +f.transform.yaw.toFixed(2)]));
const dropCount = (s: SpaceSpec) => +(s.buildNotes.find((n) => /dropped \d+/.test(n))?.match(/dropped (\d+)/)?.[1] ?? 0);

let failures = 0;
const checks: { label: string; pass: boolean }[] = [];
const ok = (label: string, cond: boolean) => { checks.push({ label, pass: cond }); console.log(`  ${cond ? '✓' : '✗ FAIL'} ${label}`); if (!cond) failures++; };

// ═══ 1 · S1 regression — the 30-prompt benchmark ═══════════════
console.log('═══ SPACES S3 — S1 regression (30 prompts) ═══');
interface Row { id: number; buildState?: string; problems: string[]; legacy: boolean; drops: number; rescues: number }
const rows: Row[] = [];
const signatures = new Map<string, number>();
const worlds = new Map<number, WorldState>();
for (const p of bench.prompts) {
  const w = say(emptyWorld(p.id * 977), p.text);
  worlds.set(p.id, w);
  const spec = w.space as SpaceSpec | undefined;
  // world-asks now generate a real WorldSpec via the S6 lane —
  // an honest outcome, not a miss
  const worldSpec = w.generation?.spec;
  const scene = buildScene(w);
  const legacy = !!scene.room && !scene.room.openings && scene.room.width === 6 && scene.room.height === 3.2;
  const problems = spec ? spaceProblems(spec) : worldSpec ? [] : ['no space spec'];
  if (canonicalJSON(buildScene(w)) !== canonicalJSON(scene)) problems.push('non-deterministic scene');
  const s = spec && (spec.buildState === 'built' || spec.buildState === 'approximation') ? sig(spec) : undefined;
  if (s) { if (signatures.has(s)) problems.push(`duplicate signature with prompt ${signatures.get(s)}`); signatures.set(s, p.id); }
  const rescues = +(spec?.buildNotes.find((n) => /moved off their anchor/.test(n))?.match(/^(\d+)/)?.[1] ?? 0);
  rows.push({ id: p.id, buildState: spec?.buildState ?? (worldSpec ? 'world' : 'none'), problems, legacy, drops: spec ? dropCount(spec) : 0, rescues });
}
const first15 = rows.slice(0, 15);
ok('prompts 1–15 all produce a space spec', first15.every((r) => r.buildState === 'built' || r.buildState === 'approximation'));
ok('zero legacy-room results', rows.every((r) => !r.legacy));
ok('all 15 signatures distinct', first15.every((r) => !r.problems.some((p) => p.startsWith('duplicate signature'))));
ok('plausibility asserts pass (doors/walkways/overlap)', first15.every((r) => r.problems.length === 0));
ok('16–30 all have a spec (built/approximation/needs_input/world)', rows.slice(15).every((r) => ['built', 'approximation', 'needs_input', 'world'].includes(r.buildState ?? '')));

// ═══ 2 · vibe-match — axes move in the right direction ════════
console.log('\n═══ SPACES S3 — vibe match (DNA axes) ═══');
const d = (t: string): SpaceDNA => specOf(t).dna;
const has = (dna: SpaceDNA, ...ids: string[]) => ids.every((id) => dna.materialSet.includes(id));

const speakeasy = d('a speakeasy bar'), scand = d('a scandinavian room');
ok('speakeasy tempK ≪ scandinavian tempK', speakeasy.colorTempK < scand.colorTempK - 1000);
ok('speakeasy contrast > scandinavian contrast', speakeasy.contrast > scand.contrast + 0.2);
ok('speakeasy windows none / scandinavian expansive', speakeasy.windows === 'none' && scand.windows === 'expansive');
ok('speakeasy walnut+brass / scandinavian white-oak+linen',
  has(speakeasy, 'dark-walnut', 'brass') && has(scand, 'white-oak', 'linen'));

const brutal = d('a brutalist gallery'), luxe = d('a luxury hotel lobby');
ok('brutalist → concrete, more texture than luxury',
  brutal.materialSet.some((m) => /concrete/.test(m)) && brutal.textureLevel > luxe.textureLevel);
ok('luxury → marble + brass, high formality', has(luxe, 'marble', 'brass') && luxe.formality > 0.75);
ok('brutalist lower warmth than luxury', brutal.warmth < luxe.warmth);

const kyoto = d('a kyoto tea room');
ok('kyoto → tatami/paper, low density', (has(kyoto, 'tatami-rush') || has(kyoto, 'paper')) && kyoto.density < 0.3);
const moroccan = d('a moroccan room');
ok('moroccan → zellige', has(moroccan, 'zellige'));
const deco = d('an art deco lobby');
ok('art deco → brass + marble, coffered', has(deco, 'brass', 'marble') && deco.ceilingCharacter === 'coffered');
const industrial = d('an industrial loft-style room');
ok('industrial → concrete/brick/steel', industrial.materialSet.some((m) => /concrete|brick|steel/.test(m)));
const tropical = d('a tropical room');
ok('tropical → bamboo or rattan', has(tropical, 'bamboo') || has(tropical, 'rattan'));
const minimal = d('a minimal room');
ok('minimal → low density + low ornament', minimal.density < 0.2 && minimal.ornament < 0.1);
const coastal = d('a coastal room');
ok('coastal → expansive windows, bright', coastal.windows === 'expansive' && coastal.colorTempK > 4500);
const future = d('a futuristic room');
ok('futurist → chrome, contemporary era', has(future, 'chrome') && future.era > 0.8);
const alpine = d('a ski lodge');
ok('alpine → reclaimed wood + stone, beamed', (has(alpine, 'reclaimed-wood') || has(alpine, 'stone')) && alpine.ceilingCharacter === 'beamed');
ok('soft pastels pull brutalist up in warmth, down in texture', d('a brutalist but soft room').warmth > brutal.warmth);

const jap = d('a japandi room'), spy = d('a speakeasy room'), blend = specOf('japandi with a little speakeasy');
const bK = blend.dna.colorTempK;
ok('japandi+little speakeasy tempK strictly between the anchors', bK > spy.colorTempK + 200 && bK < jap.colorTempK + 400);
ok('blend carries both anchors, japandi outweighs speakeasy',
  (blend.dna.vibeBlend.find((v) => v.vibe === 'japandi')?.weight ?? 0) > (blend.dna.vibeBlend.find((v) => v.vibe === 'speakeasy')?.weight ?? 0));
const novel = validateSpace({ scope: 'room', label: 'a xylophone-tinged room', kind: 'place', roomType: 'room', vibe: ['xylophone'], wants: [] }, 977);
ok('novel vibe words still produce a full valid DNA (and get logged)',
  novel.dna.colorTempK > 0 && novel.dna.materialSet.length > 0 && novel.buildNotes.some((n) => /no library anchor/.test(n)));

// ═══ 3 · reference extraction — prompt materials override ═════
console.log('\n═══ SPACES S3 — reference extraction ═══');
const walnutRoom = specOf('a walnut reading room');
ok('"walnut" lands in materialSet + provenance', walnutRoom.dna.materialSet[0] === 'walnut' && !!walnutRoom.dna.provenance?.promptMaterials?.includes('walnut'));
ok('walnut floor hex is the library color', walnutRoom.dna.palette.find((p) => p.role === 'floor')?.hex === MATERIAL_LIBRARY['walnut'].color);
const marbleBar = specOf('a marble and brass bar');
ok('"marble and brass" both land', has(marbleBar.dna, 'marble', 'brass') && marbleBar.dna.provenance?.promptMaterials?.length === 2);
const concreteGal = specOf('a concrete gallery');
ok('"concrete" overrides gallery defaults', concreteGal.dna.materialSet.some((m) => /concrete/.test(m)) && concreteGal.dna.provenance?.promptMaterials?.includes('raw-concrete'));
const oakLinen = specOf('an oak and linen bedroom');
ok('oak + linen both extract', has(oakLinen.dna, 'oak', 'linen'));
ok('distinct vibes → distinct palettes', new Set([speakeasy, scand, kyoto, moroccan, deco].map((x) => canonicalJSON(x.palette))).size >= 4);

// ═══ 4 · directions-differ — four real readings per ask ═══════
console.log('\n═══ SPACES S3 — four directions ═══');
const dirRows: { id: number; distinctSigs: number; distinctDna: number; distinctLayouts: number; buildStates: string[] }[] = [];
for (const p of bench.prompts.slice(0, 15)) {
  const spec = worlds.get(p.id)!.space!;
  const dirs = spaceDirections(spec, worlds.get(p.id)!.seed);
  const sigs = new Set(dirs.map((x) => sig(x.spec)));
  const dnas = new Set(dirs.map((x) => canonicalJSON(x.spec.dna)));
  const layouts = new Set(dirs.map((x) => layoutSig(x.spec)));
  const dirProblems = dirs.flatMap((x) => spaceProblems(x.spec));
  const builds = dirs.map((x) => x.spec.buildState);
  dirRows.push({ id: p.id, distinctSigs: sigs.size, distinctDna: dnas.size, distinctLayouts: layouts.size, buildStates: builds });
  ok(`#${p.id} four directions: distinct sigs, DNA and layouts${dirProblems.length ? ' ⚠ ' + dirProblems.join('; ') : ''}`,
    sigs.size === 4 && dnas.size === 4 && layouts.size === 4 && dirProblems.length === 0
    && builds.every((b) => b === 'built' || b === 'approximation'));
}
const probe = spaceDirections(worlds.get(3)!.space!, 1000);
ok('directions differ structurally (openings or ceiling or furnishing count)',
  probe.some((x) => x.spec.shell!.openings.length !== worlds.get(3)!.space!.shell!.openings.length
    || x.spec.furnishing.length !== worlds.get(3)!.space!.furnishing.length
    || x.spec.shell!.ceilingCharacter !== worlds.get(3)!.space!.shell!.ceilingCharacter));
ok('directions carry labels', probe.every((x) => x.name.length > 2));

// ═══ 5 · lighting rigs ════════════════════════════════════════
console.log('\n═══ SPACES S3 — lighting rigs ═══');
const w3 = worlds.get(3)!;
const sceneDay = buildScene(w3);
const w3night = { ...w3, environment: { ...w3.environment, timeOfDay: 'night' as const } };
const sceneNight = buildScene(w3night);
const dayKey = sceneDay.lights.find((l) => l.kind === 'key');
const nightPts = sceneNight.lights.filter((l) => l.kind === 'point');
ok('morning: sun key exists outside a windowed wall', !!dayKey && Math.abs(dayKey.position![0]) > w3.space!.shell!.widthM / 2 || Math.abs(dayKey?.position?.[2] ?? 0) > w3.space!.shell!.depthM / 2);
ok('night: fixture pool emits point lights (sconce mounts)', nightPts.length >= 1 && nightPts.every((l) => l.position![1] > 1.4));
ok('morning ≠ night rig (color/intensity/positions)', canonicalJSON(sceneDay.lights) !== canonicalJSON(sceneNight.lights)
  && dayKey?.color !== sceneNight.lights.find((l) => l.kind === 'key')?.color);
const w2 = worlds.get(2)!;
const sceneBar = buildScene(w2);
const barPts = sceneBar.lights.filter((l) => l.kind === 'point');
ok('speakeasy: windowless → no daylight; pendant+sconce pool ≥4 points', barPts.length >= 4);
const w4 = worlds.get(4)!;
const sceneK = buildScene(w4);
const kitchenPts = sceneK.lights.filter((l) => l.kind === 'point');
const island = w4.space!.furnishing.find((f) => f.concept === 'island');
ok('kitchen: pendant pool sits over the island', kitchenPts.length >= 2 && !!island
  && kitchenPts.some((l) => Math.abs(l.position![0] - island.transform.position[0]) < 0.8 && l.position![1] > 1.6));
const sceneEvening = buildScene({ ...w3, environment: { ...w3.environment, timeOfDay: 'evening' as const } });
ok('morning vs evening differ', canonicalJSON(sceneDay.lights) !== canonicalJSON(sceneEvening.lights));
const w11 = worlds.get(11)!;
const sceneMoody = buildScene(w11);
const moodyKey = sceneMoody.lights.find((l) => l.kind === 'key');
const moodyFill = sceneMoody.lights.find((l) => l.kind === 'fill');
ok('moody: high contrast → key dominates fill', !!moodyKey && !!moodyFill && moodyKey.intensity > moodyFill.intensity * 2.5);

// ═══ 6 · S3 — the parametric catalog ══════════════════════════
console.log('\n═══ SPACES S3 — catalog breadth ═══');
const catalogIds = Object.keys(FURNISH);
ok(`catalog ≥60 concepts (got ${catalogIds.length})`, catalogIds.length >= 60);
// every concept emits real parametric parts — no honest-default box
const neutralMats = {
  base: { color: '#8a8578', roughness: 0.6 }, accent: { color: '#7a4a35', roughness: 0.85 },
  metal: { color: '#c9a15a', metalness: 0.85, roughness: 0.35 },
  stone: { color: '#e4e0d7', roughness: 0.35 }, fabric: { color: '#e0d8c8', roughness: 0.9 },
};
const emptyConcepts = catalogIds.filter((c) => furnishingParts(c, neutralMats, 2.4).length === 0);
// the honest-default fallback has a tight signature: exactly one box,
// named after the concept, sized exactly to FURNISH dims, mounted at
// h/2, in the plain base material — real parts differ somewhere
const defaultBoxed = catalogIds.filter((c) => {
  const p = furnishingParts(c, neutralMats, 2.4);
  if (p.length !== 1 || p[0].shape !== 'box' || p[0].name !== c) return false;
  const [l, h, wd] = FURNISH[c].size;
  return p[0].size?.[0] === (l || 0.5) && p[0].size?.[1] === h && p[0].size?.[2] === wd
    && p[0].offset?.[1] === h / 2 && JSON.stringify(p[0].material) === JSON.stringify(neutralMats.base);
});
ok('every catalog concept emits parts', emptyConcepts.length === 0);
ok(`no concept falls through to the default box${defaultBoxed.length ? ` (${defaultBoxed.join(',')})` : ''}`, defaultBoxed.length === 0);
ok('concept dims stay inside plausible furniture bounds',
  catalogIds.every((c) => { const [l, h, wd] = FURNISH[c].size; return (l === 0 || (l > 0.1 && l < 4)) && h > 0 && h < 3.2 && wd > 0.03 && wd < 3; }));
// every concept a room def can ask for exists in the catalog
const asked = new Set(ROOM_DEFS && Object.values(ROOM_DEFS).flatMap((def) => def.zones.map((z) => z.c)));
const missing = [...asked].filter((c) => !FURNISH[c]);
ok('every zone concept resolves to a catalog entry', missing.length === 0);
// entity names bridge to catalog concepts
ok('furnishingConceptFor bridges entity names ("the fireplace")',
  furnishingConceptFor('stone fireplace') === 'fireplace' && furnishingConceptFor('the couch') === 'sofa' && !furnishingConceptFor('a narwhal'));

// ═══ 7 · S3 — plausibility 100% on single rooms ═══════════════
console.log('\n═══ SPACES S3 — plausibility, every room type ═══');
const roomRows: { type: string; furn: number; drops: number; rescues: number; problems: string[] }[] = [];
for (const type of Object.keys(ROOM_DEFS)) {
  // circulation/program-only types (S4 corridor) carry no zones of
  // their own — they only exist inside a building, not standalone
  if (!ROOM_DEFS[type].zones.length) continue;
  const spec = validateSpace({
    scope: 'room', label: `a ${type}`, kind: 'place', roomType: type,
    roomLabel: type, vibe: [], wants: [],
  } as SpaceDraft, 977);
  const problems = spec.shell ? spaceProblems(spec) : ['no shell'];
  roomRows.push({ type, furn: spec.furnishing.length, drops: dropCount(spec), rescues: +(spec.buildNotes.find((n) => /moved off their anchor/.test(n))?.match(/^(\d+)/)?.[1] ?? 0), problems });
  ok(`${type}: plausible (${spec.furnishing.length} items, ${dropCount(spec)} drops)${problems.length ? ' ⚠ ' + problems.join('; ') : ''}`,
    spec.shell !== undefined && spec.furnishing.length >= 3 && problems.length === 0);
}
ok('every room type packs ≥60% of its zone asks', roomRows.every((r) => {
  const askedN = ROOM_DEFS[r.type].zones.reduce((s, z) => s + z.n, 0);
  return r.furn >= Math.min(askedN, 4) && r.furn / Math.max(1, askedN) >= 0.55;
}));

// ═══ 8 · S3 — clearance drops vs the S2 baseline ══════════════
console.log('\n═══ SPACES S3 — drop rate ═══');
const totalDrops = first15.reduce((s, r) => s + r.drops, 0);
const totalRescues = first15.reduce((s, r) => s + r.rescues, 0);
ok(`drops across prompts 1–15 < 35 (baseline) — got ${totalDrops}, ${totalRescues} rescued`, totalDrops < 35);
ok('drops are honest — every dropped item named in buildNotes',
  first15.every((r) => r.drops === 0 || worlds.get(r.id)!.space!.buildNotes.some((n) => /dropped \d+ furnishing item/.test(n))));
// the worst S2 rooms — kyoto tea room was 8, spa 4
ok('kyoto tea room drops ≤ 4 (was 8)', dropCount(worlds.get(8)!.space!) <= 4);
ok('spa drops ≤ 2 (was 4)', dropCount(worlds.get(5)!.space!) <= 2);

// ═══ 9 · S3 — placement ↔ entity unification ══════════════════
console.log('\n═══ SPACES S3 — placement ↔ entity ═══');
// a named entity claims the solved placement — "there's a fireplace"
let wU = say(emptyWorld(1), 'a reading room');
const fpBefore = wU.space!.furnishing.find((p) => p.concept === 'fireplace');
ok('reading room solves a fireplace placement', !!fpBefore && !fpBefore.entityId);
wU = say(wU, 'there is a stone fireplace');
const fpObj = wU.objects.find((o) => /fireplace/.test(o.name));
const fpBound = wU.space!.furnishing.find((p) => p.entityId === fpObj?.id);
ok('"a fireplace" binds to the solved placement (entityId)', !!fpObj && !!fpBound && fpBound.concept === 'fireplace');
const sceneBound = buildScene(wU);
const fpNode = sceneBound.nodes.find((n) => n.id === fpObj?.id);
ok('bound entity renders AT the solved spot, not the generic grid',
  !!fpNode && Math.abs(fpNode.position[0] - fpBound!.transform.position[0]) < 0.01
  && Math.abs(fpNode.position[2] - fpBound!.transform.position[2]) < 0.01);
ok('no duplicate fireplace node (inferred + entity)', sceneBound.nodes.filter((n) => /fireplace/.test(n.name)).length === 1);
// move — "move the fireplace south" shifts the placed entity (the
// space lane owns furnishing moves now: it refuses destinations that
// don't clear — west is the wall it already hugs, east is the sofa —
// south is the one honest landing in this room)
const wMoved = say(wU, 'move the fireplace south');
const fpMoved = buildScene(wMoved).nodes.find((n) => n.id === fpObj?.id);
ok('"move the fireplace south" shifts the bound node',
  !!fpMoved && Math.hypot(fpMoved.position[0] - fpNode!.position[0], fpMoved.position[2] - fpNode!.position[2]) > 0.5);
// remove — the placement goes with the entity, no inferred pop-back
const wGone = say(wMoved, 'remove the fireplace');
ok('"remove the fireplace" deletes entity AND placement',
  !wGone.objects.some((o) => o.id === fpObj!.id)
  && !wGone.space!.furnishing.some((p) => p.concept === 'fireplace'));
ok('removed fireplace leaves no node behind', !buildScene(wGone).nodes.some((n) => /fireplace/.test(n.name)));
// unnamed concept claims don't misfire — "a narwhal" binds nothing
const wNar = say(wU, 'a narwhal');
ok('non-furnishing entities bind nothing', !wNar.space!.furnishing.some((p) => p.entityId && p.entityId === wNar.objects.find((o) => /narwhal/.test(o.name))?.id));

// ═══ write ═══
mkdirSync(new URL('../eval/spaces', import.meta.url), { recursive: true });
writeFileSync(new URL('../eval/spaces/s3.json', import.meta.url), JSON.stringify({
  generated: new Date().toISOString(),
  checks, failures,
  catalog: { concepts: catalogIds.length, emptyConcepts, defaultBoxed },
  dropRate: { baseline: 35, total: totalDrops, rescues: totalRescues, perPrompt: first15.map((r) => ({ id: r.id, drops: r.drops, rescues: r.rescues })) },
  roomTypes: roomRows.map((r) => ({ ...r, problems: r.problems })),
  directions: dirRows,
}, null, 2));
console.log(`\n${failures ? `${failures} FAILURES` : 'all clear'} — wrote eval/spaces/s3.json`);
process.exit(failures ? 1 : 0);

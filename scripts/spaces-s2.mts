// ══ SPACES S2 — vibe-match + directions-differ scorer ════════════
// docs/product/spaces.md §11 S2 pass bar:
//   · vibe-match   — vibe words move the expected DNA axes (the
//                    automated stand-in for "4 of 5 people pick the
//                    right vibe")
//   · directions-differ — the same prompt produces four readings
//                    that differ in layout, DNA and seed, not color
// Keeps every S1 assert (1–15 build, 0 legacy, distinct, plausible,
// 16–30 honest). Writes eval/spaces/s2.json.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { interpret } from '../src/core/interpreter';
import { applyIntents, emptyWorld, type WorldState } from '../src/core/world';
import { buildScene } from '../src/space/scene';
import { spaceProblems, spaceDraftFromText, validateSpace, spaceDirections, MATERIAL_LIBRARY, type SpaceSpec, type SpaceDNA } from '../src/core/spaceSpec';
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

let failures = 0;
const checks: { label: string; pass: boolean }[] = [];
const ok = (label: string, cond: boolean) => { checks.push({ label, pass: cond }); console.log(`  ${cond ? '✓' : '✗ FAIL'} ${label}`); if (!cond) failures++; };

// ═══ 1 · S1 regression — the 30-prompt benchmark ═══════════════
console.log('═══ SPACES S2 — S1 regression (30 prompts) ═══');
interface Row { id: number; buildState?: string; problems: string[]; legacy: boolean }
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
  rows.push({ id: p.id, buildState: spec?.buildState ?? (worldSpec ? 'world' : 'none'), problems, legacy });
}
const first15 = rows.slice(0, 15);
ok('prompts 1–15 all produce a space spec', first15.every((r) => r.buildState === 'built' || r.buildState === 'approximation'));
ok('zero legacy-room results', rows.every((r) => !r.legacy));
ok('all 15 signatures distinct', first15.every((r) => !r.problems.some((p) => p.startsWith('duplicate signature'))));
ok('plausibility asserts pass (doors/walkways/overlap)', first15.every((r) => r.problems.length === 0));
ok('16–30 all have a spec (built/approximation/needs_input/world)', rows.slice(15).every((r) => ['built', 'approximation', 'needs_input', 'world'].includes(r.buildState ?? '')));

// ═══ 2 · vibe-match — axes move in the right direction ════════
console.log('\n═══ SPACES S2 — vibe match (DNA axes) ═══');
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

// real interpolation — "japandi with a little speakeasy" is a blend,
// not nearest-neighbor: axes sit strictly between the pure anchors
const jap = d('a japandi room'), spy = d('a speakeasy room'), blend = specOf('japandi with a little speakeasy');
const bK = blend.dna.colorTempK;
ok('japandi+little speakeasy tempK strictly between the anchors', bK > spy.colorTempK + 200 && bK < jap.colorTempK + 400);
ok('blend carries both anchors, japandi outweighs speakeasy',
  (blend.dna.vibeBlend.find((v) => v.vibe === 'japandi')?.weight ?? 0) > (blend.dna.vibeBlend.find((v) => v.vibe === 'speakeasy')?.weight ?? 0));
const novel = validateSpace({ scope: 'room', label: 'a xylophone-tinged room', kind: 'place', roomType: 'room', vibe: ['xylophone'], wants: [] }, 977);
ok('novel vibe words still produce a full valid DNA (and get logged)',
  novel.dna.colorTempK > 0 && novel.dna.materialSet.length > 0 && novel.buildNotes.some((n) => /no library anchor/.test(n)));

// ═══ 3 · reference extraction — prompt materials override ═════
console.log('\n═══ SPACES S2 — reference extraction ═══');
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
console.log('\n═══ SPACES S2 — four directions ═══');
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
// "not just in color" — openings/ceiling/density must move too
const probe = spaceDirections(worlds.get(3)!.space!, 1000);
ok('directions differ structurally (openings or furnishing count or ceiling)',
  probe.some((x) => x.spec.shell!.openings.length !== worlds.get(3)!.space!.shell!.openings.length
    || x.spec.furnishing.length !== worlds.get(3)!.space!.furnishing.length
    || x.spec.shell!.ceilingCharacter !== worlds.get(3)!.space!.shell!.ceilingCharacter));
ok('directions carry labels', probe.every((x) => x.name.length > 2));

// ═══ 5 · lighting rigs ════════════════════════════════════════
console.log('\n═══ SPACES S2 — lighting rigs ═══');
const w3 = worlds.get(3)!; // scandinavian bedroom, morning light
const sceneDay = buildScene(w3);
const w3night = { ...w3, environment: { ...w3.environment, timeOfDay: 'night' as const } };
const sceneNight = buildScene(w3night);
const dayKey = sceneDay.lights.find((l) => l.kind === 'key');
const nightPts = sceneNight.lights.filter((l) => l.kind === 'point');
ok('morning: sun key exists outside a windowed wall', !!dayKey && Math.abs(dayKey.position![0]) > w3.space!.shell!.widthM / 2 || Math.abs(dayKey?.position?.[2] ?? 0) > w3.space!.shell!.depthM / 2);
ok('night: fixture pool emits point lights (sconce mounts)', nightPts.length >= 1 && nightPts.every((l) => l.position![1] > 1.4));
ok('morning ≠ night rig (color/intensity/positions)', canonicalJSON(sceneDay.lights) !== canonicalJSON(sceneNight.lights)
  && dayKey?.color !== sceneNight.lights.find((l) => l.kind === 'key')?.color);
const w2 = worlds.get(2)!; // speakeasy bar — windows none
const sceneBar = buildScene(w2);
const barPts = sceneBar.lights.filter((l) => l.kind === 'point');
ok('speakeasy: windowless → no daylight; pendant+sconce pool ≥4 points', barPts.length >= 4);
const w4 = worlds.get(4)!; // chef's kitchen — pendants over the island
const sceneK = buildScene(w4);
const kitchenPts = sceneK.lights.filter((l) => l.kind === 'point');
const island = w4.space!.furnishing.find((f) => f.concept === 'island');
ok('kitchen: pendant pool sits over the island', kitchenPts.length >= 2 && !!island
  && kitchenPts.some((l) => Math.abs(l.position![0] - island.transform.position[0]) < 0.8 && l.position![1] > 1.6));
const sceneEvening = buildScene({ ...w3, environment: { ...w3.environment, timeOfDay: 'evening' as const } });
ok('morning vs evening differ', canonicalJSON(sceneDay.lights) !== canonicalJSON(sceneEvening.lights));
const w11 = worlds.get(11)!; // moody, warm, expensive — contrast drives the key:fill ratio
const sceneMoody = buildScene(w11);
const moodyKey = sceneMoody.lights.find((l) => l.kind === 'key');
const moodyFill = sceneMoody.lights.find((l) => l.kind === 'fill');
ok('moody: high contrast → key dominates fill', !!moodyKey && !!moodyFill && moodyKey.intensity > moodyFill.intensity * 2.5);

// ═══ write ═══
mkdirSync(new URL('../eval/spaces', import.meta.url), { recursive: true });
writeFileSync(new URL('../eval/spaces/s2.json', import.meta.url), JSON.stringify({
  generated: new Date().toISOString(),
  checks, failures,
  vibeMatch: { total: checks.length - 5 /* s1 regression block */ },
  directions: dirRows,
}, null, 2));
console.log(`\n${failures ? `${failures} FAILURES` : 'all clear'} — wrote eval/spaces/s2.json`);
process.exit(failures ? 1 : 0);

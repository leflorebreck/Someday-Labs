// Master Phase 11 (Quality) — the five-scenario end-to-end pass.
//   npx tsx scripts/master11-scenarios.mts
//
// The directive's Phase-11 gate: "all bars and all five scenarios
// pass in one run." Every scenario is driven through the REAL
// utterance path, twice over:
//
//   · ENGINE — eng.type(utterance) → onUtterance → semanticInterpret
//     (rules adapter; no LLM endpoint in node) → applyWithReport →
//     history. The exact path the shell takes.
//   · PURE — interpret + applyIntents, for the deep invariants the
//     phase gates established (solver truth, walkable colliders,
//     hash-exact preservation, typed-edit stability).
//
// Scenarios (someday.md §13):
//   1 architecture/interior    — multi-room apartment + utterance edits + honest walk spawn
//   2 product vertical         — espresso machine via the idea pipeline, stable ids through edits
//   3 engineering/motion       — Scotch yoke: assembly → closed-form run → param rerun
//   4 business model           — café ledger: 3 tiers, stated override auto-reruns
//   5 cross-domain world       — mountain hotel: one coherent multi-room space + custom entities

// ── browser stubs (must precede imports) ─────────────────────
const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};
const sess = new Map<string, string>();
(globalThis as any).sessionStorage = {
  getItem: (k: string) => sess.get(k) ?? null,
  setItem: (k: string, v: string) => void sess.set(k, v),
  removeItem: (k: string) => sess.delete(k),
};
const fakeCtx = new Proxy({}, {
  get: (_t, prop) => {
    if (prop === 'createLinearGradient' || prop === 'createRadialGradient')
      return () => ({ addColorStop: () => {} });
    if (prop === 'getImageData') return () => ({ data: new Uint8ClampedArray(16) });
    return () => {};
  },
});
(globalThis as any).document = {
  createElement: () => ({
    width: 0, height: 0,
    getContext: () => fakeCtx,
    toDataURL: () => 'data:image/jpeg;base64,stub',
  }),
};
(globalThis as any).window = globalThis;
(globalThis as any).__IMAGINE_CONSTRUCT = '1';
globalThis.fetch = async () => new Response('{}', { status: 403, headers: { 'content-type': 'application/json' } });

const { interpret } = await import('../src/core/interpreter');
const { applyIntents, emptyWorld, cloneWorld } = await import('../src/core/world');
const { stateHash, canonicalJSON } = await import('../src/core/hash');
const { runScenario, activeModelId, designSignature, runStale, effectiveParams } = await import('../src/sim/run');
const { computeBusiness } = await import('../src/sim/business');
const { poseFor } = await import('../src/motion/pose');
const { createPlayback } = await import('../src/motion/playback');
const { representationChannel } = await import('../src/space/strategy');
const { buildScene } = await import('../src/space/scene');
const { spaceProblems } = await import('../src/core/spaceSpec');
const { roomWalls, furnitureSegs, doorSpawn, centerSpawn, roomWalkable, WALK_RADIUS } = await import('../src/space/walk');
const { ImagineEngine } = await import('../src/state/engine');
import type { WorldState } from '../src/core/types';

let failures = 0;
const ok = (label: string, cond: boolean, extra = '') => {
  console.log(`  ${cond ? '✓' : '✗ FAIL'} ${label}${extra ? ` — ${extra}` : ''}`);
  if (!cond) failures++;
};
const head = (t: string) => console.log(`\n═══ ${t} ═══`);
const approx = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));

const CONTROLISH = new Set(['world-variant', 'play-list', 'alternate', 'choose', 'combine', 'compare']);
const say = (w: WorldState, t: string) => {
  const r = interpret(t, { mode: w.mode ?? 'idea', hasSubject: !!w.subject, world: w });
  return { intents: r.intents, scope: r.scope, world: applyIntents(cloneWorld(w), r.intents.filter((i) => !CONTROLISH.has(i.type))) };
};

/** a fresh engine + live snapshot — the real bus, not the reducer */
const newEngine = async () => {
  store.clear();
  const eng = new ImagineEngine();
  eng.startFresh();
  let snap: any = null;
  eng.subscribe((s) => { snap = s; });
  await tick(50);
  return { eng, world: () => snap.world as WorldState };
};

/** honest walkthrough proof — the same assertions spaces-identity makes */
const walkCheck = (label: string, w: WorldState) => {
  const scene = buildScene(w);
  ok(`${label}: scene room is walkable`, roomWalkable(scene.room));
  if (!roomWalkable(scene.room)) return;
  const walls = roomWalls(scene.room);
  const furn = furnitureSegs(w.space!);
  ok(`${label}: wall colliders exist`, walls.length >= 4);
  const spawn = doorSpawn(scene.room) ?? centerSpawn(scene.room);
  const [sx, , sz] = spawn.position;
  ok(`${label}: spawn lands inside the shell`, Math.abs(sx) < scene.room.width / 2 && Math.abs(sz) < scene.room.depth / 2,
    `(${sx.toFixed(2)}, ${sz.toFixed(2)})`);
  ok(`${label}: spawn clears all ${furn.length / 4 | 0} furnishing solids`, furn.every((s) => {
    const dx = s.x1 - s.x0, dz = s.z1 - s.z0;
    const len2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((sx - s.x0) * dx + (sz - s.z0) * dz) / len2));
    return Math.hypot(sx - (s.x0 + dx * t), sz - (s.z0 + dz * t)) >= WALK_RADIUS - 0.01;
  }));
};

// ═══════════════════════════════════════════════════════════
head('SCENARIO 1 — architecture/interior: the apartment');
// ═══════════════════════════════════════════════════════════
{
  const { eng, world } = await newEngine();
  eng.type('a two-bedroom apartment with an open kitchen');
  await tick(1200);
  const w = world();
  ok('engine: the apartment lands as ONE built space', !!w.space?.shell && w.space.buildState === 'built',
    `buildState=${w.space?.buildState}`);
  const rooms = w.space?.program?.rooms ?? [];
  ok('engine: ≥4 rooms (2 bed + kitchen + living + bath)', rooms.length >= 4, rooms.map((r) => r.label ?? r.type).join('|'));
  ok('engine: two bedrooms', rooms.filter((r) => /bed/i.test(r.type + (r.label ?? ''))).length >= 2);
  ok('engine: kitchen present', rooms.some((r) => /kitchen/i.test(r.type + (r.label ?? ''))));
  ok('engine: no spec problems', spaceProblems(w.space!).length === 0, spaceProblems(w.space!).join(';'));
  eng.dispose();

  // pure path — utterance edits move ONLY the spec, walkthrough stays honest
  let pw = say(emptyWorld(21), 'a two-bedroom apartment with an open kitchen').world;
  const sansSpace = (x: WorldState) => canonicalJSON({ ...x, space: undefined });
  const rest0 = sansSpace(pw);
  const spec0 = canonicalJSON(pw.space);
  pw = say(pw, 'add a window facing east').world;
  ok('pure: "add a window facing east" moves the spec', canonicalJSON(pw.space) !== spec0);
  ok('pure: the edit touches ONLY the spec — zero untargeted drift', sansSpace(pw) === rest0);
  pw = say(pw, 'paint the walls deep red').world;
  ok('pure: surface edit lands, still spec-scoped', canonicalJSON(pw.space) !== spec0 && sansSpace(pw) === rest0);
  walkCheck('apartment', pw);
}

// ═══════════════════════════════════════════════════════════
head('SCENARIO 2 — product vertical: the espresso machine');
// ═══════════════════════════════════════════════════════════
{
  const { eng, world } = await newEngine();
  eng.type('imagine an espresso machine');
  await tick(1400);
  let w = world();
  ok('engine: the idea pipeline claims it', !!w.idea, w.idea ? `idea=${w.idea.ideaId}` : 'no pointer');
  ok('engine: compiled objects carry stable idea- ids', w.objects.length > 0 && w.objects.every((o) => /^idea-/.test(o.id)),
    `${w.objects.length} objects`);
  const ids0 = w.objects.map((o) => o.id).join(',');
  eng.type('make it narrower');
  await tick(1400);
  w = world();
  ok('engine: typed edit keeps every object id — no regeneration', w.objects.map((o) => o.id).join(',') === ids0);
  const narrower = cloneWorld(w);
  eng.undo(); await tick(60);
  ok('engine: undo restores the pre-edit revision', stateHash(world()) !== stateHash(narrower));
  eng.redo(); await tick(60);
  ok('engine: redo returns the edit', stateHash(world()) === stateHash(narrower));
  eng.dispose();

  // pure path — the typed-edit engine itself
  const { newIdea, templateFor } = await import('../src/idea/templates');
  const { createIdea, sayIdea, headOf } = await import('../src/idea/apply');
  const { ideaToWorld } = await import('../src/idea/compile');
  const tpl = templateFor('imagine an espresso machine');
  ok('pure: espresso machine resolves a template', tpl === 'espresso_machine', String(tpl));
  const doc = createIdea(newIdea(tpl!, 'p11-esp', 'main'), 'an espresso machine');
  const w0 = ideaToWorld(headOf(doc).state, emptyWorld(1));
  ok('pure: idea compiles a spatial world', w0.objects.length >= 3, `${w0.objects.length} objects`);
  const wBefore = headOf(doc).state.params.width_mm;
  const r = sayIdea(doc, 'make it narrower');
  ok('pure: "make it narrower" lands a new revision', r.records.length === 1 && headOf(doc).state.params.width_mm < wBefore,
    `width ${wBefore} → ${headOf(doc).state.params.width_mm} (${r.readback})`);
  const w1 = ideaToWorld(headOf(doc).state, emptyWorld(1));
  ok('pure: revision compiles with the same object ids',
    w1.objects.map((o) => o.id).join(',') === w0.objects.map((o) => o.id).join(','));
}

// ═══════════════════════════════════════════════════════════
head('SCENARIO 3 — engineering/motion: rotation → linear');
// ═══════════════════════════════════════════════════════════
{
  const { eng, world } = await newEngine();
  eng.type('Create a mechanical system that converts rotational motion into linear movement');
  await tick(1400);
  const w = world();
  ok('engine: mechanism assembly lands', /mechanical system/.test(w.subject ?? '') && w.objects.length >= 15,
    `${w.objects.length} objects, subject=${w.subject}`);
  ok('engine: mechanism model owns the idea', activeModelId(w) === 'mechanism');
  ok('engine: spatial channel — an object, not an image', representationChannel(w) === 'spatial');
  eng.dispose();

  // pure path — solver truth + the immutability gate + experiment loop
  let pw = emptyWorld(6);
  pw = say(pw, 'Create a mechanical system that converts rotational motion into linear movement').world;
  const sim = runScenario(pw, [], 'baseline');
  ok('pure: run completed', sim.status === 'completed');
  const m = sim.metrics!;
  ok('pure: stroke = 2r · v = rω · a = rω²', approx(m.stroke as number, 2 * (m.crankRadius as number))
    && approx(m.vMax as number, (m.crankRadius as number) * (m.omega as number))
    && approx(m.aMax as number, (m.crankRadius as number) * (m.omega as number) ** 2));
  const h0 = stateHash(pw), v0 = pw.stateVersion, sig0 = designSignature(pw);
  const pb = createPlayback(sim.trajectory!, sim.events ?? []);
  pb.play(); pb.tick(640); pb.pause(); pb.seek(1.37);
  ok('pure: pose + clock sampling is a pure read', approx(pb.time, 1.37) && !!poseFor(pw, sim, 0.5));
  ok('pure: stateHash / stateVersion / signature untouched', stateHash(pw) === h0 && pw.stateVersion === v0 && designSignature(pw) === sig0);

  const runs0 = pw.simulations?.length ?? 0;
  pw = say(pw, 'watch it run').world;
  ok('pure: "watch it run" files the baseline run', (pw.simulations?.length ?? 0) === runs0 + 1);
  const base = pw.simulations!.at(-1)!;
  pw = say(pw, 'increase the stroke by 50%').world;
  ok('pure: stated param override is canonical', approx(pw.simParams?.stroke ?? 0, 0.21, 1e-9));
  ok('pure: param edit auto-reran + first run reads stale', (pw.simulations?.length ?? 0) === runs0 + 2 && runStale(base, pw));
  ok('pure: rerun geometry followed the override', approx(pw.simulations!.at(-1)!.metrics!.stroke as number, 0.21, 1e-9));
}

// ═══════════════════════════════════════════════════════════
head('SCENARIO 4 — business model: the café ledger');
// ═══════════════════════════════════════════════════════════
{
  const { eng, world } = await newEngine();
  eng.type('Create a café business model with three pricing tiers and let me adjust operating costs');
  await tick(1400);
  let w = world();
  ok('engine: subject is the business, not the room', w.subject === 'café business model' && !w.space, w.subject ?? '');
  ok('engine: typed BusinessModel on state — 3 tiers', w.business?.tiers.length === 3);
  ok('engine: labeled cost lines with provenance', (w.business?.costs.length ?? 0) >= 3
    && w.business!.costs.every((c) => c.source === 'stated' || c.source === 'assumed'));
  ok('engine: baseline run recorded at creation', (w.simulations?.length ?? 0) >= 1 && w.simulations![0].model === 'business');
  eng.type('rent is now $4200');
  await tick(1400);
  w = world();
  ok('engine: "rent is now $4200" is a canonical override', approx(w.simParams?.rent ?? 0, 4200));
  ok('engine: the edit auto-reran the ledger', (w.simulations?.length ?? 0) >= 2);
  eng.dispose();

  // pure path — ledger math + immutability
  let pw = say(emptyWorld(7), 'Create a café business model with three pricing tiers and let me adjust operating costs').world;
  const sim0 = pw.simulations![0];
  const t = computeBusiness(pw.business!, effectiveParams(pw));
  ok('pure: revenue = Σ price·volume', approx(sim0.metrics!.revMonth as number, t.revenue, 0.5));
  ok('pure: break-even on blended contribution', approx(sim0.metrics!.breakEvenUnits as number, t.fixed / t.contributionPerUnit, 0.5));
  const h0 = stateHash(pw);
  runScenario(pw, [], 'determinism');
  ok('pure: recalc never mutates canonical state', stateHash(pw) === h0);
  const margin0 = sim0.metrics!.marginMonth as number;
  pw = say(pw, 'rent is now $4200').world;
  const margin1 = pw.simulations!.at(-1)!.metrics!.marginMonth as number;
  ok('pure: rent override moves margin by exactly −$1000', approx(margin0 - margin1, 1000, 0.5), `$${margin0} → $${margin1}`);
  ok('pure: earlier run now reads stale', runStale(sim0, pw));
}

// ═══════════════════════════════════════════════════════════
head('SCENARIO 5 — cross-domain world: the mountain hotel');
// ═══════════════════════════════════════════════════════════
{
  const { eng, world } = await newEngine();
  eng.type('design a mountain hotel with a restaurant, custom furniture, and a distinctive architectural identity');
  await tick(1400);
  const w = world();
  ok('engine: ONE coherent built space', !!w.space?.shell && w.space.buildState === 'built', `buildState=${w.space?.buildState}`);
  const rooms = w.space?.program?.rooms ?? [];
  ok('engine: restaurant in the program', rooms.some((r) => r.type === 'serve' || /restaurant/.test(r.label ?? '')),
    rooms.map((r) => r.label ?? r.type).join('|'));
  ok('engine: lobby + ≥4 guest rooms', rooms.some((r) => r.type === 'lobby')
    && rooms.filter((r) => /guest|bedroom/.test(r.type + (r.label ?? ''))).length >= 4);
  const custom = w.objects.filter((o) => o.descriptors.includes('custom'));
  ok('engine: custom furniture → stable entities (≥2)', custom.length >= 2 && custom.every((o) => !!o.id),
    custom.map((o) => o.name).join(','));
  ok('engine: style intent recorded', w.style.includes('distinctive') || (w.designDNA?.designLanguage ?? []).includes('distinctive'));
  eng.dispose();

  // pure path — the world-version lane (cross-domain branches)
  const pw = say(emptyWorld(3), 'imagine a vast alpine world with a small village').world;
  ok('pure: generated world present', !!pw.generation?.spec);
  const { applyWorldVariant } = await import('../src/core/variant');
  const ghash = stateHash(pw);
  const win = say(pw, 'show me a version where it is winter');
  const winI = win.intents.find((i) => i.type === 'world-variant');
  ok('pure: "a version where it is winter" → world-variant intent', !!winI);
  if (winI && winI.type === 'world-variant') {
    const vw = applyWorldVariant(pw, winI.intents, winI.label);
    ok('pure: variant moves only the stated field', vw.generation!.spec.climate.season === 'winter'
      && vw.generation!.spec.terrain === pw.generation!.spec.terrain
      && JSON.stringify(vw.generation!.spec.settlements) === JSON.stringify(pw.generation!.spec.settlements));
    ok('pure: the original is untouched', stateHash(pw) === ghash && pw.generation!.spec.climate.season === 'summer');
  }
}

console.log(failures ? `\n✗ ${failures} scenario check(s) failed` : '\nPHASE 11 — all five scenarios reach their goal states');
process.exit(failures ? 1 : 0);

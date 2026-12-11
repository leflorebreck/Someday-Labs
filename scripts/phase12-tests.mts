// Phase 12 (Worlds to enter — drive, create-from-inside, the
// shared-world gate) — the automated gate.
//   npx tsx scripts/phase12-tests.mts
//
// Proves, without a browser:
//   1. DRIVE SOLVER — deterministic replay of a recorded input log
//      on the real heightfield; honest limits declared; the tune
//      (power/grip/downforce/drag/suspension) and the terrain both
//      matter; water is not a road
//   2. drive-record — the recorded log lands CANONICAL: hashed,
//      diffed, files a self-contained 'drive' run through the one
//      run pipeline, and re-parks the vehicle where the drive ended
//   3. PARAM RERUN — a stated tune edit ("downforce → 3000 N")
//      persists canonically and replays the SAME recorded hands
//      through the new spec — the comparison measures the tune
//   4. CREATE-FROM-INSIDE — "put the cabin here" at a look target
//      resolves through the world-command lane and lands canonical
//   5. THE GATE — shared worlds stay closed until the founder's
//      safeguard approval flag is set: shareSpace/joinSpace refuse
//      honestly by default and open when the flag lands

// ── browser stubs (must precede imports) ─────────────────────
const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};
let sess = new Map<string, string>();
(globalThis as any).sessionStorage = {
  getItem: (k: string) => sess.get(k) ?? null,
  setItem: (k: string, v: string) => void sess.set(k, v),
  removeItem: (k: string) => void sess.delete(k),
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
globalThis.fetch = async () => new Response('{}', { status: 403, headers: { 'content-type': 'application/json' } });

// BroadcastChannel for the gate's open-path check — same-device
// transport, manual delivery (real messages, real structured clone)
const wires = new Map<string, Set<MockBC>>();
const queue: { to: MockBC; data: unknown }[] = [];
class MockBC {
  name: string;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  closed = false;
  constructor(name: string) {
    this.name = name;
    if (!wires.has(name)) wires.set(name, new Set());
    wires.get(name)!.add(this);
  }
  postMessage(d: unknown) {
    const c = JSON.parse(JSON.stringify(d));
    for (const t of wires.get(this.name) ?? [])
      if (t !== this && !t.closed) queue.push({ to: t, data: c });
  }
  close() { this.closed = true; wires.get(this.name)?.delete(this); }
}
(globalThis as any).BroadcastChannel = MockBC;
const pump = () => { while (queue.length) { const m = queue.shift()!; m.to.onmessage?.({ data: m.data }); } };

const { ImagineEngine } = await import('../src/state/engine');
const { applyIntents, emptyWorld } = await import('../src/core/world');
const { defaultSpec } = await import('../src/core/worldmodel');
const { runDrive, driveSpecFromParams, groundFor, DriveRecorder } = await import('../src/world/drive');
const { opIntents, invertOp, diffWorlds } = await import('../src/core/ops');
const { stateHash } = await import('../src/core/hash');
const { interpretWorldCommand } = await import('../src/core/commands');
const { runStale } = await import('../src/sim/run');
const { sharedWorldApproved } = await import('../src/state/flags');
import type { Intent, WorldState } from '../src/core/types';
import type { DriveLog } from '../src/core/worldmodel';
import type { Snapshot } from '../src/state/engine';

let failures = 0;
const ok = (label: string, cond: boolean, extra = '') => {
  console.log(`  ${cond ? '✓' : '✗ FAIL'} ${label}${extra ? ` — ${extra}` : ''}`);
  if (!cond) failures++;
};
const head = (t: string) => console.log(`\n═══ ${t} ═══`);
const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));

// a recorded drive — change-events, exactly what the live recorder writes
const LOG: DriveLog = {
  rootId: 'car',
  start: { x: 0, z: 0, yaw: 0 },
  inputs: [
    { t: 0, throttle: 1, brake: 0, steer: 0 },
    { t: 4, throttle: 1, brake: 0, steer: 0.45 },
    { t: 7, throttle: 1, brake: 0, steer: -0.3 },
    { t: 9, throttle: 0, brake: 0.7, steer: 0 },
    { t: 11, throttle: 0, brake: 0, steer: 0 },
  ],
};
const ENV = { sea: -Infinity, gravity: 9.81, bounds: 2048 };
const TUNE = { power: 220, mass: 1400, grip: 0.95, downforce: 400, drag: 0.72, suspension: 0.12 };
const flat = () => 0;

// ═══════════════════════════════════════════════════════════
head('1 · DRIVE SOLVER — recorded inputs replay, honestly labeled');
// ═══════════════════════════════════════════════════════════

const spec = driveSpecFromParams(TUNE);
const r1 = runDrive(spec, LOG, flat, ENV);
const r2 = runDrive(spec, LOG, flat, ENV);
ok('deterministic — identical trajectory', JSON.stringify(r1.points) === JSON.stringify(r2.points));
ok('deterministic — identical metrics + events',
  JSON.stringify(r1.metrics) === JSON.stringify(r2.metrics) && JSON.stringify(r1.events) === JSON.stringify(r2.events));
ok('the drive covers ground', (r1.metrics.distance as number) > 60, `distance=${r1.metrics.distance} m`);
ok('top speed is a real number', (r1.metrics.vmax as number) > 20, `vmax=${r1.metrics.vmax} km/h`);
ok('honest limits declared', r1.warnings.length >= 3 && /point-mass/i.test(r1.warnings.join(' ')));
ok('recorded-inputs honesty carried', r1.warnings.some((w) => /replay verbatim/i.test(w)));
ok('labeled solver string', /kinematic|recorded/i.test(r1.solver));
ok('input events counted verbatim', r1.metrics.inputs === LOG.inputs.length);
ok('start + end events mark the run', r1.events.some((e) => e.kind === 'start') && r1.events.some((e) => e.kind === 'end'));
ok('trajectory carries yaw for the pose', r1.points.every((p) => p.yaw !== undefined && Number.isFinite(p.h)));

// empty/malformed logs fail honestly, never crash
const empty = runDrive(spec, { ...LOG, inputs: [] }, flat, ENV);
ok('no inputs → honest failure, not a crash', !empty.ok && empty.issues.length > 0 && empty.warnings.length >= 3);

// ═══════════════════════════════════════════════════════════
head('2 · TUNE + TERRAIN MATTER — the comparison measures the car');
// ═══════════════════════════════════════════════════════════

// rough ground — rolling bumps; stiff suspension loses the patch
const rough = (x: number, z: number) => Math.sin(x * 0.12) * 0.7 + Math.sin(z * 0.09) * 0.5;
const soft = runDrive({ ...spec, suspension: 0.34 }, LOG, rough, ENV);
const stiff = runDrive({ ...spec, suspension: 0.03 }, LOG, rough, ENV);
ok('suspension travel changes the run', JSON.stringify(soft.points) !== JSON.stringify(stiff.points));
ok('more travel holds more road', (soft.metrics.distance as number) >= (stiff.metrics.distance as number),
  `soft=${soft.metrics.distance} stiff=${stiff.metrics.distance}`);

const grippy = runDrive({ ...spec, grip: 1.4 }, LOG, flat, ENV);
ok('tire grip changes the run', JSON.stringify(grippy.points) !== JSON.stringify(r1.points));
const hp = runDrive({ ...spec, power: 600_000 }, LOG, flat, ENV);
ok('power changes the run', (hp.metrics.vmax as number) > (r1.metrics.vmax as number),
  `220 kW=${r1.metrics.vmax} vs 600 kW=${hp.metrics.vmax}`);

// terrain grade — driving uphill resists, downhill helps (same inputs both ways)
const hill = (x: number) => x * 0.12;
const up = runDrive(spec, LOG, hill, ENV);
const down = runDrive(spec, { ...LOG, start: { x: 40, z: 0, yaw: Math.PI } }, hill, ENV);
ok('grade changes the drive', (down.metrics.distance as number) > (up.metrics.distance as number),
  `uphill=${up.metrics.distance} downhill=${down.metrics.distance}`);

// water — traction dies, the event says so
const beach = runDrive(spec, LOG, () => -6, { ...ENV, sea: 0 });
ok('water is not a road — beached event', beach.events.some((e) => e.kind === 'beached'));
ok('a beached car goes nowhere', (beach.metrics.distance as number) < 10, `distance=${beach.metrics.distance}`);

// the view's recorder emits the same log shape the solver replays
const rec = new DriveRecorder();
rec.push(0, { throttle: 1, brake: 0, steer: 0 });
rec.push(0.5, { throttle: 1, brake: 0, steer: 0 });      // unchanged — dropped
rec.push(1, { throttle: 1, brake: 0, steer: 0.4 });    // change event
rec.finish(6);
ok('the recorder keeps change-events only', rec.inputs.length === 3, `inputs=${rec.inputs.length}`);
const rRec = runDrive(spec, { rootId: 'car', start: LOG.start, inputs: rec.inputs }, flat, ENV);
ok('recorded log replays through the solver', rRec.ok && (rRec.metrics.distance as number) > 10);

// ═══════════════════════════════════════════════════════════
head('3 · drive-record — the log lands canonical through the reducer');
// ═══════════════════════════════════════════════════════════

let w: WorldState = emptyWorld(42);
w = applyIntents(w, [
  { type: 'world-generate', spec: defaultSpec('a valley'), seed: 42 } as Intent,
  { type: 'add-object', object: { name: 'car', kind: 'object', descriptors: ['red'] } } as Intent,
]);
const carId = w.objects.find((o) => o.name === 'car')!.id;
// an honest car can't launch on a steep wet slope — find the
// flattest dry spot the generated terrain offers and start there
const ground = groundFor(w)!;
let start = { x: 0, z: 0 }, bestSlope = Infinity;
for (let x = -240; x <= 240; x += 6) for (let z = -240; z <= 240; z += 6) {
  const g0 = ground(x, z);
  if (g0 < (w.laws?.seaLevel ?? -Infinity) + 0.5) continue;          // no launching from the lake
  const slope = Math.abs(ground(x + 4, z) - ground(x - 4, z)) / 8 + Math.abs(ground(x, z + 4) - ground(x, z - 4)) / 8;
  if (slope < bestSlope) { bestSlope = slope; start = { x, z }; }
}
ok('the terrain offers a drivable spot', bestSlope < 0.08, `flattest grade=${(bestSlope * 100).toFixed(1)}% at ${start.x},${start.z}`);
w = applyIntents(w, [{ type: 'place-object', id: carId, at: [start.x, start.z], yaw: 0 } as Intent]);
ok('the car is planted in the world', w.placements?.[carId]?.x === start.x);

const before = JSON.parse(JSON.stringify(w)) as WorldState;
const hash0 = stateHash(w);
const driveLog: DriveLog = { ...LOG, rootId: carId, start: { x: start.x, z: start.z, yaw: 0 } };
w = applyIntents(w, [{ type: 'drive-record', drive: driveLog } as Intent]);

ok('drive lands canonical — w.drive', !!w.drive && w.drive.rootId === carId && w.drive.inputs.length === driveLog.inputs.length);
ok('a drive run is filed', (() => {
  const run = w.simulations?.at(-1);
  return run?.model === 'drive' && run.status === 'completed';
})(), `model=${w.simulations?.at(-1)?.model} status=${w.simulations?.at(-1)?.status}`);
const run = w.simulations!.at(-1)!;
ok('the run is self-contained — the log rides on the record', JSON.stringify(run.drive) === JSON.stringify(w.drive));
ok('trajectory replays the world terrain', (run.trajectory?.length ?? 0) > 30
  && run.trajectory!.every((p) => Number.isFinite(p.x) && Number.isFinite(p.z) && p.yaw !== undefined));
ok('run carries the honest limits', (run.warnings ?? []).some((x) => /point-mass/i.test(x)));
ok('the drive actually moved on this terrain', (run.metrics?.distance as number) > 40, `distance=${run.metrics?.distance}`);
ok('the car parked where the drive ended', (() => {
  const end = run.trajectory!.at(-1)!; const p = w.placements![carId];
  return Math.abs(p.x - end.x!) < 0.5 && Math.abs(p.z - end.z!) < 0.5;
})(), `parked=${w.placements![carId].x.toFixed(1)},${w.placements![carId].z.toFixed(1)} end=${run.trajectory!.at(-1)!.x?.toFixed(1)},${run.trajectory!.at(-1)!.z?.toFixed(1)}`);
ok('the drive moved the hash', stateHash(w) !== hash0);
ok('diff surfaces the drive + parking', (() => {
  const fields = diffWorlds(before, w).map((d) => d.field);
  return fields.includes('world.drive') && fields.includes('world.placements');
})(), diffWorlds(before, w).map((d) => d.field).join(','));
ok('undo is history-level — no cheap op inverse',
  invertOp(w, { kind: 'drive-record', drive: driveLog }).length === 0);
ok('the same ground fn the view drives feeds the run', (() => {
  const g = groundFor(w);
  return !!g && Number.isFinite(g(0, 0));
})());

// ═══════════════════════════════════════════════════════════
head('4 · PARAM RERUN — same hands, new tune ("more downforce")');
// ═══════════════════════════════════════════════════════════

const nRuns = w.simulations!.length;
w = applyIntents(w, [{ type: 'sim-assume', text: 'set the downforce to 3000 N', label: 'downforce → 3000 N' } as Intent]);
ok('the stated param persists canonically', w.simParams?.downforce === 3000, `simParams=${JSON.stringify(w.simParams)}`);
const rerun = w.simulations!.at(-1)!;
ok('a rerun filed — same model', w.simulations!.length === nRuns + 1 && rerun.model === 'drive');
ok('the rerun used the new tune', (rerun.configSnapshot?.downforce ?? 0) === 3000, `snapshot=${JSON.stringify(rerun.configSnapshot)}`);
ok('the rerun replayed the SAME recorded inputs', JSON.stringify(rerun.drive?.inputs ?? null) === JSON.stringify(w.drive!.inputs));
ok('the earlier run is marked stale — records are never rewritten', runStale(w.simulations![nRuns - 1], w));

// ═══════════════════════════════════════════════════════════
head('5 · CREATE-FROM-INSIDE — utterances work at the look target');
// ═══════════════════════════════════════════════════════════

w = applyIntents(w, [{ type: 'add-object', object: { name: 'cabin', kind: 'object', descriptors: ['small'] } } as Intent]);
const cabinId = w.objects.find((o) => o.name === 'cabin')!.id;
const wc = interpretWorldCommand('put the cabin here', w, [12, 8]);
ok('the world-command lane resolves a point-targeted create', wc.ops.length > 0 && !wc.needsPoint, wc.caption);
w = applyIntents(w, wc.ops.flatMap((o) => opIntents(o, w)));
ok('placing from inside lands canonical', w.placements?.[cabinId]?.x === 12 && w.placements?.[cabinId]?.z === 8,
  `at ${w.placements?.[cabinId]?.x},${w.placements?.[cabinId]?.z}`);
const wc2 = interpretWorldCommand('raise a hill here', w, [12, 8]);
ok('terrain edits from inside still route', wc2.ops.length > 0, wc2.caption);

// ═══════════════════════════════════════════════════════════
head('6 · THE GATE — shared worlds need the founder flag');
// ═══════════════════════════════════════════════════════════

sess = new Map();                                    // engine A's "tab"
const eng = new ImagineEngine();
let snap!: Snapshot;
eng.subscribe((s) => { snap = s; });
ok('default OFF — the gate is closed', eng.sharedGate().open === false && !!eng.sharedGate().reason);
ok('shareSpace refuses honestly', eng.shareSpace() === null);
ok('the snapshot reports the gate', snap.sharedGate.open === false && /safeguard|approval/i.test(snap.sharedGate.reason ?? ''), snap.sharedGate.reason ?? '');
eng.joinSpace('gated');
ok('joinSpace refused too', snap.collab === false);

(globalThis as any).__IMAGINE_SHARED_WORLD = true;
ok('the founder flag opens the gate', sharedWorldApproved() && eng.sharedGate().open === true);
const url = eng.shareSpace();
ok('approved share produces a link', !!url && /space=/.test(url!), url ?? '');

sess = new Map();                                    // engine B — a different window, a different peer id
const eng2 = new ImagineEngine();
let snap2!: Snapshot;
eng2.subscribe((s) => { snap2 = s; });
eng2.joinSpace(url!.split('space=')[1]);
pump(); await tick(80); pump(); await tick(60); pump();
ok('joiner lands in the shared space', snap2.collab === true);
ok('presence flows both ways', snap.presence.some((p) => p.peer.id === snap2.me.id));

delete (globalThis as any).__IMAGINE_SHARED_WORLD;
ok('flag removed — the gate closes again', !sharedWorldApproved() && eng.sharedGate().open === false);

eng.dispose(); eng2.dispose();
console.log(`\n${failures === 0 ? 'PHASE 12 — ALL CHECKS PASSED' : `✗ ${failures} check(s) failed`}`);
process.exit(failures ? 1 : 0);

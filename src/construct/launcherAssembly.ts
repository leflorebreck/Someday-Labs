// ─────────────────────────────────────────────────────────────
// BALL LAUNCHER — the canonical projectile assembly. Same contract
// as marble: params own the physics (launch speed, muzzle angle),
// transforms own the layout (drag the basket, it's the target you
// moved).
//
//   base      — the stand the muzzle sits on
//   launcher  — the tube; rotation.x IS the launch elevation
//   ball      — sits at the muzzle tip; its position is the release
//   stand     — the pole holding the basket up
//   basket    — the target ring; where it sits is the shot to make
//
// Launch direction is +z of the rig; turning the launcher yaws the
// whole shot — the solver reads the same transforms the scene does.
// ─────────────────────────────────────────────────────────────

import type { WorldObject, WorldState } from '../core/types';
import type { Params } from '../sim/run';

export const LAUNCHER = {
  tubeR: 0.045, tubeL: 0.34,
  baseW: 0.5, baseH: 0.07, baseD: 0.5,
  ballR: 0.04,
  standR: 0.018,
  rimR: 0.09, rimH: 0.45,     // basket ring radius + mount height
  dist: 1.1,                  // muzzle → basket downrange (m)
  muzzleY: 0.28,              // pivot height above the base top
};
export const LAUNCHER_NAMES = /^base$|^launcher$|^ball$|^stand$|^basket$/;

const DEG = Math.PI / 180;

/** muzzle tip in design space for a given elevation (rad) */
export function muzzleAt(angleRad: number): [number, number, number] {
  const { tubeL, ballR, muzzleY } = LAUNCHER;
  const d = tubeL / 2 + ballR;
  return [0, muzzleY + d * Math.sin(angleRad), d * Math.cos(angleRad)];
}

export function launcherObjects(p: Params): Omit<WorldObject, 'id'>[] {
  const angle = (p.angle ?? 55) * DEG;
  const { tubeR, tubeL, baseW, baseH, baseD, ballR, standR, rimR, rimH, dist, muzzleY } = LAUNCHER;
  const [mx, my, mz] = muzzleAt(angle);
  return [
    { kind: 'component', name: 'base', role: 'structure', v: 1,
      descriptors: ['base', 'pedestal'], material: 'concrete', parent: 'subject',
      form: { shape: 'box', size: [baseW, baseH, baseD], position: [0, baseH / 2, 0] } },
    { kind: 'component', name: 'launcher', role: 'structure', v: 1,
      descriptors: ['launch tube', 'muzzle'], material: 'brushed steel', parent: 'subject',
      form: { shape: 'cylinder', size: [tubeR * 2, tubeL, tubeR * 2], position: [0, muzzleY, 0], rotation: [(Math.PI / 2) - angle, 0, 0] } },
    { kind: 'component', name: 'ball', role: 'detail', v: 1,
      descriptors: ['ball'], material: 'rubber', parent: 'subject',
      form: { shape: 'sphere', size: [ballR * 2, ballR * 2, ballR * 2], position: [mx, my, mz] } },
    { kind: 'component', name: 'stand', role: 'structure', v: 1,
      descriptors: ['basket pole'], material: 'dark steel', parent: 'subject',
      form: { shape: 'cylinder', size: [standR * 2, rimH, standR * 2], position: [0, rimH / 2, dist] } },
    { kind: 'component', name: 'basket', role: 'detail', v: 1,
      descriptors: ['target ring', 'basket'], material: 'brass', parent: 'subject',
      form: { shape: 'cylinder', size: [rimR * 2, 0.06, rimR * 2], position: [0, rimH, dist] } },
  ];
}

export interface LauncherLayout {
  /** launch elevation rad — param truth */
  angle: number;
  /** launch yaw — the launcher's rotateY; the shot follows it */
  yaw: number;
  /** release point in WORLD space — pose maps the record through it */
  release: { x: number; y: number; z: number };
  /** basket ring, resolved into the launch frame: downrange dist,
      lateral offset, rim height + radius */
  basket: { dist: number; lat: number; rimH: number; rimR: number };
  ballR: number;
  /** did a real basket entity drive this, or the default layout */
  hasBasket: boolean;
}

/** world → solver layout. Launch direction is the launcher's yaw;
    the basket resolves into that frame — moved or yawed targets are
    honestly different shots. */
export function launcherLayout(w: WorldState | null, p: Params): LauncherLayout {
  const angle = (p.angle ?? 55) * DEG;
  const launch = w?.objects.find((o) => o.name === 'launcher' && o.form);
  const basket = w?.objects.find((o) => o.name === 'basket' && o.form);
  const ball = w?.objects.find((o) => o.name === 'ball' && o.form);
  const yaw = launch?.rotateY ?? 0;
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const rel = (o: WorldObject): [number, number, number] =>
    [o.form!.position[0] + (o.offset?.[0] ?? 0), o.form!.position[1] + (o.offset?.[1] ?? 0), o.form!.position[2] + (o.offset?.[2] ?? 0)];
  const lm = launch ? rel(launch) : [0, LAUNCHER.muzzleY, 0] as [number, number, number];
  // the release point: ball entity if present, else the muzzle tip
  const bp = ball ? rel(ball) : ((): [number, number, number] => {
    const [x, y, z] = muzzleAt(angle);
    return [lm[0] + x * cy + z * sy, lm[1] + y, lm[2] - x * sy + z * cy];
  })();
  const rimR = basket ? (basket.form!.size[0] / 2) * (basket.sizeScale ?? 1) : LAUNCHER.rimR;
  const bk = basket ? rel(basket) : [0, LAUNCHER.rimH, LAUNCHER.dist] as [number, number, number];
  // basket into the launch frame: downrange along yaw, lateral across
  const dx = bk[0] - bp[0], dz = bk[2] - bp[2];
  const dist = dx * sy + dz * cy;
  const lat = dx * cy - dz * sy;
  return {
    angle, yaw,
    release: { x: bp[0], y: bp[1], z: bp[2] },
    basket: { dist, lat, rimH: bk[1] + (basket ? (basket.form!.size[1] / 2) * (basket.sizeScale ?? 1) : 0.03), rimR },
    ballR: ball ? (ball.form!.size[0] / 2) * (ball.sizeScale ?? 1) : LAUNCHER.ballR,
    hasBasket: !!basket,
  };
}

/** keep the assembly's geometry honest — `angle` owns the tube
    rotation and the muzzle seat; transforms stay the user's. */
export function syncLauncherAssembly(w: WorldState, p: Params, create = false): boolean {
  const wanted = new Map<string, Omit<WorldObject, 'id'>>();
  for (const o of launcherObjects(p)) wanted.set(o.name, o);
  let changed = false;
  const before = w.objects.length;
  w.objects = w.objects.filter((o) => !LAUNCHER_NAMES.test(o.name ?? '') || wanted.has(o.name));
  if (w.objects.length !== before) changed = true;
  const byName = (n: string) => w.objects.find((o) => o.name === n);
  for (const [name, spec] of wanted) {
    const ex = byName(name);
    if (!ex) {
      if (create) { w.objects.push({ ...spec, id: `launcher-${name}` } as WorldObject); changed = true; }
      continue;
    }
    if (JSON.stringify(ex.form) !== JSON.stringify(spec.form)) { ex.form = spec.form; changed = true; }
    if (ex.material !== spec.material) { ex.material = spec.material; changed = true; }
  }
  return changed;
}

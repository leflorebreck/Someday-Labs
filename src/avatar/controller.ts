// ─────────────────────────────────────────────────────────────
// AVATAR CONTROLLER — a pure step function. Given the current
// avatar, the frame's input, and a ground sampler, produce the
// next avatar. No three.js, no DOM: the renderer feeds it and
// the acceptance tests drive it directly.
//
// Honest scope: a kinematic capsule on a heightfield. Gravity
// comes from world laws; water (below sea level) switches to
// swim; wall segments push the capsule out horizontally so
// buildings are solid except through their openings.
// ─────────────────────────────────────────────────────────────

import type { AvatarState, WorldLaws } from '../core/worldmodel';

/** a collidable wall piece — the world layer supplies these from
    settlements.ts; defined here so avatar stays core-only */
export interface ColliderSeg { x0: number; z0: number; x1: number; z1: number; y: number; h: number }

export interface AvatarInput {
  forward: number;   // -1…1 (W/S)
  strafe: number;    // -1…1 (A/D)
  up: number;        // -1…1 (fly/swim vertical, jump when walking)
  sprint: boolean;
  yaw: number;       // radians — look direction (camera owns it)
  toggleFly?: boolean;
}

export interface AvatarBody extends AvatarState {
  velocity: [number, number, number];
  grounded: boolean;
}

export const EYE_HEIGHT = 1.7;    // meters — camera sits here above the feet
export const WALK_SPEED = 4.2;    // m/s — brisk walk
export const SPRINT_MULT = 2.4;
export const FLY_SPEED = 28;      // m/s
export const SWIM_SPEED = 2.2;
export const JUMP_SPEED = 5.2;    // m/s — ~1.4 m on Earth

export const AVATAR_RADIUS = 0.4;   // capsule radius, meters

export const idleInput = (yaw = 0): AvatarInput => ({ forward: 0, strafe: 0, up: 0, sprint: false, yaw });

/** push a point out of wall segments (2D circle vs segments,
    only where the avatar's vertical span overlaps the wall's).
    Doors are simply missing segments — gaps stay walkable. */
export function collideWalls(px: number, py: number, pz: number, walls: ColliderSeg[], r = AVATAR_RADIUS): [number, number] {
  let x = px, z = pz;
  for (let iter = 0; iter < 3; iter++) {
    let moved = false;
    for (const w of walls) {
      if (py > w.y + w.h || py + 1.8 < w.y) continue;   // avatar not at this height
      const dx = w.x1 - w.x0, dz = w.z1 - w.z0;
      const len2 = dx * dx + dz * dz || 1;
      let t = ((x - w.x0) * dx + (z - w.z0) * dz) / len2;
      t = Math.max(0, Math.min(1, t));
      const cx = w.x0 + dx * t, cz = w.z0 + dz * t;
      let ox = x - cx, oz = z - cz;
      const d = Math.hypot(ox, oz);
      if (d >= r) continue;
      if (d < 1e-6) { ox = -dz / Math.sqrt(len2); oz = dx / Math.sqrt(len2); } else { ox /= d; oz /= d; }
      x = cx + ox * r; z = cz + oz * r;
      moved = true;
    }
    if (!moved) break;
  }
  return [x, z];
}

export function bodyFrom(a: AvatarState): AvatarBody {
  return { ...a, position: [...a.position], velocity: [0, 0, 0], grounded: false };
}

/** advance by dt seconds. `ground(x,z)` is the terrain height;
    `seaLevel` the water surface. Deterministic for equal inputs. */
export function stepAvatar(
  body: AvatarBody, input: AvatarInput, dt: number,
  ground: (x: number, z: number) => number, laws: Pick<WorldLaws, 'gravity'>, seaLevel = -Infinity,
  walls: ColliderSeg[] = [],
): AvatarBody {
  const next: AvatarBody = { ...body, position: [...body.position], velocity: [...body.velocity] };
  next.heading = input.yaw;
  if (input.toggleFly) next.mode = body.mode === 'fly' ? 'walk' : 'fly';

  // move basis from heading — forward is -z at yaw 0, matching the view
  const fx = -Math.sin(input.yaw), fz = -Math.cos(input.yaw);
  const rx = -fz, rz = fx;
  const wish = [fx * input.forward + rx * input.strafe, 0, fz * input.forward + rz * input.strafe] as [number, number, number];
  const wl = Math.hypot(wish[0], wish[2]) || 1;
  wish[0] /= wl; wish[2] /= wl;
  const moving = Math.abs(input.forward) + Math.abs(input.strafe) > 0.01;

  const [x, , z] = next.position;
  const g = ground(x, z);
  const inWater = g < seaLevel && next.position[1] <= seaLevel + 0.2 && next.mode !== 'fly';

  if (next.mode === 'fly') {
    const sp = FLY_SPEED * (input.sprint ? SPRINT_MULT : 1);
    next.velocity[0] = moving ? wish[0] * sp : next.velocity[0] * 0.8;
    next.velocity[2] = moving ? wish[2] * sp : next.velocity[2] * 0.8;
    next.velocity[1] = input.up * sp * 0.7;
    next.grounded = false;
  } else if (inWater) {
    next.mode = 'swim';
    const sp = SWIM_SPEED * (input.sprint ? 1.6 : 1);
    next.velocity[0] = moving ? wish[0] * sp : next.velocity[0] * 0.85;
    next.velocity[2] = moving ? wish[2] * sp : next.velocity[2] * 0.85;
    // buoyancy: drift toward the surface, dive on input
    next.velocity[1] = input.up * sp + (next.position[1] < seaLevel - 0.6 ? 0.8 : 0);
    next.grounded = false;
  } else {
    if (next.mode === 'swim') next.mode = 'walk';
    const sp = WALK_SPEED * (input.sprint ? SPRINT_MULT : 1);
    next.velocity[0] = moving ? wish[0] * sp : 0;
    next.velocity[2] = moving ? wish[2] * sp : 0;
    next.velocity[1] -= laws.gravity * dt;
    if (next.grounded && input.up > 0.5) { next.velocity[1] = JUMP_SPEED; next.grounded = false; }
  }

  next.position[0] += next.velocity[0] * dt;
  next.position[1] += next.velocity[1] * dt;
  next.position[2] += next.velocity[2] * dt;

  // walls — solid except through their openings
  if (walls.length) {
    const [cx, cz] = collideWalls(next.position[0], next.position[1], next.position[2], walls);
    next.position[0] = cx; next.position[2] = cz;
  }

  // terrain contact — never below the ground
  const gNext = ground(next.position[0], next.position[2]);
  if (next.mode !== 'fly' || next.position[1] < gNext) {
    if (next.position[1] <= gNext) {
      next.position[1] = gNext;
      next.velocity[1] = 0;
      next.grounded = next.mode !== 'fly';
    } else if (next.mode === 'walk') next.grounded = false;
  }
  // water surface caps a swimmer
  if (next.mode === 'swim' && next.position[1] > seaLevel) { next.position[1] = seaLevel; if (next.velocity[1] > 0) next.velocity[1] = 0; }
  return next;
}

/** canonical slice of the body — what gets saved */
export const toState = (b: AvatarBody): AvatarState => ({ position: [+b.position[0].toFixed(2), +b.position[1].toFixed(2), +b.position[2].toFixed(2)], heading: +b.heading.toFixed(3), mode: b.mode });

// ─────────────────────────────────────────────────────────────
// LIGHTMAP — the S7 bakes. Pure functions over generated world
// data: a horizon-based sky-visibility AO for terrain vertices,
// contact-occlusion patches under static shells, and the
// LPV-style bounce-light parameters. No renderer, no DOM —
// the view consumes these as data.
// ─────────────────────────────────────────────────────────────

import type { Settlement } from './settlements';

// 8 compass directions — horizon rays for the terrain bake
const DIRS: [number, number][] = [
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [Math.SQRT1_2, Math.SQRT1_2], [-Math.SQRT1_2, Math.SQRT1_2],
  [Math.SQRT1_2, -Math.SQRT1_2], [-Math.SQRT1_2, -Math.SQRT1_2],
];

/** bilinear sample of the V×V height grid at fractional (i, j). */
function sampleH(height: ArrayLike<number>, V: number, i: number, j: number): number {
  const i0 = Math.max(0, Math.min(V - 1, Math.floor(i))), j0 = Math.max(0, Math.min(V - 1, Math.floor(j)));
  const i1 = Math.max(0, Math.min(V - 1, i0 + 1)), j1 = Math.max(0, Math.min(V - 1, j0 + 1));
  const fi = Math.max(0, Math.min(1, i - i0)), fj = Math.max(0, Math.min(1, j - j0));
  const a = height[j0 * V + i0], b = height[j0 * V + i1];
  const c = height[j1 * V + i0], d = height[j1 * V + i1];
  return a + (b - a) * fi + (c + (d - c) * fi - a - (b - a) * fi) * fj;
}

/** Baked terrain ambient occlusion — per-vertex sky visibility.
    For each vertex, horizon rays march outward in 8 directions;
    the tallest occluder along each ray sets a horizon angle, and
    sky visibility is the mean open hemisphere fraction. Valleys,
    gullies and canyon floors occlude; ridges and flats stay open.
    Deterministic over the tile's own height samples — the same
    data the mesh renders, so AO agrees with the surface. */
export function bakeTerrainAO(height: Float32Array, V: number, step: number,
  rings: number[] = [1.5, 3.5, 7, 14]): Float32Array {
  const ao = new Float32Array(V * V);
  for (let j = 0; j < V; j++) {
    for (let i = 0; i < V; i++) {
      const o = j * V + i, h0 = height[o];
      let vis = 0;
      for (const [dx, dz] of DIRS) {
        // the horizon angle along this ray: max slope-tangent seen
        let tanMax = -Infinity;
        for (const t of rings) {
          const hh = sampleH(height, V, i + dx * t, j + dz * t);
          const tan = (hh - h0 - 0.12) / (t * step); // +0.12 m: tolerance so micro-relief doesn't self-occlude
          if (tan > tanMax) tanMax = tan;
        }
        const horizon = Math.atan(Math.max(0, tanMax));     // 0 open … ~π/2 walled
        vis += Math.cos(horizon);                            // open fraction of this direction
      }
      ao[o] = Math.max(0.25, Math.min(1, vis / DIRS.length));
    }
  }
  return ao;
}

/** Contact-occlusion patch under a static shell — a soft dark pool
    where a building meets the ground, sized to its real footprint.
    Baked data; the view turns it into one merged, terrain-conforming
    mesh. The analogue of the studio's contact discs, for towns. */
export interface ShadePatch {
  x: number; z: number;
  rx: number; rz: number;    // footprint half-extents + skirt
  yaw: number;
  strength: number;          // peak alpha at the footprint's heart
}

export function shadePatches(settlements: Settlement[]): ShadePatch[] {
  const out: ShadePatch[] = [];
  for (const st of settlements) {
    for (const b of st.buildings) {
      out.push({
        x: b.x, z: b.z,
        rx: b.w / 2 + 1.6, rz: b.d / 2 + 1.6,
        yaw: b.yaw,
        strength: Math.min(0.42, 0.26 + b.h * 0.02),   // taller shells pool a little deeper
      });
    }
  }
  return out;
}

/** LPV-style bounce fill — light the sun-lit ground throws back.
    Direction opposes the sun's azimuth at a low elevation (it fills
    the faces the sun can't reach), color is sun tinted by the
    ground's albedo, intensity follows the real sun. At night the
    bounce dies with the key light — honest, not decorative. */
export function bounceFor(
  sunDir: { x: number; y: number; z: number },   // normalized FROM-light direction
  sunIntensity: number,
  sunColor: { r: number; g: number; b: number },
  albedo: { r: number; g: number; b: number },
): { dir: [number, number, number]; color: [number, number, number]; intensity: number } {
  const lum = 0.2126 * albedo.r + 0.7152 * albedo.g + 0.0722 * albedo.b;
  const intensity = Math.max(0, sunIntensity) * lum * 0.5;
  const len = Math.hypot(sunDir.x, sunDir.z) || 1;
  const bx = -sunDir.x / len, bz = -sunDir.z / len;
  const dLen = Math.hypot(bx, 0.42, bz) || 1;
  return {
    dir: [bx / dLen, 0.42 / dLen, bz / dLen],
    color: [
      sunColor.r * 0.45 + albedo.r * 0.55,
      sunColor.g * 0.45 + albedo.g * 0.55,
      sunColor.b * 0.45 + albedo.b * 0.55,
    ],
    intensity,
  };
}

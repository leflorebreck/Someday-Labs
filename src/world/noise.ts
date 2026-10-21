// ─────────────────────────────────────────────────────────────
// NOISE — world-space gradient noise over the integer hash.
// Because every sample keys on absolute world coordinates, two
// tiles sampling the same point get the same value — seams are
// impossible by construction (ADR-0003).
// ─────────────────────────────────────────────────────────────

import { hashf2, hash2 } from '../core/prng';

// unit gradient vectors, chosen deterministically per lattice point
const GX = [1, -1, 0, 0, 1, 1, -1, -1];
const GY = [0, 0, 1, -1, 1, -1, 1, -1];

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** 2-D gradient (Perlin-style) noise in [-1,1] — keyed on world coords. */
export function noise2(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  const g = (ix: number, iy: number) => {
    const h = hash2(ix, iy, seed) & 7;
    return GX[h] * (x - ix) + GY[h] * (y - iy);
  };
  const u = fade(fx), v = fade(fy);
  return lerp(
    lerp(g(x0, y0), g(x0 + 1, y0), u),
    lerp(g(x0, y0 + 1), g(x0 + 1, y0 + 1), u), v);
}

/** fractal Brownian motion — octaves of noise2. gain 0.5 default. */
export function fbm(x: number, y: number, seed: number, octaves = 5, gain = 0.5, lacunarity = 2): number {
  let amp = 1, freq = 1, sum = 0, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += noise2(x * freq, y * freq, seed + i * 101) * amp;
    norm += amp;
    amp *= gain; freq *= lacunarity;
  }
  return sum / norm;
}

/** ridged multifractal — sharp crests for mountain characters. */
export function ridged(x: number, y: number, seed: number, octaves = 5): number {
  let amp = 0.5, freq = 1, sum = 0, norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(noise2(x * freq, y * freq, seed + i * 131));
    sum += n * n * amp;
    norm += amp;
    amp *= 0.5; freq *= 2.1;
  }
  return sum / norm;
}

/** domain warp — bends sample coordinates so contours meander. */
export function warp(x: number, y: number, seed: number, strength: number): [number, number] {
  return [
    x + strength * fbm(x + 31.7, y + 91.3, seed ^ 0x517cc1b7, 3),
    y + strength * fbm(x - 47.2, y - 13.9, seed ^ 0x27d4eb2f, 3),
  ];
}

/** value noise — cheap smooth field for climate (fewer harmonics). */
export function value2(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const u = fade(x - x0), v = fade(y - y0);
  return lerp(
    lerp(hashf2(x0, y0, seed), hashf2(x0 + 1, y0, seed), u),
    lerp(hashf2(x0, y0 + 1, seed), hashf2(x0 + 1, y0 + 1, seed), u), v) * 2 - 1;
}

export { hash2 };

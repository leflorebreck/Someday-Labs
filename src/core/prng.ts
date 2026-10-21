// ─────────────────────────────────────────────────────────────
// PRNG + HASHING — the determinism contract for generation.
// Integer-keyed, order-independent: hash(x, y, seed) is the same
// on every engine build and browser, so a tile regenerates
// identically no matter which neighbor generated first.
// ─────────────────────────────────────────────────────────────

/** 32-bit avalanche hash of two coordinates + seed. */
export function hash2(x: number, y: number, seed: number): number {
  let h = (seed | 0) ^ 0x9e3779b9;
  h = Math.imul(h ^ Math.imul(x | 0, 0x85ebca6b), 0xc2b2ae35);
  h ^= h >>> 13;
  h = Math.imul(h ^ Math.imul(y | 0, 0x27d4eb2f), 0xc2b2ae35);
  h ^= h >>> 15;
  return h >>> 0;
}

/** 32-bit avalanche hash of three coordinates + seed. */
export function hash3(x: number, y: number, z: number, seed: number): number {
  return hash2(x, hash2(y, z, seed), seed);
}

/** hash → uniform float in [0,1). */
export const hashf2 = (x: number, y: number, seed: number): number =>
  hash2(x, y, seed) / 0x100000000;
export const hashf3 = (x: number, y: number, z: number, seed: number): number =>
  hash3(x, y, z, seed) / 0x100000000;

/** mulberry32 — sequential stream PRNG for local detail
    (settlement massing, scatter jitter) where the algorithm
    wants a stream rather than coordinate keys. */
export type Rng = () => number;

export function prng(seed: number): Rng {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
  };
}

/** string → 32-bit seed (FNV-1a). */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

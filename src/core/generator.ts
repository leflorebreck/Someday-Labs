// ─────────────────────────────────────────────────────────────
// GENERATOR CONTRACT (§3.3, M1) — every world generator is a
// pure, seeded module: (spec, seed, region?, packs) → fields.
// Generators never touch ImaginationState — they produce data
// the reducer stores and the renderers derive geometry from.
// Implemented in src/world/ (M3+); the contract lives in core
// so tests and packs can program against it now.
// ─────────────────────────────────────────────────────────────

import type { WorldSpec, WorldDeltas, WorldLaws, Region } from './worldmodel';
import type { PackRegistry } from './pack';
import type { Rng } from './prng';

/** a square grid of samples over the world extent, row-major */
export interface Field {
  size: number;                  // samples per side
  data: Float32Array;
  meters: number;                // world size covered
}

export interface TileCoord { x: number; z: number; level: number }

/** every generated artifact carries provenance so reports can
    distinguish procedural output from simulated/derived state */
export interface Generated<T> { data: T; provenance: 'procedural' | 'simulated' | 'derived' }

export interface TerrainFields {
  height: Field;
  moisture: Field;
  temperature: Field;
  /** drainage accumulation — hydrology stage refines it */
  flow?: Field;
}

export interface GeneratorModule<I, O> {
  id: string;
  version: number;               // bump = different output for same seed → recorded in generatorVersions
  deps: string[];                // module ids that must run first
  run(input: I, ctx: GenContext): Generated<O>;
}

export interface GenContext {
  spec: WorldSpec;
  seed: number;
  rng: Rng;
  laws: WorldLaws;
  packs: PackRegistry;
  deltas: WorldDeltas;
  /** regenerate only this region's cells when present */
  region?: Region;
}

/** the canonical pipeline order — each stage sees prior fields */
export interface WorldPipeline {
  stages: GeneratorModule<unknown, unknown>[];
  run(ctx: GenContext): Map<string, Generated<unknown>>;
}

export function runPipeline(stages: GeneratorModule<unknown, unknown>[], ctx: GenContext): Map<string, Generated<unknown>> {
  const out = new Map<string, Generated<unknown>>();
  const done = new Set<string>();
  for (const s of stages) {
    const missing = s.deps.filter((d) => !done.has(d));
    if (missing.length) throw new Error(`generator ${s.id}: missing deps ${missing.join(', ')}`);
    out.set(s.id, s.run(undefined, ctx));
    done.add(s.id);
  }
  return out;
}

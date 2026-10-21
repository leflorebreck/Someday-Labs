// ─────────────────────────────────────────────────────────────
// PACK CONTRACT — the unit of world content (§13, ADR-0004).
// A pack is pure data + pure functions. It may declare biomes,
// species, structures, materials, palettes — and hooks the
// generators call. A pack NEVER mutates world state directly;
// it contributes to generated geometry and returns descriptors
// the kernel validates before applying.
// ─────────────────────────────────────────────────────────────

import type { Biome } from './worldmodel';

export interface PackSpecies {
  id: string;
  kind: 'tree' | 'shrub' | 'grass' | 'rock' | 'fauna' | 'prop';
  /** biome ids where the species is native */
  biomes: string[];
  height: [number, number];      // meters, min–max
  density?: number;              // per-100m² default
  asset?: string;                // procedural asset id (pack-registered)
}

export interface PackStructure {
  id: string;
  kind: 'dwelling' | 'path' | 'landmark' | 'infrastructure';
  /** settlement sizes where it appears */
  sizes: string[];
  footprint: [number, number];   // meters
  asset?: string;
}

export interface PackMaterial {
  id: string;
  /** surface tag — terrain coloring, water shading, prop material */
  role: 'terrain' | 'water' | 'vegetation' | 'structure' | 'accent';
  color: string;                 // hex
  params?: Record<string, number>; // roughness, transmission, …
}

export interface WorldPack {
  id: string;                    // "imagine.core", "imagine.alpine", …
  name: string;
  version: number;
  biomes?: Biome[];
  species?: PackSpecies[];
  structures?: PackStructure[];
  materials?: PackMaterial[];
  /** generator hooks — all pure, all seeded by the caller's PRNG */
  hooks?: {
    /** perturb the climate field before biome assignment */
    climate?: (field: Float32Array, size: number, rng: () => number) => void;
    /** decorate a settlement after the base layout is built */
    decorate?: (settlement: unknown, rng: () => number) => unknown;
  };
}

export interface PackRegistry {
  packs: Map<string, WorldPack>;
  register(pack: WorldPack): string[];
  biome(id: string): Biome | undefined;
  speciesFor(biomeId: string): PackSpecies[];
}

export function createRegistry(): PackRegistry {
  const packs = new Map<string, WorldPack>();
  const registry: PackRegistry = {
    packs,
    register(pack) {
      const problems: string[] = [];
      if (!pack.id || packs.has(pack.id)) problems.push(`pack id ${pack.id || '(missing)'} ${packs.has(pack.id) ? 'duplicate' : 'invalid'}`);
      for (const b of pack.biomes ?? []) if (!b.id) problems.push('biome missing id');
      for (const s of pack.species ?? []) {
        if (!s.id) problems.push('species missing id');
        for (const b of s.biomes) {
          const known = (pack.biomes ?? []).some((x) => x.id === b)
            || [...packs.values()].some((p) => (p.biomes ?? []).some((x) => x.id === b));
          if (!known) problems.push(`species ${s.id} references unknown biome ${b}`);
        }
      }
      if (problems.length) return problems;
      packs.set(pack.id, pack);
      return [];
    },
    biome: (id) => [...packs.values()].flatMap((p) => p.biomes ?? []).find((b) => b.id === id),
    speciesFor: (biomeId) =>
      [...packs.values()].flatMap((p) => (p.species ?? []).filter((s) => s.biomes.includes(biomeId))),
  };
  return registry;
}

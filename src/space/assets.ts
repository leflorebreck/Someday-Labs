// ─────────────────────────────────────────────────────────────
// SPATIAL ASSET PROVIDERS — the seam for AI 3D generation.
//
// Procedural geometry covers structurally simple objects. When an
// object exceeds that (a logo-mark figurine, an ornate fixture),
// an AssetProvider turns an image or description into GLB tied to
// the SAME entity id:
//
//   IMAGE ──→ IMAGE-TO-3D ──→ GLB ──→ entity.id ──→ 3D scene
//
// Registration contract (registration like VisualProvider): an
// external provider calls registerSpatialAssetProvider() at boot;
// pickMeshProvider() prefers a registered + available provider and
// falls back to the procedural catalog composer. The fallback
// composes built-in catalog primitives into a rough stand-in —
// always 'sketch' accuracy, always labeled, never a fake twin.
// ─────────────────────────────────────────────────────────────

import { catalogConceptFor, type CatalogComponent } from '../core/catalog';

export interface SpatialAsset {
  entityId: string;      // the canonical entity this asset belongs to
  uri?: string;          // glb/gltf the renderer can load (external providers)
  /** procedural output — catalog-shaped components + envelope, drawn
      by the same part-geometry path the world builder uses */
  spec?: {
    label: string;
    dims: { length: number; width: number; height: number };
    components: CatalogComponent[];
  };
  /** honesty label — provider meshes keep 'measured' ONLY when their
      dims came from a real reference; the fallback is always sketch */
  accuracy: 'measured' | 'grounded' | 'sketch';
  /** what produced this — shown wherever the asset is surfaced */
  note?: string;
  providerId?: string;
}

export interface SpatialAssetProvider {
  id: string;
  name: string;
  /** 'ai-3d' produces real meshes; 'procedural' composes primitives */
  tier: 'ai-3d' | 'procedural';
  generate(input: { entityId: string; prompt: string; imageUri?: string }): Promise<SpatialAsset | null>;
  available?(): Promise<boolean>;
}

// ── registration contract ────────────────────────────────────
// Registered providers — empty until a real one is configured.
const registry: SpatialAssetProvider[] = [];

/** register an AI-3D provider at boot — the only sanctioned way into
    the registry; duplicates by id are ignored */
export function registerSpatialAssetProvider(p: SpatialAssetProvider): void {
  if (!p?.id || registry.some((x) => x.id === p.id)) return;
  registry.push(p);
}

export function spatialAssetProviders(): SpatialAssetProvider[] { return registry; }

/** external AI-3D providers only — returns null honestly when none is
    configured/available. Callers needing the full ladder use
    pickMeshProvider, which appends the procedural fallback. */
export async function pickSpatialAssetProvider(): Promise<SpatialAssetProvider | null> {
  for (const p of registry) {
    try { if (!p.available || (await p.available())) return p; } catch { /* skip */ }
  }
  return null; // honest: no AI-3D provider configured → procedural only
}

// ── procedural fallback ──────────────────────────────────────
// Composes built-in catalog primitives into a rough mesh. No external
// calls, no invented geometry: every component is real catalog data.
// Unknown concepts return null — the caller reports "can't twin this
// yet" rather than drawing a made-up shape.
export const proceduralFallbackProvider: SpatialAssetProvider = {
  id: 'procedural-catalog',
  name: 'Procedural catalog composer',
  tier: 'procedural',
  available: async () => true,
  generate: async ({ entityId, prompt }) => {
    const entry = catalogConceptFor(prompt);
    if (!entry) return null;   // honest miss — nothing composed
    return {
      entityId,
      spec: { label: entry.label, dims: entry.dims, components: entry.components },
      accuracy: 'sketch',
      note: `composed from ${entry.components.length} catalog primitives — typical dims, a rough stand-in, not a precision twin`,
      providerId: 'procedural-catalog',
    };
  },
};

/** the full ladder: registered AI-3D provider first (availability-
    probed), the procedural composer always last. Never null — the
    fallback always reports itself; its generate may still return null
    for concepts outside the catalog, which is the honest answer. */
export async function pickMeshProvider(): Promise<SpatialAssetProvider> {
  return (await pickSpatialAssetProvider()) ?? proceduralFallbackProvider;
}

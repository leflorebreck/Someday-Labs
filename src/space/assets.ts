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
// No provider is wired today — the seam exists so Meshy (or an
// equivalent) lands behind this interface without touching the
// scene builder, the state, or the renderer. Nothing here fakes
// a 3D capability.
// ─────────────────────────────────────────────────────────────

export interface SpatialAsset {
  entityId: string;      // the canonical entity this asset belongs to
  uri: string;           // glb/gltf the renderer can load
}

export interface SpatialAssetProvider {
  id: string;
  name: string;
  generate(input: { entityId: string; prompt: string; imageUri?: string }): Promise<SpatialAsset>;
  available?(): Promise<boolean>;
}

// Registered providers — empty until a real one is configured.
const registry: SpatialAssetProvider[] = [];

export function spatialAssetProviders(): SpatialAssetProvider[] { return registry; }

export async function pickSpatialAssetProvider(): Promise<SpatialAssetProvider | null> {
  for (const p of registry) {
    try { if (!p.available || (await p.available())) return p; } catch { /* skip */ }
  }
  return null; // honest: no AI-3D provider configured → procedural only
}

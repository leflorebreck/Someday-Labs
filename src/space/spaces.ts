// ─────────────────────────────────────────────────────────────
// SPACE BUILDER — SpaceSpec → SceneSpec pieces (S1, spaces.md §4)
//
//   spec (canonical, on w.space) → room shell descriptor +
//   furnishing nodes + camera + lights
//
// buildSpaceScene is PURE like buildScene: it reads the spec and the
// world's stated words — no geometry guesswork beyond it. The
// renderer instantiates the room shell from SceneSpec.room.openings.
// ─────────────────────────────────────────────────────────────

import type { WorldState, WorldObject } from '../core/types';
import type { SpaceSpec, SpacePlacement, SpaceOpening, ResolvedMaterials } from '../core/spaceSpec';
import { FURNISH, spaceMaterial, resolveMaterialSet, PLACEMENT_ALIAS, statedSurface, roomKeyOf } from '../core/spaceSpec';
import { CATALOG } from '../core/catalog';
import type { CatalogSpec } from '../core/catalog';
import { hashString, prng } from '../core/prng';
import { scaleOf, heightOf, widthOf } from '../core/formLayout';
import type { Part, SceneNode, SceneSpec, LightSpec, MaterialSpec } from './scene';
import { materialOf, shapePartsFor } from './scene';

// kelvin → rough light color (1800 candle … 6500 daylight)
const kelvinHex = (k: number): string =>
  k < 2400 ? '#ffb27a' : k < 3000 ? '#ffc890' : k < 4000 ? '#ffd9a8' : k < 5200 ? '#fff0dc' : '#eef2fc';

/** a material-library id → a renderable MaterialSpec (S2 §6) */
const matSpecOf = (id: string | undefined, fallback: MaterialSpec): MaterialSpec => {
  const m = spaceMaterial(id);
  if (!m) return fallback;
  return {
    color: m.color, roughness: m.roughness, metalness: m.metalness,
    texture: m.texture, clearcoat: m.clearcoat,
    transmission: m.transmission, opacity: m.opacity,
  };
};

// ══ furnishing → geometry ════════════════════════════════════

/** catalog components → scene parts — same resolution as
    catalogObjects(): fractions against the concept envelope */
function catalogParts(spec: CatalogSpec, base: MaterialSpec): Part[] {
  const { length: l, width: w, height: h } = spec.dims;
  return spec.components.map((c): Part => {
    const profile = c.profile?.map(([r, y]) => [r * w, y * h] as [number, number]);
    const path = c.pathFrac?.map(([x, y, z]) => [x * l, y * h, z * w] as [number, number, number]);
    const size = (c.size ?? c.sizeFrac?.map((f, j) => f * [l, h, w][j])
      ?? (profile ? (() => { const r = Math.max(...profile.map(([x]) => x)); const ys = profile.map(([, y]) => y); return [r * 2, Math.max(...ys) - Math.min(...ys), r * 2]; })() : [l * 0.8, h, w * 0.8])) as [number, number, number];
    return {
      shape: c.shape === 'extrusion' || c.shape === 'silhouette' || c.shape === 'loft' || c.shape === 'fin' ? 'box' : c.shape,
      size, profile, path, radius: c.shape === 'sphere' || c.shape === 'cylinder' ? size[0] / 2 : undefined,
      height: size[1],
      offset: [c.positionFrac[0] * l, c.positionFrac[1] * h, c.positionFrac[2] * w],
      rotate: c.rotation, bevel: c.bevel,
      material: materialOf([c.material], base),
      castShadow: true, name: c.name,
    };
  });
}

/** the furnishing material bundle resolved from the DNA + room type
    (S2 §6): base wood tone, fabric accent, fixture metal, counter
    stone, soft goods — each from the tagged material library */
interface SpaceMats {
  base: MaterialSpec; accent: MaterialSpec; metal: MaterialSpec;
  stone: MaterialSpec; fabric: MaterialSpec;
}

/** concepts without a catalog/scene-vocab entry — real parametric
    parts, sized to FURNISH dims. */
function spaceParts(concept: string, mats: SpaceMats, span?: number): Part[] {
  const mat = mats.base, accent = mats.accent, metal = mats.metal, stone = mats.stone;
  const fabric: MaterialSpec = { ...mats.fabric, texture: 'fabric' };
  switch (concept) {
    case 'fireplace':
      return [
        { shape: 'box', size: [1.3, 1.1, 0.45], offset: [0, 0.55, 0], material: { ...stone, roughness: Math.max(0.55, stone.roughness) }, castShadow: true, name: 'surround' },
        { shape: 'box', size: [0.8, 0.7, 0.3], offset: [0, 0.4, 0.12], material: { color: '#16120e', roughness: 0.9 }, name: 'firebox' },
        { shape: 'box', size: [1.44, 0.08, 0.55], offset: [0, 1.16, 0.02], material: { ...mat, texture: 'wood' }, castShadow: true, name: 'mantel' },
        { shape: 'box', size: [0.5, 0.1, 0.18], offset: [0, 0.12, 0.16], material: { color: '#ffb36b', emissive: '#e06a20', emissiveIntensity: 1.8, roughness: 0.6 }, name: 'embers' },
      ];
    case 'bed':
      return [
        { shape: 'box', size: [1.7, 0.28, 2.15], offset: [0, 0.14, 0], material: { ...mat, texture: 'wood' }, castShadow: true, name: 'frame' },
        { shape: 'box', size: [1.62, 0.2, 1.95], offset: [0, 0.38, 0.04], bevel: 0.04, material: { ...fabric, color: '#ece4d4' }, name: 'mattress' },
        { shape: 'box', size: [1.7, 0.9, 0.09], offset: [0, 0.45, -1.08], material: { ...mat, texture: 'wood' }, name: 'headboard' },
        { shape: 'box', size: [0.62, 0.14, 0.38], offset: [-0.4, 0.52, -0.78], bevel: 0.05, material: { ...fabric, color: '#f4efe4' }, name: 'pillow' },
        { shape: 'box', size: [0.62, 0.14, 0.38], offset: [0.4, 0.52, -0.78], bevel: 0.05, material: { ...fabric, color: '#f4efe4' }, name: 'pillow' },
        { shape: 'box', size: [1.66, 0.06, 1.3], offset: [0, 0.5, 0.35], bevel: 0.02, material: accent, name: 'throw' },
      ];
    case 'nightstand':
      return [
        { shape: 'box', size: [0.5, 0.5, 0.45], offset: [0, 0.25, 0], material: { ...mat, texture: 'wood' }, castShadow: true, name: 'body' },
        { shape: 'box', size: [0.44, 0.02, 0.4], offset: [0, 0.52, 0], material: { ...mat, texture: 'wood' }, name: 'top' },
        { shape: 'box', size: [0.3, 0.02, 0.02], offset: [0, 0.34, 0.23], material: metal, name: 'pull' },
      ];
    case 'bathtub':
      return [
        { shape: 'box', size: [1.75, 0.6, 0.8], offset: [0, 0.3, 0], bevel: 0.14, material: { color: '#ece8e0', roughness: 0.25, clearcoat: 0.3 }, castShadow: true, name: 'shell' },
        { shape: 'box', size: [1.55, 0.4, 0.62], offset: [0, 0.42, 0], bevel: 0.1, material: { color: '#d6d9da', roughness: 0.2 }, name: 'basin' },
        { shape: 'cylinder', radius: 0.015, height: 0.25, offset: [-0.75, 0.7, 0], material: { ...metal, metalness: Math.max(0.8, metal.metalness ?? 0) }, name: 'faucet' },
      ];
    case 'treatment-table':
      return [
        { shape: 'box', size: [1.6, 0.5, 0.62], offset: [0, 0.32, 0], material: { ...mat, texture: 'wood' }, castShadow: true, name: 'base' },
        { shape: 'box', size: [1.9, 0.14, 0.75], offset: [0, 0.64, 0], bevel: 0.05, material: { ...fabric, color: '#e8e2d4' }, name: 'pad' },
        { shape: 'cylinder', radius: 0.1, height: 0.07, offset: [0.95, 0.66, 0], rotate: [0, 0, Math.PI / 2], material: { ...fabric, color: '#ddd6c6' }, name: 'face-cradle' },
      ];
    case 'tatami':
      return [{ shape: 'box', size: [0.9, 0.045, 1.8], offset: [0, 0.0225, 0], material: { color: '#b9a97e', roughness: 0.95, texture: 'fabric' }, name: 'tatami' }];
    case 'low-table':
      return [
        { shape: 'box', size: [1.0, 0.05, 0.6], offset: [0, 0.32, 0], material: { ...mat, color: '#4a3a2a', texture: 'wood', roughness: 0.4 }, castShadow: true, name: 'top' },
        { shape: 'box', size: [0.9, 0.3, 0.05], offset: [0, 0.15, -0.25], material: { ...mat, color: '#4a3a2a' }, name: 'side' },
        { shape: 'box', size: [0.9, 0.3, 0.05], offset: [0, 0.15, 0.25], material: { ...mat, color: '#4a3a2a' }, name: 'side' },
      ];
    case 'coffee-table':
      return [
        { shape: 'box', size: [1.1, 0.045, 0.6], offset: [0, 0.4, 0], material: { ...mat, texture: 'wood' }, castShadow: true, name: 'top' },
        { shape: 'box', size: [0.05, 0.38, 0.05], offset: [-0.48, 0.19, -0.24], material: metal, name: 'leg' },
        { shape: 'box', size: [0.05, 0.38, 0.05], offset: [0.48, 0.19, -0.24], material: metal, name: 'leg' },
        { shape: 'box', size: [0.05, 0.38, 0.05], offset: [-0.48, 0.19, 0.24], material: metal, name: 'leg' },
        { shape: 'box', size: [0.05, 0.38, 0.05], offset: [0.48, 0.19, 0.24], material: metal, name: 'leg' },
      ];
    case 'desk':
      return [
        { shape: 'box', size: [1.4, 0.04, 0.7], offset: [0, 0.73, 0], material: { ...mat, texture: 'wood' }, castShadow: true, name: 'top' },
        { shape: 'box', size: [0.05, 0.71, 0.65], offset: [-0.66, 0.355, 0], material: { ...mat, texture: 'wood' }, name: 'side' },
        { shape: 'box', size: [0.05, 0.71, 0.65], offset: [0.66, 0.355, 0], material: { ...mat, texture: 'wood' }, name: 'side' },
      ];
    case 'cushion':
      return [{ shape: 'box', size: [0.55, 0.12, 0.55], offset: [0, 0.06, 0], bevel: 0.04, material: accent, name: 'cushion' }];
    case 'plinth':
      return [{ shape: 'box', size: [0.45, 1.1, 0.45], offset: [0, 0.55, 0], material: { color: '#e9e6e0', roughness: 0.6 }, castShadow: true, name: 'plinth' }];
    case 'vanity':
      return [
        { shape: 'box', size: [1.2, 0.82, 0.55], offset: [0, 0.41, 0], material: { ...mat, texture: 'wood' }, castShadow: true, name: 'cabinet' },
        { shape: 'lathe', profile: [[0.02, 0], [0.19, 0.02], [0.21, 0.13]], offset: [0, 0.83, 0], material: { color: '#ece8e0', roughness: 0.25 }, name: 'basin' },
        { shape: 'cylinder', radius: 0.012, height: 0.2, offset: [0, 0.92, -0.2], material: { ...metal, metalness: Math.max(0.8, metal.metalness ?? 0) }, name: 'tap' },
      ];
    case 'sconce':
      return [
        { shape: 'box', size: [0.08, 0.24, 0.1], offset: [0, 0, 0], material: metal, name: 'mount' },
        { shape: 'sphere', radius: 0.06, offset: [0, 0.02, 0.09], material: { color: '#ffd9a0', emissive: '#ffc078', emissiveIntensity: 1.4, roughness: 0.4 }, name: 'glow' },
      ];
    case 'mirror':
      return [{ shape: 'box', size: [1.0, 0.9, 0.03], offset: [0, 0, 0], material: { color: '#dfe4e8', metalness: 0.95, roughness: 0.05 }, name: 'mirror' }];
    case 'wall-shelf':
      return [
        { shape: 'box', size: [1.4, 0.04, 0.25], offset: [0, 0, 0], material: { ...mat, texture: 'wood' }, name: 'plank' },
        { shape: 'box', size: [1.4, 0.04, 0.25], offset: [0, 0.36, 0], material: { ...mat, texture: 'wood' }, name: 'plank' },
        { shape: 'cylinder', radius: 0.035, height: 0.22, offset: [-0.4, 0.13, 0], material: { color: '#3a4a3c', transmission: 0.3, opacity: 0.7, roughness: 0.15 }, name: 'bottle' },
        { shape: 'cylinder', radius: 0.035, height: 0.2, offset: [0.15, 0.12, 0], material: { color: '#5a4028', transmission: 0.3, opacity: 0.7, roughness: 0.15 }, name: 'bottle' },
        { shape: 'cylinder', radius: 0.03, height: 0.24, offset: [0.5, 0.14, 0], material: { color: '#2e4a5b', transmission: 0.3, opacity: 0.7, roughness: 0.15 }, name: 'bottle' },
      ];
    case 'candle':
      return [
        { shape: 'cylinder', radius: 0.035, height: 0.2, offset: [0, 0.1, 0], material: { color: '#efe6d3', roughness: 0.5 }, name: 'wax' },
        { shape: 'sphere', radius: 0.018, offset: [0, 0.22, 0], material: { color: '#ffd9a0', emissive: '#ff9a3c', emissiveIntensity: 2.0, roughness: 0.4 }, name: 'flame' },
      ];
    case 'rug':
      return [{ shape: 'box', size: [2.4, 0.02, 1.7], offset: [0, 0.01, 0], material: accent, name: 'rug' }];
    case 'island':
      return [
        { shape: 'box', size: [2.0, 0.9, 0.9], offset: [0, 0.45, 0], material: { ...mat, roughness: 0.5 }, castShadow: true, name: 'body' },
        { shape: 'box', size: [2.15, 0.06, 1.0], offset: [0, 0.93, 0], material: stone, castShadow: true, name: 'top' },
      ];
    case 'counter-run': {
      const L = Math.max(1.6, span ?? 2.4);
      return [
        { shape: 'box', size: [L, 0.85, 0.62], offset: [0, 0.425, 0], material: { ...mat, roughness: 0.6 }, castShadow: true, name: 'cabinets' },
        { shape: 'box', size: [L + 0.06, 0.05, 0.65], offset: [0, 0.875, 0], material: stone, castShadow: true, name: 'top' },
        { shape: 'box', size: [0.5, 0.04, 0.35], offset: [-L * 0.3, 0.9, 0], material: { color: '#8a8f92', metalness: 0.7, roughness: 0.3 }, name: 'sink' },
        { shape: 'box', size: [0.6, 0.02, 0.45], offset: [L * 0.3, 0.9, 0], material: { color: '#26262a', roughness: 0.3 }, name: 'cooktop' },
      ];
    }
    // ══ S3 catalog — seating ══
    case 'sectional':
      return [
        { shape: 'box', size: [2.6, 0.4, 0.95], offset: [0, 0.2, 0], material: fabric, castShadow: true, name: 'seat' },
        { shape: 'box', size: [2.6, 0.5, 0.22], offset: [0, 0.6, -0.37], material: fabric, name: 'back' },
        { shape: 'box', size: [0.65, 0.4, 1.6], offset: [0.98, 0.2, 0.32], material: fabric, castShadow: true, name: 'chaise' },
        { shape: 'box', size: [0.22, 0.55, 0.95], offset: [-1.19, 0.52, 0], material: fabric, name: 'arm' },
        { shape: 'box', size: [0.6, 0.16, 0.4], offset: [-0.7, 0.46, -0.25], bevel: 0.04, material: accent, name: 'pillow' },
        { shape: 'box', size: [0.6, 0.16, 0.4], offset: [0.4, 0.46, -0.25], bevel: 0.04, material: accent, name: 'pillow' },
      ];
    case 'lounge-chair':
      return [
        { shape: 'box', size: [0.7, 0.38, 0.7], offset: [0, 0.19, 0], material: fabric, castShadow: true, name: 'seat' },
        { shape: 'box', size: [0.7, 0.55, 0.16], offset: [0, 0.62, -0.28], rotate: [-0.12, 0, 0], material: fabric, name: 'back' },
        { shape: 'box', size: [0.14, 0.5, 0.7], offset: [-0.33, 0.42, 0], material: fabric, name: 'arm' },
        { shape: 'box', size: [0.14, 0.5, 0.7], offset: [0.33, 0.42, 0], material: fabric, name: 'arm' },
        { shape: 'cylinder', radius: 0.025, height: 0.16, offset: [-0.3, 0.08, 0.3], material: { ...mat, texture: 'wood' }, name: 'leg' },
        { shape: 'cylinder', radius: 0.025, height: 0.16, offset: [0.3, 0.08, 0.3], material: { ...mat, texture: 'wood' }, name: 'leg' },
      ];
    case 'banquette':
      return [
        { shape: 'box', size: [1.8, 0.45, 0.55], offset: [0, 0.225, 0], material: { ...mat, texture: 'wood' }, castShadow: true, name: 'base' },
        { shape: 'box', size: [1.74, 0.1, 0.5], offset: [0, 0.5, 0.02], bevel: 0.03, material: fabric, name: 'cushion' },
        { shape: 'box', size: [1.8, 0.5, 0.12], offset: [0, 0.78, -0.22], material: fabric, name: 'back' },
      ];
    case 'booth':
      return [
        { shape: 'box', size: [1.5, 0.5, 0.45], offset: [0, 0.25, -0.45], material: { ...mat, texture: 'wood' }, castShadow: true, name: 'bench-a' },
        { shape: 'box', size: [1.5, 0.6, 0.12], offset: [0, 0.78, -0.66], material: fabric, name: 'back-a' },
        { shape: 'box', size: [1.5, 0.5, 0.45], offset: [0, 0.25, 0.45], material: { ...mat, texture: 'wood' }, castShadow: true, name: 'bench-b' },
        { shape: 'box', size: [1.5, 0.6, 0.12], offset: [0, 0.78, 0.66], material: fabric, name: 'back-b' },
        { shape: 'box', size: [1.2, 0.05, 0.6], offset: [0, 0.72, 0], material: { ...mat, texture: 'wood' }, castShadow: true, name: 'table' },
        { shape: 'cylinder', radius: 0.05, height: 0.7, offset: [0, 0.36, 0], material: metal, name: 'pedestal' },
      ];
    case 'ottoman':
      return [
        { shape: 'box', size: [0.6, 0.32, 0.6], offset: [0, 0.2, 0], bevel: 0.06, material: fabric, castShadow: true, name: 'body' },
        { shape: 'cylinder', radius: 0.02, height: 0.08, offset: [-0.24, 0.04, -0.24], material: { ...mat, texture: 'wood' }, name: 'foot' },
        { shape: 'cylinder', radius: 0.02, height: 0.08, offset: [0.24, 0.04, 0.24], material: { ...mat, texture: 'wood' }, name: 'foot' },
      ];
    case 'bench':
      return [
        { shape: 'box', size: [1.4, 0.07, 0.38], offset: [0, 0.42, 0], material: { ...mat, texture: 'wood' }, castShadow: true, name: 'seat' },
        { shape: 'box', size: [0.07, 0.4, 0.34], offset: [-0.62, 0.2, 0], material: { ...mat, texture: 'wood' }, name: 'leg' },
        { shape: 'box', size: [0.07, 0.4, 0.34], offset: [0.62, 0.2, 0], material: { ...mat, texture: 'wood' }, name: 'leg' },
      ];
    // ══ S3 catalog — tables & case goods ══
    case 'side-table':
      return [
        { shape: 'cylinder', radius: 0.24, height: 0.04, offset: [0, 0.53, 0], material: { ...mat, texture: 'wood' }, castShadow: true, name: 'top' },
        { shape: 'cylinder', radius: 0.03, height: 0.5, offset: [0, 0.27, 0], material: metal, name: 'stem' },
        { shape: 'cylinder', radius: 0.18, height: 0.025, offset: [0, 0.0125, 0], material: metal, name: 'foot' },
      ];
    case 'bistro-table':
      return [
        { shape: 'cylinder', radius: 0.35, height: 0.045, offset: [0, 0.73, 0], material: { ...mat, texture: 'wood' }, castShadow: true, name: 'top' },
        { shape: 'cylinder', radius: 0.035, height: 0.7, offset: [0, 0.36, 0], material: metal, name: 'pedestal' },
        { shape: 'lathe', profile: [[0.02, 0], [0.28, 0.03], [0.05, 0.06]], offset: [0, 0, 0], material: metal, name: 'foot' },
      ];
    case 'console':
      return [
        { shape: 'box', size: [1.4, 0.05, 0.4], offset: [0, 0.76, 0], material: { ...mat, texture: 'wood' }, castShadow: true, name: 'top' },
        { shape: 'box', size: [0.06, 0.72, 0.36], offset: [-0.64, 0.38, 0], material: { ...mat, texture: 'wood' }, name: 'side' },
        { shape: 'box', size: [0.06, 0.72, 0.36], offset: [0.64, 0.38, 0], material: { ...mat, texture: 'wood' }, name: 'side' },
        { shape: 'box', size: [1.24, 0.04, 0.34], offset: [0, 0.24, 0], material: { ...mat, texture: 'wood' }, name: 'shelf' },
      ];
    case 'credenza':
      return [
        { shape: 'box', size: [1.6, 0.6, 0.45], offset: [0, 0.38, 0], material: { ...mat, texture: 'wood' }, castShadow: true, name: 'body' },
        { shape: 'box', size: [1.64, 0.04, 0.48], offset: [0, 0.7, 0], material: stone, name: 'top' },
        { shape: 'box', size: [0.02, 0.4, 0.02], offset: [0, 0.38, 0.22], material: { color: '#1c1a18', roughness: 0.6 }, name: 'seam' },
        { shape: 'cylinder', radius: 0.015, height: 0.14, offset: [-0.7, 0.07, -0.15], material: metal, name: 'leg' },
        { shape: 'cylinder', radius: 0.015, height: 0.14, offset: [0.7, 0.07, 0.15], material: metal, name: 'leg' },
      ];
    case 'wardrobe':
      return [
        { shape: 'box', size: [1.6, 1.9, 0.6], offset: [0, 0.97, 0], material: { ...mat, texture: 'wood' }, castShadow: true, name: 'body' },
        { shape: 'box', size: [0.02, 1.7, 0.02], offset: [0, 0.95, 0.3], material: { color: '#1c1a18', roughness: 0.6 }, name: 'seam' },
        { shape: 'sphere', radius: 0.02, offset: [-0.06, 1.0, 0.31], material: metal, name: 'knob' },
        { shape: 'sphere', radius: 0.02, offset: [0.06, 1.0, 0.31], material: metal, name: 'knob' },
      ];
    case 'dresser':
      return [
        { shape: 'box', size: [1.2, 0.8, 0.5], offset: [0, 0.44, 0], material: { ...mat, texture: 'wood' }, castShadow: true, name: 'body' },
        { shape: 'box', size: [1.1, 0.02, 0.03], offset: [0, 0.56, 0.26], material: metal, name: 'pull' },
        { shape: 'box', size: [1.1, 0.02, 0.03], offset: [0, 0.3, 0.26], material: metal, name: 'pull' },
        { shape: 'box', size: [1.24, 0.04, 0.54], offset: [0, 0.86, 0], material: { ...mat, texture: 'wood' }, name: 'top' },
      ];
    case 'filing-cabinet':
      return [
        { shape: 'box', size: [0.45, 1.28, 0.6], offset: [0, 0.65, 0], material: { color: '#8f9296', metalness: 0.6, roughness: 0.4 }, castShadow: true, name: 'body' },
        { shape: 'box', size: [0.3, 0.03, 0.02], offset: [0, 0.95, 0.31], material: metal, name: 'pull' },
        { shape: 'box', size: [0.3, 0.03, 0.02], offset: [0, 0.55, 0.31], material: metal, name: 'pull' },
      ];
    // ══ S3 catalog — kitchen, bar & serve ══
    case 'back-bar':
      return [
        { shape: 'box', size: [2.0, 0.06, 0.35], offset: [0, 0.1, 0], material: { ...mat, texture: 'wood' }, name: 'shelf' },
        { shape: 'box', size: [2.0, 0.06, 0.35], offset: [0, 0.5, 0], material: { ...mat, texture: 'wood' }, name: 'shelf' },
        { shape: 'box', size: [2.0, 0.9, 0.04], offset: [0, 0.42, -0.17], material: { color: '#dfe4e8', metalness: 0.9, roughness: 0.1 }, name: 'mirror' },
        ...[-0.7, -0.25, 0.2, 0.65].map((x, i): Part => ({ shape: 'cylinder', radius: 0.035, height: 0.26, offset: [x, 0.29, 0.05], material: { color: ['#3a4a3c', '#5a4028', '#2e4a5b', '#6b3a2a'][i], transmission: 0.3, opacity: 0.75, roughness: 0.15 }, name: 'bottle' })),
      ];
    case 'wine-rack':
      return [
        { shape: 'box', size: [0.9, 1.8, 0.35], offset: [0, 0.9, 0], material: { ...mat, texture: 'wood' }, castShadow: true, name: 'frame' },
        ...[0.35, 0.65, 0.95, 1.25, 1.55].flatMap((y): Part[] =>
          [-0.25, 0.0, 0.25].map((x): Part => ({ shape: 'cylinder', radius: 0.04, height: 0.28, offset: [x, y, 0.02], rotate: [Math.PI / 2, 0, 0], material: { color: '#2c3a2c', roughness: 0.2 }, name: 'bottle' }))),
      ];
    case 'range':
      return [
        { shape: 'box', size: [0.7, 0.9, 0.65], offset: [0, 0.45, 0], material: { color: '#3a3a3c', metalness: 0.6, roughness: 0.35 }, castShadow: true, name: 'body' },
        { shape: 'box', size: [0.64, 0.03, 0.58], offset: [0, 0.92, 0], material: { color: '#1c1c1e', roughness: 0.3 }, name: 'hob' },
        { shape: 'cylinder', radius: 0.09, height: 0.015, offset: [-0.15, 0.94, -0.12], material: { color: '#101012', roughness: 0.4 }, name: 'burner' },
        { shape: 'cylinder', radius: 0.09, height: 0.015, offset: [0.15, 0.94, 0.12], material: { color: '#101012', roughness: 0.4 }, name: 'burner' },
        { shape: 'box', size: [0.6, 0.04, 0.02], offset: [0, 0.55, 0.34], material: metal, name: 'handle' },
      ];
    case 'espresso':
      return [
        { shape: 'box', size: [0.42, 0.42, 0.4], offset: [0, 0.21, 0], material: { ...metal, roughness: 0.3 }, castShadow: true, name: 'body' },
        { shape: 'box', size: [0.3, 0.1, 0.26], offset: [0, 0.05, 0.12], material: { color: '#1c1c1e', roughness: 0.4 }, name: 'tray' },
        { shape: 'cylinder', radius: 0.03, height: 0.12, offset: [0, 0.14, 0.2], rotate: [0.5, 0, 0], material: { color: '#3a2e24', roughness: 0.5 }, name: 'portafilter' },
      ];
    case 'display-case':
      return [
        { shape: 'box', size: [1.2, 0.55, 0.6], offset: [0, 0.275, 0], material: { ...mat, texture: 'wood' }, castShadow: true, name: 'base' },
        { shape: 'box', size: [1.16, 0.5, 0.56], offset: [0, 0.82, 0], material: { color: '#e8ecec', transmission: 0.8, opacity: 0.35, roughness: 0.08 }, name: 'glass' },
        { shape: 'box', size: [1.1, 0.04, 0.5], offset: [0, 0.58, 0], material: { ...mat, texture: 'wood' }, name: 'deck' },
      ];
    case 'host-stand':
      return [
        { shape: 'box', size: [0.5, 0.95, 0.45], offset: [0, 0.475, 0], rotate: [0, 0, 0], material: { ...mat, texture: 'wood' }, castShadow: true, name: 'body' },
        { shape: 'box', size: [0.52, 0.05, 0.48], offset: [0, 1.05, 0.03], rotate: [-0.18, 0, 0], material: { ...mat, texture: 'wood' }, name: 'slant' },
      ];
    case 'reception':
      return [
        { shape: 'box', size: [2.2, 1.0, 0.7], offset: [0, 0.5, 0], material: { ...mat, roughness: 0.5 }, castShadow: true, name: 'counter' },
        { shape: 'box', size: [2.3, 0.06, 0.8], offset: [0, 1.03, 0], material: stone, castShadow: true, name: 'top' },
        { shape: 'box', size: [2.2, 0.12, 0.02], offset: [0, 0.85, 0.36], material: metal, name: 'trim' },
      ];
    case 'cart':
      return [
        { shape: 'box', size: [0.75, 0.05, 0.45], offset: [0, 0.75, 0], material: { ...mat, texture: 'wood' }, name: 'top-shelf' },
        { shape: 'box', size: [0.75, 0.05, 0.45], offset: [0, 0.4, 0], material: { ...mat, texture: 'wood' }, name: 'low-shelf' },
        { shape: 'cylinder', radius: 0.015, height: 0.75, offset: [-0.34, 0.375, -0.19], material: metal, name: 'post' },
        { shape: 'cylinder', radius: 0.015, height: 0.75, offset: [0.34, 0.375, 0.19], material: metal, name: 'post' },
        { shape: 'cylinder', radius: 0.05, height: 0.02, offset: [-0.34, 0.05, -0.19], rotate: [Math.PI / 2, 0, 0], material: { color: '#1c1c1e', roughness: 0.7 }, name: 'wheel' },
        { shape: 'cylinder', radius: 0.05, height: 0.02, offset: [0.34, 0.05, 0.19], rotate: [Math.PI / 2, 0, 0], material: { color: '#1c1c1e', roughness: 0.7 }, name: 'wheel' },
      ];
    // ══ S3 catalog — bath ══
    case 'shower':
      return [
        { shape: 'box', size: [0.9, 0.06, 0.9], offset: [0, 0.03, 0], material: { color: '#e8e6e0', roughness: 0.3 }, name: 'tray' },
        { shape: 'box', size: [0.86, 1.95, 0.03], offset: [0, 1.0, -0.43], material: { color: '#dfe4e8', transmission: 0.7, opacity: 0.4, roughness: 0.1 }, name: 'glass-back' },
        { shape: 'box', size: [0.03, 1.95, 0.86], offset: [-0.43, 1.0, 0], material: { color: '#dfe4e8', transmission: 0.7, opacity: 0.4, roughness: 0.1 }, name: 'glass-side' },
        { shape: 'cylinder', radius: 0.012, height: 0.5, offset: [0, 1.85, -0.38], material: { ...metal, metalness: Math.max(0.8, metal.metalness ?? 0) }, name: 'arm' },
        { shape: 'cylinder', radius: 0.09, height: 0.02, offset: [0, 1.62, -0.38], material: { ...metal, metalness: Math.max(0.8, metal.metalness ?? 0) }, name: 'head' },
      ];
    case 'toilet':
      return [
        { shape: 'box', size: [0.4, 0.4, 0.65], offset: [0, 0.2, 0], material: { color: '#ece8e0', roughness: 0.25, clearcoat: 0.3 }, castShadow: true, name: 'bowl' },
        { shape: 'box', size: [0.42, 0.06, 0.5], offset: [0, 0.42, 0.05], material: { color: '#e8e4dc', roughness: 0.3 }, name: 'seat' },
        { shape: 'box', size: [0.42, 0.4, 0.14], offset: [0, 0.6, -0.27], material: { color: '#ece8e0', roughness: 0.25 }, name: 'tank' },
      ];
    case 'towel-rail':
      return [
        { shape: 'cylinder', radius: 0.015, height: 0.6, offset: [0, 0, 0.06], rotate: [0, 0, Math.PI / 2], material: { ...metal, metalness: Math.max(0.8, metal.metalness ?? 0) }, name: 'rail' },
        { shape: 'box', size: [0.36, 0.5, 0.02], offset: [0, -0.22, 0.08], material: fabric, name: 'towel' },
      ];
    // ══ S3 catalog — light ══
    case 'chandelier':
      return [
        { shape: 'cylinder', radius: 0.01, height: 0.4, offset: [0, 0.55, 0], material: metal, name: 'chain' },
        { shape: 'lathe', profile: [[0.02, 0], [0.3, 0.06], [0.34, 0.12], [0.12, 0.22]], offset: [0, 0.05, 0], material: metal, castShadow: true, name: 'frame' },
        ...[0, 1, 2, 3, 4, 5].map((i): Part => {
          const a = (i / 6) * Math.PI * 2;
          return { shape: 'sphere', radius: 0.035, offset: [Math.cos(a) * 0.28, 0.14, Math.sin(a) * 0.28], material: { color: '#ffd9a0', emissive: '#ffbe78', emissiveIntensity: 1.6, roughness: 0.4 }, name: 'candle' };
        }),
      ];
    case 'table-lamp':
      return [
        { shape: 'cylinder', radius: 0.08, height: 0.02, offset: [0, 0.01, 0], material: metal, name: 'foot' },
        { shape: 'cylinder', radius: 0.012, height: 0.28, offset: [0, 0.16, 0], material: metal, name: 'stem' },
        { shape: 'lathe', profile: [[0.05, 0], [0.13, 0.03], [0.09, 0.16], [0.05, 0.18]], offset: [0, 0.28, 0], material: fabric, name: 'shade' },
        { shape: 'sphere', radius: 0.025, offset: [0, 0.3, 0], material: { color: '#ffd9a0', emissive: '#ffbe78', emissiveIntensity: 1.5, roughness: 0.4 }, name: 'glow' },
      ];
    // ══ S3 catalog — decor & dressing ══
    case 'curtain':
      return [
        { shape: 'cylinder', radius: 0.015, height: 1.9, offset: [0, 1.15, 0], rotate: [0, 0, Math.PI / 2], material: metal, name: 'rod' },
        { shape: 'box', size: [0.72, 2.3, 0.1], offset: [-0.48, 0, 0], bevel: 0.03, material: fabric, name: 'panel' },
        { shape: 'box', size: [0.72, 2.3, 0.1], offset: [0.48, 0, 0], bevel: 0.03, material: fabric, name: 'panel' },
      ];
    case 'art':
      return [
        { shape: 'box', size: [0.86, 1.06, 0.045], offset: [0, 0, 0], material: { ...mat, color: '#4a3a28', texture: 'wood' }, name: 'frame' },
        { shape: 'box', size: [0.76, 0.96, 0.05], offset: [0, 0, 0.004], material: accent, name: 'canvas' },
      ];
    case 'planter':
      return [
        { shape: 'lathe', profile: [[0.12, 0], [0.2, 0.05], [0.16, 0.42]], offset: [0, 0, 0], material: { color: '#9a8f80', roughness: 0.7 }, name: 'pot' },
        { shape: 'sphere', radius: 0.22, offset: [0, 0.6, 0], material: { color: '#3d5a38', roughness: 0.9 }, name: 'foliage' },
      ];
    case 'floor-vase':
      return [
        { shape: 'lathe', profile: [[0.1, 0], [0.18, 0.1], [0.13, 0.5], [0.07, 0.65]], offset: [0, 0, 0], material: { color: '#b8ac98', roughness: 0.4, clearcoat: 0.25 }, castShadow: true, name: 'vase' },
        { shape: 'cylinder', radius: 0.008, height: 0.5, offset: [0.02, 0.85, 0], rotate: [0, 0, 0.12], material: { color: '#4a5a3c', roughness: 0.9 }, name: 'stem' },
      ];
    case 'divider':
      return [
        { shape: 'box', size: [0.52, 1.7, 0.04], offset: [-0.53, 0.87, 0], material: { ...fabric, color: '#e6ddc9' }, name: 'panel' },
        { shape: 'box', size: [0.52, 1.7, 0.04], offset: [0, 0.87, 0.06], rotate: [0, 0.35, 0], material: { ...fabric, color: '#ddd2ba' }, name: 'panel' },
        { shape: 'box', size: [0.52, 1.7, 0.04], offset: [0.5, 0.87, 0.16], rotate: [0, 0.7, 0], material: { ...fabric, color: '#e6ddc9' }, name: 'panel' },
        { shape: 'box', size: [1.6, 0.06, 0.05], offset: [0, 1.72, 0.05], material: { ...mat, texture: 'wood' }, name: 'rail' },
      ];
    case 'piano':
      return [
        { shape: 'box', size: [1.5, 1.15, 0.6], offset: [0, 0.65, -0.05], material: { color: '#1e1a18', roughness: 0.3, clearcoat: 0.5 }, castShadow: true, name: 'body' },
        { shape: 'box', size: [1.4, 0.05, 0.28], offset: [0, 0.85, 0.32], material: { color: '#ece8e0', roughness: 0.3 }, name: 'keys' },
        { shape: 'box', size: [1.5, 0.08, 0.6], offset: [0, 1.25, -0.05], material: { color: '#16120e', roughness: 0.25, clearcoat: 0.6 }, name: 'lid' },
        { shape: 'cylinder', radius: 0.035, height: 0.5, offset: [-0.65, 0.25, 0.25], material: { color: '#1e1a18', roughness: 0.3 }, name: 'leg' },
        { shape: 'cylinder', radius: 0.035, height: 0.5, offset: [0.65, 0.25, 0.25], material: { color: '#1e1a18', roughness: 0.3 }, name: 'leg' },
      ];
    // ══ S3 catalog — retail ══
    case 'clothes-rack':
      return [
        { shape: 'cylinder', radius: 0.02, height: 1.55, offset: [-0.55, 0.78, 0], material: metal, name: 'post' },
        { shape: 'cylinder', radius: 0.02, height: 1.55, offset: [0.55, 0.78, 0], material: metal, name: 'post' },
        { shape: 'cylinder', radius: 0.015, height: 1.14, offset: [0, 1.5, 0], rotate: [0, 0, Math.PI / 2], material: metal, name: 'rail' },
        { shape: 'box', size: [0.55, 0.05, 0.45], offset: [-0.55, 0.03, 0], material: metal, name: 'foot' },
        { shape: 'box', size: [0.55, 0.05, 0.45], offset: [0.55, 0.03, 0], material: metal, name: 'foot' },
        ...[-0.35, -0.12, 0.12, 0.34].map((x, i): Part => ({ shape: 'box', size: [0.16, 0.85, 0.04], offset: [x, 1.05, 0], material: { ...fabric, color: ['#6a5a4a', '#3d4a5a', '#5a4a5a', '#4a5a48'][i] }, name: 'garment' })),
      ];
    case 'display-bin':
      return [
        { shape: 'box', size: [1.2, 0.5, 0.6], offset: [0, 0.35, 0], rotate: [0.12, 0, 0], material: { ...mat, texture: 'wood' }, castShadow: true, name: 'bin' },
        { shape: 'box', size: [0.07, 0.4, 0.56], offset: [-0.55, 0.2, 0], material: { ...mat, texture: 'wood' }, name: 'leg' },
        { shape: 'box', size: [0.07, 0.4, 0.56], offset: [0.55, 0.2, 0], material: { ...mat, texture: 'wood' }, name: 'leg' },
        ...[-0.4, -0.15, 0.1, 0.35].map((x, i): Part => ({ shape: 'box', size: [0.2, 0.28, 0.02], offset: [x, 0.72, 0.1 - i * 0.04], rotate: [0.2, 0, 0], material: { color: ['#8a4a3a', '#3a5a6a', '#6a5a3a', '#4a3a5a'][i], roughness: 0.7 }, name: 'record' })),
      ];
    case 'mannequin':
      return [
        { shape: 'cylinder', radius: 0.16, height: 0.02, offset: [0, 0.01, 0], material: metal, name: 'base' },
        { shape: 'cylinder', radius: 0.015, height: 0.55, offset: [0, 0.3, 0], material: metal, name: 'stand' },
        { shape: 'capsule', radius: 0.16, height: 0.55, offset: [0, 1.1, 0], material: { color: '#d6cdbf', roughness: 0.7 }, castShadow: true, name: 'torso' },
        { shape: 'sphere', radius: 0.09, offset: [0, 1.55, 0], material: { color: '#d6cdbf', roughness: 0.7 }, name: 'head' },
      ];
    // ══ S3 catalog — studio / workshop / office ══
    case 'workbench':
      return [
        { shape: 'box', size: [1.8, 0.08, 0.75], offset: [0, 0.88, 0], material: { ...mat, texture: 'wood' }, castShadow: true, name: 'top' },
        { shape: 'box', size: [0.08, 0.84, 0.7], offset: [-0.82, 0.44, 0], material: { ...mat, texture: 'wood' }, name: 'leg' },
        { shape: 'box', size: [0.08, 0.84, 0.7], offset: [0.82, 0.44, 0], material: { ...mat, texture: 'wood' }, name: 'leg' },
        { shape: 'box', size: [1.56, 0.06, 0.65], offset: [0, 0.25, 0], material: { ...mat, texture: 'wood' }, name: 'low-shelf' },
        { shape: 'box', size: [0.4, 0.18, 0.3], offset: [-0.5, 0.99, -0.1], material: { color: '#8f9296', metalness: 0.5, roughness: 0.4 }, name: 'vice' },
      ];
    case 'pegboard':
      return [
        { shape: 'box', size: [1.6, 1.1, 0.04], offset: [0, 0, 0], material: { color: '#a8926e', roughness: 0.8, texture: 'grain' }, name: 'board' },
        ...[-0.5, -0.1, 0.3, 0.6].map((x, i): Part => ({ shape: 'box', size: [0.08, 0.3 - i * 0.04, 0.03], offset: [x, 0.15 - (i % 2) * 0.3, 0.035], material: { color: '#4a4844', metalness: 0.6, roughness: 0.4 }, name: 'tool' })),
      ];
    case 'whiteboard':
      return [
        { shape: 'box', size: [1.8, 1.2, 0.05], offset: [0, 0, 0], material: { color: '#f2f0ea', roughness: 0.25, clearcoat: 0.3 }, name: 'board' },
        { shape: 'box', size: [1.86, 0.05, 0.07], offset: [0, -0.63, 0.01], material: metal, name: 'tray' },
        { shape: 'box', size: [1.86, 1.26, 0.02], offset: [0, 0, -0.02], material: { ...mat, texture: 'wood' }, name: 'frame' },
      ];
    case 'easel':
      return [
        { shape: 'cylinder', radius: 0.025, height: 1.7, offset: [-0.28, 0.85, 0], rotate: [0, 0, 0.16], material: { ...mat, texture: 'wood' }, name: 'leg' },
        { shape: 'cylinder', radius: 0.025, height: 1.7, offset: [0.28, 0.85, 0], rotate: [0, 0, -0.16], material: { ...mat, texture: 'wood' }, name: 'leg' },
        { shape: 'cylinder', radius: 0.025, height: 1.6, offset: [0, 0.8, -0.22], rotate: [-0.25, 0, 0], material: { ...mat, texture: 'wood' }, name: 'rear-leg' },
        { shape: 'box', size: [0.6, 0.75, 0.03], offset: [0, 1.05, 0.08], rotate: [-0.08, 0, 0], material: { ...accent, texture: 'fabric' }, castShadow: true, name: 'canvas' },
      ];
    // ══ S3 catalog — structure ══
    case 'column':
      return [
        { shape: 'cylinder', radius: 0.16, height: 2.6, offset: [0, 1.3, 0], material: { ...stone, roughness: Math.max(0.5, stone.roughness) }, castShadow: true, name: 'shaft' },
        { shape: 'box', size: [0.42, 0.1, 0.42], offset: [0, 0.05, 0], material: stone, name: 'base' },
        { shape: 'box', size: [0.42, 0.12, 0.42], offset: [0, 2.62, 0], material: stone, name: 'capital' },
      ];
    case 'beam':
      return [{ shape: 'box', size: [3.0, 0.24, 0.18], offset: [0, 0, 0], material: { ...mat, texture: 'wood', roughness: 0.7 }, castShadow: true, name: 'beam' }];
    case 'stair': {
      const steps: Part[] = [];
      const tread = 2.8 / 14, rise = 2.6 / 14;
      for (let s = 0; s < 14; s++)
        steps.push({ shape: 'box', size: [1, .05, tread], offset: [0, rise * (s + 1) - .025, 1.4 - (s + .5) * tread], material: { ...mat, texture: 'wood' }, castShadow: true, name: `step-${s}` });
      return [
        ...steps,
        ...[-.48, .48].map((x): Part => ({ shape: 'box', size: [.05, .23, Math.hypot(2.8, 2.6)], offset: [x, 1.27, 0],
          rotate: [Math.atan2(2.6, 2.8), 0, 0], material: { ...mat, texture: 'wood' }, name: 'stringer' })),
      ];
    }
    case 'railing':
      return [
        { shape: 'box', size: [2.0, 0.06, 0.08], offset: [0, 0.98, 0], material: { ...mat, texture: 'wood' }, name: 'handrail' },
        ...[-0.9, -0.45, 0, 0.45, 0.9].map((x): Part => ({ shape: 'cylinder', radius: 0.015, height: 0.95, offset: [x, 0.5, 0], material: metal, name: 'baluster' })),
      ];
    default:
      return [];
  }
}

// scene-vocab concepts → reuse the semantic catalog shapes
const VOCAB_NAME: Record<string, string> = {
  chair: 'chair', stool: 'stool', bar: 'bar', shelf: 'shelf', pendant: 'pendant',
  fridge: 'fridge', sign: 'sign', table: 'table', plant: 'plant',
};

export function furnishingParts(concept: string, mats: SpaceMats, span?: number): Part[] {
  const fc = FURNISH[concept];
  if (fc?.cat) {
    const entry = CATALOG.find((c) => c.concept === fc.cat);
    if (entry) return catalogParts(entry, mats.base);
  }
  const built = spaceParts(concept, mats, span);
  if (built.length) return built;
  if (fc?.node && VOCAB_NAME[fc.node]) {
    // fixtures render in the resolved metal, furniture in the wood tone
    const nodeMat = concept === 'pendant' ? mats.metal : mats.base;
    const o: WorldObject = { id: 'furnish', kind: 'object', name: VOCAB_NAME[fc.node], descriptors: [] };
    return shapePartsFor(o, nodeMat);
  }
  // honest default — a considered box, same rule as the scene vocab
  const s = fc?.size ?? [0.5, 0.5, 0.5];
  return [{ shape: 'box', size: [s[0] || 0.5, s[1], s[2]], offset: [0, s[1] / 2, 0], material: mats.base, castShadow: true, name: concept }];
}

// ══ DNA → materials + light ══════════════════════════════════

/** S2 §6 — the shell's wall/floor/ceiling come from the tagged
    material library: prompt-named ids first, then the vibe pool, then
    the room-type default. Roughness/texture are real PBR picks now. */
function shellMaterials(spec: SpaceSpec, words: string[]): { wall: MaterialSpec; floor: MaterialSpec; ceiling: MaterialSpec; resolved: ResolvedMaterials } {
  const dna = spec.dna;
  const resolved = resolveMaterialSet(dna.materialSet, spec.program.rooms[0]?.type, dna.warmth, dna.formality);
  const hex = (role: string) => dna.palette.find((p) => p.role === role)?.hex;
  // stated surfaces win verbatim — "deep red walls" is the wall
  // material, not a palette hint (Phase 5, contract 3)
  const stW = spec.surfaces?.wall ? statedSurface(spec.surfaces.wall) : null;
  const stF = spec.surfaces?.floor ? statedSurface(spec.surfaces.floor) : null;
  const stC = spec.surfaces?.ceiling ? statedSurface(spec.surfaces.ceiling) : null;
  const wall = materialOf(words, {
    ...matSpecOf(stW?.materialId ?? resolved.wall, { color: '#d8cfbf', roughness: 0.8, texture: 'plaster' }),
    color: stW?.color ?? hex('wall') ?? spaceMaterial(resolved.wall)?.color ?? '#d8cfbf',
    roughness: stW?.roughness ?? Math.min(0.97, (spaceMaterial(resolved.wall)?.roughness ?? 0.8) + dna.textureLevel * 0.1),
    ...(stW?.clearcoat !== undefined ? { clearcoat: stW.clearcoat } : {}),
    ...(stW?.texture ? { texture: stW.texture } : {}),
  });
  const floor = materialOf(words.filter((w) => /wood|marble|concrete|tile|stone/.test(w)), {
    ...matSpecOf(stF?.materialId ?? resolved.floor, { color: '#6b5138', roughness: 0.62, texture: 'wood' }),
    color: stF?.color ?? hex('floor') ?? spaceMaterial(resolved.floor)?.color ?? '#6b5138',
    ...(stF?.roughness !== undefined ? { roughness: stF.roughness } : {}),
    ...(stF?.clearcoat !== undefined ? { clearcoat: stF.clearcoat } : {}),
    ...(stF?.texture ? { texture: stF.texture } : {}),
  });
  const ceiling: MaterialSpec = {
    color: stC?.color ?? hex('ceiling') ?? '#efe9df',
    roughness: stC?.roughness ?? 0.9,
    texture: stC?.texture ?? 'plaster',
    ...(stC?.clearcoat !== undefined ? { clearcoat: stC.clearcoat } : {}),
  };
  return { wall, floor, ceiling, resolved };
}

// ── lighting rigs — S2 §4.7 ═══════════════════════════════════
// Sun/sky from orientation + time of day; fixture pools per room
// type — pendants over counters, sconces in baths, candles, lamps —
// each emitting a real point light at its solved position.

interface Daypart { sunK: number; elev: number; sunI: number; wall?: 'east' | 'west'; night: boolean; sky: string }
const DAYPARTS: Record<string, Daypart> = {
  dawn:            { sunK: 3900, elev: 0.5,  sunI: 1.7, wall: 'east', night: false, sky: '#c9b8a8' },
  morning:         { sunK: 5000, elev: 0.75, sunI: 2.2, wall: 'east', night: false, sky: '#cfd8dd' },
  midday:          { sunK: 5900, elev: 1.35, sunI: 2.6, night: false, sky: '#d4dde2' },
  afternoon:       { sunK: 5300, elev: 0.85, sunI: 2.3, wall: 'west', night: false, sky: '#d6dcd8' },
  'golden-hour':   { sunK: 3300, elev: 0.4,  sunI: 2.0, wall: 'west', night: false, sky: '#e0b890' },
  dusk:            { sunK: 2900, elev: 0.3,  sunI: 1.3, wall: 'west', night: false, sky: '#8a7a80' },
  evening:         { sunK: 0,    elev: 0,    sunI: 0,   night: true,  sky: '#2a2f3d' },
  night:           { sunK: 0,    elev: 0,    sunI: 0,   night: true,  sky: '#14171f' },
};
const DAY_DEFAULT: Daypart = { sunK: 0, elev: 0.9, sunI: 2.4, night: false, sky: '#d6dcd8' };

/** furnishing concept → the point light its fixture emits. `dy` is
    added to the placement's y; `i` the base intensity at night. */
const FIXTURE_LIGHT: Record<string, { dy: number; i: number; color?: string; k?: number }> = {
  pendant:      { dy: -0.18, i: 1.15 },
  sconce:       { dy: 0.05,  i: 0.7 },
  candle:       { dy: 0.14,  i: 0.45, color: '#ffb27a' },
  fireplace:    { dy: 0.5,   i: 1.25, color: '#ff9a3c' },
  'floor-lamp': { dy: 1.45,  i: 0.75 },
  'desk-lamp':  { dy: 0.5,   i: 0.5 },
  'table-lamp': { dy: 0.34,  i: 0.45 },
  chandelier:   { dy: -0.3,  i: 1.35 },
  'low-table':  { dy: 0.5,   i: 0 },  // reserved — no light
};

function spaceLights(spec: SpaceSpec, w: WorldState, words: string[]): { lights: LightSpec[]; ambient: number } {
  const dna = spec.dna;
  const dp = DAYPARTS[w.environment.timeOfDay ?? ''] ?? DAY_DEFAULT;
  const night = dp.night || /\bmidnight|candlelit\b/.test(spec.intent);
  const k = dna.colorTempK;
  const { widthM: W, depthM: D, heightM: H } = spec.shell!;
  const wins = spec.shell!.openings.filter((o) => o.kind === 'window');
  const sunlit = !night && wins.length > 0;

  // the sun comes through the glass: pick the daypart's preferred
  // wall when it actually has a window, else the wall with the most
  // glazing — morning light reads east, evening reads west
  const glazing = (side: string) => wins.filter((o) => o.wall === side).reduce((s, o) => s + o.widthM * o.heightM, 0);
  const sunWall = wins.length
    ? (dp.wall && glazing(dp.wall) > 0 ? dp.wall
      : (['north', 'east', 'south', 'west'] as const).slice().sort((a, b) => glazing(b) - glazing(a))[0])
    : undefined;
  const elev = dp.elev * H + 1.2;
  const sunPos: Record<string, [number, number, number]> = {
    north: [0, elev, -D / 2 - 3.2], south: [0, elev, D / 2 + 3.2],
    east: [W / 2 + 3.2, elev, 0], west: [-W / 2 - 3.2, elev, 0],
  };

  const lights: LightSpec[] = [];
  if (sunlit && sunWall) {
    const sunK = dp.sunK || k;
    lights.push({ kind: 'key', color: kelvinHex(sunK), intensity: dp.sunI * (1 + dna.contrast * 0.5), position: sunPos[sunWall] });
    // sky bounce off the opposite side
    lights.push({ kind: 'fill', color: dp.sky, intensity: 0.55 / (1 + dna.contrast), position: [-sunPos[sunWall][0] * 0.4, H * 0.8, -sunPos[sunWall][2] * 0.4] });
  } else if (night) {
    // moonlight through whatever glazing exists + a cool fill —
    // the warm interior key is left to the fixtures, not a fake sun
    if (sunWall) lights.push({ kind: 'key', color: '#8fa3c4', intensity: 0.4, position: sunPos[sunWall] });
    else lights.push({ kind: 'key', color: kelvinHex(Math.min(k, 2800)), intensity: 1.4 + dna.contrast, position: [0, H - 0.4, 0] });
    lights.push({ kind: 'fill', color: '#5a6b8a', intensity: 0.35, position: [-W / 3, H * 0.7, -D / 3] });
  } else {
    // windowless by day (speakeasy) or a spec without openings —
    // a soft interior key so the room still reads
    lights.push({ kind: 'key', color: kelvinHex(k), intensity: 1.9 + dna.contrast, position: [W / 4, H - 0.3, -D / 4] });
    lights.push({ kind: 'fill', color: '#dfe8f0', intensity: 0.55, position: [-W / 4, H * 0.7, D / 4] });
  }

  // fixture pool — real point lights at solved fixture positions;
  // subdued under daylight, full strength at night
  const fixtureGain = night ? 1.15 : sunlit ? 0.3 : 0.9;
  for (const p of spec.furnishing) {
    const f = FIXTURE_LIGHT[p.concept];
    if (!f || !f.i) continue;
    const [x, y, z] = p.transform.position;
    lights.push({
      kind: 'point',
      color: f.color ?? kelvinHex(Math.min(k, f.k ?? 3000)),
      intensity: f.i * fixtureGain * (0.8 + dna.contrast * 0.4),
      position: [x, y + f.dy, z],
      fixture: true,
    });
  }

  const warm = /\bwarm|cozy|intimate|candlelit\b/.test(words.join(' ')) || k < 3200;
  lights.push({ kind: 'ambient', color: night ? '#c4cede' : warm ? '#ffe6c4' : '#e8ecf0',
    intensity: night ? 0.28 : 0.4 + (1 - dna.contrast) * 0.15 });
  return { lights, ambient: night ? 0.24 : 0.38 + (1 - dna.contrast) * 0.12 };
}

function spaceCamera(w: WorldState, spec: SpaceSpec): SceneSpec['camera'] {
  const { widthM: W, depthM: D, heightM: H } = spec.shell!;
  const door = spec.shell!.openings.find((o) => o.kind === 'door');
  const shot = w.camera.shot;
  const z = Math.max(0, Math.min(1, w.camera.zoom));
  const back = 1.35 - z * 0.6;
  // 'aerial' is the only exterior read — the dollhouse view with the
  // ceiling open; 'wide'/'establishing' still read the interior (the
  // whole room from the doorway) since a room has no outside story yet
  if (shot === 'aerial') {
    // frame the plan, including outdoor attachments past the shell
    const out = spec.program.rooms.filter((r) => r.outdoor && r.rect).map((r) => r.rect!);
    const zFar = Math.min(-D / 2, ...out.map((r) => r.z0)), zNear = Math.max(D / 2, ...out.map((r) => r.z1));
    const xFar = Math.max(W / 2, ...out.map((r) => Math.max(Math.abs(r.x0), Math.abs(r.x1))));
    const span = Math.max(xFar * 2, zNear - zFar);
    const cz = (zFar + zNear) / 2;
    return { position: [xFar * 0.9, Math.max(H, 3) * 1.9 + span * 0.28, zNear + span * 0.75 * back], target: [0, H * 0.3, cz * 0.4], fov: 44 };
  }
  if (shot === 'close' || shot === 'detail')
    return { position: [0.4, 1.5, D * 0.12], target: [0, 1.1, -D * 0.2], fov: 40 };
  // "take me to the kitchen" — the camera stands just inside the
  // named room, at its edge nearest the plan's heart, looking in
  const roomName = w.camera.room?.toLowerCase();
  const roomKey = roomName ? roomKeyOf(spec.program.rooms, roomName) : undefined;
  const room = roomKey ? spec.program.rooms.find((r) => !r.outdoor && r.rect && r.id === roomKey)
    : roomName ? spec.program.rooms.find((r) => !r.outdoor && r.rect
      && (r.label.toLowerCase().includes(roomName) || roomName.includes(r.label.toLowerCase()))) : undefined;
  if (room?.rect) {
    const c = room.rect;
    const cx = (c.x0 + c.x1) / 2, cz = (c.z0 + c.z1) / 2;
    const dl = Math.hypot(cx, cz) || 1;
    const pull = Math.min(dl, Math.min(c.x1 - c.x0, c.z1 - c.z0) * 0.42);
    const standX = cx - (cx / dl) * pull, standZ = cz - (cz / dl) * pull;
    return { position: [standX, 1.58, standZ], target: [cx, Math.min(H * 0.42, 1.6), cz], fov: 58 };
  }
  // interior default — standing just inside the entry door, aiming at
  // the heart of the room the door opens into; 'back' slides the
  // stance to the door's other jamb. Aiming at the room (not the
  // envelope center) keeps a lodge's shot from staring through the
  // lobby's far partition into a guest-room wall.
  const dw = door?.wall ?? 'south';
  const sx = shot === 'back' ? -1 : 1;
  const inw: [number, number] = dw === 'north' ? [0, 1] : dw === 'south' ? [0, -1] : dw === 'east' ? [-1, 0] : [1, 0];
  const doorPt: [number, number] = dw === 'north' || dw === 'south'
    ? [door ? door.centerM - W / 2 : 0, dw === 'north' ? -D / 2 : D / 2]
    : [dw === 'east' ? W / 2 : -W / 2, door ? door.centerM - D / 2 : 0];
  const entry = door ? spec.program.rooms.find((r) => {
    const c = r.rect; if (!c || r.outdoor) return false;
    const onEdge = dw === 'north' ? Math.abs(c.z0 - -D / 2) < 0.05 : dw === 'south' ? Math.abs(c.z1 - D / 2) < 0.05
      : dw === 'east' ? Math.abs(c.x1 - W / 2) < 0.05 : Math.abs(c.x0 - -W / 2) < 0.05;
    const lo = dw === 'north' || dw === 'south' ? c.x0 : c.z0, hi = dw === 'north' || dw === 'south' ? c.x1 : c.z1;
    const dc = dw === 'north' || dw === 'south' ? doorPt[0] : doorPt[1];
    return onEdge && dc >= lo - 0.05 && dc <= hi + 0.05;
  }) : undefined;
  let aim: [number, number] = [0, 0];
  if (entry?.rect) {
    const c = entry.rect;
    const cx = (c.x0 + c.x1) / 2, cz = (c.z0 + c.z1) / 2;
    const zWall = dw === 'north' || dw === 'south';
    const deep = zWall ? c.z1 - c.z0 : c.x1 - c.x0;         // span into the building
    const along = zWall ? c.x1 - c.x0 : c.z1 - c.z0;        // span along the entry wall
    if (deep < 3.6 && along > deep * 1.3) {
      // a shallow entry room reads down its length — a lobby you
      // can't see into from the door reads along its frontage
      const dir = (zWall ? cx - doorPt[0] : cz - doorPt[1]) >= 0 ? 1 : -1;
      aim = zWall ? [cx + dir * along * 0.25, cz] : [cx, cz + dir * along * 0.25];
    } else aim = [cx, cz];
  }
  return {
    position: [doorPt[0] + inw[0] * 0.55 - sx * inw[1] * 0.35, 1.58, doorPt[1] + inw[1] * 0.55 + sx * inw[0] * 0.35],
    target: [aim[0], Math.min(H * 0.42, 1.8), aim[1]],
    fov: 52,
  };
}

// ══ THE BUILD ════════════════════════════════════════════════

export interface BuiltSpace {
  room: NonNullable<SceneSpec['room']>;
  nodes: SceneNode[];
  camera: SceneSpec['camera'];
  lights: LightSpec[];
  ambient: number;
  notes: string[];
  /** S3 — canonical objects bound to spec placements (entityId): they
      render from the placement + the entity's own offset/turn, so the
      scene's generic object pass must skip them */
  boundIds: Set<string>;
}

export function buildSpaceScene(w: WorldState, allWords: string[]): BuiltSpace | null {
  const spec = w.space;
  if (!spec?.shell || (spec.buildState !== 'built' && spec.buildState !== 'approximation')) return null;
  const { wall, floor, ceiling, resolved } = shellMaterials(spec, allWords);
  const dna = spec.dna;
  // furniture wood: prefer an explicit wood-grained material in the
  // set, else the resolved counter pick, else a warmth-derived tone
  const woodId = dna.materialSet.find((m) => spaceMaterial(m)?.texture === 'wood')
    ?? (spaceMaterial(resolved.counter)?.texture === 'wood' ? resolved.counter : undefined)
    ?? (dna.warmth > 0.55 ? 'walnut' : 'white-oak');
  const mats: SpaceMats = {
    base: materialOf(allWords, {
      ...matSpecOf(woodId, { color: '#8a8578', roughness: 0.6, texture: 'wood' }),
      roughness: Math.min(0.9, (spaceMaterial(woodId)?.roughness ?? 0.55) + dna.textureLevel * 0.15),
    }),
    accent: materialOf(allWords, { color: dna.palette.find((p) => p.role === 'accent')?.hex ?? '#7a4a35', roughness: 0.85, texture: 'fabric' }),
    metal: matSpecOf(resolved.metal, { color: '#c9a15a', metalness: 0.85, roughness: 0.35 }),
    stone: matSpecOf(resolved.counter, { color: '#e4e0d7', roughness: 0.35, texture: 'marble' }),
    fabric: matSpecOf(resolved.soft, { color: '#e0d8c8', roughness: 0.9, texture: 'fabric' }),
  };

  // named entities win — a stated 'fireplace' renders as the user's
  // own object; the spec's inferred furnishing yields (§7). S3: when
  // the object claimed the placement (entityId bound at add-object),
  // it renders AT the solved spot — "move the fireplace" moves the
  // placed fireplace; the placement id stays for solver bookkeeping.
  const named = w.objects.map((o) => o.name.toLowerCase());
  const redundant = (p: SpacePlacement) => PLACEMENT_ALIAS.find(([c, re]) => c === p.concept && named.some((n) => re.test(n))) !== undefined;
  const boundIds = new Set<string>();
  const locShift = (o: WorldObject): [number, number] => {
    const l = (o.location ?? '').toLowerCase();
    if (/\bback|behind\b/.test(l)) return [0, -2.1];
    if (/\bfront\b/.test(l)) return [0, 2.1];
    if (/\bleft\b/.test(l)) return [-1.6, 0];
    if (/\bright\b/.test(l)) return [1.6, 0];
    if (/\boutside|terrace\b/.test(l)) return [0, 4];
    return [0, 0];
  };

  const rng = prng(spec.seed ^ hashString(spec.intent));
  const nodes: SceneNode[] = [];
  for (const p of spec.furnishing) {
    const boundObj = p.entityId ? w.objects.find((o) => o.id === p.entityId) : undefined;
    if (boundObj) {
      boundIds.add(boundObj.id);
      const [sx, sz] = locShift(boundObj);
      const ow = [boundObj.name, ...boundObj.descriptors, boundObj.material ?? ''];
      // the entity's stated words still win — "a marble bar" keeps its
      // marble even though it sits on the solver's placement
      const boundMats: SpaceMats = { ...mats, base: materialOf(ow, mats.base), accent: materialOf(ow, mats.accent) };
      nodes.push({
        id: boundObj.id, name: boundObj.name,
        parts: furnishingParts(p.concept, boundMats, p.params?.span),
        position: [p.transform.position[0] + (boundObj.offset?.[0] ?? 0) + sx,
                   p.transform.position[1] + (boundObj.offset?.[1] ?? 0),
                   p.transform.position[2] + (boundObj.offset?.[2] ?? 0) + sz],
        rotationY: p.transform.yaw + (boundObj.rotateY ?? 0),
        // stated edits keep working through the placement — "make the
        // bar longer" stretches the placed bar, "turn it" re-aims it
        scale: scaleOf(ow) * (boundObj.sizeScale ?? 1) * ((p.params?.scale as number | undefined) ?? 1),
        heightScale: heightOf(ow), widthScale: widthOf(ow),
      });
      continue;
    }
    if (redundant(p)) continue;
    const run = p.zone === 'stair' ? spec.shell.stairs?.find(s => s.room === p.roomId) : undefined;
    const span = run && (run.dir[0] ? run.x1 - run.x0 : run.z1 - run.z0) - .4;
    nodes.push({
      id: p.id, name: p.concept.replace(/-/g, ' '),
      parts: furnishingParts(p.concept, mats, p.params?.span),
      position: run && span ? [run.top[0] - run.dir[0] * span / 2, 0, run.top[1] - run.dir[1] * span / 2] : p.transform.position,
      rotationY: p.transform.yaw,
      ...(span ? { stairRun: true, depthScale: span / 2.8 } : {}),
      // a stair's `rise` stretches its risers to meet the real slab —
      // the mesh is authored for a 2.6 m climb and scales from there
      scale: (p.params?.scale as number | undefined) ?? 1, heightScale: (p.params?.rise as number) ?? 1, widthScale: 1, inferred: true,
    });
  }

  const { lights, ambient } = spaceLights(spec, w, allWords);
  const levelHeights = spec.shell.levelHeightsM ?? {};
  const shellH = spec.shell.heightM;
  const room: NonNullable<SceneSpec['room']> = {
    width: spec.shell.widthM, depth: spec.shell.depthM, height: spec.shell.heightM,
    wallMaterial: wall, floorMaterial: floor, ceilingMaterial: ceiling,
    thickness: spec.shell.wallThicknessM,
    ceiling: spec.shell.ceilingCharacter,
    openCeiling: w.camera.shot === 'aerial',
    openings: spec.shell.openings.map((o: SpaceOpening) => ({
      kind: o.kind, wall: o.wall, center: o.centerM, width: o.widthM, height: o.heightM, sill: o.sillM, glazed: o.glazed,
    })),
    partitions: spec.shell.partitions?.map((p) => ({
      axis: p.axis, at: p.at, from: p.from, to: p.to, level: p.level,
      // a level-0 wall tops at the upper slab when there is one —
      // under a loft the bathroom's ceiling IS the mezzanine
      y0: levelHeights[p.level] ?? 0,
      y1: p.level === 0 ? (levelHeights[1] ?? shellH) : shellH,
      openings: p.openings.map((o) => ({ center: o.center, width: o.width, height: o.height })),
    })),
    floors: spec.shell.floors?.map((f) => ({ x0: f.x0, z0: f.z0, x1: f.x1, z1: f.z1, y: f.y })),
    stairs: spec.shell.stairs?.map((s) => ({ x0: s.x0, z0: s.z0, x1: s.x1, z1: s.z1, top: s.top, slabY: s.slabY, dir: s.dir })),
    rooms: spec.program.rooms.filter((r) => r.rect).map((r) => ({ id: r.id, type: r.type, rect: r.rect!, level: r.level ?? 0, outdoor: r.outdoor })),
    roof: spec.shell.roof,
    outdoorRects: spec.program.rooms.filter((r) => r.outdoor && r.rect).map((r) => r.rect!),
    annexes: spec.program.rooms.filter((r) => r.annex && r.rect).map((r) => ({
      rect: r.rect!, height: r.ceilingHeightM, side: r.annexSide ?? 'north',
      openings: r.openings?.map((o) => ({ kind: o.kind, wall: o.wall, center: o.centerM, width: o.widthM, height: o.heightM, sill: o.sillM, glazed: o.glazed })),
    })),
  };
  // Cut upper partitions at the same stairwell as the slab. Otherwise
  // a corridor wall can catch a walker's head halfway up the flight.
  for (const s of room.stairs ?? []) {
    room.partitions = room.partitions?.flatMap(p => {
      const alongZ = p.axis === 'x';
      const [start, end, lo, hi] = alongZ ? [s.x0, s.x1, s.z0, s.z1] : [s.z0, s.z1, s.x0, s.x1];
      if (p.y0 !== s.slabY || p.at <= start || p.at >= end || p.to <= lo || p.from >= hi) return [p];
      return [[p.from, lo], [hi, p.to]].filter(([a, b]) => b - a > .01).map(([from, to]) => ({
        ...p, from, to, openings: p.openings.filter(o => o.center - o.width / 2 >= from && o.center + o.width / 2 <= to),
      }));
    });
  }
  void rng;
  return {
    room, nodes, camera: spaceCamera(w, spec), lights, ambient,
    notes: spec.buildState === 'approximation' ? spec.buildNotes : [],
    boundIds,
  };
}

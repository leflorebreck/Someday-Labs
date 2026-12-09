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
import type { SpaceSpec, SpaceDNA, SpacePlacement, SpaceOpening } from '../core/spaceSpec';
import { FURNISH } from '../core/spaceSpec';
import { CATALOG } from '../core/catalog';
import type { CatalogSpec } from '../core/catalog';
import { hashString, prng } from '../core/prng';
import type { Part, SceneNode, SceneSpec, LightSpec, MaterialSpec } from './scene';
import { materialOf, shapePartsFor } from './scene';

// kelvin → rough light color (1800 candle … 6500 daylight)
const kelvinHex = (k: number): string =>
  k < 2400 ? '#ffb27a' : k < 3000 ? '#ffc890' : k < 4000 ? '#ffd9a8' : k < 5200 ? '#fff0dc' : '#eef2fc';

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

const darkMetal = { color: '#3a3a38', metalness: 0.6, roughness: 0.45 };

/** concepts without a catalog/scene-vocab entry — real parametric
    parts, sized to FURNISH dims. `mat` is the DNA furnishing tone,
    `accent` the palette accent. */
function spaceParts(concept: string, mat: MaterialSpec, accent: MaterialSpec, span?: number): Part[] {
  const fabric: MaterialSpec = { ...mat, texture: 'fabric', roughness: 0.9 };
  switch (concept) {
    case 'fireplace':
      return [
        { shape: 'box', size: [1.3, 1.1, 0.45], offset: [0, 0.55, 0], material: { ...mat, color: '#6e5f52', roughness: 0.85, texture: 'marble' }, castShadow: true, name: 'surround' },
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
        { shape: 'box', size: [0.3, 0.02, 0.02], offset: [0, 0.34, 0.23], material: { color: '#b8b0a4', metalness: 0.8, roughness: 0.3 }, name: 'pull' },
      ];
    case 'bathtub':
      return [
        { shape: 'box', size: [1.75, 0.6, 0.8], offset: [0, 0.3, 0], bevel: 0.14, material: { color: '#ece8e0', roughness: 0.25, clearcoat: 0.3 }, castShadow: true, name: 'shell' },
        { shape: 'box', size: [1.55, 0.4, 0.62], offset: [0, 0.42, 0], bevel: 0.1, material: { color: '#d6d9da', roughness: 0.2 }, name: 'basin' },
        { shape: 'cylinder', radius: 0.015, height: 0.25, offset: [-0.75, 0.7, 0], material: { color: '#c9ccd1', metalness: 0.9, roughness: 0.25 }, name: 'faucet' },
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
        { shape: 'box', size: [0.05, 0.38, 0.05], offset: [-0.48, 0.19, -0.24], material: darkMetal, name: 'leg' },
        { shape: 'box', size: [0.05, 0.38, 0.05], offset: [0.48, 0.19, -0.24], material: darkMetal, name: 'leg' },
        { shape: 'box', size: [0.05, 0.38, 0.05], offset: [-0.48, 0.19, 0.24], material: darkMetal, name: 'leg' },
        { shape: 'box', size: [0.05, 0.38, 0.05], offset: [0.48, 0.19, 0.24], material: darkMetal, name: 'leg' },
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
        { shape: 'cylinder', radius: 0.012, height: 0.2, offset: [0, 0.92, -0.2], material: { color: '#c9ccd1', metalness: 0.9, roughness: 0.25 }, name: 'tap' },
      ];
    case 'sconce':
      return [
        { shape: 'box', size: [0.08, 0.24, 0.1], offset: [0, 0, 0], material: { color: '#4a423a', metalness: 0.5, roughness: 0.5 }, name: 'mount' },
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
        { shape: 'box', size: [2.15, 0.06, 1.0], offset: [0, 0.93, 0], material: { color: '#e4e0d7', roughness: 0.3, texture: 'marble' }, castShadow: true, name: 'top' },
      ];
    case 'counter-run': {
      const L = Math.max(1.6, span ?? 2.4);
      return [
        { shape: 'box', size: [L, 0.85, 0.62], offset: [0, 0.425, 0], material: { ...mat, roughness: 0.6 }, castShadow: true, name: 'cabinets' },
        { shape: 'box', size: [L + 0.06, 0.05, 0.65], offset: [0, 0.875, 0], material: { color: '#d9d4ca', roughness: 0.35 }, castShadow: true, name: 'top' },
        { shape: 'box', size: [0.5, 0.04, 0.35], offset: [-L * 0.3, 0.9, 0], material: { color: '#8a8f92', metalness: 0.7, roughness: 0.3 }, name: 'sink' },
        { shape: 'box', size: [0.6, 0.02, 0.45], offset: [L * 0.3, 0.9, 0], material: { color: '#26262a', roughness: 0.3 }, name: 'cooktop' },
      ];
    }
    default:
      return [];
  }
}

// scene-vocab concepts → reuse the semantic catalog shapes
const VOCAB_NAME: Record<string, string> = {
  chair: 'chair', stool: 'stool', bar: 'bar', shelf: 'shelf', pendant: 'pendant',
  fridge: 'fridge', sign: 'sign', table: 'table', plant: 'plant',
};

/** every name a canonical object can carry that makes a placed
    furnishing redundant — named entities win (§7 identity) */
const NAMED_ALIAS: [string, RegExp][] = [
  ['fireplace', /fire ?place|hearth/],
  ['bathtub', /tub|bath\b/],
  ['bar', /\bbar\b|counter|reception/],
  ['counter-run', /counter|worktop|kitchen/],
  ['island', /island/],
  ['bookshelf', /bookshelf|bookcase|library/],
  ['shelf', /\bshelf\b|shelves|rack/],
  ['sofa', /sofa|couch|settee/],
  ['chair', /chair|seat/],
  ['stool', /stool/],
  ['table', /table\b/],
  ['desk', /desk/],
  ['bed', /\bbed\b/],
  ['potted-plant', /plant|tree|flower/],
  ['floor-lamp', /lamp/],
  ['desk-lamp', /desk lamp|lamp/],
  ['rug', /rug|carpet/],
  ['mirror', /mirror/],
  ['fridge', /fridge|refrigerator/],
  ['pendant', /pendant|chandelier/],
];

function furnishingParts(concept: string, mats: { base: MaterialSpec; accent: MaterialSpec }, span?: number): Part[] {
  const fc = FURNISH[concept];
  if (fc?.cat) {
    const entry = CATALOG.find((c) => c.concept === fc.cat);
    if (entry) return catalogParts(entry, mats.base);
  }
  const built = spaceParts(concept, mats.base, mats.accent, span);
  if (built.length) return built;
  if (fc?.node && VOCAB_NAME[fc.node]) {
    const o: WorldObject = { id: 'furnish', kind: 'object', name: VOCAB_NAME[fc.node], descriptors: [] };
    return shapePartsFor(o, mats.base);
  }
  // honest default — a considered box, same rule as the scene vocab
  const s = fc?.size ?? [0.5, 0.5, 0.5];
  return [{ shape: 'box', size: [s[0] || 0.5, s[1], s[2]], offset: [0, s[1] / 2, 0], material: mats.base, castShadow: true, name: concept }];
}

// ══ DNA → materials + light ══════════════════════════════════

function shellMaterials(dna: SpaceDNA, words: string[]): { wall: MaterialSpec; floor: MaterialSpec; ceiling: MaterialSpec } {
  const hex = (role: string) => dna.palette.find((p) => p.role === role)?.hex;
  const concrete = dna.materialSet.includes('concrete');
  const floorBase = dna.materialSet.includes('marble')
    ? { roughness: 0.34, texture: 'marble' as const }
    : concrete
      ? { roughness: 0.8 }
      : { roughness: 0.62, texture: 'wood' as const };
  const wall: MaterialSpec = materialOf(words, { color: hex('wall') ?? '#d8cfbf', roughness: Math.min(0.95, 0.55 + dna.textureLevel * 0.4), texture: concrete ? undefined : 'plaster' });
  const floor: MaterialSpec = materialOf(words.filter((w) => /wood|marble|concrete|tile|stone/.test(w)), { color: hex('floor') ?? '#6b5138', ...floorBase });
  const ceiling: MaterialSpec = { color: hex('ceiling') ?? '#efe9df', roughness: 0.9 };
  return { wall, floor, ceiling };
}

function spaceLights(spec: SpaceSpec, w: WorldState, words: string[]): { lights: LightSpec[]; ambient: number } {
  const night = w.environment.timeOfDay === 'night' || w.environment.timeOfDay === 'evening' || w.environment.timeOfDay === 'dusk'
    || /\bmidnight|candlelit\b/.test(spec.intent);
  const dna = spec.dna;
  const k = dna.colorTempK;
  const { widthM: W, depthM: D, heightM: H } = spec.shell!;
  const lights: LightSpec[] = [];
  if (night) {
    // interior key — warm fixture light, not a fake sun
    lights.push({ kind: 'key', color: kelvinHex(Math.min(k, 3000)), intensity: 1.9 + dna.contrast, position: [0, H - 0.4, 0] });
    lights.push({ kind: 'fill', color: '#5a6b8a', intensity: 0.4, position: [-W / 3, H * 0.7, -D / 3] });
  } else {
    // sun through the largest windowed wall
    const wins = spec.shell!.openings.filter((o) => o.kind === 'window');
    const wall = wins[0]?.wall ?? 'north';
    const sunPos: Record<string, [number, number, number]> = {
      north: [0, H + 1.4, -D / 2 - 3.2], south: [0, H + 1.4, D / 2 + 3.2],
      east: [W / 2 + 3.2, H + 1.4, 0], west: [-W / 2 - 3.2, H + 1.4, 0],
    };
    lights.push({ kind: 'key', color: kelvinHex(k), intensity: 2.4 + dna.contrast * 0.8, position: sunPos[wall] });
    lights.push({ kind: 'fill', color: '#dfe8f0', intensity: 0.7, position: [-W / 4, H * 0.75, D / 4] });
  }
  const warm = /\bwarm|cozy|intimate|candlelit\b/.test(words.join(' ')) || k < 3200;
  lights.push({ kind: 'ambient', color: warm ? '#ffe6c4' : '#e8ecf0', intensity: night ? 0.3 : 0.42 + (1 - dna.contrast) * 0.15 });
  return { lights, ambient: night ? 0.26 : 0.4 + (1 - dna.contrast) * 0.12 };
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
  if (shot === 'aerial')
    return { position: [W * 0.55, H * 1.9, D * 1.05 * back], target: [0, H * 0.3, 0], fov: 44 };
  if (shot === 'close' || shot === 'detail')
    return { position: [0.4, 1.5, D * 0.12], target: [0, 1.1, -D * 0.2], fov: 40 };
  // interior default — standing just inside the door, looking at the
  // room's focal run; an explicit 'back' mirrors it
  const dx = door ? door.centerM - W / 2 : 0;
  const sx = shot === 'back' ? -1 : 1;
  return {
    position: [dx * 0.8 + 0.4 * sx, 1.58, (shot === 'back' ? -1 : 1) * (D / 2 - 0.45)],
    target: [0, H * 0.42, (shot === 'back' ? 1 : -1) * D * 0.3],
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
}

export function buildSpaceScene(w: WorldState, allWords: string[]): BuiltSpace | null {
  const spec = w.space;
  if (!spec?.shell || (spec.buildState !== 'built' && spec.buildState !== 'approximation')) return null;
  const { wall, floor, ceiling } = shellMaterials(spec.dna, allWords);
  const mats = {
    base: materialOf(allWords, {
      color: spec.dna.warmth > 0.55 ? '#5c4632' : spec.dna.formality > 0.6 ? '#4c4a46' : '#8a8578',
      roughness: Math.min(0.9, 0.45 + spec.dna.textureLevel * 0.4),
      texture: spec.dna.materialSet.includes('marble') ? 'marble' as const : 'wood' as const,
    }),
    accent: materialOf(allWords, { color: spec.dna.palette.find((p) => p.role === 'accent')?.hex ?? '#7a4a35', roughness: 0.85, texture: 'fabric' as const }),
  };

  // named entities win — a stated 'fireplace' renders as the user's
  // own object; the spec's inferred furnishing yields (§7)
  const named = w.objects.map((o) => o.name.toLowerCase());
  const redundant = (p: SpacePlacement) => NAMED_ALIAS.find(([c, re]) => c === p.concept && named.some((n) => re.test(n))) !== undefined;

  const rng = prng(spec.seed ^ hashString(spec.intent));
  const nodes: SceneNode[] = [];
  for (const p of spec.furnishing) {
    if (redundant(p)) continue;
    nodes.push({
      id: p.id, name: p.concept.replace(/-/g, ' '),
      parts: furnishingParts(p.concept, mats, p.params?.span),
      position: p.transform.position, rotationY: p.transform.yaw,
      scale: 1, heightScale: 1, widthScale: 1, inferred: true,
    });
  }

  const { lights, ambient } = spaceLights(spec, w, allWords);
  const room: NonNullable<SceneSpec['room']> = {
    width: spec.shell.widthM, depth: spec.shell.depthM, height: spec.shell.heightM,
    wallMaterial: wall, floorMaterial: floor, ceilingMaterial: ceiling,
    thickness: spec.shell.wallThicknessM,
    ceiling: spec.shell.ceilingCharacter,
    openCeiling: w.camera.shot === 'aerial',
    openings: spec.shell.openings.map((o: SpaceOpening) => ({
      kind: o.kind, wall: o.wall, center: o.centerM, width: o.widthM, height: o.heightM, sill: o.sillM, glazed: o.glazed,
    })),
  };
  void rng;
  return {
    room, nodes, camera: spaceCamera(w, spec), lights, ambient,
    notes: spec.buildState === 'approximation' ? spec.buildNotes : [],
  };
}

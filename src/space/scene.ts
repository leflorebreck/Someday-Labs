// ─────────────────────────────────────────────────────────────
// SPACE — the structural representation channel.
//
//   ImaginationState → SceneSpec → renderer (three.js adapter)
//
// buildScene() is PURE. No WebGL, no three.js — it translates
// canonical state into a declarative scene description the
// renderer instantiates. Mutations stay cheap: "shorter" changes
// a scale parameter, "silver cap" changes a material, "turn it
// around" moves the camera — nothing regenerates pixels.
// ─────────────────────────────────────────────────────────────

import type { WorldState, WorldObject } from '../core/types';
import { isRocketAssembly, isMarbleAssembly } from './strategy';
import { marbleSurface, marbleLift, MARBLE_SNAP } from '../construct/marbleAssembly';
import { formTransforms, formBounds, scaleOf, heightOf, widthOf } from '../core/formLayout';
import { migrateWorld } from '../core/migrate';
import { buildSpaceScene } from './spaces';
import { garmentParts, garmentMaterial } from './garment';

// ── the spec the renderer instantiates ───────────────────────
export interface MaterialSpec {
  color: string;
  roughness: number;          // 0 mirror-smooth, 1 fully matte
  metalness?: number;         // 0 dielectric, 1 metal (default 0)
  transmission?: number;      // glass/liquid
  opacity?: number;           // <1 → transparent
  thickness?: number;         // volume for transmitted light
  clearcoat?: number;         // lacquer/glaze highlight layer
  clearcoatRoughness?: number;
  attenuationColor?: string;  // light absorbed traveling through the volume
  attenuationDistance?: number;
  texture?: 'marble' | 'wood' | 'plaster' | 'brushed' | 'leather' | 'fabric' | 'grain';   // procedural surface grain
  emissive?: string;
  emissiveIntensity?: number;
}

export type Shape = 'box' | 'cylinder' | 'sphere' | 'capsule' | 'lathe' | 'plane' | 'cone' | 'glb' | 'tube' | 'ring' | 'fin' | 'extrusion' | 'silhouette' | 'loft';

export interface Part {
  shape: Shape;
  bevel?: number;
  path?: [number, number, number][];
  /** profile points for 'lathe' — [radius, y] pairs bottom→top */
  profile?: [number, number][];
  /** 'loft' — ellipse rings bottom→top: [y, w, d, x?, z?] */
  sections?: number[][];
  size?: [number, number, number];       // box: w/h/d
  profileHoles?: [number, number][][];   // silhouette: arch/window cutouts
  radius?: number; height?: number;      // cylinder/sphere/capsule/cone
  offset?: [number, number, number];     // local offset within the node
  rotate?: [number, number, number];     // euler rotation within the node
  /** glb/gltf asset uri — used when an asset provider produced real geometry for this entity */
  uri?: string;
  material: MaterialSpec;                // fallback when a glb part carries its own materials
  castShadow?: boolean;
  name?: string;
  /** editable surface text — the part renders the canonical label
      as a canvas decal, never a baked texture guess */
  text?: { content: string; color?: string; font?: string; weight?: string; spacing?: number; align?: 'left' | 'center' | 'right'; italic?: boolean };
}

export interface SceneNode {
  id: string;                    // stable entity id — identity lives here
  name: string;
  stairRun?: boolean;             // supported by the room floor sampler, not a solid obstacle
  parts: Part[];
  position: [number, number, number];
  rotationY: number;
  depthScale?: number;
  scale: number;                 // uniform semantic scale (smaller/larger)
  heightScale: number;           // "shorter"/"taller" squash on Y only
  widthScale: number;            // "longer"/"wider" stretch on X
  inferred?: boolean;            // world knowledge filled this in — the user
                                 // never stated it; canonical entities win
  resting?: boolean;             // sits atop another node's surface (placedOn)
                                 // — its contact shadow belongs on that
                                 // surface, not on the floor it hangs above
}

export interface LightSpec {
  kind: 'key' | 'fill' | 'ambient' | 'point';
  color: string;
  intensity: number;
  position?: [number, number, number];   // ambient/hemisphere don't need one
  fixture?: boolean;                     // per-fixture pool light — distance-budgeted by the view
}

export type Ground = 'studio' | 'wood' | 'marble' | 'shelf' | 'counter' | 'street' | 'room' | 'pad' | 'void' | 'desert' | 'ocean' | 'meadow' | 'lab';

export interface SceneSpec {
  nodes: SceneNode[];            // product view: subject + components
  room?: {                       // spatial view: enclosing architecture
    width: number; depth: number; height: number;
    wallMaterial: MaterialSpec; floorMaterial: MaterialSpec;
    ceilingMaterial?: MaterialSpec;
    /** generated shells (spaces.md S1) — absent on the legacy sample
        room, which is only emitted when the user explicitly asks for it */
    thickness?: number;
    ceiling?: 'flat' | 'beamed' | 'vaulted' | 'coffered';
    openCeiling?: boolean;       // aerial shots look inside
    openings?: {
      kind: 'door' | 'window'; wall: 'north' | 'south' | 'east' | 'west';
      center: number; width: number; height: number; sill: number;
      glazed?: boolean;
    }[];
    /** S4 — interior partition walls. `axis` is the wall's fixed
        coordinate ('x' → the wall runs along z at x=`at`); `from`/`to`
        span it; `y0`/`y1` give its vertical span (a wall under a loft
        tops out at the slab). openings' `center` measures along it. */
    partitions?: {
      axis: 'x' | 'z'; at: number; from: number; to: number; level: number;
      y0?: number; y1?: number;
      openings: { center: number; width: number; height: number }[];
    }[];
    /** S4 — upper floor slabs; a stairwell hole is already carved out */
    floors?: { x0: number; z0: number; x1: number; z1: number; y: number }[];
    /** S4 — stair runs the walk sampler turns into ground: `top` is
        the landing on the slab, `dir` the climb direction */
    stairs?: { x0: number; z0: number; x1: number; z1: number; top: [number, number]; slabY: number; dir: [number, number] }[];
    /** S4 — the solved plan: each room's rect + level + outdoor flag */
    rooms?: { id: string; type: string; rect: { x0: number; z0: number; x1: number; z1: number }; level: number; outdoor?: boolean }[];
    /** S4 — exterior massing: pitched roofs read alpine/residential */
    roof?: 'flat' | 'pitched';
    /** S4 — outdoor attachments (patios) floored but unwalled */
    outdoorRects?: { x0: number; z0: number; x1: number; z1: number }[];
    /** S5 — grafted annexes ("put a café on that ridge"): a walled
        room outside the envelope. `side` names the shell edge it
        shares; `openings` are annex-local (the shared wall itself is
        drawn by the envelope pass — its door lives in `openings`) */
    annexes?: {
      rect: { x0: number; z0: number; x1: number; z1: number };
      height: number; side: 'north' | 'south' | 'east' | 'west';
      openings?: { kind: 'door' | 'window'; wall: 'north' | 'south' | 'east' | 'west'; center: number; width: number; height: number; sill: number; glazed?: boolean }[];
    }[];
  };
  /** honest build log from a generated space (approximation notes) */
  buildNotes?: string[];
  ground: Ground;
  lights: LightSpec[];
  camera: { position: [number, number, number]; target: [number, number, number]; fov: number };
  ambient: number;               // environment light level 0..1
  mood: 'day' | 'night' | 'golden' | 'overcast';
  /** sky/fog color — from the ground kind, time of day, and an
      explicit backdrop word ("make the sky crimson"). The renderer
      consumes it directly; it never enters canonical state. */
  sky: string;
  /** Derived scene framing bounds; never a geometry normalization factor. */
  framing?: { center: [number, number, number]; radius: number };
}

// ── vocabularies ─────────────────────────────────────────────
const COLORS: [RegExp, string][] = [
  [/\bwhite\b/, '#f4f1ea'], [/\bblack\b/, '#191919'], [/\bred\b/, '#a02c2c'],
  [/\bblue\b/, '#2e4a6b'], [/\bgreen\b/, '#3d5a3a'], [/\bgold(?:en)?\b/, '#c9a15a'],
  [/\bsilver\b/, '#c9ccd1'], [/\bpink\b/, '#d9a8a0'], [/\borange\b/, '#c97c3f'],
  [/\byellow\b/, '#d9b64a'], [/\bbrown\b/, '#6b4f36'], [/\bgray|grey\b/, '#8a8a86'],
  [/\bcream\b/, '#efe6d3'], [/\bteal\b/, '#3a6b66'], [/\bnavy\b/, '#26334d'],
];

const MATERIALS: [RegExp, Partial<MaterialSpec>][] = [
  [/\bsilver|chrome|steel|metal(?:lic)?\b/, { color: '#c9ccd1', metalness: 0.95, roughness: 0.22 }],
  [/\bdark steel\b/, { color: '#515963', metalness: 0.88, roughness: 0.31 }],
  [/\bgold(?:en)?\b/, { color: '#c9a15a', metalness: 0.9, roughness: 0.32 }],
  [/\bmarble\b/, { color: '#e4e0d7', roughness: 0.34, metalness: 0, texture: 'marble' }],
  [/\b(?:dark\s+)?wood(?:en)?\b/, { color: '#4a3626', roughness: 0.75, metalness: 0, texture: 'wood' }],
  [/\bglass\b/, { color: '#e8ecec', roughness: 0.06, metalness: 0, transmission: 0.85, opacity: 0.4 }],
  // bottle glass reads as dense green — after generic glass so it wins
  [/\bbottle glass\b/, { color: '#2c4433', roughness: 0.08, metalness: 0, transmission: 0.45, opacity: 0.85 }],
  [/\bpine|birch|maple|beech|ash|plywood\b/, { color: '#c4a882', roughness: 0.7, metalness: 0, transmission: 0, opacity: 1, texture: 'wood' }],
  [/\bmahogany|cherry\b/, { color: '#5a3327', roughness: 0.48, metalness: 0, transmission: 0, opacity: 1, texture: 'grain' }],
  [/\bwicker|rattan|bamboo\b/, { color: '#a8875a', roughness: 0.85, metalness: 0, transmission: 0, opacity: 1 }],
  [/\bgranite\b/, { color: '#5c5a58', roughness: 0.55, metalness: 0.05, transmission: 0, opacity: 1 }],
  [/\b(?:cast )?iron\b/, { color: '#3d3d3f', metalness: 0.9, roughness: 0.5, transmission: 0, opacity: 1 }],
  [/\bcarbon fiber\b/, { color: '#26262a', metalness: 0.35, roughness: 0.35, transmission: 0, opacity: 1 }],
  [/\bliquid|water|juice\b/, { roughness: 0.15, metalness: 0, transmission: 0.3, opacity: 0.85 }],
  [/\bmarble counter\b/, { color: '#e4e0d7', roughness: 0.34 }],
  [/\bleather\b/, { color: '#6b4a33', roughness: 0.65 }],
  [/\bconcrete|stone\b/, { color: '#9a978f', roughness: 0.85 }],
  [/\bneon|glowing\b/, { emissiveIntensity: 1.6 }],
  [/\bwalnut|oak\b/, { color: '#644632', roughness: 0.44, metalness: 0, transmission: 0, opacity: 1, texture: 'grain', clearcoat: 0.16, clearcoatRoughness: 0.32 }],
  [/\btitanium\b/, { color: '#969994', metalness: 1, roughness: 0.4, transmission: 0, opacity: 1 }],
  [/\balumin(?:um|ium)\b/, { color: '#bbc0c2', metalness: 1, roughness: 0.32, transmission: 0, opacity: 1 }],
  [/\bceramic|porcelain\b/, { color: '#eae5da', roughness: 0.27, metalness: 0, transmission: 0, opacity: 1, clearcoat: 0.35 }],
  [/\brubber\b/, { color: '#242422', roughness: 0.94, metalness: 0, transmission: 0, opacity: 1 }],
  [/\bplastic|painted\b/, { color: '#9a968f', roughness: 0.48, metalness: 0, transmission: 0, opacity: 1 }],
  [/\bpaper|cardboard\b/, { color: '#f0ebdd', roughness: 0.86, metalness: 0, transmission: 0, opacity: 1 }],
  [/\bleather|suede\b/, { roughness: 0.68, metalness: 0, transmission: 0, opacity: 1, texture: 'leather' }],
  [/\bfabric|textile|linen|woven|upholstery|velvet|canvas\b/, { color: '#8f8578', roughness: 0.92, metalness: 0, transmission: 0, opacity: 1, texture: 'fabric' }],
  [/\bcopper|brass|bronze\b/, { color: '#a8734a', metalness: 0.85, roughness: 0.35 }],
];

export function colorOf(words: string[]): string | null {
  for (const w of words) for (const [re, hex] of COLORS) if (re.test(w)) return hex;
  return null;
}

export function materialOf(words: string[], fallback: MaterialSpec): MaterialSpec {
  const m: MaterialSpec = { ...fallback };
  for (const w of words) for (const [re, patch] of MATERIALS) {
    // A steel marble is a ball, not a piece of veined stone.
    if (patch.texture === 'marble' && /\bsteel marble\b/.test(w)) continue;
    if (re.test(w)) Object.assign(m, patch);
  }
  const c = colorOf([...words].reverse()); if (c) m.color = c;
  const text = words.join(' ');
  if (/smoked|smoky/.test(text) && (m.transmission ?? 0) > 0) { m.color = '#888078'; m.attenuationColor = '#615548'; m.attenuationDistance = 0.12; }
  if (/\bamber\b/.test(text)) m.color = '#b56d25';
  if (/\bbrushed\b/.test(text) && (m.metalness ?? 0) > 0.5) { m.texture = 'brushed'; m.roughness = 0.38; }
  if (/\bmatte|satin\b/.test(text)) m.roughness = Math.max(m.roughness, 0.5);
  if (/\bpolished|gloss\b/.test(text)) m.roughness = 0.16;
  if ((m.transmission ?? 0) > 0) m.opacity = 1;
  return m;
}

// descriptor vocabulary → uniform scale on the node

// "shorter"/"taller" change height, not footprint

// "longer"/"wider" stretch the footprint

// "the back" / "against the wall" / "on the counter" → placement
function positionOf(o: WorldObject, base: [number, number, number]): [number, number, number] {
  const [x, y, z] = base;
  const l = (o.location ?? '').toLowerCase();
  if (/\bback\b|against the (back )?wall/.test(l)) return [x, y, z - 2.1];
  if (/\bfront|entrance|window\b/.test(l)) return [x, y, z + 2.1];
  if (/\bleft\b/.test(l)) return [x - 1.6, y, z];
  if (/\bright\b/.test(l)) return [x + 1.6, y, z];
  if (/\boutside|terrace|street\b/.test(l)) return [x, y, z + 4];
  if (/\bcenter|middle\b/.test(l)) return [x, y, z];
  return [x, y, z];
}

// a pointer drag is a canonical offset on whatever the layout
// computed — applied last, always on top of the derived position
const withOffset = (o: WorldObject, p: [number, number, number]): [number, number, number] =>
  o.offset ? [p[0] + o.offset[0], p[1] + o.offset[1], p[2] + o.offset[2]] : p;
const sizeOf = (o: WorldObject, words: string[]): number => scaleOf(words) * (o.sizeScale ?? 1);

// Vertical bounds of the local geometry, including part rotations. These are
// conservative boxes for curved shapes, not a general collision solver.
const localYBounds = (n: SceneNode): [number, number] => {
  let bottom = Infinity, top = -Infinity;
  for (const p of n.parts) {
    const radius = p.radius ?? (p.shape === 'tube' ? 0.01 : p.shape === 'capsule' ? 0.2 : 0.3);
    const half = p.size?.map((v) => v / 2) ?? [radius,
      p.shape === 'sphere' ? radius : (p.height ?? 0.6) / 2 + (p.shape === 'capsule' ? radius : 0), radius];
    const lo = half.map((v) => -v), hi = [...half];
    if (p.profile?.length) {
      const r = Math.max(...p.profile.map(([x]) => Math.abs(x)));
      lo[0] = lo[2] = -r; hi[0] = hi[2] = r;
      lo[1] = Math.min(...p.profile.map(([, y]) => y));
      hi[1] = Math.max(...p.profile.map(([, y]) => y));
    }
    if (p.path?.length) for (let axis = 0; axis < 3; axis++) {
      lo[axis] = Math.min(...p.path.map((v) => v[axis])) - radius;
      hi[axis] = Math.max(...p.path.map((v) => v[axis])) + radius;
    }
    const [rx, ry, rz] = p.rotate ?? [0, 0, 0];
    // Y row of Three's default XYZ Euler matrix.
    const row = [Math.cos(rx) * Math.sin(rz) + Math.sin(rx) * Math.sin(ry) * Math.cos(rz),
      Math.cos(rx) * Math.cos(rz) - Math.sin(rx) * Math.sin(ry) * Math.sin(rz),
      -Math.sin(rx) * Math.cos(ry)];
    let min = p.offset?.[1] ?? 0, max = min;
    for (let axis = 0; axis < 3; axis++) {
      min += Math.min(row[axis] * lo[axis], row[axis] * hi[axis]);
      max += Math.max(row[axis] * lo[axis], row[axis] * hi[axis]);
    }
    bottom = Math.min(bottom, min); top = Math.max(top, max);
  }
  return n.parts.length ? [bottom * n.scale * n.heightScale, top * n.scale * n.heightScale] : [0, 0];
};
const topYOf = (n: SceneNode): number => n.position[1] + localYBounds(n)[1];
const applyStacking = (nodes: SceneNode[], objects: WorldObject[]) => {
  const settled = new Set<string>(), visiting = new Set<string>();
  const settle = (n: SceneNode) => {
    if (settled.has(n.id) || visiting.has(n.id)) return;
    visiting.add(n.id);
    const src = objects.find((o) => o.id === n.id && o.placedOn);
    const t = src ? nodes.find((x) => x.id === src.placedOn) : null;
    if (src && t && !visiting.has(t.id)) {
      settle(t);
      // Actual bottom contacts the target top, including centered geometry.
      // No arbitrary index-based spread that moves the requested center.
      n.position = [t.position[0], topYOf(t) - localYBounds(n)[0], t.position[2]];
      n.resting = true;
    }
    visiting.delete(n.id); settled.add(n.id);
  };
  for (const n of nodes) settle(n);
};

// a node's rough half-extent on an axis — for face-flush attach and
// nothing else. Approximate is honest: the join reads as contact.
const halfExtent = (n: SceneNode, axis: 0 | 1 | 2): number => {
  let e = 0;
  for (const p of n.parts)
    e = Math.max(e, (p.size ? (p.size[axis] ?? 0) / 2 : (p.radius ?? 0) + (axis === 1 ? (p.height ?? 0) / 2 : 0)) + Math.abs(p.offset?.[axis] ?? 0));
  const s = axis === 0 ? n.widthScale : axis === 1 ? n.heightScale : (n.depthScale ?? 1);
  return e * n.scale * s;
};

// ── structural attach — canonical `parent` on a FREE object makes
// its node a rigid follower of the parent's node. Form-parts are
// already resolved inside assemblyNodes (form.position IS their
// local transform); this pass handles everything the layout emits.
//
//   attachOffset → parent.pos + offset (measured at the gesture —
//                  the join is where the hand left it)
//   absent       → face-flush: slide to the parent's face on the
//                  side the child came from, same height (voice)
//
// A carrier's turn swings its members: `attachYaw` records the
// parent's rotateY at attach; the yaw delta rotates the offset —
// measured joins orbit rigidly, unmeasured joins flush to the same
// direction swung around the carrier. Chains compose one pass at a
// time. Runs BEFORE applyStacking so a vase on an attached shelf
// lands on the shelf's final position. Cycles can't exist (the
// reducer refuses them); a depth cap guards malformed worlds anyway.
const applyAttachments = (nodes: SceneNode[], objects: WorldObject[], subjectId?: string) => {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const objOf = new Map(objects.map((o) => [o.id, o]));
  const pending = objects.filter((o) =>
    o.parent && o.parent !== subjectId && !o.form && byId.has(o.id) && byId.has(o.parent));
  const rotY = (v: [number, number], r: number): [number, number] =>
    [v[0] * Math.cos(r) - v[1] * Math.sin(r), v[0] * Math.sin(r) + v[1] * Math.cos(r)];
  for (let pass = 0; pass < 8 && pending.length; pass++)
    for (let i = pending.length - 1; i >= 0; i--) {
      const o = pending[i];
      // resolve parents first — chains compose one pass at a time
      if (pending.some((p) => p.id === o.parent)) continue;
      const n = byId.get(o.id)!, t = byId.get(o.parent!)!;
      // swing = how far the carrier turned since the join was made
      const pObj = objOf.get(o.parent!);
      const swing = (pObj?.rotateY ?? 0) - (o.attachYaw ?? pObj?.rotateY ?? 0);
      if (o.attachOffset) {
        const [rx, rz] = rotY([o.attachOffset[0], o.attachOffset[2]], swing);
        n.position = [t.position[0] + rx, t.position[1] + o.attachOffset[1], t.position[2] + rz];
      } else {
        const te = [halfExtent(t, 0), halfExtent(t, 2)];
        const ce = [halfExtent(n, 0), halfExtent(n, 2)];
        const [dx, dz] = rotY([n.position[0] - t.position[0], n.position[2] - t.position[2]], swing);
        if (Math.abs(dx) > Math.abs(dz))
          n.position = [t.position[0] + Math.sign(dx || 1) * (te[0] + ce[0] + 0.01), n.position[1], t.position[2]];
        else
          n.position = [t.position[0], n.position[1], t.position[2] + Math.sign(dz || 1) * (te[1] + ce[1] + 0.01)];
      }
      pending.splice(i, 1);
    }
};

// ── surface text — a canonical `label` becomes a decal on the
// object's front face (+Z extent of its own parts). Content and
// color come from the object; placement is derived, not authored.
//
// Typography resolves like materials do: explicit label fields win;
// otherwise the idea's taste leans dress the words — "luxury" reaches
// a wide-tracked serif, "industrial" a heavy condensed mono. Web-safe
// stacks only — no font files, honest fallbacks.
const TYPE_PROFILES: Record<string, { font: string; weight: string; spacing: number }> = {
  luxury:     { font: 'Didot, "Bodoni MT", "Playfair Display", Georgia, serif', weight: '400', spacing: 0.22 },
  minimal:    { font: 'system-ui, "Helvetica Neue", Arial, sans-serif', weight: '400', spacing: 0.03 },
  industrial: { font: '"Arial Narrow", "Helvetica Neue Condensed", "Courier New", monospace', weight: '700', spacing: 0.1 },
  playful:    { font: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif', weight: '700', spacing: 0.05 },
  vintage:    { font: 'Palatino, "Book Antiqua", Georgia, serif', weight: '600', spacing: 0.12 },
  script:     { font: '"Brush Script MT", "Segoe Script", "Snell Roundhand", cursive', weight: '400', spacing: 0.03 },
};
const TYPE_WORDS: Record<string, keyof typeof TYPE_PROFILES> = {
  luxury: 'luxury', luxurious: 'luxury', premium: 'luxury', elegant: 'luxury', refined: 'luxury', upscale: 'luxury', fancy: 'luxury', opulent: 'luxury', prestige: 'luxury',
  minimal: 'minimal', minimalist: 'minimal', modern: 'minimal', clean: 'minimal', swiss: 'minimal', stark: 'minimal', understated: 'minimal',
  industrial: 'industrial', brutalist: 'industrial', technical: 'industrial', utilitarian: 'industrial', mono: 'industrial', monospace: 'industrial',
  playful: 'playful', fun: 'playful', friendly: 'playful', casual: 'playful', whimsical: 'playful',
  vintage: 'vintage', retro: 'vintage', classic: 'vintage', traditional: 'vintage', heritage: 'vintage', timeless: 'vintage', artisan: 'vintage',
  script: 'script', handwritten: 'script', hand: 'script', artisanal: 'script', craft: 'script', bespoke: 'script',
};
const FONT_STACKS: Record<string, string> = {
  serif: 'Georgia, "Times New Roman", "Playfair Display", serif',
  sans: 'system-ui, "Helvetica Neue", Arial, sans-serif',
  mono: '"Courier New", "SF Mono", monospace',
  script: '"Brush Script MT", "Segoe Script", cursive',
  condensed: '"Arial Narrow", "Helvetica Neue Condensed", sans-serif',
};
const typeLean = (w: WorldState) => {
  for (const wd of [...(w.taste ?? []), ...w.descriptors, ...(w.style ?? [])]) {
    const hit = TYPE_WORDS[wd] ?? TYPE_WORDS[wd.replace(/ous$/, 'y')] ?? TYPE_WORDS[wd.replace(/ist$/, 'al')];
    if (hit) return TYPE_PROFILES[hit];
  }
  return null;
};
const typeStyle = (label: NonNullable<WorldObject['label']>, w: WorldState) => {
  const lean = typeLean(w);
  return {
    font: label.font ? (FONT_STACKS[label.font] ?? label.font) : lean?.font ?? 'system-ui, -apple-system, sans-serif',
    weight: label.weight ?? lean?.weight ?? '600',
    spacing: label.spacing ?? lean?.spacing ?? 0.04,
    align: label.align ?? 'center' as const,
    italic: label.italic ?? false,
  };
};
const applyLabels = (nodes: SceneNode[], w: WorldState) => {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const targets: { id: string; label: NonNullable<WorldObject['label']> }[] = [
    ...w.objects.filter((o) => o.label?.content).map((o) => ({ id: o.id, label: o.label! })),
    ...(w.subjectLabel?.content && w.subjectId ? [{ id: w.subjectId, label: w.subjectLabel }] : []),
  ];
  for (const { id, label } of targets) {
    const n = byId.get(id);
    if (!n) continue;
    // front = the deepest +Z extent among the node's own parts
    let front = 0, midY = 0, span = 0.2;
    for (const p of n.parts) {
      const halfZ = p.size ? p.size[2] / 2 : (p.radius ?? 0);
      front = Math.max(front, (p.offset?.[2] ?? 0) + halfZ);
      midY += (p.offset?.[1] ?? 0) + (p.height ?? p.size?.[1] ?? 0) / 2;
      span = Math.max(span, p.size?.[0] ?? (p.radius ?? 0.1) * 2);
    }
    midY /= Math.max(1, n.parts.length);
    const lh = label.size ?? 0.07;                           // nominal letter height, meters
    const ts = typeStyle(label, w);
    const lw = Math.min(span * 0.92, lh * 0.62 * label.content.length + lh);
    n.parts.push({
      shape: 'plane', size: [lw, lh * 1.6, 0],
      offset: [0, midY, front + 0.003],
      material: { color: '#ffffff', roughness: 0.8 },
      castShadow: false, name: 'label-decal',
      text: { content: label.content, color: label.color, ...ts },
    });
  }
};

// ── primitive builders — pure parametric parts ───────────────
// the fill a bottle carries — a revolution matching the interior so the
// surface line ends at the glass instead of clipping through the shoulder
const LIQUID_PROFILE: [number, number][] =
  [[0.02, 0.05], [0.24, 0.05], [0.28, 0.1], [0.29, 0.9], [0.26, 0.96], [0.12, 1.0], [0, 1.0]];

// a cap that seats over the lip instead of floating on top of it
const CAP_PROFILE: [number, number][] =
  [[0.128, 0], [0.145, 0.02], [0.147, 0.1], [0.138, 0.14], [0.1, 0.165], [0, 0.17]];

function bottleParts(mat: MaterialSpec, solid: boolean): Part[] {
  // a classic bottle silhouette: foot → shoulder → neck.
  // "white bottle" is milk glass — opaque, glossy, the liquid only
  // whispers through. unstated color means clear glass.
  const body = (mat.metalness ?? 0) > 0.5
    ? { ...mat, clearcoat: 0.5, clearcoatRoughness: 0.3 }
    : solid
      ? { ...mat, transmission: 0.14, opacity: 0.95, thickness: 0.6, roughness: Math.min(mat.roughness, 0.26), clearcoat: 0.5, clearcoatRoughness: 0.22 }
      : { ...mat, transmission: Math.max(mat.transmission ?? 0, 0.85), opacity: Math.min(mat.opacity ?? 1, 0.4), roughness: Math.min(mat.roughness, 0.08), clearcoat: 0.6, clearcoatRoughness: 0.12 };
  return [{
    shape: 'lathe',
    // punt → heel → body → shoulder → neck → lip
    profile: [[0.04, 0.02], [0.24, 0.01], [0.33, 0.06], [0.355, 0.12], [0.36, 0.95],
              [0.345, 1.1], [0.28, 1.22], [0.19, 1.3], [0.125, 1.38], [0.115, 1.5],
              [0.115, 1.6], [0.125, 1.63], [0.125, 1.68]],
    material: body, castShadow: true, name: 'body',
  }];
}

// canonical components a bottle-ish product carries — rendered as parts of the
// subject until the user names them as real entities; inferred, never
// pretending to be user-directed
function inferredBottleParts(objs: WorldObject[], subjH: number): Part[] {
  const has = (re: RegExp) => objs.some((o) => re.test(o.name));
  const parts: Part[] = [];
  if (!has(/liquid|water|juice/))
    parts.push({ shape: 'lathe', profile: LIQUID_PROFILE, offset: [0, 0.03, 0], material: { color: '#cfe0e0', transmission: 0.4, opacity: 0.55, roughness: 0.1 }, name: 'inferred-liquid' });
  if (!has(/label|sticker|tag/))
    parts.push({ shape: 'cylinder', radius: 0.365, height: 0.3, offset: [0, 0.55 * subjH, 0], material: { color: '#f2ede2', roughness: 0.62 }, name: 'inferred-label' });
  if (!has(/cap|lid|crown|stopper/))
    parts.push({ shape: 'lathe', profile: CAP_PROFILE, offset: [0, 1.52 * subjH, 0], material: { color: '#8f8d88', metalness: 0.85, roughness: 0.3 }, castShadow: true, name: 'inferred-cap' });
  return parts;
}

// a credible small launch vehicle — engine bell → interstage body →
// ogive nose. ~1.6 units tall so 'taller'/'wider' scales read honestly.
function rocketParts(mat: MaterialSpec): Part[] {
  const dark = { color: '#2e2e30', metalness: 0.85, roughness: 0.35 };
  const bodyMat = { ...mat, metalness: Math.max(mat.metalness ?? 0, 0.55), roughness: Math.min(mat.roughness, 0.35), clearcoat: 0.3, clearcoatRoughness: 0.25 };
  const parts: Part[] = [
    // engine bell — flared nozzle, dark high-temp alloy
    { shape: 'lathe', profile: [[0.045, 0], [0.07, 0.015], [0.105, 0.07], [0.125, 0.13]], material: dark, castShadow: true, name: 'nozzle' },
    // combustion glow inside the bell — the engine reads as alive
    { shape: 'cylinder', radius: 0.038, height: 0.012, offset: [0, 0.008, 0], material: { color: '#ffb36b', emissive: '#ff9a3c', emissiveIntensity: 2.2, roughness: 0.4 }, name: 'engine-glow' },
    // body stack — skirt → tank section → ogive nose cone
    { shape: 'lathe', profile: [[0.125, 0.12], [0.15, 0.17], [0.155, 0.3], [0.155, 1.02], [0.145, 1.16], [0.115, 1.32], [0.06, 1.45], [0.005, 1.54]], material: bodyMat, castShadow: true, name: 'body' },
    // stage separation band
    { shape: 'cylinder', radius: 0.158, height: 0.025, offset: [0, 0.68, 0], material: { color: '#3a3a3c', metalness: 0.7, roughness: 0.4 }, name: 'interstage' },
    // payload ring at the nose base
    { shape: 'cylinder', radius: 0.146, height: 0.012, offset: [0, 1.16, 0], material: dark, name: 'payload-ring' },
  ];
  // three fins at the base — thin swept boxes, 120° apart
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    parts.push({ shape: 'box', size: [0.025, 0.3, 0.17], offset: [Math.sin(a) * 0.18, 0.26, Math.cos(a) * 0.18], rotate: [0, a, 0], material: dark, castShadow: true, name: `fin-${i + 1}` });
  }
  // grid fins near the top — the reusable-rocket tell
  for (let i = 0; i < 2; i++) {
    const a = (i / 2) * Math.PI;
    parts.push({ shape: 'box', size: [0.018, 0.09, 0.12], offset: [Math.sin(a) * 0.17, 1.12, Math.cos(a) * 0.17], rotate: [0, a, 0], material: { color: '#8a8d90', metalness: 0.8, roughness: 0.5 }, name: `grid-fin-${i + 1}` });
  }
  return parts;
}

export function shapePartsFor(o: WorldObject, mat: MaterialSpec, w?: WorldState): Part[] {
  const n = o.name.toLowerCase();
  if (/rocket|missile|launch(?:er| vehicle)|spacecraft|sounding/.test(n)) return rocketParts(mat);
  // named rocket components
  if (/engine|motor|thruster|nozzle/.test(n))
    return [
      { shape: 'lathe', profile: [[0.05, 0], [0.09, 0.03], [0.13, 0.12], [0.11, 0.18]], material: { color: '#2e2e30', metalness: 0.85, roughness: 0.35 }, castShadow: true, name: n },
      { shape: 'cylinder', radius: 0.04, height: 0.015, offset: [0, 0.01, 0], material: { color: '#ffb36b', emissive: '#ff9a3c', emissiveIntensity: 2.2, roughness: 0.4 }, name: 'glow' },
    ];
  if (/fin|wing|grid/.test(n))
    return [{ shape: 'box', size: [0.03, 0.4, 0.22], offset: [0, 0.2, 0], material: { ...mat, metalness: Math.max(mat.metalness ?? 0, 0.7), roughness: 0.4 }, castShadow: true, name: n }];
  if (/stage|booster|tank|fuselage/.test(n))
    return [{ shape: 'lathe', profile: [[0.14, 0], [0.16, 0.05], [0.16, 0.95], [0.13, 1.05], [0.02, 1.12]], material: { ...mat, metalness: Math.max(mat.metalness ?? 0, 0.5), roughness: 0.35 }, castShadow: true, name: n }];
  if (/nose|fairing|payload|capsule/.test(n))
    return [{ shape: 'lathe', profile: [[0.14, 0], [0.15, 0.06], [0.12, 0.2], [0.06, 0.32], [0.005, 0.4]], material: { ...mat, metalness: Math.max(mat.metalness ?? 0, 0.5), roughness: 0.3 }, castShadow: true, name: n }];
  if (/leg|landing gear|strut/.test(n))
    return [
      { shape: 'cylinder', radius: 0.02, height: 0.5, offset: [0, 0.28, 0], rotate: [0, 0, 0.5], material: { color: '#3a3a3c', metalness: 0.8, roughness: 0.4 }, name: 'leg' },
      { shape: 'box', size: [0.16, 0.03, 0.1], offset: [0.14, 0.015, 0], material: { color: '#3a3a3c', metalness: 0.8, roughness: 0.4 }, name: 'foot' },
    ];
  if (/bottle|flask|vase|decanter/.test(n)) {
    const ow = [o.name, ...o.descriptors, o.material ?? ''].join(' ');
    const clearish = /glass|crystal|clear|transparent|frosted/.test(ow);
    return bottleParts(mat, (mat.metalness ?? 0) > 0.5 || (colorOf([o.name, ...o.descriptors]) !== null && !clearish));
  }
  if (/perfume|cologne/.test(n))
    return [
      { shape: 'box', size: [0.52, 0.9, 0.24], material: { ...mat, transmission: Math.max(mat.transmission ?? 0, 0.6), opacity: Math.min(mat.opacity ?? 1, 0.55), roughness: 0.08 }, castShadow: true, name: 'flacon' },
      { shape: 'box', size: [0.3, 0.16, 0.3], offset: [0, 0.53, 0], material: { color: '#b8b0a4', metalness: 0.9, roughness: 0.25 }, castShadow: true, name: 'cap' },
    ];
  if (/\bcan\b|tin\b/.test(n))
    return [
      { shape: 'cylinder', radius: 0.26, height: 1.0, material: { ...mat, metalness: Math.max(mat.metalness ?? 0, 0.75), roughness: Math.min(mat.roughness, 0.35) }, castShadow: true, name: 'body' },
      { shape: 'cylinder', radius: 0.2, height: 0.03, offset: [0, 0.52, 0], material: { color: '#c9ccd1', metalness: 0.9, roughness: 0.3 }, name: 'lid' },
    ];
  if (/watch|timepiece/.test(n))
    return [
      { shape: 'cylinder', radius: 0.3, height: 0.09, offset: [0, 0.5, 0], material: { color: '#2a2a28', metalness: 0.85, roughness: 0.25 }, castShadow: true, name: 'case' },
      { shape: 'cylinder', radius: 0.26, height: 0.02, offset: [0, 0.56, 0], material: { color: '#e8e4dc', roughness: 0.4 }, name: 'face' },
      { shape: 'box', size: [0.16, 0.9, 0.03], offset: [0, 0.5, 0], material: { ...mat, roughness: 0.7 }, name: 'strap' },
    ];
  if (/phone|laptop|tablet|screen|device/.test(n))
    return [
      { shape: 'box', size: [0.6, 1.2, 0.05], material: { color: '#1c1c1e', metalness: 0.6, roughness: 0.35 }, castShadow: true, name: 'body' },
      { shape: 'box', size: [0.54, 1.1, 0.01], offset: [0, 0, 0.031], material: { color: '#223038', emissive: '#3a5a6a', emissiveIntensity: 0.35, roughness: 0.2 }, name: 'screen' },
    ];
  if (/shoe|sneaker|boot/.test(n))
    return [
      { shape: 'box', size: [0.75, 0.12, 0.28], offset: [0, 0.06, 0], material: { color: '#e8e4dc', roughness: 0.7 }, castShadow: true, name: 'sole' },
      { shape: 'capsule', radius: 0.16, height: 0.4, offset: [-0.05, 0.22, 0], material: mat, castShadow: true, name: 'upper' },
    ];
  if (/\bbox|package|packaging|crate|carton\b/.test(n))
    return [
      { shape: 'box', size: [0.55, 0.42, 0.55], material: { ...mat, roughness: Math.max(mat.roughness, 0.7) }, castShadow: true, name: 'body' },
      { shape: 'box', size: [0.56, 0.05, 0.56], offset: [0, 0.235, 0], material: { ...mat, roughness: Math.max(mat.roughness, 0.7) }, name: 'lid' },
    ];
  if (/door|entrance/.test(n))
    return [
      { shape: 'box', size: [0.9, 2.1, 0.06], material: mat, castShadow: true, name: 'panel' },
      { shape: 'sphere', radius: 0.035, offset: [0.34, 0, 0.05], material: { color: '#b8b0a4', metalness: 0.9, roughness: 0.3 }, name: 'knob' },
    ];
  if (/window|skylight/.test(n))
    return [
      { shape: 'box', size: [1.2, 1.4, 0.05], material: { color: '#cfd8dc', transmission: 0.5, opacity: 0.35, roughness: 0.1 }, name: 'glass' },
      { shape: 'box', size: [1.3, 0.06, 0.08], offset: [0, -0.73, 0], material: { color: '#5a5248', roughness: 0.7 }, name: 'sill' },
    ];
  if (/pendant|chandelier|lamp|light fixture|sconce/.test(n))
    return [
      { shape: 'cylinder', radius: 0.008, height: 0.7, offset: [0, 0.45, 0], material: { color: '#3a3a38', roughness: 0.6 }, name: 'cord' },
      // a shallow dome shade — the fixture silhouette, not a bare bulb
      { shape: 'lathe', profile: [[0.02, 0.19], [0.1, 0.15], [0.17, 0.07], [0.18, 0.04]], offset: [0, 0.02, 0], material: { color: '#2e2c2a', metalness: 0.7, roughness: 0.45 }, name: 'shade' },
      { shape: 'sphere', radius: 0.09, offset: [0, 0.03, 0], material: { color: '#ffd9a0', emissive: '#ffbe78', emissiveIntensity: 1.6, roughness: 0.4 }, name: 'bulb' },
    ];
  if (/fridge|refrigerator|cooler/.test(n))
    return [
      { shape: 'box', size: [0.9, 1.9, 0.7], offset: [0, 0.95, 0], material: { ...mat, metalness: Math.max(mat.metalness ?? 0, 0.5), roughness: 0.3 }, castShadow: true, name: 'body' },
      { shape: 'box', size: [0.03, 0.9, 0.04], offset: [0.38, 0.95, 0.37], material: { color: '#c9ccd1', metalness: 0.9, roughness: 0.3 }, name: 'handle' },
    ];
  if (/cup\b|mug\b|tumbler/.test(n))
    return [{ shape: 'lathe', profile: [[0.14, 0], [0.17, 0.02], [0.19, 0.3], [0.2, 0.34]], material: { ...mat, roughness: Math.max(mat.roughness, 0.35) }, castShadow: true, name: n }];
  if (/wine glass|goblet|champagne/.test(n))
    return [
      { shape: 'cylinder', radius: 0.14, height: 0.015, offset: [0, 0.01, 0], material: mat, name: 'foot' },
      { shape: 'cylinder', radius: 0.015, height: 0.22, offset: [0, 0.13, 0], material: mat, name: 'stem' },
      { shape: 'lathe', profile: [[0.02, 0], [0.13, 0.06], [0.15, 0.2], [0.12, 0.3]], offset: [0, 0.26, 0], material: { ...mat, transmission: 0.75, opacity: 0.3, roughness: 0.05 }, name: 'bowl' },
    ];
  if (/cap|lid|crown|stopper/.test(n))
    return [{ shape: 'lathe', profile: CAP_PROFILE, material: mat, castShadow: true, name: n }];
  if (/liquid|water|juice|wine|coffee/.test(n))
    return [{ shape: 'lathe', profile: LIQUID_PROFILE, material: { ...mat, transmission: Math.min(mat.transmission ?? 0.1, 0.1), opacity: 0.97, roughness: 0.1, attenuationColor: mat.color, attenuationDistance: 0.22 }, castShadow: false, name: n }];
  if (/label|sticker|tag/.test(n))
    return [{ shape: 'cylinder', radius: 0.365, height: 0.34, material: { ...mat, roughness: 0.6, metalness: 0 }, name: n }];
  if (/glass|cup|tumbler|mug/.test(n))
    return [{ shape: 'lathe', profile: [[0.16, 0], [0.2, 0.02], [0.24, 0.55], [0.25, 0.6]], material: { ...mat, transmission: mat.transmission ?? 0.7, opacity: 0.35 }, name: n }];
  if (/bar|counter|espresso/.test(n))
    return [
      { shape: 'box', size: [2.4, 0.09, 0.78], offset: [0, 1.06, 0], material: mat, castShadow: true, name: 'top' },
      { shape: 'box', size: [2.28, 1.0, 0.62], offset: [0, 0.5, -0.03], material: { color: '#4a3b2e', roughness: 0.6, texture: 'wood' }, castShadow: true, name: 'body' },
      // brass foot rail — the hospitality detail that makes a bar read as a bar
      { shape: 'cylinder', radius: 0.022, height: 2.3, offset: [0, 0.24, 0.36], rotate: [0, 0, Math.PI / 2], material: { color: '#a87840', metalness: 0.9, roughness: 0.3 }, name: 'foot-rail' },
    ];
  if (/shelf|shelves|bookcase|rack/.test(n))
    return [
      { shape: 'box', size: [0.05, 1.7, 0.36], offset: [-1.0, 0.85, 0], material: mat, name: 'side' },
      { shape: 'box', size: [0.05, 1.7, 0.36], offset: [1.0, 0.85, 0], material: mat, name: 'side' },
      { shape: 'box', size: [2.0, 0.05, 0.36], offset: [0, 0.3, 0], material: mat, castShadow: true, name: 'plank' },
      { shape: 'box', size: [2.0, 0.05, 0.36], offset: [0, 0.85, 0], material: mat, castShadow: true, name: 'plank' },
      { shape: 'box', size: [2.0, 0.05, 0.36], offset: [0, 1.4, 0], material: mat, castShadow: true, name: 'plank' },
      { shape: 'box', size: [2.0, 1.7, 0.04], offset: [0, 0.85, -0.18], material: mat, name: 'back' },
    ];
  if (/table/.test(n))
    return [
      { shape: 'cylinder', radius: 0.55, height: 0.07, offset: [0, 0.74, 0], material: { ...mat, texture: mat.texture ?? 'wood' }, castShadow: true, name: 'top' },
      { shape: 'cylinder', radius: 0.04, height: 0.72, offset: [0, 0.37, 0], material: { color: '#3a3a38', metalness: 0.6, roughness: 0.4 }, name: 'leg' },
      { shape: 'cylinder', radius: 0.26, height: 0.03, offset: [0, 0.015, 0], material: { color: '#3a3a38', metalness: 0.6, roughness: 0.4 }, name: 'foot' },
    ];
  if (/chair|stool|seat/.test(n))
    return [
      { shape: 'box', size: [0.42, 0.05, 0.42], offset: [0, 0.46, 0], material: { ...mat, texture: mat.texture ?? 'wood' }, castShadow: true, name: 'seat' },
      { shape: 'box', size: [0.42, 0.52, 0.05], offset: [0, 0.76, -0.2], rotate: [-0.07, 0, 0], material: { ...mat, texture: mat.texture ?? 'wood' }, name: 'back' },
      { shape: 'box', size: [0.04, 0.46, 0.04], offset: [0.18, 0.23, 0.18], material: { color: '#3a3a38', metalness: 0.5, roughness: 0.5 }, name: 'leg' },
      { shape: 'box', size: [0.04, 0.46, 0.04], offset: [-0.18, 0.23, 0.18], material: { color: '#3a3a38', metalness: 0.5, roughness: 0.5 }, name: 'leg' },
      { shape: 'box', size: [0.04, 0.46, 0.04], offset: [0.18, 0.23, -0.18], material: { color: '#3a3a38', metalness: 0.5, roughness: 0.5 }, name: 'leg' },
      { shape: 'box', size: [0.04, 0.46, 0.04], offset: [-0.18, 0.23, -0.18], material: { color: '#3a3a38', metalness: 0.5, roughness: 0.5 }, name: 'leg' },
    ];
  if (/\bbanana|plantain\b/.test(n)) {
    // ripeness/peeled are canonical state: explicit descriptors or
    // the banana model's simParams both reach here
    const words = [n, ...o.descriptors].join(' ');
    const ripe = w?.simParams?.ripeness ?? (/green|unripe/.test(words) ? 0.2 : /overripe|brown|spotty/.test(words) ? 0.85 : 0.55);
    const peeled = (w?.simParams?.peeled ?? 0) > 0.5 || /peeled|open/.test(words);
    const skin = ripe > 0.75 ? '#8a6b34' : ripe > 0.45 ? '#e0b93c' : '#b8bf4a';
    const arc: [number, number, number][] = [[-0.11, 0, 0], [-0.05, 0.07, 0], [0.03, 0.1, 0], [0.1, 0.05, 0], [0.13, -0.01, 0]];
    if (peeled) {
      // flesh body + three skin flaps folded back
      return [
        { shape: 'tube', path: arc, radius: 0.024, offset: [0, 0.03, 0], material: { color: '#f2ecd8', roughness: 0.55 }, castShadow: true, name: n },
        ...([0.4, 0.9, 1.5] as const).map((a, i) => ({
          shape: 'box' as const, size: [0.02, 0.1, 0.045] as [number, number, number],
          offset: [0.02, 0.06 + Math.sin(a) * 0.03, Math.cos(a) * 0.035] as [number, number, number],
          rotate: [a, 0, -0.5] as [number, number, number], material: { color: skin, roughness: 0.7 }, name: `peel-${i + 1}`,
        })),
      ];
    }
    return [
      { shape: 'tube', path: arc, radius: 0.026, offset: [0, 0.03, 0], material: { color: skin, roughness: 0.65 }, castShadow: true, name: n },
      { shape: 'cylinder', radius: 0.008, height: 0.03, offset: [0.135, 0, 0], rotate: [0, 0, 1.2], material: { color: '#5a4a28', roughness: 0.8 }, name: 'stem' },
    ];
  }
  if (/\bcar|coupe|sedan|roadster|vehicle|automobile|racer\b/.test(n)) {
    const wheel = (x: number, z: number): Part => ({ shape: 'cylinder', radius: 0.19, height: 0.09, offset: [x, 0.19, z], rotate: [Math.PI / 2, 0, 0], material: { color: '#1c1c1e', roughness: 0.9 }, name: 'wheel' });
    return [
      wheel(-0.62, 0.42), wheel(0.62, 0.42), wheel(-0.62, -0.42), wheel(0.62, -0.42),
      { shape: 'capsule', radius: 0.26, height: 1.1, offset: [0, 0.32, 0], rotate: [0, 0, Math.PI / 2], material: { ...mat, metalness: Math.max(mat.metalness ?? 0, 0.4), roughness: Math.min(mat.roughness, 0.3) }, castShadow: true, name: 'body' },
      { shape: 'capsule', radius: 0.18, height: 0.55, offset: [0.08, 0.52, 0], rotate: [0, 0, Math.PI / 2], material: { color: '#20262c', transmission: 0.4, opacity: 0.7, roughness: 0.15 }, name: 'cabin' },
    ];
  }
  if (/sign|logo|menu|board/.test(n))
    return [{ shape: 'box', size: [1.1, 0.6, 0.04], material: { ...mat, emissive: mat.color, emissiveIntensity: 0.25 }, castShadow: true, name: n }];
  if (/plant|tree|flower/.test(n))
    return [
      { shape: 'cylinder', radius: 0.16, height: 0.3, offset: [0, 0.15, 0], material: { color: '#7a5a40', roughness: 0.8 }, name: 'pot' },
      { shape: 'sphere', radius: 0.34, offset: [0, 0.62, 0], material: { color: '#47603b', roughness: 0.9 }, name: 'foliage' },
    ];
  // honest default: a considered box, never a stand-in pretense
  return [{ shape: 'box', size: [0.5, 0.5, 0.5], material: mat, castShadow: true, name: n }];
}

// ── lights + mood from environment ───────────────────────────
function moodOf(w: WorldState): SceneSpec['mood'] {
  const t = w.environment.timeOfDay;
  if (t === 'night' || t === 'evening' || t === 'dusk') return 'night';
  if (t === 'golden-hour' || t === 'dawn') return 'golden';
  if (w.environment.weather === 'overcast' || w.environment.weather === 'rain') return 'overcast';
  return 'day';
}

function lightsFor(mood: SceneSpec['mood'], interior: boolean, words: string[]): LightSpec[] {
  const warm = /\bwarm|cozy|intimate|candlelit\b/.test(words.join(' '));
  const dramatic = /\bdramatic|moody\b/.test(words.join(' '));
  const amb = mood === 'night' ? 0.26 : mood === 'overcast' ? 0.55 : mood === 'golden' ? 0.4 : 0.5;
  const key: LightSpec = mood === 'night'
    ? { kind: 'key', color: '#ffd9a0', intensity: dramatic ? 2.8 : 2.1, position: [2.2, 3.4, 1.8] }
    : mood === 'golden'
      ? { kind: 'key', color: '#ffcf96', intensity: 2.6, position: [3.4, 2.2, 2.4] }
      : { kind: 'key', color: '#fff4e4', intensity: dramatic ? 3.2 : 2.4, position: [3.2, 4.2, 2.6] };
  const lights: LightSpec[] = [
    key,
    { kind: 'fill', color: mood === 'night' ? '#8fa3c4' : '#dfe8f0', intensity: mood === 'night' ? 0.75 : 0.8, position: [-3, 2, 2.4] },
    // kicker — a cool rim from behind-left reads the silhouette edge;
    // it's what separates a product render from a flat object
    { kind: 'fill', color: mood === 'night' ? '#5a6b8a' : '#f0f4f8', intensity: mood === 'night' ? 0.5 : 1.15, position: [-2.6, 3.2, -2.8] },
    { kind: 'ambient', color: warm ? '#ffe6c4' : '#e8ecf0', intensity: amb },
  ];
  if (interior || mood === 'night')
    lights.push({ kind: 'point', color: '#ffc890', intensity: 1.3, position: [0, 2.6, -1.2] });
  return lights;
}

// ── camera from semantic camera state ────────────────────────
function cameraFor(w: WorldState, roomScale: number): SceneSpec['camera'] {
  const z = Math.max(0, Math.min(1, w.camera.zoom));
  const dist = (d: number) => d * (1.35 - z * 0.7) * roomScale;
  const shot = w.camera.shot;
  const product = w.subjectKind === 'object' || w.representation === 'object' || !!w.product;
  const target: [number, number, number] = product ? [0, 0.85, 0] : [0, 1.0, 0];
  // perspective shifts the eye, not the subject
  const persp: [number, number, number] | null =
    w.perspective === 'customer' ? [0, 1.55, dist(3.4)] :
    w.perspective === 'architect' || w.perspective === 'owner' ? [1.8, 3.4, dist(4.2)] :
    null;
  if (persp) return { position: persp, target, fov: 38 };
  // "show me the interior" is a facet, not a shot — but in space it
  // means the same thing: step inside. an explicit shot always wins
  if (w.facet === 'interior' && /^(wide|establishing|medium)$/.test(shot ?? ''))
    return { position: [1.7, 1.62, dist(2.0)], target: [0, 1.0 * roomScale, -1.7 * roomScale], fov: 54 };
  switch (shot) {
    case 'close': case 'detail': return { position: [0.5, target[1] + 0.25, dist(1.7)], target, fov: 34 };
    case 'wide': case 'establishing':
      // an establishing shot of a room; a product still stays photographic
      return product
        ? { position: [2.2, 1.9, dist(4.4)], target: [0, 0.8, 0], fov: 39 }
        : { position: [3.2, 2.6, dist(6.4)], target, fov: 42 };
    case 'aerial': return { position: [0.4, 5.6, dist(3.4)], target, fov: 40 };
    case 'back': return { position: [0.4, target[1] + 0.5, -dist(3.1)], target, fov: 38 };
    case 'side': return { position: [dist(3.1), target[1] + 0.4, 0.6], target, fov: 38 };
    // interior = standing just inside the room, eye height, looking
    // toward the far wall — not the dollhouse view with the roof off
    case 'interior': return { position: [1.7, 1.62, dist(2.0)], target: [0, 1.0 * roomScale, -1.7 * roomScale], fov: 54 };
    case 'exterior': return { position: [0.6, 1.7, dist(5.2)], target, fov: 40 };
    default:
      // a space defaults to standing inside it; a product to a hero shot
      return product
        ? { position: [1.15, 1.1, dist(2.5)], target: [0, 0.85, 0], fov: 35 }
        : { position: [2.0, 1.75, dist(3.1)], target: [0, 1.05 * roomScale, -0.6 * roomScale], fov: 48 };
  }
}

// ── environment/grounding from location ──────────────────────
function groundFor(w: WorldState): Ground {
  const loc = (w.environment.location ?? '').toLowerCase();
  // an idea backdrop ("a kettle in a garage") is part of the setting —
  // indoor backdrops read as room floors before the object-studio default
  const bd = (w.environment.backdrop ?? '').toLowerCase();
  if (/garage|workshop|studio\b/.test(bd)) return 'wood';
  if (/outdoor|garden|patio|camping|street|terrace/.test(bd)) return 'street';
  if (/kitchen|counter/.test(bd)) return 'counter';
  if (/marble counter|marble/.test(loc)) return 'marble';
  if (/counter|bar\b/.test(loc)) return 'counter';
  if (/shelf|grocery|store|market|supermarket/.test(loc)) return 'shelf';
  if (/launch\s*pad|launchpad|launch site|spaceport|cape canaveral|starbase|boca chica|runway|pad\b/.test(loc)) return 'pad';
  if (/space|orbit|vacuum|void|interplanetary/.test(loc)) return 'void';
  if (/desert|dunes?|sahara|mars|wasteland|badlands/.test(loc)) return 'desert';
  if (/ocean|sea\b|offshore|open water|ship|deck|beach/.test(loc)) return 'ocean';
  if (/meadow|field|grass|pasture|plain|farm|valley/.test(loc)) return 'meadow';
  if (/street|sidewalk|outside|terrace/.test(loc)) return 'street';
  if (/fridge|refrigerator|kitchen|bathroom|vanity/.test(loc)) return 'counter';
  if (/walnut|wood|desk|living room|showroom/.test(loc)) return 'wood';
  if (isRocketAssembly(w)) return 'lab';
  if (w.subjectKind === 'object' || w.representation === 'object') return 'studio';
  return 'room';
}

// sky/fog tone per environment — the world sets WHERE; this picks
// how the air reads. An explicit backdrop word wins over the
// location default; night always darkens.
const SKY: Record<Ground, string> = {
  lab: '#202a35', studio: '#d3ccc0', room: '#8a8074', wood: '#c9bfae', marble: '#d9d2c6',
  shelf: '#b8b0a2', counter: '#d9d2c6', street: '#c9cdc9',
  pad: '#aec3cf', void: '#05070d', desert: '#e8cf9e', ocean: '#9cbccb', meadow: '#c2d3af',
};
const SKY_WORDS: [RegExp, string][] = [
  [/\bmidnight\b/, '#0e1526'], [/\bcrimson\b/, '#8e2f38'], [/\bscarlet\b/, '#a03a30'],
  [/\bviolet|purple\b/, '#4a3a6b'], [/\bpink\b/, '#e8b7c4'], [/\borange|amber\b/, '#e0a060'],
  [/\bteal\b/, '#3f707a'], [/\bgreen\b/, '#7da27a'], [/\bgrey|gray\b/, '#9a9a94'],
  [/\bblack\b/, '#0d0d10'], [/\bwhite\b/, '#e8e6e0'],
];
function skyFor(w: WorldState, ground: Ground, mood: SceneSpec['mood']): string {
  const bd = w.environment.backdrop;
  if (bd) {
    for (const [re, hex] of SKY_WORDS) if (re.test(bd)) return hex;
    const c = colorOf([bd]); if (c) return c;
  }
  if (ground === 'void') return SKY.void;                 // space is always night
  if (mood === 'night') return '#141311';
  return SKY[ground];
}

// ── inferred furnishing — a restaurant is never an empty box ─
// world knowledge fills plausible furniture into a space the user
// imagined. canonical objects the user names always take precedence;
// these nodes are marked `inferred` — honest defaults, not user facts
function furnishRoom(w: WorldState, roomScale: number): SceneNode[] {
  const subj = `${w.subject ?? ''} ${w.product ?? ''}`.toLowerCase();
  const named = w.objects.map((o) => o.name.toLowerCase());
  const namedIs = (re: RegExp) => named.some((n) => re.test(n));
  const s = roomScale;
  const W = 6 * s, H = 3.2 * s;
  const mk = (name: string, pos: [number, number, number], rot = 0, extra: Partial<SceneNode> = {}): SceneNode => ({
    id: `inferred:${name}:${pos.map((v) => v.toFixed(1)).join(',')}`, name,
    parts: shapePartsFor({ id: 'i', kind: 'object', name, descriptors: [] }, FURNISH[name.split(' ')[0]] ?? { color: '#8a7360', roughness: 0.6 }),
    position: pos, rotationY: rot, scale: 1, heightScale: 1, widthScale: 1, inferred: true, ...extra,
  });
  const chair = (x: number, z: number, rot: number) => mk('chair', [x, 0, z], rot);
  const tableSet = (x: number, z: number): SceneNode[] => [
    mk('table', [x, 0, z]),
    chair(x - 0.75, z, Math.PI / 2), chair(x + 0.75, z, -Math.PI / 2),
  ];
  const nodes: SceneNode[] = [];

  if (/restaurant|caf[ée]|coffee|pizzeria|diner|bistro|trattoria|eatery|bakery|bar\b/.test(subj)) {
    // back service counter + dining tables + pendant warmth + a window
    if (!namedIs(/bar|counter/)) nodes.push(mk('bar', [0, 0, -W / 2 + 0.55]));
    nodes.push(...tableSet(-1.7 * s, 0.5), ...tableSet(0.5 * s, 1.0), ...tableSet(1.9 * s, 0.2));
    for (const x of [-1.7, 0.5, 1.9].map((v) => v * s))
      nodes.push(mk('pendant', [x, H - 0.85, 0.6]));
    nodes.push(mk('window', [-W / 2 + 0.04, 1.5 * s, -0.9], Math.PI / 2));
  } else if (/shop|store|market|grocery|retail|boutique/.test(subj)) {
    for (const z of [-W / 2 + 0.6, -W / 2 + 1.9]) nodes.push(mk('shelf', [0, 0, z], 0, { widthScale: 1.6 }));
    if (!namedIs(/counter/)) nodes.push(mk('bar', [1.6 * s, 0, 1.4 * s], Math.PI / 4));
  } else if (/office|studio|workshop/.test(subj)) {
    nodes.push(...tableSet(-1.4 * s, 0.2), ...tableSet(1.4 * s, -0.6));
  } else {
    // generic space: a focal counter and a pair of seats — just enough
    // structure to read as a place, not enough to presume a program
    if (!namedIs(/bar|counter/)) nodes.push(mk('bar', [0, 0, -W / 2 + 0.55]));
    nodes.push(...tableSet(-1.2 * s, 0.6));
  }
  return nodes;
}

// furnishing material defaults — warm, quiet, plausible
const FURNISH: Record<string, MaterialSpec> = {
  table: { color: '#7a5c42', roughness: 0.55, texture: 'wood' },
  chair: { color: '#5c4a38', roughness: 0.65, texture: 'wood' },
  bar: { color: '#4a3d33', roughness: 0.5, texture: 'wood' },
  shelf: { color: '#6b5b4a', roughness: 0.6, texture: 'wood' },
  pendant: { color: '#ffd9a0', roughness: 0.4 },
  window: { color: '#cfd8dc', roughness: 0.2 },
};

// ── THE STRATEGY INPUT → SCENE ───────────────────────────────
function rocketComponentParts(o: WorldObject, part: Part): Part[] {
  const [diameter, height] = o.form!.size;
  const r = diameter / 2;
  if (o.material === 'dark steel' && (o.name === 'fins' || /^interstage-/.test(o.name)))
    part.material = { ...part.material, color: colorOf(o.descriptors) ?? '#515963', roughness: 0.46, metalness: 0.82 };
  if (o.material === 'satin white painted')
    part.material = { ...part.material, clearcoat: 0.18, clearcoatRoughness: 0.42 };
  if (o.name === 'fins') {
    const reach = diameter / 2;
    const root = diameter / 3.6 * 0.97;
    return [0, 1, 2, 3].map((i) => ({
      ...part, shape: 'fin', name: `fin-${i + 1}`,
      size: [diameter, height, diameter * 0.008], bevel: diameter * 0.002,
      profile: [[root, -height / 2], [reach, -height / 2], [reach, -height * 0.18], [root, height / 2]],
      rotate: [0, i * Math.PI / 2, 0],
    }));
  }
  if (/^engine-/.test(o.name) && o.material === 'dark steel')
    part.material = { ...part.material, color: colorOf(o.descriptors) ?? '#39414b', roughness: 0.42, metalness: 0.8 };
  if (o.name === 'nose' && o.material === 'composite fairing')
    part.material = { ...part.material, color: colorOf(o.descriptors) ?? '#e7e9e8', roughness: 0.3, metalness: 0, clearcoat: 0.35 };
  if (!/^stage-/.test(o.name)) return [part];
  const seam: MaterialSpec = { color: '#4a535d', roughness: 0.4, metalness: 0.75 };
  const bands: Part[] = [-1, 1].map((side) => ({
    shape: 'ring', radius: r, height: Math.min(height * 0.02, diameter * 0.012), bevel: diameter * 0.008,
    offset: [0, side * (height / 2 - Math.min(diameter * 0.035, height * 0.1)), 0], material: seam, name: `joint-${side}`,
  }));
  return [part, ...bands];
}

export function assemblyNodes(w: WorldState): SceneNode[] {
  const rocket = isRocketAssembly(w);
  const objects = w.objects.filter((o) => o.form);
  const rootWords = w.descriptors;
  const transforms = formTransforms(w);
  const nodes = objects.map((o): SceneNode => {
    const f = o.form!, t = transforms.get(o.id)!;
    const inherits = !['contents', 'transparent', 'soft'].includes(o.role ?? '');
    // a component with a stated material keeps it — global descriptors
    // ("add walnut accents", "understated") must not recolor every part
    const global = inherits && !o.material ? rootWords
      : inherits ? rootWords.filter((w) => !MATERIALS.some(([re]) => re.test(w)))
        : [];
    const words = [o.material ?? '', ...global, ...o.descriptors];
    const mat = materialOf(words, { color: '#d6d2c9', roughness: 0.5 });
    const part: Part = { shape: f.shape, size: f.size, radius: f.size[0] / 2, height: f.size[1],
      profile: f.profile, profileHoles: f.profileHoles, path: f.path, sections: f.sections, bevel: f.bevel, rotate: f.rotation, name: o.name, material: mat };
    return { id: o.id, name: o.name, parts: rocket ? rocketComponentParts(o, part) : [part], position: t.position, rotationY: t.yaw, scale: 1,
      widthScale: t.scale[0], heightScale: t.scale[1], depthScale: t.scale[2], inferred: o.inferred };
  });
  // Every assembly stays in physical meters. Fit the camera, never the model.
  const marble = isMarbleAssembly(w);
  const surf = marble ? marbleSurface(w) : null;
  if (surf) for (const n of nodes) {
    const name = n.name ?? '';
    if (!MARBLE_SNAP.test(name) && !/^leg-\d+$/.test(name)) continue;
    // the table's yaw rotates the whole rig — a turned table is a
    // turned game, and the solver's table frame never notices.
    // The stored position is table-frame; the offset already in
    // n.position stays post-rotation so a world-axis drag still
    // lands under the pointer — the solver un-rotates it.
    const src = objects.find((o) => o.id === n.id);
    const ox = src?.offset?.[0] ?? 0, oz = src?.offset?.[2] ?? 0;
    const [bx, bz] = surf.toWorld(n.position[0] - ox, n.position[2] - oz);
    n.position[0] = bx + ox; n.position[2] = bz + oz;
    n.rotationY += surf.yaw;
    if (MARBLE_SNAP.test(name)) n.position[1] = surf.y(bx + ox, bz + oz) + marbleLift(name);
  }
  return nodes;
}

export function buildScene(w: WorldState): SceneSpec {
  w = migrateWorld(w);
  const mood = moodOf(w);
  const interior = !!w.environment.interior || w.subjectKind === 'business';
  const allWords = [...w.descriptors, ...w.lighting, ...w.style];
  const ground = groundFor(w);
  const nodes: SceneNode[] = [];
  const isProduct = w.subjectKind === 'object' || w.representation === 'object' || !!w.product || isMarbleAssembly(w);

  if (w.objects.some((o) => o.form)) {
    nodes.push(...assemblyNodes(w));
    // free objects in an assembly world are real entities too — a
    // user-added cushion, a tool left beside the product. Layout
    // spots beside the assembly; structural attach re-roots them.
    let fi = 0;
    for (const o of w.objects.filter((x) => !x.form)) {
      const ow = [o.name, ...o.descriptors, o.material ?? ''];
      const mat = materialOf(ow, { color: '#d8d4cc', roughness: 0.5 });
      nodes.push({ id: o.id, name: o.name, parts: shapePartsFor(o, mat, w),
        position: withOffset(o, [1.4 + (fi++) * 0.7, 0, 0.9]), rotationY: o.rotateY ?? 0,
        scale: sizeOf(o, ow), heightScale: heightOf(ow), widthScale: widthOf(ow) });
    }
    applyAttachments(nodes, w.objects, w.subjectId);
    applyLabels(nodes, w);
    applyStacking(nodes, w.objects);
    const camera = cameraFor(w, 1);
    const top = Math.max(...nodes.map((n) => n.position[1] + (n.parts[0].size?.[1] ?? 0) * n.scale * n.heightScale / 2));
    camera.position[1] += top / 2 - camera.target[1];
    camera.target[1] = top / 2;
    const lab = ground === 'lab';
    if (isRocketAssembly(w) && /^(wide|establishing|medium)$/.test(w.camera.shot ?? 'medium') && !w.perspective) {
      const distance = 4.8 * (1.35 - Math.max(0, Math.min(1, w.camera.zoom)) * 0.7);
      camera.position = [distance * 0.42, top / 2 + 0.3, distance * 0.91];
      camera.fov = 32;
    }
    const bounds = w.objects.map((o) => formBounds(w, o.id)).filter((b) => b !== null);
    const lo = [0, 1, 2].map((i) => Math.min(...bounds.map((b) => b.min[i])));
    const hi = [0, 1, 2].map((i) => Math.max(...bounds.map((b) => b.max[i])));
    const center = lo.map((v, i) => (v + hi[i]) / 2) as [number, number, number];
    const radius = Math.max(0.05, Math.hypot(...hi.map((v, i) => (v - lo[i]) / 2)));
    const tableView = isMarbleAssembly(w) && !w.perspective && /^(wide|establishing|medium)$/.test(w.camera.shot ?? 'medium');
    const direction = tableView ? [0.43, 0.43, 1] : camera.position.map((v, i) => v - camera.target[i]);
    const length = Math.hypot(...direction) || 1;
    const close = /^(close|detail)$/.test(w.camera.shot ?? '');
    const distance = radius / Math.sin(camera.fov * Math.PI / 360) * (close ? 0.6 : 1.15);
    camera.target = center;
    camera.position = center.map((v, i) => v + direction[i] / length * distance) as [number, number, number];
    const lights = lightsFor(mood, false, allWords);
    if (ground === 'studio' && mood === 'day') {
      lights[0] = { kind: 'key', color: '#fff0da', intensity: 3.1, position: [-3, 4, 1.4] };
      lights[1] = { kind: 'fill', color: '#cedfff', intensity: 0.38, position: [3, 2, 2] };
      lights[2] = { kind: 'fill', color: '#fff4dc', intensity: 0.8, position: [1, 2, -4] };
    }
    if (lab && mood === 'day') {
      lights[0] = { kind: 'key', color: '#f1f3f5', intensity: 2.4, position: [-3, 5, 3] };
      lights[1] = { kind: 'fill', color: '#c6d4df', intensity: 0.45, position: [3, 2, 1] };
      lights[2] = { kind: 'fill', color: '#e2edff', intensity: 1.6, position: [2, 3, -3] };
    }
    return { nodes, ground, lights, camera, framing: { center, radius }, ambient: mood === 'night' ? 0.16 : lab ? 0.22 : 0.32, mood, sky: skyFor(w, ground, mood) };
  }
  if (isProduct) {
    // subject node — geometry chosen by name, material by words.
    // "the bottle" is the product's body: a component with the same
    // name merges into the subject's material instead of doubling
    // as a second mesh
    const isBottle = /bottle|water|beverage|drink|soda|flask/.test((w.subject ?? '').toLowerCase()) ||
      w.objects.some((o) => /bottle/.test(o.name));
    const isVehicle = /\b(?:car|coupe|sedan|roadster|vehicle|automobile|racer|kart)\b/i.test(w.subject ?? '');
    const body = isBottle ? w.objects.find((o) => /^bottle$/.test(o.name))
      : isVehicle ? w.objects.find((o) => /\b(?:car|coupe|sedan|roadster|vehicle|automobile|racer|kart)\b/i.test(o.name)) : undefined;
    const subjWords = [w.subject ?? '', ...w.descriptors, ...(body ? [...body.descriptors, body.material ?? ''] : [])];
    const subjMat = materialOf(subjWords, { color: '#e8e4dc', roughness: 0.35 });
    // a stated opaque color means the user imagines a thing of that color —
    // milk glass, lacquer, enamel — not a clear vessel tinted faintly
    const clearish = /glass|crystal|clear|transparent|frosted/.test(subjWords.join(' '));
    const solid = (subjMat.metalness ?? 0) > 0.5 || (colorOf(subjWords) !== null && !clearish);
    const subjH0 = heightOf(subjWords) * (scaleOf(subjWords) || 1);
    // a garment spec IS the subject — its geometry reads the spec's
    // own measures (fit, drape, fabric), never a catalog box
    const subjParts = w.garment
      ? garmentParts(w.garment, garmentMaterial(w.garment, subjMat, w.garment.color ? colorOf([w.garment.color.name]) ?? undefined : undefined))
      : isBottle
      ? [...bottleParts(subjMat, solid), ...inferredBottleParts(w.objects, subjH0)]
      : shapePartsFor({ id: 's', kind: 'x', name: w.subject ?? 'object', descriptors: [] }, subjMat, w);
    nodes.push({
      id: isVehicle && body ? body.id : w.subjectId ?? 'subject', name: w.subject ?? 'object',
      parts: subjParts,
      position: isVehicle && body ? withOffset(body, [0, 0, 0]) : [0, 0, 0],
      rotationY: isVehicle ? body?.rotateY ?? 0 : 0,
      scale: isVehicle && body ? sizeOf(body, subjWords) : scaleOf(subjWords) || 1,
      heightScale: heightOf(subjWords), widthScale: widthOf(subjWords),
    });
    // components attach around the subject — each keeps its own id.
    // their anchors follow the subject's height so "shorter" never
    // leaves a cap floating above where the bottle now ends
    const subjH = subjH0;
    let ci = 0;
    for (const o of w.objects) {
      if (o === body) continue; // the body is the subject node itself
      const ow = [o.name, ...o.descriptors, o.material ?? ''];
      const mat = materialOf(ow, { color: '#d8d4cc', roughness: 0.5 });
      const parts = shapePartsFor(o, mat, w);
      let pos: [number, number, number];
      if (/cap|lid|crown|stopper/.test(o.name)) pos = [0, 1.52 * subjH, 0];             // seated over the lip
      else if (/liquid/.test(o.name)) pos = [0, 0.02, 0];                               // fills from the foot
      else if (/label/.test(o.name)) pos = [0, 0.62 * subjH, 0];                        // wrapped band
      else pos = [(++ci) * 0.9 - (w.objects.length * 0.45), 0, 0.9];
      // the fill level follows the bottle — a shorter bottle, a lower fill
      const hScale = heightOf(ow) * (isBottle && /liquid/.test(o.name) ? subjH : 1);
      nodes.push({ id: o.id, name: o.name, parts, position: withOffset(o, pos), rotationY: o.rotateY ?? 0, scale: sizeOf(o, ow), heightScale: hScale, widthScale: widthOf(ow) });
    }
    // characters near the product — silhouette figures, honest
    w.characters.forEach((c, i) => nodes.push({
      id: c.id, name: c.name,
      parts: [{ shape: 'capsule', radius: 0.22, height: 1.1, material: materialOf(c.descriptors, { color: '#5a5248', roughness: 0.8 }), castShadow: true, name: c.name }],
      position: [1.4 + i * 0.7, 0, 0.7], rotationY: -0.4, scale: scaleOf(c.descriptors), heightScale: heightOf(c.descriptors), widthScale: widthOf(c.descriptors),
    }));
    applyAttachments(nodes, w.objects, w.subjectId);
    applyLabels(nodes, w);
    applyStacking(nodes, w.objects);
    return { nodes, ground, lights: lightsFor(mood, false, allWords), camera: cameraFor(w, 1), ambient: mood === 'night' ? 0.2 : 0.45, mood, sky: skyFor(w, ground, mood) };
  }

  // spatial subject — a room the objects live inside.
  // spaces.md S1: a validated SpaceSpec builds a REAL room (shell
  // with openings + solved furnishing). The literal 6×6×3.2m box is
  // emitted only when the person explicitly asks for the legacy
  // sample room — never as a silent fallback (§10 rule 1).
  const built = buildSpaceScene(w, allWords);
  const space = w.space;
  const legacyRoom = !built && /(?:legacy|sample|demo)\s+room|the\s+(?:sample|demo)\s+room/.test((w.subject ?? '').toLowerCase());
  const roomScale = w.descriptors.some((d) => /tiny|small|little|intimate/.test(d)) ? 0.8 : 1;
  const W = built?.room.width ?? 6 * roomScale;
  const D = built?.room.depth ?? 6 * roomScale;
  const objs = w.objects;
  objs.forEach((o, i) => {
    // bound to a spec placement — buildSpaceScene already emitted this
    // entity at its solved spot (S3 placement↔entity unification)
    if (built?.boundIds.has(o.id)) return;
    const ow = [o.name, ...o.descriptors, o.material ?? ''];
    const mat = materialOf(ow, materialOf(allWords, { color: '#8a7360', roughness: 0.6 }));
    const col = (i % 3) - 1, row = Math.floor(i / 3);
    const base: [number, number, number] = [col * Math.min(1.5, W * 0.25), 0, row * Math.min(-1.4, -D * 0.22)];
    nodes.push({ id: o.id, name: o.name, parts: shapePartsFor(o, mat, w), position: withOffset(o, positionOf(o, base)), rotationY: (/bar|counter/.test(o.name) ? 0 : 0.2 * (i % 2 ? 1 : -1)) + (o.rotateY ?? 0), scale: sizeOf(o, ow), heightScale: heightOf(ow), widthScale: widthOf(ow) });
  });
  if (built) nodes.push(...built.nodes);
  // world knowledge furnishes what the user hasn't named yet —
  // a restaurant isn't an empty room while it's still being imagined
  else if (!space) for (const f of furnishRoom(w, roomScale)) nodes.push(f);
  w.characters.forEach((c, i) => nodes.push({
    id: c.id, name: c.name,
    parts: [{ shape: 'capsule', radius: 0.22, height: 1.1, material: materialOf(c.descriptors, { color: '#5a5248', roughness: 0.8 }), castShadow: true, name: c.name }],
    position: [i * 0.8 - 0.4, 0, 1.1], rotationY: Math.PI * 0.9, scale: scaleOf(c.descriptors), heightScale: heightOf(c.descriptors), widthScale: widthOf(c.descriptors),
  }));
  applyAttachments(nodes, objs, w.subjectId);
  applyLabels(nodes, w);
  applyStacking(nodes, objs);
  if (built) {
    return {
      nodes, room: built.room, buildNotes: built.notes.length ? built.notes : undefined,
      ground: 'room',
      lights: built.lights,
      camera: built.camera,
      ambient: built.ambient,
      mood,
      sky: skyFor(w, 'room', mood),
    };
  }
  const wallMat = materialOf(allWords, { color: '#d8cfbf', roughness: 0.85 });
  const floorMat = materialOf(allWords.filter((x) => /wood|marble|concrete|tile/.test(x)), { color: '#6b5138', roughness: 0.6 });
  wallMat.texture ??= 'plaster';
  floorMat.texture ??= 'wood';
  return {
    nodes,
    room: legacyRoom ? { width: 6 * roomScale, depth: 6 * roomScale, height: 3.2 * roomScale, wallMaterial: wallMat, floorMaterial: floorMat } : undefined,
    ground: 'room',
    lights: lightsFor(mood, interior, allWords),
    camera: cameraFor(w, roomScale),
    ambient: mood === 'night' ? 0.24 : 0.5,
    mood,
    sky: skyFor(w, 'room', mood),
  };
}

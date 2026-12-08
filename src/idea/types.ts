// IDEA STATE — Object Slice v1 schema (Phase 2).
// Semantics per script §2.1: versioned idea doc, stable part ids,
// immutable RevisionRecords, locks with author/owner provenance.
// mm at the boundary (params), meters internally in the world.

export type TemplateId =
  | 'espresso_machine' | 'kettle' | 'toaster'
  | 'blender' | 'stand_mixer' | 'coffee_grinder'
  | 'motorcycle';

export type Finish = 'matte' | 'satin' | 'gloss' | 'brushed';

export interface Part {
  id: string;
  role: string;
  parentId?: string;                 // a lock on a part covers its children
  material: MaterialId;
  finish: Finish;
  color?: string;
  dims_mm?: { w: number; h: number; d: number };
}

export interface Lock { target: string; setBy: 'author' | 'owner' }

export interface IdeaState {
  ideaId: string;
  branchId: string;
  revision: number;
  parentRevision: number | null;
  /** remix lineage — the source idea this doc was forked from.
      `by`/`label` are display credit ("remixed from Kai's kettle");
      ideaId/branchId/revision are the verifiable pointer. */
  origin?: { ideaId: string; branchId: string; revision: number; by?: string; label?: string };
  /** photo→twin provenance — set when the idea was seeded from a
      vision extraction. `photo` is true ONLY when real image bytes
      went through the vision lane; `overlap` carries the silhouette
      gate scores (front+side) when the comparator ran. */
  twin?: {
    source: 'photo' | 'extraction';
    photo?: boolean;
    overlap?: { front?: number; side?: number };
    extracted?: string;   // the object the vision lane reported
  };
  category: 'small_appliance' | 'vehicle';
  template: TemplateId;
  variants: Record<string, string>;
  params: Record<string, number>;    // mm or degrees, bounded by the template
  parts: Part[];
  setting: { surface: SurfaceId; backdrop: BackdropId; lighting: LightingId };
  camera: 'front' | 'back' | 'side' | 'three_quarter' | 'top' | 'custom';
  locks: Lock[];
  /** design-language words the person asked for ("minimal", "brutalist") —
      they compile into world.style and the DNA's designLanguage */
  style?: string[];
}

export type Edit =
  | { type: 'scale_param'; param: string; dir: 'up' | 'down'; amount: 'bit' | 'much' | 'default' | 'max' }
  | { type: 'set_param'; param: string; value: number }   // a measured value — drag handles land here
  | { type: 'set_material'; target: string; material?: MaterialId; finish?: Finish; color?: string }
  | { type: 'set_setting'; field: 'surface' | 'backdrop' | 'lighting'; value: string }
  | { type: 'set_camera'; preset: IdeaState['camera'] }
  | { type: 'swap_part'; variant: string; value: string }
  | { type: 'lock' | 'unlock'; target: string }
  | { type: 'fork_directions'; axes?: string[] }
  | { type: 'set_style'; word: string; on: boolean }   // design-language op — "make it more minimal"
  | { type: 'revert'; to?: number | string };

export interface EditOutcome {
  ok: boolean;
  readback: string;
  confidence: number;
  edit?: Edit;
  rejected?: string;                 // with reason — never half-applied
  unsupported?: { requested: string; nearest: string };
  alternate?: string;                // ambiguity never blocks
  clamped?: boolean;
}

export interface RevisionRecord {
  revision: number;
  branchId: string;
  edit: Edit;
  sourceText: string;
  readback: string;
  interpreterVersion: string;
  state: IdeaState;                  // full snapshot
  stateHash: string;
  createdAt: string;
  unsupported?: { requested: string; nearest: string }[];   // creation clauses the template can't represent
}

// ── material library (14) — PBR params + fixed prompt phrase ──
export type MaterialId =
  | 'brushed_steel' | 'polished_chrome' | 'copper' | 'brass'
  | 'painted_metal' | 'plastic' | 'walnut' | 'oak'
  | 'clear_glass' | 'frosted_glass' | 'ceramic'
  | 'rubber' | 'linen' | 'leather'
  | 'aluminum' | 'carbon_fiber';

export interface MaterialEntry {
  id: MaterialId; label: string;
  scene: string;                     // phrase scene.ts's material table resolves
  prompt: string;                    // fixed photoreal phrase
  pbr: { color: string; metalness: number; roughness: number; transmission?: number };
  finish: Finish;
}

export const MATERIALS: Record<MaterialId, MaterialEntry> = {
  brushed_steel:    { id: 'brushed_steel', label: 'brushed steel', scene: 'brushed steel', prompt: 'brushed stainless steel', pbr: { color: '#b8bcc0', metalness: .95, roughness: .38 }, finish: 'brushed' },
  polished_chrome:  { id: 'polished_chrome', label: 'polished chrome', scene: 'chrome', prompt: 'mirror-polished chrome', pbr: { color: '#d8dcdf', metalness: 1, roughness: .08 }, finish: 'gloss' },
  copper:           { id: 'copper', label: 'copper', scene: 'copper', prompt: 'warm copper', pbr: { color: '#b0663a', metalness: .9, roughness: .3 }, finish: 'satin' },
  brass:            { id: 'brass', label: 'brass', scene: 'brass', prompt: 'aged brass', pbr: { color: '#a8734a', metalness: .85, roughness: .35 }, finish: 'satin' },
  painted_metal:    { id: 'painted_metal', label: 'painted metal', scene: 'painted metal', prompt: 'powder-coated painted metal', pbr: { color: '#888888', metalness: .4, roughness: .5 }, finish: 'satin' },
  plastic:          { id: 'plastic', label: 'plastic', scene: 'plastic', prompt: 'engineering plastic', pbr: { color: '#3a3a3c', metalness: 0, roughness: .7 }, finish: 'matte' },
  walnut:           { id: 'walnut', label: 'walnut', scene: 'walnut', prompt: 'dark walnut wood with visible grain', pbr: { color: '#5a3d2b', metalness: 0, roughness: .5 }, finish: 'satin' },
  oak:              { id: 'oak', label: 'oak', scene: 'oak', prompt: 'light oak wood', pbr: { color: '#c4a882', metalness: 0, roughness: .62 }, finish: 'matte' },
  clear_glass:      { id: 'clear_glass', label: 'clear glass', scene: 'clear glass', prompt: 'clear glass', pbr: { color: '#dfe8ea', metalness: 0, roughness: .05, transmission: .9 }, finish: 'gloss' },
  frosted_glass:    { id: 'frosted_glass', label: 'frosted glass', scene: 'frosted glass', prompt: 'frosted translucent glass', pbr: { color: '#e2e6e4', metalness: 0, roughness: .4, transmission: .6 }, finish: 'satin' },
  ceramic:          { id: 'ceramic', label: 'ceramic', scene: 'ceramic', prompt: 'glazed ceramic', pbr: { color: '#eae5da', metalness: 0, roughness: .25 }, finish: 'gloss' },
  rubber:           { id: 'rubber', label: 'rubber', scene: 'rubber', prompt: 'matte black rubber', pbr: { color: '#242422', metalness: 0, roughness: .94 }, finish: 'matte' },
  linen:            { id: 'linen', label: 'linen', scene: 'linen', prompt: 'natural linen fabric', pbr: { color: '#b8ac96', metalness: 0, roughness: .9 }, finish: 'matte' },
  leather:          { id: 'leather', label: 'leather', scene: 'leather', prompt: 'supple leather', pbr: { color: '#6b4a33', metalness: 0, roughness: .65 }, finish: 'satin' },
  aluminum:         { id: 'aluminum', label: 'aluminum', scene: 'aluminum', prompt: 'brushed aluminum', pbr: { color: '#b7bcbf', metalness: .9, roughness: .42 }, finish: 'satin' },
  carbon_fiber:     { id: 'carbon_fiber', label: 'carbon fiber', scene: 'carbon fiber', prompt: 'carbon fiber', pbr: { color: '#26262a', metalness: .35, roughness: .35 }, finish: 'satin' },
};

export const MATERIAL_IDS = Object.keys(MATERIALS) as MaterialId[];

// ── setting library (Phase 3 §Setting library) ───────────────
export type SurfaceId = 'marble' | 'walnut' | 'oak' | 'concrete' | 'linen_tablecloth' | 'white_studio';
export type BackdropId = 'modern_kitchen' | 'sunlit_kitchen' | 'cafe' | 'studio' | 'garage' | 'workshop' | 'outdoor';
export type LightingId = 'soft_morning' | 'golden_hour' | 'studio' | 'bright_daylight';

export const SURFACES: Record<SurfaceId, { scene: string; prompt: string }> = {
  marble:           { scene: 'marble', prompt: 'white marble countertop' },
  walnut:           { scene: 'walnut', prompt: 'walnut wood counter' },
  oak:              { scene: 'oak', prompt: 'oak wood table' },
  concrete:         { scene: 'concrete', prompt: 'polished concrete counter' },
  linen_tablecloth: { scene: 'linen', prompt: 'natural linen tablecloth' },
  white_studio:     { scene: 'white studio', prompt: 'seamless white studio surface' },
};
export const BACKDROPS: Record<BackdropId, { prompt: string }> = {
  modern_kitchen: { prompt: 'bright modern kitchen' },
  sunlit_kitchen: { prompt: 'sunlit kitchen with window light' },
  cafe:           { prompt: 'café interior, soft background' },
  studio:         { prompt: 'neutral studio backdrop' },
  garage:         { prompt: 'dim garage interior, concrete floor, tool cabinets' },
  workshop:       { prompt: 'workshop interior, workbench, pegboard tools' },
  outdoor:        { prompt: 'outdoor setting, natural daylight' },
};
export const LIGHTING: Record<LightingId, { prompt: string }> = {
  soft_morning:    { prompt: 'soft morning light' },
  golden_hour:     { prompt: 'warm golden-hour light' },
  studio:          { prompt: 'three-point studio lighting' },
  bright_daylight: { prompt: 'bright daylight' },
};

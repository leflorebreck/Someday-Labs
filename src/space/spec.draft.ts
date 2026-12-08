// ─────────────────────────────────────────────────────────────
// DRAFT — S0 deliverable, not wired into the pipeline.
// SpaceSpec / WorldSpec per docs/product/spaces.md §3.
//
// Design rules carried from the codebase and the directive:
//   · specs live on ImaginationState as plain JSON — serializable
//     through history, projects and share links (Contract 1)
//   · same spec + same seed → same place, byte for byte (§3)
//   · the interpreter returns a spec or a needs-input question —
//     never a template ID (§4.1)
//   · every element carries a stable ID (§7 identity rules)
//   · everything numeric stays within declared ranges (§5 DNA)
// ─────────────────────────────────────────────────────────────

// ══ shared ═══════════════════════════════════════════════════

/** all numerics are SI: meters, seconds, kelvin, radians. */
export type Vec2 = [number, number];
export type Vec3 = [number, number, number];

export interface StableId { id: string }

// ── Design DNA (spaces extension of Master Directive §4.B) ────
// Every field numeric and ranged — a vibe is a set of numbers.
export interface SpaceDNA {
  /** resolved anchor blend, e.g. [{vibe:'japandi',w:0.7},{vibe:'speakeasy',w:0.3}] */
  vibeBlend: { vibe: string; weight: number }[];
  palette: { role: 'floor' | 'wall' | 'ceiling' | 'accent' | 'trim'; hex: string }[];
  materialSet: string[];                   // material-library ids
  density: number;                         // 0 sparse … 1 packed (furnishing)
  proportion: { heightToWidth: number };   // ceiling character feeds shell
  ceilingCharacter: 'flat' | 'vaulted' | 'beamed' | 'coffered';
  lightMood: {
    colorTempK: number;                    // 1800 candle … 6500 daylight
    contrast: number;                      // 0 flat … 1 theatrical
    keyToFill: number;                     // ratio, ≥0
    windows: 'none' | 'some' | 'expansive';
  };
  textureLevel: number;                    // 0 smooth … 1 heavily grained
  ornament: number;                        // 0 bare … 1 ornate
  era: number;                             // 0 historical … 1 contemporary
  formality: number;                       // 0 casual … 1 ceremonial
  warmth: number;                          // 0 cool … 1 warm
  signatureObjects: string[];              // catalog concept ids
}

// ══ SpaceSpec — program → shell → furnishing → light ═════════

export type RoomType =
  | 'sleep' | 'lounge' | 'dine' | 'cook' | 'work' | 'bathe'
  | 'retail' | 'serve' | 'gather' | 'display' | 'circulation' | 'service' | 'custom';

export interface ProgramRoom extends StableId {
  type: RoomType;
  label: string;                           // "the library", "bedroom 2"
  targetAreaM2: number;
  ceilingHeightM: number;                  // 2.1–6 typical, validated
  level: number;                           // 0 = ground
  adjacencies: { roomId: string; kind: 'door' | 'open' | 'visual' }[];
  zones: FurnishingZone[];                 // function zones inside the room
}

export interface ShellSpec {
  footprint: Vec2[];                       // polygon, CCW, meters
  walls: (StableId & {
    segment: [Vec2, Vec2];
    thicknessM: number;                    // real thickness — 0.1 int, 0.2 ext
    heightM: number;
    material: string;                      // material-library id
    exterior: boolean;
  })[];
  floors: { level: number; material: string }[];
  ceilings: { roomId: string; character: SpaceDNA['ceilingCharacter']; heightM: number }[];
  openings: (StableId & {
    kind: 'door' | 'window' | 'skylight' | 'arch';
    wallId: string;
    widthM: number;                        // doors validate ≥0.8 clear (§10.5)
    heightM: number;
    sillM: number;                         // height above finished floor
    orientationDeg: number;                // site azimuth for daylight
    connects?: [string, string];           // room ids (doors) or [room,'outside']
  })[];
  stairs: (StableId & {
    fromLevel: number; toLevel: number;
    runM: number; riseM: number;           // code-like rise/run (§10.5)
    position: Vec2; widthM: number;
  })[];
  levels: number;                          // ≥1
}

export interface FurnishingZone extends StableId {
  kind: 'sleep' | 'lounge' | 'dine' | 'cook' | 'work' | 'bar' | 'bathe' | 'display' | 'circulation';
  anchors: string[];                       // 'wall:north' | 'window:w1' | 'center' | 'focal:fireplace'
}

export interface PlacedObject extends StableId {
  concept: string;                         // parametric catalog id
  transform: { position: Vec3; yaw: number };
  params: Record<string, number>;          // concept params (leg profile, …)
  materialOverride?: string;
}

export interface LightSpec_Space {
  orientationDeg: number;                  // site azimuth (north = 0)
  timeOfDay: string;                       // ISO local, like WorldTime.dateTime
  sun: { altitudeDeg: number; azimuthDeg: number; intensity: number; colorTempK: number };
  sky: { model: 'clear' | 'overcast' | 'twilight'; intensity: number };
  fixtures: (StableId & {
    kind: 'pendant' | 'sconce' | 'floor' | 'recessed' | 'cove' | 'candle' | 'task';
    roomId: string;
    position: Vec3;
    colorTempK: number;
    intensityLm: number;
    iesProfile?: string;                   // IES file id from the light library
  })[];
  probes?: { resolution: 'low' | 'medium' | 'high'; baked: boolean };
}

export type SpaceBuildState = 'built' | 'approximation' | 'needs_input' | 'failed';

export interface SpaceSpec {
  version: 1;
  seed: number;
  intent: string;                          // original prompt — provenance
  program: { rooms: ProgramRoom[] };
  shell: ShellSpec;
  furnishing: PlacedObject[];              // zone membership via room/zones
  light: LightSpec_Space;
  dna: SpaceDNA;
  buildState: SpaceBuildState;
  buildNotes: string[];                    // repairs, approximations — honest log
}

// ══ WorldSpec — site → regions → settlements → landmarks ═════
// Extends the existing src/core/worldmodel.ts WorldSpec (which is
// honored end-to-end by generate.ts) with the directive's missing
// sections; the existing fields stay authoritative for terrain.

export interface WorldSite {
  terrainSource: 'procedural' | 'usgs-3dep' | 'author';
  /** real-place anchor when terrainSource is usgs-3dep (Telluride, …) */
  realPlace?: { name: string; bbox?: [Vec2, Vec2] };
  climate: { latitude: number; season: string; moisture: number };
  biome: string[];                         // biome ids (BASE_BIOMES + packs)
  sky: { time: string; weather: string };
  water: { ocean: boolean; rivers: number; lakes: number; seaLevel: number };
}

export interface WorldRegion extends StableId {
  biomeId: string;
  bounds: { x: number; z: number; w: number; h: number };
  vegetation: { density: number; species: string[] };
}

export interface WorldBuilding extends StableId {
  parcelId: string;
  style: string;
  floors: number;
  interiorRef?: string;                    // → a SpaceSpec.id (buildings carry interiors)
  massing: { footprint: Vec2[]; heightM: number; roofForm: 'flat' | 'gable' | 'hip' | 'shed' };
}

export interface WorldSettlement extends StableId {
  size: 'hamlet' | 'village' | 'town' | 'city';
  style: string;
  roads: { id: string; points: Vec2[]; widthM: number }[];
  parcels: { id: string; bounds: Vec2[] }[];
  buildings: WorldBuilding[];
}

export interface WorldLandmark extends StableId {
  kind: string; name?: string; near?: string;
  position?: Vec2;
}

export interface WorldSpec_Spaces extends StableId {
  version: 2;                              // worldmodel.WorldSpec is v1
  seed: number;
  intent: string;
  site: WorldSite;
  regions: WorldRegion[];
  settlements: WorldSettlement[];
  landmarks: WorldLandmark[];
  spawn: { position: Vec3; heading: number };
  dna?: SpaceDNA;                          // a world's design language too
  buildState: SpaceBuildState;
  buildNotes: string[];
}

// ── determinism contract ─────────────────────────────────────
// (spec, seed) → identical SpaceSpec/WorldSpec JSON before any
// geometry runs; hash via src/core/hash.ts. Generator versions
// pin per worldmodel.GEN_VERSIONS; add 'spaces:1' at S1.

// ─────────────────────────────────────────────────────────────
// WORLD MODEL — the canonical sections a generated world carries
// on ImaginationState. A world is stored as
//   seed + generator versions + WorldSpec + a delta/operation log
// never as baked geometry. Everything here is plain JSON — it
// serializes through history, projects, and share links untouched.
// ─────────────────────────────────────────────────────────────

export const SCHEMA_VERSION = 3;

export interface WorldMeta {
  id: string;
  title: string;
  originalIntent: string;
  createdAt: number;
  updatedAt: number;
  packs: string[];
  parentWorldId?: string;
}

// ── WorldSpec — intent made explicit (§4.2). Human-readable,
// editable, validated, sanitized. ──
export interface WorldSpec {
  version: 1;
  scale: WorldScale;
  setting: string;                       // "coastal mountain valley"
  mood?: string;
  terrain: TerrainCharacter;
  biomes: string[];                      // pack-registered biome ids
  climate: { latitude: number; season: Season; moisture?: number };
  water: { ocean: boolean; rivers: number; lakes: number; seaLevel: number };
  landmarks: { kind: string; name?: string; near?: string }[];
  settlements: { count: number; size: SettlementSize; style: string }[];
  laws: string;                          // preset id or 'custom'
  time?: string;
  weather?: string;
  constraints?: string[];
}

export type WorldScale = 'vignette' | 'local' | 'regional' | 'grand';
export type TerrainCharacter =
  | 'plains' | 'hills' | 'mountains' | 'alpine' | 'canyon' | 'mesa'
  | 'islands' | 'floating-islands' | 'mixed';
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export type SettlementSize = 'hamlet' | 'village' | 'town' | 'city';

export const WORLD_SCALES: WorldScale[] = ['vignette', 'local', 'regional', 'grand'];
export const TERRAIN_CHARS: TerrainCharacter[] =
  ['plains', 'hills', 'mountains', 'alpine', 'canyon', 'mesa', 'islands', 'floating-islands', 'mixed'];
export const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter'];
export const SETTLEMENT_SIZES: SettlementSize[] = ['hamlet', 'village', 'town', 'city'];

export const SCALE_METERS: Record<WorldScale, number> = {
  vignette: 200, local: 2048, regional: 8192, grand: 16384,
};

/** pinned generator versions — bump when a generator's output
    changes so the same seed means the same world per version */
export const GEN_VERSIONS = {
  terrain: 2, hydrology: 3, climate: 1, vegetation: 2,
  settlements: 2, sky: 1, water: 3,
} as const;

export interface GenerationMeta {
  seed: number;
  generatorVersions: Record<string, number>; // terrain, hydrology, climate, vegetation, settlements…
  spec: WorldSpec | null;
  extents: { sizeMeters: number; originOffset: [number, number] };
}

// ── world laws — each flagged simulated | visual-only (§4.9) ──
export interface WorldLaws {
  gravity: number;            // m/s²            — SIMULATED
  atmosphereDensity: number;  // kg/m³           — SIMULATED (models that use it)
  dayLengthHours: number;     //                 — visual-only
  axialTilt: number;          // degrees         — visual-only
  latitude: number;           // degrees         — visual-only (drives sky/climate)
  seaLevel: number;           // meters          — SIMULATED (terrain/water)
  baseTemperature: number;    // °C              — visual-only
  windBase: number;           // m/s             — visual-only
}

export type LawKey = keyof WorldLaws;
export const LAW_SIMULATED: Record<LawKey, boolean> = {
  gravity: true, atmosphereDensity: true, seaLevel: true,
  dayLengthHours: false, axialTilt: false, latitude: false,
  baseTemperature: false, windBase: false,
};

export const EARTH_LAWS: WorldLaws = {
  gravity: 9.80665, atmosphereDensity: 1.225, dayLengthHours: 24,
  axialTilt: 23.44, latitude: 45, seaLevel: 0, baseTemperature: 15, windBase: 4,
};
export const LAW_PRESETS: Record<string, WorldLaws> = {
  earth: EARTH_LAWS,
  moon: { ...EARTH_LAWS, gravity: 1.62, atmosphereDensity: 0, dayLengthHours: 708.7, baseTemperature: -20 },
  mars: { ...EARTH_LAWS, gravity: 3.71, atmosphereDensity: 0.02, dayLengthHours: 24.66, axialTilt: 25.19, baseTemperature: -63, windBase: 8 },
};

// ── time + weather (ambient, labeled — not simulated ecology) ──
export interface WorldTime { dateTime: string; speed: number; season: Season }
export type WeatherState = 'clear' | 'clouds' | 'rain' | 'snow' | 'storm' | 'fog' | 'dust';
export const WEATHER_STATES: WeatherState[] = ['clear', 'clouds', 'rain', 'snow', 'storm', 'fog', 'dust'];
export interface WorldWeather {
  state: WeatherState;
  intensity: number;          // 0..1
  transitioning?: { to: WeatherState; t0: number; t1: number };
}

// ── deltas — sparse overlays on the generated base (§3.3) ──
export interface SculptStroke {
  id: string;
  tool: 'raise' | 'lower' | 'smooth' | 'flatten' | 'terrace' | 'roughen' | 'slope-limit';
  center: [number, number];   // world x,z
  radius: number;             // meters
  strength: number;           // meters or unitless per tool
  falloff: 'smooth' | 'linear' | 'sharp';
  height?: number;            // flatten target
}
export interface PaintStroke {
  id: string; biome: string; center: [number, number]; radius: number; weight: number; // 0..1
}
export interface ScatterStroke {
  id: string; species: string | null; // null = erase
  center: [number, number]; radius: number; density: number; exclude?: boolean;
}
export interface SplineDelta {
  id: string; kind: 'road' | 'street' | 'path' | 'river' | 'fence';
  points: [number, number][]; width: number;
}
export interface WaterEdit {
  id: string; kind: 'lake' | 'drain'; center: [number, number]; radius: number; level?: number;
}
export interface Region {
  id: string; name: string;
  bounds: { x: number; z: number; w: number; h: number };
  meta?: Record<string, string>;
}
export interface WorldDeltas {
  terrain: SculptStroke[];
  surface: PaintStroke[];
  water: WaterEdit[];
  splines: SplineDelta[];
  regions: Region[];
  scatters: ScatterStroke[];
}

export const emptyDeltas = (): WorldDeltas =>
  ({ terrain: [], surface: [], water: [], splines: [], regions: [], scatters: [] });

// ── biomes — declared by packs, referenced by id in WorldSpec ──
export interface Biome {
  id: string;                    // "temperate", "alpine", "desert"…
  name: string;
  /** climate envelope — temperature °C range, moisture 0..1 range,
      elevation m range the biome tolerates */
  temp: [number, number];
  moisture: [number, number];
  elevation?: [number, number];
  palette?: { ground?: string; vegetation?: string; accent?: string };
}

/** the built-in base biome set — packs extend, never replace */
export const BASE_BIOMES: Biome[] = [
  { id: 'temperate', name: 'Temperate', temp: [2, 26], moisture: [0.3, 1], palette: { ground: '#5a6b42', vegetation: '#3d5c2e' } },
  { id: 'alpine', name: 'Alpine', temp: [-15, 12], moisture: [0.2, 1], elevation: [1600, 9000], palette: { ground: '#6b6b66', vegetation: '#2e4a34' } },
  { id: 'desert', name: 'Desert', temp: [5, 45], moisture: [0, 0.25], palette: { ground: '#c2a878', vegetation: '#7a7a4a' } },
  { id: 'tropical', name: 'Tropical', temp: [20, 35], moisture: [0.6, 1], palette: { ground: '#4a6b3a', vegetation: '#1f4d26' } },
  { id: 'tundra', name: 'Tundra', temp: [-30, 8], moisture: [0, 1], palette: { ground: '#8a8a7a', vegetation: '#5a6b5a' } },
  { id: 'wetland', name: 'Wetland', temp: [5, 30], moisture: [0.8, 1], elevation: [-2, 400], palette: { ground: '#4a5c4a', vegetation: '#3d5c3d' } },
];

/** a biome id is resolvable when it's in the base set or a
    registered pack declares it (pack validation happens there) */
export const KNOWN_BIOME_IDS = BASE_BIOMES.map((b) => b.id);

// ── spawn / avatar / reality ──
export interface SpawnPoint { id: string; name?: string; position: [number, number, number]; heading: number }
export interface AvatarState {
  position: [number, number, number];
  heading: number;            // radians
  mode: 'walk' | 'fly' | 'swim';
}
export interface RealitySettings {
  tier: 'R0' | 'R1' | 'R2' | 'R3';
  quality: 'auto' | 'high' | 'balanced' | 'performance';
  lockedReference?: string;   // pinned Reality Frame id
  pinnedFrames: string[];     // frame ids
}
/** a declared goal evaluated against recorded runs — canonical,
    undoable, honest. `metric` names a Simulation.metrics key
    ('apogee', 'maxVelocity', 'duration'…); the verdict reads the
    latest run that actually recorded it — no fake pass. */
export interface WorldChallenge {
  metric: string;
  target: number;               // in the metric's own units
  direction: 'at-least' | 'at-most';
  label?: string;
}

// ── drive log (Master Phase 12) — a drive in the world is canonical
//    INPUT: the driver inputs you actually made, recorded as
//    change-events (zero-order hold). Param edits replay THIS log
//    through the solver — same hands, new tune; the comparison
//    measures the car, not invented driving. Plain JSON. ──
export interface DriveInputFrame {
  t: number;                    // seconds into the drive
  throttle: number;             // 0..1
  brake: number;                // 0..1
  steer: number;                // −1 left … +1 right
}
export interface DriveLog {
  /** placements key of the vehicle driven — the placed assembly's root id */
  rootId: string;
  /** where the drive began — world meters + heading (rotateY convention) */
  start: { x: number; z: number; yaw: number };
  /** input change-events in record order — replay truth, never rewritten */
  inputs: DriveInputFrame[];
}

// ── validation — a malformed or oversized spec is rejected,
// never partially applied (§4.2, §14) ──
export interface SpecIssue { field: string; detail: string }

export function validateSpec(s: unknown): { spec?: WorldSpec; issues: SpecIssue[] } {
  const issues: SpecIssue[] = [];
  if (!s || typeof s !== 'object') return { issues: [{ field: 'root', detail: 'spec is not an object' }] };
  const p = s as Partial<WorldSpec>;
  if (!WORLD_SCALES.includes(p.scale as WorldScale))
    issues.push({ field: 'scale', detail: `must be one of ${WORLD_SCALES.join('/')}` });
  if (typeof p.setting !== 'string' || p.setting.length < 3 || p.setting.length > 400)
    issues.push({ field: 'setting', detail: 'a short description, 3–400 characters' });
  if (!TERRAIN_CHARS.includes(p.terrain as TerrainCharacter))
    issues.push({ field: 'terrain', detail: `must be one of ${TERRAIN_CHARS.join('/')}` });
  if (!Array.isArray(p.biomes) || p.biomes.length > 8 || p.biomes.some((b) => typeof b !== 'string'))
    issues.push({ field: 'biomes', detail: 'up to 8 biome ids' });
  if (typeof p.climate?.latitude !== 'number' || Math.abs(p.climate.latitude) > 90)
    issues.push({ field: 'climate.latitude', detail: '−90…90' });
  if (!SEASONS.includes(p.climate?.season as Season))
    issues.push({ field: 'climate.season', detail: `must be one of ${SEASONS.join('/')}` });
  if (!p.water || typeof p.water.seaLevel !== 'number' || !Number.isFinite(p.water.seaLevel)
    || (p.water.rivers ?? 0) < 0 || (p.water.rivers ?? 0) > 12
    || (p.water.lakes ?? 0) < 0 || (p.water.lakes ?? 0) > 24)
    issues.push({ field: 'water', detail: 'finite seaLevel; rivers ≤12; lakes ≤24' });
  if (!Array.isArray(p.landmarks) || p.landmarks.length > 12)
    issues.push({ field: 'landmarks', detail: 'up to 12' });
  if (!Array.isArray(p.settlements) || p.settlements.length > 6
    || p.settlements?.some((t) => typeof t.count !== 'number' || t.count < 0 || t.count > 400
      || !SETTLEMENT_SIZES.includes(t.size) || typeof t.style !== 'string'))
    issues.push({ field: 'settlements', detail: 'up to 6 settlement specs; count ≤400; known size' });
  if (typeof p.laws !== 'string' || (p.laws !== 'custom' && !(p.laws in LAW_PRESETS)))
    issues.push({ field: 'laws', detail: `preset id (${Object.keys(LAW_PRESETS).join('/')}) or "custom"` });
  if (issues.length) return { issues };
  return { spec: p as WorldSpec, issues };
}

export function defaultSpec(setting: string): WorldSpec {
  return {
    version: 1, scale: 'local', setting, terrain: 'mixed', biomes: ['temperate'],
    climate: { latitude: 45, season: 'summer' },
    water: { ocean: false, rivers: 1, lakes: 0, seaLevel: 0 },
    landmarks: [], settlements: [], laws: 'earth',
  };
}

// ── spoken world asks → WorldSpec ──
// "a desert world", "an undersea habitat", "a mountain village" map
// every field from stated words onto the same honest defaults the
// presets use — nothing is claimed as sourced. Returns null when the
// utterance isn't a world ask (room-scale asks stay with the space
// pipeline; "the world" as a referent is never a creation).

const WORLD_ASK_VERB = /^(?:imagine|imagining|picture|show me|let'?s (?:do|make|build|imagine|design|go to|visit)|build|design|create|make|open|i want|i'?d like|i'?m (?:thinking of|imagining|picturing|dreaming of)|dreaming of|thinking (?:of|about)|how about|what about|invent|take me to|a |an )\b/;
const WORLD_ANCHOR = /\b(?:planets?|islands?|archipelagos?|continents?|realms?|kingdoms?|empires?|wilderness|frontier|wastelands?|tundra|taiga|savannah?s?|jungles?|rainforests?|forests?|woods|woodlands?|valleys?|canyons?|villages?|towns?|cit(?:y|ies)|hamlets?|colon(?:y|ies)|outposts?|landscapes?|countryside|terrains?|biomes?|fjords?|highlands?|lowlands?|oceans?|seabed|seafloor|oasis|oases)\b/i;
// bare 'world' only counts when framed as a thing being made —
// "a desert world", "another world", "a world of ice" — never
// "of/in/the world" which names the existing one.
const CREATES_WORLD = /\b(?:a|an|some|any|another|new|whole(?:ly)? new|different|other|second|third|empty|open|little|small|big|vast)\s+[\w' -]{0,30}?\bworlds?\b|\bworlds?\s+(?:of|where|with|like)\b/i;
const REFERENT_WORLD = /\b(?:of|in|on|at|to|from|around|across|through|over|inside|within|the|this|that|my|our|your|their|his|her|its|whose)\s+worlds?\b/i;
const UNDERWATER = /\bunder(?:sea|water)\b|\b(?:sea|ocean)[- ]?floor\b|\bsubmerged\b/i;

export function worldSpecFromText(text: string, opts: { hasSubject: boolean }): WorldSpec | null {
  const t = text.toLowerCase().replace(/[.?!]+$/, '').trim();
  if (!t) return null;
  if (opts.hasSubject && !WORLD_ASK_VERB.test(t)) return null;
  const underwater = UNDERWATER.test(t);
  // "a loft with a view of the world" — 'world' as referent is not
  // a world ask; the loft is a room and stays with the space lane.
  const worldAnchor = CREATES_WORLD.test(t) && !REFERENT_WORLD.test(t);
  const otherAnchor = WORLD_ANCHOR.test(t);
  if (!underwater && !worldAnchor && !otherAnchor) return null;
  // "a city in 2100" — an explicit year makes the anchor a
  // time-scenario subject; set-era owns it, not the terrain lane.
  if (/\b(?:in|into|around|circa|by|year)\s+(?:the\s+year\s+)?\d{3,4}\b|\b\d{3,4}\s*(?:ad|ce|bce?)\b/i.test(t)) return null;

  const spec = defaultSpec(
    text.trim().replace(WORLD_ASK_VERB, '').trim().replace(/^(?:a|an|the|some)\s+/i, '').replace(/[.?!]+$/, '').trim()
      || 'an imagined world');

  // terrain — stated words only, more specific kinds first
  if (/\b(?:mesa|buttes?|red rock|badlands?|canyonlands?)\b/.test(t)) spec.terrain = 'mesa';
  else if (/\b(?:canyons?|gorges?|ravines?)\b/.test(t)) spec.terrain = 'canyon';
  else if (/\b(?:cliffs?|bluffs?|escarpments?)\b/.test(t)) spec.terrain = 'hills';   // bluff country — relief meets the sea
  else if (/\b(?:alpine|glacier|glacial|snowy|snow-?capped|arctic)\b/.test(t)) spec.terrain = 'alpine';
  else if (/\b(?:floating|sky islands?|cloud islands?|skylands?)\b/.test(t)) spec.terrain = 'floating-islands';
  else if (/\b(?:islands?|archipelago|atolls?|isles?|key)\b/.test(t)) spec.terrain = 'islands';
  else if (/\b(?:mountains?|mountainous|peaks?|highlands?|alps|himalaya)\b/.test(t)) spec.terrain = 'mountains';
  else if (/\b(?:hills?|rolling|foothills?|downs)\b/.test(t)) spec.terrain = 'hills';
  else if (/\b(?:plains?|flatlands?|steppes?|prairies?|savannah?s?|meadows?|grasslands?|moors?)\b/.test(t)) spec.terrain = 'plains';
  else if (underwater) spec.terrain = 'plains';              // abyssal floor

  // biomes — the base set's ids
  const biomes = new Set<string>();
  if (/\b(?:desert|sahara|dunes?|arid|wasteland|badlands?|dust)\b/.test(t)) biomes.add('desert');
  if (/\b(?:tropical|jungle|rainforest|caribbean|lagoon|pacific)\b/.test(t)) biomes.add('tropical');
  if (/\b(?:alpine|arctic|glacier|snowy|polar)\b/.test(t)) biomes.add('alpine');
  if (/\b(?:tundra|taiga|frozen|siberia|subarctic|ice|icy)\b/.test(t)) biomes.add('tundra');
  if (/\b(?:swamp|marsh|wetlands?|bayou|bog|mangrove|delta)\b/.test(t)) biomes.add('wetland');
  if (/\b(?:forest|meadow|temperate|woodland|plains|valley|countryside|village|pastoral|verdant|green|farm)\b/.test(t)) biomes.add('temperate');
  if (/\b(?:oasis|oases)\b/.test(t)) biomes.add('desert');
  if (biomes.size) spec.biomes = [...biomes];

  // water — ocean for sea/coast/islands/underwater; stated rivers+lakes
  if (underwater || /\b(?:ocean|marine|coast(?:al)?|shore|beach|lagoon|bay|gulf|islands?|archipelago|atolls?|isles?|seas)\b/.test(t)) spec.water.ocean = true;
  // a floating world hangs over the void — its "sea" is the cloud
  // deck, not a mid-air water plane
  if (spec.terrain === 'floating-islands') { spec.water.ocean = false; spec.water.seaLevel = -500; }
  // an unstated sea shouldn't flood the low basins — a desert's
  // oasis is its own stated lake, not half the map under water.
  // Only an ocean ask gets a sea; lakes + rivers carry their own
  // surfaces
  else if (!spec.water.ocean && spec.water.seaLevel === 0) spec.water.seaLevel = -300;
  if (underwater) spec.water.seaLevel = 60;                  // a submerged world — Be mode swims
  if (/\brivers?\b/.test(t)) spec.water.rivers = 3;
  if (/\blakes?\b/.test(t)) spec.water.lakes = Math.max(spec.water.lakes, 1);
  if (/\b(?:oasis|oases)\b/.test(t)) spec.water.lakes = Math.max(spec.water.lakes, 1); // the spring

  // settlements — stated words → count/size; style keeps the word
  const style =
    /\bcoastal|harbor|port|fishing\b/.test(t) ? 'coastal'
    : /\badobe|desert|mesa|pueblo|oasis\b/.test(t) ? 'adobe'
    : /\balpine|mountain|ski|chalet|snow(?:y)?|winter\b/.test(t) ? 'alpine'
    : /\btreehouse|canopy|forest\b/.test(t) ? 'treehouse'
    : underwater ? 'undersea'
    : 'village';
  if (/\b(?:metropolis|megacit(?:y|ies))\b/.test(t)) spec.settlements.push({ count: 40, size: 'city', style: 'urban' });
  else if (/\bcit(?:y|ies)\b/.test(t)) spec.settlements.push({ count: 24, size: 'city', style: 'urban' });
  // a town keeps its stated character — a coastal town isn't a
  // generic one; only an unstated ask gets the plain 'town' look
  if (/\btowns?\b/.test(t)) spec.settlements.push({ count: 12, size: 'town', style: style === 'village' ? 'town' : style });
  if (/\bvillages?\b/.test(t)) spec.settlements.push({ count: 8, size: 'village', style });
  if (/\bhamlets?\b/.test(t)) spec.settlements.push({ count: 4, size: 'hamlet', style });
  if (!underwater && /\b(?:colony|outpost|settlement|base)\b/.test(t)) spec.settlements.push({ count: 1, size: 'hamlet', style });
  // a lone stated structure lands as a one-building settlement — "a
  // forest with a hidden tea house" puts the tea house IN the world;
  // landmark-handled structures (lighthouse) stay landmarks.
  const lone = t.match(/\b(?:with|in|on|by|near|beside|atop|overlooking)\s+(?:a|an|the|one)\s+(?:hidden |old |ancient |abandoned |little |small |new |stone |wooden |remote |secret |ruined )?((?:tea\s?house|treehouse|cabin|hut|lodge|temple|tower|mill|windmill|shack|cottage|monastery|observatory|castle|fort|shrine|chapel|barn|farmhouse|villa|mansion|hotel|inn|tavern|station|bunker|hangar|silo|pagoda|dojo|bathhouse|greenhouse|gatehouse|watchtower|hermitage|refuge|bothy|chalet|pavilion|gazebo|ruin)s?)\b/);
  if (lone && !spec.settlements.length && !underwater) spec.settlements.push({ count: 1, size: 'hamlet', style: lone[1].replace(/s$/, '') });
  // undersea claims no settlement — sites refuse underwater honestly
  // rather than planting a dry building on the seafloor.

  // scale — stated bigness
  if (/\b(?:continent|vast|epic|huge|massive|grand|sprawling)\b/.test(t)) spec.scale = 'regional';
  else if (/\b(?:tiny|little|small|pocket|miniature)\b/.test(t)) spec.scale = 'vignette';

  // climate — latitude follows the stated biome; season words land
  if (biomes.has('tundra')) spec.climate.latitude = 68;
  else if (/\b(?:arctic|polar)\b/.test(t)) spec.climate.latitude = 62;
  else if (biomes.has('tropical')) spec.climate.latitude = 12;
  else if (biomes.has('desert')) spec.climate.latitude = 28;
  const season = t.match(/\b(spring|summer|autumn|fall|winter)\b/);
  if (season) spec.climate.season = (season[1] === 'fall' ? 'autumn' : season[1]) as Season;

  // daypart — stated hours; underwater reads dim either way
  const HOURS: [RegExp, string][] = [
    [/\b(?:dawn|sunrise|first light)\b/, '05:45'], [/\bmorning\b/, '09:00'],
    [/\b(?:noon|midday)\b/, '12:00'], [/\bafternoon\b/, '15:30'],
    [/\b(?:golden hour|sunset|dusk|magic hour)\b/, '18:45'], [/\bevening\b/, '19:45'],
    [/\b(?:night|midnight|moonlit|starlit)\b/, '23:30'],
  ];
  for (const [re, hh] of HOURS) if (re.test(t)) { spec.time = `2025-06-21T${hh}:00`; break; }

  // weather — stated conditions, WEATHER_STATES vocabulary
  const w = t.match(/\b(rain(?:y|ing)?|storm(?:y|s)?|snow(?:y|ing)?|fog(?:gy)?|mist(?:y)?|overcast|clouds?|cloudy|dusty?|clear|sunny)\b/);
  if (w) spec.weather = /^cloud|overcast/.test(w[1]) ? 'clouds' : /^mist/.test(w[1]) ? 'fog'
    : /^sunny|clear/.test(w[1]) ? 'clear' : w[1].replace(/(?:y|ing|s)$/, '');

  // landmarks — stated anchors
  if (/\bvolcanoes?\b/.test(t)) spec.landmarks.push({ kind: 'volcano' });
  if (/\bwaterfalls?\b/.test(t)) spec.landmarks.push({ kind: 'waterfall' });
  if (/\blighthouses?\b/.test(t)) spec.landmarks.push({ kind: 'lighthouse' });
  if (/\b(?:natural|stone|rock) arches?\b/.test(t)) spec.landmarks.push({ kind: 'natural-arch' });

  // mood — stated tone kept verbatim
  const mood = t.match(/\b(calm|serene|peaceful|vast|dreamlike|dreamy|ominous|quiet|lonely|lush|harsh|epic|cozy|mysterious|alien|ancient)\b/);
  if (mood) spec.mood = mood[1];
  return spec;
}

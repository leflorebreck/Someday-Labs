// ─────────────────────────────────────────────────────────────
// WORLD COMMANDS — text → world ops, pure and rule-based (the
// semantic LLM adapter stays upstream; this is the deterministic
// world floor). Returns null when nothing world-shaped matched —
// the caller falls through to the object interpreter.
// ─────────────────────────────────────────────────────────────

import type { Op } from './ops';
import type { WorldState } from './types';
import type { Season, TerrainCharacter, WeatherState, WorldSpec } from './worldmodel';
import { defaultSpec, validateSpec } from './worldmodel';
import { prng, hashString } from './prng';
import { parseChallenge, isChallengeClear } from './challenge';
import { resolveObject } from './references';

export interface WorldCommand {
  ops: Op[];
  caption: string;
  /** true when the command targets a world position (brush "here") */
  needsPoint?: boolean;
}

/** walk an entity's parent chain to its assembly root id */
function rootOf(objects: WorldState['objects'], id: string, depth = 0): string {
  if (depth > 32) return id;
  const o = objects.find((x) => x.id === id);
  return o?.parent ? rootOf(objects, o.parent, depth + 1) : id;
}

const TERRAIN_WORDS: [RegExp, TerrainCharacter][] = [
  [/\bfloating|sky islands?\b/, 'floating-islands'],
  [/\bislands?|archipelago\b/, 'islands'],
  [/\balpine|high peaks?\b/, 'alpine'],
  [/\bmountain/, 'mountains'],
  [/\bcanyon|gorges?\b/, 'canyon'],
  [/\bmesa|buttes?|badlands\b/, 'mesa'],
  [/\bhills?|rolling\b/, 'hills'],
  [/\bplains?|flat|steppes?\b/, 'plains'],
];

const BIOME_WORDS: [RegExp, string][] = [
  [/\bdesert|arid|dunes?\b/, 'desert'],
  [/\btropic|jungle|rainforest\b/, 'tropical'],
  [/\balpine|snowy|glacial\b/, 'alpine'],
  [/\btundra|frozen|arctic\b/, 'tundra'],
  [/\bwetland|swamp|marsh|bog\b/, 'wetland'],
  [/\btemperate|meadow|forest\b/, 'temperate'],
];

const SEASON_WORDS: [RegExp, Season][] = [
  [/\bspring\b/, 'spring'], [/\bsummer\b/, 'summer'],
  [/\bautumn|fall\b/, 'autumn'], [/\bwinter\b/, 'winter'],
];

const WEATHER_WORDS: [RegExp, WeatherState][] = [
  [/\bstorm|thunder/, 'storm'], [/\brain|drizzle|wet\b/, 'rain'],
  [/\bsnow|blizzard/, 'snow'], [/\bfog|mist|haze\b/, 'fog'],
  [/\bdust/, 'dust'], [/\bcloud|overcast|grey sky\b/, 'clouds'],
  [/\bclear|sunny|fair\b/, 'clear'],
];

const HOUR_WORDS: [RegExp, number][] = [
  [/\bdawn|sunrise/, 6], [/\bmorning/, 9], [/\bnoon|midday/, 12],
  [/\bafternoon/, 15], [/\bgolden hour/, 17.5], [/\bsunset|dusk/, 19],
  [/\bevening|night/, 21], [/\bmidnight/, 0],
];

const pick = <T,>(words: [RegExp, T][], text: string): T | null => {
  for (const [re, v] of words) if (re.test(text)) return v;
  return null;
};

/** text → WorldSpec patch. Only declared fields — nothing invented. */
export function specPatchFromText(text: string): Partial<WorldSpec> {
  const patch: Partial<WorldSpec> = {};
  const terrain = pick(TERRAIN_WORDS, text);
  if (terrain) patch.terrain = terrain;
  const biome = pick(BIOME_WORDS, text);
  if (biome) { patch.biomes = [biome]; if (!patch.terrain && (biome === 'desert')) patch.terrain = 'mesa'; }
  if (/\bocean|sea|coast/.test(text)) patch.water = { ocean: true, rivers: 2, lakes: 1, seaLevel: 0 };
  if (/\bno water|dry\b/.test(text)) patch.water = { ocean: false, rivers: 0, lakes: 0, seaLevel: -200 };
  const season = pick(SEASON_WORDS, text);
  if (season) patch.climate = { latitude: 45, season };
  const mood = /\bcalm|serene|peaceful/.test(text) ? 'calm'
    : /\bstormy|violent|wild/.test(text) ? 'wild'
    : /\beerie|dreamlike|surreal/.test(text) ? 'dreamlike'
    : /\bvast|epic|grand/.test(text) ? 'vast' : undefined;
  if (mood) patch.mood = mood;
  if (/\bworld|world of|planet\b/.test(text)) patch.scale = 'regional';
  return patch;
}

/** the full interpreter — returns null when the text isn't world-shaped. */
export function interpretWorldCommand(text: string, world: WorldState, at?: [number, number]): WorldCommand | null {
  // accents fold to their base letters — "café" parses like "cafe"
  const t = text.toLowerCase().trim().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (!t) return null;

  // Resolve placement before environmental words: a "snow globe" is an
  // object, not a request for snow. Missing points never become the origin.
  const place = /^(?:put|place|set|plant|drop|move)\s+(.+?)\s+(here|there|down|down here|at this spot|in the world|at\s+\(?\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)?)\s*[.!]?$/.exec(t);
  if (place) {
    const target = resolveObject(world, place[1], true);
    if ('error' in target) return { ops: [], caption: target.error };
    const point: [number, number] | undefined = place[3] !== undefined ? [+place[3], +place[4]] : at;
    if (!point) return { ops: [], caption: 'Choose a terrain point first, or specify an (x, z) location in meters.', needsPoint: true };
    if (point.length !== 2 || !point.every(Number.isFinite)) return { ops: [], caption: 'Placement coordinates must be finite meters.' };
    return { ops: [{ kind: 'place-object', id: rootOf(world.objects, target.id), at: point }],
      caption: `${target.name} placed` };
  }
  // "put a café on that ridge" — a building grafted into the world's
  // spec as a landmark anchored to the named terrain feature. Only a
  // terrain anchor qualifies — "put the mug on the table" stays an
  // object placement, not a landmark.
  const putOn = /^(?:put|place|build|set|plant|stick|plop)\s+(?:a\s+|an\s+|the\s+|one\s+|another\s+)?([a-z][a-z' -]*?)\s+(?:on|atop|in|at|by|near|onto|upon|next to|beside|behind|overlooking)\s+(?:the\s+|that\s+|this\s+|a\s+)?((?:(?:north|south|east|west|far|near|old|new|big|small|little|high)\s+)*(?:ridge|hill|peak|cliff|shore|beach|meadow|valley|plateau|point|cove|island|mesa|summit|bluff|overlook|bank|edge|lake|river|waterfall|coast)s?)\s*[.!]?$/.exec(t);
  if (putOn && world.generation?.spec) {
    const spec = world.generation.spec;
    const lm = { kind: 'building', name: putOn[1].trim(), near: putOn[2].replace(/\s+/g, ' ').trim() };
    return { ops: [{ kind: 'spec-update', patch: { landmarks: [...spec.landmarks, lm] } }], caption: `${lm.name} on ${lm.near}` };
  }

  // Object edits must reach the object interpreter rather than weather,
  // terrain, or time rules matching words inside the object's name.
  if (/^(?:move|shift|slide|drag|nudge|relocate|put|place|set|rest|attach|mount|connect|rotate|resize|scale)\s/.test(t)
    && !/^set (?:the )?(?:time|weather|season|climate)\b/.test(t)) return null;

  // surprise me — a whole new world, seed fresh
  if (/\bsurprise|random world|something else|new world\b/.test(t)) {
    const seed = Math.floor(prng(hashString(t) ^ Date.now())() * 1e9);
    const spec = defaultSpec('a surprise world');
    const p = prng(seed);
    const terrains: TerrainCharacter[] = ['plains', 'hills', 'mountains', 'alpine', 'canyon', 'mesa', 'islands', 'floating-islands', 'mixed'];
    spec.terrain = terrains[Math.floor(p() * terrains.length)];
    spec.biomes = [['temperate', 'alpine', 'desert', 'tropical', 'tundra'][Math.floor(p() * 5)]];
    spec.water = { ocean: p() > 0.5, rivers: Math.floor(p() * 4), lakes: Math.floor(p() * 3), seaLevel: 0 };
    return { ops: [{ kind: 'world-generate', spec: validateSpec(spec).spec!, seed }], caption: 'a new world' };
  }

  // "a <terrain> world" / "make it <terrain>" — the headline change
  const terrain = pick(TERRAIN_WORDS, t);
  if (terrain && (/\bworld|terrain|land|make it|turn it|become|more\b/.test(t) || !world.generation)) {
    const spec = world.generation?.spec ?? defaultSpec('a world');
    const next = validateSpec({ ...spec, terrain });
    if (next.spec) return { ops: [{ kind: 'spec-update', patch: { terrain } }], caption: `terrain → ${terrain}` };
    return null;
  }

  // reality tier — "studio quality" / "path traced" / back to draft
  if (/\bstudio quality|path ?trac|ray ?trac|higher fidelity|more real(?:istic)?|filmic\b/.test(t))
    return { ops: [{ kind: 'set-reality', settings: { tier: 'R1' } }], caption: 'studio light (path traced)' };
  if (/\b(?:draft|lite|fast) (?:quality|mode|light)\b|\brealtime\b|\breal-?time\b|\bfaster render\b/.test(t))
    return { ops: [{ kind: 'set-reality', settings: { tier: 'R0' } }], caption: 'draft light (realtime)' };

  // M11 evolve — "another like it" / "a variation" reseeds THIS
  // spec: same world idea, a sibling terrain. Canonical + undoable.
  if (/\banother like (?:it|this)|a variation|evolve (?:the |this )?world|reseed\b/.test(t) && world.generation?.spec) {
    const seed = Math.floor(prng(hashString(t) ^ Date.now())() * 1e9);
    return { ops: [{ kind: 'world-generate', spec: world.generation.spec, seed }], caption: 'a sibling world' };
  }

  // M11 challenge — a declared goal on recorded runs. Cleared first
  // ("clear the challenge" must not fall through to weather 'clear')
  if (isChallengeClear(t))
    return { ops: [{ kind: 'set-challenge', challenge: null }], caption: 'challenge cleared' };
  const ch = parseChallenge(t);
  if (ch)
    return { ops: [{ kind: 'set-challenge', challenge: ch }],
      caption: `goal: ${ch.metric} ${ch.direction === 'at-least' ? '≥' : '≤'} ${ch.target >= 1000 ? `${(ch.target / 1000).toFixed(ch.target % 1000 ? 1 : 0)} km` : `${ch.target} m`}` };

  // weather
  const weather = pick(WEATHER_WORDS, t);
  if (weather) return { ops: [{ kind: 'world-weather', weather: { state: weather } }], caption: weather };

  // time of day
  const hour = pick(HOUR_WORDS, t);
  if (hour !== null) {
    const d = new Date(world.time?.dateTime ?? '2025-06-21T12:00:00');
    d.setHours(Math.floor(hour), Math.round((hour % 1) * 60), 0, 0);
    // dateTime is a naive local string — toISOString would shift it to
    // UTC and the clock would jump by the zone offset
    const pad = (n: number) => String(n).padStart(2, '0');
    const dateTime = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    return { ops: [{ kind: 'world-time', time: { dateTime } }], caption: `${Math.floor(hour)}:00` };
  }
  const season = pick(SEASON_WORDS, t);
  if (season && /season|climate|in \w+$/.test(t)) {
    return { ops: [{ kind: 'world-time', time: { season } }], caption: season };
  }

  // laws
  if (/\bmoon\b/.test(t)) return { ops: [{ kind: 'set-laws', laws: { gravity: 1.62 } }], caption: 'moon gravity' };
  if (/\bmars\b/.test(t)) return { ops: [{ kind: 'set-laws', laws: { gravity: 3.71, baseTemperature: -63, windBase: 8 } }], caption: 'mars laws' };
  if (/\bearth/.test(t) && /laws|gravity|normal/.test(t)) {
    return { ops: [{ kind: 'set-laws', laws: { gravity: 9.80665, baseTemperature: 15, windBase: 4 } }], caption: 'earth laws' };
  }

  // positioned edits — "a lake here", "raise this"
  const pos = at ?? [0, 0] as [number, number];
  if (/\blake|pond\b/.test(t)) {
    if (!at) return { ops: [], caption: 'Choose a terrain point for the lake first.', needsPoint: true };
    return { ops: [{ kind: 'water-edit', edit: { id: `w${hashString(t) % 1e6}`, kind: 'lake', center: pos, radius: 40 } }], caption: 'a lake', needsPoint: !at };
  }
  if (/\braise|lift|hill here|bump\b/.test(t)) {
    if (!at) return { ops: [], caption: 'Choose a terrain point to raise first.', needsPoint: true };
    return { ops: [{ kind: 'sculpt-terrain', stroke: { id: `s${hashString(t) % 1e6}`, tool: 'raise', center: pos, radius: 30, strength: 12, falloff: 'smooth' } }], caption: 'raised the land', needsPoint: !at };
  }
  if (/\blower|dig|dip\b/.test(t)) {
    if (!at) return { ops: [], caption: 'Choose a terrain point to lower first.', needsPoint: true };
    return { ops: [{ kind: 'sculpt-terrain', stroke: { id: `s${hashString(t) % 1e6}`, tool: 'lower', center: pos, radius: 30, strength: 12, falloff: 'smooth' } }], caption: 'lowered the land', needsPoint: !at };
  }
  if (/\bflatten|level\b/.test(t) && at) {
    return { ops: [{ kind: 'sculpt-terrain', stroke: { id: `s${hashString(t) % 1e6}`, tool: 'flatten', center: pos, radius: 40, strength: 1, falloff: 'smooth' } }], caption: 'flattened' };
  }

  // regions — "call this X" / "name this X" / "regenerate X"
  const nameMatch = /\b(?:call|name) (?:this|it|the (?:area|region)) (\w[\w '-]{1,30})/.exec(t);
  if (nameMatch && at) {
    return { ops: [{ kind: 'name-region', region: { id: `r${hashString(nameMatch[1]) % 1e6}`, name: nameMatch[1], bounds: { x: pos[0], z: pos[1], w: 128, h: 128 } } }], caption: `named “${nameMatch[1]}”` };
  }
  const regenMatch = /\bregen(?:erate)? (\w[\w '-]{1,30})/.exec(t);
  if (regenMatch) {
    const region = world.deltas?.regions.find((r) => r.name.toLowerCase() === regenMatch[1]);
    if (region) return { ops: [{ kind: 'regen-region', regionId: region.id }], caption: `regenerated ${region.name}` };
    return { ops: [], caption: `no region named “${regenMatch[1]}”` };
  }

  const takeOut = /\b(?:take|pull|remove)\s+(?:the\s+|my\s+)?(\w[\w -]{0,28}?)\s+(?:out of the world|back out)\b/.exec(t);
  if (takeOut) {
    return { ops: [{ kind: 'unplace-object', match: takeOut[1] }], caption: `out of the world` };
  }

  // grow a settlement already in the spec — "make the village bigger"
  // scales its count and promotes its size, never appends a second one
  const grow = /\b(?:make|grow|expand|enlarge|swell)\s+(?:the\s+|that\s+|this\s+)?(hamlet|village|town|city|settlement)s?\s+(?:bigger|larger|grander|up|out)\b|\b(?:bigger|larger|expand|grow)\s+(?:the\s+)?(hamlet|village|town|city|settlement)s?\b/.exec(t);
  if (grow && world.generation?.spec?.settlements.length) {
    const spec = world.generation.spec;
    const want = (grow[1] ?? grow[2]).replace('settlement', 'village');
    const rank = { hamlet: 0, village: 1, town: 2, city: 3 } as const;
    const base = { hamlet: 6, village: 14, town: 30, city: 60 } as const;
    // the stated size wins; a loose "village"/"settlement" grows the
    // smallest settlement on the map
    const exact = spec.settlements.some((s) => s.size === want);
    const smallest = spec.settlements.reduce((a, b) => (a.count <= b.count ? a : b));
    const next = spec.settlements.map((s) => {
      const hit = exact ? s.size === want : s === smallest;
      if (!hit) return s;
      const size = s.size === 'city' ? s.size : (Object.keys(rank) as (keyof typeof rank)[])[rank[s.size] + 1];
      const count = Math.min(400, Math.max(Math.round(s.count * 1.5), base[size]));
      return { ...s, size, count };
    });
    return { ops: [{ kind: 'spec-update', patch: { settlements: next } }], caption: `${want} → bigger` };
  }
  if (grow && !world.generation?.spec?.settlements.length)
    return { ops: [], caption: `there's no ${(grow[1] ?? grow[2])} here to grow` };

  // settlements — "add a village" / "a town" — appends to the spec's
  // settlement list; the layout itself is deterministic from the spec
  const sizeMatch = /\b(hamlet|village|town|city|settlement)\b/.exec(t);
  if (sizeMatch && /add|build|place|a |another|make/.test(t)) {
    const size = sizeMatch[1] === 'settlement' ? 'village' : sizeMatch[1] as 'hamlet' | 'village' | 'town' | 'city';
    const spec = world.generation?.spec;
    if (spec) {
      const style = spec.setting.toLowerCase().includes('coast') ? 'coastal' : spec.setting.toLowerCase().includes('desert') ? 'adobe' : 'stone';
      const count = { hamlet: 6, village: 14, town: 30, city: 60 }[size];
      return { ops: [{ kind: 'spec-update', patch: { settlements: [...spec.settlements, { count, size, style }] } }], caption: `a ${size}` };
    }
  }

  // generic spec patch — "a desert world", "add rivers"
  const patch = specPatchFromText(t);
  if (Object.keys(patch).length) {
    return { ops: [{ kind: 'spec-update', patch }], caption: diffCaption(patch) };
  }

  return null;
}

function diffCaption(p: Partial<WorldSpec>): string {
  const parts: string[] = [];
  if (p.terrain) parts.push(`terrain → ${p.terrain}`);
  if (p.biomes) parts.push(`biomes → ${p.biomes.join(', ')}`);
  if (p.water) parts.push('water');
  if (p.climate) parts.push(`season → ${p.climate.season}`);
  if (p.mood) parts.push(`mood → ${p.mood}`);
  if (p.scale) parts.push(`scale → ${p.scale}`);
  return parts.join(' · ') || 'updated';
}

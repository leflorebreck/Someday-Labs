// ─────────────────────────────────────────────────────────────
// P0 WORLD PRESETS (§5) — four starter worlds, each a complete
// validated WorldSpec. Gallery cards generate one of these; the
// same specs are reachable from the command line in M5.
// ─────────────────────────────────────────────────────────────

import type { WorldSpec } from '../core/worldmodel';
import { vibeVector } from '../core/worldmodel';

export interface WorldPreset {
  id: string;
  label: string;
  note: string;
  spec: WorldSpec;
}

const spec = (s: Omit<WorldSpec, 'version'>): WorldSpec => ({ version: 1, ...s });

/** presets state their time/weather/water explicitly — the vibe
    vector still lands so relief/palette/fog interpret the words */
const withVibe = (s: WorldSpec): WorldSpec => {
  const r = vibeVector(`${s.setting} ${s.mood ?? ''}`);
  if (!r) return s;
  const { weather: _w, time: _t, ...vec } = r;
  void _w; void _t;
  return { ...s, vibe: vec };
};

export const WORLD_PRESETS: WorldPreset[] = [
  {
    id: 'coastal-valley',
    label: 'Coastal Valley',
    note: 'mountains meet the sea',
    spec: withVibe(spec({
      scale: 'regional', setting: 'a coastal mountain valley', mood: 'calm',
      terrain: 'mountains', biomes: ['temperate', 'alpine'],
      climate: { latitude: 44, season: 'summer', moisture: 0.65 },
      water: { ocean: true, rivers: 3, lakes: 1, seaLevel: 0 },
      landmarks: [{ kind: 'lighthouse', name: 'the point' }],
      settlements: [{ count: 14, size: 'village', style: 'coastal' }],
      laws: 'earth', time: '2025-06-21T17:30:00', weather: 'clear',
    })),
  },
  {
    id: 'alpine-lake',
    label: 'Alpine Lake',
    note: 'high country, still water',
    spec: withVibe(spec({
      scale: 'local', setting: 'a glacial alpine lake', mood: 'serene',
      terrain: 'alpine', biomes: ['alpine', 'temperate'],
      climate: { latitude: 47, season: 'summer', moisture: 0.55 },
      water: { ocean: false, rivers: 1, lakes: 1, seaLevel: -40 },
      landmarks: [], settlements: [],
      laws: 'earth', time: '2025-07-15T10:00:00', weather: 'clear',
    })),
  },
  {
    id: 'desert-mesa',
    label: 'Desert Mesa',
    note: 'red rock and long light',
    spec: withVibe(spec({
      scale: 'regional', setting: 'a desert mesa canyon country', mood: 'vast',
      terrain: 'mesa', biomes: ['desert'],
      climate: { latitude: 36, season: 'autumn', moisture: 0.12 },
      water: { ocean: false, rivers: 1, lakes: 0, seaLevel: -80 },
      landmarks: [{ kind: 'natural-arch' }],
      settlements: [{ count: 7, size: 'hamlet', style: 'adobe' }],
      laws: 'earth', time: '2025-09-22T17:15:00', weather: 'dust',
    })),
  },
  {
    id: 'floating-isles',
    label: 'Floating Isles',
    note: 'an archipelago in the sky',
    spec: withVibe(spec({
      scale: 'local', setting: 'floating islands above the clouds', mood: 'dreamlike',
      terrain: 'floating-islands', biomes: ['temperate'],
      climate: { latitude: 20, season: 'spring', moisture: 0.7 },
      water: { ocean: false, rivers: 0, lakes: 2, seaLevel: -500 },
      landmarks: [{ kind: 'waterfall', name: 'the sky falls' }],
      settlements: [{ count: 7, size: 'hamlet', style: 'treehouse' }],
      laws: 'earth', time: '2025-04-05T08:00:00', weather: 'clouds',
    })),
  },
];

export const presetById = (id: string) => WORLD_PRESETS.find((p) => p.id === id);

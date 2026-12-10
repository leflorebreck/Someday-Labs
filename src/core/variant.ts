// ─────────────────────────────────────────────────────────────
// WORLD VARIANTS — alternative versions of a generated world as
// canonical branches (Phase 9, someday.md §13).
//
// "show me a version where it's winter" / "another version with no
// village" forks a branch: the variant is a clone of the current
// world with ONLY the stated field changed — spec patch plus the
// field's own projections (a winter season also brings winter time
// and snow; nothing else moves). The original branch is untouched.
// ─────────────────────────────────────────────────────────────

import type { Intent, WorldState } from './types';
import type { WorldSpec, Season } from './worldmodel';
import { specPatchFromText } from './commands';
import { cloneWorld, applyIntents } from './world';

export interface WorldVariant {
  intents: Intent[];    // the canonical edits the fork applies
  label: string;        // the branch/direction name
}


/** text → the intents a variant branch applies, or null when the
    sentence names nothing the spec can change — the caller falls
    back to the ordinary direction-branch path. */
export function worldVariantFromText(t: string, spec: WorldSpec): WorldVariant | null {
  const patch = specPatchFromText(t);
  const labelParts: string[] = [];

  // removals — "no village", "without the town", "no rivers"
  if (/\bno (?:village|villages|town|towns|city|cities|settlement|settlements|hamlet|hamlets)\b|\bwithout (?:the |a |any )?(?:village|town|city|settlement|hamlet)s?\b|\bremove (?:the |all )?(?:village|town|city|settlement|hamlet)s?\b/.test(t)) {
    patch.settlements = [];
    labelParts.push('no village');
  }
  if (/\bno (?:rivers?|water)\b|\bwithout (?:the |any )?(?:rivers?|water)\b/.test(t)) {
    patch.water = { ...(patch.water ?? spec.water), rivers: 0 };
    labelParts.push('no rivers');
  }
  if (/\bno (?:lakes?)\b/.test(t)) {
    patch.water = { ...(patch.water ?? spec.water), lakes: 0 };
    labelParts.push('no lakes');
  }
  if (/\bno ocean\b|\bwithout (?:the |an )?ocean\b/.test(t)) {
    patch.water = { ...(patch.water ?? spec.water), ocean: false };
    labelParts.push('no ocean');
  }

  // the patch's climate must preserve the world's stated latitude —
  // specPatchFromText writes a default when it only means a season
  if (patch.climate) patch.climate = { ...spec.climate, ...patch.climate };

  if (patch.terrain) labelParts.push(patch.terrain);
  if (patch.biomes) labelParts.push(patch.biomes.join(' + '));
  if (patch.climate?.season && patch.climate.season !== spec.climate.season) labelParts.push(patch.climate.season);
  if (patch.weather) labelParts.push(patch.weather);
  if (patch.mood) labelParts.push(patch.mood);
  if (patch.scale && patch.scale !== spec.scale) labelParts.push(patch.scale);

  if (!Object.keys(patch).length) return null;
  // a patch that changes nothing is not a version — "a version where
  // it's summer" on a summer world
  const changed = (patch.terrain !== undefined && patch.terrain !== spec.terrain)
    || (patch.biomes !== undefined && JSON.stringify(patch.biomes) !== JSON.stringify(spec.biomes))
    || (patch.water !== undefined && JSON.stringify(patch.water) !== JSON.stringify(spec.water))
    || (patch.climate !== undefined && JSON.stringify(patch.climate) !== JSON.stringify(spec.climate))
    || (patch.settlements !== undefined && JSON.stringify(patch.settlements) !== JSON.stringify(spec.settlements))
    || (patch.landmarks !== undefined && JSON.stringify(patch.landmarks) !== JSON.stringify(spec.landmarks))
    || (patch.weather !== undefined && patch.weather !== spec.weather)
    || (patch.mood !== undefined && patch.mood !== spec.mood)
    || (patch.scale !== undefined && patch.scale !== spec.scale);
  if (!changed) return null;

  const intents: Intent[] = [{ type: 'spec-update', patch }];
  // the stated field's own projections — a winter season also turns
  // the world's clock and sky; still one stated change
  const season = patch.climate?.season as Season | undefined;
  if (season) {
    intents.push({ type: 'world-time', time: { season } });
    if (season === 'winter') intents.push({ type: 'world-weather', weather: { state: 'snow', intensity: 0.6 } });
    else if (season === 'autumn' || season === 'fall' as Season) intents.push({ type: 'world-weather', weather: { state: 'clouds', intensity: 0.4 } });
  }
  if (patch.weather) intents.push({ type: 'world-weather', weather: { state: patch.weather as import('./worldmodel').WeatherState, intensity: 0.6 } });
  const label = labelParts.length ? `version — ${[...new Set(labelParts)].join(', ')}` : 'another version';
  return { intents, label };
}

/** fork `source` by applying the variant intents on a clone and
    stamping the branch direction — the world's own identity (seed,
    subject, entities) survives; only the stated field moved. */
export function applyWorldVariant(source: WorldState, intents: Intent[], label: string): WorldState {
  const next = applyIntents(cloneWorld(source), intents);
  next.direction = label;
  return next;
}

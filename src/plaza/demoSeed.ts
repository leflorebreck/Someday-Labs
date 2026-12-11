// ─────────────────────────────────────────────────────────────
// demoSeed — "see it alive." An empty Center is a dead end; this
// fills it with demo creations so the place reads the way it will
// on a real day. Every demo is a REAL world built through the
// actual pipeline — interpret → applyIntents → encodeShare →
// LocalStore.publish — so each one is enterable, not a picture.
// Demo data is honest: slugs carry 'demo-', creator reads
// 'someday demo', and one gesture clears it all.
// ─────────────────────────────────────────────────────────────

import { emptyWorld, applyIntents } from '../core/world';
import { interpret } from '../core/interpreter';
import { migrateWorld } from '../core/migrate';
import { stateHash } from '../core/hash';
import { encodeShare } from '../shell/share';
import { LocalStore } from '../share/store';

const REG = 'someday.snaps.v1';
const DEMO_PREFIX = 'demo-';

interface Demo { u: string; title: string; line: string; creator: string; district: string; ageH: number }

const DEMOS: Demo[] = [
  { u: 'a walnut observatory with a brass telescope', title: 'a walnut observatory', line: 'built from a photograph of home', creator: 'june', district: 'americas', ageH: 1 },
  { u: 'a tidal clock that runs on the moon', title: 'the tidal clock', line: 'a machine for slowing down', creator: 'tomas', district: 'europe', ageH: 3 },
  { u: 'a brass aviary full of mechanical birds', title: 'brass aviary', line: 'every object a memory', creator: 'ada', district: 'europe', ageH: 5 },
  { u: 'a low pavilion over still water', title: 'low pavilion', line: 'made for sundays', creator: 'kofi', district: 'pacific', ageH: 7 },
  { u: 'a quiet kiln with a wood-fired heart', title: 'the quiet kiln', line: 'a study in patience', creator: 'ren', district: 'asia', ageH: 9 },
  { u: 'a saffron telescope on a brass mount', title: 'saffron telescope', line: 'the idea that would not leave', creator: 'ines', district: 'europe', ageH: 12 },
  { u: 'a paper lantern house with glowing walls', title: 'paper lantern house', line: 'light you can sit in', creator: 'yusuf', district: 'asia', ageH: 14 },
  { u: 'a folding bridge that spans a narrow stream', title: 'the folding bridge', line: 'nothing wasted', creator: 'marcus', district: 'americas', ageH: 18 },
  { u: 'a cedar sauna on the water', title: 'cedar sauna', line: 'warmth, engineered', creator: 'lena', district: 'europe', ageH: 20 },
  { u: 'a meridian dial for the town square', title: 'meridian dial', line: 'a gift for the block', creator: 'nadia', district: 'asia', ageH: 24 },
  { u: 'a long reading room of oak and paper', title: 'the long reader', line: 'the workshop i never had', creator: 'sofia', district: 'europe', ageH: 30 },
  { u: 'a clay radio shaped like a water drop', title: 'clay radio', line: 'sound you can hold', creator: 'eli', district: 'americas', ageH: 36 },
  { u: 'a salt chapel on the flats', title: 'the salt chapel', line: 'where the map ends', creator: 'bel', district: 'americas', ageH: 48 },
  { u: 'a brass orrery of the inner planets', title: 'brass orrery', line: 'the sky, at hand scale', creator: 'oskar', district: 'europe', ageH: 55 },
  { u: 'a willow press for printing leaves', title: 'willow press', line: 'the garden, kept', creator: 'mara', district: 'pacific', ageH: 64 },
  { u: 'a night bakery that only opens at dusk', title: 'the night bakery', line: 'warm bread after dark', creator: 'tayo', district: 'europe', ageH: 72 },
  { u: 'an ochre tower with a winding stair', title: 'ochre tower', line: 'the climb is the point', creator: 'henry', district: 'americas', ageH: 80 },
  { u: 'a river sextant for reading currents', title: 'river sextant', line: 'water, remembered', creator: 'ana', district: 'pacific', ageH: 90 },
  { u: 'a warm lens that gathers morning light', title: 'the warm lens', line: 'a promise, kept small', creator: 'june', district: 'americas', ageH: 100 },
  { u: 'a stone marimba you can walk around', title: 'stone marimba', line: 'music in the walls', creator: 'kofi', district: 'pacific', ageH: 110 },
  { u: 'a juniper still for mountain gin', title: 'juniper still', line: 'sharp and clean', creator: 'ren', district: 'asia', ageH: 120 },
  { u: 'a glass farm for winter herbs', title: 'the glass farm', line: 'green all year', creator: 'ines', district: 'europe', ageH: 140 },
  { u: 'a copper turret above the fog line', title: 'copper turret', line: 'above the weather', creator: 'marcus', district: 'americas', ageH: 160 },
  { u: 'a tide organ played by the sea', title: 'tide organ', line: 'the sea keeps time', creator: 'lena', district: 'pacific', ageH: 180 },
  { u: 'a moss vault of northern forest', title: 'the moss vault', line: 'quiet, preserved', creator: 'nadia', district: 'asia', ageH: 200 },
  { u: 'an ember studio where glass is blown', title: 'ember studio', line: 'fire, in a room', creator: 'sofia', district: 'europe', ageH: 220 },
  { u: 'a chalk carousel for the schoolyard', title: 'chalk carousel', line: 'for the kids on fourth', creator: 'tayo', district: 'americas', ageH: 240 },
  { u: 'a feather loom that weaves light', title: 'the feather loom', line: 'softness, structured', creator: 'mara', district: 'asia', ageH: 260 },
  { u: 'an opal well that holds the rain', title: 'opal well', line: 'the rain, kept', creator: 'yusuf', district: 'pacific', ageH: 280 },
  { u: 'a slow ferry for the evening crossing', title: 'the slow ferry', line: 'the long way home', creator: 'oskar', district: 'europe', ageH: 300 },
  { u: 'a basalt gramophone in volcanic stone', title: 'basalt gramophone', line: 'sound in stone', creator: 'ana', district: 'pacific', ageH: 330 },
  { u: 'a seed theater for spring planting', title: 'the seed theater', line: 'a season, staged', creator: 'bel', district: 'americas', ageH: 360 },
  { u: 'a lime wash room that smells of the sea', title: 'lime wash room', line: 'clean air, old walls', creator: 'june', district: 'europe', ageH: 400 },
  { u: 'a brass seed-mill for the village', title: 'brass seed-mill', line: 'everyone eats', creator: 'ada', district: 'asia', ageH: 450 },
  { u: 'a fern archive of pressed specimens', title: 'the fern archive', line: 'the forest, filed', creator: 'ines', district: 'pacific', ageH: 500 },
  { u: 'a hazel crane for lifting timber', title: 'hazel crane', line: 'simple machines, still', creator: 'eli', district: 'americas', ageH: 600 },
];

const enc = new TextEncoder();

function posterDataURL(i: number): string {
  const c = document.createElement('canvas');
  c.width = 200; c.height = 256;
  const g = c.getContext('2d');
  if (!g) return '';
  const h = (i * 47 + 18) % 360;
  const gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, `hsl(${h},38%,72%)`);
  gr.addColorStop(1, `hsl(${(h + 24) % 360},30%,46%)`);
  g.fillStyle = gr; g.fillRect(0, 0, 200, 256);
  g.fillStyle = 'rgba(255,248,230,0.85)';
  g.beginPath();
  g.arc(100 + ((i * 37) % 60) - 30, 96 + ((i * 53) % 50) - 25, 34 + (i % 4) * 7, 0, 7);
  g.fill();
  g.fillStyle = 'rgba(30,26,20,0.55)';
  g.fillRect(0, 226, 200, 30);
  return c.toDataURL('image/png');
}

/** true when demo creations are in the registry (any 'demo-' slug) */
export function demoSeeded(): boolean {
  try {
    const reg = JSON.parse(localStorage.getItem(REG) ?? '[]');
    return Array.isArray(reg) && reg.some((r) => typeof r?.slug === 'string' && r.slug.startsWith(DEMO_PREFIX));
  } catch { return false; }
}

/** every demo world is built for real — the utterance runs the same
    interpreter the universal input uses, so each demo creation is a
    genuine canonical world that opens in first person on /c/. */
async function buildDemoWorld(utterance: string) {
  const w = emptyWorld();
  const { intents } = interpret(utterance, { mode: w.mode, hasSubject: false, world: w });
  applyIntents(w, intents);
  return migrateWorld(w);
}

/** seed the plaza with demo creations through the real publish path.
    Idempotent: existing demo slugs are left alone. Returns how many
    demo creations the registry now holds. */
export async function seedDemoPlaza(): Promise<number> {
  const store = new LocalStore();
  let wrote = 0;
  for (const [i, d] of DEMOS.entries()) {
    const slug = `${DEMO_PREFIX}${i}`;
    const existing = await store.get(slug);
    if (existing) continue;
    const world = await buildDemoWorld(d.u);
    const payload = encodeShare(d.title, world, { by: 'someday demo' });
    const payloadUp = await store.upload('payload', enc.encode(payload), 'text/plain');
    const posterUp = await store.upload('poster', enc.encode(posterDataURL(i)), 'text/plain');
    await store.publish({
      slug,
      stateHash: stateHash(world),
      title: d.title,
      line: d.line,
      creator: 'someday demo',
      lineage: [],
      district: d.district,
      payloadR2Key: payloadUp.key,
      posterR2Key: posterUp.key,
      ipMarksOmitted: true,
    });
    wrote++;
  }
  // age the demo set — createdAt spreads so New Today + districts read honestly
  try {
    const reg = JSON.parse(localStorage.getItem(REG) ?? '[]');
    if (Array.isArray(reg)) {
      const now = Date.now();
      for (const r of reg) {
        const d = DEMOS.find((_, i) => r.slug === `${DEMO_PREFIX}${i}`);
        if (d) r.createdAt = now - d.ageH * 3600e3;
      }
      localStorage.setItem(REG, JSON.stringify(reg));
    }
  } catch { /* registry stays at publish times — honest */ }
  const reg = JSON.parse(localStorage.getItem(REG) ?? '[]');
  return Array.isArray(reg) ? reg.filter((r) => typeof r?.slug === 'string' && r.slug.startsWith(DEMO_PREFIX)).length : wrote;
}

/** remove every demo record + its blobs. Real creations are untouched. */
export function clearDemoPlaza(): void {
  try {
    const reg = JSON.parse(localStorage.getItem(REG) ?? '[]');
    if (!Array.isArray(reg)) return;
    const keep = [];
    for (const r of reg) {
      if (typeof r?.slug === 'string' && r.slug.startsWith(DEMO_PREFIX)) {
        localStorage.removeItem(`someday.blob.payload.${r.slug}`);
        localStorage.removeItem(`someday.blob.poster.${r.slug}`);
      } else keep.push(r);
    }
    localStorage.setItem(REG, JSON.stringify(keep));
  } catch { /* nothing to clear */ }
}

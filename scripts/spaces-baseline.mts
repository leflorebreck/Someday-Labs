// S0 baseline — the 30-prompt spaces/worlds benchmark, DOM-free.
//   npx tsx scripts/spaces-baseline.mts
//
// Runs every prompt through the current pipeline the same way
// scripts/acceptance.ts does (pure, no DOM, no network):
//   routing gates in engine.type() order → interpret() → applyIntents()
//   → buildScene() → representationChannel()
//
// Records per prompt: the route taken, intents emitted, subject/kind,
// channel, a SceneSpec fingerprint (the "result"), whether that result
// is the legacy single-box room, and wall-clock timing. Aggregates
// distinct-space count and legacy-room count. Writes
// eval/spaces/baseline.json. Zero provider calls.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { emptyWorld, applyIntents } from '../src/core/world.ts';
import { interpret } from '../src/core/interpreter.ts';
import { interpretWorldCommand } from '../src/core/commands.ts';
import { buildScene } from '../src/space/scene.ts';
import { representationChannel } from '../src/space/strategy.ts';
import { templateFor } from '../src/idea/templates.ts';
import { catalogQuery } from '../src/core/catalog.ts';
import { groundingQuery } from '../src/core/grounding.ts';
import { planSpatialCommand } from '../src/core/execution.ts';
import { domainFor } from '../src/construct/domains.ts';
import { hashString } from '../src/core/prng.ts';
import type { SceneSpec } from '../src/space/scene.ts';

const BENCH = JSON.parse(readFileSync(new URL('../eval/spaces/benchmark.json', import.meta.url), 'utf8')) as {
  prompts: { id: number; category: string; text: string }[];
};

/** the "legacy room" — the single box every spatial subject lands in:
    one rectangular footprint, one height, no openings, no levels. */
function isLegacyRoom(spec: SceneSpec): boolean {
  const r = spec.room;
  if (!r) return false;
  const s = r.width / 6;                       // roomScale — 0.8 or 1
  return r.width === 6 * s && r.depth === 6 * s && r.height === 3.2 * s;
}

/** layout signature per directive §10.1: footprint, room graph (always
    0/1 room today), object multiset, material set, light mood. */
function signature(spec: SceneSpec): string {
  const nodes = spec.nodes.map((n) => n.name).sort();
  const mats = [...new Set(spec.nodes.flatMap((n) =>
    n.parts.map((p) => `${p.material.color}|${p.material.texture ?? ''}|${p.material.metalness ?? 0}`)))].sort();
  const room = spec.room ? [spec.room.width, spec.room.depth, spec.room.height] : null;
  return JSON.stringify({ room, nodes, mats, mood: spec.mood, ground: spec.ground });
}

const results: any[] = [];
for (const p of BENCH.prompts) {
  const t0 = performance.now();
  const w0 = emptyWorld(1);

  // ── engine.type() routing order (DOM-free gates only) ──
  // placementIn / sayToIdea need an open idea or saved doc — absent
  // on a fresh session. resolveEntity is a network call — recorded
  // as 'eligible' below, not executed.
  let route = 'interpreter';
  const tpl = templateFor(p.text);
  const cq = catalogQuery(p.text, w0);
  const gq = groundingQuery(p.text, w0);
  const dom = domainFor(p.text);
  const metric = planSpatialCommand(p.text, w0);
  if (tpl) route = `template:${tpl}`;
  else if (gq) route = 'grounding';
  else if (cq) route = `catalog:${cq.entry.concept}`;
  else if (dom) route = `construct:${dom.id}`;
  else if (metric) route = 'metric-plan';

  // ≤12 words + no subject → the app fires /api/imagine/resolve first
  const resolverEligible = p.text.trim().split(/\s+/).length <= 12 && !dom;

  // world commands are consulted ONLY when a world already exists —
  // a fresh prompt never reaches them; record what they'd have done
  const wc = interpretWorldCommand(p.text, w0);

  const { intents, caption, scope } = interpret(p.text, { mode: 'open', hasSubject: false });
  const world = applyIntents(w0, intents, scope ?? []);
  const scene = buildScene(world);
  const channel = representationChannel(world);
  const ms = +(performance.now() - t0).toFixed(1);

  const nodeNames = scene.nodes.map((n) => n.name);
  const inferred = scene.nodes.filter((n) => n.inferred).length;
  const sig = signature(scene);
  results.push({
    id: p.id, category: p.category, text: p.text,
    route, resolverEligible,
    worldCommandWouldHandle: wc ? wc.caption : null,
    intents: intents.map((i) => i.type),
    caption: caption ?? null,
    subject: world.subject, subjectKind: world.subjectKind,
    representation: world.representation, channel,
    objects: world.objects.map((o) => o.name),
    scene: {
      room: scene.room ?? null, legacyRoom: isLegacyRoom(scene),
      nodeCount: scene.nodes.length, inferredNodes: inferred,
      nodeNames, ground: scene.ground, mood: scene.mood,
      lights: scene.lights.length,
    },
    signatureHash: hashString(sig).toString(36),
    signature: JSON.parse(sig),
    ms,
  });
  console.log(`${String(p.id).padStart(2)} [${p.category}] "${p.text}" → ${route} · ${world.subjectKind}/${world.representation} · channel=${channel} · nodes=${scene.nodes.length}(${inferred} inferred) · ${isLegacyRoom(scene) ? 'LEGACY ROOM' : scene.room ? 'room (non-legacy?)' : 'no room'} · ${ms}ms`);
}

// ── aggregate ──
const sigs = new Map<string, number[]>();
for (const r of results) (sigs.get(r.signatureHash) ?? sigs.set(r.signatureHash, []).get(r.signatureHash)!).push(r.id);
const legacy = results.filter((r) => r.scene.legacyRoom).map((r) => r.id);
const channels: Record<string, number[]> = {};
for (const r of results) (channels[r.channel] ??= []).push(r.id);
const kinds: Record<string, number[]> = {};
for (const r of results) (kinds[`${r.subjectKind}/${r.representation}`] ??= []).push(r.id);

const summary = {
  prompts: results.length,
  distinctSceneSignatures: sigs.size,
  signatureGroups: [...sigs.entries()].map(([hash, ids]) => ({ hash, ids })),
  legacyRoomIds: legacy,
  channels, kinds,
  ms: { min: Math.min(...results.map((r) => r.ms)), max: Math.max(...results.map((r) => r.ms)),
    mean: +(results.reduce((a, r) => a + r.ms, 0) / results.length).toFixed(1) },
};

mkdirSync(new URL('../eval/spaces/', import.meta.url).pathname, { recursive: true });
writeFileSync(new URL('../eval/spaces/baseline.json', import.meta.url).pathname,
  JSON.stringify({ generatedAt: new Date().toISOString(), method: 'interpret→applyIntents→buildScene (DOM-free, emptyWorld seed=1); engine routing gates replayed without network', summary, results }, null, 2));

console.log('\n── summary ──');
console.log(`distinct scene signatures: ${sigs.size}/${results.length}`);
console.log(`legacy single-box room:    ${legacy.length}/${results.length} → [${legacy.join(', ')}]`);
for (const [k, ids] of Object.entries(channels)) console.log(`channel ${k}: ${ids.length} → [${ids.join(', ')}]`);
for (const [k, ids] of Object.entries(kinds)) console.log(`kind ${k}: ${ids.length} → [${ids.join(', ')}]`);
console.log(`timing: min ${summary.ms.min}ms · mean ${summary.ms.mean}ms · max ${summary.ms.max}ms`);
console.log('wrote eval/spaces/baseline.json');

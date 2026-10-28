// Offline fixtures for the accuracy harness — no network, no DOM.
import type { SceneNode } from '../space/scene';
import type { Mask, View } from './mask';
import { emptyWorld, applyIntents } from '../core/world';
import { extractSpec, type GroundResolution } from '../core/grounding';
import { assemblyNodes } from '../space/scene';
import { orthoMask } from './mask';
import { three } from '../space/render';

type T3Module = Awaited<ReturnType<typeof three>>;

/** Phase 4 contract: a reconstruction built only from the synthetic
    fixture's masks must reach this mean side/front/top IoU. */
export const RECONSTRUCTION_TARGET = 0.95;

/** A known shape — tapered body + cabin — the reconstruction target
    every later phase must rebuild at IoU ≥ 0.95 from ITS masks alone. */
export function syntheticNodes(): SceneNode[] {
  const m = { color: '#888', roughness: 0.5 };
  const profile: [number, number][] = [
    [-0.48, 0.25], [-0.42, 0.12], [-0.20, 0.06], [0.30, 0.08], [0.46, 0.16],
    [0.48, 0.34], [0.40, 0.48], [0.10, 0.54], [-0.25, 0.50], [-0.44, 0.40]];
  return [{
    id: 'syn', name: 'synthetic', position: [0, 0, 0], rotationY: 0, scale: 1, widthScale: 1, heightScale: 1,
    parts: [
      { shape: 'silhouette', size: [4, 1.4, 1.6], profile, bevel: 0.05, offset: [0, 0.7, 0], material: m, name: 'body' },
      { shape: 'box', size: [1.5, 0.6, 1.2], offset: [0.2, 1.5, 0], material: m, name: 'cabin' },
    ],
  }];
}

/** The reference masks for the synthetic shape — one per view. */
export function syntheticRefs(T: T3Module, res = 256): Record<View, Mask> {
  const n = syntheticNodes();
  const frame = (v: View) => {
    const probe = orthoMask(T, n, v, res);
    return probe.frame;
  };
  return { side: orthoMask(T, n, 'side', res, frame('side')),
    front: orthoMask(T, n, 'front', res, frame('front')),
    top: orthoMask(T, n, 'top', res, frame('top')) };
}

/** A fixed plausible car side outline (fractions of length × height)
    used as the stable measuring stick for the baseline. Not copied
    from any real vehicle — a measuring stick, not a truth claim. */
export function carRefProfile(l: number, h: number): [number, number][] {
  const pts: [number, number][] = [
    [-0.50, 0.28], [-0.485, 0.19], [-0.40, 0.13], [-0.06, 0.11], [0.28, 0.12],
    [0.42, 0.16], [0.495, 0.24], [0.50, 0.34], [0.455, 0.44], [0.33, 0.50],
    [0.16, 0.53], [0.04, 0.55], [-0.02, 0.86], [-0.10, 0.94], [-0.24, 0.95],
    [-0.33, 0.90], [-0.36, 0.58], [-0.42, 0.50], [-0.485, 0.44]];
  return pts.map(([x, y]) => [x * l, y * h]);
}

/** Minimal resolved resolution for a spec-sized car — the same shape
    the live endpoint returns, so groundedObjects runs its real path. */
export function carResolution(l = 3.915, w = 1.73, h = 1.235, wb = 2.31, kg = 990): GroundResolution {
  return {
    status: 'resolved', query: 'test car', kind: 'car',
    entity: { id: 'Q1', label: 'Fixture Roadster' },
    candidates: [{ id: 'Q1', label: 'Fixture Roadster', description: 'car model' }],
    sources: [{
      id: 'enwiki-fixture', url: 'https://en.wikipedia.org/w/index.php?title=Fixture&action=raw', title: 'Wikipedia: Fixture',
      retrievedAt: '2026-01-01T00:00:00Z', license: 'CC BY-SA 4.0', attribution: 'Wikipedia contributors', role: 'reference',
      data: { wikitext: `{{Infobox automobile\n| length = {{convert|${l * 1000}|mm|in|abbr=on}}\n| width = {{convert|${w * 1000}|mm|in|abbr=on}}\n| height = {{convert|${h * 1000}|mm|in|abbr=on}}\n| wheelbase = {{convert|${wb * 1000}|mm|in|abbr=on}}\n| weight = {{convert|${kg}|kg|lb|abbr=on}}\n}}` },
    }],
  };
}

/** Built grounded car as scene nodes through the canonical op path. */
export function groundedCarNodes(resolution = carResolution()): SceneNode[] {
  const g = extractSpec(resolution);
  const w = applyIntents(emptyWorld(1), [{ type: 'set-grounding', grounding: g }, { type: 'build-grounded' }]);
  return assemblyNodes(w);
}

/** The T0 fallback: one correctly-sized envelope box. */
export function specBoxNodes(l: number, w: number, h: number): SceneNode[] {
  return [{ id: 'box', name: 'box', position: [0, h / 2, 0], rotationY: 0, scale: 1, widthScale: 1, heightScale: 1,
    parts: [{ shape: 'box', size: [l, h, w], material: { color: '#999', roughness: 0.5 } }] }];
}

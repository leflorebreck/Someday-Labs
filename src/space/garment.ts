// ─────────────────────────────────────────────────────────────
// GARMENT GEOMETRY — spec → scene parts (Phase 8).
//
// The GarmentSpec is canonical; this file is a pure read of it.
// Silhouette = loft rings whose widths come from the fit measures;
// drape class (the illustrative read) bends the hem and widens
// the sweep; fabric sheen drives the material. Nothing here is a
// verified tailoring — the geometry is the honest, illustrative
// read of the spec's numbers.
// ─────────────────────────────────────────────────────────────

import type { FitRegion, GarmentSpec } from '../core/garmentSpec';
import { drapeOf } from '../core/garmentSpec';
import type { MaterialSpec, Part } from './scene';

/** fabric → surface: sheen drives roughness; texture is always
    woven cloth — the honest read of what the spec says */
export function garmentMaterial(spec: GarmentSpec, base: MaterialSpec, colorHex?: string): MaterialSpec {
  const lustrous = spec.fabric.sheen === 'lustrous';
  return {
    ...base,
    color: colorHex ?? base.color,
    roughness: lustrous ? 0.34 : spec.fabric.sheen === 'soft' ? 0.58 : 0.88,
    metalness: 0,
    transmission: 0, opacity: 1, thickness: 0,
    clearcoat: lustrous ? 0.3 : undefined,
    clearcoatRoughness: lustrous ? 0.45 : undefined,
    texture: 'fabric',
  };
}

const STAND_MAT: MaterialSpec = { color: '#3a3a3a', roughness: 0.6, metalness: 0.4 };
const BUTTON_MAT: MaterialSpec = { color: '#2b2b2b', roughness: 0.4, metalness: 0.1 };

const LOWER = /^(skirt|pants|jeans|shorts)$/;

export function garmentParts(spec: GarmentSpec, mat: MaterialSpec): Part[] {
  const parts: Part[] = [];
  const d = drapeOf(spec);
  const fluidity = d.index;
  const fit = spec.fit;
  const cm = (r: FitRegion, fb: number) => fit[r]?.cm ?? fb;
  /** circumference cm → visual diameter m (the loft's ring width) */
  const dia = (circCm: number) => (circCm / 100) / Math.PI;
  const hasDetail = (n: string) => (spec.details ?? []).some((x) => x.name === n);
  const knit = spec.fabric.weave === 'knit';

  const hemY = (top: number) => Math.max(0.05, top - cm('length', 60) / 100);

  // hem wobble — a fluid drape sways the lowest rings; structured
  // cloth hangs straight. Illustrative, honest.
  const sway = (i: number) => fluidity > 0.55 ? Math.sin(i * 2.4) * fluidity * 0.035 : 0;
  const flare = (w: number) => w * (1 + fluidity * 0.45 + (/a-line|fit-and-flare|ballgown|flared/.test(spec.silhouette) ? 0.18 : 0) - (/pencil|sheath|column|slim|skinny|bodycon/.test(spec.silhouette) ? 0.18 : 0));

  // ── torso shell: hem → shoulder loft ──
  const torso = (topY: number, bot: number) => {
    const H = topY - bot;
    const ring = (frac: number, w: number, x = 0, z = 0): number[] => [bot + frac * H, Math.max(0.05, w), Math.max(0.05, w * 0.78), x, z];
    const hemW = Math.max(0.12, flare(dia(cm('hemSweep', cm('hip', 100) + 20))));
    const sections: number[][] = [
      ring(0, hemW, sway(0)),
      ...(fluidity > 0.45 ? [ring(0.05, hemW * 0.97, sway(1)), ring(0.11, hemW * 0.94, sway(2))] : [ring(0.08, hemW * 0.96)]),
      ring(0.42, dia(cm('hip', 100)) * (knit ? 1.04 : 1)),
      ring(0.60, dia(cm('waist', 84))),
      ring(0.80, dia(cm('chest', 96))),
      ring(1, Math.max(0.3, cm('shoulder', 40) / 100 * 1.02)),
    ];
    parts.push({ shape: 'loft', sections, material: mat, name: 'shell' });
    return H;
  };

  // ── lower shell: waist → hem, or waist → crotch + legs ──
  const lower = (topY: number, bot: number) => {
    const H = topY - bot;
    const waistW = dia(cm('waist', 84));
    const hipW = dia(cm('hip', 100));
    if (/pants|jeans|shorts/.test(spec.kind)) {
      // waistband → crotch shell, then a leg loft per side
      const crotchY = Math.max(bot + 0.02, topY - Math.min(0.34, H * 0.42));
      const upH = topY - crotchY;
      parts.push({
        shape: 'loft',
        sections: [
          [crotchY, hipW * 1.06, hipW * 0.88, 0, 0],
          [crotchY + upH * 0.55, hipW, hipW * 0.8, 0, 0],
          [topY, waistW, waistW * 0.78, 0, 0],
        ],
        material: mat, name: 'rise',
      });
      const legW = Math.max(0.07, dia(cm('hemSweep', 46)));
      const kneeW = /skinny|slim/.test(spec.silhouette) ? legW * 1.1 : /wide-leg|flared|bootcut/.test(spec.silhouette) ? legW * 0.85 : legW * 1.25;
      const hemW = /flared|bootcut|wide-leg/.test(spec.silhouette) ? legW * 1.35 : legW;
      const x = hipW * 0.26;
      for (const s of [-1, 1]) {
        parts.push({
          shape: 'loft',
          sections: [
            [bot, Math.max(0.06, hemW), Math.max(0.06, hemW), s * x, 0],
            [(bot + crotchY) / 2, Math.max(0.07, kneeW), Math.max(0.07, kneeW), s * x, 0],
            [crotchY, Math.max(0.08, legW * 1.5), Math.max(0.08, legW * 1.5), s * x, 0],
          ],
          material: mat, name: `leg-${s < 0 ? 'l' : 'r'}`,
        });
      }
      return;
    }
    const hemW = Math.max(0.14, flare(dia(cm('hemSweep', 110))));
    parts.push({
      shape: 'loft',
      sections: [
        [bot, hemW, hemW * 0.8, sway(0), 0],
        ...(fluidity > 0.45 ? [[bot + H * 0.07, hemW * 0.96, hemW * 0.77, sway(1), 0]] : []),
        [bot + H * 0.45, hipW, hipW * 0.8, 0, 0],
        [topY, waistW, waistW * 0.76, 0, 0],
      ] as number[][],
      material: mat, name: 'skirt',
    });
  };

  // ── sleeves: shoulder → cuff lofts, eased outward ──
  const sleeves = (topY: number) => {
    const sl = cm('sleeve', 0) / 100;
    if (!sl) return;
    const shW = Math.max(0.3, cm('shoulder', 40) / 100) * 1.02;
    const armR = Math.min(0.11, dia(cm('chest', 96)) * 0.30);
    for (const s of [-1, 1]) {
      parts.push({
        shape: 'loft',
        sections: [
          [topY - sl, Math.max(0.07, armR * 1.5), Math.max(0.07, armR * 1.5), s * (shW / 2 + 0.10)],
          [topY - sl * 0.55, armR * 1.9, armR * 1.9, s * (shW / 2 + 0.05)],
          [topY - 0.02, armR * 2.1, armR * 1.7, s * (shW / 2)],
        ],
        material: mat, name: `sleeve-${s < 0 ? 'l' : 'r'}`,
      });
    }
  };

  const collarKinds = /^(shirt|blouse|coat|peacoat|trench|jacket|blazer|suit|kimono|cardigan)$/;
  const buttonKinds = /^(shirt|coat|peacoat|trench|jacket|blazer|suit|cardigan|vest)$/;

  if (LOWER.test(spec.kind)) {
    lower(1.02, hemY(1.02));
    if (spec.kind === 'skirt' && hasDetail('belt')) parts.push({ shape: 'ring', radius: dia(cm('waist', 84)) / 2 + 0.012, height: 0.035, material: BUTTON_MAT, offset: [0, 1.02, 0], name: 'belt' });
  } else {
    const topY = 1.52;
    const bot = hemY(topY);
    torso(topY, bot);
    sleeves(topY);
    if (spec.kind === 'suit') lower(0.92, hemY(0.92));
    // collar — a standing ring at the neck
    if (collarKinds.test(spec.kind) || hasDetail('collar'))
      parts.push({ shape: 'ring', radius: 0.095, height: 0.045, material: mat, offset: [0, topY + 0.008, 0], name: 'collar' });
    // placket + buttons down the front
    if (buttonKinds.test(spec.kind) || hasDetail('button')) {
      const chestD = dia(cm('chest', 96)) * 0.78;
      for (let i = 0; i < 4; i++)
        parts.push({ shape: 'sphere', radius: 0.008, material: BUTTON_MAT, offset: [0, topY - 0.18 - i * 0.09, chestD / 2 + 0.012], name: `button-${i}` });
    }
    if (spec.kind === 'hoodie' || hasDetail('hood'))
      parts.push({ shape: 'sphere', radius: 0.11, size: [0.11, 0.09, 0.08], material: mat, offset: [0, topY + 0.015, -0.06], name: 'hood' });
    if (hasDetail('belt'))
      parts.push({ shape: 'ring', radius: dia(cm('waist', 84)) / 2 + 0.012, height: 0.04, material: BUTTON_MAT, offset: [0, hemY(topY) + (topY - hemY(topY)) * 0.6, 0], name: 'belt' });
    if (hasDetail('pocket'))
      for (const s of [-1, 1])
        parts.push({ shape: 'box', size: [0.1, 0.12, 0.012], material: mat, offset: [s * dia(cm('hip', 100)) * 0.28, hemY(topY) + (topY - hemY(topY)) * 0.38, dia(cm('hip', 100)) * 0.30], name: `pocket-${s < 0 ? 'l' : 'r'}` });
    if (hasDetail('train')) {
      // an extended sweep trailing behind — honest fold of extra cloth
      const hemW = Math.max(0.12, flare(dia(cm('hemSweep', 150))));
      parts.push({
        shape: 'loft',
        sections: [
          [0.02, hemW * 0.7, hemW * 1.6, 0, -hemW * 0.7],
          [hemY(topY) + 0.08, hemW * 0.9, hemW * 0.75, 0, -hemW * 0.1],
          [hemY(topY) + 0.22, dia(cm('hip', 100)) * 0.9, dia(cm('hip', 100)) * 0.75, 0, 0],
        ],
        material: mat, name: 'train',
      });
    }
    if (knit)
      // a knit hem reads as a ribbed band
      parts.push({ shape: 'ring', radius: Math.max(0.12, flare(dia(cm('hemSweep', 96)))) / 2 + 0.004, height: 0.05, material: mat, offset: [0, hemY(topY) + 0.03, 0], name: 'hem-rib' });
  }

  // ── the form it hangs on: a quiet stand, never a fake body.
  // Below the hem it shows; inside the garment it's hidden.
  const topY = LOWER.test(spec.kind) ? 1.02 : 1.52;
  const bot = hemY(topY);
  parts.push({ shape: 'cylinder', radius: 0.24, height: 0.018, material: STAND_MAT, offset: [0, 0.012, 0], name: 'stand-base' });
  if (bot > 0.10) parts.push({ shape: 'cylinder', radius: 0.011, height: bot - 0.02, material: STAND_MAT, offset: [0, bot / 2, 0], name: 'stand-pole' });
  parts.push({ shape: 'sphere', radius: 0.022, material: STAND_MAT, offset: [0, topY + 0.035, 0], name: 'stand-finial' });

  return parts;
}

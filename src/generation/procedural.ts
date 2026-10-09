// ─────────────────────────────────────────────────────────────
// PROCEDURAL PROVIDER — deterministic canvas renderer.
// Emits an instant "concept sketch" frame the moment the world
// state changes, and serves as the offline/fallback provider.
// Aesthetic: layered silhouettes, film grain, atmospheric light.
// ─────────────────────────────────────────────────────────────

import type { VisualProvider, RenderRequest, Frame } from './provider';
import type { WorldState } from '../core/types';

type RGB = [number, number, number];
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mix = (c1: RGB, c2: RGB, t: number): RGB => [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];
const css = (c: RGB, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

// deterministic PRNG so a given world always renders the same sketch
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function palette(w: WorldState): { skyTop: RGB; skyBot: RGB; glow: RGB; ground: RGB; fogA: number } {
  const warm = w.lighting.some((l) => /warm|golden|candlelit|soft/.test(l)) || (w.descriptors + '').match(/warm|cozy/);
  const atm = (w.environment.atmosphere ?? []).join(' ');
  const t = w.environment.timeOfDay ?? 'midday';
  const table: Record<string, { skyTop: RGB; skyBot: RGB; glow: RGB; ground: RGB }> = {
    dawn:         { skyTop: [58, 62, 92],   skyBot: [232, 158, 126], glow: [255, 196, 148], ground: [38, 36, 46] },
    morning:      { skyTop: [126, 168, 205], skyBot: [234, 224, 200], glow: [255, 236, 200], ground: [58, 56, 52] },
    midday:       { skyTop: [104, 152, 200], skyBot: [210, 224, 230], glow: [255, 248, 226], ground: [62, 60, 56] },
    afternoon:    { skyTop: [98, 142, 192],  skyBot: [222, 210, 186], glow: [255, 228, 176], ground: [56, 52, 48] },
    'golden-hour':{ skyTop: [84, 82, 128],   skyBot: [244, 168, 104], glow: [255, 190, 120], ground: [44, 38, 44] },
    dusk:         { skyTop: [48, 44, 84],    skyBot: [196, 110, 96],  glow: [255, 160, 110], ground: [32, 28, 38] },
    evening:      { skyTop: [24, 26, 52],    skyBot: [120, 76, 88],   glow: [255, 180, 120], ground: [22, 20, 30] },
    night:        { skyTop: [10, 12, 28],    skyBot: [38, 42, 66],    glow: [180, 190, 230], ground: [12, 12, 20] },
  };
  let p = table[t];
  if (warm) p = { ...p, glow: mix(p.glow, [255, 196, 120], 0.6), skyBot: mix(p.skyBot, [255, 190, 130], 0.25) };
  if (w.lighting.some((l) => /neon|dramatic/.test(l))) p = { ...p, glow: mix(p.glow, [150, 200, 255], 0.5) };
  if (/romantic|dreamy/.test(atm)) p = { ...p, skyBot: mix(p.skyBot, [230, 150, 160], 0.3) };

  let fogA = 0.12;
  if (w.environment.weather === 'fog') fogA = 0.55;
  if (w.environment.weather === 'overcast') { p = { ...p, skyTop: mix(p.skyTop, [120, 124, 130], 0.5), skyBot: mix(p.skyBot, [168, 170, 172], 0.5) }; fogA = 0.3; }
  if (w.environment.weather === 'storm') { p = { ...p, skyTop: mix(p.skyTop, [30, 32, 40], 0.6), skyBot: mix(p.skyBot, [70, 74, 86], 0.6) }; fogA = 0.35; }
  return { ...p, fogA };
}

// The representation decides the painting. A product is NOT a
// building — object/brand/diagram/character/concept each get their
// own artifact painter. Buildings only appear when the subject
// actually is a place, scene, or business.
const PRODUCT_WORDS = /\b(brand|beverage|drink|product|bottle|packaging|package|device|label|water|fragrance|cosmetic)\b/i;
type Rep = WorldState['representation'];
export function effectiveRep(w: WorldState): Rep {
  if (w.representation !== 'scene') return w.representation;
  if (w.product || w.subjectKind === 'object'
    || (w.subjectKind !== 'business' && w.subjectKind !== 'place' && PRODUCT_WORDS.test(w.subject ?? ''))) return 'object';
  if (w.subjectKind === 'character' || w.characters.length && !w.subject) return 'character';
  return 'scene';
}

const COLOR_RGB: Record<string, RGB> = {
  white: [232, 230, 224], silver: [178, 180, 186], red: [168, 52, 48], crimson: [152, 44, 44],
  blue: [64, 96, 140], navy: [38, 48, 84], green: [78, 116, 84], black: [30, 30, 34],
  gold: [200, 162, 86], golden: [200, 162, 86], amber: [214, 150, 70], pink: [222, 160, 168],
  orange: [214, 120, 60], purple: [110, 78, 130], clear: [198, 214, 222], glass: [188, 206, 214],
  brown: [110, 82, 60], gray: [120, 122, 126], grey: [120, 122, 126],
};
function entityTint(descriptors: string[]): RGB | null {
  for (const d of descriptors) if (COLOR_RGB[d]) return COLOR_RGB[d];
  return null;
}

// ── artifact painters ─────────────────────────────────────────
// Products, brands, diagrams, characters, abstractions — the
// thought takes form as the artifact it actually is.
function paintArtifact(w: WorldState, rep: Rep, x: CanvasRenderingContext2D, cw: number, ch: number, P: ReturnType<typeof palette>, R: () => number) {
  // studio backdrop — soft vertical falloff, centered spotlight
  const bg = x.createLinearGradient(0, 0, 0, ch);
  bg.addColorStop(0, css(mix(P.skyTop, P.ground, 0.35)));
  bg.addColorStop(1, css(mix(P.ground, [0, 0, 0], 0.35)));
  x.fillStyle = bg; x.fillRect(0, 0, cw, ch);
  const spot = x.createRadialGradient(cw / 2, ch * 0.42, 0, cw / 2, ch * 0.42, cw * 0.42);
  spot.addColorStop(0, css(P.glow, 0.3)); spot.addColorStop(1, css(P.glow, 0));
  x.fillStyle = spot; x.fillRect(0, 0, cw, ch);

  // shelf / retail context — "put it on a grocery shelf"
  const shelfy = /shelf|grocer|store|supermarket|retail|shop/i.test(
    `${w.environment.location ?? ''} ${w.objects.map((o) => o.location ?? '').join(' ')} ${w.facet ?? ''}`);
  if (shelfy) {
    for (let i = 0; i < 3; i++) {
      const sy = ch * (0.28 + i * 0.24);
      x.fillStyle = css(mix(P.ground, P.skyBot, 0.12), 0.9);
      x.fillRect(0, sy, cw, 10);
      x.fillStyle = css(P.glow, 0.08); x.fillRect(0, sy + 10, cw, 30);
      // neighboring products, dim
      x.fillStyle = css(mix(P.ground, [0, 0, 0], 0.5), 0.7);
      for (let bxp = 30 + R() * 60; bxp < cw - 60; bxp += 110 + R() * 90) {
        if (Math.abs(bxp - cw / 2) < 130) continue;
        x.fillRect(bxp, sy - 70 - R() * 20, 46, 70);
      }
    }
  }
  const floorY = shelfy ? ch * 0.76 : ch * 0.78;

  if (rep === 'object') {
    // main artifact silhouette — shape follows the entity name
    const mains = w.objects.filter((o) => !/^(cap|lid|liquid|label|wrapper|tag)$/.test(o.name));
    const main = mains[0];
    const name = `${main?.name ?? ''} ${w.subject ?? ''}`.toLowerCase();
    const tint = entityTint([...(main?.descriptors ?? []), ...(w.descriptors ?? [])]) ?? [46, 44, 52];
    const body = mix(tint, P.ground, 0.35);
    const cx = cw / 2;
    let topY = floorY;
    if (/bottle|vase|flask|decanter|carafe/.test(name)) {
      const shape = main?.descriptors.join(' ') ?? '';
      const bh = ch * (/short/.test(shape) ? 0.30 : /tall/.test(shape) ? 0.52 : 0.42), bw = cw * 0.13, nw = bw * 0.34, nh = bh * 0.22;
      x.fillStyle = css(body);
      x.beginPath();
      x.moveTo(cx - bw / 2, floorY);
      x.lineTo(cx - bw / 2, floorY - bh * 0.7);
      x.quadraticCurveTo(cx - bw / 2, floorY - bh * 0.86, cx - nw / 2, floorY - bh * 0.95);
      x.lineTo(cx - nw / 2, floorY - bh);
      x.lineTo(cx + nw / 2, floorY - bh);
      x.lineTo(cx + nw / 2, floorY - bh * 0.95);
      x.quadraticCurveTo(cx + bw / 2, floorY - bh * 0.86, cx + bw / 2, floorY - bh * 0.7);
      x.lineTo(cx + bw / 2, floorY);
      x.closePath(); x.fill();
      topY = floorY - bh;
      // liquid fill — tinted by a component named liquid/juice/water
      const liq = w.objects.find((o) => /liquid|juice|water|contents|fluid/.test(o.name));
      const liqC = liq && entityTint(liq.descriptors);
      if (liqC) {
        x.save(); x.beginPath();
        x.moveTo(cx - bw / 2 + 8, floorY); x.lineTo(cx - bw / 2 + 8, floorY - bh * 0.45);
        x.lineTo(cx + bw / 2 - 8, floorY - bh * 0.45); x.lineTo(cx + bw / 2 - 8, floorY);
        x.closePath(); x.clip();
        x.fillStyle = css(liqC, 0.55); x.fillRect(cx - bw / 2, floorY - bh * 0.45, bw, bh * 0.45);
        x.restore();
      }
      // cap — a component named cap/lid sits on top
      const cap = w.objects.find((o) => /cap|lid|cork|top/.test(o.name));
      const capC = cap ? entityTint(cap.descriptors) ?? mix(P.ground, P.glow, 0.2) : mix(P.ground, P.glow, 0.2);
      x.fillStyle = css(capC);
      x.fillRect(cx - nw / 2 - 3, floorY - bh - nh, nw + 6, nh);
    } else if (/can|tin|cup|glass|jar/.test(name)) {
      const bw = cw * 0.14, bh = ch * 0.34;
      x.fillStyle = css(body);
      x.beginPath(); (x as any).roundRect?.(cx - bw / 2, floorY - bh, bw, bh, 12); x.fill();
      topY = floorY - bh;
    } else if (/box|package|crate|carton/.test(name)) {
      const bw = cw * 0.22, bh = ch * 0.3;
      x.fillStyle = css(body);
      x.fillRect(cx - bw / 2, floorY - bh, bw, bh);
      x.fillStyle = css(mix(body, P.skyBot, 0.15)); x.fillRect(cx - bw / 2, floorY - bh, bw, 8);
      topY = floorY - bh;
    } else {
      // generic object — tall rounded form
      const bw = cw * 0.16, bh = ch * 0.36;
      x.fillStyle = css(body);
      x.beginPath();
      x.moveTo(cx - bw / 2, floorY);
      x.lineTo(cx - bw / 2, floorY - bh * 0.85);
      x.quadraticCurveTo(cx, floorY - bh * 1.12, cx + bw / 2, floorY - bh * 0.85);
      x.lineTo(cx + bw / 2, floorY);
      x.closePath(); x.fill();
      topY = floorY - bh;
    }
    // specular edge light
    x.fillStyle = css(P.glow, 0.18);
    x.fillRect(cx - cw * 0.075, floorY - (floorY - topY) * 0.85, 8, (floorY - topY) * 0.8);
    // ground shadow
    x.fillStyle = 'rgba(0,0,0,0.4)';
    x.beginPath(); x.ellipse(cx, floorY + 14, cw * 0.12, 16, 0, 0, 7); x.fill();
    // extra components float nearby
    const extras = w.objects.filter((o) => (!main || o.id !== main.id) && !o.parent).filter((o) => !/cap|lid|cork|top|liquid/.test(o.name)).slice(0, 4);
    extras.forEach((o, i) => {
      const ox = cw * (0.18 + i * 0.21), oh = 60 + R() * 60, ow = 50 + R() * 40;
      const c2 = entityTint(o.descriptors) ?? mix(P.ground, [0, 0, 0], 0.4);
      x.fillStyle = css(c2, 0.9);
      x.fillRect(ox, floorY - oh, ow, oh);
    });
    // label area hint when a label exists
    if (w.objects.some((o) => /label/.test(o.name)) || /label/.test(name)) {
      x.fillStyle = css([236, 233, 226], 0.85);
      x.fillRect(cx - cw * 0.055, floorY - ch * 0.22, cw * 0.11, ch * 0.08);
    }
    if (w.subject && !main) {
      // subject with no objects yet — name it, honestly abstract
      x.fillStyle = css(P.skyBot, 0.9);
      x.font = `italic 44px Georgia, serif`; x.textAlign = 'center';
      x.fillText(w.subject, cw / 2, ch * 0.5);
    }
  } else if (rep === 'character') {
    const c0 = w.characters[w.characters.length - 1];
    const cx = cw / 2, s = ch * 0.12;
    x.fillStyle = css(mix(entityTint(c0?.descriptors ?? []) ?? P.ground, [0, 0, 0], 0.35));
    x.beginPath(); x.arc(cx, floorY - s * 3.6, s * 0.62, 0, 7); x.fill();
    x.beginPath(); x.ellipse(cx, floorY - s * 1.4, s * 0.95, s * 1.9, 0, 0, 7); x.fill();
    x.fillStyle = css(P.glow, 0.12); x.fillRect(cx - s * 0.7, floorY - s * 3.4, 6, s * 2.4);
    x.fillStyle = 'rgba(0,0,0,0.4)';
    x.beginPath(); x.ellipse(cx, floorY + 12, s * 1.1, 14, 0, 0, 7); x.fill();
    if (c0) {
      x.fillStyle = css(P.skyBot, 0.85); x.font = `italic 40px Georgia, serif`; x.textAlign = 'center';
      x.fillText(c0.name, cx, floorY + 60);
    }
  } else if (rep === 'brand') {
    // identity board — swatches + wordmark bars
    const bw = cw * 0.56, bh = ch * 0.52, bx = cw / 2 - bw / 2, by = ch * 0.2;
    x.fillStyle = css(mix(P.ground, [255, 255, 255], 0.06)); x.fillRect(bx, by, bw, bh);
    const swatches = w.objects.map((o) => entityTint(o.descriptors)).filter(Boolean) as RGB[];
    const tints = (swatches.length ? swatches : [entityTint(w.descriptors) ?? P.glow, mix(P.ground, P.glow, 0.3), P.skyBot]).slice(0, 3);
    tints.forEach((t, i) => { x.fillStyle = css(t); x.fillRect(bx + 40 + i * (bw / 4.2), by + 40, bw / 5.5, bw / 5.5); });
    x.fillStyle = css(P.skyBot, 0.85); x.fillRect(bx + 40, by + bh * 0.62, bw * 0.6, 14);
    x.fillStyle = css(P.skyBot, 0.4); x.fillRect(bx + 40, by + bh * 0.62 + 26, bw * 0.4, 8);
    if (w.subject) {
      x.fillStyle = css(P.skyBot, 0.9); x.font = `italic 36px Georgia, serif`; x.textAlign = 'center';
      x.fillText(w.subject, cw / 2, by + bh + 54);
    }
  } else if (rep === 'diagram') {
    const nodes = [...w.objects.map((o) => o.name), ...(w.characters.map((c) => c.name))].slice(0, 5);
    const n = Math.max(nodes.length, 3);
    for (let i = 0; i < n; i++) {
      const nx = cw * (0.14 + (0.72 * i) / Math.max(n - 1, 1)), ny = ch * (0.38 + Math.sin(i * 1.7) * 0.1);
      if (i > 0) {
        const px2 = cw * (0.14 + (0.72 * (i - 1)) / Math.max(n - 1, 1)), py2 = ch * (0.38 + Math.sin((i - 1) * 1.7) * 0.1);
        x.strokeStyle = css(P.skyBot, 0.4); x.lineWidth = 2;
        x.beginPath(); x.moveTo(px2 + 60, py2); x.lineTo(nx - 60, ny); x.stroke();
      }
      x.fillStyle = css(mix(P.ground, P.skyBot, 0.2));
      x.beginPath(); (x as any).roundRect?.(nx - 60, ny - 30, 120, 60, 10); x.fill();
      x.fillStyle = css(P.skyBot, 0.85); x.font = '20px Georgia, serif'; x.textAlign = 'center';
      x.fillText(nodes[i] ?? `step ${i + 1}`, nx, ny + 6);
    }
  } else {
    // concept — layered atmospheric orbs
    for (let i = 0; i < 4; i++) {
      const r = ch * (0.3 - i * 0.05);
      const g2 = x.createRadialGradient(cw / 2, ch * 0.46, 0, cw / 2, ch * 0.46, r);
      g2.addColorStop(0, css(mix(P.glow, P.skyBot, i * 0.15), 0.28));
      g2.addColorStop(1, css(P.glow, 0));
      x.fillStyle = g2;
      x.beginPath(); x.arc(cw / 2, ch * 0.46, r, 0, 7); x.fill();
    }
    if (w.subject) {
      x.fillStyle = css(P.skyBot, 0.9); x.font = `italic 44px Georgia, serif`; x.textAlign = 'center';
      x.fillText(w.subject, cw / 2, ch * 0.5);
    }
  }
  if (w.subject && rep === 'object' && w.objects.length) {
    x.fillStyle = css(P.skyBot, 0.75); x.font = `italic 30px Georgia, serif`; x.textAlign = 'center';
    x.fillText(w.subject, cw / 2, floorY + 56);
  }
}

// cinematic tail — vignette + film grain, shared by every painter
function finishFrame(x: CanvasRenderingContext2D, cw: number, ch: number, R: () => number) {
  const v = x.createRadialGradient(cw / 2, ch / 2, ch * 0.3, cw / 2, ch / 2, cw * 0.75);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.55)');
  x.fillStyle = v; x.fillRect(0, 0, cw, ch);
  const img = x.getImageData(0, 0, cw, ch), d = img.data;
  for (let i = 0; i < d.length; i += 16) { const n2 = (R() - 0.5) * 14; d[i] += n2; d[i + 1] += n2; d[i + 2] += n2; }
  x.putImageData(img, 0, 0);
}

export function paintWorld(w: WorldState, cw = 1600, ch = 900): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = cw; c.height = ch;
  const x = c.getContext('2d')!;
  const R = rng(w.seed + JSON.stringify(w.environment).length * 31 + w.objects.length * 7);
  const P = palette(w);
  const rep = effectiveRep(w);
  if (rep !== 'scene') { paintArtifact(w, rep, x, cw, ch, P, R); finishFrame(x, cw, ch, R); return c; }
  if (!w.environment.interior && !/\b(house|home|cabin|treehouse|cottage|villa|mansion)\b/i.test(w.subject ?? '')) {
    paintArtifact(w, 'concept', x, cw, ch, P, R);
    x.font = '24px Georgia, serif'; x.textAlign = 'center'; x.fillStyle = css(P.skyBot, 0.8);
    const details = [w.environment.location, w.environment.timeOfDay,
      ...w.characters.map((c) => [...c.descriptors, c.name].join(' ')),
      ...w.objects.map((o) => [...o.descriptors, o.name].join(' '))].filter(Boolean);
    x.fillText(details.slice(0, 5).join(' · '), cw / 2, ch * 0.58, cw * 0.8);
    finishFrame(x, cw, ch, R);
    return c;
  }
  const horizon = ch * (w.environment.interior ? 0.62 : 0.68);

  // sky
  const sky = x.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, css(P.skyTop)); sky.addColorStop(1, css(P.skyBot));
  x.fillStyle = sky; x.fillRect(0, 0, cw, ch);

  // sun/moon glow
  const gx = cw * (0.3 + R() * 0.4), gy = horizon * (0.35 + R() * 0.3);
  const glow = x.createRadialGradient(gx, gy, 0, gx, gy, cw * 0.5);
  const night = w.environment.timeOfDay === 'night' || w.environment.timeOfDay === 'evening';
  glow.addColorStop(0, css(P.glow, night ? 0.25 : 0.55));
  glow.addColorStop(1, css(P.glow, 0));
  x.fillStyle = glow; x.fillRect(0, 0, cw, ch);

  if (night) { // stars
    x.fillStyle = 'rgba(255,255,255,0.7)';
    for (let i = 0; i < 140; i++) x.fillRect(R() * cw, R() * horizon * 0.9, R() * 1.6, R() * 1.6);
  }

  // distant silhouettes — city, mountains, or coast
  const kind = w.subjectKind;
  for (let layer = 0; layer < 2; layer++) {
    const a = 0.22 + layer * 0.2;
    x.fillStyle = css(mix(P.ground, P.skyBot, 0.4 - layer * 0.25), a + 0.3);
    const base = horizon + layer * 14;
    if (/city|street|town|urban|chicago|york|oxford|london|paris/.test(`${w.subject} ${w.environment.location}`) || kind === 'business' && !w.environment.interior) {
      let bx = -40;
      while (bx < cw + 40) {
        const bw = 60 + R() * 160, bh = 60 + R() * (layer ? 220 : 140);
        x.fillRect(bx, base - bh, bw, bh);
        if (night || w.environment.timeOfDay === 'evening' || w.environment.interior) {
          x.fillStyle = css(P.glow, 0.5);
          for (let wy = base - bh + 12; wy < base - 10; wy += 18)
            for (let wx = bx + 10; wx < bx + bw - 12; wx += 20)
              if (R() > 0.6) x.fillRect(wx, wy, 6, 8);
          x.fillStyle = css(mix(P.ground, P.skyBot, 0.4 - layer * 0.25), a + 0.3);
        }
        bx += bw + R() * 50;
      }
    } else {
      // rolling terrain / mountains
      x.beginPath(); x.moveTo(0, base);
      for (let px = 0; px <= cw; px += cw / 24)
        x.lineTo(px, base - (R() * (layer ? 160 : 90) + 20));
      x.lineTo(cw, base); x.closePath(); x.fill();
    }
  }

  // ground / floor
  const g = x.createLinearGradient(0, horizon, 0, ch);
  g.addColorStop(0, css(mix(P.ground, P.skyBot, 0.15))); g.addColorStop(1, css(mix(P.ground, [0, 0, 0], 0.5)));
  x.fillStyle = g; x.fillRect(0, horizon, cw, ch - horizon);

  if (w.environment.interior) {
    // room: back wall, floor plane, window glow
    x.fillStyle = css(mix(P.ground, P.skyTop, 0.25), 1);
    x.fillRect(0, 0, cw, horizon);
    const winW = cw * 0.2, nWin = w.objects.some((o) => /window/.test(o.name)) || /window|light/.test(w.subject ?? '') ? 3 : 2;
    for (let i = 0; i < nWin; i++) {
      const wx = cw * (0.15 + i * 0.3), wy = ch * 0.14, wh = horizon - wy - 40;
      x.fillStyle = css(P.skyBot, 0.9); x.fillRect(wx, wy, winW, wh);
      x.fillStyle = css(P.skyTop, 0.5); x.fillRect(wx, wy, winW, wh * 0.4);
      x.strokeStyle = css(P.ground, 0.8); x.lineWidth = 8; x.strokeRect(wx, wy, winW, wh);
      x.beginPath(); x.moveTo(wx + winW / 2, wy); x.lineTo(wx + winW / 2, wy + wh); x.stroke();
      // light spill on floor
      const spill = x.createLinearGradient(0, horizon, 0, ch);
      spill.addColorStop(0, css(P.glow, 0.22)); spill.addColorStop(1, css(P.glow, 0));
      x.fillStyle = spill;
      x.beginPath(); x.moveTo(wx, horizon); x.lineTo(wx + winW, horizon);
      x.lineTo(wx + winW * 1.8, ch); x.lineTo(wx - winW * 0.8, ch); x.closePath(); x.fill();
    }
    // furniture silhouettes
    x.fillStyle = css(mix(P.ground, [0, 0, 0], 0.4));
    const n = Math.min(w.objects.length + (w.people.present ? 4 : 2), 10);
    for (let i = 0; i < n; i++) {
      const fx = cw * (0.08 + 0.84 * (i / n)) + R() * 30, fw = 70 + R() * 90, fh = 60 + R() * 70;
      const fy = horizon + (ch - horizon) * (0.25 + R() * 0.5);
      x.fillRect(fx, fy - fh, fw, fh);                       // table/bar block
      if (/bar|counter/.test(w.objects.map((o) => o.name).join(' '))) {
        x.fillStyle = css(P.glow, 0.12);
        x.fillRect(fx, fy - fh, fw, 6);
        x.fillStyle = css(mix(P.ground, [0, 0, 0], 0.4));
      }
    }
    // hanging lights
    for (let i = 0; i < 5; i++) {
      const lx = cw * (0.15 + i * 0.17);
      x.strokeStyle = css(P.ground); x.lineWidth = 2;
      x.beginPath(); x.moveTo(lx, 0); x.lineTo(lx, ch * 0.1 + R() * 20); x.stroke();
      const lg = x.createRadialGradient(lx, ch * 0.12, 0, lx, ch * 0.12, 60);
      lg.addColorStop(0, css(P.glow, 0.9)); lg.addColorStop(1, css(P.glow, 0));
      x.fillStyle = lg; x.fillRect(lx - 60, ch * 0.12 - 60, 120, 120);
    }
  } else if (w.subject && (kind === 'business' || /\b(house|home|cabin|treehouse|building|tower|castle|cottage|villa|mansion|church|library|museum|school|hospital|station)\b/i.test(w.subject))) {
    // subject silhouette — building/structure, only when the subject
    // actually IS a structure. Concepts and objects never get one.
    const bw = cw * (w.descriptors.includes('vast') ? 0.5 : w.descriptors.includes('small') ? 0.22 : 0.34);
    const bh = (ch - horizon) * 0.1 + ch * 0.26 * (w.descriptors.includes('grand') ? 1.5 : 1);
    const bx = cw / 2 - bw / 2, by = horizon + (ch - horizon) * 0.06;
    x.fillStyle = css(mix(P.ground, [0, 0, 0], 0.45));
    x.fillRect(bx, by - bh, bw, bh);
    x.beginPath(); x.moveTo(bx - 20, by - bh); x.lineTo(bx + bw / 2, by - bh - 40); x.lineTo(bx + bw + 20, by - bh); x.closePath(); x.fill();
    // lit windows
    x.fillStyle = css(P.glow, night || w.environment.interior ? 0.85 : 0.35);
    const cols = 5, rows = 3;
    for (let r2 = 0; r2 < rows; r2++) for (let c2 = 0; c2 < cols; c2++)
      if (R() > 0.35) x.fillRect(bx + bw * 0.08 + (bw * 0.84 / cols) * c2, by - bh + 20 + (bh - 40) / rows * r2, bw * 0.1, bh * 0.14);
    // awning / sign for businesses
    if (kind === 'business') {
      x.fillStyle = css(mix(P.glow, [200, 60, 60], 0.3));
      x.fillRect(bx - 10, by - bh * 0.35, bw + 20, 22);
    }
  } else if (w.subject) {
    // abstract subject (concept, unknown kind) — soft presence, not a building
    const r = ch * 0.24;
    const g3 = x.createRadialGradient(cw / 2, horizon, 0, cw / 2, horizon, r);
    g3.addColorStop(0, css(P.glow, 0.35)); g3.addColorStop(1, css(P.glow, 0));
    x.fillStyle = g3; x.beginPath(); x.arc(cw / 2, horizon, r, 0, 7); x.fill();
  }

  // people — simple figure silhouettes
  if (w.people.present || w.characters.length) {
    const count = w.people.density === 'crowded' ? 18 : w.people.density === 'few' ? 4 : w.characters.length ? w.characters.length : 9;
    x.fillStyle = css(mix(P.ground, [0, 0, 0], 0.55));
    for (let i = 0; i < count; i++) {
      const px = cw * (0.06 + 0.88 * R());
      const py = horizon + (ch - horizon) * (0.15 + R() * 0.75);
      const s = 8 + (py - horizon) / (ch - horizon) * 22;
      x.beginPath(); x.arc(px, py - s * 2.2, s * 0.45, 0, 7); x.fill();           // head
      x.beginPath(); x.ellipse(px, py - s, s * 0.55, s, 0, 0, 7); x.fill();        // body
    }
  }

  // weather particles
  const wx = w.environment.weather;
  if (wx === 'rain' || wx === 'storm' || wx === 'snow') {
    x.strokeStyle = css([220, 228, 240], wx === 'snow' ? 0 : 0.35);
    x.fillStyle = css([235, 240, 250], 0.75);
    const n = wx === 'snow' ? 320 : 240;
    for (let i = 0; i < n; i++) {
      const px = R() * cw, py = R() * ch;
      if (wx === 'snow') { x.beginPath(); x.arc(px, py, 1 + R() * 2.4, 0, 7); x.fill(); }
      else { x.beginPath(); x.moveTo(px, py); x.lineTo(px - 6, py + 18 + R() * 14); x.stroke(); }
    }
  }

  // fog wash
  if (P.fogA > 0) {
    const f = x.createLinearGradient(0, horizon * 0.5, 0, ch);
    f.addColorStop(0, css(mix(P.skyBot, [255, 255, 255], 0.2), P.fogA * 0.4));
    f.addColorStop(1, css(mix(P.skyBot, [255, 255, 255], 0.35), P.fogA));
    x.fillStyle = f; x.fillRect(0, 0, cw, ch);
  }

  // cinematic vignette + grain
  finishFrame(x, cw, ch, R);
  return c;
}

export const proceduralProvider: VisualProvider = {
  id: 'procedural',
  name: 'Sketch',
  // honest floor: an instant state-derived approximation, never a
  // claimed generation. Capability level 0 — it cannot render reality.
  capabilities: ['approximation'],
  capabilityLevel: 0,
  async *render(req: RenderRequest): AsyncGenerator<Frame> {
    const canvas = paintWorld(req.world, req.width, req.height);
    yield { kind: 'sketch', url: canvas.toDataURL('image/jpeg', 0.85) };
  },
  async available() { return true; },
};

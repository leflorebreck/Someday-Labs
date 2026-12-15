// ─────────────────────────────────────────────────────────────
// SPATIAL RENDERER — the three.js adapter for SceneSpec.
//
// Browser-only and lazily imported: this file is never touched by
// node tests (buildScene covers all the semantics). Two surfaces:
//   renderSceneSnapshot(world) — offscreen render → dataURL frame
//   createSpatialView(canvas)  — live, orbitable view of the state
//
// Visual target: premium product / architectural visualization.
// PBR materials, environment reflections, soft shadows, ACES
// tone mapping. No game aesthetics, no flat primitives.
// ─────────────────────────────────────────────────────────────

import type { WorldState } from '../core/types';
import type { Pose } from '../motion/pose';
export type { Pose };
import { POSE_LIFT } from '../motion/rocketPose';
import { canMove } from '../core/manipulate';
import { isRocketAssembly } from './strategy';
import { buildScene, type SceneSpec, type Part, type MaterialSpec, type Ground } from './scene';
import { roomWalkable, roomWalls, partitionSegs, slabEdgeSegs, openSlabEdges, floorAt, doorSpawn, centerSpawn, clampInside, aabbSegs, annexSegs, WALK_EYE } from './walk';
import { bodyFrom, stepAvatar, type AvatarBody, type ColliderSeg } from '../core/avatar';

type THREE = typeof import('three') & {
  RoundedBoxGeometry: typeof import('three/examples/jsm/geometries/RoundedBoxGeometry.js').RoundedBoxGeometry;
};
export type { THREE };

export async function three(): Promise<THREE> {
  const [T, { RoundedBoxGeometry }] = await Promise.all([
    import('three'),
    import('three/examples/jsm/geometries/RoundedBoxGeometry.js'),
  ]);
  return { ...T, RoundedBoxGeometry };
}

// ── procedural surface grain — the difference between a solid color
// and a material. small canvas textures, cached per kind+color ─────
const texCache = new Map<string, InstanceType<THREE['CanvasTexture']>>();
function surfaceTex(T: THREE, kind: NonNullable<MaterialSpec['texture']> | 'smudge', base: string, repeat: number, vertical = false): InstanceType<THREE['CanvasTexture']> {
  const key = `${kind}:${base}:${repeat}:${vertical ? 'v' : 'h'}`;
  const hit = texCache.get(key);
  if (hit) return hit;
  const S = 256;
  const c = document.createElement('canvas'); c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  const col = new T.Color(base).convertLinearToSRGB();
  const shade = (d: number) => `rgba(${Math.round(255 * Math.max(0, Math.min(1, col.r + d)))},${Math.round(255 * Math.max(0, Math.min(1, col.g + d)))},${Math.round(255 * Math.max(0, Math.min(1, col.b + d)))},1)`;
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  ctx.fillStyle = shade(0); ctx.fillRect(0, 0, S, S);
  if (kind === 'marble') {
    // real marble is cloudy first, veined second — broad tonal patches
    // under everything, then sharper veins cutting through them
    for (let p = 0; p < 7; p++) {
      const px = rnd() * S, py = rnd() * S, pr = S * (0.14 + rnd() * 0.22);
      const g = ctx.createRadialGradient(px, py, pr * 0.15, px, py, pr);
      const dark = rnd() > 0.35;
      g.addColorStop(0, dark ? 'rgba(148,146,140,0.20)' : 'rgba(255,255,252,0.16)');
      g.addColorStop(1, 'rgba(148,146,140,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(px, py, pr, 0, 7); ctx.fill();
    }
    // veins are mineral seams, not pencil marks — they share a drift
    // direction (the stone's bedding), wander with low-frequency
    // wobble, and carry a soft tonal halo around a thin dark core
    const drift = rnd() * Math.PI;
    const veinRun = (alpha: number, coreW: number, wander: number, forkP: number) => {
      // a run enters on one face and leaves on another — no endpoints
      // dangling mid-slab (that read as drawing, not geology)
      let x = rnd() * S, y = rnd() * S, heading = drift + (rnd() - 0.5) * 0.5;
      if (rnd() > 0.5) heading += Math.PI * 0.2 * (rnd() - 0.5);
      const step = S * 0.055;
      const pts: [number, number][] = [[x - Math.cos(heading) * S, y - Math.sin(heading) * S]];
      for (let s = 0; s < Math.ceil(S * 2.2 / step); s++) {
        heading += (rnd() - 0.5) * wander;
        x += Math.cos(heading) * step; y += Math.sin(heading) * step;
        pts.push([x, y]);
      }
      // halo — wide, faint, slightly waxy
      ctx.strokeStyle = `rgba(130,128,124,${alpha * 0.35})`;
      ctx.lineWidth = coreW * 5 + 3;
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
      for (const [px, py] of pts.slice(1)) ctx.lineTo(px, py);
      ctx.stroke();
      // core — thin, opacity breathes along the run like density varies
      for (let sgm = 1; sgm < pts.length; sgm++) {
        ctx.strokeStyle = `rgba(86,86,92,${alpha * (0.55 + rnd() * 0.45)})`;
        ctx.lineWidth = coreW * (0.7 + rnd() * 0.6);
        ctx.beginPath();
        ctx.moveTo(pts[sgm - 1][0], pts[sgm - 1][1]);
        ctx.lineTo(pts[sgm][0], pts[sgm][1]);
        ctx.stroke();
        // sparse fine fork off the seam, faded fast
        if (rnd() < forkP) {
          let fx = pts[sgm][0], fy = pts[sgm][1], fh = heading + (rnd() > 0.5 ? 1 : -1) * (0.5 + rnd() * 0.6);
          ctx.strokeStyle = `rgba(96,96,100,${alpha * 0.5})`;
          ctx.lineWidth = coreW * 0.5;
          ctx.beginPath(); ctx.moveTo(fx, fy);
          for (let fs = 0; fs < 4; fs++) {
            fh += (rnd() - 0.5) * 0.5;
            fx += Math.cos(fh) * step * 0.5; fy += Math.sin(fh) * step * 0.5;
            ctx.lineTo(fx, fy);
          }
          ctx.stroke();
        }
      }
    };
    for (let v = 0; v < 4; v++) veinRun(0.30 + rnd() * 0.18, 0.9 + rnd() * 0.7, 0.5, 0.10);   // mains
    for (let v = 0; v < 8; v++) veinRun(0.08 + rnd() * 0.08, 0.5, 0.8, 0);                   // wisps
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = `rgba(120,118,112,${0.02 + rnd() * 0.05})`;
      ctx.fillRect(rnd() * S, rnd() * S, 1.5, 1.5);
    }
  } else if (kind === 'wood') {
    // plank rows, each its own hue drift, streaked grain, dark seams
    const ph = 34;
    for (let y = 0; y < S; y += ph) {
      ctx.fillStyle = shade((rnd() - 0.5) * 0.09);
      ctx.fillRect(0, y, S, ph);
      for (let g = 0; g < 9; g++) {
        ctx.strokeStyle = `rgba(30,20,12,${0.04 + rnd() * 0.1})`;
        ctx.lineWidth = 0.6 + rnd() * 0.9;
        ctx.beginPath();
        const gy = y + 3 + rnd() * (ph - 6);
        ctx.moveTo(0, gy);
        ctx.bezierCurveTo(S * 0.3, gy + (rnd() - 0.5) * 5, S * 0.7, gy + (rnd() - 0.5) * 5, S, gy + (rnd() - 0.5) * 4);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(24,16,10,0.5)';
      ctx.fillRect(0, y + ph - 1, S, 1.5);
      // plank end joints — staggered like a real floor
      const jx = ((y / ph) % 2 ? S * 0.35 : S * 0.72) + (rnd() - 0.5) * 20;
      ctx.fillRect(jx, y, 1.5, ph);
    }
  } else if (kind === 'grain') {
    // Continuous growth rings. Periodic warping keeps the grain joined across UV repeats.
    const tau = 2 * Math.PI;
    for (let i = 0; i < S * 2; i++) {
      const y = i / 2;
      const tone = Math.sin(tau * y / 32) * 0.026 + Math.sin(tau * y / 8) * 0.015;
      ctx.strokeStyle = shade(tone + (rnd() - 0.5) * 0.07);
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      for (let x = 0; x <= S; x += 4) {
        const phase = tau * x / S;
        ctx.lineTo(x, y + Math.sin(tau * y / S) * (6 * Math.sin(phase) + 2 * Math.sin(phase * 3 + y / 22)));
      }
      ctx.stroke();
    }
  } else if (kind === 'brushed' || kind === 'fabric' || kind === 'leather') {
    for (let i = 0; i < 2400; i++) {
      const x = rnd() * S, y = rnd() * S;
      const alpha = kind === 'brushed' ? 0.035 : 0.08;
      ctx.strokeStyle = `rgba(${rnd() > 0.5 ? '255,255,255' : '25,20,15'},${alpha})`;
      ctx.lineWidth = kind === 'leather' ? 0.6 : 0.35;
      ctx.beginPath(); ctx.moveTo(x, y);
      if (kind === 'brushed') ctx.lineTo(x + 30 + rnd() * 100, y);
      else if (kind === 'fabric') { ctx.moveTo(Math.floor(x / 3) * 3, 0); ctx.lineTo(Math.floor(x / 3) * 3, S); ctx.moveTo(0, Math.floor(y / 3) * 3); ctx.lineTo(S, Math.floor(y / 3) * 3); }
      else ctx.arc(x, y, 1 + rnd() * 2, 0, Math.PI * 1.4);
      ctx.stroke();
    }
  } else if (kind === 'smudge') {
    // handling sheen — soft wipe patches + fingerprint whorls. Map-only
    // use: near-white base keeps nominal roughness, brighter strokes are
    // the slightly-duller oil trace
    for (let i = 0; i < 14; i++) {
      const px = rnd() * S, py = rnd() * S, pr = 14 + rnd() * 60;
      const g = ctx.createRadialGradient(px, py, 2, px, py, pr);
      g.addColorStop(0, `rgba(255,255,255,${0.10 + rnd() * 0.14})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(px, py, pr, 0, 7); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 0.6;
    for (let i = 0; i < 7; i++) {
      const cx2 = rnd() * S, cy2 = rnd() * S, rr = 4 + rnd() * 9;
      for (let a = 0; a < 4; a++) { ctx.beginPath(); ctx.arc(cx2, cy2, rr + a * 1.6, rnd() * 2, Math.PI * (0.9 + rnd())); ctx.stroke(); }
    }
  } else {
    // plaster — soft mottling, lighter and darker patches, fine speckle
    for (let i = 0; i < 46; i++) {
      const d = (rnd() - 0.5) * 0.05;
      const g = ctx.createRadialGradient(rnd() * S, rnd() * S, 2, rnd() * S, rnd() * S, 20 + rnd() * 46);
      g.addColorStop(0, `rgba(${d > 0 ? '255,250,240' : '60,52,44'},${Math.abs(d)})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
    }
    for (let i = 0; i < 1400; i++) {
      ctx.fillStyle = `rgba(${rnd() > 0.5 ? '255,252,244' : '70,60,50'},${0.02 + rnd() * 0.04})`;
      ctx.fillRect(rnd() * S, rnd() * S, 1, 1);
    }
  }
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  // tall parts run grain along their length, not across it
  if (vertical) { tex.center.set(0.5, 0.5); tex.rotation = Math.PI / 2; }
  tex.anisotropy = 4;
  texCache.set(key, tex);
  return tex;
}

function makeMaterial(T: THREE, m: MaterialSpec, texRepeat = 1, texVertical = false): InstanceType<THREE['MeshPhysicalMaterial']> {
  const mat = new T.MeshPhysicalMaterial({
    color: new T.Color(m.color),
    roughness: m.roughness,
    metalness: m.metalness ?? 0,
    transparent: (m.opacity ?? 1) < 1 || (m.transmission ?? 0) > 0,
    opacity: m.opacity ?? 1,
    transmission: m.transmission ?? 0,
    thickness: m.transmission ? (m.thickness ?? 0.35) : 0,
    ior: (m.transmission ?? 0) > 0 ? 1.45 : 1.5,
    clearcoat: m.clearcoat ?? 0,
    clearcoatRoughness: m.clearcoatRoughness ?? 0.3,
    // metals live on the environment map — flat light kills them;
    // dielectrics take a gentle reflection so nothing floats glossy
    envMapIntensity: m.texture === 'brushed' ? 0.48 : 0.55 + (m.metalness ?? 0) * 0.65,
  });
  if (m.attenuationColor) { mat.attenuationColor = new T.Color(m.attenuationColor); mat.attenuationDistance = m.attenuationDistance ?? 0.5; }
  if (m.emissive) { mat.emissive = new T.Color(m.emissive); mat.emissiveIntensity = m.emissiveIntensity ?? 0.4; }
  if (m.texture) {
    mat.map = surfaceTex(T, m.texture, m.color, texRepeat, texVertical);
    mat.color.set('#ffffff');
    if (['brushed', 'leather', 'fabric', 'grain'].includes(m.texture)) {
      mat.bumpMap = surfaceTex(T, m.texture, '#888888', texRepeat, texVertical);
      mat.bumpScale = m.texture === 'brushed' ? 0.00015 : 0.0006;
    }
    // micro-relief + roughness variation — the difference between a
    // printed surface and a material that responds to light
    if (['wood', 'marble', 'plaster'].includes(m.texture)) {
      mat.bumpMap = surfaceTex(T, m.texture, '#888888', texRepeat, texVertical);
      mat.bumpScale = m.texture === 'marble' ? 0.0002 : 0.0008;
      // roughness varies with the surface — plaster stays matte
      if (m.texture !== 'plaster') mat.roughnessMap = mat.bumpMap;
    }
    // handling marks on glossy finishes — fingerprints and wipe sheen
    // at roughly fingertip scale, not a generic noise layer
    if (!m.texture && (m.roughness ?? 0.5) < 0.55 && !(m.transmission ?? 0))
      mat.roughnessMap = surfaceTex(T, 'smudge', '#f4f4f4', Math.max(texRepeat * 2, 1));
    if (m.texture === 'brushed') { mat.anisotropy = 0.45; mat.anisotropyRotation = Math.PI / 2; }
    if (m.texture === 'fabric') { mat.sheen = 0.3; mat.sheenColor.set(m.color); mat.sheenRoughness = 0.8; }
  }
  return mat;
}

/** Geometry for a part — separated from materials so headless
    consumers (accuracy masks, analysis) need no DOM. */
export function geometryOf(T: THREE, p: Part): import('three').BufferGeometry {
  let g: import('three').BufferGeometry;
  switch (p.shape) {
    case 'silhouette': {
      // side profile in envelope fractions (x ±0.5 of length, y 0..1 of
      // height) extruded through the width — the car's outline, honestly
      // derived from spec dims rather than copied CAD
      const [L, H, W] = p.size ?? [1, 1, 1];
      const pts = (p.profile ?? [[-.5, .2], [.5, .2], [.5, .6], [-.5, .6]]).map(([x, y]) => new T.Vector2(x * L, y * H));
      const silhouette = new T.Shape(pts);
      for (const hole of p.profileHoles ?? [])
        silhouette.holes.push(new T.Path(hole.map(([x, y]) => new T.Vector2(x * L, y * H))));
      const bevel = Math.min(p.bevel ?? 0.015, W / 4);
      g = new T.ExtrudeGeometry(silhouette, { depth: W - bevel * 2, bevelEnabled: bevel > 0.001,
        bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, steps: 1 });
      g.translate(0, -H / 2, -(W - bevel * 2) / 2 + bevel);
      break;
    }
    case 'extrusion': {
      const outline = new T.Shape((p.profile ?? []).map(([x, z]) => new T.Vector2(x, -z)));
      const h = p.size?.[1] ?? 1;
      g = new T.ExtrudeGeometry(outline, { depth: h, bevelEnabled: false, steps: 1 });
      g.rotateX(-Math.PI / 2);
      g.translate(0, -h / 2, 0);
      break;
    }
    case 'fin': {
      const outline = new T.Shape((p.profile ?? []).map(([x, y]) => new T.Vector2(x, y)));
      const depth = p.size?.[2] ?? 0.02;
      const bevel = Math.min(p.bevel ?? 0, depth / 3);
      g = new T.ExtrudeGeometry(outline, { depth: depth - bevel * 2, bevelEnabled: bevel > 0,
        bevelSize: bevel, bevelOffset: -bevel, bevelThickness: bevel, bevelSegments: 1, steps: 1 });
      g.translate(0, 0, -depth / 2 + bevel);
      break;
    }
    case 'lathe': {
      const pts = (p.profile ?? [[0.3, 0], [0.3, 1]]).map(([x, y]) => new T.Vector2(x, y));
      g = new T.LatheGeometry(pts, /^(stage|engine|interstage)-\d+$|^nose$/.test(p.name ?? '') ? 80 : 48); break;
    }
    case 'loft': {
      // elliptical rings stitched bottom→top — hulls, fuselages, torsos.
      // sections: [y, w, d, x?, z?] — x/z shift the ring center for bends.
      const secs = p.sections && p.sections.length >= 2 ? p.sections : [[0, 0.4, 0.4], [1, 0.4, 0.4]];
      const N = 24, verts: number[] = [], idx: number[] = [];
      for (const s of secs) {
        const [y, w, d, x = 0, z = 0] = s;
        for (let i = 0; i < N; i++) {
          const t = (i / N) * Math.PI * 2;
          verts.push(x + (w / 2) * Math.cos(t), y, z + (d / 2) * Math.sin(t));
        }
      }
      for (let r = 0; r < secs.length - 1; r++)
        for (let i = 0; i < N; i++) {
          const a = r * N + i, b = r * N + ((i + 1) % N), c = (r + 1) * N + i, d2 = (r + 1) * N + ((i + 1) % N);
          idx.push(a, c, b, b, c, d2);
        }
      // end caps — fans to each ring's centroid
      for (const [ring, dir] of [[0, -1], [secs.length - 1, 1]] as const) {
        const cy = verts.length / 3;
        const s = secs[ring === 0 ? 0 : secs.length - 1];
        verts.push(s[3] ?? 0, s[0], s[4] ?? 0);
        for (let i = 0; i < N; i++) {
          const a = (ring === 0 ? 0 : ring * N) + i, b = (ring === 0 ? 0 : ring * N) + ((i + 1) % N);
          if (dir < 0) idx.push(cy, a, b); else idx.push(a, cy, b);
        }
      }
      g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(verts, 3));
      g.setIndex(idx); g.computeVertexNormals();
      break;
    }
    case 'tube': g = new T.TubeGeometry(new T.CatmullRomCurve3((p.path ?? [[0, 0, 0], [0, 1, 0]]).map((v) => new T.Vector3(...v))), 48, p.radius ?? 0.01, 12, false); break;
    case 'ring': {
      const r = p.radius ?? 0.3, h = (p.height ?? 0.1) / 2, wall = Math.min(p.bevel ?? r * 0.12, r * 0.8);
      g = new T.LatheGeometry([[r - wall, -h], [r, -h], [r, h], [r - wall, h], [r - wall, -h]].map(([x, y]) => new T.Vector2(x, y)), 64); break;
    }
    case 'cylinder': g = new T.CylinderGeometry(p.radius ?? 0.3, p.radius ?? 0.3, p.height ?? 0.6, 64); break;
    case 'sphere': g = new T.SphereGeometry(p.radius ?? 0.3, 48, 32); break;
    case 'capsule': g = new T.CapsuleGeometry(p.radius ?? 0.2, p.height ?? 1, 8, 24); break;
    case 'cone': g = new T.ConeGeometry(p.radius ?? 0.3, p.height ?? 0.6, 48); break;
    case 'plane': g = new T.PlaneGeometry(p.size?.[0] ?? 1, p.size?.[1] ?? 1); break;
    default: {
      const [bw, bh, bd] = p.size ?? [0.5, 0.5, 0.5];
      // soft edges — a manufactured object is never razor-sharp
      const r = p.bevel ?? Math.min(bw, bh, bd) * 0.1;
      g = r > 0.004 || (r > 0 && p.material?.texture === 'brushed')
        ? new T.RoundedBoxGeometry(bw, bh, bd, 3, r) : new T.BoxGeometry(bw, bh, bd);
    }
  }
  return g;
}

export function makeMesh(T: THREE, p: Part): InstanceType<THREE['Mesh']> {
  let g = geometryOf(T, p);
  // editable surface text — canonical label content drawn honestly
  // onto a canvas decal; the words are the object's, the pixels are ink
  if (p.text?.content) {
    const cw = 1024, ch = 256;
    const c = document.createElement('canvas'); c.width = cw; c.height = ch;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, cw, ch);
    // the part's material is the label paper — transparent ink only
    // when none is given
    if (p.material?.color) { ctx.fillStyle = p.material.color; ctx.fillRect(0, 0, cw, ch); }
    const family = p.text.font && /^[\w ,.'"-]{1,140}$/.test(p.text.font) ? p.text.font : 'system-ui, -apple-system, sans-serif';
    const weight = p.text.weight && /^\d00$/.test(p.text.weight) ? p.text.weight : ({ light: '300', regular: '400', medium: '500', bold: '700', heavy: '800', black: '900' } as Record<string, string>)[p.text.weight ?? ''] ?? '600';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = p.text.color && /^#[0-9a-f]{3,8}$|^[\w ]+$/.test(p.text.color) ? p.text.color : '#1c1a17';
    // fit the words to the card — wide-tracked luxury text shrinks
    // until it honestly fits instead of clipping
    let px = Math.floor(ch * 0.62);
    for (let i = 0; i < 8; i++) {
      ctx.font = `${p.text.italic ? 'italic ' : ''}${weight} ${px}px ${family}`;
      if ('letterSpacing' in ctx) (ctx as { letterSpacing?: string }).letterSpacing = `${(px * (p.text.spacing ?? 0)).toFixed(1)}px`;
      if (ctx.measureText(p.text.content).width <= cw * 0.9) break;
      px = Math.floor(px * 0.88);
    }
    const align = p.text.align ?? 'center';
    ctx.textAlign = align === 'left' ? 'left' : align === 'right' ? 'right' : 'center';
    ctx.fillText(p.text.content, align === 'left' ? cw * 0.04 : align === 'right' ? cw * 0.96 : cw / 2, ch / 2);
    const tex = new T.CanvasTexture(c);
    tex.anisotropy = 8;
    const decal = new T.Mesh(g, new T.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
    decal.name = p.name ?? 'label-decal';
    decal.renderOrder = 3;                  // ink rides over the surface it labels
    if (p.offset) decal.position.set(...p.offset);
    if (p.rotate) decal.rotation.set(...p.rotate);
    return decal;
  }
  // texture density follows the real span — one tile ≈ one meter, so a
  // 7 cm leg doesn't wear the bar's planks; tall parts run grain vertical
  const span = p.size ? Math.max(...p.size) : Math.max((p.radius ?? 0.5) * 2, p.height ?? 1);
  const tall = !!p.size && p.size[1] > Math.max(p.size[0], p.size[2]) * 1.4;
  const mesh = new T.Mesh(g, makeMaterial(T, p.material, Math.max(0.25, span), tall));
  mesh.name = p.name ?? '';                // part identity — lets a rebuild
                                           // morph "the same thing" instead
                                           // of flashing a new one
  mesh.castShadow = p.castShadow !== false;
  mesh.receiveShadow = true;
  // the fill draws first, the glass shell after — transparency sorts
  // by object center otherwise and the liquid can vanish behind itself
  if (/liquid|wine|coffee/.test(mesh.name)) mesh.renderOrder = 1;
  if (/^body$|flacon/.test(mesh.name) && (p.material.transmission ?? 0) > 0) mesh.renderOrder = 2;
  if (p.offset) mesh.position.set(...p.offset);
  if (p.rotate) mesh.rotation.set(...p.rotate);
  if (p.size && p.shape === 'sphere') mesh.scale.set(1, p.size[1] / p.size[0], p.size[2] / p.size[0]);
  else if (p.size && (p.shape === 'cylinder' || p.shape === 'ring')) mesh.scale.z = p.size[2] / p.size[0];
  return mesh;
}

// soft radial contact shadow — the cheap, honest version of AO: a dark
// gradient disc grounds the object where it meets the floor
let shadowTex: InstanceType<THREE['Texture']> | null = null;
function contactShadow(T: THREE, span: number): InstanceType<THREE['Mesh']> {
  if (!shadowTex) {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(64, 64, 10, 64, 64, 64);
    g.addColorStop(0, 'rgba(30,26,20,0.38)'); g.addColorStop(0.7, 'rgba(30,26,20,0.13)'); g.addColorStop(1, 'rgba(30,26,20,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
    shadowTex = new T.CanvasTexture(c);
  }
  // a disc, not a plane — the gradient can never show a square edge
  const m = new T.Mesh(new T.CircleGeometry(span / 2, 40),
    new T.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
  m.name = 'contact-shadow';
  m.rotation.x = -Math.PI / 2; m.position.y = 0.006; m.renderOrder = 1;
  m.castShadow = m.receiveShadow = false;
  return m;
}

// the product-photography cyclorama — a floor that curves seamlessly
// into a backdrop, so the object sits in limbo instead of on a table edge
function cycloramaGeometry(T: THREE, size = 44, knee = -4, radius = 8) {
  const geo = new T.PlaneGeometry(size, size, 4, 40);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    if (z < knee) {
      const ang = Math.min((knee - z) / radius, Math.PI / 2);
      pos.setZ(i, knee - Math.sin(ang) * radius);
      pos.setY(i, (1 - Math.cos(ang)) * radius);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

// a generated room shell (spaces.md S1) — walls are real boxes with
// thickness, segmented around doors and windows; the legacy sample
// room keeps its four planes and is only emitted on explicit request
type RoomSpec = NonNullable<SceneSpec['room']>;
function buildGeneratedRoom(T: THREE, r: RoomSpec, scene: InstanceType<THREE['Scene']>) {
  const mat = (m: MaterialSpec, rep?: number) => makeMaterial(T, m, rep);
  const W = r.width, D = r.depth, H = r.height, th = r.thickness ?? 0.15;
  const wallMat = mat(r.wallMaterial, 2);
  const trimMat = mat({ color: '#8a8178', roughness: 0.6 });
  const add = (w: number, h: number, d: number, x: number, y: number, z: number, m = wallMat, receive = true) => {
    const mesh = new T.Mesh(new T.BoxGeometry(w, h, d), m);
    mesh.position.set(x, y, z); mesh.receiveShadow = receive; mesh.castShadow = true;
    scene.add(mesh); return mesh;
  };
  // floor slab + ceiling slab
  const floor = add(W + th * 2, 0.1, D + th * 2, 0, -0.04, 0, mat(r.floorMaterial, 3));
  floor.castShadow = false;
  if (!r.openCeiling && r.ceiling !== 'vaulted')
    add(W + th * 2, 0.1, D + th * 2, 0, H + 0.04, 0, mat(r.ceilingMaterial ?? { ...r.wallMaterial, color: '#3a3530', texture: 'plaster' }));
  if (r.ceiling === 'beamed') {
    const n = Math.max(2, Math.round(W / 1.2));
    for (let i = 0; i < n; i++)
      add(0.14, 0.2, D, -W / 2 + (i + 0.5) * (W / n), H - 0.15, 0, trimMat, false);
  }
  // wall segments — each wall runs along its local u axis; openings
  // split it into left/right fills + sill + header
  const walls: { side: string; len: number; origin: [number, number]; dir: [number, number]; out: [number, number] }[] = [
    { side: 'north', len: W, origin: [-W / 2, -D / 2], dir: [1, 0], out: [0, -1] },
    { side: 'south', len: W, origin: [-W / 2, D / 2], dir: [1, 0], out: [0, 1] },
    { side: 'west', len: D, origin: [-W / 2, -D / 2], dir: [0, 1], out: [-1, 0] },
    { side: 'east', len: D, origin: [W / 2, -D / 2], dir: [0, 1], out: [1, 0] },
  ];
  for (const wl of walls) {
    const ops = (r.openings ?? []).filter((o) => o.wall === wl.side).sort((a, b) => a.center - b.center);
    const at = (u: number, y: number): [number, number, number] => [wl.origin[0] + wl.dir[0] * u + wl.out[0] * th / 2, y, wl.origin[1] + wl.dir[1] * u + wl.out[1] * th / 2];
    const box = (u0: number, u1: number, y0: number, y1: number, m = wallMat) => {
      if (u1 - u0 < 0.01 || y1 - y0 < 0.01) return;
      const [cx, cy, cz] = at((u0 + u1) / 2, (y0 + y1) / 2);
      const along = wl.dir[0] !== 0;
      add(along ? u1 - u0 : th, y1 - y0, along ? th : u1 - u0, cx, cy, cz, m);
    };
    let u = 0;
    for (const o of ops) {
      const o0 = o.center - o.width / 2, o1 = o.center + o.width / 2;
      box(u, o0, 0, H);                                    // fill before the opening
      box(o0, o1, o.sill + o.height, H);                   // header
      if (o.sill > 0.01) box(o0, o1, 0, o.sill);           // sill fill
      // glazing + frame + leaf
      if (o.glazed) {
        const [cx, cy, cz] = at(o.center, o.sill + o.height / 2);
        const along = wl.dir[0] !== 0;
        const pane = new T.Mesh(new T.BoxGeometry(along ? o.width : 0.02, o.height, along ? 0.02 : o.width),
          mat({ color: '#cfd8dc', transmission: 0.6, opacity: 0.3, roughness: 0.08 }));
        pane.position.set(cx, cy, cz); scene.add(pane);
        add(along ? o.width : 0.06, 0.05, along ? 0.06 : o.width, ...at(o.center, o.sill + 0.025), trimMat, false);
        add(along ? 0.05 : 0.06, o.height, along ? 0.06 : o.width, ...at(o0 + 0.025, o.sill + o.height / 2), trimMat, false);
        add(along ? 0.05 : 0.06, o.height, along ? 0.06 : o.width, ...at(o1 - 0.025, o.sill + o.height / 2), trimMat, false);
        add(along ? o.width : 0.06, 0.05, along ? 0.06 : o.width, ...at(o.center, o.sill + o.height - 0.025), trimMat, false);
      } else if (o.kind === 'door') {
        // the door leaf stands ajar — real clearance reads as a door
        const along = wl.dir[0] !== 0;
        const [hx, , hz] = at(o0 + 0.02, 0);
        const leaf = new T.Mesh(new T.BoxGeometry(along ? o.width - 0.06 : 0.04, o.height - 0.04, along ? 0.04 : o.width - 0.06),
          mat({ color: '#6b563d', roughness: 0.6, texture: 'wood' }));
        leaf.geometry.translate((along ? 1 : 0) * (o.width - 0.06) / 2, 0, (along ? 0 : 1) * (o.width - 0.06) / 2);
        leaf.position.set(hx, o.height / 2 - 0.02, hz);
        leaf.rotation.y = (wl.out[0] !== 0 ? Math.PI / 2 : 0) + 1.25;
        leaf.castShadow = true; scene.add(leaf);
        // jamb
        add(along ? 0.05 : 0.08, o.height, along ? 0.08 : 0.05, ...at(o0 + 0.025, o.height / 2), trimMat, false);
        add(along ? 0.05 : 0.08, o.height, along ? 0.08 : 0.05, ...at(o1 - 0.025, o.height / 2), trimMat, false);
      }
      u = o1;
    }
    box(u, wl.len, 0, H);                                  // fill after the last opening
  }
  // baseboards on solid walls
  const baseMat = mat({ color: '#9a8f7f', roughness: 0.7 });
  add(W, 0.1, 0.02, 0, 0.05, -D / 2 + 0.011, baseMat, false);
  add(0.02, 0.1, D, -W / 2 + 0.011, 0.05, 0, baseMat, false);
  add(0.02, 0.1, D, W / 2 - 0.011, 0.05, 0, baseMat, false);

  // ══ S4 — building interior: partitions, upper slabs, rails ═════
  // partition walls — the shell's own door-gap segmentation on a
  // thinner interior wall spanning only its storey's [y0, y1]
  const pth = 0.09;
  for (const p of r.partitions ?? []) {
    const y0 = p.y0 ?? 0, y1 = p.y1 ?? H;
    if (y1 - y0 < 0.3) continue;
    const alongZ = p.axis === 'x';                 // wall line x=at → runs along z
    const seg = (u0: number, u1: number, vy0: number, vy1: number, m = wallMat) => {
      if (u1 - u0 < 0.01 || vy1 - vy0 < 0.01) return;
      const cu = (u0 + u1) / 2, cy = (vy0 + vy1) / 2;
      add(alongZ ? pth : u1 - u0, vy1 - vy0, alongZ ? u1 - u0 : pth, alongZ ? p.at : cu, cy, alongZ ? cu : p.at, m);
    };
    let u = p.from;
    for (const o of [...p.openings].sort((a, b) => a.center - b.center)) {
      const o0 = o.center - o.width / 2, o1 = o.center + o.width / 2;
      seg(u, o0, y0, y1);
      seg(o0, o1, y0 + o.height, y1);
      // the leaf stands ajar — same honest read as the shell's doors
      const leaf = new T.Mesh(new T.BoxGeometry(alongZ ? 0.04 : o.width - 0.06, o.height - 0.04, alongZ ? o.width - 0.06 : 0.04),
        mat({ color: '#6b563d', roughness: 0.6, texture: 'wood' }));
      leaf.geometry.translate(alongZ ? 0 : (o.width - 0.06) / 2, 0, alongZ ? (o.width - 0.06) / 2 : 0);
      leaf.position.set(alongZ ? p.at : o0 + 0.02, y0 + o.height / 2 - 0.02, alongZ ? o0 + 0.02 : p.at);
      leaf.rotation.y = 1.25; leaf.castShadow = true; scene.add(leaf);
      u = Math.max(u, o1);
    }
    seg(u, p.to, y0, y1);
  }
  // upper slabs — a mezzanine shelf or a full storey deck
  for (const f of r.floors ?? []) {
    const slab = add(f.x1 - f.x0, 0.18, f.z1 - f.z0, (f.x0 + f.x1) / 2, f.y - 0.09, (f.z0 + f.z1) / 2, mat(r.floorMaterial, 2));
    slab.castShadow = true;
  }
  // railings on exposed slab edges — the same edges walk.ts collides
  for (const e of openSlabEdges(r)) {
    const len = e.t - e.f, alongX = e.axis === 'z';   // edge fixed at z → runs along x
    add(alongX ? len : 0.05, 0.06, alongX ? 0.05 : len,
      alongX ? (e.f + e.t) / 2 : e.at, e.y + 0.98, alongX ? e.at : (e.f + e.t) / 2, trimMat, false);
    const n = Math.max(1, Math.round(len / 0.9));
    for (let i = 0; i <= n; i++) {
      const u = e.f + (i / n) * len;
      add(0.04, 0.95, 0.04, alongX ? u : e.at, e.y + 0.48, alongX ? e.at : u, trimMat, false);
    }
  }
  // outdoor attachments — the patio's floor, floored but unwalled
  for (const o of r.outdoorRects ?? []) {
    const pad = add(o.x1 - o.x0, 0.09, o.z1 - o.z0, (o.x0 + o.x1) / 2, -0.02, (o.z0 + o.z1) / 2,
      mat({ color: '#8d8478', roughness: 0.9, texture: 'grain' }));
    pad.castShadow = false;
  }
  // S5 — annexes: a grafted room outside the envelope gets its own
  // floor + roof + three walls; the shell's wall is its fourth (the
  // door through it lives in r.openings, drawn by the envelope pass)
  const annexFacing: Record<string, string> = { north: 'south', south: 'north', east: 'west', west: 'east' };
  for (const a of r.annexes ?? []) {
    const aH = a.height || H;
    const acx = (a.rect.x0 + a.rect.x1) / 2, acz = (a.rect.z0 + a.rect.z1) / 2;
    const afloor = add(a.rect.x1 - a.rect.x0, 0.1, a.rect.z1 - a.rect.z0, acx, -0.04, acz, mat(r.floorMaterial, 3));
    afloor.castShadow = false;
    if (!r.openCeiling)
      add(a.rect.x1 - a.rect.x0 + th * 2, 0.1, a.rect.z1 - a.rect.z0 + th * 2, acx, aH + 0.04, acz, mat(r.ceilingMaterial ?? r.wallMaterial));
    const skip = annexFacing[a.side] ?? 'south';
    const awl: { side: string; len: number; origin: [number, number]; dir: [number, number]; out: [number, number] }[] = [
      { side: 'north', len: a.rect.x1 - a.rect.x0, origin: [a.rect.x0, a.rect.z0], dir: [1, 0], out: [0, -1] },
      { side: 'south', len: a.rect.x1 - a.rect.x0, origin: [a.rect.x0, a.rect.z1], dir: [1, 0], out: [0, 1] },
      { side: 'west', len: a.rect.z1 - a.rect.z0, origin: [a.rect.x0, a.rect.z0], dir: [0, 1], out: [-1, 0] },
      { side: 'east', len: a.rect.z1 - a.rect.z0, origin: [a.rect.x1, a.rect.z0], dir: [0, 1], out: [1, 0] },
    ];
    for (const wl of awl) {
      if (wl.side === skip) continue;
      const ops = (a.openings ?? []).filter((o) => o.wall === wl.side).sort((x, y) => x.center - y.center);
      const at = (u: number, y: number): [number, number, number] => [wl.origin[0] + wl.dir[0] * u + wl.out[0] * th / 2, y, wl.origin[1] + wl.dir[1] * u + wl.out[1] * th / 2];
      const along = wl.dir[0] !== 0;
      const box = (u0: number, u1: number, y0: number, y1: number) => {
        if (u1 - u0 < 0.01 || y1 - y0 < 0.01) return;
        const [cx, cy, cz] = at((u0 + u1) / 2, (y0 + y1) / 2);
        add(along ? u1 - u0 : th, y1 - y0, along ? th : u1 - u0, cx, cy, cz);
      };
      let u = 0;
      for (const o of ops) {
        const o0 = o.center - o.width / 2, o1 = o.center + o.width / 2;
        box(u, o0, 0, aH);
        box(o0, o1, o.sill + o.height, aH);
        if (o.sill > 0.01) box(o0, o1, 0, o.sill);
        if (o.glazed) {
          const [cx, cy, cz] = at(o.center, o.sill + o.height / 2);
          const pane = new T.Mesh(new T.BoxGeometry(along ? o.width : 0.02, o.height, along ? 0.02 : o.width),
            mat({ color: '#cfd8dc', transmission: 0.6, opacity: 0.3, roughness: 0.08 }));
          pane.position.set(cx, cy, cz); scene.add(pane);
          add(along ? o.width : 0.06, 0.05, along ? 0.06 : o.width, ...at(o.center, o.sill + 0.025), trimMat, false);
        }
        u = o1;
      }
      box(u, wl.len, 0, aH);
    }
  }
  // exterior massing — a pitched roof reads alpine/residential; the
  // interior flat ceiling stays, the ridge shows from outside. The
  // aerial dollhouse (openCeiling) lifts the roof with the ceiling —
  // that shot's whole job is exposing the plan.
  if (r.roof === 'pitched' && !r.openCeiling) {
    const ridgeX = W >= D;                            // ridge runs the long axis
    const rise = Math.min(2.6, (ridgeX ? D : W) * 0.38);
    const half = (ridgeX ? D : W) / 2 + th;           // half-span out over the eaves
    const slope = Math.hypot(half, rise);
    const ang = Math.atan2(rise, half);
    const roofMat = mat({ color: '#4a4038', roughness: 0.85, texture: 'wood' });
    for (const s of [-1, 1]) {
      const pan = new T.Mesh(new T.BoxGeometry(ridgeX ? W + 2 * th : slope, 0.12, ridgeX ? slope : D + 2 * th), roofMat);
      if (ridgeX) { pan.position.set(0, H + rise / 2, s * half / 2); pan.rotation.x = s * ang; }
      else { pan.position.set(s * half / 2, H + rise / 2, 0); pan.rotation.z = -s * ang; }
      pan.castShadow = pan.receiveShadow = true; scene.add(pan);
    }
    // gable ends — triangles closing the ridge's two ends
    const span = (ridgeX ? D : W) + 2 * th;
    const tri = new T.Shape();
    tri.moveTo(-span / 2, 0); tri.lineTo(span / 2, 0); tri.lineTo(0, rise); tri.closePath();
    const gGeo = new T.ExtrudeGeometry(tri, { depth: th, bevelEnabled: false });
    for (const s of [-1, 1]) {
      const g = new T.Mesh(gGeo, wallMat);
      if (ridgeX) { g.rotation.y = Math.PI / 2; g.position.set(s * W / 2 - th / 2, H, 0); }
      else g.position.set(0, H, s * D / 2 - th / 2);
      g.castShadow = true; scene.add(g);
    }
  }
}

// grounding/context — the environment around the subject
function buildGround(T: THREE, ground: Ground, spec: SceneSpec, scene: InstanceType<THREE['Scene']>) {
  const mat = (m: MaterialSpec, rep?: number) => makeMaterial(T, m, rep);
  if (ground === 'room' && spec.room) {
    const r = spec.room;
    if (r.openings) { buildGeneratedRoom(T, r, scene); return; }
    const floor = new T.Mesh(new T.PlaneGeometry(r.width, r.depth), mat(r.floorMaterial, 3));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
    const wallGeo = new T.PlaneGeometry(r.width, r.height);
    const back = new T.Mesh(wallGeo, mat(r.wallMaterial, 2));
    back.position.set(0, r.height / 2, -r.depth / 2); back.receiveShadow = true; scene.add(back);
    const side = new T.Mesh(new T.PlaneGeometry(r.depth, r.height), mat(r.wallMaterial, 2));
    side.rotation.y = Math.PI / 2; side.position.set(-r.width / 2, r.height / 2, 0); side.receiveShadow = true; scene.add(side);
    const side2 = side.clone(); side2.rotation.y = -Math.PI / 2; side2.position.x = r.width / 2; scene.add(side2);
    const ceil = new T.Mesh(new T.PlaneGeometry(r.width, r.depth), mat({ ...r.wallMaterial, color: '#3a3530', texture: 'plaster' }));
    ceil.rotation.x = Math.PI / 2; ceil.position.y = r.height; scene.add(ceil);
    // baseboard — the small architectural line that makes a wall read
    // as a wall instead of an infinite plane
    const baseMat = mat({ color: '#9a8f7f', roughness: 0.7 });
    const base = new T.Mesh(new T.BoxGeometry(r.width, 0.14, 0.03), baseMat);
    base.position.set(0, 0.07, -r.depth / 2 + 0.02); scene.add(base);
    for (const sx of [-1, 1]) {
      const sb = new T.Mesh(new T.BoxGeometry(0.03, 0.14, r.depth), baseMat);
      sb.position.set(sx * (r.width / 2 - 0.02), 0.07, 0); scene.add(sb);
    }
    return;
  }
  if (ground === 'shelf') {
    // a retail shelf — the hero sits on the front plank; behind it a
    // gondola bay: uprights, decks with price rails, and mixed stock.
    // rows sit on the far side of the camera ("turn it around" still
    // sees product)
    const dir = spec.camera.position[2] >= 0 ? 1 : -1;
    const wood = mat({ color: '#8d8478', roughness: 0.7 });
    const rail = mat({ color: '#3f3d3a', roughness: 0.5, metalness: 0.4 });
    const frontPlank = new T.Mesh(new T.RoundedBoxGeometry(8, 0.07, 1.1, 2, 0.02), wood);
    frontPlank.position.set(0, -0.035, 0); frontPlank.receiveShadow = true; scene.add(frontPlank);
    // gondola uprights — the frame that keeps the decks honest
    for (const sx of [-3.6, 3.6]) {
      const post = new T.Mesh(new T.BoxGeometry(0.12, 3.4, 0.9), rail);
      post.position.set(sx, 1.35, -2.1 * dir); post.castShadow = true; scene.add(post);
    }
    // stock varies — cans, jars, cartons, small bottles — a real shelf
    // is never one SKU repeated. muted colors keep the hero dominant.
    const palette = ['#4c4c48', '#5d5248', '#42504e', '#54444a', '#4e4a42', '#3f4a44'];
    const miniBottle: [number, number][] = [[0.02, 0], [0.1, 0.01], [0.11, 0.04], [0.11, 0.22], [0.07, 0.29], [0.045, 0.36], [0.042, 0.4], [0.05, 0.41]];
    let si = 0;
    const stock = (i: number, j: number, py: number): InstanceType<THREE['Mesh']> => {
      const kind = (Math.abs(j * 7 + i * 3)) % 4;
      const color = palette[(si++) % palette.length];
      let m: InstanceType<THREE['Mesh']>;
      if (kind === 0) {           // carton
        m = new T.Mesh(new T.RoundedBoxGeometry(0.3, 0.4, 0.28, 2, 0.02), mat({ color, roughness: 0.75 }));
        m.position.set(j * 0.56, py + 0.2, (-2.1 + (Math.abs(j) % 2) * 0.07) * dir);
      } else if (kind === 1) {    // can
        m = new T.Mesh(new T.CylinderGeometry(0.13, 0.13, 0.3, 24), mat({ color, roughness: 0.4, metalness: 0.5 }));
        m.position.set(j * 0.5, py + 0.15, (-2.1 + (Math.abs(j) % 3) * 0.08) * dir);
      } else if (kind === 2) {    // small bottle
        const pts = miniBottle.map(([x, y]) => new T.Vector2(x, y));
        m = new T.Mesh(new T.LatheGeometry(pts, 24), mat({ color, roughness: 0.3, transmission: 0.35, opacity: 0.7 }));
        m.position.set(j * 0.52, py, (-2.1 + (Math.abs(j) % 2) * 0.09) * dir);
      } else {                    // tall carton
        m = new T.Mesh(new T.RoundedBoxGeometry(0.26, 0.52, 0.24, 2, 0.02), mat({ color, roughness: 0.7 }));
        m.position.set(j * 0.5, py + 0.26, (-2.1 + (Math.abs(j) % 3) * 0.06) * dir);
      }
      m.castShadow = true;
      return m;
    };
    for (let i = 0; i < 4; i++) {
      const py = 0.5 + i * 0.7;
      const plank = new T.Mesh(new T.RoundedBoxGeometry(7.6, 0.06, 0.8, 2, 0.02), wood);
      plank.position.set(0, py, -2.1 * dir); plank.receiveShadow = true; scene.add(plank);
      const lip = new T.Mesh(new T.BoxGeometry(7.6, 0.05, 0.03), rail);
      lip.position.set(0, py + 0.05, (-2.1 + 0.42) * dir); scene.add(lip);
      for (let j = -6; j <= 6; j++) {
        if (i === 0 && Math.abs(j) <= 1) continue; // breathing room behind the hero
        scene.add(stock(i, j, py + 0.03));
      }
    }
    // back panel closes the aisle so nothing reads as floating
    const back = new T.Mesh(new T.PlaneGeometry(16, 4.5), mat({ color: '#b8b0a2', roughness: 0.9 }));
    back.position.set(0, 1.6, -2.62 * dir);
    if (dir < 0) back.rotation.y = Math.PI;
    back.receiveShadow = true; scene.add(back);
    const floor = new T.Mesh(new T.PlaneGeometry(26, 16), mat({ color: '#b5ada0', roughness: 0.9 }));
    floor.rotation.x = -Math.PI / 2; floor.position.z = dir; floor.receiveShadow = true; scene.add(floor);
    return;
  }
  if (ground === 'counter' || ground === 'marble') {
    // a real counter — a slab with a softened edge carried to the floor
    // by waterfall panels, in a room that recedes behind it. the wall
    // always stands opposite the camera so "turn it around" never
    // puts the viewer behind the backdrop
    const dir = spec.camera.position[2] >= 0 ? 1 : -1;
    const topMat = ground === 'marble'
      ? { color: '#e9e4dc', roughness: 0.24, metalness: 0, texture: 'marble' as const }
      : { color: '#5a4a3a', roughness: 0.6, texture: 'wood' as const };
    const slab = new T.Mesh(new T.RoundedBoxGeometry(6, 0.12, 2.6, 3, 0.04), mat(topMat, 2));
    slab.position.y = -0.06; slab.receiveShadow = true; slab.castShadow = false; scene.add(slab);
    for (const sx of [-2.8, 2.8]) {
      const panel = new T.Mesh(new T.BoxGeometry(0.14, 1.1, 2.4), mat(topMat, 2));
      panel.position.set(sx, -0.67, 0); panel.receiveShadow = true; scene.add(panel);
    }
    const floor = new T.Mesh(new T.PlaneGeometry(30, 18), mat({ color: '#b5ada0', roughness: 0.9, texture: 'wood' }, 4));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -1.22; floor.receiveShadow = true; scene.add(floor);
    const wall = new T.Mesh(new T.PlaneGeometry(24, 6), mat({ color: '#d9d2c6', roughness: 0.9, texture: 'plaster' }, 3));
    wall.position.set(0, 1.4, -4.2 * dir);
    if (dir < 0) wall.rotation.y = Math.PI;
    wall.receiveShadow = true; scene.add(wall);
    // a quiet backsplash ledge rising from the slab's back edge —
    // the little return real counters have
    const lip = new T.Mesh(new T.RoundedBoxGeometry(5, 0.24, 0.08, 2, 0.02), mat(topMat, 2));
    lip.position.set(0, 0.12, -1.26 * dir); lip.receiveShadow = true; scene.add(lip);
  } else if (ground === 'wood') {
    // a desk or table — the hero sits on a wood top in a furnished
    // vignette: warm wall behind, floor below, legs to the ground
    const dir = spec.camera.position[2] >= 0 ? 1 : -1;
    const woodMat = mat({ color: '#6b4f36', roughness: 0.5, texture: 'wood' }, 2);
    const top = new T.Mesh(new T.RoundedBoxGeometry(5, 0.09, 2.4, 3, 0.03), woodMat);
    top.position.y = -0.045; top.receiveShadow = true; scene.add(top);
    for (const sx of [-2.2, 2.2]) for (const sz of [-0.95, 0.95]) {
      const leg = new T.Mesh(new T.CylinderGeometry(0.05, 0.04, 1.16, 16), woodMat);
      leg.position.set(sx, -0.62, sz); leg.castShadow = true; scene.add(leg);
    }
    const floor = new T.Mesh(new T.PlaneGeometry(30, 18), mat({ color: '#8f8274', roughness: 0.85, texture: 'wood' }, 4));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -1.2; floor.receiveShadow = true; scene.add(floor);
    const wall = new T.Mesh(new T.PlaneGeometry(24, 6), mat({ color: '#c9bfae', roughness: 0.9, texture: 'plaster' }, 3));
    wall.position.set(0, 1.4, -4.2 * dir);
    if (dir < 0) wall.rotation.y = Math.PI;
    wall.receiveShadow = true; scene.add(wall);
  } else if (ground === 'lab') {
    const floor = new T.Mesh(cycloramaGeometry(T), mat({ color: '#151c24', roughness: 0.82, metalness: 0 }));
    floor.receiveShadow = true; scene.add(floor);
    for (const r of [0.46, 0.62]) {
      const ring = new T.Mesh(new T.RingGeometry(r, r + 0.0015, 96), mat({ color: '#303c48', roughness: 0.9 }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.002; ring.receiveShadow = true; scene.add(ring);
    }
  } else if (ground === 'street') {
    const floor = new T.Mesh(new T.PlaneGeometry(30, 30), mat({ color: '#8f8b84', roughness: 0.9 }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  } else if (ground === 'pad') {
    // a launch pad — concrete apron with a scorch-darkened center
    // circle, a service mast off to the side, distant flat horizon.
    const apron = new T.Mesh(new T.CylinderGeometry(7.5, 7.5, 0.08, 48), mat({ color: '#a9a49a', roughness: 0.9 }));
    apron.position.y = -0.04; apron.receiveShadow = true; scene.add(apron);
    const mark = new T.Mesh(new T.CircleGeometry(2.2, 40), mat({ color: '#7c766c', roughness: 0.95 }));
    mark.rotation.x = -Math.PI / 2; mark.position.y = 0.005; mark.receiveShadow = true; scene.add(mark);
    const dirt = new T.Mesh(new T.PlaneGeometry(60, 60), mat({ color: '#8f927f', roughness: 1 }));
    dirt.rotation.x = -Math.PI / 2; dirt.position.y = -0.09; dirt.receiveShadow = true; scene.add(dirt);
    // service/lightning mast — a slender tower with cross-braces
    // and a small crane arm, the silhouette a pad needs
    const mastMat = mat({ color: '#5f6668', roughness: 0.55, metalness: 0.6 });
    const mast = new T.Mesh(new T.BoxGeometry(0.22, 4.4, 0.22), mastMat);
    mast.position.set(-2.9, 2.2, -1.8); mast.castShadow = true; scene.add(mast);
    for (let i = 0; i < 5; i++) {
      const brace = new T.Mesh(new T.BoxGeometry(0.5, 0.05, 0.05), mastMat);
      brace.position.set(-2.9, 0.6 + i * 0.8, -1.8); brace.rotation.z = i % 2 ? 0.5 : -0.5; scene.add(brace);
    }
    const arm = new T.Mesh(new T.BoxGeometry(1.5, 0.08, 0.08), mastMat);
    arm.position.set(-2.3, 4.1, -1.8); arm.castShadow = true; scene.add(arm);
    // distant horizon band — flat coastal plain haze
    const horizon = new T.Mesh(new T.PlaneGeometry(80, 8), mat({ color: '#b9c4c2', roughness: 1 }));
    horizon.position.set(0, 2.6, -26); scene.add(horizon);
  } else if (ground === 'void') {
    // space — no floor, a deterministic starfield, nothing to land on
    const rng = (() => { let s = 1337; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
    const pos = new Float32Array(420 * 3);
    for (let i = 0; i < 420; i++) {
      const r = 18 + rng() * 20, th = rng() * Math.PI * 2, ph = Math.acos(2 * rng() - 1);
      pos[i * 3] = r * Math.sin(ph) * Math.cos(th);
      pos[i * 3 + 1] = Math.abs(r * Math.cos(ph)) * 0.7 - 0.4;
      pos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    const stars = new T.Points(geo, new T.PointsMaterial({ color: 0xdde4f0, size: 0.06, sizeAttenuation: true }));
    scene.add(stars);
    const below = new T.Mesh(new T.PlaneGeometry(80, 80), mat({ color: '#0a0d16', roughness: 1 }));
    below.rotation.x = -Math.PI / 2; below.position.y = -3; scene.add(below);
  } else if (ground === 'desert') {
    const sand = new T.Mesh(new T.PlaneGeometry(80, 80), mat({ color: '#d9b87c', roughness: 1 }));
    sand.rotation.x = -Math.PI / 2; sand.position.y = -0.05; sand.receiveShadow = true; scene.add(sand);
    for (const [x, z, s] of [[-9, -12, 5.5], [7, -16, 7], [14, -9, 4]] as const) {
      const dune = new T.Mesh(new T.SphereGeometry(s, 24, 12), mat({ color: '#cfa96c', roughness: 1 }));
      dune.scale.y = 0.14; dune.position.set(x, -0.05, z); scene.add(dune);
    }
  } else if (ground === 'ocean') {
    const sea = new T.Mesh(new T.PlaneGeometry(90, 90), mat({ color: '#2e5d72', roughness: 0.55, metalness: 0.1 }));
    sea.rotation.x = -Math.PI / 2; sea.position.y = -0.35; sea.receiveShadow = true; scene.add(sea);
    const horizon = new T.Mesh(new T.PlaneGeometry(90, 6), mat({ color: '#a8bfca', roughness: 1 }));
    horizon.position.set(0, 2.4, -30); scene.add(horizon);
  } else if (ground === 'meadow') {
    const grass = new T.Mesh(new T.PlaneGeometry(70, 70), mat({ color: '#7d9a6a', roughness: 1 }));
    grass.rotation.x = -Math.PI / 2; grass.position.y = -0.02; grass.receiveShadow = true; scene.add(grass);
    for (const [x, z, s] of [[-6, -8, 0.5], [5, -11, 0.7], [9, -5, 0.4]] as const) {
      const rock = new T.Mesh(new T.SphereGeometry(s, 14, 10), mat({ color: '#8d8d84', roughness: 0.9 }));
      rock.scale.y = 0.6; rock.position.set(x, s * 0.35, z); rock.castShadow = true; scene.add(rock);
    }
  } else {
    // studio sweep — seamless cyclorama, a touch darker than the subject
    // so pale objects keep their silhouette
    const floor = new T.Mesh(cycloramaGeometry(T), mat({ color: '#c5beb0', roughness: 0.85, texture: 'plaster' }, 3));
    floor.receiveShadow = true; scene.add(floor);
  }
}

function applyLights(T: THREE, spec: SceneSpec, scene: InstanceType<THREE['Scene']>) {
  const amb = new T.AmbientLight(new T.Color('#ffffff'), spec.ambient * 0.55);
  amb.name = 'lt:ambient'; scene.add(amb);
  let i = 0;
  for (const l of spec.lights) {
    const name = `lt:${i++}:${l.kind}`;
    if (l.kind === 'ambient') {
      const h = new T.HemisphereLight(new T.Color(l.color), new T.Color('#565048'), l.intensity);
      h.name = name; scene.add(h);
    } else if (l.kind === 'point') {
      const p = new T.PointLight(new T.Color(l.color), l.intensity * 6, 14, 1.6);
      if (l.position) p.position.set(...l.position); p.castShadow = false; p.name = name;
      if (l.fixture) p.userData.fixture = true;
      scene.add(p);
    } else {
      const d = new T.DirectionalLight(new T.Color(l.color), l.intensity);
      if (l.position) d.position.set(...l.position);
      if (spec.framing) {
        const { center, radius } = spec.framing;
        d.position.multiplyScalar(Math.max(0.2, radius)).add(new T.Vector3(...center));
        d.target.position.set(...center); scene.add(d.target);
      }
      if (l.kind === 'key') {
        d.castShadow = true;
        d.shadow.mapSize.set(2048, 2048);
        d.shadow.camera.near = 0.5; d.shadow.camera.far = 25;
        d.shadow.camera.left = -5; d.shadow.camera.right = 5;
        d.shadow.camera.top = 5; d.shadow.camera.bottom = -5;
        const lab = spec.ground === 'lab';
        if (lab) {
          d.shadow.camera.left = -2.5; d.shadow.camera.right = 2.5;
          d.shadow.camera.top = 3; d.shadow.camera.bottom = -2;
        }
        if (spec.framing) {
          const r = Math.max(0.1, spec.framing.radius) * 1.5;
          d.shadow.camera.near = 0.01;
          d.shadow.camera.far = Math.max(25, r * 20);
          d.shadow.camera.left = d.shadow.camera.bottom = -r;
          d.shadow.camera.right = d.shadow.camera.top = r;
        }
        const precision = lab || !!spec.framing;
        d.shadow.bias = precision ? -0.00008 : -0.0006;
        d.shadow.normalBias = precision ? 0.002 : 0.025;
        d.shadow.radius = precision ? 3 : 6;
      }
      d.name = name; scene.add(d);
    }
  }
}

// GLB/GLTF loading — real geometry lands on the entity's own node
async function loadGlb(_T: THREE, uri: string, offset?: [number, number, number]) {
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
  const gltf = await new GLTFLoader().loadAsync(uri);
  gltf.scene.traverse((o) => {
    const m = o as InstanceType<THREE['Mesh']>;
    if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; }
  });
  if (offset) gltf.scene.position.set(...offset);
  return gltf.scene;
}

// scene nodes → groups keyed by entity id; furniture and products get
// contact shadows, hanging fixtures carry real warm light
async function buildNodes(T: THREE, spec: SceneSpec, scene: InstanceType<THREE['Scene']>) {
  const groups = new Map<string, InstanceType<THREE['Group']>>();
  for (const n of spec.nodes) {
    const group = await nodeGroup(T, n, spec);
    scene.add(group);
    groups.set(n.id, group);
  }
  return groups;
}

/** one scene node → one Group. Exported so the world renderer can
    plant built objects (rocket, chair…) inside a generated world at
    a placed spot — same geometry, same materials, same identity. */
export async function nodeGroup(T: THREE, n: SceneSpec['nodes'][number], spec: SceneSpec): Promise<InstanceType<THREE['Group']>> {
  const group = new T.Group();
  group.name = n.id;               // entity id lives on the node
  for (const p of n.parts) {
    if (p.shape === 'glb' && p.uri) {
      try { group.add(await loadGlb(T, p.uri, p.offset)); } catch { /* asset failed — node stays honest */ }
    } else group.add(makeMesh(T, p));
  }
  const mounted = /pendant|window|sign|sconce|chandelier/.test(n.name);
  // every grounded node carries its own contact disc, sized to the real
  // footprint — but only when the geometry actually reaches a surface.
  // A node whose lowest point floats above the floor (a motorcycle frame
  // tube drawn at axle height, a hanging part) must not drag a dark
  // disc into mid-air; resting nodes ground where they were placed.
  if (!mounted && spec.ground !== 'void' && group.children.length) {
    const box = new T.Box3().setFromObject(group);
    const span = Math.max(box.max.x - box.min.x, box.max.z - box.min.z);
    const worldMinY = n.position[1] + box.min.y * n.scale * n.heightScale;
    if (Number.isFinite(span) && span > 0.01 && (n.resting || Math.abs(worldMinY) <= 0.015)) {
      const disc = contactShadow(T, span * 1.12);
      disc.position.set((box.max.x + box.min.x) / 2, box.min.y + 0.006, (box.max.z + box.min.z) / 2);
      group.add(disc);
    }
  }
  if (/pendant|lamp|sconce|chandelier/.test(n.name)) {
    const pl = new T.PointLight(new T.Color('#ffbe78'), 5, 5.5, 1.8);
    pl.position.set(0, 0.05, 0); pl.userData.fixture = true; group.add(pl);
  }
  group.position.set(...n.position);
  group.rotation.y = n.rotationY;
  group.scale.set(n.scale * n.widthScale, n.scale * n.heightScale, n.scale * (n.depthScale ?? 1));
  return group;
}

function applyAtmosphere(T: THREE, spec: SceneSpec, scene: InstanceType<THREE['Scene']>) {
  const night = spec.mood === 'night';
  const sky = spec.sky ?? (night ? '#141311' : spec.ground === 'room' ? '#7d7468' : '#cfc9be');
  const bg = spec.sky ?? (night ? '#161513' : spec.ground === 'room' ? '#8a8074' : '#d3ccc0');
  const span = Math.max(1, spec.framing?.radius ?? 1);
  scene.fog = spec.ground === 'void' ? null : new T.Fog(new T.Color(sky), 9 * span, 26 * span);
  scene.background = new T.Color(bg);
  // the room environment is the dominant illuminant — mood means
  // nothing unless it dims too ("make it nighttime" must read)
  scene.environmentIntensity =
    night ? 0.16 : spec.mood === 'golden' ? 0.75 : spec.mood === 'overcast' ? 0.7 : spec.ground === 'lab' ? 0.5 : spec.ground === 'studio' ? 0.45 : 1.0;
}

// full scene build — camera plus the entity-id → object map the
// component-ID pass needs to color pixels by entity
export async function buildAll(T: THREE, spec: SceneSpec, scene: InstanceType<THREE['Scene']>) {
  applyAtmosphere(T, spec, scene);
  const groups = await buildNodes(T, spec, scene);
  buildGround(T, spec.ground, spec, scene);
  applyLights(T, spec, scene);
  const cam = new T.PerspectiveCamera(spec.camera.fov, 16 / 9, 0.01, Math.max(60, (spec.framing?.radius ?? 1) * 30));
  cam.position.set(...spec.camera.position);
  cam.lookAt(...spec.camera.target);
  return { cam, groups };
}

export function baseRenderer(T: THREE, canvas: InstanceType<THREE['WebGLRenderer']>['domElement'] extends never ? never : HTMLCanvasElement, w: number, h: number, ratio = 1) {
  const r = new T.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, alpha: false });
  r.setSize(w, h, false);
  r.setPixelRatio(ratio);
  r.outputColorSpace = T.SRGBColorSpace;
  r.toneMapping = T.ACESFilmicToneMapping;
  r.toneMappingExposure = 1.05;
  r.shadowMap.enabled = true;
  r.shadowMap.type = T.PCFSoftShadowMap;
  return r;
}

export async function envOf(T: THREE, renderer: InstanceType<THREE['WebGLRenderer']>) {
  const { RoomEnvironment } = await import('three/examples/jsm/environments/RoomEnvironment.js');
  const pmrem = new T.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.06).texture;
  pmrem.dispose();
  return env;
}

// ── snapshot path: world → dataURL (history/provenance frames) ──
let snapRenderer: InstanceType<THREE['WebGLRenderer']> | null = null;
let snapEnv: InstanceType<THREE['Texture']> | null = null;

// GTAO modules load once — the snapshot path and the live view share
// the same vendored passes
let snapAo: { EffectComposer: any; RenderPass: any; GTAOPass: any; OutputPass: any } | null | undefined;
async function snapAoModules() {
  if (snapAo !== undefined) return snapAo;
  try {
    const [EffectComposer, RenderPass, GTAOPass, OutputPass] = await Promise.all([
      import('three/examples/jsm/postprocessing/EffectComposer.js'),
      import('three/examples/jsm/postprocessing/RenderPass.js'),
      import('three/examples/jsm/postprocessing/GTAOPass.js'),
      import('three/examples/jsm/postprocessing/OutputPass.js'),
    ]);
    snapAo = { EffectComposer: EffectComposer.EffectComposer, RenderPass: RenderPass.RenderPass, GTAOPass: GTAOPass.GTAOPass, OutputPass: OutputPass.OutputPass };
  } catch { snapAo = null; }
  return snapAo;
}

export async function renderSceneSnapshot(world: WorldState, width = 1600, height = 900,
  camera?: { position: [number, number, number]; target: [number, number, number]; fov?: number }): Promise<string | null> {
  try {
    const T = await three();
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    if (!snapRenderer) {
      snapRenderer = baseRenderer(T, canvas, width, height);
      snapEnv = await envOf(T, snapRenderer);
    } else snapRenderer.setSize(width, height, false);
    const spec = buildScene(world);
    // benchmark/QA seam — fixed cameras, same canonical scene
    if (camera) { spec.camera.position = camera.position; spec.camera.target = camera.target; if (camera.fov) spec.camera.fov = camera.fov; }
    const scene = new T.Scene();
    scene.environment = snapEnv;
    const { cam } = await buildAll(T, spec, scene);
    cam.aspect = width / height; cam.updateProjectionMatrix();
    // real ambient occlusion in the judged frame too — creases and
    // junctions the contact discs can't reach. Any AO failure falls
    // back to the plain render — the snapshot always lands.
    let aoComposer: { render: () => void; dispose: () => void } | null = null;
    const ao = await snapAoModules();
    if (ao) {
      try {
        const composer = new ao.EffectComposer(snapRenderer);
        composer.addPass(new ao.RenderPass(scene, cam));
        const gtao = new ao.GTAOPass(scene, cam, width, height);
        gtao.updateGtaoMaterial({ radius: 0.3, distanceExponent: 1.2, thickness: 1, samples: 16 });
        gtao.blendIntensity = 0.85;
        composer.addPass(gtao);
        composer.addPass(new ao.OutputPass());
        aoComposer = composer;
      } catch { aoComposer = null; }
    }
    if (aoComposer) { aoComposer.render(); aoComposer.dispose(); }
    else snapRenderer.render(scene, cam);
    const url = snapRenderer.domElement.toDataURL('image/jpeg', 0.88);
    scene.traverse((o) => { const m = o as InstanceType<THREE['Mesh']>; m.geometry?.dispose(); });
    return url;
  } catch { return null; } // no WebGL (node tests) — caller degrades honestly
}

/** QA seam — render an arbitrary triangle soup (accuracy-harness
    meshes are TriMesh, not canonical objects) through the same
    renderer so benchmark views are comparable. */
export async function renderMeshSnapshot(pos: number[], idx: number[],
  camera: { position: [number, number, number]; target: [number, number, number] },
  width = 800, height = 450): Promise<string | null> {
  try {
    const T = await three();
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    if (!snapRenderer) {
      snapRenderer = baseRenderer(T, canvas, width, height);
      snapEnv = await envOf(T, snapRenderer);
    } else snapRenderer.setSize(width, height, false);
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(new Float32Array(pos), 3));
    if (idx.length) g.setIndex(new T.BufferAttribute(new Uint32Array(idx), 1));
    g.computeVertexNormals();
    const scene = new T.Scene();
    scene.background = new T.Color('#e8e6e2');
    scene.environment = snapEnv;
    const m = new T.Mesh(g, new T.MeshStandardMaterial({ color: '#8a8f96', roughness: 0.55, metalness: 0.05 }));
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
    const l = new T.DirectionalLight('#ffffff', 2.2); l.position.set(4, 8, 5); scene.add(l);
    scene.add(new T.AmbientLight('#cfd6e4', 0.55));
    const cam = new T.PerspectiveCamera(38, width / height, 0.001, Math.max(100, camera.position[0] * 8, camera.position[2] * 8));
    cam.position.set(...camera.position);
    cam.lookAt(...camera.target);
    snapRenderer.render(scene, cam);
    const url = snapRenderer.domElement.toDataURL('image/jpeg', 0.88);
    g.dispose();
    return url;
  } catch { return null; }
}

// ── live view: the persistent thing you can orbit ────────────
export type DragKind = 'move' | 'scale' | 'rotate' | 'duplicate';
export interface DragBegin { kind: DragKind; id: string }
export interface DragDelta { dx: number; dz: number; factor: number; rad: number; droppedOn: string | null; dropFace: 'top' | 'side' | null }
export interface DragEnd { kind: DragKind; id: string; delta: [number, number, number]; factor: number; rad: number; droppedOn: string | null; dropFace: 'top' | 'side' | null; attachOffset?: [number, number, number] }
export interface DragMods { alt?: boolean; shift?: boolean }
export interface SpatialView {
  setWorld(w: WorldState): void;
  /** canvas coords in 0..1 → entity id of the hit node, or null */
  pick(nx: number, ny: number): string | null;
  /** apply a derived pose (trajectory playback) — lifts, hides
      separated stages, lights burning engines, rotates rigid
      assemblies. Null returns the assembled at-rest presentation.
      Never mutates the world. */
  setPose(p: Pose | null): void;
  /** the compare ghost — run B's pose replayed on translucent clones
      of the same entities at the same clock t. Presentation only. */
  setGhost(p: Pose | null): void;
  /** selection adornment — ring + scale handle on the picked entity */
  setSelected(id: string | null): void;
  /** pointer down → what did the hand catch? A drag previews on the
      live groups only — the commit is the caller's typed intent.
      alt → duplicate-drag; shift (or the ring) → rotate. */
  beginDrag(nx: number, ny: number, mods?: DragMods): DragBegin | null;
  /** live drag → the transient delta/factor/angle for the readout */
  dragTo(nx: number, ny: number): DragDelta | null;
  /** release → the final gesture for the caller to commit */
  endDrag(): DragEnd | null;
  /** aborted gesture — restores the base transform, commits nothing */
  cancelDrag(): void;
  /** swing the camera to the scene's authored shot */
  resetView(): void;
  /** swing the camera to frame one entity (current azimuth kept) */
  frameEntity(id: string): void;
  /** photo mode — converge the bounded path tracer on the live
      object scene (R1: real GI + soft shadows) when the renderer
      supports it, else the raster frame (R0). Same contract as
      WorldView.capturePhoto. Never mutates world state. */
  capturePhoto(): Promise<{ url: string; tier: string; samples: number } | null>;
  /** step inside a built room — first-person camera at eye height,
      WASD/arrows + drag-look (pointer lock when granted), collision
      against the shell walls and furnishing. View-only: entering
      writes no intents and commits nothing; `onExit` fires when the
      view itself ends the walk (Esc). False when there's no
      walkable shell. */
  enterWalkthrough(onExit?: () => void): boolean;
  /** back to the orbit stage — the camera returns to exactly where
      it was; still no state touched. */
  leaveWalkthrough(): void;
  walkthroughActive(): boolean;
  /** the live (derived) walk pose — for the HUD and for tests; never
      canonical state */
  walkthroughPose(): { position: [number, number, number]; yaw: number; pitch: number } | null;
  /** The Unveiling — a slow camera arc around the scene's framing
      bounds (presentation only; world untouched, same spherical
      machinery resetView uses). `onDone` fires when the sweep ends.
      False while a walkthrough owns the camera. */
  unveilArc(durationMs: number, onDone?: () => void): boolean;
  dispose(): void;
}

/** the fixture-light budget — nearest N fixtures to the live camera
    stay lit; the rest keep their emissive glow only. Exported so the
    gates can hold the walkthrough budget honest. */
export const MAX_FIXTURE_LIGHTS = 8;

export function createSpatialView(canvas: HTMLCanvasElement, world: WorldState): SpatialView {
  // a facade around the async init — callers get a working handle
  // immediately; the latest world always reaches the real view
  let inner: { setWorld(w: WorldState): void; dispose(): void } | null = null;
  let latest = world;
  let latestPose: Pose | null = null;
  let latestGhost: Pose | null = null;
  // gesture plumbing — bound once three.js is loaded; the facade
  // forwards to these so pointer events never race the async init
  let selected: string | null = null;
  let beginDrag: ((nx: number, ny: number, mods?: DragMods) => DragBegin | null) | null = null;
  let dragTo: ((nx: number, ny: number) => DragDelta | null) | null = null;
  let endDrag: (() => DragEnd | null) | null = null;
  let cancelDrag: (() => void) | null = null;
  // pick raycasts the actual scene against entity-id groups — the
  // facade is inert until init wires it
  let livePick: ((nx: number, ny: number) => string | null) | null = null;
  let resetView: (() => void) | null = null;
  let frameEntity: ((id: string) => void) | null = null;
  let photoFn: (() => Promise<{ url: string; tier: string; samples: number } | null>) | null = null;
  // first-person walkthrough — wired once three.js is up
  let walkEnter: ((onExit?: () => void) => boolean) | null = null;
  let walkLeave: (() => void) | null = null;
  let walkActive: (() => boolean) | null = null;
  let walkPose: (() => { position: [number, number, number]; yaw: number; pitch: number } | null) | null = null;
  let arcFn: ((dur: number, onDone?: () => void) => boolean) | null = null;
  void (async () => {
    const T = await three();
    const { OrbitControls } = await import('three/examples/jsm/controls/OrbitControls.js');
    const renderer = baseRenderer(T, canvas, canvas.clientWidth || 800, canvas.clientHeight || 450,
      Math.min(window.devicePixelRatio || 1, 2));
    const env = await envOf(T, renderer);
    let scene = new T.Scene(); scene.environment = env;
    let sceneSeq = 0;                      // last setWorld wins — see install guard below
    let spec = buildScene(latest);
    applyAtmosphere(T, spec, scene);
    let groups = await buildNodes(T, spec, scene);
    buildGround(T, spec.ground, spec, scene);
    applyLights(T, spec, scene);
    // fixture pool — a furnished building can carry dozens of point
    // lights (sconces + pendants per room), and every forward light
    // costs every fragment. Keep the nearest few to the live camera
    // lit each frame so a walkthrough stays fluid; the glow visuals
    // are emissive and survive the rest going dark.
    const MAX_FIXTURE = MAX_FIXTURE_LIGHTS;
    const _tmpV = new T.Vector3();
    let fixtureLights: InstanceType<THREE['Light']>[] = [];
    const collectFixtures = (root: InstanceType<THREE['Scene']>) => {
      fixtureLights = [];
      root.traverse((o) => {
        const l = o as InstanceType<THREE['Light']>;
        if (l.isLight && l.userData.fixture) fixtureLights.push(l);
      });
      for (const l of fixtureLights) l.visible = true;
    };
    collectFixtures(scene);

    // ── derived pose — trajectory playback lifts, separates, and
    // lights engines without rebuilding the scene. Reads the shared
    // clock's pose each frame so rebuild tweens can't fight it, and
    // restores every touched group when playback ends. Purely
    // presentational: no world writes, no hash inputs.
    let baseY = new Map<string, number>(spec.nodes.map((n) => [n.id, n.position[1]]));
    let basePos = new Map<string, [number, number, number]>(spec.nodes.map((n) => [n.id, [...n.position] as [number, number, number]]));
    let baseRotX = new Map<string, number>(spec.nodes.map((n) => [n.id, groups.get(n.id)?.rotation.x ?? 0]));
    let baseRotY = new Map<string, number>(spec.nodes.map((n) => [n.id, groups.get(n.id)?.rotation.y ?? 0]));
    let baseRotZ = new Map<string, number>(spec.nodes.map((n) => [n.id, groups.get(n.id)?.rotation.z ?? 0]));
    type Mat = InstanceType<THREE['MeshPhysicalMaterial']>;
    // exhaust plume — lazily built once per engine group, anchored at
    // the group's bounding-box bottom. Length follows pose.power (the
    // solver's thrust fraction); flicker is a deterministic function
    // of sim time so replay is frame-identical.
    const flameFor = (g: InstanceType<THREE['Group']>) => {
      let f = g.userData.flame as InstanceType<THREE['Group']> | undefined;
      if (f) return f;
      f = new T.Group();
      // cones hang apex-up: the flame group's origin sits at the
      // nozzle lip and the plume extends downward. scale.y stretches
      // it — power 1 reads as a full plume, not a glow.
      const outer = new T.Mesh(new T.ConeGeometry(0.2, 1.3, 14, 1, true),
        new T.MeshBasicMaterial({ color: 0xff7a20, transparent: true, opacity: 0.6, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }));
      outer.position.y = -0.65;
      const inner = new T.Mesh(new T.ConeGeometry(0.09, 0.8, 12, 1, true),
        new T.MeshBasicMaterial({ color: 0xfff2c4, transparent: true, opacity: 0.95, blending: T.AdditiveBlending, depthWrite: false }));
      inner.position.y = -0.4;
      const light = new T.PointLight(0xff9a3a, 0, 5);
      light.position.y = -0.6;
      outer.userData.isFlame = inner.userData.isFlame = true;
      f.add(outer, inner, light);
      const box = new T.Box3().setFromObject(g);
      f.position.y = Number.isFinite(box.min.y) ? g.worldToLocal(new T.Vector3(g.position.x, box.min.y, g.position.z)).y : -0.1;
      g.add(f);
      g.userData.flame = f;
      return f;
    };
    // recovery canopy — lazily built once on the nose group, anchored
    // at its bounding-box top: a dome plus a short riser to the apex.
    // Visibility follows the recorded chute flag only.
    const canopyFor = (g: InstanceType<THREE['Group']>) => {
      let c = g.userData.canopy as InstanceType<THREE['Group']> | undefined;
      if (c) return c;
      c = new T.Group();
      const fabric = new T.MeshPhysicalMaterial({ color: 0xe8622a, roughness: 0.7, side: T.DoubleSide, transparent: true, opacity: 0.92 });
      const dome = new T.Mesh(new T.SphereGeometry(0.34, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2.3), fabric);
      dome.position.y = 0.52;
      const riser = new T.Mesh(new T.ConeGeometry(0.3, 0.5, 16, 1, true),
        new T.MeshBasicMaterial({ color: 0xd9d2c4, transparent: true, opacity: 0.28, side: T.DoubleSide, depthWrite: false }));
      riser.position.y = 0.25; riser.rotation.x = Math.PI;
      dome.userData.isFlame = riser.userData.isFlame = true;   // ghosts show geometry, not effects
      c.add(dome, riser);
      const box = new T.Box3().setFromObject(g);
      c.position.y = Number.isFinite(box.max.y) ? g.worldToLocal(new T.Vector3(g.position.x, box.max.y, g.position.z)).y : 0.4;
      c.visible = false;
      g.add(c);
      g.userData.canopy = c;
      return c;
    };
    let lapFramed = false;
    let lapPath: InstanceType<THREE['LineLoop']> | null = null;
    const applyPose = () => {
      const pose = latestPose;
      // a spin pose is a rigid-body rotation — the pivot is the
      // contact edge the solver used, resolved from the spinning
      // groups' own geometry (bottom, rear = the −z edge)
      const spinPose = pose && 'spin' in pose ? pose : null;
      const ballPose = pose && 'ball' in pose ? pose : null;
      const lapPose = pose && 'vehicle' in pose ? pose : null;
      if (lapPose && !lapFramed) {
        if (lapPath) { lapPath.removeFromParent(); lapPath.geometry.dispose(); (lapPath.material as InstanceType<THREE['Material']>).dispose(); }
        lapPath = new T.LineLoop(
          new T.BufferGeometry().setFromPoints(lapPose.path.map((p) => new T.Vector3(...p))),
          new T.LineBasicMaterial({ color: '#75684b' }));
        lapPath.userData.noTrace = true;
        scene.add(lapPath);
        const halfFov = Math.atan(Math.tan(cam.fov * Math.PI / 360) * Math.min(1, cam.aspect));
        const distance = lapPose.radius / Math.sin(halfFov);
        cam.far = Math.max(cam.far, distance + lapPose.radius * 2);
        cam.updateProjectionMatrix();
        controls.maxDistance = Math.max(controls.maxDistance, distance * 2);
        swingCamera([0, distance * 0.65, distance * 0.76], [0, 0, 0], cam.fov, 600);
      } else if (!lapPose && lapFramed) {
        if (lapPath) { lapPath.removeFromParent(); lapPath.geometry.dispose(); (lapPath.material as InstanceType<THREE['Material']>).dispose(); lapPath = null; }
        controls.maxDistance = Math.max(14, (spec.framing?.radius ?? 1) * 20);
        swingCamera(spec.camera.position, spec.camera.target, spec.camera.fov, 600);
      }
      if (scene.fog instanceof T.Fog) {
        const span = lapPose ? lapPose.radius : Math.max(1, spec.framing?.radius ?? 1);
        scene.fog.near = 9 * span;
        scene.fog.far = 26 * span;
      }
      lapFramed = !!lapPose;
      const dropPose = pose && 'banana' in pose ? pose : null;
      const kinPose = pose && 'kin' in pose ? pose : null;
      const drvPose = pose && 'drive' in pose ? pose : null;   // world-scale — nothing to pose on the object stage
      const flyPose = pose && !('spin' in pose) && !('ball' in pose) && !('vehicle' in pose) && !('banana' in pose) && !('kin' in pose) && !('drive' in pose) ? pose : null;
      // authored/procedural motion — MotionSpec by entity id, looked
      // up once per frame from the canonical world
      const motionOf = (id: string) => latest.objects.find((o) => o.id === id)?.motion;
      let pivot: InstanceType<THREE['Vector3']> | null = null;
      if (spinPose && spinPose.rad > 1e-6) {
        const box = new T.Box3();
        for (const id of spinPose.spin) { const g = groups.get(id); if (g) box.expandByObject(g); }
        if (!box.isEmpty())
          pivot = new T.Vector3((box.min.x + box.max.x) / 2, box.min.y, spinPose.edge === 'rear' ? box.min.z : box.max.z);
      }
      for (const [id, g] of groups) {
        const inPose = !!pose && (spinPose ? spinPose.spin.includes(id) : kinPose ? id in kinPose.kin : ballPose ? id === ballPose.ball : lapPose ? id === lapPose.vehicle : dropPose ? id === dropPose.banana : drvPose ? false : flyPose!.lift.includes(id));
        if (inPose && kinPose) {
          // recorded kinematics — the delta rides on the assembled
          // transform: crank parts spin about their own axis, the
          // pin orbits, the yoke frame and output translate. At t=0
          // every delta is zero — the pose IS the design.
          g.visible = true;
          const mv = kinPose.kin[id];
          const bp = basePos.get(id);
          if (mv && bp) {
            g.position.set(bp[0] + mv.d[0], bp[1] + mv.d[1], bp[2] + mv.d[2]);
            g.rotation.z = (baseRotZ.get(id) ?? 0) + mv.rz;
          }
        } else if (inPose && lapPose) {
          // the recorded lap sample carries the car around the
          // display oval — position + heading from the record
          g.visible = true;
          g.position.set(lapPose.at[0], lapPose.at[1], lapPose.at[2]);
          g.rotation.set(0, lapPose.yaw, 0, 'YXZ');
        } else if (inPose && dropPose) {
          // the recorded fall carries the fruit — height from the
          // record; pitch tips it over after impact
          g.visible = true;
          g.position.set(dropPose.at[0], dropPose.at[1], dropPose.at[2]);
          g.rotation.set(dropPose.tilt, 0, 0);
        } else if (inPose && ballPose) {
          // the recorded sample carries the marble across the table —
          // position from the record; roll is the derived spin
          g.visible = true;
          g.position.set(ballPose.at[0], ballPose.at[1], ballPose.at[2]);
          g.rotation.set(ballPose.roll, ballPose.yaw, 0, 'YXZ');
        } else if (inPose && spinPose) {
          // the whole assembly swings about the pivot — position on
          // the arc, frame rotating with the body
          g.visible = true;
          const bp = basePos.get(id);
          if (bp && pivot) {
            const a = -spinPose.rad;      // rad>0 = tips toward the rear edge's side
            const dy = bp[1] - pivot.y, dz = bp[2] - pivot.z;
            g.position.set(
              bp[0],
              pivot.y + dy * Math.cos(a) - dz * Math.sin(a),
              pivot.z + dy * Math.sin(a) + dz * Math.cos(a));
            g.rotation.x = (baseRotX.get(id) ?? 0) + a;
          }
        } else if (inPose && flyPose) {
          g.visible = !flyPose.hide.includes(id);
          const by = baseY.get(id);
          if (by !== undefined) g.position.y = by + flyPose.climb * POSE_LIFT;
          const burning = flyPose.burn.includes(id) && g.visible;
          // flicker from sim time — same t, same flame
          const fl = 0.82 + 0.18 * Math.sin(flyPose.t * 43.1) * Math.sin(flyPose.t * 29.7);
          const flame = g.userData.flame ?? (burning ? flameFor(g) : undefined);
          if (flame) {
            flame.visible = burning;
            if (burning) {
              flame.scale.set(1, (0.6 + flyPose.power * 1.4) * fl, 1);
              const light = flame.children[2] as InstanceType<THREE['PointLight']>;
              light.intensity = 3.2 * flyPose.power * fl;
            }
          }
          g.traverse((m) => {
            const mm = m as InstanceType<THREE['Mesh']>;
            if (!mm.isMesh || Array.isArray(mm.material) || mm.userData.isFlame) return;
            const mat = mm.material as Mat;
            if (!mat.emissive) return;
            if (mm.userData.e0 === undefined) mm.userData.e0 = { c: mat.emissive.getHex(), i: mat.emissiveIntensity };
            if (burning) { mat.emissive.setHex(0xff8a2a); mat.emissiveIntensity = 1.6; }
            else { mat.emissive.setHex(mm.userData.e0.c); mat.emissiveIntensity = mm.userData.e0.i; }
          });
          // the chute rides the record — deployed iff the sample says so
          const noseId = latest.objects.find((o) => o.name === 'nose')?.id;
          const canopy = g.userData.canopy ?? (flyPose.chute && id === noseId ? canopyFor(g) : undefined);
          if (canopy) canopy.visible = flyPose.chute === true && id === noseId && g.visible;
        } else if (!inPose && motionOf(id)) {
          // authored/procedural motion — canonical MotionSpec on the
          // entity, animated on the wall clock. Never a world write;
          // a recorded run's pose (inPose) still wins.
          const mo = motionOf(id)!;
          const tt = performance.now() / 1000;
          const ax = mo.axis ?? 'z';
          const bp = basePos.get(id);
          if (mo.kind === 'spin' || mo.kind === 'oscillate') {
            const b = ax === 'x' ? (baseRotX.get(id) ?? 0) : ax === 'y' ? (baseRotY.get(id) ?? 0) : (baseRotZ.get(id) ?? 0);
            g.rotation[ax] = mo.kind === 'spin' ? b + tt * (mo.rate ?? 1.5) : b + (mo.amp ?? 0.35) * Math.sin(tt * (mo.rate ?? 1.5));
          } else if (mo.kind === 'bob' && bp) {
            g.position.y = bp[1] + (mo.amp ?? 0.06) * Math.sin(tt * (mo.rate ?? 1.5));
          } else if (mo.kind === 'orbit' && bp) {
            const rr = mo.amp ?? 0.08, a = tt * (mo.rate ?? 1.5);
            g.position.set(bp[0] + rr * Math.cos(a), bp[1], bp[2] + rr * Math.sin(a));
          }
        } else if (g.userData.posed || g.userData.mot) {
          // released — back to the assembled at-rest presentation
          g.visible = true;
          const bp = basePos.get(id);
          if (bp) g.position.set(bp[0], bp[1], bp[2]);
          else { const by = baseY.get(id); if (by !== undefined) g.position.y = by; }
          g.rotation.x = baseRotX.get(id) ?? 0;
          g.rotation.y = baseRotY.get(id) ?? 0;
          g.rotation.z = baseRotZ.get(id) ?? 0;
          const flame = g.userData.flame as InstanceType<THREE['Group']> | undefined;
          if (flame) flame.visible = false;
          const canopy = g.userData.canopy as InstanceType<THREE['Group']> | undefined;
          if (canopy) canopy.visible = false;
          g.traverse((m) => {
            const mm = m as InstanceType<THREE['Mesh']>;
            if (!mm.isMesh || Array.isArray(mm.material) || mm.userData.e0 === undefined) return;
            const mat = mm.material as Mat;
            mat.emissive.setHex(mm.userData.e0.c); mat.emissiveIntensity = mm.userData.e0.i;
          });
        }
        g.userData.posed = inPose;
        g.userData.mot = !inPose && !!motionOf(id);
      }
    };

    // ── compare ghost — run B replayed on translucent clones of the
    // same entity groups, driven by the same clock through its own
    // pose. Clones sit at rest transforms, then the ghost pose moves
    // them — presentation, never a world write, never raycastable.
    const ghosts = new Map<string, InstanceType<THREE['Group']>>();
    let ghostKey = '';
    let ghostPivot: InstanceType<THREE['Vector3']> | null = null;
    const clearGhosts = () => {
      for (const g of ghosts.values()) {
        scene.remove(g);
        g.traverse((m) => {
          const mm = m as InstanceType<THREE['Mesh']>;
          (mm.material as InstanceType<THREE['Material']>)?.dispose?.();
        });
      }
      ghosts.clear(); ghostKey = ''; ghostPivot = null;
    };
    const ensureGhosts = () => {
      const p = latestGhost;
      const ids = p ? ('spin' in p ? p.spin : 'kin' in p ? Object.keys(p.kin) : 'ball' in p ? [p.ball] : 'vehicle' in p ? [p.vehicle] : 'banana' in p ? [p.banana] : 'drive' in p ? [] : p.lift) : [];
      const key = ids.join('|');
      if (key === ghostKey) return;
      clearGhosts();
      ghostKey = key;
      if (!p || !ids.length) return;
      for (const id of ids) {
        const src = groups.get(id);
        if (!src) continue;
        const g = src.clone(true) as InstanceType<THREE['Group']>;
        g.name = `ghost:${id}`;
        g.traverse((m) => {
          const mm = m as InstanceType<THREE['Mesh']>;
          if (!mm.isMesh || Array.isArray(mm.material)) return;
          const mt = (mm.material as Mat).clone();
          mt.transparent = true; mt.opacity = 0.28; mt.depthWrite = false;
          mm.material = mt;
          mm.castShadow = mm.receiveShadow = false;
          if (mm.userData.isFlame) mm.visible = false;   // ghosts show geometry, not effects
        });
        const bp = basePos.get(id); if (bp) g.position.set(bp[0], bp[1], bp[2]);
        g.rotation.x = baseRotX.get(id) ?? 0;
        g.rotation.z = baseRotZ.get(id) ?? 0;
        scene.add(g);
        ghosts.set(id, g);
      }
      if ('spin' in p) {
        const box = new T.Box3();
        for (const g of ghosts.values()) box.expandByObject(g);
        ghostPivot = box.isEmpty() ? null
          : new T.Vector3((box.min.x + box.max.x) / 2, box.min.y, p.edge === 'rear' ? box.min.z : box.max.z);
      }
    };
    const applyGhost = () => {
      ensureGhosts();
      const p = latestGhost;
      if (!p) return;
      if ('spin' in p) {
        const a = -p.rad;
        for (const id of p.spin) {
          const g = ghosts.get(id); const bp = basePos.get(id);
          if (!g || !bp) continue;
          if (!ghostPivot || p.rad <= 1e-6) { g.position.set(bp[0], bp[1], bp[2]); g.rotation.x = baseRotX.get(id) ?? 0; continue; }
          const dy = bp[1] - ghostPivot.y, dz = bp[2] - ghostPivot.z;
          g.position.set(bp[0],
            ghostPivot.y + dy * Math.cos(a) - dz * Math.sin(a),
            ghostPivot.z + dy * Math.sin(a) + dz * Math.cos(a));
          g.rotation.x = (baseRotX.get(id) ?? 0) + a;
        }
      } else if ('ball' in p) {
        const g = ghosts.get(p.ball);
        if (g) { g.position.set(p.at[0], p.at[1], p.at[2]); g.rotation.set(p.roll, p.yaw, 0, 'YXZ'); }
      } else if ('vehicle' in p) {
        const g = ghosts.get(p.vehicle);
        if (g) { g.position.set(p.at[0], p.at[1], p.at[2]); g.rotation.set(0, p.yaw, 0, 'YXZ'); }
      } else if ('banana' in p) {
        const g = ghosts.get(p.banana);
        if (g) { g.position.set(p.at[0], p.at[1], p.at[2]); g.rotation.set(p.tilt, 0, 0); }
      } else if ('kin' in p) {
        for (const [id, mv] of Object.entries(p.kin)) {
          const g = ghosts.get(id); const bp = basePos.get(id);
          if (!g || !bp) continue;
          g.position.set(bp[0] + mv.d[0], bp[1] + mv.d[1], bp[2] + mv.d[2]);
          g.rotation.z = (baseRotZ.get(id) ?? 0) + mv.rz;
        }
      } else if ('drive' in p) {
        // a drive pose is world-scale — nothing on the object stage
      } else {
        for (const id of p.lift) {
          const g = ghosts.get(id); const by = baseY.get(id);
          if (!g) continue;
          g.visible = !p.hide.includes(id);
          if (by !== undefined) g.position.y = by + p.climb * POSE_LIFT;
        }
      }
    };
    const cam = new T.PerspectiveCamera(spec.camera.fov, (canvas.clientWidth || 800) / (canvas.clientHeight || 450), 0.01, Math.max(60, (spec.framing?.radius ?? 1) * 30));
    cam.position.set(...spec.camera.position);
    const controls = new OrbitControls(cam, canvas);
    controls.enableDamping = true; controls.dampingFactor = 0.08;
    controls.zoomToCursor = true;            // zoom lands where the eye is
    controls.enablePan = false;              // orbit + zoom, never lose the object
    controls.minDistance = Math.max(0.03, (spec.framing?.radius ?? 1.8) * 0.1);
    controls.maxDistance = Math.max(14, (spec.framing?.radius ?? 1) * 20);
    controls.maxPolarAngle = Math.PI * 0.52;
    controls.target.set(...spec.camera.target);

    // real ambient occlusion — contact discs approximate floor contact;
    // GTAO shades the crevices and junctions they can't reach
    const { EffectComposer } = await import('three/examples/jsm/postprocessing/EffectComposer.js');
    const { RenderPass } = await import('three/examples/jsm/postprocessing/RenderPass.js');
    const { GTAOPass } = await import('three/examples/jsm/postprocessing/GTAOPass.js');
    const { OutputPass } = await import('three/examples/jsm/postprocessing/OutputPass.js');
    const { UnrealBloomPass } = await import('three/examples/jsm/postprocessing/UnrealBloomPass.js');
    const composer = new EffectComposer(renderer);
    const renderPass = new RenderPass(scene, cam);
    composer.addPass(renderPass);
    const gtao = new GTAOPass(scene, cam, canvas.clientWidth || 800, canvas.clientHeight || 450);
    gtao.updateGtaoMaterial({ radius: 0.3, distanceExponent: 1.2, thickness: 1, samples: 16 });
    gtao.blendIntensity = 0.85;                    // creases, not halos
    composer.addPass(gtao);
    // S7 — bloom on >1.6 radiance only: lit fixtures, emissives and
    // true glints. Same adaptive contract as GTAO — the walkthrough
    // fps budget wins over the look.
    const bloom = new UnrealBloomPass(new T.Vector2(canvas.clientWidth || 800, canvas.clientHeight || 450), 0.14, 0.36, 2.2);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
    // quality tier — AO is the first thing to yield when the frame rate
    // sags; it returns when the budget recovers. measured, not guessed.
    let aoFrames = 0, aoClock = 0;
    // a traced photo is converging — the raster loop stands down so it
    // can't overwrite the traced frame mid-capture
    let tracingPhoto = false;

    // ── direct manipulation — the hand catches entities. The drag
    // previews on the live groups only; the release is the caller's
    // typed intent — the scene never writes to the world.
    const rocketHandles = isRocketAssembly(latest);
    const selRing = new T.Mesh(new T.RingGeometry(rocketHandles ? 0.94 : 0.72, 1, 48),
      new T.MeshBasicMaterial({ color: 0xb9975b, transparent: true, opacity: 0.7, side: T.DoubleSide, depthWrite: false }));
    selRing.rotation.x = -Math.PI / 2;
    const selHandle = new T.Mesh(new T.SphereGeometry(rocketHandles ? 0.026 : 0.055, 18, 18),
      new T.MeshBasicMaterial({ color: 0xc9a86a, depthTest: false, transparent: true, opacity: 0.95 }));
    selHandle.renderOrder = 20;
    // drop target marker — what the held thing would land on
    const dropRing = new T.Mesh(new T.RingGeometry(0.8, 1, 48),
      new T.MeshBasicMaterial({ color: 0xd8cf9f, transparent: true, opacity: 0.9, side: T.DoubleSide, depthWrite: false }));
    dropRing.rotation.x = -Math.PI / 2;
    selRing.visible = selHandle.visible = dropRing.visible = false;
    scene.add(selRing, selHandle, dropRing);
    const ray = new T.Raycaster();
    const ndc = new T.Vector2();
    const hitAt = (nx: number, ny: number, excludeId?: string): import('three').Intersection | null => {
      ndc.set(nx * 2 - 1, 1 - ny * 2);
      ray.setFromCamera(ndc, cam);
      const targets: InstanceType<THREE['Object3D']>[] = [...groups.entries()].filter(([id]) => id !== excludeId).map(([, g]) => g);
      // invisible adornments must never eat a ray meant for an entity
      if (selHandle.visible) targets.push(selHandle);
      if (selRing.visible) targets.push(selRing);
      return ray.intersectObjects(targets, true)[0] ?? null;
    };
    const entityIdOf = (hit: InstanceType<THREE['Object3D']> | null): string | null => {
      for (let o: InstanceType<THREE['Object3D']> | null = hit; o; o = o.parent)
        for (const [id, g] of groups) if (g === o) return id;
      return null;
    };
    // top face → rest (place-on); side face → join (attach-entity).
    // The face normal says which, in world space.
    const dropFaceOf = (hit: import('three').Intersection | null): 'top' | 'side' | null => {
      const n = hit?.face?.normal;
      if (!n || !hit) return null;
      const w = n.clone().transformDirection(hit.object.matrixWorld);
      return Math.abs(w.y) > 0.55 ? 'top' : 'side';
    };
    const updateAdorn = () => {
      const g = selected ? groups.get(selected) : null;
      const show = !!g && !(latestPose && latestPose.t > 1e-3);
      selRing.visible = selHandle.visible = show;
      if (g && show) {
        const box = new T.Box3().setFromObject(g);
        const r = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2 + 0.07;
        selRing.position.set((box.min.x + box.max.x) / 2, box.min.y + 0.012, (box.min.z + box.max.z) / 2);
        selRing.scale.setScalar(r);
        selHandle.position.set(box.max.x + 0.045, box.max.y + 0.045, box.max.z + 0.045);
      }
      const dt = drag && (drag.kind === 'move' || drag.kind === 'duplicate') && drag.dropId ? groups.get(drag.dropId) : null;
      dropRing.visible = !!dt;
      if (dt) {
        const box = new T.Box3().setFromObject(dt);
        const r = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2 + 0.09;
        dropRing.position.set((box.min.x + box.max.x) / 2, box.max.y + 0.02, (box.min.z + box.max.z) / 2);
        dropRing.scale.setScalar(r);
      }
    };

    type DragState =
      | { kind: 'move' | 'duplicate'; id: string; plane: InstanceType<THREE['Plane']>; grab: InstanceType<THREE['Vector3']>; basePos: InstanceType<THREE['Vector3']>; g: InstanceType<THREE['Object3D']>; cur: [number, number, number]; dropId: string | null; dropFace: 'top' | 'side' | null; followers: { g: InstanceType<THREE['Group']>; base: InstanceType<THREE['Vector3']> }[]; kin: Set<string> }
      | { kind: 'scale'; id: string; g: InstanceType<THREE['Object3D']>; baseScale: InstanceType<THREE['Vector3']>; centerN: InstanceType<THREE['Vector2']>; h0: number; factor: number }
      | { kind: 'rotate'; id: string; g: InstanceType<THREE['Object3D']>; baseRot: number; centerN: InstanceType<THREE['Vector2']>; a0: number; rad: number; followers: { g: InstanceType<THREE['Group']>; base: InstanceType<THREE['Vector3']> }[] };
    let drag: DragState | null = null;

    // ── first-person walkthrough — state. `walk` is null in orbit;
    // the machinery lives below the drag handlers (it's wired before
    // any of them can fire). Details in the walk block itself.
    type WalkState = {
      body: AvatarBody;
      look: { yaw: number; pitch: number };
      keys: Set<string>;
      down: { x: number; y: number } | null;
      wheel: number;                            // scroll accumulates into a glide
      walls: ColliderSeg[];
      savedCam: { pos: InstanceType<THREE['Vector3']>; target: InstanceType<THREE['Vector3']>; fov: number };
      disposers: (() => void)[];
      onExit?: () => void;
    };
    let walk: WalkState | null = null;

    const screenAngle = (centerN: InstanceType<THREE['Vector2']>, nx: number, ny: number) =>
      Math.atan2(1 - ny * 2 - centerN.y, nx * 2 - 1 - centerN.x);
    // members of a carrier's parent-graph — local walk over the
    // canonical parent ids (kept here so the three chunk never
    // imports the world reducer)
    const kinOf = (id: string): Set<string> => {
      const s = new Set([id]);
      let grew = true;
      while (grew) {
        grew = false;
        for (const o of latest.objects) if (o.parent && s.has(o.parent) && !s.has(o.id)) { s.add(o.id); grew = true; }
      }
      s.delete(id);
      return s;
    };
    const followersOf = (ids: Set<string>) => [...ids]
      .map((cid) => groups.get(cid))
      .filter((cg): cg is InstanceType<THREE['Group']> => !!cg)
      .map((cg) => ({ g: cg, base: cg.position.clone() }));
    const startRotate = (id: string, g: InstanceType<THREE['Object3D']>, nx: number, ny: number): DragBegin => {
      const c = new T.Box3().setFromObject(g).getCenter(new T.Vector3()).project(cam);
      const centerN = new T.Vector2(c.x, c.y);
      drag = { kind: 'rotate', id, g, baseRot: g.rotation.y, centerN, a0: screenAngle(centerN, nx, ny), rad: 0, followers: followersOf(kinOf(id)) };
      controls.enabled = false;
      return { kind: 'rotate', id };
    };
    const startSlide = (kind: 'move' | 'duplicate', id: string, g: InstanceType<THREE['Object3D']>, nx: number, ny: number): DragBegin | null => {
      const box = new T.Box3().setFromObject(g);
      const plane = new T.Plane(new T.Vector3(0, 1, 0), -box.min.y);
      const grab = new T.Vector3();
      ndc.set(nx * 2 - 1, 1 - ny * 2);
      ray.setFromCamera(ndc, cam);
      if (!ray.ray.intersectPlane(plane, grab)) return null;
      // the assembly moves as a unit — members of the carrier's
      // parent-graph slide with it in the preview exactly as the
      // committed scene will derive them. A duplicate previews just
      // the copy — the original's members stay home.
      const carriers = kinOf(id);
      const followers = kind === 'duplicate' ? [] : followersOf(carriers);
      drag = { kind, id, plane, grab: grab.clone(), basePos: g.position.clone(), g, cur: [0, 0, 0], dropId: null, dropFace: null, followers, kin: carriers };
      controls.enabled = false;
      return { kind, id };
    };

    beginDrag = (nx: number, ny: number, mods?: DragMods): DragBegin | null => {
      if (drag || walk) return null;             // inside the room the hand is the walker
      // a recorded pose owns the transforms mid-motion; at t=0 the
      // record equals the design pose and the hand may work again
      if (latestPose && latestPose.t > 1e-3) return null;
      const hit = hitAt(nx, ny);
      if (!hit) return null;
      // the scale handle belongs to the selection — pull it away
      // from the entity's screen center to grow, push in to shrink
      if (hit.object === selHandle && selected) {
        const g = groups.get(selected);
        if (!g) return null;
        const c = new T.Box3().setFromObject(g).getCenter(new T.Vector3()).project(cam);
        const hN = selHandle.position.clone().project(cam);
        const centerN = new T.Vector2(c.x, c.y);
        drag = { kind: 'scale', id: selected, g, baseScale: g.scale.clone(), centerN, h0: Math.max(1e-4, new T.Vector2(hN.x, hN.y).distanceTo(centerN)), factor: 1 };
        controls.enabled = false;
        return { kind: 'scale', id: selected };
      }
      // the ring is the rotate handle — grab it and sweep. Idea parts
      // are param-derived: a yaw they can't keep is a lie, so the ring
      // doesn't offer one.
      if (hit.object === selRing && selected && canMove(latest, selected) && !selected.startsWith('idea-')) {
        const g = groups.get(selected);
        return g ? startRotate(selected, g, nx, ny) : null;
      }
      const id = entityIdOf(hit.object);
      if (!id) return null;
      // an idea part's extra geometry (a wheel's rim, a fork's second
      // leg) belongs to its declared part — grabbing it grabs the part
      const dragId = id.startsWith('idea-')
        ? `idea-${id.slice(5).split('-')[0]}`
        : id;
      if (!canMove(latest, dragId)) return null;        // synced parts & non-objects orbit instead
      const g = groups.get(dragId);
      if (!g) return null;
      selected = dragId;                                // grabbed → selected
      if (mods?.shift && !dragId.startsWith('idea-')) return startRotate(dragId, g, nx, ny);
      return startSlide(mods?.alt && !dragId.startsWith('idea-') ? 'duplicate' : 'move', dragId, g, nx, ny);
    };
    dragTo = (nx: number, ny: number): DragDelta | null => {
      const d = drag;
      if (!d) return null;
      if (d.kind === 'scale') {
        const dist = new T.Vector2(nx * 2 - 1, 1 - ny * 2).distanceTo(d.centerN);
        const factor = Math.max(0.4, Math.min(2.5, dist / d.h0));
        d.factor = factor;
        d.g.scale.copy(d.baseScale).multiplyScalar(factor);
        return { dx: 0, dz: 0, factor, rad: 0, droppedOn: null, dropFace: null };
      }
      if (d.kind === 'rotate') {
        const a = screenAngle(d.centerN, nx, ny);
        let rad = a - d.a0;
        while (rad > Math.PI) rad -= 2 * Math.PI;
        while (rad < -Math.PI) rad += 2 * Math.PI;
        d.rad = rad;
        d.g.rotation.y = d.baseRot + rad;
        // members orbit the carrier — the committed scene swings
        // them by the same delta through attachYaw
        const cs = Math.cos(rad), sn = Math.sin(rad), cx = d.g.position.x, cz = d.g.position.z;
        for (const f of d.followers) {
          const rx = f.base.x - cx, rz = f.base.z - cz;
          f.g.position.set(cx + rx * cs - rz * sn, f.base.y, cz + rx * sn + rz * cs);
        }
        return { dx: 0, dz: 0, factor: 1, rad, droppedOn: null, dropFace: null };
      }
      // move | duplicate — slide on the grab plane, watch for a drop target
      const pt = new T.Vector3();
      ndc.set(nx * 2 - 1, 1 - ny * 2);
      ray.setFromCamera(ndc, cam);
      if (!ray.ray.intersectPlane(d.plane, pt)) return null;
      const dx = pt.x - d.grab.x, dz = pt.z - d.grab.z;
      d.cur = [dx, 0, dz];
      d.g.position.set(d.basePos.x + dx, d.basePos.y, d.basePos.z + dz);
      for (const f of d.followers) f.g.position.set(f.base.x + dx, f.base.y, f.base.z + dz);
      // a drop target must be a canonical entity — inferred furniture
      // fill can't hold anything (the reducer would refuse anyway)
      const dhit = hitAt(nx, ny, d.id);
      const hitId = entityIdOf(dhit?.object ?? null);
      // kin can't be drop targets — a carrier can't join its own member
      d.dropId = hitId && !d.kin.has(hitId) && latest.objects.some((o) => o.id === hitId) ? hitId : null;
      d.dropFace = d.dropId ? dropFaceOf(dhit) : null;
      return { dx, dz, factor: 1, rad: 0, droppedOn: d.dropId, dropFace: d.dropFace };
    };
    endDrag = (): DragEnd | null => {
      const d = drag;
      if (!d) return null;
      const out: DragEnd = d.kind === 'scale'
        ? { kind: 'scale', id: d.id, delta: [0, 0, 0], factor: d.factor, rad: 0, droppedOn: null, dropFace: null }
        : d.kind === 'rotate'
          ? { kind: 'rotate', id: d.id, delta: [0, 0, 0], factor: 1, rad: d.rad, droppedOn: null, dropFace: null }
          : { kind: d.kind, id: d.id, delta: d.cur, factor: 1, rad: 0, droppedOn: d.dropId, dropFace: d.dropFace,
              // a side-face release carries the measured parent-local
              // offset — the join lands where the hand left it
              attachOffset: d.dropFace === 'side' && d.dropId && groups.get(d.dropId)
                ? [+(d.g.position.x - groups.get(d.dropId)!.position.x).toFixed(3),
                   +(d.g.position.y - groups.get(d.dropId)!.position.y).toFixed(3),
                   +(d.g.position.z - groups.get(d.dropId)!.position.z).toFixed(3)]
                : undefined };
      drag = null; controls.enabled = true;
      return out;
    };
    cancelDrag = () => {
      const d = drag;
      if (!d) return;
      if (d.kind === 'scale') d.g.scale.copy(d.baseScale);
      else if (d.kind === 'rotate') d.g.rotation.y = d.baseRot;
      else d.g.position.copy(d.basePos);
      drag = null; controls.enabled = true;
    };

    // ── first-person walkthrough — step inside a built room. The
    //    avatar capsule (src/core/avatar — the same step the world
    //    view drives) walks colliders derived from the very shell and
    //    furniture the renderer drew. View-only: no intents, no
    //    commits; Esc or leaveWalkthrough restores the orbit camera
    //    exactly as it was. A mid-walk re-validation just refreshes
    //    the colliders — the camera never jumps.
    // furnishing + entity boxes — measured off the built meshes so the
    // collider matches what you actually see (bound entities ride
    // their placements; free entities collide too)
    const walkObstacles = (): ColliderSeg[] => {
      const segs: ColliderSeg[] = [];
      const r = spec.room;
      if (!r) return segs;
      for (const g of groups.values()) {
        if (g.name === 'stair') continue;   // a ramp underfoot, not a box in the way
        const b = new T.Box3().setFromObject(g);
        if (b.isEmpty()) continue;
        const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
        // annex furnishings stand outside the envelope — the cull
        // bound grows to the grafted rects, not past them
        let bx = r.width / 2 + 0.5, bz = r.depth / 2 + 0.5;
        for (const a of r.annexes ?? []) {
          bx = Math.max(bx, Math.max(Math.abs(a.rect.x0), Math.abs(a.rect.x1)) + 0.5);
          bz = Math.max(bz, Math.max(Math.abs(a.rect.z0), Math.abs(a.rect.z1)) + 0.5);
        }
        if (Math.abs(cx) > bx || Math.abs(cz) > bz) continue;
        const s = aabbSegs(b.min.x, b.min.z, b.max.x, b.max.z, b.min.y, b.max.y - b.min.y);
        if (s) segs.push(...s);
      }
      return segs;
    };
    const walkColliders = (): ColliderSeg[] => (spec.room
      ? [...roomWalls(spec.room), ...partitionSegs(spec.room), ...slabEdgeSegs(spec.room), ...annexSegs(spec.room), ...walkObstacles()]
      : []);
    const endWalk = () => {
      const wk = walk;
      if (!wk) return;
      walk = null;
      for (const d of wk.disposers) d();
      controls.enabled = true;
      try { if (document.pointerLockElement === canvas) document.exitPointerLock(); } catch { /* no lock held */ }
      cam.position.copy(wk.savedCam.pos);
      controls.target.copy(wk.savedCam.target);
      cam.fov = wk.savedCam.fov;
      cam.updateProjectionMatrix();
      wk.onExit?.();
    };
    walkEnter = (onExit) => {
      if (walk || !roomWalkable(spec.room)) return false;
      const spawn = doorSpawn(spec.room) ?? centerSpawn(spec.room);
      const keys = new Set<string>();
      const state: WalkState = {
        body: bodyFrom({ position: spawn.position, heading: spawn.heading, mode: 'walk' }),
        look: { yaw: spawn.heading, pitch: 0.03 },
        keys, down: null, wheel: 0,
        walls: walkColliders(),
        savedCam: { pos: cam.position.clone(), target: controls.target.clone(), fov: cam.fov },
        disposers: [], onExit,
      };
      const kd = (e: KeyboardEvent) => {
        if (e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
        if (e.key === 'Escape') { endWalk(); return; }
        keys.add(e.key.toLowerCase());
      };
      const ku = (e: KeyboardEvent) => keys.delete(e.key.toLowerCase());
      // drag-look always; pointer lock when the browser grants it
      const pd = (e: PointerEvent) => {
        state.down = { x: e.clientX, y: e.clientY };
        try { (canvas.requestPointerLock?.() as unknown as Promise<void> | undefined)?.catch?.(() => {}); } catch { /* lock denied — drag still works */ }
      };
      const pm = (e: PointerEvent) => {
        const locked = document.pointerLockElement === canvas;
        if (!locked && !state.down) return;
        const dx = locked ? e.movementX : e.clientX - state.down!.x;
        const dy = locked ? e.movementY : e.clientY - state.down!.y;
        if (!locked) state.down = { x: e.clientX, y: e.clientY };
        state.look.yaw -= dx * 0.0042;
        state.look.pitch = Math.max(-1.25, Math.min(1.25, state.look.pitch - dy * 0.0042));
      };
      const pu = () => { state.down = null; };
      const wh = (e: WheelEvent) => { e.preventDefault(); state.wheel = Math.max(-3, Math.min(3, state.wheel - e.deltaY * 0.012)); };
      window.addEventListener('keydown', kd);
      window.addEventListener('keyup', ku);
      canvas.addEventListener('pointerdown', pd);
      window.addEventListener('pointermove', pm);
      window.addEventListener('pointerup', pu);
      canvas.addEventListener('wheel', wh, { passive: false });
      state.disposers.push(() => {
        window.removeEventListener('keydown', kd);
        window.removeEventListener('keyup', ku);
        canvas.removeEventListener('pointerdown', pd);
        window.removeEventListener('pointermove', pm);
        window.removeEventListener('pointerup', pu);
        canvas.removeEventListener('wheel', wh);
      });
      walk = state;
      controls.enabled = false;
      cam.fov = 62; cam.updateProjectionMatrix();
      return true;
    };
    walkLeave = () => endWalk();
    walkActive = () => !!walk;
    walkPose = () => walk
      ? { position: [...walk.body.position] as [number, number, number], yaw: walk.look.yaw, pitch: walk.look.pitch }
      : null;

    const resize = () => {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      composer.setSize(w, h);
      cam.aspect = w / h;
      cam.zoom = spec.framing ? Math.min(1, cam.aspect) : 1;
      cam.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize); ro.observe(canvas);

    // ── continuity — "the same thing becoming something else" ──
    // a rebuild never flashes: surviving nodes inherit their previous
    // transform and material values, then glide to the new targets;
    // new nodes fade up, removed nodes fade out, the camera glides
    type Tween = { t0: number; dur: number; fn: (k: number) => void; done?: () => void };
    let tweens: Tween[] = [];
    const ease = (t: number) => 1 - Math.pow(1 - t, 3);
    const add = (dur: number, fn: (k: number) => void, done?: () => void) => tweens.push({ t0: performance.now(), dur, fn, done });
    // camera swings around the subject on a spherical arc — never
    // cuts straight through the object the way a position lerp does.
    // Shared by world rebuilds, reset-view, and frame-entity.
    let cameraSeq = 0;
    const swingCamera = (toPos: [number, number, number], toTarget: [number, number, number], fov: number, dur = 950) => {
      const seq = ++cameraSeq;
      cam.position.y -= cameraLift; controls.target.y -= cameraLift; cameraLift = 0;
      const t0 = controls.target.clone();
      const t1 = new T.Vector3(...toTarget);
      const s0 = new T.Spherical().setFromVector3(cam.position.clone().sub(t0));
      const s1 = new T.Spherical().setFromVector3(new T.Vector3(...toPos).sub(t1));
      let dTheta = s1.theta - s0.theta;
      while (dTheta > Math.PI) dTheta -= 2 * Math.PI;
      while (dTheta < -Math.PI) dTheta += 2 * Math.PI;
      const fov0 = cam.fov;
      add(dur, (k) => {
        if (seq !== cameraSeq) return;
        const tt = t0.clone().lerp(t1, k);
        const sp = new T.Spherical(
          s0.radius + (s1.radius - s0.radius) * k,
          s0.phi + (s1.phi - s0.phi) * k,
          s0.theta + dTheta * k);
        controls.target.copy(tt);
        cam.position.copy(tt).add(new T.Vector3().setFromSpherical(sp));
        cam.fov = fov0 + (fov - fov0) * k;
        cam.updateProjectionMatrix();
      });
    };
    // The Unveiling — a slow arc around the creation, derived from
    // the same framing bounds buildScene measured. Presentation
    // only: tweens on the camera, nothing canonical moves.
    arcFn = (dur: number, onDone?: () => void) => {
      if (walk) return false;
      const seq = ++cameraSeq;
      const t0 = controls.target.clone();
      const t1 = new T.Vector3(...(spec.framing?.center ?? spec.camera.target));
      const radius = Math.max(0.5, spec.framing?.radius ?? 4);
      const s0 = new T.Spherical().setFromVector3(cam.position.clone().sub(t0));
      // settle into a flattering orbit — far enough to hold the whole
      // build, slightly raised, sweeping ~155°
      const s1r = Math.max(s0.radius, radius * 2.2);
      const s1p = Math.min(Math.max(s0.phi, Math.PI * 0.3), Math.PI * 0.6);
      const SWEEP = Math.PI * 0.85;
      controls.enabled = false;
      add(Math.max(1200, dur), (k) => {
        if (seq !== cameraSeq) return;
        const tt = t0.clone().lerp(t1, Math.min(1, k * 1.6));
        const sp = new T.Spherical(
          s0.radius + (s1r - s0.radius) * Math.min(1, k * 2),
          s0.phi + (s1p - s0.phi) * Math.min(1, k * 2),
          s0.theta + SWEEP * k);
        controls.target.copy(tt);
        cam.position.copy(tt).add(new T.Vector3().setFromSpherical(sp));
      }, () => { controls.enabled = true; onDone?.(); });
      return true;
    };
    const num = (o: Record<string, number>, k: string, to: number, dur = 650) => {
      const from = o[k]; if (Math.abs(from - to) < 1e-4) return;
      add(dur, (t) => { o[k] = from + (to - from) * t; });
    };
    const vec = (v: InstanceType<THREE['Vector3']>, to: [number, number, number], dur = 850) => {
      const f = v.clone();
      add(dur, (t) => v.set(f.x + (to[0] - f.x) * t, f.y + (to[1] - f.y) * t, f.z + (to[2] - f.z) * t));
    };
    const col = (c: InstanceType<THREE['Color']>, to: InstanceType<THREE['Color']>, dur = 650) => {
      const f = c.clone(); add(dur, (t) => c.lerpColors(f, to, t));
    };
    const MORPH = ['opacity', 'roughness', 'metalness', 'transmission', 'emissiveIntensity'] as const;
    const fadeIn = (obj: InstanceType<THREE['Object3D']>, dur = 500) =>
      obj.traverse((m) => {
        const mm = m as InstanceType<THREE['Mesh']>;
        if (!mm.isMesh || !mm.material || Array.isArray(mm.material)) return;
        const mat = mm.material as Mat, target = mat.opacity, transparent = mat.transparent;
        mat.transparent = true; mat.opacity = 0;
        add(dur, (t) => { mat.opacity = target * t; }, () => { mat.transparent = transparent; });
      });
    const morph = (group: InstanceType<THREE['Object3D']>, old: InstanceType<THREE['Object3D']>) => {
      group.traverse((m) => {
        const mm = m as InstanceType<THREE['Mesh']>;
        if (!mm.isMesh || !mm.material || Array.isArray(mm.material)) return;
        const mat = mm.material as Mat;
        const prev = (old.getObjectByName(mm.name) as InstanceType<THREE['Mesh']>)?.material as Mat | undefined;
        if (!prev || Array.isArray(prev)) return fadeIn(mm, 420);
        const toC = mat.color.clone();
        const to = MORPH.map((k) => mat[k]);
        mat.color.copy(prev.color);
        MORPH.forEach((k) => { mat[k] = prev[k]; });
        if (prev.emissive && mat.emissive) mat.emissive.copy(prev.emissive);
        mat.transparent = prev.transparent;
        col(mat.color, toC);
        MORPH.forEach((k, i) => num(mat as unknown as Record<string, number>, k, to[i]));
      });
    };

    let raf = 0; let alive = true;
    let cameraLift = 0;
    let prevT = performance.now();
    const loop = () => {
      if (!alive) return;
      cam.position.y -= cameraLift; controls.target.y -= cameraLift;
      const now = performance.now();
      tweens = tweens.filter((tw) => {
        const k = Math.min(1, (now - tw.t0) / tw.dur);
        tw.fn(ease(k));
        if (k >= 1) { tw.done?.(); return false; }
        return true;
      });
      applyPose();                               // derived pose last — it wins over tweens
      applyGhost();                              // compare ghost rides the same clock
      updateAdorn();                             // adornment tracks the live bounds
      cameraLift = Math.max(latestPose && 'climb' in latestPose ? latestPose.climb : 0,
        latestGhost && 'climb' in latestGhost ? latestGhost.climb : 0) * POSE_LIFT;
      cam.position.y += cameraLift; controls.target.y += cameraLift;
      if (walk) {
        // the avatar capsule owns the camera — same step the world
        // view runs, on the room's own colliders
        const dt = Math.min(0.05, (now - prevT) / 1000);
        const k = walk.keys;
        const axis = (neg: string[], pos: string[]) => (pos.some((x) => k.has(x)) ? 1 : 0) - (neg.some((x) => k.has(x)) ? 1 : 0);
        walk.wheel *= 0.86;
        const forward = axis(['s', 'arrowdown'], ['w', 'arrowup']) + Math.max(-1, Math.min(1, walk.wheel));
        walk.body = stepAvatar(walk.body, {
          forward, strafe: axis(['a', 'arrowleft'], ['d', 'arrowright']),
          up: k.has(' ') ? 1 : 0, sprint: k.has('shift'), yaw: walk.look.yaw,
        }, dt, (gx, gz) => spec.room ? floorAt(spec.room, gx, gz, walk!.body.position[1]) : 0,
          { gravity: 9.81 }, -Infinity, walk.walls);
        cam.position.set(walk.body.position[0], walk.body.position[1] + WALK_EYE, walk.body.position[2]);
        const cp = Math.cos(walk.look.pitch);
        cam.lookAt(cam.position.x - Math.sin(walk.look.yaw) * cp,
          cam.position.y + Math.sin(walk.look.pitch),
          cam.position.z - Math.cos(walk.look.yaw) * cp);
      } else controls.update();
      if (fixtureLights.length > MAX_FIXTURE) {
        const scored = fixtureLights.map((l) => {
          const p = l.getWorldPosition(_tmpV);
          const dx = p.x - cam.position.x, dy = p.y - cam.position.y, dz = p.z - cam.position.z;
          return { l, d2: dx * dx + dy * dy + dz * dz };
        }).sort((a, b) => a.d2 - b.d2);
        for (let i = 0; i < scored.length; i++) scored[i].l.visible = i < MAX_FIXTURE;
      }
      if (!tracingPhoto) composer.render();
      aoFrames++; aoClock += now - prevT; prevT = now;
      if (aoFrames >= 120) {
        const fps = aoFrames / Math.max(1e-3, aoClock / 1000);
        if (fps < 40 && (gtao.enabled || bloom.enabled)) { gtao.enabled = false; bloom.enabled = false; }
        else if (fps > 52 && (!gtao.enabled || !bloom.enabled)) { gtao.enabled = true; bloom.enabled = true; }
        aoFrames = 0; aoClock = 0;
      }
      raf = requestAnimationFrame(loop);
    };
    loop();

    inner = {
      async setWorld(next: WorldState) {
        const seq = ++sceneSeq;
        const nextSpec = buildScene(next);
        const keepOrbit = isRocketAssembly(next)
          && spec.nodes.some((n) => n.name === 'stage-1' && next.objects.some((o) => o.id === n.id))
          && JSON.stringify(spec.camera) === JSON.stringify(nextSpec.camera);
        spec = nextSpec;
        cam.zoom = spec.framing ? Math.min(1, cam.aspect) : 1;
        cam.far = Math.max(60, (spec.framing?.radius ?? 1) * 30);
        cam.updateProjectionMatrix();
        controls.minDistance = Math.max(0.03, (spec.framing?.radius ?? 1.8) * 0.1);
        controls.maxDistance = Math.max(14, (spec.framing?.radius ?? 1) * 20);
        const prev = scene;
        const prevGroups = new Map<string, InstanceType<THREE['Object3D']>>();
        const prevLights = new Map<string, InstanceType<THREE['Light']>>();
        prev.traverse((o) => {
          const g = o as InstanceType<THREE['Group']>;
          if (g.isGroup && g.name) prevGroups.set(g.name, g);
          const li = o as InstanceType<THREE['Light']>;
          if (li.isLight && li.name) prevLights.set(li.name, li);
        });
        const prevBg = (prev.background as InstanceType<THREE['Color']> | null)?.clone();
        const prevFog = prev.fog ? (prev.fog as InstanceType<THREE['Fog']>).color.clone() : null;

        const s2 = new T.Scene(); s2.environment = env;
        // use `nextSpec` for the rest of the build — `spec` is shared
        // mutable state and an interleaved setWorld overwrites it
        applyAtmosphere(T, nextSpec, s2);
        const bgTo = (s2.background as InstanceType<THREE['Color']>).clone();
        const fogTo = s2.fog ? (s2.fog as InstanceType<THREE['Fog']>).color.clone() : null;
        const envTo = s2.environmentIntensity;
        if (prevBg) { s2.background = prevBg; col(prevBg, bgTo, 700); }
        if (prevFog && s2.fog && fogTo) { const fc = (s2.fog as InstanceType<THREE['Fog']>).color; fc.copy(prevFog); col(fc, fogTo, 700); }
        s2.environmentIntensity = prev.environmentIntensity ?? envTo;
        num(s2 as unknown as Record<string, number>, 'environmentIntensity', envTo, 800);

        // local map — a concurrent setWorld can interleave at this await
        // and overwrite `groups`; iterating the shared variable then
        // reads the other call's ids (fadeIn(undefined) crash)
        const nextGroups = await buildNodes(T, nextSpec, s2);
        if (!alive || seq !== sceneSeq) {
          // Reject stale builds before touching live groups or reparenting
          // outgoing nodes; disposal must only visit this build's meshes.
          s2.traverse((o) => { const m = o as InstanceType<THREE['Mesh']>; m.geometry?.dispose(); (m.material as InstanceType<THREE['Material']>)?.dispose?.(); });
          return;
        }
        groups = nextGroups;
        ghostKey = ''; ghosts.clear(); ghostPivot = null;   // ghosts rebuild lazily from the fresh groups
        baseY = new Map(nextSpec.nodes.map((n) => [n.id, n.position[1]]));
        basePos = new Map(nextSpec.nodes.map((n) => [n.id, [...n.position] as [number, number, number]]));
        baseRotX = new Map(nextSpec.nodes.map((n) => [n.id, nextGroups.get(n.id)?.rotation.x ?? 0]));
        baseRotY = new Map(nextSpec.nodes.map((n) => [n.id, nextGroups.get(n.id)?.rotation.y ?? 0]));
        baseRotZ = new Map(nextSpec.nodes.map((n) => [n.id, nextGroups.get(n.id)?.rotation.z ?? 0]));
        for (const n of nextSpec.nodes) {
          const g = nextGroups.get(n.id)!;
          const old = prevGroups.get(n.id);
          if (!old) { fadeIn(g); continue; }
          g.position.copy(old.position); g.rotation.y = old.rotation.y; g.scale.copy(old.scale);
          vec(g.position, n.position);
          { const f = old.rotation.y, t0 = n.rotationY; let d = t0 - f; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; add(700, (t) => { g.rotation.y = f + d * t; }); }
          vec(g.scale, [n.scale * n.widthScale, n.scale * n.heightScale, n.scale * (n.depthScale ?? 1)], 650);
          morph(g, old);
        }
        for (const [id, g] of prevGroups) {
          if (groups.has(id)) continue;              // survived
          s2.add(g);                                  // carry it over to say goodbye
          g.traverse((m) => {
            const mm = m as InstanceType<THREE['Mesh']>;
            if (mm.isMesh && mm.material && !Array.isArray(mm.material)) {
              const mat = mm.material as Mat; mat.transparent = true;
              const f = mat.opacity; add(420, (t) => { mat.opacity = f * (1 - t); });
            }
          });
          add(430, () => {}, () => { s2.remove(g); g.traverse((m) => (m as InstanceType<THREE['Mesh']>).geometry?.dispose()); });
        }
        buildGround(T, nextSpec.ground, nextSpec, s2);
        applyLights(T, nextSpec, s2);
        collectFixtures(s2);
        s2.traverse((o) => {
          const li = o as InstanceType<THREE['Light']>;
          if (!li.isLight || !li.name || !li.name.startsWith('lt:')) return;
          const pl = prevLights.get(li.name);
          if (!pl) return;
          const toI = li.intensity; const toC = li.color.clone(); const toP = li.position.toArray() as [number, number, number];
          li.intensity = pl.intensity; li.color.copy(pl.color); li.position.copy(pl.position);
          vec(li.position, toP, 700);
          num(li as unknown as Record<string, number>, 'intensity', toI, 700);
          col(li.color, toC, 700);
        });
        if (walk) {
          // a mid-walk re-validation refreshes the colliders under
          // the walker — the camera stays put, a shrunken shell
          // clamps them back inside. If the room itself went away,
          // the walk ends back at the orbit camera.
          if (!nextSpec.room || !roomWalkable(nextSpec.room)) endWalk();
          else {
            walk.walls = walkColliders();
            const [cx, cz] = clampInside(nextSpec.room, walk.body.position[0], walk.body.position[2]);
            walk.body.position[0] = cx; walk.body.position[2] = cz;
          }
        } else if (!keepOrbit) swingCamera(nextSpec.camera.position, nextSpec.camera.target, nextSpec.camera.fov);
        s2.add(selRing, selHandle, dropRing);           // adornments ride the swap
        scene = s2;
        lapFramed = false;
        renderPass.scene = scene;
        gtao.scene = scene;
        // the outgoing scene is fully replaced — nodes that faded out
        // were reparented into s2 and dispose themselves on completion
        prev.traverse((o) => { const m = o as InstanceType<THREE['Mesh']>; m.geometry?.dispose(); (m.material as InstanceType<THREE['Material']>)?.dispose?.(); });
      },
      dispose() {
        alive = false; cancelAnimationFrame(raf); ro.disconnect(); endWalk(); controls.dispose();
        scene.traverse((o) => { const m = o as InstanceType<THREE['Mesh']>; m.geometry?.dispose(); });
        composer.dispose(); renderer.dispose();
      },
    };
    // click → entity: raycast the live scene, walk up to the group
    // whose name is the entity id — same identity map the ID-mask
    // pass uses, so photo picking and live picking agree
    livePick = (nx: number, ny: number) => {
      const hit = hitAt(nx, ny);
      if (hit?.object === selHandle || hit?.object === selRing) return selected; // adornment taps keep the selection
      return entityIdOf(hit?.object ?? null);
    };

    resetView = () => swingCamera(spec.camera.position, spec.camera.target, spec.camera.fov, 800);
    frameEntity = (id: string) => {
      const g = groups.get(id);
      if (!g) return;
      const box = new T.Box3().setFromObject(g);
      if (box.isEmpty()) return;
      const center = box.getCenter(new T.Vector3());
      const radius = Math.max(box.getSize(new T.Vector3()).length() / 2, 0.3);
      // keep the current azimuth — the camera slides to the subject,
      // it doesn't teleport the stage under your hand
      const dir = cam.position.clone().sub(controls.target).normalize();
      const dist = Math.max(radius * 2.4 / Math.tan((cam.fov / 2) * Math.PI / 180) * Math.tan(Math.PI / 6), radius * 2.2);
      const pos = center.clone().add(dir.multiplyScalar(dist));
      swingCamera([pos.x, pos.y, pos.z], [center.x, center.y, center.z], cam.fov, 800);
    };

    // photo mode — engage the bounded path tracer on the live scene:
    // near-field meshes trace for real (GI bounce, soft shadows), the
    // room/sky feed in through an env capture. While tracing, the
    // raster loop stands down so it can't overwrite the traced frame;
    // disengage puts every borrowed mesh back. Failure → honest R0.
    photoFn = async () => {
      if (tracingPhoto) return null;
      tracingPhoto = true;                       // raster loop stands down immediately
      const raster = () => { try { composer.render(); return { url: canvas.toDataURL('image/png'), tier: 'R0', samples: 1 }; } catch { return null; } };
      try {
        const { WorldTracer } = await import('./tracer');
        const tracer = new WorldTracer(renderer, { nearRadius: Math.max(4, (spec.framing?.radius ?? 1) * 8), envRes: 512 });
        if (tracer.cap !== 'ok') return raster();
        const engaged = scene;                   // setWorld may swap `scene` mid-trace — putBack targets the scene we borrowed from
        if (!await tracer.engage(engaged, cam)) return raster();
        try {
          await tracer.converge(256, 25000);
          const shot = await tracer.capture();       // render + readback in one task
          return shot ? { url: shot.url, tier: 'R1', samples: shot.samples } : raster();
        } finally { tracer.disengage(engaged); }
      } catch { return raster(); }
      finally { tracingPhoto = false; }
    };

    inner.setWorld(latest); // catch up if the world moved while three loaded
  })();
  return {
    setWorld: (w: WorldState) => {
      // Playback snapshots carry the same immutable world. Rebuilding
      // it every frame resets the camera and replaces the animated mesh.
      if (w === latest) return;
      latest = w; inner?.setWorld(w);
    },
    pick: (nx: number, ny: number) => livePick?.(nx, ny) ?? null,
    setPose: (p: Pose | null) => { latestPose = p; },
    setGhost: (p: Pose | null) => { latestGhost = p; },
    setSelected: (id: string | null) => { selected = id; },
    beginDrag: (nx: number, ny: number, mods?: DragMods) => beginDrag?.(nx, ny, mods) ?? null,
    dragTo: (nx: number, ny: number) => dragTo?.(nx, ny) ?? null,
    endDrag: () => endDrag?.() ?? null,
    cancelDrag: () => { cancelDrag?.(); },
    resetView: () => { resetView?.(); },
    frameEntity: (id: string) => { frameEntity?.(id); },
    capturePhoto: () => photoFn ? photoFn() : Promise.resolve(canvas.toDataURL('image/png') ? { url: canvas.toDataURL('image/png'), tier: 'R0', samples: 1 } : null),
    enterWalkthrough: (onExit?: () => void) => walkEnter?.(onExit) ?? false,
    leaveWalkthrough: () => { walkLeave?.(); },
    unveilArc: (dur: number, onDone?: () => void) => arcFn?.(dur, onDone) ?? false,
    walkthroughActive: () => walkActive?.() ?? false,
    walkthroughPose: () => walkPose?.() ?? null,
    dispose: () => { inner?.dispose(); inner = null; },
  };
}

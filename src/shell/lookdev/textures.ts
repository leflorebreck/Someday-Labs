// LOOKDEV TEXTURES — procedural canvas PBR maps for the platform
// near field. Pale limestone deck (large-format slabs, subtle
// mottling, seeded joints) + anisotropic brushed titanium. Same
// technique family as src/space/render.ts's surfaceTex.

import type { THREE } from '../../space/render';

const seed = (n: number) => { let s = n >>> 0 || 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; };

/** pale limestone deck — slabs, joints, mottling, faint veins */
export function stoneDeck(T: THREE, size = 1024): { map: InstanceType<THREE['CanvasTexture']>; rough: InstanceType<THREE['CanvasTexture']> } {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d')!;
  const rnd = seed(20261208);
  // warm pale base
  g.fillStyle = '#d8d2c6'; g.fillRect(0, 0, size, size);
  // broad tonal patches
  for (let i = 0; i < 90; i++) {
    const x = rnd() * size, y = rnd() * size, r = 30 + rnd() * 160;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    const d = rnd() - 0.5;
    gr.addColorStop(0, `rgba(${d > 0 ? 226 : 206},${d > 0 ? 220 : 200},${d > 0 ? 208 : 188},${0.04 + rnd() * 0.05})`);
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  }
  // fine grain
  for (let i = 0; i < 5200; i++) {
    g.fillStyle = `rgba(${rnd() > 0.5 ? '255,252,244' : '88,80,70'},${0.02 + rnd() * 0.05})`;
    g.fillRect(rnd() * size, rnd() * size, 1.4, 1.4);
  }
  // occasional faint veins
  for (let i = 0; i < 10; i++) {
    g.strokeStyle = `rgba(120,110,96,${0.05 + rnd() * 0.08})`;
    g.lineWidth = 0.7 + rnd();
    g.beginPath();
    let x = rnd() * size, y = rnd() * size;
    g.moveTo(x, y);
    for (let k = 0; k < 5; k++) { x += (rnd() - 0.5) * 220; y += (rnd() - 0.5) * 220; g.lineTo(x, y); }
    g.stroke();
  }
  // slab joints — 4×4 large-format grid, seeded dark lines + slight per-slab tone
  const tile = size / 4;
  for (let ty = 0; ty < 4; ty++) for (let tx = 0; tx < 4; tx++) {
    const d = (rnd() - 0.5) * 0.012;
    g.fillStyle = `rgba(${d > 0 ? 235 : 190},${d > 0 ? 230 : 185},${d > 0 ? 218 : 172},${Math.abs(d)})`;
    g.fillRect(tx * tile, ty * tile, tile, tile);
  }
  g.strokeStyle = 'rgba(96,88,74,0.55)'; g.lineWidth = 2.2;
  for (let k = 1; k < 4; k++) {
    g.beginPath(); g.moveTo(k * tile, 0); g.lineTo(k * tile, size); g.stroke();
    g.beginPath(); g.moveTo(0, k * tile); g.lineTo(size, k * tile); g.stroke();
  }
  const map = new T.CanvasTexture(c); map.colorSpace = T.SRGBColorSpace;
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.anisotropy = 16;

  // roughness — joints rougher, slab centers smoother
  const rc = document.createElement('canvas'); rc.width = rc.height = 256;
  const rg = rc.getContext('2d')!;
  // base ~0.85 — pale honed stone; a glossier floor mirror-reads wet
  rg.fillStyle = '#d2d2d2'; rg.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1600; i++) { rg.fillStyle = `rgba(${rnd() > 0.5 ? 255 : 150},${0.03 + rnd() * 0.05})`; rg.fillRect(rnd() * 256, rnd() * 256, 2, 2); }
  rg.strokeStyle = 'rgba(235,235,235,0.9)'; rg.lineWidth = 2;
  for (let k = 1; k < 4; k++) {
    rg.beginPath(); rg.moveTo(k * 64, 0); rg.lineTo(k * 64, 256); rg.stroke();
    rg.beginPath(); rg.moveTo(0, k * 64); rg.lineTo(256, k * 64); rg.stroke();
  }
  const rough = new T.CanvasTexture(rc);
  rough.wrapS = rough.wrapT = T.RepeatWrapping;
  rough.anisotropy = 8;
  return { map, rough };
}

/** brushed titanium — horizontal grain, subtle banding */
export function brushed(T: THREE, size = 512, base = '#8f9297'): { map: InstanceType<THREE['CanvasTexture']>; rough: InstanceType<THREE['CanvasTexture']>; metal: InstanceType<THREE['CanvasTexture']> } {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d')!;
  const rnd = seed(77);
  g.fillStyle = base; g.fillRect(0, 0, size, size);
  for (let i = 0; i < 3600; i++) {
    const y = rnd() * size;
    g.strokeStyle = `rgba(${rnd() > 0.5 ? '235,238,242' : '40,42,48'},${0.025 + rnd() * 0.06})`;
    g.lineWidth = 0.5 + rnd() * 0.8;
    g.beginPath(); g.moveTo(rnd() * size, y); g.lineTo(rnd() * size, y + (rnd() - 0.5) * 3); g.stroke();
  }
  const map = new T.CanvasTexture(c); map.colorSpace = T.SRGBColorSpace;
  map.wrapS = map.wrapT = T.RepeatWrapping;

  const rc = document.createElement('canvas'); rc.width = rc.height = 256;
  const rg = rc.getContext('2d')!;
  rg.fillStyle = '#6e6e6e'; rg.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) {
    const y = rnd() * 256;
    rg.strokeStyle = `rgba(${rnd() > 0.5 ? 210 : 90},${0.05 + rnd() * 0.1})`;
    rg.beginPath(); rg.moveTo(rnd() * 256, y); rg.lineTo(rnd() * 256, y); rg.stroke();
  }
  const rough = new T.CanvasTexture(rc);
  rough.wrapS = rough.wrapT = T.RepeatWrapping;

  const mc = document.createElement('canvas'); mc.width = mc.height = 64;
  const mg = mc.getContext('2d')!;
  mg.fillStyle = '#f2f2f2'; mg.fillRect(0, 0, 64, 64);
  const metal = new T.CanvasTexture(mc);
  return { map, rough, metal };
}

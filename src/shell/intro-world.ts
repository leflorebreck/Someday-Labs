// INTRO WORLD — the original sky city: towers above a cloud sea,
// floating islands, distant craft on drift paths, luminous horizon.
// All geometry is instanced (each group = 1 draw call); windows are
// a procedural canvas emissive map. ~30 draw calls total, no
// postprocessing — glow comes from additive sprites.

import type { THREE } from '../space/render';
import type { IntroScene } from './intro-fallback';

const rnd = (() => { let s = 9377; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); })();

function windowTexture(T: THREE, w = 64, h = 128): InstanceType<THREE['CanvasTexture']> {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, w, h);
  const r = (() => { let s = 4242; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); })();
  for (let y = 6; y < h - 4; y += 7) {
    for (let x = 4; x < w - 4; x += 6) {
      if (r() < 0.42) {
        const warm = r() < 0.7;
        g.fillStyle = warm ? `rgba(255,${200 + (r() * 40) | 0},140,${0.5 + r() * 0.5})`
                           : `rgba(160,200,255,${0.35 + r() * 0.5})`;
        g.fillRect(x, y, 3, 4);
      }
    }
  }
  const tex = new T.CanvasTexture(c);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  return tex;
}

function cloudSprite(T: THREE): InstanceType<THREE['CanvasTexture']> {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 8, 64, 64, 62);
  grad.addColorStop(0, 'rgba(120,140,190,0.5)');
  grad.addColorStop(0.55, 'rgba(90,110,160,0.22)');
  grad.addColorStop(1, 'rgba(90,110,160,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new T.CanvasTexture(c);
}

export async function createIntroWorld(T: THREE, canvas: HTMLCanvasElement,
  opts: { mobile: boolean; reduced: boolean }): Promise<IntroScene> {

  const renderer = new T.WebGLRenderer({ canvas, antialias: !opts.mobile, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, opts.mobile ? 1.2 : 1.6));
  renderer.outputColorSpace = T.SRGBColorSpace;

  const scene = new T.Scene();
  scene.fog = new T.FogExp2(0x0a1226, 0.0042);

  // gradient sky dome — vertex colors on an inverted sphere
  {
    const g = new T.SphereGeometry(900, 24, 16);
    const pos = g.getAttribute('position');
    const colors = new Float32Array(pos.count * 3);
    const top = new T.Color(0x03050c), mid = new T.Color(0x14224a), low = new T.Color(0x2c3560);
    const tmp = new T.Color();
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / 900; // -1..1
      if (y > 0) tmp.lerpColors(mid, top, Math.min(1, y * 1.4));
      else tmp.lerpColors(mid, low, Math.min(1, -y * 1.6));
      colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
    }
    g.setAttribute('color', new T.BufferAttribute(colors, 3));
    const m = new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide, fog: false, depthWrite: false });
    const sky = new T.Mesh(g, m);
    sky.renderOrder = -10;
    scene.add(sky);
  }

  scene.add(new T.HemisphereLight(0x44507a, 0x0c0f18, 0.9));
  const sun = new T.DirectionalLight(0x8fa4e0, 0.8);
  sun.position.set(-120, 90, -60);
  scene.add(sun);

  // ── towers — one instanced mesh, emissive window texture ──
  const TOWER_N = 130;
  const towerGeo = new T.BoxGeometry(1, 1, 1);
  towerGeo.translate(0, 0.5, 0); // base at y=0 for easy scaling
  const towerMat = new T.MeshStandardMaterial({
    color: 0x111a2e, roughness: 0.75, metalness: 0.25,
    emissive: 0xffffff, emissiveMap: windowTexture(T), emissiveIntensity: 0.85,
  });
  const towers = new T.InstancedMesh(towerGeo, towerMat, TOWER_N);
  const m4 = new T.Matrix4(), q = new T.Quaternion(), v = new T.Vector3(), s3 = new T.Vector3();
  const clusterCenters: [number, number][] = [];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + rnd() * 0.5;
    const d = 55 + rnd() * 120;
    clusterCenters.push([Math.cos(a) * d, Math.sin(a) * d - 40]);
  }
  const towerCols: { x: number; z: number; r: number; y0: number; y1: number }[] = [];
  for (let i = 0; i < TOWER_N; i++) {
    const [cx, cz] = clusterCenters[i % clusterCenters.length];
    const h = 14 + rnd() * rnd() * 90;
    const w = 4 + rnd() * 10;
    v.set(cx + (rnd() - 0.5) * 46, -38 - rnd() * 10, cz + (rnd() - 0.5) * 46);
    q.setFromAxisAngle(new T.Vector3(0, 1, 0), rnd() * Math.PI);
    s3.set(w, h, w * (0.7 + rnd() * 0.6));
    m4.compose(v, q, s3);
    towers.setMatrixAt(i, m4);
    towers.setColorAt(i, new T.Color().setHSL(0.6 + rnd() * 0.05, 0.25, 0.35 + rnd() * 0.3));
    towerCols.push({ x: v.x, z: v.z, r: Math.max(s3.x, s3.z) * 0.8 + 10, y0: v.y, y1: v.y + h });
  }
  towers.instanceMatrix.needsUpdate = true;
  scene.add(towers);

  // beacon lights on the tallest towers — additive instanced quads
  const beaconTex = cloudSprite(T);
  const beacons = new T.InstancedMesh(
    new T.PlaneGeometry(3, 3),
    new T.MeshBasicMaterial({ map: beaconTex, color: 0xff5a4a, transparent: true, blending: T.AdditiveBlending, depthWrite: false }),
    18,
  );
  for (let i = 0; i < 18; i++) {
    const [cx, cz] = clusterCenters[i % clusterCenters.length];
    m4.makeTranslation(cx, 55 + rnd() * 60, cz);
    beacons.setMatrixAt(i, m4);
  }
  beacons.instanceMatrix.needsUpdate = true;
  scene.add(beacons);

  // ── floating islands + their structures ──
  const ISLE_N = 14;
  const isleGeo = new T.DodecahedronGeometry(1, 1);
  isleGeo.scale(1, 0.55, 1);
  const isles = new T.InstancedMesh(isleGeo,
    new T.MeshStandardMaterial({ color: 0x2a3350, roughness: 0.9 }), ISLE_N);
  const isleTops: [number, number, number, number][] = [];
  for (let i = 0; i < ISLE_N; i++) {
    const a = rnd() * Math.PI * 2, d = 40 + rnd() * 160;
    const r = 6 + rnd() * 16;
    v.set(Math.cos(a) * d, -12 + rnd() * 55, Math.sin(a) * d - 30);
    s3.set(r, r, r); q.identity();
    m4.compose(v, q, s3);
    isles.setMatrixAt(i, m4);
    isleTops.push([v.x, v.y + r * 0.42, v.z, r]);
  }
  scene.add(isles);

  const STRUCT_N = 42;
  const structs = new T.InstancedMesh(
    new T.CylinderGeometry(0.5, 0.7, 1, 6),
    new T.MeshStandardMaterial({ color: 0x39435f, roughness: 0.7, emissive: 0xffc890, emissiveMap: windowTexture(T), emissiveIntensity: 0.5 }),
    STRUCT_N,
  );
  for (let i = 0; i < STRUCT_N; i++) {
    const [ix, iy, iz, ir] = isleTops[i % isleTops.length];
    const h = 2 + rnd() * 7, r = 0.7 + rnd() * 1.4;
    v.set(ix + (rnd() - 0.5) * ir * 0.9, iy + h / 2, iz + (rnd() - 0.5) * ir * 0.9);
    s3.set(r, h, r); q.identity();
    m4.compose(v, q, s3);
    structs.setMatrixAt(i, m4);
  }
  scene.add(structs);

  // ── cloud sea — a dozen big soft sprites + a floor sheet ──
  const cloudTex = cloudSprite(T);
  const cloudMat = new T.SpriteMaterial({ map: cloudTex, color: 0x9fb4e8, transparent: true, opacity: 0.55, depthWrite: false });
  const clouds: InstanceType<THREE['Sprite']>[] = [];
  for (let i = 0; i < 16; i++) {
    const s = new T.Sprite(cloudMat);
    const a = rnd() * Math.PI * 2, d = 30 + rnd() * 240;
    s.position.set(Math.cos(a) * d, -34 + rnd() * 10, Math.sin(a) * d);
    const sc = 90 + rnd() * 160;
    s.scale.set(sc, sc * 0.42, 1);
    scene.add(s); clouds.push(s);
  }

  // ── horizon glow ──
  const glow = new T.Sprite(new T.SpriteMaterial({ map: cloudTex, color: 0x6f86d8, transparent: true, opacity: 0.8, blending: T.AdditiveBlending, depthWrite: false }));
  glow.position.set(0, -30, -420);
  glow.scale.set(760, 190, 1);
  scene.add(glow);

  // ── distant craft — instanced lit slivers on drift paths ──
  const CRAFT_N = 26;
  const craft = new T.InstancedMesh(
    new T.BoxGeometry(2.4, 0.25, 0.6),
    new T.MeshBasicMaterial({ color: 0xaac8ff }),
    CRAFT_N,
  );
  const craftPath = Array.from({ length: CRAFT_N }, () => ({
    r: 60 + rnd() * 200, h: -5 + rnd() * 70, ph: rnd() * Math.PI * 2, sp: (0.008 + rnd() * 0.02) * (rnd() < 0.5 ? 1 : -1),
    cx: (rnd() - 0.5) * 120, cz: -40 - rnd() * 160,
  }));
  scene.add(craft);

  // ── camera — gentle drift; scroll rides a spline through the city ──
  const camera = new T.PerspectiveCamera(60, 1, 0.1, 1200);
  // keep the fly-through clear of the seeded towers + islands: nudge
  // control points, then re-check samples along the curve itself
  const splinePts = [
    new T.Vector3(0, 16, 140),
    new T.Vector3(-60, 30, 40),
    new T.Vector3(-90, 40, -70),
    new T.Vector3(0, 55, -150),
    new T.Vector3(110, 66, -60),
  ];
  const isleObs = isleTops.map(([x, y, z, r]) => ({ x, y, z, r: r + 16 }));
  const hit = (x: number, y: number, z: number) => {
    for (const c of towerCols) {
      if (y > c.y1 + 10 || y < c.y0 - 10) continue;
      const d = Math.hypot(x - c.x, z - c.z);
      if (d < c.r + 6) return { dx: (x - c.x) / (d || 1), dz: (z - c.z) / (d || 1), push: c.r + 6 - d, yPush: 0 };
    }
    for (const o of isleObs) {
      const d = Math.hypot(x - o.x, y - o.y, z - o.z);
      if (d < o.r) return { dx: (x - o.x) / (d || 1), dz: (z - o.z) / (d || 1), push: (o.r - d) * 0.7, yPush: ((y - o.y) / (d || 1)) * (o.r - d) * 0.7 };
    }
    return null;
  };
  const spline = new T.CatmullRomCurve3(splinePts);
  // iterate until no sampled point collides (deterministic layout → converges)
  for (let iter = 0; iter < 14; iter++) {
    spline.updateArcLengths();
    let violations = 0;
    for (let i = 0; i <= 60; i++) {
      const s = spline.getPointAt(i / 60);
      const c = hit(s.x, s.y, s.z);
      if (!c) continue;
      violations++;
      // carry the correction onto the nearest control point
      let best = 0, bd = Infinity;
      splinePts.forEach((cp, j) => { const d = cp.distanceTo(s); if (d < bd) { bd = d; best = j; } });
      splinePts[best].x += c.dx * (c.push + 4);
      splinePts[best].z += c.dz * (c.push + 4);
      splinePts[best].y += c.yPush;
    }
    if (!violations) break;
    if (iter === 13) console.warn('[intro] camera path still near geometry:', violations);
  }
  for (const p of splinePts) p.y = Math.max(14, Math.min(90, p.y));
  const look = new T.CatmullRomCurve3([
    new T.Vector3(0, 0, 0),
    new T.Vector3(-60, 10, -80),
    new T.Vector3(0, 20, -160),
    new T.Vector3(80, 30, -80),
    new T.Vector3(0, -20, 60),
  ]);

  let progress = 0, reveal = 0, t = 0, dead = false, raf = 0;
  let frame = 0;

  const resize = () => {
    const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();
  window.addEventListener('resize', resize);

  const render = () => {
    t += 1 / 60;
    // camera — spline position + slow breathing drift
    const p = opts.mobile || opts.reduced ? 0 : progress;
    const pos = spline.getPointAt(Math.min(1, Math.max(0, p)));
    const tgt = look.getPointAt(Math.min(1, Math.max(0, p * 0.92)));
    const drift = opts.reduced ? 0 : 1;
    camera.position.set(
      pos.x + Math.sin(t * 0.14) * 2.4 * drift,
      pos.y + Math.sin(t * 0.11 + 2) * 1.6 * drift,
      pos.z + Math.cos(t * 0.09) * 2 * drift,
    );
    camera.lookAt(tgt);

    // craft drift along their circles
    for (let i = 0; i < CRAFT_N; i++) {
      const c = craftPath[i];
      const a = c.ph + t * c.sp;
      v.set(c.cx + Math.cos(a) * c.r, c.h + Math.sin(t * 0.3 + i) * 1.2, c.cz + Math.sin(a) * c.r);
      q.setFromAxisAngle(new T.Vector3(0, 1, 0), -a + Math.PI / 2);
      s3.set(1, 1, 1);
      m4.compose(v, q, s3);
      craft.setMatrixAt(i, m4);
    }
    craft.instanceMatrix.needsUpdate = true;

    // reveal — exposure + fog settle together
    const r = Math.min(1, reveal);
    renderer.toneMappingExposure = 0.15 + r * 0.9;
    (scene.fog as InstanceType<THREE['FogExp2']>).density = 0.009 - r * 0.0048;

    renderer.render(scene, camera);
  };

  const loop = () => {
    if (dead) return;
    frame++;
    if (!opts.mobile || frame % 2 === 0) render();   // mobile ≈30fps cap
    if (opts.reduced && frame > 3) { dead = true; return; } // static frame
    raf = requestAnimationFrame(loop);
  };
  loop();
  if (opts.reduced) { for (let i = 0; i < 4; i++) render(); }

  return {
    setProgress(p) { progress = p; if (opts.reduced) render(); },
    setReveal(r) { reveal = r; if (opts.reduced) render(); },
    setFov(f) { camera.fov = f; camera.updateProjectionMatrix(); },
    stats: () => ({ drawCalls: renderer.info.render.calls }),
    dispose() {
      dead = true; cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      renderer.dispose();
      scene.traverse((o) => {
        const m = o as unknown as { geometry?: { dispose(): void }; material?: { dispose(): void } | { dispose(): void }[] };
        m.geometry?.dispose();
        if (Array.isArray(m.material)) m.material.forEach((x) => x.dispose()); else m.material?.dispose();
      });
    },
  };
}

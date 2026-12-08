// INTRO WORLD — the Someday sky city. One authored landmark: the
// Spire, a crystalline monolith through the cloud deck, edge-lit
// cyan, ringed by slow orbit platforms against a warm horizon.
// The city organizes radially around it; craft drift on lit lanes.
// Everything instanced — ~35 draw calls, no postprocessing.

import type { THREE } from '../space/render';
import type { IntroScene } from './intro-fallback';

const rnd = (() => { let s = 9377; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); })();

function windowTexture(T: THREE, warm: number, w = 64, h = 128): InstanceType<THREE['CanvasTexture']> {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, w, h);
  const r = (() => { let s = 4242; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); })();
  for (let y = 5; y < h - 5; y += 10) {
    for (let x = 4; x < w - 4; x += 7) {
      if (r() < 0.38) {
        const p = r();
        g.fillStyle = p < warm
          ? `rgba(255,${196 + (r() * 44) | 0},${130 + (r() * 40) | 0},${0.5 + r() * 0.5})`
          : `rgba(${120 + (r() * 60) | 0},${200 + (r() * 40) | 0},255,${0.4 + r() * 0.5})`;
        g.fillRect(x, y, 4, 6);
      }
    }
  }
  const tex = new T.CanvasTexture(c);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  return tex;
}

function softSprite(T: THREE, r0: number, a0: number, r1: number, a1: number): InstanceType<THREE['CanvasTexture']> {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, `rgba(255,255,255,${a0})`);
  grad.addColorStop(r0, `rgba(230,235,255,${a1})`);
  grad.addColorStop(r1, 'rgba(230,235,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new T.CanvasTexture(c);
}

// city street grid — radial avenues + ring roads, luminous on dark
function gridTexture(T: THREE): InstanceType<THREE['CanvasTexture']> {
  const S = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, S, S);
  const r = (() => { let s = 5150; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); })();
  g.translate(S / 2, S / 2);
  // ring roads
  for (let i = 1; i <= 6; i++) {
    g.strokeStyle = `rgba(${90 + i * 14},${140 + i * 12},255,${0.55 - i * 0.06})`;
    g.lineWidth = i % 2 ? 3.4 : 1.6;
    g.beginPath(); g.arc(0, 0, i * 76 + r() * 14, 0, Math.PI * 2); g.stroke();
  }
  // radial avenues — brightest near center, dashes read as traffic lanes
  for (let a = 0; a < 14; a++) {
    const ang = (a / 14) * Math.PI * 2 + r() * 0.12;
    g.strokeStyle = `rgba(140,180,255,${0.5 + r() * 0.25})`;
    g.lineWidth = a % 3 === 0 ? 3.2 : 1.4;
    g.setLineDash([10 + r() * 8, 7 + r() * 6]);
    g.beginPath();
    g.moveTo(Math.cos(ang) * 30, Math.sin(ang) * 30);
    g.lineTo(Math.cos(ang) * 500, Math.sin(ang) * 500);
    g.stroke();
  }
  g.setLineDash([]);
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

// equirect sky for reflections + the dome itself
function skyCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 512;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#020410');      // zenith — deep midnight
  grad.addColorStop(0.42, '#0a1140');   // upper night blue
  grad.addColorStop(0.62, '#2a1e58');   // violet band
  grad.addColorStop(0.78, '#6a3670');   // magenta edge
  grad.addColorStop(0.86, '#e8784a');   // warm horizon fire
  grad.addColorStop(0.94, '#ffd9a0');   // luminous line
  grad.addColorStop(1, '#0a0c18');      // below horizon
  g.fillStyle = grad; g.fillRect(0, 0, 1024, 512);
  const r = (() => { let s = 31; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); })();
  // nebula — faint violet/cyan patches so the upper sky has texture
  for (let i = 0; i < 14; i++) {
    const x = r() * 1024, y = 40 + r() * 220, rad = 60 + r() * 160;
    const nb = g.createRadialGradient(x, y, 0, x, y, rad);
    const cyan = r() < 0.45;
    nb.addColorStop(0, cyan ? 'rgba(70,150,235,.16)' : 'rgba(150,90,235,.16)');
    nb.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = nb;
    g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // stars — only above the horizon band
  g.fillStyle = 'rgba(255,255,255,.8)';
  for (let i = 0; i < 380; i++) {
    const x = r() * 1024, y = r() * 300, a = 0.15 + r() * 0.6;
    g.globalAlpha = a;
    g.fillRect(x, y, r() < 0.12 ? 2 : 1, 1);
  }
  g.globalAlpha = 1;
  return c;
}

export async function createIntroWorld(T: THREE, canvas: HTMLCanvasElement,
  opts: { mobile: boolean; reduced: boolean }): Promise<IntroScene> {

  const renderer = new T.WebGLRenderer({ canvas, antialias: !opts.mobile, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, opts.mobile ? 1.2 : 1.6));
  renderer.outputColorSpace = T.SRGBColorSpace;

  const scene = new T.Scene();
  // dawn haze — light enough that distance reads as atmosphere,
  // not a black wall (the old deep-navy fog swallowed the isles)
  scene.fog = new T.FogExp2(0x3a3f5c, 0.0026);

  // sky — the same painted gradient is the dome AND the env map
  const skyC = skyCanvas();
  const skyTex = new T.CanvasTexture(skyC);
  skyTex.mapping = T.EquirectangularReflectionMapping;
  skyTex.colorSpace = T.SRGBColorSpace;
  scene.background = skyTex;
  scene.environment = skyTex;
  scene.backgroundIntensity = 0.9;
  scene.environmentIntensity = 0.8;

  // dawn light: a low warm sun behind the spire, cool shadows in
  // the hemisphere, a soft frontal fill so faces toward the camera
  // don't read as unlit discs
  scene.add(new T.HemisphereLight(0x7a86c8, 0x1a1420, 0.75));
  const key = new T.DirectionalLight(0xffb36a, 2.4); // the low warm sun
  key.position.set(-140, 26, -420);
  scene.add(key);
  const fill = new T.DirectionalLight(0x8d9bd8, 0.55); // cool dawn fill, camera side
  fill.position.set(90, 60, 280);
  scene.add(fill);
  const rim = new T.DirectionalLight(0xffc890, 0.9); // warm rim off the horizon
  rim.position.set(-60, 90, 200);
  scene.add(rim);

  // ── THE SPIRE — the landmark. faceted monolith through the cloud deck ──
  const spirePos = new T.Vector3(0, 0, -170);
  {
    const shaft = new T.Mesh(
      new T.CylinderGeometry(2.2, 26, 190, 6, 1),
      new T.MeshPhysicalMaterial({
        color: 0x101828, roughness: 0.22, metalness: 0.85,
        emissive: 0x0a2a3a, emissiveIntensity: 0.35, flatShading: true,
      }),
    );
    shaft.position.copy(spirePos).setY(38);
    scene.add(shaft);

    const needle = new T.Mesh(
      new T.CylinderGeometry(0.3, 2.2, 60, 6, 1),
      new T.MeshPhysicalMaterial({
        color: 0x14202f, roughness: 0.18, metalness: 0.9,
        emissive: 0x114455, emissiveIntensity: 0.6, flatShading: true,
      }),
    );
    needle.position.copy(spirePos).setY(163);
    scene.add(needle);

    // cyan edge-light on the facets — the signature silhouette
    const edges = new T.LineSegments(
      new T.EdgesGeometry(shaft.geometry, 24),
      new T.LineBasicMaterial({ color: 0x59f0ff, transparent: true, opacity: 0.55 }),
    );
    edges.position.copy(shaft.position);
    scene.add(edges);
    const needleEdges = new T.LineSegments(
      new T.EdgesGeometry(needle.geometry, 24),
      new T.LineBasicMaterial({ color: 0x8ff4ff, transparent: true, opacity: 0.7 }),
    );
    needleEdges.position.copy(needle.position);
    scene.add(needleEdges);

    // the beam — a vertical column of light from the needle tip
    const beamTex = softSprite(T, 0.35, 0.9, 0.95, 0.4);
    const beam = new T.Sprite(new T.SpriteMaterial({
      map: beamTex, color: 0x9df4ff, transparent: true, opacity: 0.85,
      blending: T.AdditiveBlending, depthWrite: false,
    }));
    beam.position.copy(spirePos).setY(290);
    beam.scale.set(26, 240, 1);
    scene.add(beam);
    const tip = new T.Sprite(new T.SpriteMaterial({
      map: beamTex, color: 0xd8fbff, transparent: true, opacity: 0.95,
      blending: T.AdditiveBlending, depthWrite: false,
    }));
    tip.position.copy(spirePos).setY(196);
    tip.scale.set(30, 30, 1);
    scene.add(tip);
  }

  // orbit platforms — a violet ring + slow-circling slabs
  const orbit = new T.Group();
  orbit.position.copy(spirePos).setY(95);
  {
    const ring = new T.Mesh(
      new T.TorusGeometry(74, 0.9, 6, 96),
      new T.MeshBasicMaterial({ color: 0x8a5cf0, transparent: true, opacity: 0.5, fog: false }),
    );
    ring.rotation.x = Math.PI / 2 - 0.16;
    orbit.add(ring);
  }
  const PLAT_N = 9;
  const plats = new T.InstancedMesh(
    new T.CylinderGeometry(7, 9, 1.6, 8),
    new T.MeshStandardMaterial({ color: 0x1c2a44, roughness: 0.5, metalness: 0.6, emissive: 0x59d8ff, emissiveIntensity: 0.35 }),
    PLAT_N,
  );
  orbit.add(plats);
  scene.add(orbit);

  // ── city — radial clusters around the spire, warm + cyan districts ──
  const TOWER_N = 150;
  const towerGeo = new T.BoxGeometry(1, 1, 1);
  towerGeo.translate(0, 0.5, 0);
  const warmMat = new T.MeshStandardMaterial({
    color: 0x1a2338, roughness: 0.35, metalness: 0.55,
    emissive: 0xffffff, emissiveMap: windowTexture(T, 0.75), emissiveIntensity: 0.9,
  });
  const coolMat = new T.MeshStandardMaterial({
    color: 0x18243e, roughness: 0.3, metalness: 0.6,
    emissive: 0xffffff, emissiveMap: windowTexture(T, 0.3), emissiveIntensity: 0.85,
  });
  const warmTowers = new T.InstancedMesh(towerGeo, warmMat, TOWER_N);
  const coolTowers = new T.InstancedMesh(towerGeo, coolMat, TOWER_N);
  const m4 = new T.Matrix4(), q = new T.Quaternion(), v = new T.Vector3(), s3 = new T.Vector3();
  const towerCols: { x: number; z: number; r: number; y0: number; y1: number }[] = [];
  let wi = 0, ci = 0;
  for (let i = 0; i < TOWER_N * 2; i++) {
    // radial layout — ring bands at increasing radius around the spire
    const band = i % 4;
    const a = rnd() * Math.PI * 2;
    const d = 55 + band * 42 + rnd() * 34;
    const h = 12 + rnd() * rnd() * (band === 0 ? 110 : 70);
    const w = 4 + rnd() * 9;
    v.set(spirePos.x + Math.cos(a) * d, -42 - rnd() * 8, spirePos.z + Math.sin(a) * d);
    q.setFromAxisAngle(new T.Vector3(0, 1, 0), -a + (rnd() - 0.5) * 0.4);
    s3.set(w, h, w * (0.7 + rnd() * 0.6));
    m4.compose(v, q, s3);
    const cool = i % 3 === 2;
    (cool ? coolTowers : warmTowers).setMatrixAt(cool ? ci++ : wi++, m4);
    towerCols.push({ x: v.x, z: v.z, r: Math.max(s3.x, s3.z) * 0.8 + 10, y0: v.y, y1: v.y + h });
  }
  warmTowers.count = wi; coolTowers.count = ci;
  scene.add(warmTowers, coolTowers);

  // the luminous street grid beneath the towers
  const grid = new T.Mesh(
    new T.CircleGeometry(430, 48),
    new T.MeshBasicMaterial({ map: gridTexture(T), transparent: true, opacity: 0.8, blending: T.AdditiveBlending, depthWrite: false, fog: false }),
  );
  grid.rotation.x = -Math.PI / 2;
  grid.position.set(spirePos.x, -47, spirePos.z);
  scene.add(grid);

  // magenta beacons on the tallest towers
  const beacons = new T.InstancedMesh(
    new T.PlaneGeometry(3, 3),
    new T.MeshBasicMaterial({ map: softSprite(T, 0.3, 0.9, 0.9, 0.5), color: 0xff4fa8, transparent: true, blending: T.AdditiveBlending, depthWrite: false }),
    16,
  );
  const tall = towerCols.filter((c) => c.y1 > 40).slice(0, 16);
  tall.forEach((c, i) => { m4.makeTranslation(c.x, c.y1 + 2, c.z); beacons.setMatrixAt(i, m4); });
  beacons.count = tall.length;
  scene.add(beacons);

  // ── floating isles — rocky flat-shaded masses, warm-lit beneath.
  //    The "dark discs" defect was threefold: deep-navy fog ate the
  //    distance cue, the key sun sat fully behind them, and the
  //    material carried no lit edge. Dawn fog + frontal fill + a
  //    rim-caught edge pass fix all three. ──
  const ISLE_N = 9;
  const isleGeo = new T.DodecahedronGeometry(1, 0);
  isleGeo.scale(1, 0.72, 1);
  isleGeo.computeVertexNormals();
  const isles = new T.InstancedMesh(isleGeo,
    new T.MeshStandardMaterial({ color: 0x5a6284, roughness: 0.75, metalness: 0.15, flatShading: true, emissive: 0x7a4520, emissiveIntensity: 0.35 }), ISLE_N);
  // warm lit edges — the silhouette reads as a place, not a hole
  const isleEdges = new T.InstancedMesh(
    new T.EdgesGeometry(isleGeo, 18),
    new T.LineBasicMaterial({ color: 0xffcf9a, transparent: true, opacity: 0.55 }),
    ISLE_N,
  );
  const isleTops: [number, number, number, number][] = [];
  for (let i = 0; i < ISLE_N; i++) {
    const a = rnd() * Math.PI * 2, d = 130 + rnd() * 240;
    const r = 7 + rnd() * 13;
    v.set(Math.cos(a) * d, 6 + rnd() * 70, -140 + Math.sin(a) * d);
    s3.set(r, r * 0.85, r); q.setFromAxisAngle(new T.Vector3(0, 1, 0), rnd() * Math.PI);
    m4.compose(v, q, s3);
    isles.setMatrixAt(i, m4);
    isleEdges.setMatrixAt(i, m4);
    isleTops.push([v.x, v.y + r * 0.6, v.z, r]);
  }
  scene.add(isles, isleEdges);
  // underglow — the horizon light catching each isle's underside.
  // billboards: an underside glow must face the camera to be seen
  const glowTex = softSprite(T, 0.3, 0.8, 0.9, 0.35);
  isleTops.forEach(([ix, iy, iz, ir]) => {
    const g = new T.Sprite(new T.SpriteMaterial({
      map: glowTex, color: 0xff9a5c, transparent: true, opacity: 0.45,
      blending: T.AdditiveBlending, depthWrite: false,
    }));
    g.position.set(ix, iy - ir * 0.9, iz);
    g.scale.set(ir * 2.4, ir * 1.1, 1);
    scene.add(g);
  });

  const crowns = new T.InstancedMesh(
    new T.CylinderGeometry(0.5, 0.8, 1, 6),
    new T.MeshStandardMaterial({ color: 0x39435f, roughness: 0.55, metalness: 0.5, emissive: 0xffc890, emissiveMap: windowTexture(T, 0.8), emissiveIntensity: 0.7 }),
    30,
  );
  for (let i = 0; i < 30; i++) {
    const [ix, iy, iz, ir] = isleTops[i % isleTops.length];
    const h = 2.5 + rnd() * 9, r = 0.8 + rnd() * 1.6;
    v.set(ix + (rnd() - 0.5) * ir * 0.8, iy + h / 2, iz + (rnd() - 0.5) * ir * 0.8);
    s3.set(r, h, r); q.identity();
    m4.compose(v, q, s3);
    crowns.setMatrixAt(i, m4);
  }
  scene.add(crowns);

  // ── cloud deck — two drifting depths around and below the city ──
  const cloudTex = softSprite(T, 0.4, 0.55, 0.9, 0.2);
  const clouds: InstanceType<THREE['Sprite']>[] = [];
  for (let i = 0; i < 26; i++) {
    const near = i < 9;
    const s = new T.Sprite(new T.SpriteMaterial({
      map: cloudTex, transparent: true, depthWrite: false,
      color: near ? 0x8fa4d8 : 0x55679c,
      opacity: near ? 0.5 : 0.38,
    }));
    const a = rnd() * Math.PI * 2, d = near ? 60 + rnd() * 160 : 180 + rnd() * 320;
    s.position.set(Math.cos(a) * d, near ? -30 + rnd() * 26 : -44 + rnd() * 14, Math.sin(a) * d - 80);
    const sc = near ? 110 + rnd() * 150 : 180 + rnd() * 240;
    s.scale.set(sc, sc * 0.34, 1);
    s.userData.drift = 0.4 + rnd() * 1.1;
    scene.add(s); clouds.push(s);
  }

  // horizon — a wide luminous band, plus the warm focal sun
  const haze = new T.Sprite(new T.SpriteMaterial({
    map: softSprite(T, 0.5, 0.7, 0.95, 0.3), color: 0xff9a6a,
    transparent: true, opacity: 0.55, blending: T.AdditiveBlending, depthWrite: false, fog: false,
  }));
  haze.position.set(0, -26, -700);
  haze.scale.set(1600, 190, 1);
  scene.add(haze);
  const sun = new T.Sprite(new T.SpriteMaterial({
    map: softSprite(T, 0.3, 1, 0.85, 0.55), color: 0xffc98a,
    transparent: true, opacity: 0.95, blending: T.AdditiveBlending, depthWrite: false, fog: false,
  }));
  sun.position.set(-90, -18, -640);
  sun.scale.set(700, 380, 1);
  scene.add(sun);
  const sunCore = new T.Sprite(new T.SpriteMaterial({
    map: softSprite(T, 0.2, 1, 0.7, 0.6), color: 0xfff1d8,
    transparent: true, opacity: 0.9, blending: T.AdditiveBlending, depthWrite: false, fog: false,
  }));
  sunCore.position.set(-90, -10, -640);
  sunCore.scale.set(220, 160, 1);
  scene.add(sunCore);

  // ── craft — lit slivers + short additive trails on lane paths ──
  const CRAFT_N = 30;
  const craft = new T.InstancedMesh(
    new T.BoxGeometry(2.6, 0.3, 0.7),
    new T.MeshBasicMaterial({ color: 0xcfe4ff }),
    CRAFT_N,
  );
  const trails = new T.InstancedMesh(
    new T.PlaneGeometry(9, 0.5),
    new T.MeshBasicMaterial({ color: 0x6fc4ff, transparent: true, opacity: 0.4, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }),
    CRAFT_N,
  );
  const craftPath = Array.from({ length: CRAFT_N }, (_, i) => ({
    r: 70 + rnd() * 240, h: -6 + rnd() * 90, ph: rnd() * Math.PI * 2,
    sp: (0.010 + rnd() * 0.022) * (i % 2 ? 1 : -1),
    cx: spirePos.x + (rnd() - 0.5) * 80, cz: spirePos.z + (rnd() - 0.5) * 80,
    warm: rnd() < 0.35,
  }));
  craftPath.forEach((c, i) => {
    craft.setColorAt(i, new T.Color(c.warm ? 0xffd9a0 : 0x9fd4ff));
  });
  scene.add(craft, trails);

  // ── camera — the hero frame is the spire against the horizon ──
  const camera = new T.PerspectiveCamera(60, 1, 0.1, 1400);
  const splinePts = [
    new T.Vector3(150, 34, 150),
    new T.Vector3(-170, 40, 60),
    new T.Vector3(-230, 55, -120),
    new T.Vector3(-40, 80, -330),
    new T.Vector3(190, 95, -260),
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
  for (let iter = 0; iter < 14; iter++) {
    spline.updateArcLengths();
    let violations = 0;
    for (let i = 0; i <= 60; i++) {
      const s = spline.getPointAt(i / 60);
      const c = hit(s.x, s.y, s.z);
      if (!c) continue;
      violations++;
      let best = 0, bd = Infinity;
      splinePts.forEach((cp, j) => { const d = cp.distanceTo(s); if (d < bd) { bd = d; best = j; } });
      splinePts[best].x += c.dx * (c.push + 4);
      splinePts[best].z += c.dz * (c.push + 4);
      splinePts[best].y += c.yPush;
    }
    if (!violations) break;
    if (iter === 13) console.warn('[intro] camera path still near geometry:', violations);
  }
  for (const p of splinePts) p.y = Math.max(16, Math.min(100, p.y));

  // the look target orbits the spire — always the focal point
  const look = new T.CatmullRomCurve3([
    new T.Vector3(spirePos.x, 60, spirePos.z),
    new T.Vector3(spirePos.x - 30, 90, spirePos.z),
    new T.Vector3(spirePos.x, 120, spirePos.z),
    new T.Vector3(spirePos.x + 40, 80, spirePos.z),
    new T.Vector3(spirePos.x, 40, spirePos.z + 60),
  ]);

  let progress = 0, reveal = 0, t = 0, dead = false, raf = 0;
  let frame = 0;

  // ── lens pass — the headset's optics as a single fullscreen shader.
  //    Barrel distortion, chromatic fringe, focus blur, lens vignette,
  //    internal glare, gasket light leak, display boot gain — all
  //    uniforms on one quad. Only active while the headset seats and
  //    the display boots; the world renders direct after. ──
  const rt = new T.WebGLRenderTarget(4, 4);
  const lensScene = new T.Scene();
  const lensCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const lens = { distort: 0, ca: 0, blur: 0, vig: 0, glare: 0, leak: 0, gain: 1 };
  const lensMat = new T.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: rt.texture },
      uRes: { value: new T.Vector2(1, 1) },
      uDistort: { value: 0 }, uCA: { value: 0 }, uBlur: { value: 0 },
      uVig: { value: 0 }, uGlare: { value: 0 }, uLeak: { value: 0 }, uGain: { value: 1 },
    },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      precision highp float;
      varying vec2 vUv;
      uniform sampler2D tDiffuse;
      uniform vec2 uRes;
      uniform float uDistort, uCA, uBlur, uVig, uGlare, uLeak, uGain;
      void main() {
        vec2 cc = vUv - 0.5;
        cc.x *= uRes.x / uRes.y;
        float r2 = dot(cc, cc);
        vec2 d = cc * (1.0 + uDistort * 0.42 * r2);   // barrel — grows with radius²
        d.x /= (uRes.x / uRes.y);
        vec2 uv = d + 0.5;
        vec2 px = 1.0 / uRes;
        float b = uBlur * 7.0;
        // 9-tap tent blur — the focus rack
        vec3 col = texture2D(tDiffuse, uv).rgb * 0.20;
        col += texture2D(tDiffuse, uv + px * vec2( b,  0.0)).rgb * 0.11;
        col += texture2D(tDiffuse, uv + px * vec2(-b,  0.0)).rgb * 0.11;
        col += texture2D(tDiffuse, uv + px * vec2( 0.0,  b)).rgb * 0.11;
        col += texture2D(tDiffuse, uv + px * vec2( 0.0, -b)).rgb * 0.11;
        col += texture2D(tDiffuse, uv + px * vec2( b,  b) * 0.7).rgb * 0.09;
        col += texture2D(tDiffuse, uv + px * vec2(-b,  b) * 0.7).rgb * 0.09;
        col += texture2D(tDiffuse, uv + px * vec2( b, -b) * 0.7).rgb * 0.09;
        col += texture2D(tDiffuse, uv + px * vec2(-b, -b) * 0.7).rgb * 0.09;
        // chromatic aberration — radial channel split, periphery only
        vec2 off = normalize(d + 1e-5) * uCA * (0.0012 + r2 * 0.011);
        col = vec3(mix(col.r, texture2D(tDiffuse, uv + off).r, min(1.0, uCA * 3.0)),
                   col.g,
                   mix(col.b, texture2D(tDiffuse, uv - off).b, min(1.0, uCA * 3.0)));
        col *= uGain;                                    // display boot gain
        col += col * col * uGlare * 0.35;                // highlights bloom slightly
        float gl = smoothstep(0.5, 0.0, length(cc - vec2(0.16, -0.10)));
        col += vec3(0.32, 0.40, 0.62) * gl * uGlare * 0.35;  // internal lens glare
        float vig = smoothstep(0.98, 0.52, length(cc * vec2(1.0, 1.30)));
        col *= mix(1.0, vig, uVig);                      // lens-edge vignette
        float leak = smoothstep(-0.18, -0.5, cc.y);      // light at the gasket edge
        col += vec3(1.0, 0.68, 0.38) * leak * uLeak * 0.30;
        gl_FragColor = vec4(col, 1.0);
      }`,
    depthTest: false, depthWrite: false,
  });
  const lensQuad = new T.Mesh(new T.PlaneGeometry(2, 2), lensMat);
  lensQuad.frustumCulled = false;
  lensScene.add(lensQuad);
  const dbSize = new T.Vector2();
  const lensOn = () =>
    lens.distort > 0.001 || lens.ca > 0.001 || lens.blur > 0.001 ||
    lens.vig > 0.001 || lens.glare > 0.001 || lens.leak > 0.001 || lens.gain < 0.999;

  // head micro-motion — breathing + weight settle. Amplitude is small
  // and constant-rate so it reads as a body, not camera drift.
  let breath = 0, dip = 0, drawCalls = 0;

  const resize = () => {
    const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.getDrawingBufferSize(dbSize);
    rt.setSize(dbSize.x, dbSize.y);
    lensMat.uniforms.uRes.value.copy(dbSize);
  };
  resize();
  window.addEventListener('resize', resize);

  const render = () => {
    t += 1 / 60;
    const p = opts.mobile || opts.reduced ? 0 : progress;
    const pos = spline.getPointAt(Math.min(1, Math.max(0, p)));
    const tgt = look.getPointAt(Math.min(1, Math.max(0, p * 0.92)));
    const drift = opts.reduced ? 0 : 1;
    // breathing — a slow ~4 s cycle plus a faint sway; the dip is the
    // headset's weight settling (one-shot, driven by the entry timeline)
    const br = breath * drift;
    camera.position.set(
      pos.x + Math.sin(t * 0.14) * 2.6 * drift + Math.sin(t * 0.55) * 0.22 * br,
      pos.y + Math.sin(t * 0.11 + 2) * 1.8 * drift + Math.sin(t * 1.55) * 0.14 * br - dip * 0.9,
      pos.z + Math.cos(t * 0.09) * 2.2 * drift,
    );
    camera.lookAt(tgt);
    camera.rotateZ(Math.sin(t * 0.4 + 0.8) * 0.006 * br); // faint roll with the breath

    // the world breathes — orbit platforms, drifting craft + clouds
    orbit.rotation.y = t * 0.05;
    for (let i = 0; i < PLAT_N; i++) {
      const a = (i / PLAT_N) * Math.PI * 2;
      const bob = Math.sin(t * 0.4 + i * 1.7) * 1.4;
      m4.makeTranslation(Math.cos(a) * 74, bob, Math.sin(a) * 74);
      plats.setMatrixAt(i, m4);
    }
    plats.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < CRAFT_N; i++) {
      const c = craftPath[i];
      const a = c.ph + t * c.sp;
      v.set(c.cx + Math.cos(a) * c.r, c.h + Math.sin(t * 0.3 + i) * 1.6, c.cz + Math.sin(a) * c.r);
      q.setFromAxisAngle(new T.Vector3(0, 1, 0), -a + Math.PI / 2);
      s3.set(1, 1, 1);
      m4.compose(v, q, s3);
      craft.setMatrixAt(i, m4);
      v.x -= Math.sin(-a + Math.PI / 2) * 5.5; v.z -= Math.cos(-a + Math.PI / 2) * 5.5;
      m4.compose(v, q, s3);
      trails.setMatrixAt(i, m4);
    }
    craft.instanceMatrix.needsUpdate = true;
    trails.instanceMatrix.needsUpdate = true;

    for (const s of clouds) {
      s.position.x += Math.sin(t * 0.02 + s.position.y) * s.userData.drift * 0.02;
    }

    const r = Math.min(1, reveal);
    renderer.toneMappingExposure = 0.15 + r * 0.95;
    (scene.fog as InstanceType<THREE['FogExp2']>).density = 0.006 - r * 0.0034;
    scene.backgroundIntensity = 0.12 + r * 0.78;

    if (lensOn()) {
      renderer.setRenderTarget(rt);
      renderer.render(scene, camera);
      drawCalls = renderer.info.render.calls + 1;
      const u = lensMat.uniforms;
      u.uDistort.value = lens.distort; u.uCA.value = lens.ca;
      u.uBlur.value = lens.blur; u.uVig.value = lens.vig;
      u.uGlare.value = lens.glare; u.uLeak.value = lens.leak;
      u.uGain.value = lens.gain;
      renderer.setRenderTarget(null);
      renderer.render(lensScene, lensCam);
    } else {
      renderer.render(scene, camera);
      drawCalls = renderer.info.render.calls;
    }
    // perf overlay hook — renderers report draw calls here
    (window as unknown as { __PERF?: { draws?: (n: number) => void } }).__PERF?.draws?.(drawCalls);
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
    setLens(p) { Object.assign(lens, p); if (opts.reduced) render(); },
    setBreath(b) { breath = Math.max(0, Math.min(1, b)); },
    setDip(d) { dip = Math.max(0, Math.min(1, d)); },
    stats: () => ({ drawCalls: drawCalls || renderer.info.render.calls, lens: { ...lens }, fov: camera.fov }),
    dispose() {
      dead = true; cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      rt.dispose(); lensMat.dispose(); lensQuad.geometry.dispose();
      renderer.dispose();
      scene.traverse((o) => {
        const m = o as unknown as { geometry?: { dispose(): void }; material?: { dispose(): void } | { dispose(): void }[] };
        m.geometry?.dispose();
        if (Array.isArray(m.material)) m.material.forEach((x) => x.dispose()); else m.material?.dispose();
      });
    },
  };
}

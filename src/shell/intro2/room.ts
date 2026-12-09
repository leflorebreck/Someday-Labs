// ACT 1 ROOM — the fallback authored interior (the founder's splat
// capture is still unrecorded; a .ply/.spz drops in behind this
// module's interface when it exists). 5 a.m. blue hour: a desk by
// a tall window, mountains black outside, one warm lamp. On the
// desk: the open notebook with its pencil sketch of a house facing
// east, a ceramic cup, and the visor.

import type { THREE } from '../../space/render';
import { createVisor, type VisorHandle } from './visor';

const seed = (n: number) => { let s = n >>> 0 || 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; };

// dark oak floor planks
function oakFloor(T: THREE, size = 512) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d')!;
  const rnd = seed(41);
  g.fillStyle = '#3a2f26'; g.fillRect(0, 0, size, size);
  const pw = size / 5;
  for (let p = 0; p < 5; p++) {
    g.fillStyle = `rgb(${52 + rnd() * 14 | 0},${40 + rnd() * 10 | 0},${30 + rnd() * 8 | 0})`;
    g.fillRect(p * pw + 1, 0, pw - 2, size);
    for (let i = 0; i < 90; i++) {
      g.strokeStyle = `rgba(${rnd() > 0.5 ? '96,78,58' : '38,28,20'},${0.05 + rnd() * 0.09})`;
      g.lineWidth = 0.6 + rnd();
      const x = p * pw + rnd() * pw, y0 = rnd() * size;
      g.beginPath(); g.moveTo(x, y0); g.bezierCurveTo(x + 6, y0 + 60, x - 6, y0 + 120, x + 3, y0 + 200); g.stroke();
    }
  }
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace; t.wrapS = t.wrapT = T.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

// the notebook — open pages, ruled lines, the pencil sketch of a
// house facing east. Content drawn at 1024.
function notebookTex(T: THREE) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
  const g = c.getContext('2d')!;
  const rnd = seed(97);
  g.fillStyle = '#e9e4d8'; g.fillRect(0, 0, 1024, 512);
  // page tone + gutter shadow
  const gr = g.createLinearGradient(500, 0, 524, 0);
  gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.5, 'rgba(60,50,40,.28)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(492, 0, 48, 512);
  // faint rules
  g.strokeStyle = 'rgba(110,120,150,.16)'; g.lineWidth = 1;
  for (let y = 40; y < 500; y += 26) { g.beginPath(); g.moveTo(30, y); g.lineTo(494, y); g.stroke(); }
  // pencil sketch, right page: a house facing east — loose strokes,
  // some doubled like real pencil searching
  const sketch = (fn: () => void) => {
    for (const [a, dx, dy] of [[0.42, 0, 0], [0.14, 1.5, 1]] as const) {
      g.save(); g.translate(dx, dy); g.globalAlpha = a;
      g.strokeStyle = '#4c4a46'; g.lineWidth = 1.6; fn(); g.restore();
    }
    g.globalAlpha = 1;
  };
  sketch(() => {
    // floor line + cantilevered volume
    g.beginPath(); g.moveTo(600, 400); g.lineTo(950, 400); g.stroke();
    g.beginPath(); g.moveTo(640, 400); g.lineTo(640, 320); g.lineTo(860, 320); g.lineTo(860, 400); g.stroke();
    // the glass face — vertical mullion hints
    for (const x of [700, 760, 820]) { g.beginPath(); g.moveTo(x, 320); g.lineTo(x, 400); g.stroke(); }
    // roof overhang
    g.beginPath(); g.moveTo(630, 314); g.lineTo(870, 314); g.stroke();
    // the cliff
    g.beginPath(); g.moveTo(690, 400); g.lineTo(640, 480); g.stroke();
    g.beginPath(); g.moveTo(810, 400); g.lineTo(850, 470); g.stroke();
  });
  sketch(() => {
    // the sun, east — small circle, an arrow label-scribble
    g.beginPath(); g.arc(900, 250, 26, 0, 7); g.stroke();
    for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2; g.beginPath(); g.moveTo(900 + Math.cos(a) * 32, 250 + Math.sin(a) * 32); g.lineTo(900 + Math.cos(a) * 40, 250 + Math.sin(a) * 40); g.stroke(); }
  });
  // a couple of handwriting-ish gesture lines
  g.strokeStyle = 'rgba(70,66,60,.3)'; g.lineWidth = 1.2;
  for (let i = 0; i < 4; i++) {
    g.beginPath(); let x = 620, y = 70 + i * 26;
    g.moveTo(x, y);
    for (let k = 0; k < 8; k++) { x += 30 + rnd() * 22; g.lineTo(x, y + (rnd() - 0.5) * 8); }
    g.stroke();
  }
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// the 5 a.m. world outside the window — deep blue hour, the ridge
// still black, the east just beginning to warm at the horizon
function windowView(T: THREE) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 768;
  const g = c.getContext('2d')!;
  const sky = g.createLinearGradient(0, 0, 0, 768);
  sky.addColorStop(0, '#17263f');
  sky.addColorStop(0.45, '#2d4568');
  sky.addColorStop(0.68, '#4d6484');
  sky.addColorStop(0.80, '#8a7c6e');
  sky.addColorStop(0.86, '#c08a58');
  sky.addColorStop(0.90, '#5c5460');
  sky.addColorStop(1, '#1e1e2a');
  g.fillStyle = sky; g.fillRect(0, 0, 1024, 768);
  // a few fading stars high up
  const rnd = seed(7);
  for (let i = 0; i < 60; i++) {
    g.fillStyle = `rgba(230,235,245,${0.12 + rnd() * 0.4})`;
    g.fillRect(rnd() * 1024, rnd() * 300, 1.2, 1.2);
  }
  // the black ridge — two layered silhouettes
  g.fillStyle = '#1a212e';
  g.beginPath(); g.moveTo(0, 700);
  for (let x = 0; x <= 1024; x += 32) g.lineTo(x, 640 - Math.sin(x * 0.012) * 40 - (x % 97) * 0.14);
  g.lineTo(1024, 768); g.lineTo(0, 768); g.fill();
  g.fillStyle = '#10151f';
  g.beginPath(); g.moveTo(0, 768);
  for (let x = 0; x <= 1024; x += 40) g.lineTo(x, 720 - Math.abs(Math.sin(x * 0.02 + 2)) * 70);
  g.lineTo(1024, 768); g.fill();
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  return t;
}

export interface RoomHandle {
  scene: InstanceType<THREE['Scene']>;
  visor: VisorHandle;
  /** visor center world pos — the Act-2 approach target */
  visorPos: InstanceType<THREE['Vector3']>;
  dispose(): void;
}

export function createRoom(T: THREE): RoomHandle {
  const scene = new T.Scene();
  const disposables: { dispose(): void }[] = [];
  const track = <U extends { dispose(): void }>(x: U): U => (disposables.push(x), x);
  scene.background = new T.Color(0x07080c);

  // ── light: warm lamp pool + cool pre-dawn through the window.
  //    physical units — a small table lamp is ~40–60 cd at these
  //    distances; ambient reads as sky bounce off the walls ──
  const lampLight = new T.PointLight(0xffb46a, 22, 9, 2.0);
  lampLight.position.set(0.55, 1.05, 0.62);
  scene.add(lampLight);
  const cool = new T.DirectionalLight(0x8fa3c8, 0.95);
  cool.position.set(6, 2.4, 0);
  cool.target.position.set(0.4, 0.9, 0);
  scene.add(cool, cool.target);
  scene.add(new T.HemisphereLight(0x2c3a58, 0x1c1813, 0.9));

  // ── shell: floor, walls, ceiling ──
  const floorT = oakFloor(T); disposables.push(floorT);
  floorT.repeat.set(2, 1.4);
  const floor = new T.Mesh(track(new T.PlaneGeometry(5.4, 3.4)),
    track(new T.MeshStandardMaterial({ map: floorT, roughness: 0.7, metalness: 0.02 })));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(-0.3, 0, 0);
  scene.add(floor);

  const wallMat = track(new T.MeshStandardMaterial({ color: 0x2e2b28, roughness: 0.94 }));
  const mk = (w: number, h: number, x: number, y: number, z: number, ry: number, mat = wallMat) => {
    const m = new T.Mesh(track(new T.PlaneGeometry(w, h)), mat);
    m.position.set(x, y, z); m.rotation.y = ry;
    scene.add(m); return m;
  };
  // west (behind camera), north, south, ceiling
  mk(5.4, 2.9, -2.9, 1.45, 0, Math.PI / 2);
  mk(5.4, 2.9, -0.3, 1.45, -1.7, 0);
  mk(5.4, 2.9, -0.3, 1.45, 1.7, Math.PI);
  const ceil = new T.Mesh(track(new T.PlaneGeometry(5.4, 3.4)), wallMat);
  ceil.rotation.x = Math.PI / 2;
  ceil.position.set(-0.3, 2.88, 0);
  scene.add(ceil);

  // ── east wall — the tall window. Four slabs around the opening ──
  const WALLX = 1.55;
  const winW = 1.6, winH = 2.3, winY = 1.35;   // opening, centered z=0
  const eMat = track(new T.MeshStandardMaterial({ color: 0x32302c, roughness: 0.94 }));
  // the wall builds as four slabs around the opening
  const slabs: [number, number, number, number][] = [
    // [w, h, y, z]
    [3.4, 2.9 - (winY + winH / 2), (2.9 + winY + winH / 2) / 2, 0],           // above
    [3.4, winY - winH / 2, (winY - winH / 2) / 2, 0],                          // below
    [(3.4 - winW) / 2, winH, winY, -(winW / 2 + (3.4 - winW) / 4)],            // south of window
    [(3.4 - winW) / 2, winH, winY, winW / 2 + (3.4 - winW) / 4],               // north
  ];
  for (const [w, h, y, z] of slabs) {
    const s = new T.Mesh(track(new T.PlaneGeometry(w, h)), eMat);
    s.position.set(WALLX, y, z); s.rotation.y = -Math.PI / 2;
    scene.add(s);
  }
  // window frame — slim dark metal
  const frameMat = track(new T.MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.5, metalness: 0.7 }));
  const fr = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const m = new T.Mesh(track(new T.BoxGeometry(w, h, d)), frameMat);
    m.position.set(x, y, z); scene.add(m);
  };
  fr(0.06, winH + 0.1, 0.08, WALLX, winY, -winW / 2 - 0.04);
  fr(0.06, winH + 0.1, 0.08, WALLX, winY, winW / 2 + 0.04);
  fr(0.06, 0.08, winW + 0.16, WALLX, winY + winH / 2 + 0.04, 0);
  fr(0.06, 0.08, winW + 0.16, WALLX, winY - winH / 2 - 0.04, 0);
  fr(0.03, winH, 0.05, WALLX, winY, 0);          // center mullion
  // the view plane — the painted 5 a.m. world
  const viewT = windowView(T); disposables.push(viewT);
  const view = new T.Mesh(track(new T.PlaneGeometry(9, 6.6)),
    track(new T.MeshBasicMaterial({ map: viewT })));
  view.position.set(WALLX + 7.5, 2.1, 0);
  view.rotation.y = -Math.PI / 2;
  scene.add(view);
  // a hint of glass — barely-there reflective pane
  const pane = new T.Mesh(track(new T.PlaneGeometry(winW, winH)),
    track(new T.MeshPhysicalMaterial({ color: 0x8fa8c8, transparent: true, opacity: 0.05, roughness: 0.05, metalness: 0 })));
  pane.position.set(WALLX - 0.02, winY, 0); pane.rotation.y = -Math.PI / 2;
  scene.add(pane);

  // ── the desk — oak slab, black steel legs, against the window ──
  const deskMat = track(new T.MeshStandardMaterial({ map: oakFloor(T, 256), roughness: 0.55 }));
  const desk = new T.Mesh(track(new T.BoxGeometry(0.9, 0.035, 1.7)), deskMat);
  desk.position.set(0.95, 0.74, 0.05);
  scene.add(desk);
  const legMat = track(new T.MeshStandardMaterial({ color: 0x191a1d, roughness: 0.5, metalness: 0.8 }));
  for (const [lx, lz] of [[0.58, -0.75], [0.58, 0.8], [1.32, -0.75], [1.32, 0.8]]) {
    const l = new T.Mesh(track(new T.BoxGeometry(0.035, 0.72, 0.035)), legMat);
    l.position.set(lx, 0.36, lz + 0.05);
    scene.add(l);
  }

  // ── the lamp — small, warm, the only lit thing ──
  const lampBase = new T.Mesh(track(new T.CylinderGeometry(0.055, 0.07, 0.02, 16)), legMat);
  lampBase.position.set(0.6, 0.77, 0.62);
  scene.add(lampBase);
  const lampStem = new T.Mesh(track(new T.CylinderGeometry(0.008, 0.008, 0.3, 8)), legMat);
  lampStem.position.set(0.6, 0.91, 0.62);
  lampStem.rotation.z = 0.28;
  scene.add(lampStem);
  const shadeMat = track(new T.MeshStandardMaterial({
    color: 0x2a2622, emissive: 0xffb46a, emissiveIntensity: 1.5, side: T.DoubleSide, roughness: 0.9,
  }));
  const shade = new T.Mesh(track(new T.ConeGeometry(0.085, 0.11, 20, 1, true)), shadeMat);
  shade.position.set(0.66, 1.06, 0.62);
  shade.rotation.z = 0.9;
  scene.add(shade);
  const bulb = new T.Mesh(track(new T.SphereGeometry(0.018, 10, 8)),
    track(new T.MeshStandardMaterial({ color: 0x000000, emissive: 0xffcf90, emissiveIntensity: 5 })));
  bulb.position.set(0.68, 1.04, 0.62);
  scene.add(bulb);

  // ── the notebook — open, the house sketch on the right page ──
  const nbT = notebookTex(T); disposables.push(nbT);
  const nb = new T.Group();
  const pageGeoL = track(new T.PlaneGeometry(0.21, 0.30));
  const pageGeoR = track(new T.PlaneGeometry(0.21, 0.30));
  const nbMat = track(new T.MeshStandardMaterial({ map: nbT, roughness: 0.92 }));
  // texture maps the whole spread: left page = tex x 0..0.5
  const pl = new T.Mesh(pageGeoL, nbMat);
  pl.rotation.x = -Math.PI / 2; pl.rotation.z = 0.035;
  pl.position.set(-0.104, 0.004, 0);
  const pr = new T.Mesh(pageGeoR, nbMat);
  pr.rotation.x = -Math.PI / 2; pr.rotation.z = -0.035;
  pr.position.set(0.104, 0.004, 0);
  // split UVs: left page samples x∈[0,0.5], right x∈[0.5,1]
  const luv = pageGeoL.attributes.uv!, ruv = pageGeoR.attributes.uv!;
  for (let i = 0; i < luv.count; i++) luv.setX(i, luv.getX(i) * 0.5);
  for (let i = 0; i < ruv.count; i++) ruv.setX(i, 0.5 + ruv.getX(i) * 0.5);
  nb.add(pl, pr);
  const cover = new T.Mesh(track(new T.BoxGeometry(0.44, 0.008, 0.31)),
    track(new T.MeshStandardMaterial({ color: 0x35322d, roughness: 0.8 })));
  nb.add(cover);
  nb.position.set(0.78, 0.758, -0.28);
  nb.rotation.y = 0.32;
  scene.add(nb);

  // pencil — a thin cedar cylinder on the page
  const pencil = new T.Mesh(track(new T.CylinderGeometry(0.0035, 0.0035, 0.17, 6)),
    track(new T.MeshStandardMaterial({ color: 0x9a7a4a, roughness: 0.7 })));
  pencil.position.set(0.83, 0.768, -0.36);
  pencil.rotation.set(Math.PI / 2, 0, 0.5);
  scene.add(pencil);

  // ── the ceramic cup ──
  const cupPts: InstanceType<THREE['Vector2']>[] = [];
  for (const [r, y] of [[0.032, 0], [0.04, 0.005], [0.045, 0.04], [0.043, 0.085], [0.041, 0.095]] as const)
    cupPts.push(new T.Vector2(r, y));
  const cup = new T.Mesh(track(new T.LatheGeometry(cupPts, 24)),
    track(new T.MeshStandardMaterial({ color: 0xd8cfc0, roughness: 0.35, side: T.DoubleSide })));
  cup.position.set(1.14, 0.76, 0.36);
  scene.add(cup);
  const coffee = new T.Mesh(track(new T.CircleGeometry(0.038, 20)),
    track(new T.MeshStandardMaterial({ color: 0x1c1210, roughness: 0.15 })));
  coffee.rotation.x = -Math.PI / 2;
  coffee.position.set(1.14, 0.845, 0.36);
  scene.add(coffee);

  // ── the visor — standing on the desk, front pane toward the west ──
  const visor = createVisor(T);
  visor.group.position.set(1.02, 0.855, -0.12);
  visor.group.rotation.y = Math.PI;          // glass front faces the camera (west)
  visor.group.rotation.z = -0.16;            // a slight lean back onto its rim
  scene.add(visor.group);

  return {
    scene, visor,
    visorPos: visor.group.position.clone(),
    dispose() {
      disposables.forEach((d) => d.dispose());
      visor.dispose();
    },
  };
}

// THE VISOR — Someday's own design (§9: not Vision Pro, not Quest,
// not the film's). One curved band of brushed titanium, an ivory
// fabric interface, dark curved glass — a jewelry-weight halo, not
// a face brick. Curved shells from open cylinder segments; the
// fabric weave is a real canvas texture.

import type { THREE } from '../../space/render';
import { brushed } from '../lookdev/textures';

// ivory knit — fine horizontal rib + stitch noise
function knitTex(T: THREE, size = 256) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ece5d8'; g.fillRect(0, 0, size, size);
  let s = 31;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let y = 0; y < size; y += 3) {
    g.strokeStyle = `rgba(${y % 6 === 0 ? '198,188,170' : '248,244,234'},${0.5 + rnd() * 0.4})`;
    g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(0, y + rnd() * 1.5); g.lineTo(size, y + rnd() * 1.5); g.stroke();
  }
  for (let i = 0; i < 1800; i++) {
    g.fillStyle = `rgba(${rnd() > 0.5 ? '255,252,244' : '172,160,140'},${0.05 + rnd() * 0.07})`;
    g.fillRect(rnd() * size, rnd() * size, 1.4, 1.4);
  }
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  t.wrapS = t.wrapT = T.RepeatWrapping;
  return t;
}

export interface VisorHandle {
  group: InstanceType<THREE['Group']>;
  /** the inner rim used for the Act-2 put-on — a separate dark shell */
  rim: InstanceType<THREE['Mesh']>;
  dispose(): void;
}

// the visor, modeled in place: band axis vertical, front toward +Z.
// Returned at real scale (≈0.19 m wide); the caller positions/tilts it.
export function createVisor(T: THREE): VisorHandle {
  const g = new T.Group();
  const disposables: { dispose(): void }[] = [];
  const track = <U extends { dispose(): void }>(x: U): U => (disposables.push(x), x);

  const { map: brMap, rough: brRough, metal: brMetal } = brushed(T, 512, '#9a9da3');
  track(brMap); track(brRough); track(brMetal);
  brMap.repeat.set(3, 1); brRough.repeat.set(3, 1);

  const ti = track(new T.MeshStandardMaterial({
    map: brMap, roughnessMap: brRough, metalnessMap: brMetal,
    color: 0xb4b7bd, metalness: 1.0, roughness: 0.9, envMapIntensity: 1.4,
  }));
  const knit = knitTex(T);
  disposables.push(knit);
  const fabric = track(new T.MeshStandardMaterial({
    map: knit, color: 0xf3ede2, roughness: 0.96, metalness: 0,
  }));
  const glass = track(new T.MeshPhysicalMaterial({
    color: 0x101216, roughness: 0.06, metalness: 0.25,
    envMapIntensity: 2.0, clearcoat: 1.0, clearcoatRoughness: 0.06,
  }));

  const R = 0.098;          // band radius (m)
  const front = Math.PI / 2; // cylinder theta 0 is +X; front pane centered on +Z

  // titanium band — one unbroken curved shell, ~240° arc, open at
  // the back (a band, not a helmet)
  const bandArc = 4.1;
  const band = new T.Mesh(
    track(new T.CylinderGeometry(R, R, 0.058, 64, 1, true, front - bandArc / 2, bandArc)),
    ti);
  band.material.side = T.DoubleSide;
  g.add(band);
  // band edges — thin rolled rims top + bottom (the machined detail).
  // Torus lies in XY; rotateX flattens it into XZ where its arc
  // start lands at cylinder-θ = π/2 - arc, so rotateY(arc/2) centers
  // it on the band's front (+X at θ = π/2).
  for (const yy of [0.029, -0.029]) {
    const rim = new T.Mesh(
      track(new T.TorusGeometry(R, 0.0028, 6, 48, bandArc)),
      ti);
    rim.rotateX(Math.PI / 2);
    rim.rotateY(bandArc / 2);
    rim.position.y = yy;
    g.add(rim);
  }
  // the crown crest — a slightly wider brushed panel over the brow
  const crest = new T.Mesh(
    track(new T.CylinderGeometry(R + 0.0035, R + 0.0035, 0.02, 48, 1, true, front - 0.55, 1.1)),
    ti);
  crest.position.y = 0.024;
  crest.material.side = T.DoubleSide;
  g.add(crest);

  // dark curved glass — set inside the front arc
  const gArc = 1.62;
  const pane = new T.Mesh(
    track(new T.CylinderGeometry(R - 0.005, R - 0.005, 0.052, 48, 1, true, front - gArc / 2, gArc)),
    glass);
  pane.material.side = T.DoubleSide;
  g.add(pane);

  // ivory fabric interface — the inner face band, proud of the
  // titanium by a whisper; what the skin would touch
  const iface = new T.Mesh(
    track(new T.CylinderGeometry(R - 0.004, R - 0.004, 0.034, 48, 1, true, front - (bandArc - 0.5) / 2, bandArc - 0.5)),
    fabric);
  iface.material.side = T.BackSide;          // facing inward
  g.add(iface);
  // earpiece ends — rounded caps where the band opens. Cylinder θ:
  // point = (R·sinθ, y, R·cosθ)
  for (const s of [-1, 1]) {
    const a = front - bandArc / 2 + (s < 0 ? 0 : bandArc);
    const cap = new T.Mesh(track(new T.SphereGeometry(0.012, 12, 10)), ti);
    cap.position.set(Math.sin(a) * R, 0, Math.cos(a) * R);
    cap.scale.set(1, 2.2, 1.4);
    g.add(cap);
  }

  // the inner rim — the dark gasket silhouette that enters frame in
  // Act 2's put-on. A flattened torus, backlit by nothing: pure
  // near-black with a soft edge. Sized to envelop the camera.
  const rimMat = track(new T.MeshBasicMaterial({ color: 0x060607, transparent: true, opacity: 0 }));
  const rim = new T.Mesh(track(new T.TorusGeometry(0.085, 0.055, 12, 48)), rimMat);
  rim.scale.set(1.12, 0.78, 1);

  return { group: g, rim, dispose() { disposables.forEach((d) => d.dispose()); } };
}

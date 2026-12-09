// PLATFORM — the Act 3/5 stage. Pale limestone deck over a brushed-
// titanium fascia, a low frameless glass rail (base channel + thin
// top cap, posts at panel joints), tapered pylon dropping into the
// cloud sea. Real PBR maps, real shadows, aerial-patched.

import type { THREE } from '../../space/render';
import type { AerialHandle } from './aerial';
import { stoneDeck, brushed } from './textures';

export interface PlatformHandle { group: InstanceType<THREE['Group']>; dispose(): void }

export function createPlatform(T: THREE, aerial: AerialHandle, opts: {
  w?: number; d?: number; pylonH?: number;
} = {}): PlatformHandle {
  const g = new T.Group();
  const W = opts.w ?? 30, D = opts.d ?? 20;
  const disposables: { dispose(): void }[] = [];
  const track = <U extends { dispose(): void }>(x: U): U => (disposables.push(x), x);

  // ── deck ──
  const { map: stoneMap, rough: stoneRough } = stoneDeck(T);
  track(stoneMap); track(stoneRough);
  stoneMap.repeat.set(W / 4.8, D / 4.8);      // ~4.8 m slabs per tile
  stoneRough.repeat.copy(stoneMap.repeat);
  // uniform roughness — a mapped roughness texture mip-bands at grazing
  // sun angles and reads as blocky patches on the specular fan
  void stoneRough;
  const deckMat = track(new T.MeshPhysicalMaterial({
    map: stoneMap, roughness: 0.94, metalness: 0.0,
    color: 0xf2ece0,
    // the baked-sky PMREM's low mips are coarse enough that grazing-
    // angle Fresnel reflection tiles the deck in blocky patches —
    // damp the env specular; hemisphere + sun still light it. A weak
    // specularIntensity keeps a soft dawn sheen without a razor
    // streak the bloom mips can alias into blocks.
    envMapIntensity: 0.12, specularIntensity: 0.35,
  }));
  const deck = new T.Mesh(track(new T.BoxGeometry(W, 1.1, D)), deckMat);
  deck.position.y = -0.55;
  deck.receiveShadow = true;
  g.add(deck);

  // ── titanium fascia band around the slab edge ──
  const { map: brMap, rough: brRough, metal: brMetal } = brushed(T);
  track(brMap); track(brRough); track(brMetal);
  brMap.repeat.set(6, 1); brRough.repeat.set(6, 1);
  const ti = track(new T.MeshStandardMaterial({
    map: brMap, roughnessMap: brRough, metalnessMap: brMetal,
    color: 0xbfc3c9, roughness: 1.0, metalness: 1.0,
    envMapIntensity: 1.25,
  }));
  const fascia = new T.Mesh(track(new T.BoxGeometry(W + 0.5, 0.55, D + 0.5)), ti);
  fascia.position.y = -1.15;
  // at ~1° sun elevation the fascia lip would throw a ~40 m shadow over the
  // whole deck — receive only, never cast
  fascia.receiveShadow = true;
  g.add(fascia);
  const fascia2 = new T.Mesh(track(new T.BoxGeometry(W + 0.28, 0.12, D + 0.28)), ti);
  // top at −0.03, not flush with the deck top — a coplanar trim face
  // z-fights the deck across its whole span (blocky dark wedge whose
  // diagonal boundary is the deck quad's triangle split). A 3 cm
  // reveal reads as a recessed metal channel instead.
  fascia2.position.y = -0.09;
  g.add(fascia2);

  // ── tapered pylon — the platform is a viewing deck on a spire ──
  const pylon = new T.Mesh(
    track(new T.CylinderGeometry(3.4, 6.5, opts.pylonH ?? 120, 8, 1)),
    ti,
  );
  pylon.position.y = -(opts.pylonH ?? 120) / 2 - 1.4;
  g.add(pylon);

  // ── low glass rail — frameless panels, titanium base channel + cap ──
  const rail = new T.Group();
  const railH = 1.05, panelT = 0.018;
  const glassMat = track(new T.MeshPhysicalMaterial({
    color: 0xdfe8ee, transparent: true, opacity: 0.16,
    roughness: 0.04, metalness: 0.0, envMapIntensity: 1.6,
    side: T.DoubleSide, depthWrite: false,
    clearcoat: 0.6, clearcoatRoughness: 0.1,
  }));
  const channelMat = ti;

  const run = (x0: number, z0: number, x1: number, z1: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const mid = new T.Vector3((x0 + x1) / 2, 0, (z0 + z1) / 2);
    const yaw = Math.atan2(z1 - z0, x1 - x0);
    // base channel
    const ch = new T.Mesh(track(new T.BoxGeometry(len, 0.14, 0.09)), channelMat);
    ch.position.copy(mid).setY(0.07);
    ch.rotation.y = -yaw;
    // at ~1° sun elevation the channel's ribbon shadow smears ~7 m of
    // grazing-incidence depth comparisons into striped acne bands —
    // a thin titanium rail throws no legible dawn shadow anyway
    rail.add(ch);
    // glass panel
    const glass = new T.Mesh(track(new T.BoxGeometry(len, railH, panelT)), glassMat);
    glass.position.copy(mid).setY(0.14 + railH / 2);
    glass.rotation.y = -yaw;
    rail.add(glass);
    // slim posts at ~1.8 m joints
    const nP = Math.max(2, Math.round(len / 1.8) + 1);
    for (let i = 0; i < nP; i++) {
      const t = i / (nP - 1);
      const p = new T.Mesh(track(new T.BoxGeometry(0.05, railH + 0.14, 0.05)), channelMat);
      p.position.set(x0 + (x1 - x0) * t, (railH + 0.14) / 2, z0 + (z1 - z0) * t);
      // thin posts don't cast — at ~1° sun their ribbons staircase in the
      // shadow map and flicker on the deck's specular fan
      rail.add(p);
    }
    // top cap — the thin handrail line that catches dawn light
    const cap = new T.Mesh(track(new T.BoxGeometry(len, 0.05, 0.07)), channelMat);
    cap.position.copy(mid).setY(railH + 0.165);
    cap.rotation.y = -yaw;
    rail.add(cap);
  };

  const hw = W / 2 - 0.35, hd = D / 2 - 0.35;
  run(hw, -hd + 2.4, hw, hd - 2.4);          // east face
  run(hw, -hd + 2.4, hw - 3.2, -hd);         // NE return
  run(hw - 3.2, -hd, -hw, -hd);              // north face
  run(hw, hd - 2.4, hw - 3.2, hd);           // SE return
  run(hw - 3.2, hd, -hw, hd);                // south face
  g.add(rail);

  // aerial haze — near field, nearly zero but consistent
  deckMat.userData.aerial = false;
  g.traverse((o) => {
    const m = (o as unknown as { material?: InstanceType<THREE['Material']> }).material;
    if (m) aerial.apply(m);
  });

  return { group: g, dispose() { disposables.forEach((d) => d.dispose()); } };
}

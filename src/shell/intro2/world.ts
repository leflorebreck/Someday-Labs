// JOURNEY WORLD — Acts 3–5's scene, loaded as its own streamed
// chunk (§7: assets stream per act, the next act prefetched).
// createWorld resolves with the Act-3 arrival set — sky, aerial,
// lights, the platform, the cloud sea — and kicks the deep load
// (terrain, the house, the four hero objects) without awaiting it;
// those join the scene when ready, well ahead of the Act-4 flight.
// The motion layers live here too: sun, clouds, heroes, and the
// yours-act fade that clears motion objects out of the CTA frame.

import type { THREE } from '../../space/render';
import { createSky, type SkyHandle } from '../lookdev/sky';
import { createAerial, type AerialHandle } from '../lookdev/aerial';
import { createCloudSea, type CloudSeaHandle } from '../lookdev/clouds';
import { createTerrain, type TerrainHandle } from '../lookdev/terrain';
import { createPlatform } from '../lookdev/platform';
import { createHouse } from '../lookdev/house';
import { createHotel, createCafe, createMoto, createMechanism, type Hero } from './heroes';
import type { TierBudget, Tier } from '../lookdev/tier';

export interface JourneyWorld {
  scene: InstanceType<THREE['Scene']>;
  sky: SkyHandle;
  aerial: AerialHandle;
  sun: InstanceType<THREE['DirectionalLight']>;
  clouds: CloudSeaHandle;
  terrain: TerrainHandle | null;
  heroes: Hero[];
  /** resolves when the deep set (terrain + house + heroes) is mounted */
  ready: Promise<void>;
  /** per-frame motion layers — sun, sea drift, hero motion (§2 Act 4) */
  update(t: number, dt: number, u: number, camera: InstanceType<THREE['PerspectiveCamera']>, renderer: InstanceType<THREE['WebGLRenderer']>): void;
  /** 0 = all motion objects live, 1 = faded out of the yours-act frame */
  setMotionFade(k: number): void;
  dispose(): void;
}

// sun elevation schedule — the literal sunrise (§2 Act 3): below the
// horizon until ~0.40, breaks through Act 3, climbs through Act 4
export function sunEl(u: number): number {
  if (u < 0.25) return 0.55;                    // room: still below horizon
  if (u < 0.40) return 0.55 + (u - 0.25) * 2.0; // 0.55 → 0.85, cresting
  if (u < 0.55) return 0.85 + (u - 0.40) * 9.0; // 0.85 → 2.2, the break
  if (u < 0.85) return 2.2 + (u - 0.55) * 30.0; // 2.2 → 11.2, climbing
  return 11.2 + (u - 0.85) * 30.0;              // → ~15.7, risen morning
}
// exposure rides the sun — darker at blue hour, opening at the break
function exposure(u: number): number {
  if (u < 0.30) return 1.0;
  if (u < 0.55) return 1.0 + (u - 0.30) * 0.72;
  return 1.18;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export async function createWorld(
  T: THREE,
  renderer: InstanceType<THREE['WebGLRenderer']>,
  budget: TierBudget,
  tier: Tier,
  opts: { hide?: string[]; only?: string[]; noenv?: boolean },
): Promise<JourneyWorld> {
  const scene = new T.Scene();

  // ── phase 1 — the Act-3 arrival set ──
  const sky = createSky(T, renderer, { width: budget.atmoSize[0], height: budget.atmoSize[1], sunI: 1.15, mie: 3.2e-3, mieG: 0.79 });
  sky.setSun(sunEl(0.25), -33.0);
  sky.update(true);
  scene.background = sky.texture;
  scene.backgroundIntensity = 1.0;
  scene.environment = sky.env;
  scene.environmentIntensity = opts.noenv ? 0 : 1.0;

  const aerial = createAerial(T);
  aerial.u.sunDir.value.copy(sky.sunDir);
  aerial.u.sun.value.setRGB(1.30, 0.72, 0.36);
  aerial.u.amb.value.setRGB(0.20, 0.26, 0.38);
  aerial.u.d.value = 4.0e-6;
  aerial.u.hd.value = 5.0e-5;
  aerial.u.hf.value = 380;

  const sun = new T.DirectionalLight(0xf3c98b, 2.9);
  sun.position.copy(sky.sunDir).multiplyScalar(300);
  sun.castShadow = false;                       // I1 deviation stands — cascade rig is I3+ work
  scene.add(sun, sun.target);
  scene.add(new T.HemisphereLight(0x7a86a0, 0x5a463a, 1.25));
  const bounce = new T.DirectionalLight(0xe0b088, 0.38);
  bounce.position.set(-140, 60, 30);
  scene.add(bounce, bounce.target);

  const platform = createPlatform(T, aerial, { w: 30, d: 20, pylonH: 150 });
  scene.add(platform.group);

  const clouds: CloudSeaHandle = createCloudSea(T, aerial, {
    verts: budget.cloudVerts, size: 48000, topY: -140, center: [7000, 0],
    wispCount: budget.wispCount,
  });
  scene.add(clouds.mesh, clouds.wisps);

  // ── phase 2 — the deep set, streamed without blocking arrival ──
  const house = createHouse(T, aerial, { pos: [620, -58, -140] });
  let terrain: TerrainHandle | null = null;
  const heroes: Hero[] = [];

  const hide = opts.hide ?? [];
  const only = opts.only ?? [];
  const applyVisibility = () => {
    if (hide.includes('deck')) platform.group.visible = false;
    if (hide.includes('clouds')) { clouds.mesh.visible = false; clouds.wisps.visible = false; }
    if (hide.includes('terrain') && terrain) terrain.mesh.visible = false;
    if (hide.includes('house')) house.group.visible = false;
    if (hide.includes('heroes')) for (const h of heroes) h.group.visible = false;
    for (const h of heroes) if (hide.includes(`hero-${h.id}`)) h.group.visible = false;
    if (only[0]) {
      platform.group.visible = only.includes('deck');
      clouds.mesh.visible = only.includes('clouds'); clouds.wisps.visible = only.includes('clouds');
      if (terrain) terrain.mesh.visible = only.includes('terrain');
      house.group.visible = only.includes('house');
      for (const h of heroes) h.group.visible = only.includes(`hero-${h.id}`);
    }
  };

  const ready = (async () => {
    try {
      terrain = await createTerrain(T, aerial, {
        stride: tier === 'high' ? 4 : 8,
        cx: 12500, cz: -500, elevOffset: -2540, vScale: 1.0, yaw: 0.45,
      });
      scene.add(terrain.mesh);
    } catch { /* sea + sky carry the frame without it */ }
    scene.add(house.group);
    heroes.push(
      createHotel(T, aerial, [1350, 170, -800]),
      createCafe(T, aerial, [2450, 270, 250]),
      createMoto(T, aerial, [3200, 170, 60]),
      createMechanism(T, aerial, [4200, 260, -700]),
    );
    for (const h of heroes) scene.add(h.group);
    applyVisibility();
  })();

  applyVisibility();

  let disposed = false;
  const world: JourneyWorld = {
    scene, sky, aerial, sun, clouds, heroes,
    get terrain() { return terrain; },
    ready,
    update(t, dt, u, camera, rndr) {
      const el = sunEl(u);
      // NOTE: setSun is what marks the bake dirty — writing sky.sun.el
      // directly leaves the equirect+env frozen at the init bake
      sky.setSun(el, sky.sun.az);
      sky.update();
      // the env RT is recreated on bake — re-point the scene or it
      // keeps sampling a disposed texture
      if (scene.environment !== sky.env) scene.environment = sky.env;
      aerial.u.sunDir.value.copy(sky.sunDir);
      sun.position.copy(sky.sunDir).multiplyScalar(300);
      // the break: sunlight arrives as the sun clears the horizon
      sun.intensity = 0.6 + smooth(0.38, 0.52, u) * 2.5;
      rndr.toneMappingExposure = exposure(u);
      clouds.update(t, camera.position);
      for (const h of heroes) h.update(t, dt);
    },
    setMotionFade(k) { for (const h of heroes) h.setMotionFade?.(k); },
    dispose() {
      disposed = true;
      sky.dispose(); platform.dispose(); house.dispose();
      clouds.dispose(); terrain?.dispose();
      for (const h of heroes) h.dispose();
    },
  };
  void ready.then(() => { if (disposed) { for (const h of world.heroes) h.dispose(); house.dispose(); world.terrain?.dispose(); } });
  return world;
}

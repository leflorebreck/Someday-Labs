// ─────────────────────────────────────────────────────────────
// WORLD PHYSICS — Rapier rigid bodies on real terrain (ADR-0001).
// Lazy-loaded (~1.5 MB WASM) — imported only when a physics test
// runs. Determinism is per-build (WASM floats), honestly scoped;
// the recorded solvers keep their exactness — this is live
// contact physics for things planted in the world, labeled
// "Rapier rigid body" everywhere it shows up.
// ─────────────────────────────────────────────────────────────

type RAPIER = typeof import('@dimforge/rapier3d-compat');

export interface PhysPose {
  /** world-space position + quaternion of the body frame */
  pos: [number, number, number];
  rot: [number, number, number, number];
  sleeping: boolean;
}

export class WorldPhysics {
  private R: RAPIER;
  private w: import('@dimforge/rapier3d-compat').World;
  private bodies = new Map<string, import('@dimforge/rapier3d-compat').RigidBody>();
  private acc = 0;

  private constructor(R: RAPIER, w: import('@dimforge/rapier3d-compat').World) { this.R = R; this.w = w; }

  /** lazy WASM init — null when the module can't load (honest) */
  static async create(gravity: number): Promise<WorldPhysics | null> {
    try {
      const R = await import('@dimforge/rapier3d-compat');
      await R.init();
      return new WorldPhysics(R, new R.World({ x: 0, y: -gravity, z: 0 }));
    } catch { return null; }
  }

  /** a terrain patch as a real heightfield collider — an (n+1)²
      column-major grid around (cx,cz) spanning `span` meters. */
  addGround(cx: number, cz: number, span: number, n: number, heightAt: (x: number, z: number) => number) {
    const heights = new Float32Array((n + 1) * (n + 1));
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
      const x = cx - span / 2 + (i / n) * span;
      const z = cz - span / 2 + (j / n) * span;
      heights[j * (n + 1) + i] = heightAt(x, z);
    }
    this.w.createCollider(this.R.ColliderDesc.heightfield(n, n, heights, { x: span, y: 1, z: span })
      .setTranslation(cx, 0, cz));
  }

  /** a dynamic cuboid for a placed object — half extents from the
      group's real bounding box; released `lift` m above its center
      with the group's current yaw so contact reads honestly. */
  dropBody(id: string, center: [number, number, number], half: [number, number, number],
    rot: [number, number, number, number] = [0, 0, 0, 1], lift = 0.5) {
    const body = this.w.createRigidBody(
      this.R.RigidBodyDesc.dynamic().setTranslation(center[0], center[1] + lift, center[2])
        .setRotation({ x: rot[0], y: rot[1], z: rot[2], w: rot[3] })
        .setLinearDamping(0.05).setAngularDamping(0.4));
    this.w.createCollider(
      this.R.ColliderDesc.cuboid(Math.max(0.05, half[0]), Math.max(0.05, half[1]), Math.max(0.05, half[2]))
        .setRestitution(0.15).setFriction(0.7), body);
    this.bodies.set(id, body);
  }

  /** fixed-step at 1/60 — the frame loop feeds real dt */
  step(dt: number) {
    this.acc = Math.min(this.acc + dt, 0.12);
    while (this.acc >= 1 / 60) { this.w.step(); this.acc -= 1 / 60; }
  }

  pose(id: string): PhysPose | null {
    const b = this.bodies.get(id);
    if (!b) return null;
    const t = b.translation(), r = b.rotation();
    return { pos: [t.x, t.y, t.z], rot: [r.x, r.y, r.z, r.w], sleeping: b.isSleeping() };
  }

  get size() { return this.bodies.size; }

  dispose() { this.bodies.clear(); this.w.free(); }
}

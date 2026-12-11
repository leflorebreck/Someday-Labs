// THE CENTER — screen 1 of the design preview. A daylight world:
// the Main Stage glowing at center, a crowd of luminous figures,
// a creation pedestal whose card fades in as the camera nears,
// and the receding dock along the bottom edge.

import { useEffect, useRef, useState } from 'react';
import { loadThree, createStage, loop, anchor, smooth, reducedMotion } from './gl';

export function CenterScreen({ go }: { go: (i: number) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const [nogl, setNogl] = useState(false);

  useEffect(() => {
    let dispose = () => {};
    let alive = true;
    (async () => {
      const T = await loadThree();
      if (!alive) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const stage = createStage(T, canvas, 38);
      if (!stage) { if (alive) setNogl(true); return; }
      if (!alive) { stage.dispose(); return; }
      const { scene, camera, renderer } = stage;
      const rm = reducedMotion();

      // ── daylight ──
      scene.background = new T.Color('#dce7ec');
      scene.fog = new T.Fog(0xdce7ec, 26, 150);
      const sun = new T.DirectionalLight(0xffe9c2, 2.3);
      sun.position.set(18, 26, 10);
      sun.castShadow = true;
      sun.shadow.mapSize.set(1024, 1024);
      sun.shadow.camera.left = -16; sun.shadow.camera.right = 16;
      sun.shadow.camera.top = 16; sun.shadow.camera.bottom = -16;
      sun.shadow.camera.far = 80;
      sun.shadow.bias = -0.0004;
      scene.add(sun, sun.target);
      scene.add(new T.HemisphereLight(0xbcd2e2, 0x9c8f78, 0.85));
      const bounce = new T.DirectionalLight(0xe8d9bd, 0.3);
      bounce.position.set(-14, 8, -10);
      scene.add(bounce, bounce.target);

      const stone = new T.MeshStandardMaterial({ color: '#d7d0bf', roughness: 0.9 });
      const ivory = new T.MeshStandardMaterial({ color: '#efeadf', roughness: 0.7 });

      // ── ground ──
      const ground = new T.Mesh(
        new T.CircleGeometry(140, 72),
        new T.MeshStandardMaterial({ color: '#ddd6c4', roughness: 1 }),
      );
      ground.rotation.x = -Math.PI / 2;
      ground.receiveShadow = true;
      scene.add(ground);

      // ── the Main Stage ──
      const mainStage = new T.Group();
      const base = new T.Mesh(new T.CylinderGeometry(4.4, 4.8, 0.55, 72), stone);
      base.position.y = 0.275;
      base.receiveShadow = true; base.castShadow = true;
      const top = new T.Mesh(
        new T.CircleGeometry(4.25, 72),
        new T.MeshStandardMaterial({ color: '#efe8d7', roughness: 0.55, emissive: '#e9d7ae', emissiveIntensity: 0.42 }),
      );
      top.rotation.x = -Math.PI / 2;
      top.position.y = 0.56;
      const rim = new T.Mesh(
        new T.TorusGeometry(4.32, 0.045, 12, 128),
        new T.MeshStandardMaterial({ color: '#f2e7cd', emissive: '#e8c98e', emissiveIntensity: 2.4, roughness: 0.4 }),
      );
      rim.rotation.x = -Math.PI / 2;
      rim.position.y = 0.56;
      const shaft = new T.Mesh(
        new T.CylinderGeometry(3.7, 4.15, 15, 64, 1, true),
        new T.MeshBasicMaterial({ color: '#f4e2bd', transparent: true, opacity: 0.055, side: T.DoubleSide, depthWrite: false }),
      );
      shaft.position.y = 8.1;
      mainStage.add(base, top, rim, shaft);
      scene.add(mainStage);
      // the stage's own light — warms the figures gathered closest
      const stageGlow = new T.PointLight(0xf0d9a8, 18, 15, 1.8);
      stageGlow.position.set(0, 2.4, 0);
      scene.add(stageGlow);

      // ── the crowd — luminous figures gathered around ──
      const N = 84;
      const figureGeo = new T.CapsuleGeometry(0.14, 0.8, 4, 10);
      const figureMat = new T.MeshStandardMaterial({
        color: '#f4efe2', emissive: '#e5d2a6', emissiveIntensity: 0.42, roughness: 0.55,
      });
      const crowd = new T.InstancedMesh(figureGeo, figureMat, N);
      crowd.instanceMatrix.setUsage(T.DynamicDrawUsage);
      crowd.castShadow = true;
      let seed = 11;
      const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const figures: { r: number; th: number; ph: number; sp: number; s: number }[] = [];
      const tone = new T.Color();
      for (let i = 0; i < N; i++) {
        const r = 6.3 + rnd() * 4.2;
        // keep the entry corridor open — no figure wanders between
        // the camera and the stage
        let th = rnd() * Math.PI * 2;
        while (Math.sin(th) * r > 4.0) th = rnd() * Math.PI * 2;
        figures.push({
          r, th,
          ph: rnd() * Math.PI * 2,
          sp: (0.03 + rnd() * 0.05) * (rnd() < 0.5 ? 1 : -1),
          s: 0.85 + rnd() * 0.35,
        });
        tone.set('#f4efe2').lerp(new T.Color('#e6c98f'), rnd() * 0.7);
        crowd.setColorAt(i, tone);
      }
      scene.add(crowd);
      const dummy = new T.Object3D();

      // ── a creation pedestal ──
      const ped = new T.Group();
      ped.position.set(1.9, 0, 5.5);
      const column = new T.Mesh(new T.CylinderGeometry(0.42, 0.5, 1.05, 40), ivory);
      column.position.y = 0.525;
      column.castShadow = true; column.receiveShadow = true;
      const artifact = new T.Mesh(
        new T.TorusKnotGeometry(0.15, 0.05, 120, 16),
        new T.MeshStandardMaterial({ color: '#d9b57e', metalness: 0.75, roughness: 0.28, emissive: '#a97f3f', emissiveIntensity: 0.25 }),
      );
      artifact.position.y = 1.32;
      artifact.castShadow = true;
      ped.add(column, artifact);
      scene.add(ped);
      const pedTop = new T.Vector3(1.9, 1.62, 5.5);
      const pedMid = new T.Vector3(1.9, 1.0, 5.5);

      // ── motion: slow first-person drift toward the pedestal ──
      const stop = loop((t, dt) => {
        const tt = rm ? 40 : t;
        const drift = smooth(0, 26, tt);           // 0→1 over ~26s, then hold
        const x = rm ? 0.6 : 0.4 + Math.sin(tt * 0.1) * 0.35;
        const y = rm ? 1.62 : 1.62 + Math.sin(tt * 0.23) * 0.05;
        const z = 11.6 - 2.1 * drift;               // 11.6 → 9.5, a slow walk in
        camera.position.set(x, y, z);
        camera.lookAt(rm ? 0.2 : Math.sin(tt * 0.07) * 0.4, 1.05, 0);

        for (let i = 0; i < N; i++) {
          const f = figures[i]!;
          f.th += f.sp * dt;
          if (Math.sin(f.th) * f.r > 4.2) f.sp = -f.sp; // the corridor stays open
          dummy.position.set(
            Math.cos(f.th) * f.r,
            (0.6 + Math.sin(tt * 1.05 + f.ph) * 0.045) * f.s,
            Math.sin(f.th) * f.r,
          );
          dummy.scale.setScalar(f.s);
          dummy.rotation.y = -f.th;
          dummy.updateMatrix();
          crowd.setMatrixAt(i, dummy.matrix);
        }
        crowd.instanceMatrix.needsUpdate = true;
        artifact.rotation.y = tt * 0.4;
        shaft.material.opacity = 0.05 + Math.sin(tt * 0.5) * 0.015;

        // pedestal card — fades in as the camera approaches it
        const card = cardRef.current;
        if (card) {
          const d = camera.position.distanceTo(pedMid);
          const op = rm ? 1 : 1 - smooth(4.2, 6.3, d);
          const p = anchor(pedTop, camera, canvas);
          card.style.opacity = p.behind ? '0' : String(op);
          card.style.transform =
            `translate(${p.x}px, ${p.y}px) translate(-50%, calc(-100% - 18px))` +
            ` translateY(${(1 - op) * 10}px)`;
        }

        renderer.render(scene, camera);
      });
      dispose = () => { stop(); stage.dispose(); };
    })();
    return () => { alive = false; dispose(); };
  }, []);

  return (
    <section className="pv-screen pv-center">
      {nogl
        ? <div className="pv-still pv-still-day" />
        : <canvas ref={canvasRef} className="pv-canvas" />}

      <header className="pv-title">
        <h1>The Center</h1>
        <p>a daylight world</p>
      </header>

      {/* the creation pedestal card — positioned + faded by the scene loop */}
      <div ref={cardRef} className="pv-plate" style={{ opacity: 0 }}>
        <p className="pv-plate-name">Ember Set</p>
        <p className="pv-plate-by">by June</p>
        <p className="pv-plate-line">Cups that keep the morning warm.</p>
        <p className="pv-plate-lineage">from Clay Study · version 3</p>
      </div>

      {/* the receding dock */}
      <nav className="pv-dock" aria-label="Where to">
        <span className="pv-dock-here">Center</span>
        <button className="pv-dock-item" onClick={() => go(3)}>Your Spaces</button>
        <button className="pv-dock-ask">What do you want to make?</button>
      </nav>
    </section>
  );
}

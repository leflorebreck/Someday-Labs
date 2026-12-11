// THE UNVEILING — screen 3. Letterboxed and slow: a veil lifts off
// the creation over ~5s while the camera arcs around it, then the
// naming card arrives — one commitment action, one way to wait.

import { useEffect, useRef, useState } from 'react';
import { loadThree, createStage, loop, smooth, reducedMotion } from './gl';

export function UnveilScreen() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [nogl, setNogl] = useState(false);

  useEffect(() => {
    let dispose = () => {};
    let alive = true;
    (async () => {
      const T = await loadThree();
      if (!alive) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const stage = createStage(T, canvas, 34);
      if (!stage) { if (alive) setNogl(true); return; }
      if (!alive) { stage.dispose(); return; }
      const { scene, camera, renderer } = stage;
      const rm = reducedMotion();

      scene.background = new T.Color('#0b0b0d');
      scene.fog = new T.Fog(0x0b0b0d, 9, 42);

      const floor = new T.Mesh(
        new T.CircleGeometry(40, 64),
        new T.MeshStandardMaterial({ color: '#141416', roughness: 0.35, metalness: 0.15 }),
      );
      floor.rotation.x = -Math.PI / 2;
      floor.receiveShadow = true;
      scene.add(floor);

      // one warm key, one cool rim — a stage, not a showroom
      const key = new T.SpotLight(0xfff0d8, 60, 30, 0.68, 0.95, 1.4);
      key.position.set(2.6, 5.4, 3.4);
      key.castShadow = true;
      key.shadow.mapSize.set(1024, 1024);
      key.shadow.bias = -0.0004;
      scene.add(key, key.target);
      key.target.position.set(0, 1, 0);
      const rim = new T.DirectionalLight(0x93a6c4, 1.4);
      rim.position.set(-4, 3.2, -3.5);
      scene.add(rim, rim.target);
      scene.add(new T.HemisphereLight(0x33363e, 0x101012, 0.5));

      // pedestal + the creation (a small vessel)
      const dark = new T.MeshStandardMaterial({ color: '#1c1c1f', roughness: 0.6 });
      const pedestal = new T.Mesh(new T.CylinderGeometry(0.55, 0.64, 0.9, 48), dark);
      pedestal.position.y = 0.45;
      pedestal.castShadow = true; pedestal.receiveShadow = true;
      const plinth = new T.Mesh(new T.CylinderGeometry(0.72, 0.78, 0.08, 48), dark);
      plinth.position.y = 0.04;
      plinth.receiveShadow = true;
      scene.add(pedestal, plinth);

      const profile: [number, number][] = [
        [0.0, 0.0], [0.28, 0.0], [0.33, 0.05], [0.24, 0.13], [0.18, 0.3],
        [0.19, 0.44], [0.26, 0.5], [0.21, 0.55], [0.12, 0.58], [0.0, 0.58],
      ];
      const vessel = new T.Mesh(
        new T.LatheGeometry(profile.map(([x, y]) => new T.Vector2(x, y)), 56),
        new T.MeshStandardMaterial({ color: '#f0ead9', roughness: 0.32, metalness: 0.05 }),
      );
      vessel.position.y = 0.9;
      vessel.castShadow = true;
      scene.add(vessel);

      // the veil — a gathered cloth over the vessel
      const veilGeo = new T.ConeGeometry(0.58, 1.2, 64, 10, true);
      const vp = veilGeo.attributes.position!;
      for (let i = 0; i < vp.count; i++) {
        const vy = vp.getY(i);
        const w = 1 - (vy + 0.6) / 1.2;                  // drape widens downward
        vp.setX(i, vp.getX(i)! + Math.sin(vy * 9 + i * 1.7) * 0.035 * w);
        vp.setZ(i, vp.getZ(i)! + Math.cos(vy * 7 + i * 2.3) * 0.035 * w);
      }
      veilGeo.computeVertexNormals();
      const veilMat = new T.MeshStandardMaterial({
        color: '#e9e4d8', roughness: 0.92, side: T.DoubleSide,
        transparent: true, opacity: 0.72, depthWrite: false,
      });
      const veil = new T.Mesh(veilGeo, veilMat);
      const veilBase = 1.46;                             // cone centre height
      veil.position.y = veilBase;
      veil.castShadow = true;
      scene.add(veil);

      const stop = loop((t) => {
        const tt = rm ? 30 : t;
        const k = smooth(1.1, 6.4, tt);                  // the lift — ~5.3s
        veil.position.y = veilBase + k * 2.6;
        veil.rotation.y = k * 0.9;
        veil.scale.x = veil.scale.z = 1 + k * 0.12;
        veilMat.opacity = 0.72 * (1 - k);
        veil.visible = k < 1;

        const ang = rm ? 0.35 : -0.45 + smooth(0, 10, tt) * 1.0;
        const r = rm ? 3.8 : 4.15 - smooth(0, 10, tt) * 0.5;
        const y = rm ? 1.45 : 1.4 + Math.sin(tt * 0.4) * 0.03;
        camera.position.set(Math.sin(ang) * r, y, Math.cos(ang) * r);
        camera.lookAt(0, 1.05, 0);

        renderer.render(scene, camera);
      });
      dispose = () => { stop(); stage.dispose(); };
    })();
    return () => { alive = false; dispose(); };
  }, []);

  return (
    <section className="pv-screen pv-unveil">
      {nogl
        ? <div className="pv-still pv-still-night" />
        : <canvas ref={canvasRef} className="pv-canvas" />}

      <div className="pv-bar pv-bar-top" aria-hidden="true">
        <span>The unveiling</span>
      </div>
      <div className="pv-bar pv-bar-bot" aria-hidden="true" />

      {/* the naming card — arrives once the veil clears (css-timed) */}
      <div className="pv-unveil-card">
        <label className="pv-field">
          <span>Name it</span>
          <input placeholder="A name" />
        </label>
        <label className="pv-field">
          <span>One line</span>
          <input placeholder="What it is, in one line" />
        </label>
        <div className="pv-field pv-field-row">
          <span>Credited</span>
          <p>you · June</p>
        </div>
        <div className="pv-field pv-field-row">
          <span>Lands in</span>
          <p>The Center</p>
        </div>
        <button className="btn commitment pv-unveil-btn">Unveil</button>
        <button className="pv-quiet pv-notyet">Not yet.</button>
      </div>
    </section>
  );
}

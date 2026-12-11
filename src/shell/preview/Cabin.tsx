// THE CABIN — screen 2: building together. A small cabin in warm
// light. The roof carries my selection (blue outline + controls);
// Mom is editing the porch (teal outline, a live tag, a scripted
// nudge); a note is pinned to the door. Refine leads, Unveil waits.

import { useEffect, useRef, useState } from 'react';
import type * as THREE_NS from 'three';
import { loadThree, createStage, loop, anchor, outline, reducedMotion } from './gl';

export function CabinScreen({ go }: { go: (i: number) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const roofCtlRef = useRef<HTMLDivElement>(null);
  const momTagRef = useRef<HTMLDivElement>(null);
  const noteRef = useRef<HTMLDivElement>(null);
  const [nogl, setNogl] = useState(false);

  useEffect(() => {
    let dispose = () => {};
    let alive = true;
    (async () => {
      const T = await loadThree();
      if (!alive) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const stage = createStage(T, canvas, 40);
      if (!stage) { if (alive) setNogl(true); return; }
      if (!alive) { stage.dispose(); return; }
      const { scene, camera, renderer } = stage;
      const rm = reducedMotion();

      // ── warm afternoon ──
      scene.background = new T.Color('#e7dfcd');
      scene.fog = new T.Fog(0xe7dfcd, 30, 140);
      const sun = new T.DirectionalLight(0xffe2b0, 2.1);
      sun.position.set(14, 18, 9);
      sun.castShadow = true;
      sun.shadow.mapSize.set(1024, 1024);
      sun.shadow.camera.left = -12; sun.shadow.camera.right = 12;
      sun.shadow.camera.top = 12; sun.shadow.camera.bottom = -12;
      sun.shadow.camera.far = 70;
      sun.shadow.bias = -0.0004;
      scene.add(sun, sun.target);
      scene.add(new T.HemisphereLight(0xc6d2dc, 0x8a7a62, 1.0));
      const fill = new T.DirectionalLight(0xe8dcc8, 0.4);
      fill.position.set(10, 5, 14);
      scene.add(fill, fill.target);

      const ground = new T.Mesh(
        new T.CircleGeometry(120, 64),
        new T.MeshStandardMaterial({ color: '#cfc4ab', roughness: 1 }),
      );
      ground.rotation.x = -Math.PI / 2;
      ground.receiveShadow = true;
      scene.add(ground);

      // ── the cabin ──
      const cabin = new T.Group();
      scene.add(cabin);
      const wood = new T.MeshStandardMaterial({ color: '#7d6449', roughness: 0.85 });
      const woodDark = new T.MeshStandardMaterial({ color: '#5e4a36', roughness: 0.9 });
      const stone = new T.MeshStandardMaterial({ color: '#9a9284', roughness: 1 });
      const add = (m: THREE_NS.Mesh, parent: THREE_NS.Group = cabin) => {
        m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
      };

      add(new T.Mesh(new T.BoxGeometry(6.2, 0.4, 4.6), stone)).position.y = 0.2;
      add(new T.Mesh(new T.BoxGeometry(5.6, 2.6, 4.0), wood)).position.y = 1.7;

      // gables — triangles capping the ends under the ridge
      const tri = new T.Shape();
      tri.moveTo(-2.8, 0); tri.lineTo(2.8, 0); tri.lineTo(0, 1.22); tri.closePath();
      const gableGeo = new T.ExtrudeGeometry(tri, { depth: 0.12, bevelEnabled: false });
      const gableF = add(new T.Mesh(gableGeo, wood)); gableF.position.set(0, 3.0, 2.0);
      const gableB = add(new T.Mesh(gableGeo, wood)); gableB.position.set(0, 3.0, -2.12);

      // the roof — my selection
      const roof = new T.Group();
      const slabGeo = new T.BoxGeometry(6.4, 0.14, 2.65);
      const slabL = new T.Mesh(slabGeo, woodDark);
      slabL.rotation.x = 0.55; slabL.position.set(0, 3.62, -1.18);
      const slabR = new T.Mesh(slabGeo, woodDark);
      slabR.rotation.x = -0.55; slabR.position.set(0, 3.62, 1.18);
      const ridge = new T.Mesh(new T.BoxGeometry(6.4, 0.1, 0.34), woodDark);
      ridge.position.set(0, 4.3, 0);
      slabL.castShadow = slabR.castShadow = ridge.castShadow = true;
      roof.add(slabL, slabR, ridge);
      cabin.add(roof);

      const chimney = add(new T.Mesh(new T.BoxGeometry(0.5, 1.5, 0.5), stone));
      chimney.position.set(1.7, 4.0, -0.7);

      const door = add(new T.Mesh(new T.BoxGeometry(0.95, 1.9, 0.09), woodDark));
      door.position.set(-1.2, 1.37, 2.02);
      const winMat = new T.MeshStandardMaterial({
        color: '#f4e5bb', roughness: 0.3, emissive: '#efd9a4', emissiveIntensity: 0.8,
      });
      const winF = add(new T.Mesh(new T.BoxGeometry(1.0, 0.8, 0.07), winMat));
      winF.position.set(1.1, 1.95, 2.02);
      const winS = add(new T.Mesh(new T.BoxGeometry(0.07, 0.8, 1.0), winMat));
      winS.position.set(2.82, 1.95, -0.6);

      // ── the porch — Mom is editing it ──
      const porch = new T.Group();
      const deck = new T.Mesh(new T.BoxGeometry(4.4, 0.16, 1.7), wood);
      deck.position.set(0.4, 0.44, 2.9);
      const postGeo = new T.CylinderGeometry(0.07, 0.07, 2.0, 12);
      for (const px of [-1.4, 0.4, 2.2]) {
        const post = new T.Mesh(postGeo, woodDark);
        post.position.set(px, 1.42, 3.55);
        porch.add(post);
      }
      const pslab = new T.Mesh(new T.BoxGeometry(4.7, 0.1, 2.0), woodDark);
      pslab.rotation.x = -0.09;
      pslab.position.set(0.4, 2.44, 2.95);
      const step = new T.Mesh(new T.BoxGeometry(1.4, 0.14, 0.5), stone);
      step.position.set(-1.2, 0.2, 3.95);
      porch.add(deck, pslab, step);
      porch.traverse((o) => { const m = o as THREE_NS.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
      cabin.add(porch);

      // Mom — a figure at the porch, teal-lit
      const mom = new T.Mesh(
        new T.CapsuleGeometry(0.16, 0.85, 4, 10),
        new T.MeshStandardMaterial({ color: '#d3dbd7', emissive: '#4fae9f', emissiveIntensity: 0.45, roughness: 0.55 }),
      );
      mom.position.set(3.0, 0.6, 3.5);
      mom.castShadow = true;
      scene.add(mom);

      // selection + edit outlines — baked relative so they ride the parts
      cabin.updateWorldMatrix(true, true);
      roof.add(outline(T, roof, 0x4a90e0));          // my selection — blue
      porch.add(outline(T, porch, 0x2fb3a6));        // Mom's edit — teal

      // HTML anchor points (cabin-local world positions)
      const roofAnchor = new T.Vector3(-1.9, 4.35, 1.55);
      const momAnchor = new T.Vector3(0, 0, 0);
      const doorAnchor = new T.Vector3(-1.2, 2.5, 2.1);

      const place = (el: HTMLElement | null, x: number, y: number, lift = 'calc(-100% - 14px)') => {
        if (!el) return;
        el.style.transform = `translate(${x}px, ${y}px) translate(-50%, ${lift})`;
      };

      const stop = loop((t) => {
        const tt = rm ? 20 : t;
        // slow drift — a person standing back, looking at the work
        const x = rm ? 6.4 : 6.4 + Math.sin(tt * 0.06) * 0.45;
        const y = rm ? 2.05 : 2.05 + Math.sin(tt * 0.11) * 0.06;
        const z = rm ? 8.4 : 8.4 + Math.cos(tt * 0.05) * 0.4;
        camera.position.set(x, y, z);
        camera.lookAt(0, 1.6, 0.5);

        // Mom's scripted edit — a small, patient nudge on the porch
        if (!rm) {
          porch.position.x = Math.sin(tt * 0.55) * 0.045;
          porch.position.z = Math.max(0, Math.sin(tt * 0.28)) * 0.08;
        }
        cabin.updateWorldMatrix(true, true);
        momAnchor.set(2.95, 2.0, 3.75).applyMatrix4(porch.matrixWorld);

        const r = anchor(roofAnchor, camera, canvas);
        place(roofCtlRef.current, r.x, r.y);
        if (roofCtlRef.current) roofCtlRef.current.style.opacity = r.behind ? '0' : '1';
        const m = anchor(momAnchor, camera, canvas);
        place(momTagRef.current, m.x, m.y);
        const d = anchor(doorAnchor, camera, canvas);
        place(noteRef.current, d.x, d.y);
        if (noteRef.current) noteRef.current.style.opacity = d.behind ? '0' : '1';

        renderer.render(scene, camera);
      });
      dispose = () => { stop(); stage.dispose(); };
    })();
    return () => { alive = false; dispose(); };
  }, []);

  return (
    <section className="pv-screen pv-cabin">
      {nogl
        ? <div className="pv-still pv-still-day" />
        : <canvas ref={canvasRef} className="pv-canvas" />}

      <header className="pv-title">
        <h1>The Cabin</h1>
        <p>building together</p>
      </header>

      {/* my selection — the roof */}
      <div ref={roofCtlRef} className="pv-sel pv-sel-mine">
        <span className="pv-sel-who">Roof</span>
        <button>Move</button><button>Resize</button><button>Material</button>
      </div>

      {/* Mom's live edit tag */}
      <div ref={momTagRef} className="pv-tag">
        <span className="pv-tag-dot" />Mom is editing
      </div>

      {/* a note pinned to the door */}
      <div ref={noteRef} className="pv-note">
        <p>“a deeper porch —<br />one more metre?”</p>
        <span>Mom</span>
      </div>

      <div className="pv-actions">
        <button className="btn primary pv-lead">Refine</button>
        <button className="pv-quiet" onClick={() => go(2)}>Unveil</button>
      </div>
    </section>
  );
}

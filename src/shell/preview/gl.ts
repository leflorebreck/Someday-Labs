// PREVIEW gl — compact three.js plumbing for the design-preview
// screens. Same conventions as the engine renderer (ACES, sRGB,
// PCF soft shadows, lazy three chunk) without the SceneSpec
// pipeline — these are authored mock scenes, not world state.

import type * as THREE_NS from 'three';

export type T = typeof import('three');
export type V3 = THREE_NS.Vector3;
export const loadThree = (): Promise<T> => import('three');

export const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export interface Stage {
  scene: THREE_NS.Scene;
  camera: THREE_NS.PerspectiveCamera;
  renderer: THREE_NS.WebGLRenderer;
  dispose(): void;
}

export function createStage(T: T, canvas: HTMLCanvasElement, fov = 40): Stage | null {
  let renderer: THREE_NS.WebGLRenderer;
  try {
    renderer = new T.WebGLRenderer({ canvas, antialias: true });
  } catch {
    return null;
  }
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(fov, 1, 0.05, 500);
  const fit = () => {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  fit();
  window.addEventListener('resize', fit);
  return {
    scene, camera, renderer,
    dispose() {
      window.removeEventListener('resize', fit);
      renderer.dispose();
    },
  };
}

/** requestAnimationFrame loop; returns a stopper. t in seconds. */
export function loop(fn: (t: number, dt: number) => void): () => void {
  let raf = 0;
  const t0 = performance.now();
  let last = t0;
  const tick = (now: number) => {
    raf = requestAnimationFrame(tick);
    const dt = Math.min(0.06, (now - last) / 1000);
    last = now;
    fn((now - t0) / 1000, dt);
  };
  raf = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(raf);
}

/** project a world point to canvas-pixel coords for HTML anchors */
export function anchor(v: V3, camera: THREE_NS.Camera, canvas: HTMLCanvasElement) {
  const p = v.clone().project(camera);
  const w = canvas.clientWidth || 1;
  const h = canvas.clientHeight || 1;
  return { x: (p.x * 0.5 + 0.5) * w, y: (-p.y * 0.5 + 0.5) * h, behind: p.z > 1 };
}

/**
 * Thin luminous edge outline around every mesh in a subtree.
 * Line matrices are baked relative to `root`, so attaching the
 * returned group to `root` makes the outline ride its transform.
 */
export function outline(T: T, root: THREE_NS.Object3D, color: number, threshold = 25): THREE_NS.Group {
  const g = new T.Group();
  root.updateWorldMatrix(true, true);
  const inv = root.matrixWorld.clone().invert();
  root.traverse((o) => {
    const mesh = o as THREE_NS.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const edges = new T.EdgesGeometry(mesh.geometry, threshold);
    const line = new T.LineSegments(
      edges,
      new T.LineBasicMaterial({ color, transparent: true, opacity: 0.95 }),
    );
    line.matrixAutoUpdate = false;
    line.matrix.copy(inv).multiply(mesh.matrixWorld);
    g.add(line);
  });
  return g;
}

/** smoothstep between a and b */
export const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

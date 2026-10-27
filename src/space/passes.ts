// ─────────────────────────────────────────────────────────────
// RENDER PASSES — the 3D truth, handed to the image model.
//
//   buildScene(state) → one offscreen scene → five passes:
//     shaded     the real PBR render (reference image)
//     depth      linear view-space depth, near = white
//     normal     view-space normals, RGB = nx/ny/nz remapped 0..1
//     silhouette product-only mask, white on black
//     edges      Sobel of depth — silhouette + crease lines
//     idMask     flat color per entity — pixel → entity id
//     matMask    flat color per material signature — pixel → material class
//
// Everything derives from the same camera and the same state, so
// the passes are consistent with each other and with the live view.
// Browser-only (WebGL). Returns null where WebGL can't run — callers
// treat that as "passes unavailable", never as a render failure.
// ─────────────────────────────────────────────────────────────

import type { WorldState } from '../core/types';
import { stateHash } from '../core/hash';
import { buildScene } from './scene';
import { three, baseRenderer, envOf, buildAll } from './render';

type THREE = Awaited<ReturnType<typeof three>>;

export interface RenderPasses {
  shaded: Blob;
  depth: Blob;
  normal: Blob;
  silhouette: Blob;
  edges: Blob;
  idMask: Blob;
  matMask: Blob;
  meta: {
    camera: WorldState['camera'];
    environment: WorldState['environment'];
    stateVersion: number;
    stateHash: string;
    /** idMask pixel color (rrggbb) → entity id */
    idMap: Record<string, string>;
    /** matMask pixel color (rrggbb) → material signature */
    matMap: Record<string, string>;
  };
}

let passRenderer: InstanceType<(Awaited<ReturnType<typeof three>>)['WebGLRenderer']> | null = null;
let passEnv: InstanceType<(Awaited<ReturnType<typeof three>>)['Texture']> | null = null;

const blob = (c: HTMLCanvasElement) =>
  new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));

export async function renderPasses(world: WorldState, width = 1280, height = 720): Promise<RenderPasses | null> {
  try {
    const T = await three();
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    if (!passRenderer) {
      passRenderer = baseRenderer(T, canvas, width, height);
      passEnv = await envOf(T, passRenderer);
    } else passRenderer.setSize(width, height, false);
    const renderer = passRenderer;

    const spec = buildScene(world);
    const scene = new T.Scene();
    scene.environment = passEnv;
    const { cam, groups } = await buildAll(T, spec, scene);
    cam.aspect = width / height;
    cam.updateProjectionMatrix();

    // entity meshes vs environment — contact shadows ride along with
    // the product visually but aren't geometry the model should copy
    const entityGroups = new Set([...groups.values()]);
    const envChildren = scene.children.filter((c) => !entityGroups.has(c as never));
    const meshes: { m: InstanceType<THREE['Mesh']>; id: string }[] = [];
    for (const [id, g] of groups)
      g.traverse((o) => {
        const m = o as InstanceType<THREE['Mesh']>;
        if (m.isMesh && m.name !== 'contact-shadow') meshes.push({ m, id });
      });

    const shot = async () => {
      renderer.render(scene, cam);
      return blob(renderer.domElement);
    };

    // ── pass 1: shaded ───────────────────────────────────────
    const shaded = await shot();

    // conditioning passes see the product alone — and must emit raw
    // pixel values: ACES tonemapping would corrupt mask swatches and
    // silhouette levels, so conditioning shots bypass it entirely
    const tone = renderer.toneMapping;
    renderer.toneMapping = T.NoToneMapping;
    const envVis = envChildren.map((c) => c.visible);
    envChildren.forEach((c) => { c.visible = false; });
    const fog = scene.fog; scene.fog = null;
    const bg = scene.background; scene.background = new T.Color('#000000');

    // ── pass 2: depth — linear view depth, near white far black ──
    const depthMat = new T.ShaderMaterial({
      vertexShader: `varying float vZ; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vZ = -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying float vZ; void main(){ float d = clamp((vZ - 0.4) / 6.0, 0.0, 1.0); gl_FragColor = vec4(vec3(1.0 - d), 1.0); }`,
    });
    scene.overrideMaterial = depthMat;
    const depth = await shot();
    scene.overrideMaterial = null;
    depthMat.dispose();

    // ── pass 2b: normal — view-space normals as RGB ──────────
    const normalMat = new T.MeshNormalMaterial();
    scene.overrideMaterial = normalMat;
    const normal = await shot();
    scene.overrideMaterial = null;
    normalMat.dispose();

    // ── pass 3: silhouette ───────────────────────────────────
    const flat = new T.MeshBasicMaterial({ color: '#ffffff' });
    scene.overrideMaterial = flat;
    const silhouette = await shot();
    scene.overrideMaterial = null;
    flat.dispose();

    // ── pass 4: edge map — Sobel over the depth pixels ───────
    const edges = depth ? await sobel(depth) : null;

    // ── pass 5: component-ID mask ────────────────────────────
    const ids = spec.nodes.map((n) => n.id);
    const idMap: Record<string, string> = {};
    const saved: { m: InstanceType<THREE['Mesh']>; mat: unknown }[] = [];
    const idMats: InstanceType<THREE['MeshBasicMaterial']>[] = [];
    ids.forEach((id, k) => {
      const hex = (((k + 1) * 2654435761) >>> 8) & 0xffffff | 0x100000; // hashed, never near-black
      idMap[hex.toString(16).padStart(6, '0')] = id;
    });
    for (const { m, id } of meshes) {
      const hex = Object.keys(idMap).find((h) => idMap[h] === id)!;
      saved.push({ m, mat: m.material });
      const mat = new T.MeshBasicMaterial({ color: `#${hex}` });
      idMats.push(mat);
      m.material = mat;
    }
    const idMask = await shot();
    for (const s of saved) s.m.material = s.mat as never;
    idMats.forEach((m) => m.dispose());

    // ── pass 6: material mask — one flat color per material
    // signature (class + finish), so the model knows which pixels
    // are metal vs glass vs wood without guessing from shading ──
    const matMap: Record<string, string> = {};
    const matHex = new Map<string, string>();
    const sigOf = (m: unknown): string => {
      const mm = m as { userData?: { matSig?: string } };
      if (mm.userData?.matSig) return mm.userData.matSig;
      const s = mm as { type?: string; metalness?: number; roughness?: number; transmission?: number; opacity?: number; color?: { getHexString?: () => string } };
      return `${s.type ?? 'mat'}|m${s.metalness ?? 0}|r${s.roughness ?? 0}|t${s.transmission ?? 0}|o${s.opacity ?? 1}|c${s.color?.getHexString?.() ?? 'none'}`;
    };
    let matSeq = 0;
    const saved2: { m: InstanceType<THREE['Mesh']>; mat: unknown }[] = [];
    const matMats: InstanceType<THREE['MeshBasicMaterial']>[] = [];
    for (const { m } of meshes) {
      const sig = sigOf(m.material);
      let hex = matHex.get(sig);
      if (!hex) {
        hex = ((((matSeq++ + 1) * 2246822519) >>> 8) & 0xffffff | 0x200000).toString(16).padStart(6, '0');
        matHex.set(sig, hex);
        matMap[hex] = sig;
      }
      saved2.push({ m, mat: m.material });
      const mm = new T.MeshBasicMaterial({ color: `#${hex}` });
      matMats.push(mm);
      m.material = mm;
    }
    const matMask = await shot();
    for (const s of saved2) s.m.material = s.mat as never;
    matMats.forEach((m) => m.dispose());

    // restore the world view
    renderer.toneMapping = tone;
    envChildren.forEach((c, i) => { c.visible = envVis[i]; });
    scene.fog = fog; scene.background = bg;
    scene.traverse((o) => { (o as InstanceType<THREE['Mesh']>).geometry?.dispose?.(); });

    if (!shaded || !depth || !normal || !silhouette || !edges || !idMask || !matMask) return null;
    return {
      shaded, depth, normal, silhouette, edges, idMask, matMask,
      meta: {
        camera: { ...world.camera },
        environment: structuredClone(world.environment),
        stateVersion: world.stateVersion ?? 0,
        stateHash: stateHash(world),
        idMap,
        matMap,
      },
    };
  } catch {
    return null; // no WebGL — caller degrades honestly
  }
}

// Sobel edge magnitude over a depth blob — creases and silhouette
// in one image, no dependencies
async function sobel(depth: Blob): Promise<Blob | null> {
  const img = await createImageBitmap(depth);
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(img, 0, 0);
  const src = ctx.getImageData(0, 0, c.width, c.height);
  const { width: W, height: H, data } = src;
  const out = ctx.createImageData(W, H);
  const lum = (i: number) => data[i]; // grayscale — R carries it
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = (y * W + x) * 4;
    const gx = -lum(i - W * 4 - 4) - 2 * lum(i - 4) - lum(i + W * 4 - 4) + lum(i - W * 4 + 4) + 2 * lum(i + 4) + lum(i + W * 4 + 4);
    const gy = -lum(i - W * 4 - 4) - 2 * lum(i - W * 4) - lum(i - W * 4 + 4) + lum(i + W * 4 - 4) + 2 * lum(i + W * 4) + lum(i + W * 4 + 4);
    const v = Math.min(255, Math.hypot(gx, gy));
    out.data[i] = out.data[i + 1] = out.data[i + 2] = v;
    out.data[i + 3] = 255;
  }
  ctx.putImageData(out, 0, 0);
  return blob(c);
}

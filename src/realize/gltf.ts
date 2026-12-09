// ─────────────────────────────────────────────────────────────
// glTF EXPORT — real glTF 2.0 JSON, one mesh per compiled part,
// geometry through the SAME makeMesh path the live view uses.
// Positions + flat normals + PBR materials from the part's own
// material spec; the buffer rides as a data URI so the file is
// self-contained and works offline.
// ─────────────────────────────────────────────────────────────

import type { WorldState } from '../core/types.ts';
import type { SceneNode, MaterialSpec } from '../space/scene.ts';
import { buildScene } from '../space/scene.ts';
import { geometryOf, three } from '../space/render.ts';

type T3 = Awaited<ReturnType<typeof three>>;

interface PartMesh { name: string; positions: Float32Array; normals: Float32Array; material: MaterialSpec }

/** world-space triangle soup per part — same transform math the
    accuracy harness measures, kept per-part so materials survive */
async function collectParts(T: T3, nodes: SceneNode[]): Promise<PartMesh[]> {
  const out: PartMesh[] = [];
  const nm = new T.Matrix4(), pm = new T.Matrix4(), m = new T.Matrix4();
  const q = new T.Quaternion(), e = new T.Euler(), s = new T.Vector3(), p = new T.Vector3();
  const va = new T.Vector3(), vb = new T.Vector3(), vc = new T.Vector3();
  const ab = new T.Vector3(), ac = new T.Vector3(), nr = new T.Vector3();
  for (const n of nodes) {
    if (n.inferred) continue;                 // inferred dressing isn't the design
    e.set(0, n.rotationY ?? 0, 0); q.setFromEuler(e);
    s.set(n.scale * n.widthScale, n.scale * n.heightScale, n.scale * (n.depthScale ?? 1));
    nm.compose(p.set(...n.position), q, s);
    for (const part of n.parts) {
      const g = geometryOf(T, part);
      const q2 = new T.Quaternion().setFromEuler(new T.Euler(...(part.rotate ?? [0, 0, 0] as [number, number, number])));
      const s2 = new T.Vector3(1, 1, 1);
      if (part.size && part.shape === 'sphere') s2.set(1, part.size[1] / part.size[0], part.size[2] / part.size[0]);
      else if (part.size && (part.shape === 'cylinder' || part.shape === 'ring')) s2.z = part.size[2] / part.size[0];
      pm.compose(p.set(...(part.offset ?? [0, 0, 0] as [number, number, number])), q2, s2);
      m.multiplyMatrices(nm, pm);
      const pos = g.getAttribute('position');
      const idx = g.index;
      const count = idx ? idx.count : pos.count;
      const positions = new Float32Array(count * 3);
      const normals = new Float32Array(count * 3);
      const vert = (i: number, into: InstanceType<T3['Vector3']>) => into.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(m);
      for (let i = 0; i < count; i += 3) {
        vert(i, va); vert(i + 1, vb); vert(i + 2, vc);
        ab.subVectors(vb, va); ac.subVectors(vc, va);
        nr.crossVectors(ab, ac).normalize();
        for (const [k, v] of [[i, va], [i + 1, vb], [i + 2, vc]] as const) {
          positions[k * 3] = v.x; positions[k * 3 + 1] = v.y; positions[k * 3 + 2] = v.z;
          normals[k * 3] = nr.x; normals[k * 3 + 1] = nr.y; normals[k * 3 + 2] = nr.z;
        }
      }
      out.push({ name: part.name ?? n.name, positions, normals, material: part.material });
    }
  }
  return out;
}

const hex2rgb = (hex: string): [number, number, number] => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const n = m ? parseInt(m[1], 16) : 0x888888;
  const srgb = (v: number) => v / 255 <= 0.04045 ? v / 255 / 12.92 : Math.pow((v / 255 + 0.055) / 1.055, 2.4);
  return [srgb((n >> 16) & 255), srgb((n >> 8) & 255), srgb(n & 255)];
};

function b64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** world → a self-contained .gltf (JSON + embedded buffer). */
export async function gltfFromWorld(world: WorldState, meta: { revision?: number; stateHash?: string } = {}): Promise<string> {
  const T = await three();
  const spec = buildScene(world);
  const parts = await collectParts(T, spec.nodes);

  const bin: number[] = [];   // collected bytes
  const byteLen = () => bin.length;
  const pushBytes = (u8: Uint8Array) => { while (byteLen() % 4) bin.push(0); const off = byteLen(); for (const b of u8) bin.push(b); return off; };

  interface Accessor { bufferView: number; componentType: number; count: number; type: string; min?: number[]; max?: number[] }
  const bufferViews: { buffer: number; byteOffset: number; byteLength: number }[] = [];
  const accessors: Accessor[] = [];
  const meshes: { name: string; primitives: { attributes: Record<string, number>; material: number }[] }[] = [];
  const materials: Record<string, unknown>[] = [];
  const matIndex = new Map<string, number>();

  const matFor = (ms: MaterialSpec): number => {
    const key = `${ms.color}|${ms.metalness ?? 0}|${ms.roughness}|${ms.transmission ?? 0}|${ms.opacity ?? 1}`;
    const hit = matIndex.get(key);
    if (hit !== undefined) return hit;
    const alpha = Math.min(1, 1 - (ms.transmission ?? 0), ms.opacity ?? 1);
    const [r, g, b] = hex2rgb(ms.color);
    materials.push({
      name: ms.color, doubleSided: true,
      ...(alpha < 1 ? { alphaMode: 'BLEND' } : {}),
      pbrMetallicRoughness: {
        baseColorFactor: [r, g, b, alpha],
        metallicFactor: Math.min(1, Math.max(0, ms.metalness ?? 0)),
        roughnessFactor: Math.min(1, Math.max(0, ms.roughness)),
      },
    });
    matIndex.set(key, materials.length - 1);
    return materials.length - 1;
  };

  const addAccessor = (arr: Float32Array): number => {
    const u8 = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
    const off = pushBytes(u8);
    bufferViews.push({ buffer: 0, byteOffset: off, byteLength: u8.byteLength });
    let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < arr.length; i += 3)
      for (let a = 0; a < 3; a++) { if (arr[i + a] < mn[a]) mn[a] = arr[i + a]; if (arr[i + a] > mx[a]) mx[a] = arr[i + a]; }
    accessors.push({ bufferView: bufferViews.length - 1, componentType: 5126, count: arr.length / 3, type: 'VEC3', min: mn, max: mx });
    return accessors.length - 1;
  };

  const nodes: { name: string; mesh: number }[] = [];
  for (const pm of parts) {
    if (!pm.positions.length) continue;
    const POSITION = addAccessor(pm.positions);
    const NORMAL = addAccessor(pm.normals);
    meshes.push({ name: pm.name, primitives: [{ attributes: { POSITION, NORMAL }, material: matFor(pm.material) }] });
    nodes.push({ name: pm.name, mesh: meshes.length - 1 });
  }

  const doc = {
    asset: { version: '2.0', generator: 'someday realize', copyright: `revision ${meta.revision ?? '?'} · ${meta.stateHash ?? ''}` },
    scene: 0,
    scenes: [{ nodes: nodes.map((_, i) => i) }],
    nodes, meshes, materials, accessors, bufferViews,
    buffers: [{ byteLength: byteLen(), uri: `data:application/octet-stream;base64,${b64(new Uint8Array(bin))}` }],
  };
  return JSON.stringify(doc, null, 1);
}


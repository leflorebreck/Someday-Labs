// CLOUD SEA — the layer the platform floats over. A CPU-displaced
// FBM heightfield (real silhouette undulation at the horizon) with a
// custom shader: top-lit mounds, Henyey–Greenstein forward-scatter
// silver linings, density-carved alpha, and a melt into the dawn
// band at distance. Impostor wisps above it sell parallax + drift.
// This is the §4.4 Medium-tier path; the same surface ships on High
// (volumetric slab deferred — see phase-1 report).

import type { THREE } from '../../space/render';
import { AERIAL_GLSL, type AerialHandle } from './aerial';

// deterministic value-noise FBM for the CPU heightfield
const vnoise = (() => {
  const perm = new Uint8Array(512);
  let s = 1337;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const base = [...Array(256)].map(() => Math.floor(rnd() * 256));
  for (let i = 0; i < 512; i++) perm[i] = base[i & 255]!;
  const fade = (t: number) => t * t * (3 - 2 * t);
  const grad = (h: number, x: number, y: number) =>
    ((h & 1) ? -x : x) + ((h & 2) ? -y : y);
  const n2 = (x: number, y: number) => {
    const X = Math.floor(x) & 255, Y = Math.floor(y) & 255;
    const xf = x - Math.floor(x), yf = y - Math.floor(y);
    const u = fade(xf), v = fade(yf);
    const aa = perm[perm[X]! + Y]!, ab = perm[perm[X]! + Y + 1]!;
    const ba = perm[perm[X + 1]! + Y]!, bb = perm[perm[X + 1]! + Y + 1]!;
    return ((1 - v) * ((1 - u) * grad(aa, xf, yf) + u * grad(ba, xf - 1, yf))
      + v * ((1 - u) * grad(ab, xf, yf - 1) + u * grad(bb, xf - 1, yf - 1)));
  };
  return (x: number, y: number, oct = 4, lac = 2.02, gain = 0.52) => {
    let a = 0, amp = 1, f = 1, norm = 0;
    for (let i = 0; i < oct; i++) { a += amp * n2(x * f, y * f); norm += amp; amp *= gain; f *= lac; }
    return a / norm * 0.5 + 0.5; // 0..1
  };
})();

export interface CloudSeaHandle {
  mesh: InstanceType<THREE['Mesh']>;
  wisps: InstanceType<THREE['Group']>;
  mat: InstanceType<THREE['ShaderMaterial']>;
  update(t: number, camPos: InstanceType<THREE['Vector3']>): void;
  dispose(): void;
}

const CLOUD_FRAG = /* glsl */ `
precision highp float;
varying vec3 vW;          // world pos
varying vec3 vN;          // world normal
varying float vCrest;     // 0 valley .. 1 crest
uniform vec3 uSunDir;
uniform vec3 uSunCol;     // linear warm sun color
uniform vec3 uSkyCol;     // ambient sky light on tops
uniform float uTime;
${AERIAL_GLSL}

float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1, 0)), u.x),
             mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), u.x), u.y);
}
float fbm2(vec2 p) {
  float a = 0.0, amp = 0.55;
  for (int i = 0; i < 4; i++) { a += amp * vnoise2(p); p = p * 2.13 + vec2(17.3, 9.1); amp *= 0.5; }
  return a;
}

void main() {
  vec3 rd = normalize(vW - uAerCam);
  float dist = length(vW - uAerCam);

  // fragment detail — drifting fluff modulation + edge raggedness
  vec2 dp = vW.xz * 0.012 + vec2(uTime * 0.010, uTime * 0.004);
  float fluff = fbm2(dp);
  float ragged = fbm2(vW.xz * 0.0035 - vec2(uTime * 0.006, 0.0));
  // very-large-scale streaking — stratus bands stretched along the
  // wind, so the far sea reads as layered weather, not a sheet
  float streak = fbm2(vec2(vW.x * 0.000055 + vW.z * 0.00016, vW.z * 0.00038 - uTime * 0.0008));

  // cloud-sea coverage — crests dense, streak-carved, edges + far
  // distance dissolve
  float density = smoothstep(0.30, 0.66, vCrest * 0.80 + fluff * 0.32);
  density *= mix(0.55, 1.0, streak);
  float edge = 1.0 - smoothstep(11000.0, 23000.0, dist);        // far melt
  float alpha = density * edge;
  // thin veils between mounds
  alpha = max(alpha, smoothstep(0.42, 0.95, ragged) * 0.35 * edge);

  // lighting — wrapped top-light so mound undersides don't go black
  vec3 n = normalize(vN);
  float nl = clamp(dot(n, uSunDir) * 0.5 + 0.5, 0.0, 1.0);
  float nlw = pow(nl, 1.35);
  // interior shading — crevices cooler and darker, crests brighter
  float shade = mix(0.40, 1.0, vCrest) * mix(0.70, 1.0, fluff) * mix(0.82, 1.0, streak);
  vec3 col = uSkyCol * (0.22 + 0.55 * nlw) + uSunCol * nlw * 1.30;
  col *= shade;
  // crevices keep the cool ambient of the night side
  col = mix(uSkyCol * 0.30, col, clamp(vCrest * 1.4, 0.0, 1.0));

  // silver linings — forward scatter when looking toward the sun,
  // strongest on thin/grazing cloud (density low, normal grazing)
  float fwd = pow(clamp(dot(rd, uSunDir), 0.0, 1.0), 5.0);
  float thin = 1.0 - density;
  col += uSunCol * fwd * (0.20 + thin * 0.55 + vCrest * 0.25);
  // crest rim catching the low sun
  float rim = pow(1.0 - abs(dot(n, rd)), 2.4);
  col += uSunCol * rim * nlw * 0.55;

  col = aerialColor(col, vW);
  gl_FragColor = vec4(col, alpha);
}
`;

const CLOUD_VERT = /* glsl */ `
precision highp float;
varying vec3 vW;
varying vec3 vN;
varying float vCrest;
attribute float crest;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  vCrest = crest;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

export function createCloudSea(T: THREE, aerial: AerialHandle, opts: {
  verts?: number;          // grid verts per side
  size?: number;           // world size (m)
  topY?: number;           // sea-top reference height
  center?: [number, number];
  wispCount?: number;
} = {}): CloudSeaHandle {
  const n = opts.verts ?? 200;
  const size = opts.size ?? 46000;
  const topY = opts.topY ?? -140;
  const [cx, cz] = opts.center ?? [6000, 0];

  // CPU heightfield — big soft mounds + secondary billows
  const geo = new T.PlaneGeometry(size, size, n - 1, n - 1);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position!;
  const crest = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + cx, z = pos.getZ(i) + cz;
    // large swells ~4 km, mid billows ~1 km, small chop ~300 m
    const h1 = vnoise(x * 0.00022, z * 0.00022, 4);
    const h2 = vnoise(x * 0.0009 + 40, z * 0.0009 - 13, 4);
    const h3 = vnoise(x * 0.0042 - 7, z * 0.0042 + 31, 3);
    const mound = h1 * 0.62 + h2 * 0.28 + h3 * 0.10;
    const y = topY + (mound - 0.5) * 2.0 * 95.0;
    pos.setY(i, y);
    crest[i] = mound;
  }
  geo.setAttribute('crest', new T.BufferAttribute(crest, 1));
  geo.computeVertexNormals();

  const mat = new T.ShaderMaterial({
    uniforms: {
      uSunDir: aerial.u.sunDir,
      uSunCol: { value: new T.Color(1.55, 0.92, 0.55) },
      uSkyCol: { value: new T.Color(0.42, 0.50, 0.66) },
      uTime: { value: 0 },
      uAerCam: aerial.u.cam, uAerSunDir: aerial.u.sunDir,
      uAerSun: aerial.u.sun, uAerAmb: aerial.u.amb,
      uAerD: aerial.u.d, uAerHD: aerial.u.hd, uAerHF: aerial.u.hf,
    },
    vertexShader: CLOUD_VERT, fragmentShader: CLOUD_FRAG,
    transparent: true, depthWrite: true, side: T.FrontSide,
  });
  const mesh = new T.Mesh(geo, mat);
  mesh.position.set(cx, 0, cz);
  mesh.frustumCulled = false;
  // note: displacement already applied in local coords; position
  // shifts the whole field so vW stays world-correct via modelMatrix

  // ── impostor wisps — soft billboards drifting just above the sea ──
  const wisps = new T.Group();
  const wispTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d')!;
    const img = g.createImageData(256, 256);
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
      const dx = (x - 128) / 128, dy = (y - 128) / 128;
      const r = Math.sqrt(dx * dx + dy * dy);
      const n = vnoise(x * 0.03, y * 0.03, 4);
      const a = Math.max(0, 1 - r * 1.35) * Math.max(0, n - 0.18);
      const i = (y * 256 + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = Math.min(255, a * 480);
    }
    g.putImageData(img, 0, 0);
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t;
  })();
  let s = 777;
  const wrnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < (opts.wispCount ?? 8); i++) {
    const m = new T.Sprite(new T.SpriteMaterial({
      map: wispTex, transparent: true, depthWrite: false,
      opacity: 0.16 + wrnd() * 0.14,
      color: new T.Color(0.98, 0.93, 0.88),
    }));
    const a = wrnd() * Math.PI * 2, d = 300 + wrnd() * 4200;
    m.position.set(Math.cos(a) * d + 1800, topY + 18 + wrnd() * 60, Math.sin(a) * d);
    const sc = 380 + wrnd() * 700;
    m.scale.set(sc, sc * (0.22 + wrnd() * 0.14), 1);
    m.userData.drift = 0.6 + wrnd() * 1.2;
    wisps.add(m);
  }

  return {
    mesh, wisps, mat,
    update(t, camPos) {
      mat.uniforms.uTime.value = t;
      for (const w of wisps.children) {
        w.position.x += Math.sin(0.3) * w.userData.drift * 0.06;
        w.position.z += Math.cos(0.3) * w.userData.drift * 0.06;
      }
      void camPos;
    },
    dispose() { geo.dispose(); mat.dispose(); wispTex.dispose(); },
  };
}

// LOOKDEV SKY — a real single-scattering atmosphere, baked to an
// equirect HDR target (Rayleigh + Mie + ozone Chappuis absorption,
// earth shadow on the sun path, solar disc). The bake is what the
// scene draws as background AND what PMREM turns into IBL — every
// object is lit by the same sky it sits under (§4.3). Re-bakes only
// when the sun direction drifts; the camera-facing work is one
// fullscreen pass into a ~1 MP target, not per-frame.

import type { THREE } from '../../space/render';

export interface SkyHandle {
  /** live equirect radiance texture — assign to scene.background */
  texture: InstanceType<THREE['Texture']>;
  /** PMREM env texture — assign to scene.environment */
  env: InstanceType<THREE['Texture']>;
  /** normalized sun direction (world, +Y up) */
  sunDir: InstanceType<THREE['Vector3']>;
  /** set sun by elevation/azimuth in degrees; triggers a re-bake */
  setSun(elevationDeg: number, azimuthDeg: number): void;
  /** call each frame — re-bakes if the sun has moved past epsilon */
  update(force?: boolean): void;
  /** current sun angles */
  sun: { el: number; az: number };
  dispose(): void;
}

const FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform vec3 uSunDir;      // toward the sun, normalized
uniform float uSunI;       // solar radiance scale
uniform vec3 uCamPos;      // observer position (km, planet at origin)

// planet + shell (km)
const float Rp = 6360.0, Rt = 6460.0;
// rayleigh: spectral scatter / scale height (km)
const vec3  bR = vec3(5.8e-3, 13.5e-3, 33.1e-3);
const float HR = 8.0;
// mie: aerosol scatter / scale height — dawn haze lives here
uniform float uMie;        // ~3.5e-3
const float HM = 1.2;
uniform float uMieG;       // HG asymmetry ~0.82
// ozone: chappuis-band absorption — the deep blue of blue hour
const vec3  bO = vec3(0.650e-3, 1.881e-3, 0.085e-3);

vec2 rsi(float r, vec3 ro, vec3 rd) {
  float b = dot(ro, rd);
  float c = dot(ro, ro) - r * r;
  float d = b * b - c;
  if (d < 0.0) return vec2(1e9, -1e9);
  d = sqrt(d);
  return vec2(-b - d, -b + d);
}

float densR(float h) { return exp(-max(h, 0.0) / HR); }
float densM(float h) { return exp(-max(h, 0.0) / HM); }
float densO(float h) { float x = (h - 25.0) / 15.0; return exp(-x * x); }

// transmittance from point p along sunDir through the whole shell;
// zero if the planet body blocks the sun (earth shadow = terminator)
vec3 transToSun(vec3 p) {
  vec2 tE = rsi(Rp, p, uSunDir);
  if (tE.y > 0.0) return vec3(0.0);
  vec2 tA = rsi(Rt, p, uSunDir);
  float len = tA.y;
  float step = len / 8.0;
  vec3 od = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    vec3 s = p + uSunDir * (step * (float(i) + 0.5));
    float h = length(s) - Rp;
    od += (bR * densR(h) + vec3(uMie * densM(h)) + bO * densO(h)) * step;
  }
  return exp(-od);
}

void main() {
  // equirect → direction, three's convention: u = atan(z, x)/2π + 0.5
  float a = (vUv.x - 0.5) * 6.2831853;
  float lat = (vUv.y - 0.5) * 3.14159265;
  vec3 rd = vec3(cos(a) * cos(lat), sin(lat), sin(a) * cos(lat));
  vec3 ro = uCamPos;

  vec2 tA = rsi(Rt, ro, rd);
  vec2 tE = rsi(Rp, ro, rd);
  float tEnd = tE.y > 0.0 ? tE.x : tA.y;   // stop at the ground
  float tStart = max(tA.x, 0.0);
  float len = max(tEnd - tStart, 0.0);
  const int N = 22;
  float step = len / float(N);
  vec3 od = vec3(0.0);        // accumulated extinction, camera → sample
  vec3 sum = vec3(0.0);
  float mu = dot(rd, uSunDir);
  // Henyey–Greenstein forward lobe + isotropic rayleigh ~ (1+μ²) · 3/(16π)
  float g = uMieG;
  float phM = (1.0 - g * g) / (12.566 * pow(1.0 + g * g - 2.0 * g * mu, 1.5));
  float phR = 0.0597 * (1.0 + mu * mu);
  for (int i = 0; i < N; i++) {
    vec3 s = ro + rd * (tStart + step * (float(i) + 0.5));
    float h = length(s) - Rp;
    vec3 ext = bR * densR(h) + vec3(uMie * densM(h)) + bO * densO(h);
    od += ext * step;
    vec3 tSun = transToSun(s);
    sum += tSun * exp(-od) * (bR * densR(h) * phR + vec3(uMie * densM(h)) * phM) * step;
  }
  vec3 col = sum * uSunI * 12.0;

  // solar disc through its own transmittance
  float tCam = 0.0;
  {
    vec2 g2 = rsi(Rt, ro, uSunDir);
    float l2 = g2.y;
    float st = l2 / 8.0;
    vec3 od2 = vec3(0.0);
    for (int i = 0; i < 8; i++) {
      vec3 s = ro + uSunDir * (st * (float(i) + 0.5));
      float h = length(s) - Rp;
      od2 += (bR * densR(h) + vec3(uMie * densM(h)) + bO * densO(h)) * st;
    }
    // sun visible only if the ray clears the planet limb — solar
    // angular radius 0.267° ⇒ cos ≈ 0.9999891
    vec2 e2 = rsi(Rp, ro, uSunDir);
    float disc = smoothstep(0.9999855, 0.9999895, mu);
    if (e2.y < 0.0) col += exp(-od2) * disc * uSunI * 14000.0;
    tCam = e2.y;
  }

  // below the horizon: the cloud-sea albedo the camera can't see in
  // the sky but every specular surface reflects — warm lit tops
  if (tE.y > 0.0) col = mix(col, vec3(0.30, 0.26, 0.22) * uSunI, 0.85);
  gl_FragColor = vec4(col, 1.0);
}
`;

const VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;

export function createSky(T: THREE, renderer: InstanceType<THREE['WebGLRenderer']>,
  opts: { width?: number; height?: number; mie?: number; mieG?: number; sunI?: number } = {}): SkyHandle {

  const w = opts.width ?? 1024, h = opts.height ?? 512;
  const rt = new T.WebGLRenderTarget(w, h, {
    type: T.HalfFloatType, format: T.RGBAFormat,
    minFilter: T.LinearFilter, magFilter: T.LinearFilter, depthBuffer: false,
  });
  rt.texture.mapping = T.EquirectangularReflectionMapping;

  const scene = new T.Scene();
  const cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const mat = new T.ShaderMaterial({
    uniforms: {
      uSunDir: { value: new T.Vector3(1, 0, 0) },
      uSunI: { value: opts.sunI ?? 1.0 },
      uMie: { value: opts.mie ?? 3.5e-3 },
      uMieG: { value: opts.mieG ?? 0.82 },
      uCamPos: { value: new T.Vector3(0, 6361.25, 0) }, // 1.25 km observer
    },
    vertexShader: VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false,
  });
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false;
  scene.add(quad);

  const pmrem = new T.PMREMGenerator(renderer);
  let envRT: InstanceType<THREE['WebGLRenderTarget']> | null = null;

  const sunDir = new T.Vector3(1, 0.02, 0).normalize();
  const sun = { el: 1.2, az: 0 };
  let bakedEl = NaN, bakedAz = NaN, pending = true;
  let lastEnvMs = 0;

  const bake = () => {
    // sun dir: azimuth 0 = +X (east), elevation up
    const el = sun.el * Math.PI / 180, az = sun.az * Math.PI / 180;
    sunDir.set(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)).normalize();
    mat.uniforms.uSunDir.value.copy(sunDir);
    renderer.setRenderTarget(rt);
    renderer.render(scene, cam);
    renderer.setRenderTarget(null);
    // PMREM regen is a ~10 ms hitch — the equirect rebakes with every
    // sun tick but the env light only needs to track every ~20 s
    const now = performance.now();
    if (!envRT || now - lastEnvMs > 20000) {
      envRT?.dispose();
      envRT = pmrem.fromEquirectangular(rt.texture);
      lastEnvMs = now;
    }
    bakedEl = sun.el; bakedAz = sun.az; pending = false;
  };
  bake();

  return {
    texture: rt.texture,
    get env() { return envRT!.texture as InstanceType<THREE['Texture']>; },
    sunDir,
    sun,
    setSun(el, az) { sun.el = el; sun.az = az; if (Math.abs(el - bakedEl) > 0.04 || Math.abs(az - bakedAz) > 0.04) pending = true; },
    update(force = false) { if (force || pending) bake(); },
    dispose() { rt.dispose(); envRT?.dispose(); pmrem.dispose(); mat.dispose(); quad.geometry.dispose(); },
  };
}

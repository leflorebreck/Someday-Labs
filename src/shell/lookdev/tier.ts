// LOOKDEV TIER — the §7 device tier, runnable standalone for I1.
// Detection = GL capability + device signals + a ≤300 ms GPU
// micro-benchmark. Battery folds INTO the tier (capping at medium)
// instead of silently disabling GL — the Intro.tsx battLow defect.
// `?tier=high|medium|low` overrides for measurement; the live
// downgrade (2 s under target → drop one tier) runs in the loop.

import type { THREE } from '../../space/render';

export type Tier = 'high' | 'medium' | 'low' | 'still';

export interface TierBudget {
  dprCap: number;          // renderer pixel-ratio cap
  msaaSamples: number;     // render-target MSAA (WebGL2)
  gtao: boolean;           // GTAO pass on the near field
  shadowMap: number;       // sun shadow-map size
  cloudVerts: number;      // cloud-sea grid resolution (verts/side)
  wispCount: number;       // impostor wisps above the sea
  atmoSize: [number, number]; // equirect bake size
  bloom: boolean;
  targetFps: number;       // sustained target
  p95Ms: number;           // p95 frame-time bar
}

export const BUDGET: Record<Exclude<Tier, 'still'>, TierBudget> = {
  // gtao: measured defect — on the large flat deck it produces blocky
  // false-occlusion patches from grazing-angle depth banding; kept off
  // until a temporal/upsample fix lands (I2). Enable with ?ao=1.
  // msaaSamples 0 on High: on Apple-silicon Metal, 2–4× MSAA on the
  // half-float HDR target costs ~10 ms/frame (fill-bound) and pushes
  // p95 over the 20 ms bar. Aliasing is carried by grain + native DPR
  // until the §4.8 TAA lands in I2.
  high:   { dprCap: 2,   msaaSamples: 0, gtao: false, shadowMap: 4096, cloudVerts: 220, wispCount: 10, atmoSize: [1024, 512], bloom: true,  targetFps: 60, p95Ms: 20 },
  medium: { dprCap: 1.5, msaaSamples: 2, gtao: false, shadowMap: 2048, cloudVerts: 140, wispCount: 6,  atmoSize: [768, 384],  bloom: true,  targetFps: 30, p95Ms: 36 },
  low:    { dprCap: 1,   msaaSamples: 0, gtao: false, shadowMap: 1024, cloudVerts: 100, wispCount: 4,  atmoSize: [512, 256],  bloom: false, targetFps: 30, p95Ms: 36 },
};

export interface TierReport {
  tier: Tier;
  reason: string;
  gpu: string;
  signals: { cores: number; mem?: number; saveData: boolean; battLow: boolean | null; benchMs?: number };
}

const glOK = (): boolean => {
  try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; }
};

export function gpuString(): string {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') ?? c.getContext('webgl');
    if (!gl) return 'none';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const r = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    return String(r ?? 'unknown');
  } catch { return 'unknown'; }
}

// ~300 ms micro-benchmark: a representative fullscreen noise+scatter
// fragment load at a fixed small target. Software rasterizers trip it.
export function gpuBench(T: THREE, renderer: InstanceType<THREE['WebGLRenderer']>, ms = 280): number {
  const scene = new T.Scene();
  const cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const mat = new T.ShaderMaterial({
    uniforms: { uT: { value: 0 } },
    vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `precision highp float; uniform float uT;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
      void main(){ vec2 uv = gl_FragCoord.xy*0.006; float a=0.,amp=1.,f=1.;
        for(int i=0;i<10;i++){ a += amp*h(floor(uv*f)); amp*=0.5; f*=2.03; }
        gl_FragColor = vec4(vec3(a)*(0.8+0.2*sin(uT)), 1.); }`,
  });
  scene.add(new T.Mesh(new T.PlaneGeometry(2, 2), mat));
  const rt = new T.WebGLRenderTarget(640, 360);
  renderer.setRenderTarget(rt);
  const t0 = performance.now();
  let n = 0;
  while (performance.now() - t0 < ms) {
    mat.uniforms.uT.value = performance.now() / 1000;
    renderer.render(scene, cam); n++;
  }
  const gl = renderer.getContext();
  if (gl.finish) gl.finish();
  const dt = (performance.now() - t0) / n;
  renderer.setRenderTarget(null);
  rt.dispose(); mat.dispose(); (scene.children[0] as unknown as { geometry: { dispose(): void } }).geometry.dispose();
  return dt; // ms per frame at 640×360
}

function lowPowerSync(): boolean {
  const n = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  return !!(n.connection?.saveData) || (n.hardwareConcurrency ?? 8) <= 4 || (n.deviceMemory ?? 8) <= 2;
}

async function batteryLow(): Promise<boolean | null> {
  const nav = navigator as Navigator & { getBattery?: () => Promise<{ level: number; charging: boolean }> };
  if (!nav.getBattery) return null;
  try { const b = await nav.getBattery(); return !b.charging && b.level <= 0.2; } catch { return null; }
}

// GPU-name heuristics — coarse, only used to seed; the benchmark and
// the live downgrade do the real deciding.
function seedFromGpu(gpu: string): Tier {
  const g = gpu.toLowerCase();
  if (/swiftshader|llvmpipe|software|basic render/.test(g)) return 'low';
  if (/apple m|apple gpu|m[1-4]\b.*metal/.test(g)) return 'high';
  if (/rtx|radeon rx|geforce|arc/.test(g)) return 'high';
  if (/intel.*(hd|uhd)|iris|mali|adreno|videocore/.test(g)) return 'medium';
  return 'medium';
}

export async function detectTier(T: THREE, renderer: InstanceType<THREE['WebGLRenderer']>, override?: string): Promise<TierReport> {
  const gpu = gpuString();
  const batt = await batteryLow();
  const sig = { cores: navigator.hardwareConcurrency ?? 8, mem: (navigator as Navigator & { deviceMemory?: number }).deviceMemory, saveData: !!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData, battLow: batt };
  if (override === 'high' || override === 'medium' || override === 'low') {
    return { tier: override, reason: `?tier=${override} override`, gpu, signals: sig };
  }
  if (!glOK()) return { tier: 'still', reason: 'no webgl2', gpu, signals: sig };
  let tier = seedFromGpu(gpu);
  let reason = `gpu seed ${tier}`;
  // micro-benchmark decides when the seed is unsure
  const benchMs = gpuBench(T, renderer);
  if (benchMs > 30) tier = 'low';
  else if (benchMs > 9 && tier === 'high') tier = 'medium';
  reason += `, bench ${benchMs.toFixed(1)} ms/frame`;
  // power/thermal signals cap at medium — never off
  if ((sig.saveData || sig.cores <= 4 || (sig.mem ?? 8) <= 2 || batt) && tier === 'high') {
    tier = 'medium'; reason += ', power-capped';
  }
  if (lowPowerSync() && tier === 'high') tier = 'medium';
  return { tier, reason, gpu, signals: { ...sig, benchMs } };
}

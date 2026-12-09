// POST CHAIN — HDR half-float → GTAO (clip-boxed to the platform's
// near field) → bloom on >1.0 radiance only (sun + speculars + the
// house's lit interior) → AgX + sRGB output → film grain ≤2% and a
// quiet vignette. MSAA on the HDR target; no TAA in I1 (a near-
// static frame — noted in the report).

import type { THREE } from '../../space/render';
import type { TierBudget } from './tier';

interface ComposerLike {
  setPixelRatio(d: number): void;
  setSize(w: number, h: number): void;
  render(dt?: number): void;
  dispose(): void;
  passes: { enabled: boolean }[];
}

export interface PostHandle {
  render(dt?: number): void;
  resize(w: number, h: number): void;
  setGtao(on: boolean): void;
  setBloom(on: boolean): void;
  composer: ComposerLike;
  dispose(): void;
}

const GRAIN_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tDiffuse;
uniform float uTime, uAmt;
uniform vec2 uRes;
float ghash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec4 c = texture2D(tDiffuse, vUv);
  float n = ghash(vUv * uRes + vec2(uTime * 17.0, uTime * 29.0));
  float l = clamp(dot(c.rgb, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
  c.rgb += (n - 0.5) * uAmt * (0.35 + 0.65 * (1.0 - l));   // ≤2%, quieter in highlights
  float d = distance(vUv, vec2(0.5, 0.46));
  c.rgb *= 1.0 - smoothstep(0.60, 0.98, d) * 0.22;          // quiet vignette
  gl_FragColor = c;
}
`;

export async function createPost(T: THREE,
  renderer: InstanceType<THREE['WebGLRenderer']>,
  scene: InstanceType<THREE['Scene']>,
  camera: InstanceType<THREE['PerspectiveCamera']>,
  budget: TierBudget, aoClip: InstanceType<THREE['Box3']>): Promise<PostHandle> {

  const [{ EffectComposer }, { RenderPass }, { GTAOPass }, { UnrealBloomPass }, { OutputPass }, { ShaderPass }] = await Promise.all([
    import('three/examples/jsm/postprocessing/EffectComposer.js'),
    import('three/examples/jsm/postprocessing/RenderPass.js'),
    import('three/examples/jsm/postprocessing/GTAOPass.js'),
    import('three/examples/jsm/postprocessing/UnrealBloomPass.js'),
    import('three/examples/jsm/postprocessing/OutputPass.js'),
    import('three/examples/jsm/postprocessing/ShaderPass.js'),
  ]);

  const w = Math.max(2, Math.floor((renderer.domElement.clientWidth || 1280)));
  const h = Math.max(2, Math.floor((renderer.domElement.clientHeight || 720)));
  const rt = new T.WebGLRenderTarget(w, h, {
    type: T.HalfFloatType, samples: budget.msaaSamples,
    minFilter: T.LinearFilter, magFilter: T.LinearFilter,
  });
  const composer = new EffectComposer(renderer, rt);

  composer.addPass(new RenderPass(scene, camera));

  const gtao = new GTAOPass(scene, camera, w, h);
  gtao.blendIntensity = 0.8;
  // thick tolerance — the flat deck must not grow patchy false occlusion
  gtao.updateGtaoMaterial({ radius: 0.5, distanceExponent: 1.0, thickness: 5.0, scale: 1.3, samples: 16, distanceFallOff: 1.0 });
  gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 3.0, normalPhi: 5.0, radius: 6, rings: 4, samples: 16 });
  gtao.setSceneClipBox(aoClip);
  composer.addPass(gtao);

  const bloom = new UnrealBloomPass(new T.Vector2(w, h), 0.45, 0.55, 1.0);
  bloom.enabled = budget.bloom;
  composer.addPass(bloom);

  composer.addPass(new OutputPass());

  const grainMat = new T.ShaderMaterial({
    uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uAmt: { value: 0.016 }, uRes: { value: new T.Vector2(w, h) } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: GRAIN_FRAG, depthTest: false, depthWrite: false,
  });
  const grain = new ShaderPass(grainMat);
  composer.addPass(grain);

  gtao.enabled = budget.gtao;

  return {
    composer: composer as unknown as ComposerLike,
    render(dt) { grainMat.uniforms.uTime.value = performance.now() / 1000; composer.render(dt); },
    resize(nw, nh) { composer.setSize(nw, nh); gtao.setSize(nw, nh); grainMat.uniforms.uRes.value.set(nw, nh); },
    setGtao(on) { gtao.enabled = on; },
    setBloom(on) { bloom.enabled = on; },
    dispose() { composer.dispose(); rt.dispose(); },
  };
}

// POST CHAIN — HDR half-float → GTAO (clip-boxed to the platform's
// near field) → bloom on >1.0 radiance only (sun + speculars + the
// house's lit interior) → one merged final pass: AgX + sRGB + film
// grain ≤2% + quiet vignette, straight to screen. MSAA on the HDR
// target; no TAA in I1 (a near-static frame — noted in the report).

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

// FINAL PASS — OutputPass (AgX + sRGB) MERGED with grain + vignette.
// It must be a single pass: on ANGLE Metal any extra composited pass
// that writes into the composer's second buffer and is then sampled
// re-reads partially-stale tiles — the frame grows a dark wedge and
// blocky bands (the portrait-floor artifact). The last enabled pass
// always renders to screen, so this pass reads the HDR buffer and
// writes the canvas directly — exactly the buffer flow of a bare
// RenderPass→OutputPass chain. OutputShader structure copied from
// three/examples/jsm/shaders/OutputShader.js (r186).
const FINAL_VERT = /* glsl */ `
precision highp float;
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
attribute vec3 position;
attribute vec2 uv;
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}
`;

const FINAL_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tDiffuse;
uniform float uTime, uAmt, uVig;
uniform vec2 uRes;

#include <tonemapping_pars_fragment>
#include <colorspace_pars_fragment>

varying vec2 vUv;

void main() {
  vec4 c = texture2D( tDiffuse, vUv );

  // tone mapping — AgX (mirrors renderer.toneMapping)
  #ifdef AGX_TONE_MAPPING
    c.rgb = AgXToneMapping( c.rgb );
  #endif

  // sRGB transfer
  #ifdef SRGB_TRANSFER
    c = sRGBTransferOETF( c );
  #endif

  // film grain ≤2% + quiet vignette, on display-referred values.
  float n = 0.5; // NOISE-BIND-TEST
  float l = clamp( dot( c.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ), 0.0, 1.0 );
  c.rgb += ( n - 0.5 ) * uAmt * ( 0.35 + 0.65 * ( 1.0 - l ) );
  float d = distance( vUv, vec2( 0.5, 0.46 ) );
  c.rgb *= 1.0 - smoothstep( 0.60, 0.98, d ) * uVig;

  gl_FragColor = c;
}
`;

export async function createPost(T: THREE,
  renderer: InstanceType<THREE['WebGLRenderer']>,
  scene: InstanceType<THREE['Scene']>,
  camera: InstanceType<THREE['PerspectiveCamera']>,
  budget: TierBudget, aoClip: InstanceType<THREE['Box3']>): Promise<PostHandle> {

  const [{ EffectComposer }, { RenderPass }, { GTAOPass }, { UnrealBloomPass }, { ShaderPass }] = await Promise.all([
    import('three/examples/jsm/postprocessing/EffectComposer.js'),
    import('three/examples/jsm/postprocessing/RenderPass.js'),
    import('three/examples/jsm/postprocessing/GTAOPass.js'),
    import('three/examples/jsm/postprocessing/UnrealBloomPass.js'),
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

  // threshold 2.0 — the dawn deck's grazing specular fan sits at
  // ~1–2 radiance; if it crosses into bloom the downsampled mips
  // alias into blocky patches. Only the sun disc (×10³), lit
  // windows and true glints may bloom.
  const bloom = new UnrealBloomPass(new T.Vector2(w, h), 0.32, 0.45, 4.0);
  bloom.enabled = budget.bloom;
  composer.addPass(bloom);

  const params = new URLSearchParams(location.search);
  const bare = params.has('bare'), onlygrain = params.has('onlygrain');
  const nobloom = params.has('nobloom'), nograin = params.has('nograin'), nogtao = params.has('nogtao');

  const noiseTex = (() => {
    const N = 256, data = new Uint8Array(N * N * 4);
    let s = 1339;
    for (let i = 0; i < N * N; i++) {
      s = (s * 16807) % 2147483647;
      const v = (s / 2147483647) * 255;
      data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = v; data[i * 4 + 3] = 255;
    }
    const t = new T.DataTexture(data, N, N);
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.minFilter = t.magFilter = T.LinearFilter;
    t.needsUpdate = true;
    return t;
  })();

  const finalMat = new T.RawShaderMaterial({
    defines: { AGX_TONE_MAPPING: '', SRGB_TRANSFER: '' },
    uniforms: {
      tDiffuse: { value: null },
      tNoise: { value: noiseTex },
      toneMappingExposure: { value: renderer.toneMappingExposure },
      uTime: { value: 0 }, uAmt: { value: 0.016 }, uVig: { value: 0.22 },
      uRes: { value: new T.Vector2(w, h) },
    },
    vertexShader: FINAL_VERT,
    fragmentShader: params.has('graincopy')
      ? 'precision highp float; varying vec2 vUv; uniform sampler2D tDiffuse; void main(){ gl_FragColor = texture2D(tDiffuse, vUv); }'
      : params.has('grainfill')
        ? 'precision highp float; void main(){ gl_FragColor = vec4(0.0, 1.0, 0.0, 1.0); }'
        : FINAL_FRAG,
    depthTest: false, depthWrite: false,
  });
  const finalPass = new ShaderPass(finalMat);
  composer.addPass(finalPass);

  if (params.has('realout')) {
    const { OutputPass } = await import('three/examples/jsm/postprocessing/OutputPass.js');
    composer.addPass(new OutputPass());
    finalPass.enabled = false;
  }

  // debug bisection flags — applied last so they win over budget.
  // The final pass always stays enabled (it is the tonemap+output);
  // ?bare / ?nograin zero its grain & vignette instead.
  gtao.enabled = budget.gtao;
  if (bare || onlygrain || nogtao) gtao.enabled = false;
  if (bare || onlygrain || nobloom) bloom.enabled = false;
  if (bare || nograin) { finalMat.uniforms.uAmt.value = 0; finalMat.uniforms.uVig.value = 0; }
  void onlygrain;

  return {
    composer: composer as unknown as ComposerLike,
    render(dt) { finalMat.uniforms.uTime.value = performance.now() / 1000; composer.render(dt); },
    resize(nw, nh) { composer.setSize(nw, nh); gtao.setSize(nw, nh); finalMat.uniforms.uRes.value.set(nw, nh); },
    setGtao(on) { gtao.enabled = on; },
    setBloom(on) { bloom.enabled = on; },
    dispose() { composer.dispose(); rt.dispose(); },
  };
}

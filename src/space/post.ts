// ─────────────────────────────────────────────────────────────
// POST CHAIN — the shared HDR post pipeline for live views (S7).
// Half-float target (MSAA on WebGL2) → RenderPass → GTAO
// clip-boxed to the near field → bloom on >threshold radiance
// only → one merged final pass (tone map + sRGB + grain +
// vignette, straight to screen). The merged last pass is
// deliberate: on ANGLE Metal an extra composited pass can re-read
// stale tiles (the lookdev lane measured the wedge artifact).
//
// The lookdev cinematic and the world view share these pieces;
// per-view differences live in the PostBudget, not forked code.
// ─────────────────────────────────────────────────────────────

import type { THREE } from './render';

export interface PostBudget {
  msaaSamples: number;
  gtao: boolean;
  gtaoSamples: number;
  gtaoRadius: number;
  gtaoClip: number;          // half-extent of the AO clip box, meters — 0 = whole scene
  bloom: boolean;
  bloomStrength: number;
  bloomThreshold: number;
  grain: number;             // 0..~0.02
  vignette: number;          // 0..~0.3
}

export interface PostHandle {
  render(dt?: number): void;
  resize(w: number, h: number): void;
  setGtao(on: boolean): void;
  setBloom(on: boolean): void;
  setGrain(amount: number): void;
  setVignette(amount: number): void;
  /** move the AO clip box — the world view follows its camera */
  setAoClip(box: InstanceType<THREE['Box3']> | null): void;
  updateGtao(params: { radius?: number; samples?: number }): void;
  composer: { setPixelRatio(d: number): void; setSize(w: number, h: number): void; render(dt?: number): void; dispose(): void; passes: { enabled: boolean }[] };
  dispose(): void;
}

// FINAL PASS — OutputPass-equivalent tone map + sRGB MERGED with
// grain + vignette so the last enabled pass writes the screen
// directly (the stale-tile artifact fix from the lookdev lane).
export const POST_VERT = /* glsl */ `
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

// supports ACES (the engine views) and AgX (the lookdev cinematic)
// — whichever define the caller sets on the material.
export const POST_FINAL_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tDiffuse;
uniform float uTime, uAmt, uVig;
uniform vec2 uRes;

#include <tonemapping_pars_fragment>
#include <colorspace_pars_fragment>

varying vec2 vUv;

void main() {
  vec4 c = texture2D( tDiffuse, vUv );

  #ifdef AGX_TONE_MAPPING
    c.rgb = AgXToneMapping( c.rgb );
  #elif defined( ACES_FILMIC_TONE_MAPPING )
    c.rgb = ACESFilmicToneMapping( c.rgb );
  #endif

  #ifdef SRGB_TRANSFER
    c = sRGBTransferOETF( c );
  #endif

  // film grain ≤2% + quiet vignette, on display-referred values.
  float n = 0.5; // procedural hash lands when a noise map matters
  float l = clamp( dot( c.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ), 0.0, 1.0 );
  c.rgb += ( n - 0.5 ) * uAmt * ( 0.35 + 0.65 * ( 1.0 - l ) );
  float d = distance( vUv, vec2( 0.5, 0.46 ) );
  c.rgb *= 1.0 - smoothstep( 0.60, 0.98, d ) * uVig;

  gl_FragColor = c;
}
`;

// animated grain would shimmer; a fixed low-frequency-masking hash
// in-shader is enough at ≤2% — one cheap hash, no texture lookup
export const POST_GRAIN_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tDiffuse;
uniform float uTime, uAmt, uVig;
uniform vec2 uRes;

#include <tonemapping_pars_fragment>
#include <colorspace_pars_fragment>

varying vec2 vUv;

void main() {
  vec4 c = texture2D( tDiffuse, vUv );

  #ifdef AGX_TONE_MAPPING
    c.rgb = AgXToneMapping( c.rgb );
  #elif defined( ACES_FILMIC_TONE_MAPPING )
    c.rgb = ACESFilmicToneMapping( c.rgb );
  #endif

  #ifdef SRGB_TRANSFER
    c = sRGBTransferOETF( c );
  #endif

  vec2 g = fract( vUv * uRes * 0.37 + uTime * vec2( 11.7, 7.3 ) );
  float n = fract( sin( dot( g, vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
  float l = clamp( dot( c.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ), 0.0, 1.0 );
  c.rgb += ( n - 0.5 ) * uAmt * ( 0.35 + 0.65 * ( 1.0 - l ) );
  float d = distance( vUv, vec2( 0.5, 0.46 ) );
  c.rgb *= 1.0 - smoothstep( 0.60, 0.98, d ) * uVig;

  gl_FragColor = c;
}
`;

/** build the chain. `toneMap` selects the final-pass define;
    aoClip boxes the GTAO (a km-scale scene must bound the AO or
    the pass shades depth noise, not creases). */
export async function createPostChain(
  T: THREE,
  renderer: InstanceType<THREE['WebGLRenderer']>,
  scene: InstanceType<THREE['Scene']>,
  camera: InstanceType<THREE['PerspectiveCamera']>,
  budget: PostBudget,
  aoClip?: InstanceType<THREE['Box3']>,
  toneMap: 'aces' | 'agx' = 'aces',
): Promise<PostHandle> {
  const [{ EffectComposer }, { RenderPass }, { GTAOPass }, { UnrealBloomPass }, { ShaderPass }] = await Promise.all([
    import('three/examples/jsm/postprocessing/EffectComposer.js'),
    import('three/examples/jsm/postprocessing/RenderPass.js'),
    import('three/examples/jsm/postprocessing/GTAOPass.js'),
    import('three/examples/jsm/postprocessing/UnrealBloomPass.js'),
    import('three/examples/jsm/postprocessing/ShaderPass.js'),
  ]);

  const w = Math.max(2, Math.floor(renderer.domElement.clientWidth || 1280));
  const h = Math.max(2, Math.floor(renderer.domElement.clientHeight || 720));
  const rt = new T.WebGLRenderTarget(w, h, {
    type: T.HalfFloatType,
    samples: renderer.capabilities.isWebGL2 ? budget.msaaSamples : 0,
    minFilter: T.LinearFilter, magFilter: T.LinearFilter,
  });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));

  const gtao = new GTAOPass(scene, camera, w, h);
  gtao.blendIntensity = 0.8;
  // thick tolerance — open ground must not grow patchy false
  // occlusion from grazing-angle depth banding (lookdev's lesson)
  gtao.updateGtaoMaterial({ radius: budget.gtaoRadius, distanceExponent: 1.0, thickness: 5.0, scale: 1.3, samples: budget.gtaoSamples || 16, distanceFallOff: 1.0 });
  gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 3.0, normalPhi: 5.0, radius: 6, rings: 4, samples: 16 });
  if (aoClip) gtao.setSceneClipBox(aoClip);
  gtao.enabled = budget.gtao;
  composer.addPass(gtao);

  const bloom = new UnrealBloomPass(new T.Vector2(w, h), budget.bloomStrength, 0.45, budget.bloomThreshold);
  bloom.enabled = budget.bloom;
  composer.addPass(bloom);

  const defines: Record<string, string> = { SRGB_TRANSFER: '' };
  if (toneMap === 'agx') defines.AGX_TONE_MAPPING = '';
  else defines.ACES_FILMIC_TONE_MAPPING = '';
  const finalMat = new T.RawShaderMaterial({
    defines,
    uniforms: {
      tDiffuse: { value: null },
      toneMappingExposure: { value: renderer.toneMappingExposure },
      uTime: { value: 0 }, uAmt: { value: budget.grain }, uVig: { value: budget.vignette },
      uRes: { value: new T.Vector2(w, h) },
    },
    vertexShader: POST_VERT,
    fragmentShader: POST_GRAIN_FRAG,
    depthTest: false, depthWrite: false,
  });
  const finalPass = new ShaderPass(finalMat);
  composer.addPass(finalPass);

  return {
    composer: composer as unknown as PostHandle['composer'],
    render(dt) {
      finalMat.uniforms.uTime.value = performance.now() / 1000;
      // exposure rides the live renderer — weather/time can move it
      finalMat.uniforms.toneMappingExposure.value = renderer.toneMappingExposure;
      composer.render(dt);
    },
    resize(nw, nh) {
      composer.setSize(nw, nh); gtao.setSize(nw, nh);
      finalMat.uniforms.uRes.value.set(nw, nh);
    },
    setGtao(on) { gtao.enabled = on; },
    setBloom(on) { bloom.enabled = on; },
    setGrain(v) { finalMat.uniforms.uAmt.value = v; },
    setVignette(v) { finalMat.uniforms.uVig.value = v; },
    setAoClip(box) { gtao.setSceneClipBox(box as never); },
    updateGtao(p) {
      const u: Record<string, number> = {};
      if (p.radius !== undefined) u.radius = p.radius;
      if (p.samples !== undefined) u.samples = p.samples;
      gtao.updateGtaoMaterial(u);
    },
    dispose() { composer.dispose(); rt.dispose(); },
  };
}

// JOURNEY POST — the lookdev chain extended for the moving camera:
// HDR half-float → optional BokehPass (Act 1's shallow DoF only, §4.8)
// → bloom on >1.0 radiance → one merged final pass (AgX + sRGB +
// grain ≤2% + vignette + a uFade that takes the frame to black for
// the Act-2 seal). The final pass stays last so it renders to screen;
// RenderPass.scene swaps during the black for the room→world handoff.

import type { THREE } from '../../space/render';
import type { TierBudget } from '../lookdev/tier';

export interface JourneyPost {
  render(dt?: number): void;
  resize(w: number, h: number): void;
  setBloom(on: boolean): void;
  /** Act-2 handoff: swap the scene the RenderPass draws (during black) */
  setScene(scene: InstanceType<THREE['Scene']>): void;
  /** frame → black (seal) and back (eyelid). 0 = live, 1 = black */
  setFade(v: number): void;
  /** vignette strength 0..1 — the put-on's edge darkening */
  setVignette(v: number): void;
  /** Act-1 shallow DoF; focus distance in meters */
  setDof(on: boolean, focus?: number, aperture?: number): void;
  /** DoF cost knob — the depth pre-pass renders at k× resolution
      (0.5 halves the extra scene render's fill without softening
      the bokeh gather, which stays at full res) */
  setDofScale(k: number): void;
  dispose(): void;
}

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
uniform sampler2D tNoise;
uniform float uTime, uAmt, uVig, uFade;
uniform vec2 uRes;

#include <tonemapping_pars_fragment>
#include <colorspace_pars_fragment>

varying vec2 vUv;

void main() {
  vec4 c = texture2D( tDiffuse, vUv );
  #ifdef AGX_TONE_MAPPING
    c.rgb = AgXToneMapping( c.rgb );
  #endif
  #ifdef SRGB_TRANSFER
    c = sRGBTransferOETF( c );
  #endif
  float l = clamp( dot( c.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ), 0.0, 1.0 );
  c.rgb += ( texture2D(tNoise, vUv * uRes / 256.0 + uTime * vec2(0.9, 0.7)).r - 0.5 ) * uAmt * ( 0.35 + 0.65 * ( 1.0 - l ) );
  float d = distance( vUv, vec2( 0.5, 0.46 ) );
  c.rgb *= 1.0 - smoothstep( 0.60, 0.98, d ) * uVig;
  c.rgb *= 1.0 - uFade;
  gl_FragColor = c;
}
`;

export async function createJourneyPost(T: THREE,
  renderer: InstanceType<THREE['WebGLRenderer']>,
  scene: InstanceType<THREE['Scene']>,
  camera: InstanceType<THREE['PerspectiveCamera']>,
  budget: TierBudget): Promise<JourneyPost> {

  const [{ EffectComposer }, { RenderPass }, { UnrealBloomPass }, { ShaderPass }, { BokehPass }] = await Promise.all([
    import('three/examples/jsm/postprocessing/EffectComposer.js'),
    import('three/examples/jsm/postprocessing/RenderPass.js'),
    import('three/examples/jsm/postprocessing/UnrealBloomPass.js'),
    import('three/examples/jsm/postprocessing/ShaderPass.js'),
    import('three/examples/jsm/postprocessing/BokehPass.js'),
  ]);

  const w = Math.max(2, Math.floor(renderer.domElement.clientWidth || 1280));
  const h = Math.max(2, Math.floor(renderer.domElement.clientHeight || 720));
  const rt = new T.WebGLRenderTarget(w, h, {
    type: T.HalfFloatType, samples: budget.msaaSamples,
    minFilter: T.LinearFilter, magFilter: T.LinearFilter,
  });
  const composer = new EffectComposer(renderer, rt);

  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  // Act-1 DoF — real bokeh on the room only; disabled the rest of the
  // journey (§4.8: depth of field only in Act 1)
  const bokeh = new BokehPass(scene, camera, { focus: 1.4, aperture: 0.0018, maxblur: 0.011 });
  bokeh.enabled = false;
  composer.addPass(bokeh);

  const bloom = new UnrealBloomPass(new T.Vector2(w, h), 0.30, 0.42, 3.6);
  bloom.enabled = budget.bloom;
  composer.addPass(bloom);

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
      tDiffuse: { value: null }, tNoise: { value: noiseTex },
      toneMappingExposure: { value: renderer.toneMappingExposure },
      uTime: { value: 0 }, uAmt: { value: 0.016 }, uVig: { value: 0.0 },
      uFade: { value: 0 }, uRes: { value: new T.Vector2(w, h) },
    },
    vertexShader: FINAL_VERT,
    fragmentShader: FINAL_FRAG,
    depthTest: false, depthWrite: false,
  });
  composer.addPass(new ShaderPass(finalMat));

  let dofScale = 1;
  // composer feeds passes physical pixels (CSS size × pixelRatio) —
  // dofScale applies on top, and since renderer pixelRatio already
  // carries the journey's dynamic resScale, the depth pre-pass sags
  // and recovers with it for free (I3 §7 Act-1 headroom)
  const dofSize = (w: number, h: number) => bokeh.setSize?.(w * dofScale, h * dofScale);
  return {
    render(dt) { finalMat.uniforms.uTime.value = performance.now() / 1000; composer.render(dt); },
    resize(nw, nh) {
      composer.setSize(nw, nh);
      const pr = renderer.getPixelRatio();
      dofSize(nw * pr, nh * pr);
      finalMat.uniforms.uRes.value.set(nw, nh);
    },
    setBloom(on) { bloom.enabled = on; },
    setScene(s) { renderPass.scene = s; bokeh.scene = s; },
    setFade(v) { finalMat.uniforms.uFade.value = v; },
    setVignette(v) { finalMat.uniforms.uVig.value = v; },
    setDofScale(k) {
      dofScale = Math.min(1, Math.max(0.25, k));
      const el = renderer.domElement;
      const pr = renderer.getPixelRatio();
      dofSize((el.clientWidth || 1280) * pr, (el.clientHeight || 720) * pr);
    },
    setDof(on, focus, aperture) {
      bokeh.enabled = on;
      if (focus !== undefined) (bokeh as unknown as { uniforms?: { focus?: { value: number } } }).uniforms!.focus!.value = focus;
      if (aperture !== undefined) (bokeh as unknown as { uniforms?: { aperture?: { value: number } } }).uniforms!.aperture!.value = aperture;
    },
    dispose() { composer.dispose(); rt.dispose(); noiseTex.dispose(); },
  };
}

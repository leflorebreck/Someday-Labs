// AERIAL PERSPECTIVE — one shared physically-flavored fog model
// injected into every far-field material (terrain, cliff, house,
// rails get it too at near-zero effect). Exponential height fog
// (analytic integral along the ray) + thin uniform extinction +
// Henyey–Greenstein in-scatter toward the sun, colored from the
// live sun direction. Distance shapes dissolve into light instead
// of clipping at a fog wall — the thing that reads as "mountains".

import type { THREE } from '../../space/render';

export const AERIAL_GLSL = /* glsl */ `
uniform vec3 uAerCam;      // camera world pos (m)
uniform vec3 uAerSunDir;   // toward sun
uniform vec3 uAerSun;      // in-scatter sun color (linear, ~0..2)
uniform vec3 uAerAmb;      // ambient haze color
uniform float uAerD;       // uniform extinction /m
uniform float uAerHD;      // height-fog density at y=0
uniform float uAerHF;      // height-fog falloff /m

vec3 aerialColor(vec3 col, vec3 wp) {
  vec3 dv = wp - uAerCam;
  float dist = length(dv);
  if (dist < 1.0) return col;
  vec3 rd = dv / dist;
  // analytic integral of density = uAerHD*exp(-y/uAerHF) along the ray
  float b = 1.0 / uAerHF;
  float ey = exp(-uAerCam.y * b);
  float rk = rd.y * dist * b;
  float heightOD = uAerHD * ey * (rk > 1e-4 || rk < -1e-4 ? (1.0 - exp(-rk)) / (b * rd.y) : dist);
  float od = uAerD * dist + heightOD;
  float tr = exp(-od);
  float mu = clamp(dot(rd, uAerSunDir), -1.0, 1.0);
  float g = 0.55;
  float ph = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5); // ~HG, unnormalized
  vec3 scatter = uAerAmb * 0.22 + uAerSun * (0.10 + ph * 0.070);
  return col * tr + scatter * (1.0 - tr);
}
`;

export interface AerialHandle {
  /** shared uniform objects — mutate .value to retune globally */
  u: {
    cam: { value: InstanceType<THREE['Vector3']> };
    sunDir: { value: InstanceType<THREE['Vector3']> };
    sun: { value: InstanceType<THREE['Color']> };
    amb: { value: InstanceType<THREE['Color']> };
    d: { value: number };
    hd: { value: number };
    hf: { value: number };
  };
  /** patch a standard/physical material in place */
  apply(mat: InstanceType<THREE['Material']>): void;
}

export function createAerial(T: THREE): AerialHandle {
  const u = {
    cam: { value: new T.Vector3(0, 2, 0) },
    sunDir: { value: new T.Vector3(1, 0.02, 0) },
    sun: { value: new T.Color(1.0, 0.62, 0.34) },
    amb: { value: new T.Color(0.32, 0.40, 0.52) },
    d: { value: 5.5e-6 },        // ~6% extinction at 10 km
    hd: { value: 9.0e-5 },       // height fog density at deck level
    hf: { value: 320 },          // fog thickness (m)
  };

  const apply: AerialHandle['apply'] = (mat) => {
    const m = mat as InstanceType<THREE['Material']> & { onBeforeCompile?: (shader: { uniforms: Record<string, { value: unknown }>; vertexShader: string; fragmentShader: string }) => void };
    if (mat.userData.aerial) return;
    mat.userData.aerial = true;
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uAerCam = u.cam;
      shader.uniforms.uAerSunDir = u.sunDir;
      shader.uniforms.uAerSun = u.sun;
      shader.uniforms.uAerAmb = u.amb;
      shader.uniforms.uAerD = u.d;
      shader.uniforms.uAerHD = u.hd;
      shader.uniforms.uAerHF = u.hf;
      shader.vertexShader = shader.vertexShader
        .replace('void main() {', 'varying vec3 vAerW;\nvoid main() {')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vAerW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', `varying vec3 vAerW;\n${AERIAL_GLSL}\nvoid main() {`)
        .replace('#include <fog_fragment>', 'gl_FragColor.rgb = aerialColor(gl_FragColor.rgb, vAerW);');
    };
    (mat as { customProgramCacheKey?: () => string }).customProgramCacheKey = () => 'aerial1';
  };

  return { u, apply };
}

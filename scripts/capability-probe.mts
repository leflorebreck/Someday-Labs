// CAPABILITY PROBE — what this environment actually supports.
// Drives the generation and realism ladders (R0/R1), worker strategy,
// and honest degradation. Output lands in docs/imagine-audit.md.
// Run against `npx vite --port 5199` (any page; probing happens in-page).

import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';

const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage();
await page.goto('http://localhost:5199/');

const probe = await page.evaluate(async () => {
  const out: Record<string, unknown> = {};
  // WebGL2
  const cv = document.createElement('canvas');
  const gl = cv.getContext('webgl2', { failIfMajorPerformanceCaveat: false });
  out.webgl2 = !!gl;
  if (gl) {
    out.maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    out.maxVertexTextures = gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS);
    out.maxSamples = gl.getParameter(gl.MAX_SAMPLES);
    out.floatColorBuffer = !!gl.getExtension('EXT_color_buffer_float');
    out.floatLinear = !!gl.getExtension('OES_texture_float_linear');
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    out.anisoMax = aniso ? gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) : 0;
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    out.gpuRenderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'masked';
  }
  // WebGPU
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  out.webgpu = !!(gpu && await gpu.requestAdapter().catch(() => null));
  // OffscreenCanvas / workers / SAB / WASM
  out.offscreenCanvas = typeof OffscreenCanvas !== 'undefined';
  out.worker = typeof Worker !== 'undefined';
  out.crossOriginIsolated = self.crossOriginIsolated === true;
  out.sharedArrayBuffer = typeof SharedArrayBuffer !== 'undefined' && self.crossOriginIsolated === true;
  out.hardwareConcurrency = navigator.hardwareConcurrency;
  out.deviceMemory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 'unreported';
  // WASM SIMD probe (standard detection binary)
  try {
    const simd = new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,10,1,8,0,65,0,253,15,253,98,11]);
    out.wasmSimd = WebAssembly.validate(simd);
  } catch { out.wasmSimd = false; }
  return out;
});
console.log(JSON.stringify(probe, null, 2));
await browser.close();

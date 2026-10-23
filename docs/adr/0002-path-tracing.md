# ADR 0002 — three-gpu-pathtracer + three-mesh-bvh for the R1 tier

Status: accepted (M9 implements R1; H-M6 extends it to R2 — a wider
bound, not a new renderer: 1.2 km near field, 5 bounces, 1K env
capture vs R1's 400 m / 3 / 512. Same capability probe, same honest
fallback. R3 remains declared-not-wired.)

## Context

R1 "Studio" is progressive path tracing of a bounded near field. Hand-
rolling a BVH + path tracer in this codebase is months of work and would
ship worse than a maintained library. The capability probe: WebGL2 with
`EXT_color_buffer_float`, `OES_texture_float_linear`, 16K textures —
sufficient for the WebGL2 path of `three-gpu-pathtracer` (no WebGPU
required).

## Decision

Use `three-gpu-pathtracer` (with `three-mesh-bvh` for BVH construction):

- Bounded near-field render in the viewport after stillness / on request.
- Far field contributes via an environment captured from R0 — the
  approximation is documented in the Details drawer.
- Denoiser: deferred — ship convergence + progress readout first; OIDN
  WASM is heavy and SAB-blocked. Re-evaluate at M9 with measurements.
- R1 stays behind a feature flag + capability probe; failure → R0, honestly.

## Rejected

- WebGPU path tracing — WebGPU is present on this machine but the WebGL2
  path covers it and the fallback story is uniform.
- Full-scene tracing — triangle budget is capped around the camera; the
  doc'd far-field approximation stands.

## Consequences

+ R1 is achievable at M9 scope.
− Accumulation must reset on any camera/world change — plumbing work in
  the Reality Engine render-state boundary (§3.6).

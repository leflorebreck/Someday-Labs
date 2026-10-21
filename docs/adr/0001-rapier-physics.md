# ADR 0001 — Rapier for world physics and the avatar controller

Status: accepted (M6/M10 implement)

## Context

Be mode needs a character controller against streamed terrain and arbitrary
placed entities; §9 physics tests (drop/tip/push/launch) need general
rigid-body dynamics on any entity. The bespoke solver family
(`marble`, `chairTip`/`topple`, `launcher`, `rocket`) is deliberately
domain-locked — each produces an immutable, deterministic run record and
cannot generalize to "walk on a generated heightfield" or "collide any
prop."

## Decision

Add `@dimforge/rapier3d-compat` (lazy-loaded dynamic import; WASM inlined
as base64 — no COOP/COEP needed, which the capability probe confirms we
lack: `SharedArrayBuffer` unavailable, `crossOriginIsolated` false).

- **Rapier serves**: avatar capsule collision vs heightfield/structure
  colliders, and §9.3 physics-test experiments.
- **Bespoke solvers stay** for every recorded, deterministic run domain —
  immutable records keep their exactness and per-solver `solver:` labels.
- Rapier runs get their own honest badge ("Physics · Rapier rigid body")
  and record solver + version in the run; determinism is per-build (WASM
  floats), documented — not cross-build.

## Rejected

- Extend bespoke solvers to arbitrary terrain — a character controller is
  a narrow-phase problem, not a domain model; weeks of work to be worse.
- cannon-es / ammo — less maintained, worse character controller, larger.
- Making Rapier the only runtime — breaks immutable recorded-run determinism.

## Consequences

+ Real collision/step/slope behavior in Be mode; physics tests on anything.
+ Heightfield colliders map 1:1 onto our tile data.
− ~1.5 MB lazy chunk (loaded only when Be mode or a physics test is used).
− Two physics worlds to keep honest; mitigated by the `SimMode` contract
  and per-run solver labels.

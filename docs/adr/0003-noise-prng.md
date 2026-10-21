# ADR 0003 — in-house seeded noise and PRNG

Status: accepted

## Context

World generation must be deterministic and order-independent at tile
granularity: `final(tile) = apply(deltas, generate(seed, versions, spec, tile))`.
Every sample needs to be keyed by `(seed, tileX, tileY, …)` directly.

## Decision

In-house in `src/world/`:

- `hash3(x, y, seed)` — 32-bit integer avalanche hash (xxhash-style
  mixing) → deterministic per coordinate, order-independent.
- `valueNoise2D/3D`, `fbm`, `ridged`, `billow`, domain warp built on the
  hash — all integer-keyed lattice evaluation with float interpolation.
- `prng(seed)` — mulberry32 for local streams (settlement details, scatter
  jitter) where a sequential stream is what the algorithm wants.

## Rejected

- `simplex-noise` etc. — fine libraries, but their seeding wraps a shared
  PRNG instance rather than per-coordinate hashing; tile order-
  independence would need a generator per tile anyway, at which point the
  library buys ~100 lines.
- float-keyed hashing — integer hashing avoids any platform float drift
  at lattice boundaries.

## Consequences

+ Determinism is testable by construction (tile-hash tests, seam tests
  compare shared edges exactly).
+ Zero deps.
− We own correctness — mitigated by determinism + seam tests at M3.

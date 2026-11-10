# Build benchmark — Phase 1 baseline

Generated 2026-11-10T18:27:10.415Z · judge: gemini-3.5-flash-lite · deterministic renders, 4 fixed views/prompt (front/side/top/¾)

**Scoring.** Silhouette IoU is fit-to-input where a single reference view exists (car photo, 747/Eiffel drawings) — labeled, **not** accuracy. No held-out reference views exist for any prompt, so the held-out accuracy column is honestly empty. VLM scores are 1–5 means over 3 samples per render across the 4 views (± = max spread within a view); they grade the build against the *prompt*, not a reference.

| # | prompt | category | rung | parts | dims | verify | fit-to-input IoU | held-out | recog | prop | feat | mat | art | note |
|---|--------|----------|------|-------|------|--------|------------------|----------|-------|------|------|-----|-----|------|
| 1 | a wooden table | ordinary-catalog | catalog | 6 | — | — | — | — | 4.50±0.00 | 4.00±0.00 | 2.92±1.00 | 4.25±0.00 | 3.67±2.00 |  |
| 2 | a sofa | ordinary-catalog | catalog | 12 | — | — | — | — | 5.00±0.00 | 4.75±0.00 | 3.75±0.00 | 4.25±0.00 | 4.83±1.00 |  |
| 3 | a desk lamp | ordinary-catalog | catalog | 6 | — | — | — | — | 4.25±0.00 | 3.50±0.00 | 3.25±0.00 | 3.25±0.00 | 3.25±0.00 |  |
| 4 | a wine bottle | ordinary-catalog | catalog | 4 | — | — | — | — | 4.25±0.00 | 4.00±0.00 | 3.50±0.00 | 3.25±0.00 | 4.50±0.00 |  |
| 5 | a mug | ordinary-catalog | catalog | 3 | — | — | — | — | 4.17±1.00 | 3.75±0.00 | 3.00±1.00 | 3.00±0.00 | 4.00±0.00 |  |
| 6 | a bookshelf | ordinary-catalog | catalog | 8 | — | — | — | — | 1.00±0.00 | 2.25±0.00 | 1.00±0.00 | 2.75±1.00 | 4.92±1.00 |  |
| 7 | a door | ordinary-catalog | catalog | 7 | — | — | — | — | 3.25±0.00 | 3.50±0.00 | 1.83±1.00 | 2.25±0.00 | 4.75±0.00 |  |
| 8 | a laptop | ordinary-catalog | catalog | 6 | — | — | — | — | 3.17±1.00 | 2.92±1.00 | 1.75±0.00 | 2.25±0.00 | 4.25±0.00 |  |
| 9 | a hammock | ordinary-other | approximation | 1 | — | — | — | — | 1.00±0.00 | 1.00±0.00 | 1.00±0.00 | 1.00±0.00 | 3.00±0.00 | assemble unavailable or spec rejected — generic single-part fallback |
| 10 | a ladder | ordinary-other | assemble/free | 12 | — | — | — | — | 3.00±0.00 | 2.25±0.00 | 2.50±0.00 | 3.25±0.00 | 2.50±0.00 |  |
| 11 | a bicycle | ordinary-other | approximation | 1 | — | — | — | — | 1.00±0.00 | 1.00±0.00 | 1.00±0.00 | 1.00±0.00 | 2.67±4.00 | assemble unavailable or spec rejected — generic single-part fallback |
| 12 | a guitar | ordinary-other | assemble/free | 12 | — | — | — | — | 1.50±0.00 | 1.50±0.00 | 1.50±0.00 | 2.08±1.00 | 1.50±0.00 |  |
| 13 | a kettle | ordinary-other | approximation | 1 | — | — | — | — | 1.00±0.00 | 1.00±0.00 | 1.00±0.00 | 1.08±1.00 | 5.00±0.00 | assemble unavailable or spec rejected — generic single-part fallback |
| 14 | a cat | organic | assemble/free | 12 | — | — | — | — | 1.50±0.00 | 1.50±0.00 | 1.50±0.00 | 2.00±0.00 | 2.83±1.00 |  |
| 15 | an oak tree | organic | assemble/free | 12 | — | — | — | — | 2.50±0.00 | 2.00±0.00 | 1.25±0.00 | 2.25±0.00 | 2.75±0.00 |  |
| 16 | a coffee cup on a table | scene | assemble/free | 6 | — | — | — | — | 4.25±0.00 | 3.75±0.00 | 2.75±0.00 | 3.17±1.00 | 2.50±0.00 |  |
| 17 | a small café with two chairs | scene | approximation | 1 | — | — | — | — | 4.00±0.00 | 3.50±0.00 | 3.00±0.00 | 4.00±0.00 | 4.50±0.00 | assemble unavailable or spec rejected — generic single-part fallback |
| 18 | Mazda MX-5 (photo reference) | vehicle | accuracy harness | — | — | — | 0.97 | — | 1.00±0.00 | 1.25±0.00 | 1.00±0.00 | — | 2.25±0.00 | tier T2 · prior: width · single reference view — no held-out |
| 19 | Boeing 747 (plan drawing) | vehicle | accuracy harness | — | — | — | 0.95 | — | 2.00±0.00 | 1.50±0.00 | 1.50±0.00 | — | 4.25±2.00 | planform · prior: height · single reference view — no held-out |
| 20 | Eiffel Tower (elevation drawing) | landmark | accuracy harness | — | — | — | 0.78 | — | 1.00±0.00 | 1.00±0.00 | 1.00±0.00 | — | 4.00±0.00 | tower · prior: depth · single reference view — no held-out |
| 21 | a Ferrari 488 Spider | vehicle | retrieval | 24 | exact | 3/3 | — | — | 1.75±0.00 | 1.92±1.00 | 1.00±0.00 | 2.00±0.00 | 3.75±0.00 |  |
| 22 | a 2024 Porsche Cayenne Coupe | vehicle | retrieval→approximation | 17 | parent ← Porsche Cayenne | 2/3 | — | — | 1.00±0.00 | 1.00±0.00 | 1.00±0.00 | 2.00±0.00 | 2.25±1.00 | built 17 parts but verification failed: height — the envelope misses the spec dims |
| 23 | a Fender Stratocaster | instrument | retrieval | 20 | class | 3/3 | — | — | 1.25±0.00 | 1.17±1.00 | 1.25±0.00 | 2.00±1.00 | 3.08±1.00 |  |
| 24 | a golden retriever | animal | retrieval→approximation | 16 | class | 2/3 | — | — | 1.00±0.00 | 1.00±0.00 | 1.00±0.00 | 2.00±0.00 | 1.83±1.00 | built 16 parts but verification failed: width — the envelope misses the spec dims |
| 25 | Notre-Dame cathedral | building | retrieval | 19 | exact | 3/3 | — | — | 1.00±0.00 | 1.00±0.00 | 1.00±0.00 | 1.50±0.00 | 4.25±2.00 |  |
| 26 | a Shaker rocking chair | furniture | retrieval | 27 | class | 3/3 | — | — | 2.50±0.00 | 2.50±0.00 | 2.25±0.00 | 3.00±0.00 | 2.25±0.00 |  |
| 27 | a saguaro cactus | plant | retrieval | 15 | class | 3/3 | — | — | 1.08±1.00 | 1.25±0.00 | 1.00±0.00 | 2.67±1.00 | 2.33±2.00 |  |
| 28 | a trebuchet | mechanism | retrieval | 23 | class | 3/3 | — | — | 3.83±1.00 | 3.25±0.00 | 3.00±1.00 | 2.83±1.00 | 4.25±0.00 |  |
| 29 | a Sopwith Camel biplane | aircraft | retrieval | 20 | exact | 3/3 | — | — | 1.92±2.00 | 1.67±1.00 | 1.83±1.00 | 2.17±1.00 | 1.92±1.00 |  |
| 30 | a Moai statue | artifact | retrieval | 15 | class | 3/3 | — | — | 1.42±2.00 | 1.33±1.00 | 1.33±1.00 | 1.00±0.00 | 1.92±1.00 |  |
| 31 | a Nike Air Jordan 1 | product | retrieval | 18 | class | 3/3 | — | — | 1.00±0.00 | 1.08±1.00 | 1.00±0.00 | 1.50±1.00 | 2.42±1.00 |  |
| 32 | a Viking longship | watercraft | retrieval | 13 | class | 3/3 | — | — | 1.42±1.00 | 1.42±1.00 | 1.17±1.00 | 1.83±1.00 | 3.00±1.00 |  |

## Grounded builds — provenance and verification

| prompt | entity | dims | parts (proposed) | build | verification |
|---|---|---|---|---|---|
| a Ferrari 488 Spider | Ferrari 488 Spider | exact | 0 | built | length ✓, height ✓, width ✓ |
| a 2024 Porsche Cayenne Coupe | Porsche Cayenne Coupe | parent ← Porsche Cayenne | 17 | approximation — built 17 parts but verification failed: height — the envelope misses the spec dims | length ✓, height ✗, width ✓ |
| a Fender Stratocaster | Fender Stratocaster | class | 20 | built | length ✓, height ✓, width ✓ |
| a golden retriever | Golden Retriever | class | 16 | approximation — built 16 parts but verification failed: width — the envelope misses the spec dims | length ✓, height ✓, width ✗ |
| Notre-Dame cathedral | Notre-Dame cathedral | exact | 19 | built | length ✓, height ✓, width ✓ |
| a Shaker rocking chair | Shaker Rocking Chair | class | 21 | built | length ✓, height ✓, width ✓ |
| a saguaro cactus | Carnegiea gigantea | class | 15 | built | length ✓, height ✓, width ✓ |
| a trebuchet | Trebuchet | class | 23 | built | length ✓, height ✓, width ✓ |
| a Sopwith Camel biplane | Sopwith Camel | exact | 20 | built | length ✓, height ✓, width ✓ |
| a Moai statue | Moai | class | 15 | built | length ✓, height ✓, width ✓ |
| a Nike Air Jordan 1 | Nike Air Jordan | class | 18 | built | length ✓, height ✓, width ✓ |
| a Viking longship | longship | class | 13 | built | length ✓, height ✓, width ✓ |

## Per-category averages (VLM 1–5)

| category | n | recog | prop | feat | mat | art | overall |
|---|---|---|---|---|---|---|---|
| ordinary-catalog | 8 | 3.70 | 3.58 | 2.62 | 3.16 | 4.27 | 3.47 |
| ordinary-other | 5 | 1.50 | 1.35 | 1.40 | 1.68 | 2.93 | 1.77 |
| organic | 2 | 2.00 | 1.75 | 1.38 | 2.13 | 2.79 | 2.01 |
| scene | 2 | 4.13 | 3.63 | 2.88 | 3.58 | 3.50 | 3.54 |
| vehicle | 4 | 1.44 | 1.42 | 1.13 | 2.00 | 3.13 | 1.80 |
| landmark | 1 | 1.00 | 1.00 | 1.00 | — | 4.00 | 1.75 |
| instrument | 1 | 1.25 | 1.17 | 1.25 | 2.00 | 3.08 | 1.75 |
| animal | 1 | 1.00 | 1.00 | 1.00 | 2.00 | 1.83 | 1.37 |
| building | 1 | 1.00 | 1.00 | 1.00 | 1.50 | 4.25 | 1.75 |
| furniture | 1 | 2.50 | 2.50 | 2.25 | 3.00 | 2.25 | 2.50 |
| plant | 1 | 1.08 | 1.25 | 1.00 | 2.67 | 2.33 | 1.67 |
| mechanism | 1 | 3.83 | 3.25 | 3.00 | 2.83 | 4.25 | 3.43 |
| aircraft | 1 | 1.92 | 1.67 | 1.83 | 2.17 | 1.92 | 1.90 |
| artifact | 1 | 1.42 | 1.33 | 1.33 | 1.00 | 1.92 | 1.40 |
| product | 1 | 1.00 | 1.08 | 1.00 | 1.50 | 2.42 | 1.40 |
| watercraft | 1 | 1.42 | 1.42 | 1.17 | 1.83 | 3.00 | 1.77 |

## Three worst categories

- **animal** (overall 1.37) — dominant failure mode: **recognizability** (1.00/5). Weakest builds: golden-retriever.
- **product** (overall 1.40) — dominant failure mode: **recognizability** (1.00/5). Weakest builds: air-jordan.
- **artifact** (overall 1.40) — dominant failure mode: **materials** (1.00/5). Weakest builds: moai.

## What this does not measure

- **Held-out silhouette accuracy** — no second reference views exist; fit-to-input IoU is reported only for the 3 harness builds and is not accuracy.
- **Unscored axes** print "—" (VLM returned null, e.g. materials on untextured engineering meshes, or a failed sample set — check the run log for reduced sample counts). This run exhausted the judge model's **daily** free-tier quota (500 req/day, shared with `/api/imagine/assemble`) partway through the named-entity prompts — rows 21–32 carry build/rung/render evidence but mostly unscored VLM cells; rerun `--only` when quota resets to backfill.
- **Image-refinement quality** — the hybrid path is provider-gated; the live drift-gate check is reported separately (image models are free-tier limit-0 on the configured key).
- **Fit-to-input vs accuracy** — the fit column describes how closely a build follows its own input view; it says nothing about correctness elsewhere.
- **Stale-canvas renders** — a 0-object build leaves the previous world in place, so its four "renders" show prior state, not the requested entity. The parts column is the honest signal there.

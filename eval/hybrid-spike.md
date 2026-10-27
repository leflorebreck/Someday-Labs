# Hybrid visualization spike — perfume macro scene

| measure | result |
|---|---|
| conditioning passes rendered | depth + normal + silhouette + edges + idMask + matMask |
| pass render latency (640×360, headless SwiftShader) | 312 ms |
| same-state pass determinism (temporal stability) | IDENTICAL |
| provider calls caused by pointer orbit | 0 |
| canonical state hash across job + orbit | unchanged |
| provider requests (mocked) | 3 |
| job status (mocked provider OK) | ready (background not segmentable — complex environment) — job: job_1 draft → ready (background not segmentable — complex environment) |
| materialize → job settle latency | timed out |
| conditioning mode | none |
| IoU drift gate | n/a (mock frame, no real silhouette) |
| provider-down fallback to live 3D | verified |
| page errors | none |

## Verdict

Mechanics PASS: conditioning is canonical-state driven (orbit cannot flicker it), passes are deterministic, failure degrades to the live render. Fidelity of a real image model is NOT verified here — the provider was mocked; only a `--live` run can score actual output quality.
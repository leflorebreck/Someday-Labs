# Imagination — rocket simulation eval

Ran 2026-10-09T00:09:18.119Z — all local, **0 provider calls, $0**.

## Solver

| measure | value |
|---|---|
| method | RK4 fixed-step · exponential atmosphere · inverse-square g · 1-D vertical |
| mean run (n=50) | 0.83 ms |
| dt sensitivity (0.05 → 0.025 s) | 0.0112% apogee drift |

## Experiment loop — end-to-end utterances

| utterance | intents | ms | sims | version | apogee |
|---|---|---|---|---|---|
| "build me a reusable rocket designed to reach a target altitude of 15 km" | sim-assume, imagine | 73.9 | 1 | v2 | 12.9 km |
| "increase the engine thrust by 15%" | sim-assume | 16.3 | 2 | v4 | 15.19 km |
| "why did the first design perform worse" | sim-analyze | 1.5 | 2 | v4 | 15.19 km |
| "reduce the dry mass by 10%" | sim-assume | 8.7 | 3 | v6 | 17.83 km |
| "compare the last two runs" | sim-analyze | 2 | 3 | v6 | 17.83 km |
| "restore the baseline configuration" | sim-reset | 8.9 | 4 | v7 | 12.9 km |

## Run ledger

| run | version | hash | apogee | target | termination | changed vs prev |
|---|---|---|---|---|---|---|
| 01 target altitude → 15 km | v2 | a819fba7 | 12.9 km | ✗ | apogee | — |
| 02 engine thrust +15% | v4 | 0e96e5c9 | 15.19 km | ✓ | apogee | thrust |
| 03 dry mass −10% | v6 | 908ed82f | 17.83 km | ✓ | apogee | dryMass |
| 04 baseline | v6 | 809cf207 | 12.9 km | ✗ | apogee | thrust, dryMass |

- runs compared: 3
- every vs-delta recomputes exactly from the two runs' metrics: **true**
- parameters persisted across runs: **yes** (canonical `simParams`)

## Caveats

- model outputs — simplified 1-D vertical ascent, not flight prediction
- altitude ≠ orbit; no gravity turn, wind, staging, or dispersion
- latencies are local world-pipeline timings, not provider latency

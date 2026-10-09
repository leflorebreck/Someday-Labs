# Hybrid pipeline eval — 2026-10-08T23:25:43

| metric | value |
|---|---|
| mutation→state latency | 16.7, 5.0, 0.9, 1.0, 1.6 ms |
| settle→draft latency | 63, 64, 62, 65, 63 ms |
| final latency | 63 ms |
| superseded jobs | 2 (correct: true) |
| cache hit on identical state | true |
| seed per-entity deterministic | true / true |
| rate-limit: attempts → outcome | 3 → failed |
| non-retryable: attempts → outcome | 1 → unavailable |
| transient failure recovery | ready |
| entity isolation | true |
| total provider calls | 8 |
| calls per mutation | 1.6 |

## A / B / C — measured channel facts

| | A · 3D only | B · image only | C · hybrid |
|---|---|---|---|
| interactive | ✓ | ✗ bitmap | ✓ (3D authoritative) |
| geometry fidelity | identity (is truth) | unverifiable | IoU-gated |
| photorealism | pbr-limited | provider | provider, validated |
| appearance latency | 0 | ~63ms | ~63ms + instant 3D |
| cost | 0 calls | 1 call/mutation | 1.6 calls/mutation |
| staleness | impossible | possible | prevented (hash-gated, measured) |

Synthetic provider (40ms render). Latencies reflect queue+settle+render mechanics,
not real image generation — live numbers need the real provider.
# Hybrid pipeline eval — 2026-10-27T06:09:17

| metric | value |
|---|---|
| mutation→state latency | 13.6, 0.8, 0.6, 0.9, 0.8 ms |
| settle→draft latency | 65, 65, 66, 65, 65 ms |
| final latency | 66 ms |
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
| appearance latency | 0 | ~65ms | ~65ms + instant 3D |
| cost | 0 calls | 1 call/mutation | 1.6 calls/mutation |
| staleness | impossible | possible | prevented (hash-gated, measured) |

Synthetic provider (40ms render). Latencies reflect queue+settle+render mechanics,
not real image generation — live numbers need the real provider.
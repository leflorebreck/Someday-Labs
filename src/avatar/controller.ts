// ─────────────────────────────────────────────────────────────
// AVATAR CONTROLLER — the pure step function lives in core now
// (src/core/avatar.ts) so the space layer's room walkthrough can
// drive the same capsule without an upward import. This file stays
// as the stable import surface for the world view and tests.
// ─────────────────────────────────────────────────────────────
export * from '../core/avatar';

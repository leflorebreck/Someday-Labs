// REALITY — the tier ladder for world rendering (ADR-0002).
// The tracer implementation lives in ../space/tracer.ts so the
// object-stage renderer can reach it without a world→space
// violation (world may import space; space may not import world).
export { r1Capable, WorldTracer } from '../space/tracer';
export type { RealityCap, TracerState } from '../space/tracer';

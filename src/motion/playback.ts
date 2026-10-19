// ─────────────────────────────────────────────────────────────
// PLAYBACK — the shared simulation clock. Pure: no rendering, no
// wall-clock ownership, no three.js. One clock feeds the viewport,
// the charts, the readouts, and the event timeline so they can
// never disagree about *when* the run is.
//
// Rules this module enforces:
//   - sim time is derived from wall time by tick(dt) — never the
//     reverse; playback never mutates the run or the world
//   - sampling is deterministic: same run + same t → same state
//   - continuous fields lerp between solver samples; discrete
//     fields (stage, engine state) step at the recorded sample
//   - t is clamped to the run's own duration — an early-terminated
//     run stops; nothing invents continuation
// ─────────────────────────────────────────────────────────────

export interface TimedPoint { t: number; [k: string]: number | string | undefined }
export interface SimEvent { t: number; kind: string; detail: string }

// fields that are states, not magnitudes — they step, never lerp
const DISCRETE = new Set(['stage', 'engine', 'chute']);

/** deterministic sample of a recorded time series at t.
    Continuous numeric fields interpolate linearly between the
    bracketing solver samples (presentation only — the stored
    numbers are untouched); discrete fields take the previous
    sample's value. Clamps at both ends of the recorded run. */
export function sampleAt<P extends TimedPoint>(pts: readonly P[], t: number): P | null {
  if (!pts.length) return null;
  if (t <= pts[0].t) return pts[0];
  const last = pts[pts.length - 1];
  if (t >= last.t) return last;
  // binary search for the first point with p.t > t
  let lo = 0, hi = pts.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (pts[mid].t <= t) lo = mid; else hi = mid;
  }
  const a = pts[lo], b = pts[hi];
  const span = b.t - a.t;
  if (span <= 0) return b;                      // event-adjacent twins share t
  const k = (t - a.t) / span;
  const out = { ...a } as Record<string, number | string | undefined>;
  for (const key of Object.keys(a)) {
    const av = a[key] as unknown, bv = b[key] as unknown;
    if (key === 't') { out.t = t; continue; }
    if (DISCRETE.has(key)) { out[key] = a[key]; continue; }
    if (typeof av === 'number' && typeof bv === 'number') out[key] = av + (bv - av) * k;
  }
  return out as P;
}

/** is t an actual solver sample (recorded) or an interpolated frame?
    The distinction is honest: recorded numbers came out of the solver;
    everything between them is presentation math. */
export function isRecorded<P extends TimedPoint>(pts: readonly P[], t: number, eps = 1e-6): boolean {
  if (!pts.length) return false;
  let lo = 0, hi = pts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (Math.abs(pts[mid].t - t) <= eps) return true;
    if (pts[mid].t < t) lo = mid + 1; else hi = mid - 1;
  }
  return false;
}

export interface Playback {
  /** current simulation time — the single clock everything reads */
  readonly time: number;
  readonly duration: number;
  readonly playing: boolean;
  readonly speed: number;
  /** advance the clock by wall-clock ms; returns sim t (clamped) */
  tick(wallMs: number): number;
  play(): void;
  pause(): void;
  reset(): void;
  seek(t: number): void;
  /** jump to a recorded event — 'burnout', 'apogee', 'separation'… */
  seekEvent(kind: string, occurrence?: number): boolean;
  setSpeed(x: number): void;
}

export function createPlayback(points: readonly TimedPoint[], events: readonly SimEvent[] = []): Playback {
  const duration = points.at(-1)?.t ?? 0;
  let t = 0, playing = false, speed = 1;
  const clamp = (v: number) => Math.min(duration, Math.max(0, v));
  return {
    get time() { return t; },
    get duration() { return duration; },
    get playing() { return playing; },
    get speed() { return speed; },
    tick(wallMs) {
      if (!playing) return t;
      t = clamp(t + (wallMs / 1000) * speed);
      if (t >= duration) playing = false;       // the run ends where it ends
      return t;
    },
    play() { if (t >= duration) t = 0; playing = true; },
    pause() { playing = false; },
    reset() { t = 0; playing = false; },
    seek(v) { t = clamp(v); },
    seekEvent(kind, occurrence = 0) {
      const ev = events.filter((e) => e.kind === kind)[occurrence];
      if (!ev) return false;
      t = clamp(ev.t);
      return true;
    },
    setSpeed(x) { if (Number.isFinite(x) && x > 0) speed = x; },
  };
}

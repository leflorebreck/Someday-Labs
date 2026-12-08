// INTRO SOUND — two synthesized cues, nothing more. Off by
// default; the AudioContext is created on the toggle click so
// autoplay policy is satisfied by a real gesture. No files, no
// samples, no voiceover — oscillators only.

let ctx: AudioContext | null = null;
let enabled = false;

export function introSoundOn(): boolean { return enabled; }

export function setIntroSound(on: boolean) {
  enabled = on;
  if (on) ensureCtx();
}

function ensureCtx(): AudioContext | null {
  if (ctx) { void ctx.resume().catch(() => {}); return ctx; }
  try { ctx = new AudioContext(); } catch { ctx = null; }
  return ctx;
}

/** A shaped sine voice: attack in, hold, release out. */
function voice(ac: AudioContext, freq: number, t0: number, dur: number, peak: number, type: OscillatorType = 'sine') {
  const o = ac.createOscillator();
  o.type = type; o.frequency.value = freq;
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(peak, t0 + dur * 0.28);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(ac.destination);
  o.start(t0); o.stop(t0 + dur + 0.05);
}

/** Boot — one low warm tone as the display powers on. */
export function bootTone() {
  if (!enabled || !ctx) return;
  const t = ctx.currentTime + 0.02;
  voice(ctx, 98, t, 1.6, 0.10);
  voice(ctx, 147, t + 0.06, 1.4, 0.045);
}

/** Arrival — one soft chord as the world opens. */
export function arriveChord() {
  if (!enabled || !ctx) return;
  const t = ctx.currentTime + 0.02;
  voice(ctx, 196, t, 2.2, 0.06);
  voice(ctx, 246.9, t + 0.08, 2.1, 0.05);
  voice(ctx, 293.7, t + 0.16, 2.0, 0.04);
}

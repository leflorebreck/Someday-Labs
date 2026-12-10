// INTRO SOUND — §5: off by default; when on, one ambient pad, the
// boot tone, and wind on arrival. The three cues are ORIGINAL
// generated audio (scripts/intro-audio-gen.mts — see
// docs/assets/LICENSES.md), shipped as files under
// /assets/intro/ and fetched + decoded lazily on the first Sound-on
// toggle (autoplay policy: the AudioContext is created by that real
// gesture). If a file can't be fetched or decoded, the cue falls
// back to the synthesized voice so the toggle never lies.

let ctx: AudioContext | null = null;
let enabled = false;

export function introSoundOn(): boolean { return enabled; }

export function setIntroSound(on: boolean) {
  enabled = on;
  if (on) ensureCtx();
  if (!on && ctx) void ctx.suspend().catch(() => {});
  else if (on && ctx) void ctx.resume().catch(() => {});
}

function ensureCtx(): AudioContext | null {
  if (ctx) { void ctx.resume().catch(() => {}); return ctx; }
  try { ctx = new AudioContext(); } catch { ctx = null; }
  return ctx;
}

// ── the file cues — fetched + decoded lazily, only when sound is on ──
const FILES = {
  pad: '/assets/intro/pad.wav',
  wind: '/assets/intro/wind.wav',
  boot: '/assets/intro/boot.wav',
} as const;
type CueName = keyof typeof FILES;

const buffers: Partial<Record<CueName, AudioBuffer>> = {};
let loading: Promise<void> | null = null;

function loadCues(): Promise<void> {
  if (loading) return loading;
  loading = (async () => {
    const ac = ensureCtx();
    if (!ac) return;
    await Promise.all((Object.keys(FILES) as CueName[]).map(async (k) => {
      try {
        const r = await fetch(FILES[k]);
        if (!r.ok) return;
        buffers[k] = await ac.decodeAudioData(await r.arrayBuffer());
      } catch { /* the synthesized fallback covers it */ }
    }));
  })();
  return loading;
}

interface Loop { src: AudioBufferSourceNode; gain: GainNode }
const loops: Partial<Record<CueName, Loop>> = {};

function startLoop(name: CueName, peak: number, fadeS = 2.5) {
  const ac = ensureCtx();
  if (!ac || loops[name] || !buffers[name]) return;
  const src = ac.createBufferSource();
  src.buffer = buffers[name]!; src.loop = true;
  const g = ac.createGain();
  const t = ac.currentTime;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + fadeS);
  src.connect(g); g.connect(ac.destination);
  src.start();
  loops[name] = { src, gain: g };
}

function stopLoop(name: CueName, fadeS = 0.4) {
  const ac = ctx, l = loops[name];
  if (!ac || !l) return;
  delete loops[name];
  const t = ac.currentTime;
  l.gain.gain.cancelScheduledValues(t);
  l.gain.gain.setValueAtTime(Math.max(0.0001, l.gain.gain.value), t);
  l.gain.gain.exponentialRampToValueAtTime(0.0001, t + fadeS);
  setTimeout(() => { try { l.src.stop(); } catch { /* already stopped */ } }, fadeS * 1000 + 60);
}

/** the ambient bed — starts when Sound turns on, holds under the journey */
export function startPad() {
  if (!enabled) return;
  void loadCues().then(() => { if (enabled) startLoop('pad', 0.16, 3.5); });
}

/** the arrival wind — fades in as the eyelids open, stays low under Act 4 */
export function startWind() {
  if (!enabled) return;
  void loadCues().then(() => { if (enabled) startLoop('wind', 0.12, 4.0); });
}

export function stopIntroAudio() {
  stopLoop('pad'); stopLoop('wind');
}

/** Boot — the recorded original cue when loaded, else one low warm
    synthesized tone as the display powers on. */
export function bootTone() {
  if (!enabled) return;
  const ac = ensureCtx();
  if (!ac) return;
  if (buffers.boot) {
    const src = ac.createBufferSource(); src.buffer = buffers.boot;
    const g = ac.createGain(); g.gain.value = 0.85;
    src.connect(g); g.connect(ac.destination);
    src.start();
    return;
  }
  // synthesized fallback — the same two voices as before
  const t = ac.currentTime + 0.02;
  voice(ac, 98, t, 1.6, 0.10);
  voice(ac, 147, t + 0.06, 1.4, 0.045);
}

/** Arrival — one soft synthesized chord (kept for the legacy intro;
    the journey's arrival cue is the wind file). */
export function arriveChord() {
  if (!enabled || !ctx) return;
  const t = ctx.currentTime + 0.02;
  voice(ctx, 196, t, 2.2, 0.06);
  voice(ctx, 246.9, t + 0.08, 2.1, 0.05);
  voice(ctx, 293.7, t + 0.16, 2.0, 0.04);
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

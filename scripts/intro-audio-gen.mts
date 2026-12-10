// INTRO AUDIO GEN — synthesizes the three original sound cues the
// journey ships (§5: original or licensed; these are original —
// generated here, no samples, nothing downloaded). Writes 16-bit
// mono WAVs to public/assets/intro/:
//   pad.wav  — the ambient bed: a warm detuned sine stack breathing
//   wind.wav — arrival wind: filtered noise with slow gusts
//   boot.wav — the boot tone: one low warm swell with a soft top
// Re-run with: npx tsx scripts/intro-audio-gen.mts

import { mkdirSync, writeFileSync } from 'node:fs';

const SR = 22050;           // 22.05 kHz mono — small files, lazy-loaded
const OUT = 'public/assets/intro';
mkdirSync(OUT, { recursive: true });

const writeWav = (path: string, samples: Float32Array) => {
  const n = samples.length, buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22); buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 2, 28);
  buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.max(-1, Math.min(1, samples[i]!)) * 32767 | 0, 44 + i * 2);
  writeFileSync(path, buf);
  console.log(`${path}  ${(buf.length / 1024).toFixed(0)} KB  ${(n / SR).toFixed(1)}s`);
};

// equal-power loop crossfade: renders dur+xfade, folds the tail
// into the head so the file loops seamlessly
const loopify = (dur: number, xfade: number, fn: (t: number) => number): Float32Array => {
  const N = Math.round(dur * SR), X = Math.round(xfade * SR);
  const tail = new Float32Array(X);
  for (let i = 0; i < X; i++) tail[i] = fn((N + i) / SR);
  const out = new Float32Array(N);
  for (let i = 0; i < N; i++) out[i] = fn(i / SR);
  for (let i = 0; i < X; i++) {
    const w = i / X, s = Math.sin(w * Math.PI / 2), c = Math.cos(w * Math.PI / 2);
    out[i] = out[i]! * c * c + tail[i]! * s * s;
  }
  return out;
};

const normalize = (a: Float32Array, peak = 0.6) => {
  let m = 0; for (const v of a) m = Math.max(m, Math.abs(v));
  if (m > 0) for (let i = 0; i < a.length; i++) a[i]! *= peak / m;
  return a;
};

// ── the pad — an A-major-ish swell: detuned sine pairs each
//    breathing on its own slow cycle, under a soft noise floor ──
{
  const dur = 46, xf = 5;
  const voices: [number, number, number, number][] = [
    // freq, amp, lfo rate (cycles/dur), lfo depth
    [110.00, 0.30, 3, 0.35], [110.35, 0.22, 5, 0.40],
    [164.81, 0.20, 4, 0.45], [165.30, 0.14, 6, 0.5],
    [220.00, 0.16, 7, 0.5], [277.18, 0.10, 5, 0.55],
    [329.63, 0.06, 8, 0.6], [55.00, 0.22, 2, 0.3],
  ];
  const pad = loopify(dur, xf, (t) => {
    let v = 0;
    for (const [f, a, lfo, depth] of voices)
      v += a * (1 - depth + depth * 0.5 * (1 + Math.sin(2 * Math.PI * lfo * t / dur + f)))
        * Math.sin(2 * Math.PI * f * t);
    v += (Math.sin(t * 12.9898 * 78.233) * 43758.5453 % 1) * 0.006; // hiss floor
    return v;
  });
  writeWav(`${OUT}/pad.wav`, normalize(pad, 0.5));
}

// ── the wind — one-pole lowpassed noise; the cutoff + gusts ride
//    slow independent cycles so the loop breathes ──
{
  const dur = 38, xf = 4;
  let s = 777;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647 * 2 - 1;
  // white noise table long enough that the filter shapes it
  const noise = new Float32Array(Math.round((dur + xf + 1) * SR));
  for (let i = 0; i < noise.length; i++) noise[i] = rnd();
  let lp = 0, lp2 = 0;
  const wind = loopify(dur, xf, (t) => {
    const i = Math.round(t * SR);
    const cut = 0.05 + 0.10 * (0.5 + 0.5 * Math.sin(2 * Math.PI * 3 * t / dur + 1.2))
      + 0.05 * (0.5 + 0.5 * Math.sin(2 * Math.PI * 7 * t / dur));
    lp += (noise[i]! - lp) * Math.min(1, cut * 6);
    lp2 += (noise[i]! - lp2) * 0.012;
    const gust = 0.55 + 0.45 * Math.sin(2 * Math.PI * 2 * t / dur + 0.7)
      * Math.sin(2 * Math.PI * 5 * t / dur);
    return lp2 * 1.6 * gust + lp * 0.9 * (0.6 + 0.4 * gust);
  });
  writeWav(`${OUT}/wind.wav`, normalize(wind, 0.55));
}

// ── the boot tone — 98 Hz + fifth, a 2.6 s warm swell with a soft
//    top shimmer; one tone, quiet (§5) ──
{
  const dur = 2.6;
  const N = Math.round(dur * SR);
  const out = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const t = i / SR;
    const env = Math.min(1, t / 0.42) * Math.exp(-Math.max(0, t - 0.42) * 1.4);
    out[i] = env * (
      0.34 * Math.sin(2 * Math.PI * 98 * t) +
      0.16 * Math.sin(2 * Math.PI * 147 * t) +
      0.05 * Math.sin(2 * Math.PI * 392 * t) * Math.exp(-t * 3)
    );
  }
  writeWav(`${OUT}/boot.wav`, normalize(out, 0.6));
}

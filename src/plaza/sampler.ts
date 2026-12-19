// Real instrument samples (GeneralUser GS / FluidR3 soundfonts, MIT-
// licensed for use) vendored under /public/samples. Zones are decoded
// lazily per key range — until a zone is ready the synth in score.ts
// answers, so playback never blocks on the network.
export type Sampled = 'piano' | 'guitar' | 'vibes' | 'strings' | 'horn' | 'winds' | 'bass';

interface Zone {
  keyRangeLow: number;
  keyRangeHigh: number;
  originalPitch: number;   // midi * 100
  coarseTune: number;
  fineTune: number;
  sampleRate: number;
  loopStart: number;
  loopEnd: number;
  file: string;            // base64 mp3
}
interface Font { zones: Zone[]; bufs: (AudioBuffer | null)[]; pending: Map<number, Promise<void>> }

const FILES: Record<Sampled, [string, string]> = {
  piano: ['/samples/gs_0000.js', '_tone_0000_GeneralUserGS_sf2_file'],
  guitar: ['/samples/gs_0240.js', '_tone_0240_GeneralUserGS_sf2_file'],
  vibes: ['/samples/gs_0110.js', '_tone_0110_GeneralUserGS_sf2_file'],
  strings: ['/samples/gs_0490.js', '_tone_0490_GeneralUserGS_sf2_file'],
  horn: ['/samples/horn_0600.js', '_tone_0600_FluidR3_GM_sf2_file'],
  winds: ['/samples/gs_0730.js', '_tone_0730_GeneralUserGS_sf2_file'],
  bass: ['/samples/gs_0320.js', '_tone_0320_GeneralUserGS_sf2_file'],
};
const fonts = new Map<Sampled, Promise<Font | null>>();
const ready = new Map<Sampled, Font>();

export function warm(ctx: AudioContext, names: string[]) {
  for (const n of names) if (n in FILES) void load(ctx, n as Sampled);
}

function load(_ctx: AudioContext, name: Sampled): Promise<Font | null> {
  let p = fonts.get(name);
  if (!p) {
    const [url, global] = FILES[name];
    p = (async () => {
      const src = await (await fetch(url)).text();
      const zones = (new Function(`${src};return ${global};`)() as { zones: Zone[] }).zones;
      const f: Font = { zones, bufs: zones.map(() => null), pending: new Map() };
      ready.set(name, f);
      return f;
    })().catch(() => null);
    fonts.set(name, p);
  }
  return p;
}

function zoneIndex(f: Font, midi: number) {
  const i = f.zones.findIndex(z => midi >= z.keyRangeLow && midi <= z.keyRangeHigh);
  if (i >= 0) return i;
  let best = 0, dist = Infinity;
  f.zones.forEach((z, j) => {
    const d = Math.min(Math.abs(midi - z.keyRangeLow), Math.abs(midi - z.keyRangeHigh));
    if (d < dist) { dist = d; best = j; }
  });
  return best;
}

function decode(ctx: AudioContext, f: Font, i: number): Promise<void> {
  let p = f.pending.get(i);
  if (!p) {
    p = (async () => {
      const bin = atob(f.zones[i].file);
      const bytes = new Uint8Array(bin.length);
      for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
      f.bufs[i] = await ctx.decodeAudioData(bytes.buffer.slice(0)).catch(() => null);
    })();
    f.pending.set(i, p);
  }
  return p;
}

// Decode the zone a midi note needs ahead of time so it's ready by
// the first play. Returns nothing — play() checks readiness.
export function prime(ctx: AudioContext, names: string[], midis: number[]) {
  for (const n of names) {
    if (!(n in FILES)) continue;
    void load(ctx, n as Sampled).then(f => {
      if (f) for (const m of midis) void decode(ctx, f, zoneIndex(f, m));
    });
  }
}

export function play(ctx: AudioContext, dest: AudioNode, name: string, midi: number, volume: number, dur: number) {
  const f = ready.get(name as Sampled);
  const glob = globalThis as unknown as { __samplerReport?: Record<string, number> };
  const report = glob.__samplerReport ??= {};
  if (!f) { void load(ctx, name as Sampled); report[`${name}:loading`] = (report[`${name}:loading`] ?? 0) + 1; return false; }
  const i = zoneIndex(f, midi);
  const buf = f.bufs[i];
  if (!buf) { void decode(ctx, f, i); report[`${name}:decoding`] = (report[`${name}:decoding`] ?? 0) + 1; return false; }
  const z = f.zones[i];
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = Math.pow(2, (midi * 100 - z.originalPitch - z.coarseTune * 100 - z.fineTune) / 1200);
  const frames = dur * z.sampleRate / src.playbackRate.value;
  if (z.loopEnd > z.loopStart && frames > z.loopEnd) {
    src.loop = true;
    src.loopStart = z.loopStart / z.sampleRate;
    src.loopEnd = z.loopEnd / z.sampleRate;
  }
  const t = ctx.currentTime;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(.004 * volume, t + .012);
  g.gain.setValueAtTime(.004 * volume, t + Math.max(.02, dur - .12));
  g.gain.exponentialRampToValueAtTime(.00001, t + Math.max(.2, dur));
  src.connect(g).connect(dest);
  src.start(t); src.stop(t + Math.max(.25, dur) + .1);
  report[`${name}:sample`] = (report[`${name}:sample`] ?? 0) + 1;
  return true;
}

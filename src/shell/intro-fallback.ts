// INTRO FALLBACK — the Someday sky city painted in 2D canvas for
// no-WebGL, low-power, or save-data clients. Same composition as
// the WebGL scene: the Spire over a warm horizon, lit city below,
// cloud deck, drifting craft. Seeded once, layered parallax.

export interface LensParams {
  distort?: number; ca?: number; blur?: number;
  vig?: number; glare?: number; leak?: number; gain?: number;
}

export interface IntroScene {
  setProgress(p: number): void;
  setReveal(r: number): void;   // 0 dark/blurred → 1 sharp
  setFov?(f: number): void;     // WebGL path only — 2D ignores it
  setLens?(p: LensParams): void; // WebGL path — 2D maps blur+gain only
  setBreath?(b: number): void;  // head micro-motion, WebGL only
  setDip?(d: number): void;     // weight settle, WebGL only
  stats(): { drawCalls: number };
  dispose(): void;
}

const seed = (n: number) => {
  let s = n >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
};

interface Tower { x: number; w: number; h: number; lit: number[]; cool: boolean }

export function createIntroFallback(canvas: HTMLCanvasElement, opts: { reduced: boolean }): IntroScene {
  const ctx = canvas.getContext('2d');
  let raf = 0;
  let dead = false;
  let progress = 0;
  let reveal = 0;
  let lensBlur = 0;   // focus rack, mirrors the WebGL lens pass
  let lensGain = 1;   // display boot gain
  let t = 0;

  const rnd = seed(20260613);
  // radial city bands around the spire — two depths for parallax
  const bands: { par: number; towers: Tower[]; alpha: number }[] = [
    { par: 0.3, alpha: 0.4, towers: [] },
    { par: 0.62, alpha: 0.72, towers: [] },
  ];
  for (const b of bands) {
    for (let i = 0; i < 30; i++) {
      const w = 0.012 + rnd() * 0.034;
      const h = 0.08 + rnd() * 0.3;
      const lit: number[] = [];
      for (let k = 0; k < 14; k++) lit.push(rnd());
      b.towers.push({ x: rnd(), w, h, lit, cool: rnd() < 0.3 });
    }
  }
  const clouds = Array.from({ length: 16 }, () => ({ x: rnd(), y: 0.6 + rnd() * 0.34, r: 0.1 + rnd() * 0.24, s: 0.002 + rnd() * 0.006, a: 0.3 + rnd() * 0.4 }));
  const craft = Array.from({ length: 8 }, () => ({ x: rnd(), y: 0.12 + rnd() * 0.4, v: 0.008 + rnd() * 0.02, warm: rnd() < 0.35 }));

  const draw = () => {
    const w = canvas.width, h = canvas.height;
    if (!w || !h || !ctx) return;
    t += opts.reduced ? 0 : 1 / 60;
    const blur = (1 - reveal) * 10 + lensBlur * 8;
    ctx.save();
    if (blur > 0.4) ctx.filter = `blur(${blur.toFixed(1)}px)`;

    const hz = h * 0.68;
    const spX = w * 0.58; // the spire sits right of center — authored frame

    // sky — midnight → violet → warm horizon
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#020410');
    sky.addColorStop(0.42, '#0a1140');
    sky.addColorStop(0.62, '#2a1e58');
    sky.addColorStop(0.78, '#6a3670');
    sky.addColorStop(0.9, '#e8784a');
    sky.addColorStop(1, '#0a0c18');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // stars
    const sr = seed(77);
    ctx.fillStyle = 'rgba(220,230,255,0.8)';
    for (let i = 0; i < 110; i++) {
      const x = sr() * w, y = sr() * h * 0.45;
      ctx.globalAlpha = (0.15 + sr() * 0.5) * (0.3 + 0.7 * reveal);
      ctx.fillRect(x, y, 1.3, 1.3);
    }
    ctx.globalAlpha = 1;

    // the warm sun glow behind the spire
    const sunX = spX - w * 0.1;
    const glow = ctx.createRadialGradient(sunX, hz, 8, sunX, hz, w * 0.42);
    glow.addColorStop(0, `rgba(255,220,160,${0.75 * reveal})`);
    glow.addColorStop(0.3, `rgba(232,120,74,${0.32 * reveal})`);
    glow.addColorStop(0.7, `rgba(160,80,140,${0.12 * reveal})`);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    // city grid — converging lit avenue strokes
    ctx.globalAlpha = 0.5 * reveal;
    for (let a = 0; a < 14; a++) {
      const ang = -0.35 + (a / 13) * 1.35;
      ctx.strokeStyle = `rgba(140,180,255,${0.35 + 0.3 * ((a * 7) % 3) / 2})`;
      ctx.lineWidth = a % 3 === 0 ? 2.2 : 1;
      ctx.beginPath();
      ctx.moveTo(spX, hz);
      ctx.lineTo(spX + Math.cos(ang + Math.PI / 2) * w * 0.9, hz + Math.sin(ang + Math.PI / 2) * h * 0.6);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // towers — parallax bands below the horizon line
    for (const b of bands) {
      const shift = progress * b.par * w * 0.7;
      ctx.globalAlpha = b.alpha * reveal;
      for (const tw of b.towers) {
        const x = ((tw.x * w * 1.5 - shift) % (w * 1.5) + w * 1.5) % (w * 1.5) - w * 0.25;
        const bw = tw.w * w, bh = tw.h * h;
        const top = hz - bh;
        ctx.fillStyle = tw.cool ? '#16223c' : '#141c30';
        ctx.fillRect(x, top, bw, bh);
        ctx.fillStyle = tw.cool ? '#9fd4ff' : '#ffd98a';
        for (let k = 0; k < tw.lit.length; k++) {
          const l = tw.lit[k];
          if (l < 0.5) continue;
          ctx.globalAlpha = b.alpha * reveal * (0.35 + 0.45 * ((k * 7) % 3) / 2);
          ctx.fillRect(x + ((l * 13) % 1) * (bw - 3) + 1, top + ((l * 29) % 1) * (bh - 4) + 1, 1.6, 2.4);
        }
      }
    }
    ctx.globalAlpha = 1;

    // THE SPIRE — dark faceted silhouette, cyan edge, light beam
    const spTop = h * 0.06, spBase = hz + h * 0.08;
    const spW = w * 0.055;
    ctx.globalAlpha = reveal;
    ctx.fillStyle = '#0c1424';
    ctx.beginPath();
    ctx.moveTo(spX - spW, spBase);
    ctx.lineTo(spX - spW * 0.16, spTop + h * 0.12);
    ctx.lineTo(spX, spTop + h * 0.11);
    ctx.lineTo(spX + spW * 0.16, spTop + h * 0.12);
    ctx.lineTo(spX + spW, spBase);
    ctx.closePath();
    ctx.fill();
    // needle
    ctx.fillRect(spX - 1.5, spTop, 3, h * 0.12);
    // cyan edges
    ctx.strokeStyle = `rgba(89,240,255,${0.6 * reveal})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(spX - spW, spBase); ctx.lineTo(spX - spW * 0.16, spTop + h * 0.12);
    ctx.moveTo(spX + spW, spBase); ctx.lineTo(spX + spW * 0.16, spTop + h * 0.12);
    ctx.stroke();
    // beam + tip glow
    const beam = ctx.createLinearGradient(0, 0, 0, spTop + h * 0.12);
    beam.addColorStop(0, 'rgba(157,244,255,0)');
    beam.addColorStop(1, `rgba(157,244,255,${0.5 * reveal})`);
    ctx.fillStyle = beam;
    ctx.fillRect(spX - w * 0.012, 0, w * 0.024, spTop + h * 0.12);
    const tip = ctx.createRadialGradient(spX, spTop + h * 0.11, 2, spX, spTop + h * 0.11, w * 0.03);
    tip.addColorStop(0, `rgba(216,251,255,${0.9 * reveal})`);
    tip.addColorStop(1, 'rgba(157,244,255,0)');
    ctx.fillStyle = tip;
    ctx.fillRect(spX - w * 0.03, spTop + h * 0.08, w * 0.06, h * 0.07);
    // violet orbit ring
    ctx.strokeStyle = `rgba(138,92,240,${0.5 * reveal})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(spX, hz - h * 0.14, spW * 1.9, h * 0.018, -0.08, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;

    // craft — lit dashes with short trails
    for (const c of craft) {
      const x = ((c.x + t * c.v) % 1.2 - 0.1) * w;
      const y = c.y * h;
      ctx.strokeStyle = c.warm ? `rgba(255,217,160,${0.7 * reveal})` : `rgba(159,212,255,${0.7 * reveal})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 9, y); ctx.stroke();
      ctx.strokeStyle = `rgba(111,196,255,${0.25 * reveal})`;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x - 12, y); ctx.lineTo(x, y); ctx.stroke();
    }

    // cloud deck
    for (const c of clouds) {
      const x = ((c.x + t * c.s) % 1.3 - 0.15) * w;
      const y = c.y * h;
      const r = c.r * w;
      const g = ctx.createRadialGradient(x, y, r * 0.1, x, y, r);
      g.addColorStop(0, `rgba(110,130,190,${c.a * reveal})`);
      g.addColorStop(1, 'rgba(110,130,190,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }

    if (reveal < 1 || lensGain < 0.999) {
      ctx.fillStyle = `rgba(3,4,8,${Math.max(0, Math.min(1, (1 - reveal) * 0.92 + (1 - lensGain) * 0.9))})`;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.restore();
  };

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(canvas.clientWidth * dpr);
    canvas.height = Math.round(canvas.clientHeight * dpr);
  };
  resize();
  window.addEventListener('resize', resize);

  const loop = () => {
    if (dead) return;
    draw();
    raf = requestAnimationFrame(loop);
  };
  if (opts.reduced) draw(); else loop();

  return {
    setProgress(p) { progress = p; if (opts.reduced) draw(); },
    setReveal(r) { reveal = Math.max(0, Math.min(1, r)); if (opts.reduced) draw(); },
    setLens(p) {
      if (p.blur !== undefined) lensBlur = Math.max(0, Math.min(1, p.blur));
      if (p.gain !== undefined) lensGain = Math.max(0, Math.min(1, p.gain));
      if (opts.reduced) draw();
    },
    stats: () => ({ drawCalls: 1 }),
    dispose() { dead = true; cancelAnimationFrame(raf); window.removeEventListener('resize', resize); },
  };
}

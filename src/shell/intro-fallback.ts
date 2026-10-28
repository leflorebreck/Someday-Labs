// INTRO FALLBACK — the same sky city painted in 2D canvas. Used
// when WebGL is unavailable, the device is low-power, or the user
// asked to save data. Layered parallax: sky, horizon glow, three
// tower depths, cloud sea. Everything procedural, seeded once.

export interface IntroScene {
  setProgress(p: number): void;
  setReveal(r: number): void;   // 0 dark/blurred → 1 sharp
  setFov?(f: number): void;     // WebGL path only — 2D ignores it
  stats(): { drawCalls: number };
  dispose(): void;
}

const seed = (n: number) => {
  let s = n >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
};

interface Tower { x: number; w: number; h: number; lit: number[] }

export function createIntroFallback(canvas: HTMLCanvasElement, opts: { reduced: boolean }): IntroScene {
  const ctx = canvas.getContext('2d');
  let raf = 0;
  let dead = false;
  let progress = 0;
  let reveal = 0;
  let t = 0;

  const rnd = seed(20260613);
  // three depth bands of towers, window lights sampled once
  const bands: { par: number; towers: Tower[]; alpha: number }[] = [
    { par: 0.25, alpha: 0.35, towers: [] },
    { par: 0.5, alpha: 0.6, towers: [] },
    { par: 0.85, alpha: 0.95, towers: [] },
  ];
  for (const b of bands) {
    for (let i = 0; i < 26; i++) {
      const w = 0.012 + rnd() * 0.035;
      const h = 0.10 + rnd() * 0.34;
      const lit: number[] = [];
      for (let k = 0; k < 14; k++) lit.push(rnd());
      b.towers.push({ x: rnd(), w, h, lit });
    }
  }
  const clouds = Array.from({ length: 18 }, () => ({ x: rnd(), y: 0.62 + rnd() * 0.3, r: 0.08 + rnd() * 0.22, s: 0.002 + rnd() * 0.006, a: 0.25 + rnd() * 0.4 }));
  const craft = Array.from({ length: 7 }, () => ({ x: rnd(), y: 0.16 + rnd() * 0.3, v: 0.008 + rnd() * 0.02 }));

  const draw = () => {
    const w = canvas.width, h = canvas.height;
    if (!w || !h || !ctx) return;
    t += opts.reduced ? 0 : 1 / 60;
    const blur = (1 - reveal) * 10;
    ctx.save();
    if (blur > 0.4) ctx.filter = `blur(${blur.toFixed(1)}px)`;

    // sky — dusk-to-cosmos gradient
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#04060d');
    sky.addColorStop(0.45, '#0a1226');
    sky.addColorStop(0.72, '#1b2a4a');
    sky.addColorStop(0.82, '#3a3f66');
    sky.addColorStop(1, '#0a0c14');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // stars
    const sr = seed(77);
    ctx.fillStyle = 'rgba(220,230,255,0.7)';
    for (let i = 0; i < 90; i++) {
      const x = sr() * w, y = sr() * h * 0.5;
      ctx.globalAlpha = (0.15 + sr() * 0.5) * (0.4 + 0.6 * reveal);
      ctx.fillRect(x, y, 1.4, 1.4);
    }
    ctx.globalAlpha = 1;

    // luminous horizon
    const hz = h * 0.66;
    const glow = ctx.createRadialGradient(w / 2, hz, 10, w / 2, hz, w * 0.55);
    glow.addColorStop(0, `rgba(140,170,255,${0.35 * reveal})`);
    glow.addColorStop(0.4, `rgba(90,120,220,${0.16 * reveal})`);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    // towers — three parallax bands, scroll shifts them laterally
    for (const b of bands) {
      const shift = progress * b.par * w * 0.9 + Math.sin(t * 0.03) * 6 * b.par;
      ctx.globalAlpha = b.alpha * reveal;
      for (const tw of b.towers) {
        const x = ((tw.x * w * 1.6 - shift) % (w * 1.6) + w * 1.6) % (w * 1.6) - w * 0.3;
        const bw = tw.w * w, bh = tw.h * h;
        const top = hz - bh;
        ctx.fillStyle = '#0d1424';
        ctx.fillRect(x, top, bw, bh);
        // window lights
        ctx.fillStyle = '#ffd98a';
        for (let k = 0; k < tw.lit.length; k++) {
          const l = tw.lit[k];
          if (l < 0.5) continue;
          const wx = x + ((l * 13) % 1) * (bw - 3) + 1;
          const wy = top + ((l * 29) % 1) * (bh - 4) + 1;
          ctx.globalAlpha = b.alpha * reveal * (0.35 + 0.45 * ((k * 7) % 3) / 2);
          ctx.fillRect(wx, wy, 1.6, 2.4);
        }
      }
    }
    ctx.globalAlpha = 1;

    // flying vehicles — tiny lit dashes drifting along
    for (const c of craft) {
      const x = ((c.x + t * c.v) % 1.2 - 0.1) * w;
      const y = c.y * h;
      ctx.strokeStyle = `rgba(170,200,255,${0.5 * reveal})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 7, y); ctx.stroke();
    }

    // cloud sea — soft radial blobs, slow drift, deeper in front
    for (const c of clouds) {
      const x = ((c.x + t * c.s) % 1.3 - 0.15) * w;
      const y = c.y * h;
      const r = c.r * w;
      const g = ctx.createRadialGradient(x, y, r * 0.1, x, y, r);
      g.addColorStop(0, `rgba(60,74,110,${c.a * reveal})`);
      g.addColorStop(1, 'rgba(60,74,110,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }

    // darkness overlay resolves with reveal
    if (reveal < 1) {
      ctx.fillStyle = `rgba(3,4,8,${(1 - reveal) * 0.92})`;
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
    stats: () => ({ drawCalls: 1 }),
    dispose() { dead = true; cancelAnimationFrame(raf); window.removeEventListener('resize', resize); },
  };
}

import type { Element, Family, Genome } from '../core/types';
import { bucket, makeCanvas, sparkSprite, glowSprite } from './creature';
import { ELEMENT_COLORS, hsl, rgba, toward } from './palette';
import { rand, T } from './parts';
import { star, type Ctx } from './sketch';

/** egg units: 100 tall, bottom at 0 */
const EB = { x0: -50, y0: -112, w: 100, h: 118 };

function eggPath(): Path2D {
  const p = new Path2D();
  for (let i = 0; i <= 40; i++) {
    const th = (i / 40) * T * 2;
    const x = 37 * Math.sin(th) * (1 + 0.13 * Math.cos(th));
    const y = -50 + 50 * Math.cos(th);
    if (i) p.lineTo(x, y);
    else p.moveTo(x, y);
  }
  p.closePath();
  return p;
}

let shape: Path2D | null = null;
const egg = (): Path2D => (shape ??= eggPath());

function motif(x: Ctx, fam: Family, col: string, col2: string, rnd: () => number): void {
  x.fillStyle = col;
  x.strokeStyle = col;
  x.lineCap = 'round';
  x.lineJoin = 'round';
  if (fam === 'crawler') {
    for (const [y, w] of [[-30, 7], [-52, 6], [-72, 5]]) {
      x.lineWidth = w;
      x.beginPath();
      x.moveTo(-45, y + 6);
      x.quadraticCurveTo(0, y + 14, 45, y + 6);
      x.stroke();
    }
  } else if (fam === 'hopper') {
    for (let i = 0; i < 7; i++) {
      x.beginPath();
      x.arc(-28 + rnd() * 56, -15 - rnd() * 75, 5 + rnd() * 6, 0, T * 2);
      x.fill();
    }
  } else if (fam === 'glider') {
    x.lineWidth = 5;
    for (let i = 0; i < 3; i++) {
      const y = -28 - i * 20;
      x.beginPath();
      x.moveTo(-26, y - 10);
      x.lineTo(0, y + 4);
      x.lineTo(26, y - 10);
      x.stroke();
    }
  } else if (fam === 'swimmer') {
    x.lineWidth = 4.5;
    for (let i = 0; i < 4; i++) {
      const y = -22 - i * 17;
      x.beginPath();
      for (let k = -45; k <= 45; k += 3) x.lineTo(k, y + Math.sin(k / 7 + i) * 4);
      x.stroke();
    }
  } else if (fam === 'burrower') {
    const g = x.createLinearGradient(0, -40, 0, 0);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, col2);
    x.fillStyle = g;
    x.fillRect(-50, -40, 100, 40);
    x.fillStyle = col;
    for (let i = 0; i < 26; i++) {
      x.beginPath();
      x.arc(-32 + rnd() * 64, -8 - rnd() * 85, 1.6 + rnd() * 2.4, 0, T * 2);
      x.fill();
    }
  } else if (fam === 'stalker') {
    for (let i = 0; i < 5; i++) {
      const cx = -30 + i * 15;
      x.beginPath();
      x.moveTo(cx - 4, -100);
      x.quadraticCurveTo(cx + 8, -70, cx - 2, -50 + (i % 2) * 10);
      x.quadraticCurveTo(cx + 2, -72, cx + 5, -100);
      x.fill();
      x.beginPath();
      x.moveTo(cx - 3, 0);
      x.quadraticCurveTo(cx + 7, -18, cx + 1, -32 + (i % 2) * 8);
      x.quadraticCurveTo(cx + 3, -16, cx + 6, 0);
      x.fill();
    }
  } else if (fam === 'bloomer') {
    for (let i = 0; i < 6; i++) {
      const cx = -24 + (i % 3) * 24 + (i > 2 ? 12 : 0), cy = -30 - Math.floor(i / 3) * 30;
      for (let k = 0; k < 5; k++) {
        const a = (k * T * 2) / 5 + i;
        x.beginPath();
        x.ellipse(cx + Math.cos(a) * 5, cy + Math.sin(a) * 5, 5, 3, a, 0, T * 2);
        x.fill();
      }
      x.fillStyle = col2;
      x.beginPath();
      x.arc(cx, cy, 3, 0, T * 2);
      x.fill();
      x.fillStyle = col;
    }
  } else {
    x.globalAlpha = 0.8;
    x.lineWidth = 3.5;
    x.beginPath();
    for (let k = 0; k < 60; k++) {
      const a = k * 0.32;
      const r = k * 0.42;
      x.lineTo(Math.cos(a) * r, -52 + Math.sin(a) * r);
    }
    x.stroke();
    x.globalAlpha = 1;
  }
}

function renderEgg(g: Genome, stage: number, s: number): HTMLCanvasElement | OffscreenCanvas {
  const c = makeCanvas(Math.ceil(EB.w * s), Math.ceil(EB.h * s));
  const x = c.getContext('2d') as Ctx;
  x.setTransform(s, 0, 0, s, -EB.x0 * s, -EB.y0 * s);
  const el = ELEMENT_COLORS[g.element];
  const h = g.parts.hue;
  const jelly = g.family === 'drifter';
  const p = egg();
  const base = jelly ? 0.78 : 1;
  const grad = x.createRadialGradient(-12, -68, 4, -4, -48, 70);
  grad.addColorStop(0, hsl(toward(h, 55, 14), 70, 95, base));
  grad.addColorStop(0.45, hsl(h, 62, 84, base));
  grad.addColorStop(1, hsl(toward(h, 255, 25), 48, 62, base));
  x.lineJoin = 'round';
  x.strokeStyle = hsl(toward(h, 255, 40), 40, 22);
  x.lineWidth = 5;
  x.stroke(p);
  x.fillStyle = grad;
  x.fill(p);
  x.save();
  x.clip(p);
  motif(x, g.family, el.main, el.dark, rand(g.parts.hue * 7 + 3));
  if (jelly) {
    const ig = x.createRadialGradient(0, -45, 0, 0, -45, 34);
    ig.addColorStop(0, rgba(el.glow, 0.7));
    ig.addColorStop(1, rgba(el.glow, 0));
    x.fillStyle = ig;
    x.fillRect(-50, -100, 100, 100);
  }
  // rim shade keeps it round after the motif
  const rim = x.createRadialGradient(-10, -60, 20, -4, -48, 62);
  rim.addColorStop(0, 'rgba(255,255,255,0.1)');
  rim.addColorStop(0.6, 'rgba(0,0,0,0)');
  rim.addColorStop(1, hsl(toward(h, 255, 30), 50, 30, 0.45));
  x.fillStyle = rim;
  x.fillRect(-50, -110, 100, 112);
  const gl = x.createRadialGradient(-14, -74, 0, -14, -74, 16);
  gl.addColorStop(0, 'rgba(255,255,255,0.85)');
  gl.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gl;
  x.beginPath();
  x.ellipse(-14, -74, 11, 16, -0.4, 0, T * 2);
  x.fill();
  if (stage > 0) cracks(x, stage, el.light, el.glow, g.parts.hue);
  x.restore();
  return c;
}

function cracks(x: Ctx, stage: number, light: string, glow: [number, number, number], seed: number): void {
  const rnd = rand(seed * 31 + 5);
  const n = Math.min(3, stage);
  x.lineCap = 'round';
  x.lineJoin = 'round';
  for (let j = 0; j < n; j++) {
    const pts: [number, number][] = [];
    let px = -36 + j * 24 + rnd() * 8;
    let py = -58 + (rnd() - 0.5) * 14;
    const len = 4 + stage * 2;
    pts.push([px, py]);
    for (let i = 0; i < len; i++) {
      px += 5 + rnd() * 3;
      py += (i % 2 ? 1 : -1) * (4 + rnd() * 5);
      pts.push([px, py]);
    }
    if (stage >= 4) {
      x.shadowColor = rgba(glow, 1);
      x.shadowBlur = 8;
    }
    x.strokeStyle = stage >= 4 ? light : 'rgba(60,40,70,0.85)';
    x.lineWidth = stage >= 4 ? 3 : 2.2;
    x.beginPath();
    pts.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b)));
    x.stroke();
    x.shadowBlur = 0;
    if (stage >= 2) {
      const [a, b] = pts[2];
      x.beginPath();
      x.moveTo(a, b);
      x.lineTo(a + 3, b - 10);
      x.lineTo(a + 8, b - 14);
      x.stroke();
    }
  }
}

const eggCache = new Map<string, HTMLCanvasElement | OffscreenCanvas>();

/** a cached egg sprite; stage 0..5 */
function eggSprite(g: Genome, stage: number, s: number) {
  const key = `${g.family}${g.element}${g.parts.hue}|${stage}|${s}`;
  let c = eggCache.get(key);
  if (!c) {
    c = renderEgg(g, stage, s);
    eggCache.set(key, c);
    if (eggCache.size > 300) eggCache.delete(eggCache.keys().next().value as string);
  }
  return c;
}

function scaleOf(ctx: Ctx): number {
  const m = typeof ctx.getTransform === 'function' ? ctx.getTransform() : null;
  const s = m ? Math.hypot(m.a, m.b) : 0;
  return s > 0 ? s : 1;
}

/** an egg sitting with its bottom at (x, y), size = its height in CSS px; crack 0..1 shakes and splits it */
export function drawEgg(ctx: Ctx, g: Genome, x: number, y: number, size: number, t: number, crack: number): void {
  const k = size / 100;
  const s = bucket(k * Math.min(2.25, scaleOf(ctx)));
  const stage = Math.max(0, Math.min(5, Math.floor(crack * 5.99)));
  // wobbles come in bursts that grow with the crack
  const burst = Math.max(0, Math.sin(t * (1.1 + crack * 2.2) + g.parts.hue)) ** (4 - crack * 2.5);
  const rot = (0.03 + crack * 0.14) * burst * Math.sin(t * (10 + crack * 8));
  const hopY = crack > 0.8 ? Math.max(0, Math.sin(t * 9)) * 4 * burst : 0;
  ctx.save();
  ctx.translate(x, y);
  const sh = size * 0.78;
  const g0 = ctx.createRadialGradient(0, 0, 0, 0, 0, sh / 2);
  g0.addColorStop(0, 'rgba(20,10,40,0.35)');
  g0.addColorStop(1, 'rgba(20,10,40,0)');
  ctx.fillStyle = g0;
  ctx.save();
  ctx.scale(1, 0.3);
  ctx.fillRect(-sh / 2, -sh / 2, sh, sh);
  ctx.restore();
  if (crack > 0.55) {
    ctx.globalAlpha = (crack - 0.55) * 1.6 * (0.7 + 0.3 * Math.sin(t * 6));
    const r = size * 0.9;
    ctx.drawImage(glowSprite(g.element), -r, -size * 0.5 - r, r * 2, r * 2);
    ctx.globalAlpha = 1;
  }
  ctx.translate(0, -hopY);
  ctx.rotate(rot);
  ctx.scale(k, k);
  ctx.drawImage(eggSprite(g, stage, s), EB.x0, EB.y0, EB.w, EB.h);
  ctx.restore();
}

/** a burst of light and shell for a hatch at (x, y) (the egg's bottom), progress 0..1 */
export function drawHatchBurst(ctx: Ctx, x: number, y: number, size: number, progress: number, element: Element): void {
  const p = Math.max(0, Math.min(1, progress));
  const el = ELEMENT_COLORS[element];
  const cy = y - size * 0.5;
  ctx.save();
  // flash
  const fa = Math.max(0, 1 - p * 2.2);
  if (fa > 0) {
    ctx.globalAlpha = fa;
    const r = size * (0.6 + p * 2.2);
    ctx.drawImage(glowSprite(element), x - r, cy - r, r * 2, r * 2);
    ctx.fillStyle = `rgba(255,255,255,${fa * 0.8})`;
    ctx.beginPath();
    ctx.arc(x, cy, size * 0.35 * (1 - p), 0, T * 2);
    ctx.fill();
  }
  // ring
  ctx.globalAlpha = Math.max(0, 1 - p) * 0.9;
  ctx.strokeStyle = el.light;
  ctx.lineWidth = Math.max(1, size * 0.06 * (1 - p));
  ctx.beginPath();
  ctx.ellipse(x, cy + size * 0.2, size * (0.3 + p * 1.3), size * (0.12 + p * 0.5), 0, 0, T * 2);
  ctx.stroke();
  // shell shards on arcs
  const rnd = rand(7);
  ctx.globalAlpha = Math.min(1, (1 - p) * 2);
  for (let i = 0; i < 8; i++) {
    const a = -T / 2 + (i - 3.5) * 0.38 + (rnd() - 0.5) * 0.2;
    const v = size * (1.1 + rnd() * 0.9);
    const sx = x + Math.cos(a) * v * p;
    const sy = cy + Math.sin(a) * v * p + size * 1.6 * p * p;
    const r = size * (0.08 + rnd() * 0.06);
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(p * (rnd() - 0.5) * 12);
    ctx.fillStyle = '#fff7ea';
    ctx.strokeStyle = 'rgba(70,50,80,0.9)';
    ctx.lineWidth = Math.max(0.8, size * 0.02);
    ctx.beginPath();
    ctx.moveTo(-r, -r * 0.4);
    ctx.lineTo(-r * 0.2, -r);
    ctx.lineTo(r * 0.3, -r * 0.5);
    ctx.lineTo(r, -r * 0.8);
    ctx.lineTo(r * 0.8, r * 0.6);
    ctx.lineTo(-r * 0.7, r * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  // sparkles
  const sp = sparkSprite(element);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * T * 2 + 0.3;
    const d = size * (0.4 + p * (1 + (i % 3) * 0.3));
    const r = size * 0.16 * Math.sin(Math.min(1, p * 1.3) * T);
    if (r <= 0) continue;
    ctx.globalAlpha = 1;
    ctx.drawImage(sp, x + Math.cos(a) * d - r, cy + Math.sin(a) * d * 0.8 - r, r * 2, r * 2);
  }
  ctx.fillStyle = el.light;
  ctx.globalAlpha = Math.max(0, 1 - p);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * T * 2;
    ctx.fill(star(x + Math.cos(a) * size * p * 0.9, cy + Math.sin(a) * size * p * 0.7, size * 0.07, 4, 0.4));
  }
  ctx.restore();
}

const eggPortraits = new Map<string, HTMLCanvasElement>();

/** a cached egg canvas for DOM use */
export function eggPortrait(g: Genome, sizePx: number): HTMLCanvasElement {
  const dpr = typeof devicePixelRatio === 'number' ? Math.min(3, devicePixelRatio) : 1;
  const key = `${g.family}${g.element}${g.parts.hue}|${sizePx}|${dpr}`;
  let c = eggPortraits.get(key);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = Math.round(sizePx * dpr);
  c.height = Math.round(sizePx * dpr);
  c.style.width = `${sizePx}px`;
  c.style.height = `${sizePx}px`;
  const x = c.getContext('2d')!;
  x.scale(dpr, dpr);
  drawEgg(x, g, sizePx / 2, sizePx * 0.92, sizePx * 0.8, 0, 0);
  eggPortraits.set(key, c);
  return c;
}

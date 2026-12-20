import type { Pal } from './palette';
import { blob, curve, ell, leaf, star, Sketch, type Ctx, type Paint, type Pt } from './sketch';

export interface Body {
  /** silhouette for clipping the pattern */
  path: Path2D;
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  /** underside span where legs attach, and its height */
  x0: number;
  x1: number;
  under: (x: number) => number;
  tail: Pt;
  /** direction the tail leaves the body (radians, screen space) */
  tailA: number;
  head: { x: number; y: number; r: number };
  /** the face sits on the body (no separate head) */
  headIn: boolean;
  crest: Pt;
  back: Pt;
  shoulder: Pt;
  /** crawler segments */
  segs?: [number, number, number][];
}

export const T = Math.PI;

export function ellBody(cx: number, cy: number, rx: number, ry: number): Pick<Body, 'cx' | 'cy' | 'rx' | 'ry' | 'under'> {
  return { cx, cy, rx, ry, under: (x) => cy + ry * Math.sqrt(Math.max(0, 1 - ((x - cx) / rx) ** 2)) * 0.92 };
}

/** points along a curling line from p, heading a, turning by curl over its length */
export function along(p: Pt, a: number, len: number, curl: number, n = 8, wave = 0, phase = 0): Pt[] {
  const pts: Pt[] = [[p[0], p[1]]];
  let x = p[0], y = p[1];
  const step = len / n;
  for (let i = 1; i <= n; i++) {
    const k = i / n;
    const ang = a + curl * k + wave * Math.sin(k * T * 2 + phase);
    x += Math.cos(ang) * step;
    y += Math.sin(ang) * step;
    pts.push([x, y]);
  }
  return pts;
}

/** a tapered tube along a centreline */
export function tube(pts: Pt[], r0: number, r1: number, bulge = 0): Path2D {
  const L: Pt[] = [];
  const R: Pt[] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(n - 1, i + 1)];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const d = Math.hypot(dx, dy) || 1;
    const k = i / (n - 1);
    const r = r0 + (r1 - r0) * k + bulge * Math.sin(k * T);
    L.push([pts[i][0] - (dy / d) * r, pts[i][1] + (dx / d) * r]);
    R.push([pts[i][0] + (dy / d) * r, pts[i][1] - (dx / d) * r]);
  }
  const last = pts[n - 1], prev = pts[n - 2];
  const ex = last[0] - prev[0], ey = last[1] - prev[1];
  const ed = Math.hypot(ex, ey) || 1;
  const tip: Pt = [last[0] + (ex / ed) * r1 * 0.9, last[1] + (ey / ed) * r1 * 0.9];
  return blob([...L, tip, ...R.reverse()], 0.9);
}

export const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;

/** soft white gloss for a rounded volume */
export function gloss(ctx: Ctx, x: number, y: number, rx: number, ry: number, a = 0.5): void {
  const g = ctx.createRadialGradient(x, y, 0, x, y, Math.max(rx, ry));
  g.addColorStop(0, `rgba(255,255,255,${a})`);
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, -0.5, 0, T * 2);
  ctx.fill();
}

/** pointed ear with a soft inner */
export function ear(sk: Sketch, x: number, y: number, len: number, w: number, a: number, paint: Paint = 'main', bend = 0): void {
  sk.add(leaf(x, y, len, w, a, bend), paint, [x + Math.cos(a) * len * 0.4, y + Math.sin(a) * len * 0.4, len * 0.6]);
  const ix = x + Math.cos(a) * len * 0.12, iy = y + Math.sin(a) * len * 0.12;
  sk.then((ctx) => {
    ctx.fillStyle = 'hsla(345,80%,80%,0.85)';
    ctx.fill(leaf(ix, iy, len * 0.72, w * 0.5, a, bend * 0.7));
  });
}

/** a thin stalk ending in a bobble */
export function antenna(sk: Sketch, pts: Pt[], bob: number, paint: Paint = 'acc', stalk: Paint = 'dark'): void {
  sk.line(curve(pts), stalk, 2.2, [pts[0][0], pts[0][1], 10]);
  const e = pts[pts.length - 1];
  if (bob > 0) sk.add(ell(e[0], e[1], bob, bob), paint, [e[0], e[1], bob]);
}

export function flower(sk: Sketch, x: number, y: number, r: number, petals: number, paint: Paint, centre: Paint, rot = 0, tilt = 1): void {
  for (let i = 0; i < petals; i++) {
    const a = rot + (i * T * 2) / petals;
    const px = x + Math.cos(a) * r * 0.55, py = y + Math.sin(a) * r * 0.55 * tilt;
    sk.add(ell(px, py, r * 0.5, r * 0.3 * (0.6 + 0.4 * tilt), a), paint, [px, py, r * 0.5]);
  }
  sk.add(ell(x, y, r * 0.34, r * 0.34 * tilt), centre, [x, y, r * 0.34]);
}

export function rand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** the body's coat pattern, clipped to the body */
export function drawPattern(ctx: Ctx, pal: Pal, B: Body, v: number, rnd: () => number): void {
  const { cx, cy, rx, ry } = B;
  ctx.save();
  ctx.clip(B.path);
  const acc = pal.acc;
  if (v === 1) {
    const n = 5 + Math.floor(rnd() * 3);
    for (let i = 0; i < n; i++) {
      const a = T + 0.35 + (i / n) * (T * 0.95) + (rnd() - 0.5) * 0.3;
      const d = 0.45 + rnd() * 0.4;
      const r = (0.13 + rnd() * 0.1) * Math.min(rx, ry);
      const x = cx + Math.cos(a) * rx * d, y = cy + Math.sin(a) * ry * d;
      ctx.fillStyle = acc[1];
      ctx.beginPath();
      ctx.ellipse(x, y, r * 1.15, r, rnd(), 0, T * 2);
      ctx.fill();
      ctx.fillStyle = acc[0];
      ctx.globalAlpha = 0.6;
      ctx.beginPath();
      ctx.ellipse(x - r * 0.3, y - r * 0.3, r * 0.4, r * 0.3, 0, 0, T * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  } else if (v === 2) {
    ctx.fillStyle = acc[1];
    const n = 3 + Math.floor(rnd() * 2);
    for (let i = 0; i < n; i++) {
      const x = cx - rx * 0.7 + (i + 0.5) * ((rx * 1.4) / n);
      const w = (rx / n) * 0.42;
      ctx.beginPath();
      ctx.moveTo(x - w, cy - ry * 1.2);
      ctx.quadraticCurveTo(x - w * 1.4, cy - ry * 0.3, x - w * 0.2, cy + ry * 0.05);
      ctx.quadraticCurveTo(x + w * 0.4, cy - ry * 0.3, x + w, cy - ry * 1.2);
      ctx.closePath();
      ctx.fill();
    }
  } else if (v === 3) {
    const g = ctx.createLinearGradient(cx, cy - ry, cx, cy + ry * 0.3);
    g.addColorStop(0, acc[0]);
    g.addColorStop(0.55, acc[1]);
    g.addColorStop(1, acc[2]);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(cx - rx * 1.3, cy + ry * 0.05);
    ctx.bezierCurveTo(cx - rx * 0.5, cy - ry * 0.25, cx + rx * 0.3, cy + ry * 0.2, cx + rx * 1.3, cy - ry * 0.25);
    ctx.lineTo(cx + rx * 1.3, cy - ry * 1.4);
    ctx.lineTo(cx - rx * 1.3, cy - ry * 1.4);
    ctx.closePath();
    ctx.fill();
  } else if (v === 4) {
    ctx.fillStyle = pal.belly[0];
    for (let i = 0; i < 14; i++) {
      const x = cx + (rnd() - 0.3) * rx * 1.3;
      const y = cy - ry * (0.1 + rnd() * 0.75);
      ctx.globalAlpha = 0.75;
      ctx.beginPath();
      ctx.arc(x, y, Math.min(rx, ry) * (0.035 + rnd() * 0.05), 0, T * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  } else if (v === 5) {
    const g = ctx.createLinearGradient(cx - rx, cy, cx + rx * 0.2, cy);
    g.addColorStop(0, acc[1]);
    g.addColorStop(0.55, acc[1]);
    g.addColorStop(1, hslaOf(acc[1], 0));
    ctx.fillStyle = g;
    ctx.fillRect(cx - rx * 1.5, cy - ry * 1.5, rx * 3, ry * 3);
  }
  if (v !== 3 && v !== 5) {
    const g = ctx.createRadialGradient(cx + rx * 0.2, cy + ry * 0.55, 0, cx + rx * 0.2, cy + ry * 0.55, rx * 0.75);
    g.addColorStop(0, pal.belly[0]);
    g.addColorStop(0.65, pal.belly[1]);
    g.addColorStop(1, hslaOf(pal.belly[1], 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(cx + rx * 0.2, cy + ry * 0.58, rx * 0.7, ry * 0.58, 0, 0, T * 2);
    ctx.fill();
  }
  // re-shade the rim so flat patterns keep the body's volume
  const r = Math.max(rx, ry);
  const g = ctx.createRadialGradient(cx - rx * 0.3, cy - ry * 0.4, r * 0.2, cx - rx * 0.1, cy - ry * 0.1, r * 1.3);
  g.addColorStop(0, 'rgba(255,255,255,0.12)');
  g.addColorStop(0.55, 'rgba(0,0,0,0)');
  g.addColorStop(1, hslaOf(pal.main[2], 0.6));
  ctx.fillStyle = g;
  ctx.fillRect(cx - rx * 1.6, cy - ry * 1.6, rx * 3.2, ry * 3.2);
  ctx.restore();
  gloss(ctx, cx - rx * 0.35, cy - ry * 0.5, rx * 0.35, ry * 0.25, 0.45);
}

/** turn an hsl() string into hsla() with alpha a */
export function hslaOf(c: string, a: number): string {
  if (c.startsWith('hsla(')) return c.replace(/,[^,]*\)$/, `,${a})`);
  if (c.startsWith('hsl(')) return c.replace('hsl(', 'hsla(').replace(')', `,${a})`);
  return c;
}

/** armour plates across the back */
export function plates(ctx: Ctx, pal: Pal, B: Body, n = 4): void {
  const { cx, cy, rx, ry } = B;
  ctx.save();
  ctx.clip(B.path);
  for (let i = 1; i < n; i++) {
    const x = cx - rx + (i * 2 * rx) / n;
    ctx.strokeStyle = hslaOf(pal.main[2], 0.75);
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(x - rx * 0.12, cy - ry * 1.1);
    ctx.quadraticCurveTo(x + rx * 0.16, cy - ry * 0.2, x - rx * 0.04, cy + ry * 0.7);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(x - rx * 0.12 + 2.4, cy - ry * 1.1);
    ctx.quadraticCurveTo(x + rx * 0.16 + 2.4, cy - ry * 0.2, x - rx * 0.04 + 2.4, cy + ry * 0.4);
    ctx.stroke();
  }
  ctx.restore();
}

/** rare markings: 1 star freckles, 2 a rune sigil, 3 glowing stripes */
export function drawMarking(ctx: Ctx, pal: Pal, B: Body, m: number, rnd: () => number): void {
  if (!m) return;
  const { cx, cy, rx, ry } = B;
  const [r, g, b] = pal.el.glow;
  const light = pal.el.light;
  ctx.save();
  ctx.clip(B.path);
  ctx.shadowColor = `rgba(${r},${g},${b},0.95)`;
  ctx.shadowBlur = 5;
  ctx.fillStyle = light;
  ctx.strokeStyle = light;
  if (m === 1) {
    const n = 4 + Math.floor(rnd() * 2);
    for (let i = 0; i < n; i++) {
      const x = cx + (rnd() - 0.55) * rx * 1.3;
      const y = cy - ry * (0.1 + rnd() * 0.65);
      ctx.fill(star(x, y, Math.min(rx, ry) * (0.1 + rnd() * 0.08), 4, 0.35, rnd()));
    }
  } else if (m === 2) {
    const x = cx - rx * 0.12, y = cy - ry * 0.12;
    const s = Math.min(rx, ry) * 0.42;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(x, y, s, 0, T * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x, y - s * 0.7);
    ctx.lineTo(x - s * 0.55, y + s * 0.45);
    ctx.lineTo(x + s * 0.55, y + s * 0.45);
    ctx.closePath();
    ctx.moveTo(x, y - s * 1.45);
    ctx.lineTo(x, y - s * 1.05);
    ctx.moveTo(x - s * 1.4, y);
    ctx.lineTo(x - s * 1.05, y);
    ctx.moveTo(x + s * 1.05, y);
    ctx.lineTo(x + s * 1.4, y);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y + s * 0.05, s * 0.16, 0, T * 2);
    ctx.fill();
  } else {
    ctx.lineWidth = Math.max(2, Math.min(rx, ry) * 0.12);
    for (let i = 0; i < 3; i++) {
      const x = cx - rx * 0.5 + i * rx * 0.32;
      ctx.beginPath();
      ctx.moveTo(x - rx * 0.12, cy - ry * 1.05);
      ctx.lineTo(x + rx * 0.06, cy - ry * 0.55);
      ctx.lineTo(x - rx * 0.12, cy - ry * 0.05);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** a jelly body's inner glow and rim highlight */
export function jellyShine(ctx: Ctx, pal: Pal, B: Body): void {
  const { cx, cy, rx, ry } = B;
  ctx.save();
  ctx.clip(B.path);
  const [r, g, b] = pal.el.glow;
  const gr = ctx.createRadialGradient(cx, cy + ry * 0.2, 0, cx, cy + ry * 0.2, rx);
  gr.addColorStop(0, `rgba(${r},${g},${b},0.45)`);
  gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = gr;
  ctx.fillRect(cx - rx, cy - ry, rx * 2, ry * 2);
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx * 0.8, ry * 0.8, 0, T * 1.08, T * 1.42);
  ctx.stroke();
  ctx.restore();
}

export { blob, curve, ell, leaf, star, Sketch };

import type { Pal, Tones } from './palette';

export type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type Pt = [number, number];
export type Paint = 'main' | 'far' | 'acc' | 'accFar' | 'belly' | 'elem' | 'jelly' | 'leaf' | 'white' | 'dark' | 'iris';

/** outline half-width in creature units */
export const LINE = 2.3;

export interface Piece {
  p: Path2D;
  paint: Paint;
  /** light centre and radius for the volume gradient */
  box: [number, number, number];
  /** stroked line of this width instead of a filled shape */
  w?: number;
  alpha?: number;
  /** no outline (soft inner bits) */
  bare?: boolean;
  flat?: boolean;
  /** element glow around it */
  glow?: boolean;
}

type After = (ctx: Ctx, pal: Pal) => void;

/** pieces in groups: each group is outlined as one silhouette, then filled, then its details drawn */
export class Sketch {
  groups: { pieces: Piece[]; after: After[] }[] = [{ pieces: [], after: [] }];

  private get cur() {
    return this.groups[this.groups.length - 1];
  }

  group(): this {
    if (this.cur.pieces.length || this.cur.after.length) this.groups.push({ pieces: [], after: [] });
    return this;
  }

  add(p: Path2D, paint: Paint, box: [number, number, number], o: Partial<Piece> = {}): this {
    this.cur.pieces.push({ p, paint, box, ...o });
    return this;
  }

  line(p: Path2D, paint: Paint, w: number, box: [number, number, number], o: Partial<Piece> = {}): this {
    this.cur.pieces.push({ p, paint, box, w, ...o });
    return this;
  }

  then(fn: After): this {
    this.cur.after.push(fn);
    return this;
  }

  get empty(): boolean {
    return this.groups.every((g) => !g.pieces.length && !g.after.length);
  }

  render(ctx: Ctx, pal: Pal): void {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const g of this.groups) {
      ctx.strokeStyle = pal.line;
      for (const pc of g.pieces) {
        if (pc.bare) continue;
        ctx.globalAlpha = pc.alpha !== undefined ? Math.min(1, pc.alpha + 0.3) : 1;
        ctx.lineWidth = (pc.w ?? 0) + LINE * 2;
        ctx.stroke(pc.p);
      }
      for (const pc of g.pieces) {
        ctx.globalAlpha = pc.alpha ?? 1;
        const f = fillOf(ctx, pc, tonesOf(pal, pc.paint));
        if (pc.glow) {
          const [r, g, b] = pal.el.glow;
          ctx.shadowColor = `rgba(${r},${g},${b},0.95)`;
          ctx.shadowBlur = 9;
        }
        if (pc.w) {
          ctx.strokeStyle = f;
          ctx.lineWidth = pc.w;
          ctx.stroke(pc.p);
        } else {
          ctx.fillStyle = f;
          ctx.fill(pc.p);
        }
        if (pc.glow) ctx.shadowBlur = 0;
      }
      ctx.globalAlpha = 1;
      for (const fn of g.after) {
        ctx.save();
        fn(ctx, pal);
        ctx.restore();
      }
      // a thin element-tinted rim light along each volume's lit edge
      ctx.strokeStyle = pal.rim;
      ctx.lineWidth = 2.4;
      for (const pc of g.pieces) {
        if (pc.w || pc.bare || pc.box[2] < 6) continue;
        ctx.save();
        ctx.clip(pc.p);
        ctx.globalAlpha = pc.alpha ?? 1;
        ctx.translate(1.7, 2.1);
        ctx.stroke(pc.p);
        ctx.restore();
      }
    }
  }
}

export function tonesOf(pal: Pal, paint: Paint): Tones {
  return pal[paint];
}

function fillOf(ctx: Ctx, pc: Piece, t: Tones): string | CanvasGradient {
  if (pc.flat) return t[1];
  const [x, y, r] = pc.box;
  const g = ctx.createRadialGradient(x - r * 0.38, y - r * 0.48, r * 0.04, x - r * 0.12, y - r * 0.18, r * 1.32);
  g.addColorStop(0, t[0]);
  g.addColorStop(0.5, t[1]);
  g.addColorStop(1, t[2]);
  return g;
}

export function ell(x: number, y: number, rx: number, ry: number, rot = 0): Path2D {
  const p = new Path2D();
  p.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot, 0, Math.PI * 2);
  return p;
}

export const circ = (x: number, y: number, r: number): Path2D => ell(x, y, r, r);

/** closed smooth curve through the points (catmull-rom) */
export function blob(pts: Pt[], k = 1): Path2D {
  const p = new Path2D();
  const n = pts.length;
  p.moveTo(pts[0][0], pts[0][1]);
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    p.bezierCurveTo(
      p1[0] + ((p2[0] - p0[0]) / 6) * k,
      p1[1] + ((p2[1] - p0[1]) / 6) * k,
      p2[0] - ((p3[0] - p1[0]) / 6) * k,
      p2[1] - ((p3[1] - p1[1]) / 6) * k,
      p2[0],
      p2[1],
    );
  }
  p.closePath();
  return p;
}

/** open smooth curve through the points */
export function curve(pts: Pt[]): Path2D {
  const p = new Path2D();
  p.moveTo(pts[0][0], pts[0][1]);
  const n = pts.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(n - 1, i + 2)];
    p.bezierCurveTo(
      p1[0] + (p2[0] - p0[0]) / 6,
      p1[1] + (p2[1] - p0[1]) / 6,
      p2[0] - (p3[0] - p1[0]) / 6,
      p2[1] - (p3[1] - p1[1]) / 6,
      p2[0],
      p2[1],
    );
  }
  return p;
}

/** a pointed leaf/petal from (x,y) along angle a */
export function leaf(x: number, y: number, len: number, w: number, a: number, tipBend = 0): Path2D {
  const c = Math.cos(a), s = Math.sin(a);
  const px = -s, py = c;
  const tx = x + c * len + px * tipBend, ty = y + s * len + py * tipBend;
  const m1x = x + c * len * 0.45 + px * w, m1y = y + s * len * 0.45 + py * w;
  const m2x = x + c * len * 0.45 - px * w, m2y = y + s * len * 0.45 - py * w;
  const p = new Path2D();
  p.moveTo(x, y);
  p.quadraticCurveTo(m1x + c * len * 0.1, m1y + s * len * 0.1, tx, ty);
  p.quadraticCurveTo(m2x + c * len * 0.1, m2y + s * len * 0.1, x, y);
  p.closePath();
  return p;
}

/** a rounded tapering limb from a to b with radii ra, rb */
export function capsule(ax: number, ay: number, bx: number, by: number, ra: number, rb: number): Path2D {
  const a = Math.atan2(by - ay, bx - ax);
  const p = new Path2D();
  p.arc(ax, ay, ra, a + Math.PI / 2, a - Math.PI / 2);
  p.arc(bx, by, rb, a - Math.PI / 2, a + Math.PI / 2);
  p.closePath();
  return p;
}

/** a star with n points */
export function star(x: number, y: number, r: number, n = 5, inner = 0.45, rot = -Math.PI / 2): Path2D {
  const p = new Path2D();
  for (let i = 0; i < n * 2; i++) {
    const rr = i % 2 ? r * inner : r;
    const a = rot + (i * Math.PI) / n;
    if (i === 0) p.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    else p.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  p.closePath();
  return p;
}

/** a wobbly fuzzy-edged ellipse */
export function fuzz(x: number, y: number, rx: number, ry: number, n: number, amp: number, phase = 0): Path2D {
  const pts: Pt[] = [];
  for (let i = 0; i < n * 2; i++) {
    const a = phase + (i * Math.PI) / n;
    const k = i % 2 ? 1 : 1 + amp;
    pts.push([x + Math.cos(a) * rx * k, y + Math.sin(a) * ry * k]);
  }
  return blob(pts, 0.9);
}

export const rad = (deg: number): number => (deg * Math.PI) / 180;

import type { Family } from '../core/types';
import { drawFace, type EyeMode } from './face';
import type { Pal } from './palette';
import {
  along, antenna, blob, curve, ear, ell, ellBody, flower, gloss, jellyShine, leaf, lerp, star, T, tube,
  type Body,
} from './parts';
import { capsule, circ, fuzz, Sketch, type Paint, type Pt } from './sketch';

export interface LayerDef {
  sk: Sketch;
  /** below 0 behind the body, above in front */
  z: number;
  pivot: Pt;
  motion: 'sway' | 'flap';
  amp: number;
  speed: number;
}

export interface Build {
  pal: Pal;
  eye: EyeMode;
  rnd: () => number;
  odd: boolean;
  behind: Sketch;
  far: Sketch;
  body: Sketch;
  near: Sketch;
  crestBack: Sketch;
  head: Sketch;
  crestFront: Sketch;
  layers: LayerDef[];
}

export function layer(b: Build, z: number, pivot: Pt, motion: LayerDef['motion'], amp: number, speed: number): Sketch {
  const sk = new Sketch();
  b.layers.push({ sk, z, pivot, motion, amp, speed });
  return sk;
}

export interface Fam {
  /** body height above the ground per limbs variant */
  clear: number[];
  /** limbs that float the body */
  hover?: boolean;
  shape(v: number, c: number): Body;
  body(b: Build, B: Body, v: number): void;
  head(b: Build, B: Body, v: number): void;
  crest(b: Build, B: Body, v: number): void;
  limbs(b: Build, B: Body, v: number): void;
  tail(b: Build, B: Body, v: number): void;
}

const farOf = (p: Paint): Paint => (p === 'main' ? 'far' : p === 'acc' ? 'accFar' : p);

/** shift every x of a body so it centres on 0 */
function centre(B: Body, minX: number, maxX: number): Body {
  const d = -(minX + maxX) / 2;
  const sh = (p: Pt): Pt => [p[0] + d, p[1]];
  const path = new Path2D();
  path.addPath(B.path, { a: 1, b: 0, c: 0, d: 1, e: d, f: 0 } as DOMMatrix2DInit);
  const under = B.under;
  return {
    ...B,
    path,
    cx: B.cx + d,
    x0: B.x0 + d,
    x1: B.x1 + d,
    under: (x) => under(x - d),
    tail: sh(B.tail),
    head: { ...B.head, x: B.head.x + d },
    crest: sh(B.crest),
    back: sh(B.back),
    shoulder: sh(B.shoulder),
    segs: B.segs?.map(([x, y, r]) => [x + d, y, r] as [number, number, number]),
  };
}

/** a body silhouette per variant: plump, slender, plated, long, stout, fluffy */
function shell(v: number, cx: number, cy: number, rx: number, ry: number): Path2D {
  return v === 5 ? fuzz(cx, cy, rx, ry, 12, 0.07, 0.2) : ell(cx, cy, rx, ry);
}

/** a round head with a face */
function headBall(b: Build, B: Body, v: number, extra?: (sk: Sketch, x: number, y: number, r: number) => void, face: Parameters<typeof drawFace>[7] = {}): void {
  const { x, y, r } = B.head;
  const p = v === 2 ? ell(x, y, r * 1.06, r * 0.96) : v === 5 ? blob([[x - r, y + r * 0.1], [x - r * 0.7, y - r * 0.75], [x, y - r], [x + r * 0.72, y - r * 0.72], [x + r * 1.02, y + r * 0.15], [x + r * 0.6, y + r * 0.8], [x - r * 0.6, y + r * 0.8]]) : circ(x, y, r);
  b.head.add(p, 'main', [x, y, r]);
  if (extra) extra(b.head, x, y, r);
  b.head.then((ctx, pal) => {
    gloss(ctx, x - r * 0.38, y - r * 0.5, r * 0.4, r * 0.26, 0.55);
    drawFace(ctx, pal, x, y, r, v, b.eye, { clip: p, odd: b.odd, ...face });
  });
}

function faceOnBody(b: Build, B: Body, v: number, face: Parameters<typeof drawFace>[7] = {}): void {
  const { x, y, r } = B.head;
  b.body.then((ctx, pal) => drawFace(ctx, pal, x, y, r, v, b.eye, { clip: B.path, odd: b.odd, ...face }));
}

/** a fan of leaves from one point */
function fan(sk: Sketch, p: Pt, a0: number, a1: number, n: number, len: number, w: number, paint: Paint, o: { alpha?: number; glow?: boolean; bend?: number } = {}): void {
  for (let i = 0; i < n; i++) {
    const a = n === 1 ? a0 : lerp(a0, a1, i / (n - 1));
    const l = len * (1 - Math.abs(i - (n - 1) / 2) * 0.08);
    sk.add(leaf(p[0], p[1], l, w, a, o.bend ?? 0), paint, [p[0] + Math.cos(a) * l * 0.5, p[1] + Math.sin(a) * l * 0.5, l * 0.6], { alpha: o.alpha, glow: o.glow });
  }
}

function fuzzBall(sk: Sketch, x: number, y: number, r: number, paint: Paint): void {
  sk.add(fuzz(x, y, r, r, 9, 0.16), paint, [x, y, r]);
}

function bulb(sk: Sketch, x: number, y: number, r: number): void {
  sk.add(circ(x, y, r), 'elem', [x, y, r], { glow: true });
  sk.then((ctx) => {
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.arc(x - r * 0.3, y - r * 0.35, r * 0.3, 0, T * 2);
    ctx.fill();
  });
}

// ---------------------------------------------------------------- crawler

const crawler: Fam = {
  clear: [7, 11, 8, 9, 7, 9],
  shape(v, c) {
    if (v === 2) {
      const cx = -6, cy = -(c + 17), rx = 31, ry = 21;
      const hr = 23;
      const head = { x: cx + rx * 0.82, y: -(c + hr + 3), r: hr };
      const path = blob([[cx - rx, cy + ry * 0.7], [cx - rx * 0.85, cy - ry * 0.5], [cx - rx * 0.3, cy - ry], [cx + rx * 0.35, cy - ry * 0.95], [cx + rx * 0.9, cy - ry * 0.35], [cx + rx, cy + ry * 0.7], [cx, cy + ry * 0.85]], 0.9);
      return centre({ path, ...ellBody(cx, cy, rx, ry), under: () => -c, x0: cx - rx * 0.75, x1: cx + rx * 0.6, tail: [cx - rx * 0.9, cy + ry * 0.4], tailA: T + 0.25, head, headIn: false, crest: [head.x - hr * 0.05, head.y - hr * 0.82], back: [cx - 4, cy - ry], shoulder: [cx + 6, cy - ry * 0.7] }, cx - rx - 10, head.x + hr);
    }
    const radii = [[15, 18, 21], [12, 14, 16, 18], [], [10, 11.5, 13, 14.5, 16], [21, 25], [15, 18, 21]][v];
    const segs: [number, number, number][] = [];
    let x = 0;
    radii.forEach((r, i) => {
      if (i) x += (radii[i - 1] + r) * 0.6;
      segs.push([x, -(c + r * 0.92), r]);
    });
    const f = segs[segs.length - 1], rr = segs[0];
    const hr = 23;
    const head = { x: f[0] + f[2] * 0.5 + hr * 0.55, y: Math.min(-(c + hr + 2), f[1] - f[2] * 0.3), r: hr };
    const path = new Path2D();
    for (const [sx, sy, r] of segs) path.addPath(v === 5 ? fuzz(sx, sy, r, r, 9, 0.09) : circ(sx, sy, r));
    const cx = (rr[0] + f[0]) / 2;
    const ry = Math.max(...radii);
    const mid = segs[Math.floor(segs.length / 2)];
    return centre({
      path, cx, cy: -(c + ry * 0.9), rx: (f[0] + f[2] - rr[0] + rr[2]) / 2, ry: ry * 0.95,
      under: () => -c - 1, x0: rr[0], x1: f[0] + f[2] * 0.2,
      tail: [rr[0] - rr[2] * 0.75, rr[1] + rr[2] * 0.15], tailA: T + 0.2,
      head, headIn: false, crest: [head.x - hr * 0.05, head.y - hr * 0.82], back: [mid[0], mid[1] - mid[2]], shoulder: [f[0], f[1] - f[2] * 0.6], segs,
    }, rr[0] - rr[2] - 10, head.x + hr);
  },
  body(b, B, v) {
    if (B.segs) {
      for (const [x, y, r] of B.segs) b.body.add(v === 5 ? fuzz(x, y, r, r, 9, 0.09) : circ(x, y, r), 'main', [x, y, r]);
      b.body.then((ctx, pal) => {
        // segment seams
        ctx.save();
        ctx.clip(B.path);
        ctx.strokeStyle = pal.lineSoft;
        ctx.lineWidth = 1.8;
        for (const [x, y, r] of B.segs!.slice(0, -1)) {
          ctx.beginPath();
          ctx.arc(x, y, r, -T * 0.45, T * 0.45);
          ctx.stroke();
        }
        ctx.restore();
      });
    } else {
      b.body.add(B.path, 'main', [B.cx, B.cy, B.rx]);
    }
  },
  head(b, B, v) {
    headBall(b, B, v);
  },
  crest(b, B, v) {
    const [x, y] = B.crest;
    const sk = b.crestBack;
    if (v === 0) {
      antenna(sk, [[x - 5, y + 4], [x - 9, y - 8], [x - 15, y - 15]], 3.8);
      antenna(sk, [[x + 5, y + 4], [x + 7, y - 9], [x + 13, y - 16]], 3.8);
    } else if (v === 1) {
      const pts = along([x + 2, y + 3], -T / 2 - 0.2, 26, 4.2, 12);
      antenna(sk, pts, 3);
    } else if (v === 2) {
      const r = B.head.r;
      b.crestFront.add(leaf(B.head.x + r * 0.45, B.head.y - r * 0.62, 20, 6.5, -T / 2 + 0.25, -5), 'belly', [B.head.x + r * 0.5, B.head.y - r, 10]);
    } else if (v === 3) {
      for (const [dx, a] of [[-5, -T / 2 - 0.55], [6, -T / 2 + 0.2]] as const) {
        sk.add(leaf(x + dx, y + 4, 26, 6, a, 3), 'acc', [x + dx, y - 10, 12]);
        sk.then((ctx, pal) => {
          ctx.strokeStyle = pal.lineSoft;
          ctx.lineWidth = 1.2;
          for (let i = 2; i < 7; i++) {
            const px = x + dx + Math.cos(a) * i * 3.6, py = y + 4 + Math.sin(a) * i * 3.6;
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.lineTo(px + Math.cos(a + 1.2) * 4, py + Math.sin(a + 1.2) * 4);
            ctx.stroke();
          }
        });
      }
    } else if (v === 4) {
      sk.line(curve([[x, y + 4], [x + 1, y - 6]]), 'leaf', 2.6, [x, y, 6]);
      sk.add(leaf(x + 1, y - 6, 15, 6, -T / 2 - 0.8, 2), 'leaf', [x - 4, y - 12, 8]);
      sk.add(leaf(x + 1, y - 6, 13, 5, -T / 2 + 0.7, -2), 'leaf', [x + 5, y - 12, 8]);
    } else {
      fan(sk, [x - 2, y + 5], -T / 2 - 0.7, -T / 2 + 0.5, 4, 16, 5, 'acc', { bend: -3 });
    }
  },
  limbs(b, B, v) {
    const n = Math.max(3, Math.round((B.x1 - B.x0) / 10) + 1) * (v === 4 ? 2 : 1) - (v === 4 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const x = lerp(B.x0, B.x1, n === 1 ? 0.5 : i / (n - 1));
      const y = B.under(x);
      for (const fr of [true, false]) {
        const sk = fr ? b.far : b.near;
        const xx = x + (fr ? 4 : 0);
        const P = (p: Paint) => (fr ? farOf(p) : p);
        if (v === 0) sk.add(capsule(xx, y - 3, xx + 1.5, -3.8, 4.6, 3.9), P('main'), [xx, -6, 5]);
        else if (v === 1) {
          sk.line(curve([[xx, y], [xx + 4, y - 3], [xx + 7, -2]]), fr ? 'dark' : 'dark', 2.8, [xx, y, 6]);
          sk.add(ell(xx + 7.5, -2, 2.8, 1.9), P('acc'), [xx + 7, -2, 3]);
        } else if (v === 2) {
          sk.add(capsule(xx, y - 2, xx, -4, 3, 3), P('main'), [xx, -6, 4]);
          sk.add(ell(xx + 2, -3.4, 5.2, 3.5), P('acc'), [xx + 2, -4, 5]);
        } else if (v === 3) sk.add(tube([[xx, y - 3], [xx + 3, -5], [xx + 7.5, -1.2]], 3.8, 1.1), P('acc'), [xx + 3, -5, 5]);
        else if (v === 4) sk.line(curve([[xx, y - 1], [xx + 2.5, -4], [xx + 4.5, -1]]), P('acc'), 2.4, [xx, y, 4]);
        else {
          sk.add(capsule(xx, y - 2, xx, -3, 2.8, 2.6), P('main'), [xx, -5, 4]);
          sk.add(ell(xx, -2, 4.8, 2.1), 'elem', [xx, -2, 5]);
        }
      }
    }
  },
  tail(b, B, v) {
    const sk = layer(b, -1, B.tail, 'sway', v === 1 ? 0.1 : 0.16, 1.7);
    const p = B.tail, a = B.tailA;
    if (v === 0) sk.add(tube(along(p, a, 9, 0.5, 4), 7, 5.5), 'main', [p[0] - 4, p[1], 7]);
    else if (v === 1) {
      const pts = along([p[0] + 4, p[1]], a + 0.1, 34, 3.1, 12);
      sk.add(tube(pts, 6.5, 2.6), 'main', [p[0] - 8, p[1] - 10, 14]);
      const e = pts[pts.length - 1], q = pts[pts.length - 2];
      sk.add(leaf(e[0], e[1], 9, 3.6, Math.atan2(e[1] - q[1], e[0] - q[0])), 'elem', [e[0], e[1], 5], { glow: true });
    } else if (v === 2) fan(sk, [p[0] + 4, p[1]], a - 0.55, a + 0.45, 4, 17, 6, 'acc', { bend: 3 });
    else if (v === 3) {
      for (const d of [-0.3, 0.3]) antenna(sk, along([p[0] + 3, p[1]], a + d, 18, d * 2.2, 5), 3, 'acc');
    } else if (v === 4) {
      sk.add(leaf(p[0] + 4, p[1], 26, 8, a + 0.35, 4), 'leaf', [p[0] - 10, p[1] - 4, 12]);
      sk.then((ctx, pal) => {
        ctx.strokeStyle = pal.leaf[2];
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(p[0] + 2, p[1]);
        ctx.lineTo(p[0] + 4 + Math.cos(a + 0.35) * 22, p[1] + Math.sin(a + 0.35) * 22);
        ctx.stroke();
      });
    } else {
      const pts = along([p[0] + 3, p[1]], a + 0.2, 12, 0.6, 4);
      sk.add(tube(pts, 5, 4), 'main', [p[0], p[1], 6]);
      const e = pts[pts.length - 1];
      bulb(sk, e[0] - 5, e[1] - 2, 8);
    }
  },
};

// ---------------------------------------------------------------- hopper

const hopper: Fam = {
  clear: [7, 8, 14, 6, 5, 12],
  shape(v, c) {
    const [rx, ry] = [[30, 28], [25, 30], [30, 27], [35, 24], [33, 30], [30, 28]][v];
    const cx = -4, cy = -(c + ry);
    const hr = 24;
    const head = { x: cx + rx * 0.4, y: cy - ry * 0.62, r: hr };
    return centre({
      path: shell(v, cx, cy, rx, ry), ...ellBody(cx, cy, rx, ry), x0: cx - rx * 0.5, x1: cx + rx * 0.45,
      tail: [cx - rx * 0.92, cy + ry * 0.15], tailA: T + 0.1, head, headIn: false,
      crest: [head.x - hr * 0.05, head.y - hr * 0.8], back: [cx - rx * 0.3, cy - ry * 0.9], shoulder: [cx + rx * 0.2, cy - ry * 0.2],
    }, cx - rx - 8, head.x + hr);
  },
  body(b, B) {
    b.body.add(B.path, 'main', [B.cx, B.cy, Math.max(B.rx, B.ry)]);
  },
  head(b, B, v) {
    headBall(b, B, v);
  },
  crest(b, B, v) {
    const [x, y] = B.crest;
    const r = B.head.r;
    const hx = B.head.x, hy = B.head.y;
    const sk = b.crestBack;
    if (v === 0) {
      ear(sk, x - 8, y + 6, 36, 8.5, -T / 2 - 0.42, 'main', 4);
      ear(sk, x + 5, y + 5, 34, 8.5, -T / 2 + 0.08, 'main', -3);
    } else if (v === 1) {
      // lop ears hanging beside the head
      for (const [sk2, ex, ey, rot, k] of [[b.crestFront, hx - r * 0.86, hy + r * 0.02, 0.38, 1], [sk, hx + r * 0.9, hy - r * 0.08, -0.38, 0.9]] as const) {
        sk2.add(ell(ex, ey, 7.5 * k, 15 * k, rot), 'main', [ex, ey - 4, 12]);
        sk2.then((ctx) => {
          ctx.fillStyle = 'hsla(345,80%,80%,0.8)';
          ctx.beginPath();
          ctx.ellipse(ex + Math.sin(rot) * 2, ey + 3, 4 * k, 10 * k, rot, 0, T * 2);
          ctx.fill();
        });
      }
    } else if (v === 2) {
      antenna(sk, along([x - 3, y + 4], -T / 2 - 0.5, 30, -1.1, 6), 0, 'acc');
      antenna(sk, along([x + 4, y + 4], -T / 2 - 0.1, 30, -1.3, 6), 0, 'acc');
    } else if (v === 3) {
      for (const [ex, ey, er] of [[hx - r * 0.62, hy - r * 0.68, 11], [hx + r * 0.45, hy - r * 0.85, 10]]) {
        sk.add(circ(ex, ey, er), 'main', [ex, ey, er]);
        sk.then((ctx) => {
          ctx.fillStyle = 'hsla(345,80%,80%,0.85)';
          ctx.beginPath();
          ctx.arc(ex + 1, ey + 1, er * 0.6, 0, T * 2);
          ctx.fill();
        });
      }
    } else if (v === 4) {
      const hp = leaf(hx + r * 0.22, hy - r * 0.8, 22, 5, -T / 2 + 0.3);
      b.crestFront.add(hp, 'belly', [hx + r * 0.3, hy - r * 1.2, 10]);
      b.crestFront.then((ctx, pal) => {
        ctx.save();
        ctx.clip(hp);
        ctx.strokeStyle = pal.lineSoft;
        ctx.lineWidth = 1.3;
        for (let i = 1; i < 5; i++) {
          const px = hx + r * 0.22 + Math.cos(-T / 2 + 0.3) * i * 4.4, py = hy - r * 0.8 + Math.sin(-T / 2 + 0.3) * i * 4.4;
          ctx.beginPath();
          ctx.moveTo(px - 4, py);
          ctx.lineTo(px + 4, py - 3);
          ctx.stroke();
        }
        ctx.restore();
      });
    } else {
      for (const [ex, ey, er] of [[hx - r * 0.35, hy - r * 0.78, 9], [hx + r * 0.42, hy - r * 0.82, 8.5]]) sk.add(circ(ex, ey, er), 'main', [ex, ey, er]);
      sk.then((ctx, pal) => {
        ctx.fillStyle = pal.acc[1];
        for (const [ex, ey] of [[hx - r * 0.35, hy - r * 0.95], [hx + r * 0.42, hy - r * 0.98]]) {
          ctx.beginPath();
          ctx.arc(ex, ey, 3, 0, T * 2);
          ctx.fill();
        }
      });
    }
  },
  limbs(b, B, v) {
    const hx = lerp(B.x0, B.x1, 0.2);
    const hy = B.under(hx);
    const fx = lerp(B.x0, B.x1, 0.95);
    const fy = B.under(fx);
    const haunch = (sk: Sketch, k: number, p: Paint) => sk.add(ell(hx - 2, hy - 13 * k, 14 * k, 13 * k, -0.3), p, [hx - 2, hy - 13 * k, 14 * k]);
    const paws = (len = 1) => {
      b.far.add(capsule(fx + 5, fy - 6, fx + 9, -3.5, 4.4, 4), 'far', [fx + 5, -6, 5]);
      b.near.add(capsule(fx, fy - 6, fx + 3 * len, -3.5, 4.6, 4.3), 'main', [fx, -6, 5]);
    };
    if (v === 0) {
      b.far.add(ell(hx + 16, -4.5, 12, 4.5), 'far', [hx + 16, -5, 10]);
      b.near.add(ell(hx + 8, -4.6, 13.5, 4.8), 'main', [hx + 8, -5, 10]);
      haunch(b.near, 1, 'main');
      paws();
    } else if (v === 1) {
      for (const fr of [true, false]) {
        const sk = fr ? b.far : b.near;
        const d = fr ? 7 : 0;
        const P: Paint = fr ? 'far' : 'main';
        sk.add(tube([[hx + d - 2, hy - 6], [hx + d + 10, -6], [hx + d + 14, -3]], 5, 3.4), P, [hx + d, -6, 8]);
        fan(sk, [hx + d + 14, -3], -0.25, 0.35, 3, 9, 3.2, fr ? 'accFar' : 'acc');
      }
      haunch(b.near, 0.95, 'main');
      paws(1.5);
    } else if (v === 2) {
      for (const fr of [true, false]) {
        const sk = fr ? b.far : b.near;
        const x = hx + (fr ? 9 : 2);
        const pts: Pt[] = [];
        for (let i = 0; i <= 8; i++) pts.push([x + (i % 2 ? 5 : -5) * (i && i < 8 ? 1 : 0), lerp(hy - 2, -4, i / 8)]);
        sk.line(curve(pts), fr ? 'accFar' : 'acc', 3, [x, hy / 2, 8]);
        sk.add(ell(x + 2, -3.5, 7, 3.5), fr ? 'far' : 'main', [x, -4, 7]);
      }
      paws();
    } else if (v === 3) {
      b.far.add(ell(hx + 18, -4.3, 15, 4.3), 'far', [hx + 18, -5, 12]);
      b.near.add(ell(hx + 10, -4.5, 17, 4.7), 'main', [hx + 10, -5, 12]);
      haunch(b.near, 1.15, 'main');
      paws(0.5);
    } else if (v === 4) {
      b.far.add(ell(hx + 22, -4, 7, 4.5), 'far', [hx + 22, -4, 7]);
      b.near.add(ell(hx + 4, -4.2, 8, 4.8), 'main', [hx + 4, -4, 8]);
      const sx = B.shoulder[0] + 4, sy = B.shoulder[1] + 8;
      b.near.add(capsule(sx, sy, sx + 9, sy - 9, 4.2, 3.6), 'main', [sx, sy, 6]);
    } else {
      for (const fr of [true, false]) {
        const sk = fr ? b.far : b.near;
        const d = fr ? 6 : 0;
        sk.add(tube([[hx + d, hy - 8], [hx + d - 18, B.cy - B.ry * 0.95], [hx + d - 6, -2]], 5, 2.4), fr ? 'far' : 'main', [hx, B.cy, 10]);
        sk.line(curve([[fx + d, fy - 4], [fx + d + 5, fy * 0.5], [fx + d + 3, -2]]), 'dark', 2.4, [fx, fy, 5]);
      }
    }
  },
  tail(b, B, v) {
    const sk = layer(b, -1, B.tail, 'sway', 0.14, 2.2);
    const p = B.tail, a = B.tailA;
    if (v === 0) fuzzBall(sk, p[0] - 3, p[1] - 2, 9, 'belly');
    else if (v === 1) sk.line(curve(along([p[0] + 3, p[1]], a, 20, 5.5, 12)), 'main', 4.2, [p[0], p[1], 8]);
    else if (v === 2) {
      const pts = along([p[0] + 3, p[1]], a + 0.2, 26, 1.5, 8);
      sk.add(tube(pts, 2.6, 2.2), 'main', [p[0], p[1], 6]);
      const e = pts[pts.length - 1];
      fuzzBall(sk, e[0], e[1], 6.5, 'acc');
    } else if (v === 3) {
      const pts: Pt[] = [];
      for (let i = 0; i <= 10; i++) pts.push([p[0] + 7 - i * 2.6, p[1] - i * 1.2 + (i % 2 ? -4 : 4) * (i && i < 10 ? 1 : 0)]);
      sk.line(curve(pts), 'acc', 3, [p[0] - 10, p[1], 10]);
      sk.add(circ(pts[10][0], pts[10][1], 4), 'elem', [pts[10][0], pts[10][1], 4], { glow: true });
    } else if (v === 4) sk.add(leaf(p[0] + 4, p[1], 24, 8, a + 0.5, 3), 'leaf', [p[0] - 8, p[1] - 6, 12]);
    else {
      fuzzBall(sk, p[0] - 2, p[1] - 6, 7.5, 'acc');
      fuzzBall(sk, p[0] - 3, p[1] + 4, 6.5, 'belly');
    }
  },
};

// ---------------------------------------------------------------- glider

const WINGS: Pt[][] = [
  [[0, 0], [-3, -22], [-12, -38], [-26, -37], [-41, -27], [-47, -12], [-38, -13], [-32, -4], [-22, -8], [-15, 1], [-6, 3]],
  [[0, 0], [-6, -25], [-20, -40], [-36, -37], [-42, -24], [-30, -9], [-34, 2], [-27, 14], [-12, 12], [-4, 5]],
];

function wingPts(pts: Pt[], o: Pt, rot: number, k = 1): Pt[] {
  const c = Math.cos(rot), s = Math.sin(rot);
  return pts.map(([x, y]) => [o[0] + (x * c - y * s) * k, o[1] + (x * s + y * c) * k]);
}

const glider: Fam = {
  clear: [9, 9, 9, 9, 9, 7],
  shape(v, c) {
    const [rx, ry] = [[25, 23], [21, 25], [25, 23], [30, 20], [28, 26], [25, 23]][v];
    const cx = -6, cy = -(c + ry);
    const hr = 22;
    const head = { x: cx + rx * 0.62, y: cy - ry * 0.85, r: hr };
    return centre({
      path: shell(v, cx, cy, rx, ry), ...ellBody(cx, cy, rx, ry), x0: cx - rx * 0.35, x1: cx + rx * 0.35,
      tail: [cx - rx * 0.88, cy + ry * 0.15], tailA: T + 0.35, head, headIn: false,
      crest: [head.x - hr * 0.05, head.y - hr * 0.82], back: [cx - rx * 0.3, cy - ry * 0.9], shoulder: [cx - rx * 0.2, cy - ry * 0.45],
    }, cx - rx - 12, head.x + hr);
  },
  body(b, B) {
    b.body.add(B.path, 'main', [B.cx, B.cy, Math.max(B.rx, B.ry)]);
  },
  head(b, B, v) {
    headBall(b, B, v);
  },
  crest(b, B, v) {
    const [x, y] = B.crest;
    const sk = b.crestBack;
    const r = B.head.r, hx = B.head.x, hy = B.head.y;
    if (v === 0) fan(sk, [x - 2, y + 6], -T / 2 - 0.75, -T / 2 + 0.15, 3, 17, 4.5, 'acc', { bend: -4 });
    else if (v === 1) {
      ear(sk, hx - r * 0.55, hy - r * 0.45, 26, 12, -T / 2 - 0.6, 'main', 3);
      ear(sk, hx + r * 0.35, hy - r * 0.7, 24, 11, -T / 2 + 0.25, 'main', -3);
    } else if (v === 2) {
      for (const [dx, a] of [[-5, -T / 2 - 0.6], [5, -T / 2 + 0.1]] as const) {
        sk.line(curve(along([x + dx, y + 5], a, 14, -0.5, 4)), 'dark', 2, [x, y, 6]);
        sk.add(leaf(x + dx + Math.cos(a) * 12, y + 5 + Math.sin(a) * 12, 13, 5, a - 0.3), 'acc', [x + dx, y - 14, 8]);
      }
    } else if (v === 3) {
      const pts = along([x - 2, y + 4], -T / 2 - 0.35, 30, -1.6, 8);
      sk.add(tube(pts, 4, 1.6, 3), 'acc', [x - 6, y - 14, 12]);
      sk.add(circ(pts[8][0], pts[8][1], 3.5), 'elem', [pts[8][0], pts[8][1], 4], { glow: true });
    } else if (v === 4) {
      for (const [dx, a] of [[-7, -T / 2 - 0.4], [7, -T / 2 + 0.3]] as const) sk.add(leaf(x + dx, y + 5, 12, 4.2, a, -1.5), 'belly', [x + dx, y - 3, 6]);
    } else {
      sk.line(curve([[x, y + 4], [x + 2, y - 5]]), 'leaf', 2.4, [x, y, 5]);
      sk.add(leaf(x + 2, y - 5, 20, 7, -T / 2 - 0.55, 3), 'leaf', [x - 5, y - 13, 10]);
    }
  },
  limbs(b, B, v) {
    const x = (B.x0 + B.x1) / 2;
    const y = B.under(x);
    for (const fr of [true, false]) {
      const sk = fr ? b.far : b.near;
      const xx = x + (fr ? 7 : -1);
      sk.line(curve([[xx, y - 3], [xx + 1, -3]]), fr ? 'accFar' : 'acc', 3.4, [xx, y, 4]);
      fan(sk, [xx + 1, -2.5], -0.5, 0.5, 3, 6, 2.2, fr ? 'accFar' : 'acc');
    }
    const s = B.shoulder;
    if (v === 5) {
      const pts: Pt[] = [[B.x0 - 8, B.under(B.x0) - 6], [B.cx - B.rx * 0.2, B.cy + B.ry * 0.1], [B.x1 + 6, B.under(B.x1) - 4], [B.x1 + 2, -4], [B.cx, B.cy + B.ry + 8], [B.x0 - 4, -4]];
      b.near.add(blob(pts, 0.8), 'acc', [B.cx, B.cy + 6, 20], { alpha: 0.92 });
      return;
    }
    const wl = layer(b, -1, s, 'flap', 0.22, 2.6);
    for (const fr of [true, false]) {
      const rot = fr ? -0.4 : 0.05;
      const o: Pt = [s[0] + (fr ? 6 : 0), s[1] - (fr ? 2 : 0)];
      const P: Paint = fr ? 'accFar' : 'acc';
      if (v === 0 || v === 1) {
        const pts = wingPts(WINGS[v], o, rot, fr ? 0.85 : 1);
        wl.add(blob(pts, v === 0 ? 0.55 : 1), P, [o[0] - 20, o[1] - 22, 30]);
        if (v === 0) wl.then((ctx, pal) => {
          ctx.strokeStyle = pal.lineSoft;
          ctx.lineWidth = 1.6;
          for (const i of [2, 4, 6]) {
            ctx.beginPath();
            ctx.moveTo(o[0], o[1]);
            ctx.lineTo(pts[i][0], pts[i][1]);
            ctx.stroke();
          }
        });
        else wl.then((ctx, pal) => {
          const [ex, ey] = wingPts([[-26, -26]], o, rot, fr ? 0.85 : 1)[0];
          ctx.fillStyle = pal.elem[1];
          ctx.strokeStyle = pal.line;
          ctx.lineWidth = 1.6;
          ctx.globalAlpha = 0.9;
          ctx.beginPath();
          ctx.ellipse(ex, ey, 5, 3.6, -0.6, 0, T * 2);
          ctx.fill();
          ctx.fillStyle = pal.acc[0];
          ctx.beginPath();
          ctx.ellipse(ex - 1, ey - 0.6, 2, 1.4, -0.6, 0, T * 2);
          ctx.fill();
        });
      } else if (v === 2) {
        for (let i = 0; i < 5; i++) {
          const a = -T / 2 - 0.25 - i * 0.28 + rot;
          const l = 40 - i * 4;
          wl.add(leaf(o[0], o[1], l, 6.5, a, -2), i % 2 ? farOf(P) : P, [o[0] + Math.cos(a) * l * 0.5, o[1] + Math.sin(a) * l * 0.5, l * 0.6]);
        }
      } else if (v === 3) {
        for (const [a, l] of [[-T / 2 - 0.55, 40], [-T / 2 - 1.15, 34]]) {
          wl.add(leaf(o[0], o[1], l, 13, a + rot, 4), fr ? 'leaf' : 'leaf', [o[0] - 14, o[1] - 20, 22], { alpha: fr ? 0.85 : 1 });
          wl.then((ctx, pal) => {
            ctx.strokeStyle = pal.leaf[2];
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.moveTo(o[0], o[1]);
            ctx.lineTo(o[0] + Math.cos(a + rot) * l * 0.9, o[1] + Math.sin(a + rot) * l * 0.9);
            ctx.stroke();
          });
        }
      } else {
        for (const [a, l] of [[-T / 2 - 0.85, 46], [-T / 2 - 1.3, 40]]) {
          wl.add(ell(o[0] + Math.cos(a + rot) * l * 0.5, o[1] + Math.sin(a + rot) * l * 0.5, l * 0.5, 7, a + rot), 'jelly', [o[0] - 14, o[1] - 20, 24], { alpha: 0.6 });
        }
      }
    }
  },
  tail(b, B, v) {
    const sk = layer(b, -1, B.tail, 'sway', 0.13, 1.9);
    const p = B.tail, a = B.tailA;
    if (v === 0) fan(sk, [p[0] + 4, p[1]], a - 0.45, a + 0.55, 5, 24, 6, 'acc', { bend: 2 });
    else if (v === 1) {
      const pts = along([p[0] + 3, p[1]], a - 0.2, 34, 1.4, 10, 0.2);
      sk.line(curve(pts), 'acc', 2.6, [p[0], p[1], 10]);
      const e = pts[pts.length - 1];
      sk.add(star(e[0], e[1], 7, 4, 0.45, 0.3), 'elem', [e[0], e[1], 6], { glow: true });
    } else if (v === 2) {
      sk.add(leaf(p[0] + 4, p[1], 32, 5.5, a - 0.25, 3), 'acc', [p[0] - 10, p[1], 14]);
      sk.add(leaf(p[0] + 4, p[1], 30, 5.5, a + 0.35, -3), 'acc', [p[0] - 10, p[1] - 6, 14]);
    } else if (v === 3) sk.add(fuzz(p[0] - 9, p[1] - 4, 13, 8, 8, 0.18, 0.4), 'main', [p[0] - 9, p[1] - 4, 12]);
    else if (v === 4) sk.add(tube(along([p[0] + 3, p[1]], a, 34, 2.8, 12, 0.3), 3.5, 2.2), 'acc', [p[0] - 8, p[1] - 6, 12]);
    else fan(sk, [p[0] + 4, p[1]], a - 0.2, a + 0.5, 3, 15, 5, 'main', { bend: 2 });
  },
};

// ---------------------------------------------------------------- swimmer

function teardrop(cx: number, cy: number, rx: number, ry: number, v: number): Path2D {
  if (v === 4) return fuzz(cx, cy, rx, ry, 11, 0.06);
  if (v === 5) return fuzz(cx, cy, rx, ry, 13, 0.06, 0.1);
  return blob([
    [cx + rx, cy + ry * 0.1], [cx + rx * 0.72, cy - ry * 0.85], [cx, cy - ry], [cx - rx * 0.62, cy - ry * 0.6],
    [cx - rx, cy - ry * 0.12], [cx - rx, cy + ry * 0.12], [cx - rx * 0.6, cy + ry * 0.65], [cx, cy + ry], [cx + rx * 0.72, cy + ry * 0.88],
  ]);
}

const swimmer: Fam = {
  clear: [1, 2, 7, 1, 5, 2],
  shape(v, c) {
    const [rx, ry] = [[36, 25], [40, 20], [37, 23], [46, 19], [32, 28], [36, 25]][v];
    const cx = 0, cy = -(c + ry);
    const head = { x: cx + rx * 0.5, y: cy - ry * 0.12, r: Math.min(ry * 1.02, 25) };
    return centre({
      path: teardrop(cx, cy, rx, ry, v), ...ellBody(cx, cy, rx, ry), x0: cx - rx * 0.5, x1: cx + rx * 0.5,
      tail: [cx - rx * 0.9, cy - ry * 0.05], tailA: T + 0.12, head, headIn: true,
      crest: [head.x - 2, cy - ry * 0.92], back: [cx - rx * 0.2, cy - ry * 0.95], shoulder: [cx + rx * 0.05, cy + ry * 0.3],
    }, cx - rx - 22, cx + rx);
  },
  body(b, B, v) {
    b.body.add(B.path, 'main', [B.cx + B.rx * 0.2, B.cy, Math.max(B.rx, B.ry) * 0.9]);
    if (v === 2) b.body.then((ctx, pal) => {
      ctx.save();
      ctx.clip(B.path);
      ctx.strokeStyle = pal.lineSoft;
      ctx.lineWidth = 1.3;
      for (let row = 0; row < 3; row++) for (let i = 0; i < 6; i++) {
        const x = B.cx - B.rx * 0.65 + i * 8 + (row % 2) * 4, y = B.cy - B.ry * 0.55 + row * 7;
        ctx.beginPath();
        ctx.arc(x, y, 4, 0.1, T - 0.1);
        ctx.stroke();
      }
      ctx.restore();
    });
  },
  head(b, B, v) {
    faceOnBody(b, B, v, { turn: 0.2, gap: 0.36 });
  },
  crest(b, B, v) {
    const [bx, by] = B.back;
    const { x: hx, y: hy, r } = B.head;
    if (v === 0) b.behind.add(leaf(bx, by + 6, 26, 10, -T / 2 - 0.75, 5), 'acc', [bx - 6, by - 8, 14]);
    else if (v === 1) {
      for (const [i, a] of [[0, T * 1.22], [1, T * 1.36], [2, T * 1.5]] as const) {
        const ox = hx - r * 0.55 + i * 2, oy = hy - r * 0.35 - i * 4;
        b.behind.add(leaf(ox, oy, 18, 4.5, a, 2), 'acc', [ox - 4, oy - 8, 10]);
        b.behind.then((ctx, pal) => {
          ctx.fillStyle = pal.acc[0];
          for (let k = 3; k < 7; k++) {
            ctx.beginPath();
            ctx.arc(ox + Math.cos(a) * k * 2.6 + Math.cos(a + 1.3) * 3.4, oy + Math.sin(a) * k * 2.6 + Math.sin(a + 1.3) * 3.4, 1.6, 0, T * 2);
            ctx.fill();
          }
        });
      }
    } else if (v === 2) {
      const pts: Pt[] = [[hx + 2, hy - r * 0.85], [hx + 10, hy - r * 1.55], [hx + 22, hy - r * 1.35], [hx + 24, hy - r * 0.85]];
      b.crestFront.line(curve(pts), 'dark', 2.4, [hx, hy, 8]);
      bulb(b.crestFront, pts[3][0], pts[3][1] + 4, 5);
    } else if (v === 3) {
      for (let i = 0; i < 4; i++) {
        const x = bx - 14 + i * 9;
        b.behind.add(leaf(x, B.cy - B.ry * 0.75, 11 - Math.abs(i - 1.5) * 1.5, 4, -T / 2 - 0.5), 'acc', [x, B.cy - B.ry, 6]);
      }
    } else if (v === 4) {
      const pts: Pt[] = [[bx - 16, by + 6], [bx - 12, by - 16], [bx + 2, by - 24], [bx + 14, by - 12], [bx + 14, by + 6]];
      b.behind.add(blob(pts, 0.9), 'acc', [bx, by - 10, 16], { alpha: 0.92 });
      b.behind.then((ctx, pal) => {
        ctx.strokeStyle = pal.lineSoft;
        ctx.lineWidth = 1.4;
        for (const dx of [-8, -1, 6]) {
          ctx.beginPath();
          ctx.moveTo(bx + dx, by + 4);
          ctx.lineTo(bx + dx * 0.6, by - 18);
          ctx.stroke();
        }
      });
    } else {
      const hp = leaf(hx + r * 0.45, hy - r * 0.6, 26, 3.6, -T / 2 + 0.6);
      b.crestFront.add(hp, 'belly', [hx + r, hy - r, 10]);
    }
  },
  limbs(b, B, v) {
    const s = B.shoulder;
    const x0 = B.x0, x1 = B.x1;
    if (v === 0) {
      b.far.add(leaf(s[0] + 8, s[1] - 2, 16, 6, T * 0.75), 'accFar', [s[0], s[1] + 6, 10]);
      b.near.add(leaf(s[0], s[1], 20, 8, T * 0.78, 2), 'acc', [s[0] - 6, s[1] + 6, 12]);
    } else if (v === 1) {
      b.far.add(tube([[s[0] + 10, s[1] - 4], [s[0] + 16, -6], [s[0] + 22, -3]], 5, 5.5), 'far', [s[0] + 12, -8, 8]);
      b.near.add(tube([[s[0], s[1] - 4], [s[0] + 6, -6], [s[0] + 13, -3]], 6, 6.5), 'main', [s[0] + 4, -8, 9]);
      b.near.add(tube([[x0, B.under(x0) - 3], [x0 - 10, -4], [x0 - 16, -3]], 4.5, 5.5), 'main', [x0 - 6, -5, 8]);
    } else if (v === 2 || v === 4) {
      for (const x of [x0, x1]) for (const fr of [true, false]) {
        const sk = fr ? b.far : b.near;
        const xx = x + (fr ? 6 : 0);
        const y = B.under(xx);
        sk.add(capsule(xx, y - 3, xx + 2, -3, 3.8, 3.2), fr ? 'far' : 'main', [xx, -5, 5]);
        if (v === 2) fan(sk, [xx + 2, -3], -0.6, 0.6, 3, 5, 1.8, fr ? 'far' : 'main');
        else sk.add(blob([[xx - 2, -4], [xx + 9, -5], [xx + 10, -0.8], [xx - 1, -0.6]], 0.6), fr ? 'accFar' : 'acc', [xx + 4, -3, 6]);
      }
    } else if (v === 3) {
      b.far.add(tube(along([s[0] + 8, s[1] - 2], T * 0.72, 28, 0.6, 8, 0.25), 3.2, 1.4), 'accFar', [s[0], s[1] + 8, 12], { alpha: 0.9 });
      b.near.add(tube(along(s, T * 0.75, 32, 0.6, 8, 0.25), 4, 1.6), 'acc', [s[0] - 8, s[1] + 8, 14], { alpha: 0.9 });
    } else {
      const pts: Pt[] = [];
      for (let i = 0; i <= 8; i++) {
        const x = lerp(x0 - 12, x1 + 8, i / 8);
        pts.push([x, B.under(x) - 6]);
      }
      for (let i = 8; i >= 0; i--) {
        const x = lerp(x0 - 12, x1 + 8, i / 8);
        pts.push([x - 3, -2 - (i % 2) * 3]);
      }
      b.near.add(blob(pts, 0.8), 'acc', [B.cx, -8, 24], { alpha: 0.92 });
    }
  },
  tail(b, B, v) {
    const p = B.tail, a = B.tailA;
    const sk = layer(b, -1, p, 'sway', 0.2, 2.4);
    const stem = along([p[0] + 6, p[1]], a, 14, 0, 4);
    const e = stem[stem.length - 1];
    sk.add(tube(stem, 9, 5), 'main', [p[0], p[1], 9]);
    if (v === 0) {
      sk.add(leaf(e[0] + 2, e[1], 22, 8, a - 0.62, -3), 'acc', [e[0] - 8, e[1] - 8, 12]);
      sk.add(leaf(e[0] + 2, e[1], 22, 8, a + 0.62, 3), 'acc', [e[0] - 8, e[1] + 8, 12]);
    } else if (v === 1) sk.add(ell(e[0] - 9, e[1], 12, 10), 'acc', [e[0] - 9, e[1], 12]);
    else if (v === 2) {
      sk.add(leaf(e[0] + 2, e[1], 18, 9, a - 0.95, -4), 'main', [e[0] - 6, e[1] - 8, 10]);
      sk.add(leaf(e[0] + 2, e[1], 18, 9, a + 0.95, 4), 'main', [e[0] - 6, e[1] + 8, 10]);
    } else if (v === 3) sk.add(tube(along([e[0] + 2, e[1]], a, 34, -0.4, 10, 0.35), 8, 1.5), 'acc', [e[0] - 10, e[1], 14], { alpha: 0.9 });
    else if (v === 4) sk.add(blob([[e[0] + 3, e[1]], [e[0] - 10, e[1] - 14], [e[0] - 18, e[1] - 18], [e[0] - 12, e[1] - 6], [e[0] - 12, e[1] + 6], [e[0] - 18, e[1] + 18], [e[0] - 10, e[1] + 14]], 0.8), 'acc', [e[0] - 10, e[1], 14]);
    else {
      fan(sk, [e[0] + 3, e[1]], a - 0.8, a + 0.8, 5, 20, 5.5, 'acc', { alpha: 0.92 });
    }
  },
};

// ---------------------------------------------------------------- burrower

const SNOUTS = ['long', 'button', 'star', 'long', 'pig', 'button'] as const;

const burrower: Fam = {
  clear: [6, 6, 5, 8, 6, 5],
  shape(v, c) {
    const [rx, ry] = [[30, 27], [26, 26], [31, 26], [36, 23], [32, 30], [30, 27]][v];
    const cx = -8, cy = -(c + ry);
    const hr = 22;
    const head = { x: cx + rx * 0.7, y: cy + ry * 0.05, r: hr };
    const pts: Pt[] = [];
    for (let i = 0; i < 14; i++) {
      const t = (i / 14) * T * 2;
      const kx = Math.cos(t) < 0 ? 1.06 : 0.88;
      const ky = Math.sin(t) < 0 ? 1 : 0.94;
      pts.push([cx + Math.cos(t) * rx * kx, cy + Math.sin(t) * ry * ky]);
    }
    const path = v === 5 ? fuzz(cx, cy, rx, ry, 12, 0.08) : blob(pts);
    return centre({
      path, ...ellBody(cx, cy, rx, ry), x0: cx - rx * 0.55, x1: cx + rx * 0.5,
      tail: [cx - rx * 0.98, cy + ry * 0.35], tailA: T + 0.05, head, headIn: false,
      crest: [head.x - hr * 0.2, head.y - hr * 0.8], back: [cx - rx * 0.1, cy - ry], shoulder: [cx + rx * 0.45, cy + ry * 0.25],
    }, cx - rx - 8, head.x + hr * 1.5);
  },
  body(b, B) {
    b.body.add(B.path, 'main', [B.cx, B.cy, Math.max(B.rx, B.ry)]);
  },
  head(b, B, v) {
    const kind = SNOUTS[v];
    headBall(b, B, v, (sk, x, y, r) => {
      if (kind === 'long') sk.add(ell(x + r * 0.9, y + r * 0.3, r * 0.6, r * 0.34, 0.12), 'main', [x + r * 0.9, y + r * 0.2, r * 0.5]);
      else if (kind === 'pig') sk.add(ell(x + r * 0.95, y + r * 0.28, r * 0.32, r * 0.36), 'main', [x + r * 0.9, y + r * 0.2, r * 0.4]);
      else sk.add(ell(x + r * 0.82, y + r * 0.3, r * 0.42, r * 0.3), 'main', [x + r * 0.8, y + r * 0.2, r * 0.4]);
      sk.then((ctx, pal) => {
        if (kind === 'star') {
          ctx.fillStyle = '#ff9fb4';
          ctx.strokeStyle = pal.line;
          ctx.lineWidth = 1.4;
          const sp = star(x + r * 1.25, y + r * 0.22, r * 0.36, 7, 0.45, 0);
          ctx.fill(sp);
          ctx.stroke(sp);
        } else {
          const nx = x + r * (kind === 'long' ? 1.45 : kind === 'pig' ? 1.22 : 1.18), ny = y + r * (kind === 'long' ? 0.34 : 0.22);
          ctx.fillStyle = kind === 'pig' ? '#ff9fb4' : pal.eye;
          ctx.beginPath();
          ctx.ellipse(nx, ny, r * (kind === 'pig' ? 0.1 : 0.16), r * (kind === 'pig' ? 0.28 : 0.13), 0, 0, T * 2);
          ctx.fill();
          if (kind === 'pig') {
            ctx.fillStyle = pal.eye;
            ctx.fillRect(nx - 0.8, ny - r * 0.14, 1.6, r * 0.08);
            ctx.fillRect(nx - 0.8, ny + r * 0.06, 1.6, r * 0.08);
          } else {
            ctx.fillStyle = 'rgba(255,255,255,0.7)';
            ctx.beginPath();
            ctx.arc(nx - r * 0.05, ny - r * 0.05, r * 0.05, 0, T * 2);
            ctx.fill();
          }
        }
      });
    }, { turn: 0.08, dy: -0.12, mouthDy: 0.52, scale: 0.92 });
  },
  crest(b, B, v) {
    const [x, y] = B.crest;
    const { x: hx, y: hy, r } = B.head;
    if (v === 0) {
      for (const [ex, ey, er] of [[hx - r * 0.7, hy - r * 0.55, 7.5], [hx + r * 0.05, hy - r * 0.9, 6.5]]) {
        b.crestBack.add(circ(ex, ey, er), 'main', [ex, ey, er]);
        b.crestBack.then((ctx) => {
          ctx.fillStyle = 'hsla(345,80%,80%,0.85)';
          ctx.beginPath();
          ctx.arc(ex + 1, ey + 1, er * 0.55, 0, T * 2);
          ctx.fill();
        });
      }
    } else if (v === 1) fan(b.crestBack, [x, y + 5], -T / 2 - 0.9, -T / 2 + 0.2, 4, 13, 4, 'acc', { bend: -3 });
    else if (v === 2) b.crestFront.add(leaf(hx + r * 0.95, hy - r * 0.05, 16, 5, -T / 2 + 0.35, -3), 'belly', [hx + r, hy - r * 0.5, 8]);
    else if (v === 3) {
      const p = new Path2D();
      p.ellipse(hx - r * 0.05, hy - r * 0.35, r * 0.95, r * 0.72, -0.15, T * 1.03, T * 1.97);
      p.closePath();
      b.crestFront.add(p, 'acc', [hx - r * 0.3, hy - r, r]);
      b.crestFront.then((ctx, pal) => {
        ctx.fillStyle = pal.acc[0];
        for (const k of [-0.5, 0, 0.5]) {
          ctx.beginPath();
          ctx.arc(hx - r * 0.05 + k * r * 0.8, hy - r * 0.55 - (1 - Math.abs(k)) * r * 0.32, 1.8, 0, T * 2);
          ctx.fill();
        }
      });
    } else if (v === 4) {
      for (let i = 0; i < 8; i++) {
        const t = T * 1.05 + (i / 7) * T * 0.62;
        const px = B.cx + Math.cos(t) * B.rx * 0.88, py = B.cy + Math.sin(t) * B.ry * 0.88;
        b.behind.add(leaf(px, py, 15, 3.6, t - 0.5), i % 2 ? 'accFar' : 'acc', [px, py, 8]);
      }
    } else {
      b.crestFront.add(capsule(hx - r * 0.7, hy - r * 0.62, hx + r * 0.55, hy - r * 0.8, 2.8, 2.8), 'dark', [hx, hy - r, r]);
      bulb(b.crestFront, hx + r * 0.1, hy - r * 0.95, 6.5);
    }
  },
  limbs(b, B, v) {
    const s = B.shoulder;
    const bx = B.x0;
    for (const fr of [true, false]) {
      const sk = fr ? b.far : b.near;
      const d = fr ? 7 : 0;
      sk.add(ell(bx + d + 3, -3.6, 8, 3.8), fr ? 'far' : 'main', [bx + d, -4, 6]);
    }
    if (v === 2) {
      for (const fr of [true, false]) {
        const sk = fr ? b.far : b.near;
        const x = B.x1 + (fr ? 6 : 0);
        sk.add(capsule(x, B.under(x) - 4, x + 3, -3.5, 4.5, 4), fr ? 'far' : 'main', [x, -6, 5]);
      }
      return;
    }
    for (const fr of [true, false]) {
      const sk = fr ? b.far : b.near;
      const ox = s[0] + (fr ? 8 : 0);
      const oy = s[1] - (fr ? 3 : 0);
      const hx = ox + 11, hy = -5;
      const P: Paint = fr ? 'far' : 'main';
      sk.add(tube([[ox, oy], [ox + 7, oy + 6], [hx, hy]], 7, 5.5), P, [ox, oy, 9]);
      if (v === 0 || v === 3) {
        const l = v === 3 ? 12 : 8;
        for (let i = 0; i < 3; i++) sk.add(leaf(hx + 2, hy + 1 - i * 2.5, l, 2.4, -0.1 + i * 0.32 + (v === 3 ? 0.5 : 0), v === 3 ? 3 : 1), fr ? 'belly' : 'white', [hx + 4, hy, 5]);
        sk.add(circ(hx, hy, 5.5), P, [hx, hy, 5.5]);
      } else if (v === 1) sk.add(ell(hx + 3, hy - 1, 8, 6, 0.6), fr ? 'far' : 'belly', [hx + 3, hy - 1, 8]);
      else if (v === 4) sk.add(blob([[hx - 3, hy - 5], [hx + 8, hy - 7], [hx + 14, hy + 1], [hx + 5, hy + 4], [hx - 3, hy + 3]], 0.7), fr ? 'accFar' : 'acc', [hx + 4, hy, 8]);
      else sk.add(ell(hx + 2, hy - 1, 7.5, 6.2), fr ? 'accFar' : 'acc', [hx + 2, hy - 1, 7]);
    }
  },
  tail(b, B, v) {
    const p = B.tail, a = B.tailA;
    const sk = layer(b, -1, p, 'sway', 0.12, 1.8);
    if (v === 0) sk.add(tube(along([p[0] + 4, p[1]], a, 10, 0.3, 4), 6, 4.5), 'main', [p[0], p[1], 6]);
    else if (v === 1) sk.add(tube(along([p[0] + 3, p[1]], a + 0.1, 30, 1.4, 10), 3.2, 1.1), 'belly', [p[0], p[1], 8]);
    else if (v === 2) {
      const pts = along([p[0] + 4, p[1]], a, 20, 0.5, 6);
      sk.add(tube(pts, 7, 3.5), 'acc', [p[0] - 6, p[1], 9]);
      sk.then((ctx, pal) => {
        ctx.strokeStyle = pal.lineSoft;
        ctx.lineWidth = 1.5;
        for (let i = 2; i < 6; i++) {
          ctx.beginPath();
          ctx.arc(pts[i][0], pts[i][1], 6 - i * 0.6, -T / 2, T / 2);
          ctx.stroke();
        }
      });
    } else if (v === 3) sk.add(fuzz(p[0] - 8, p[1] - 3, 12, 8, 8, 0.2, 0.3), 'acc', [p[0] - 8, p[1] - 3, 11]);
    else if (v === 4) {
      const pts = along([p[0] + 3, p[1]], a, 18, 0.4, 6);
      sk.add(tube(pts, 4, 3), 'main', [p[0], p[1], 6]);
      const e = pts[pts.length - 1];
      sk.add(star(e[0] - 3, e[1], 9, 6, 0.6), 'acc', [e[0] - 3, e[1], 8]);
    } else sk.line(curve(along([p[0] + 3, p[1]], a, 22, 4.5, 12)), 'main', 4.6, [p[0], p[1], 8]);
  },
};

// ---------------------------------------------------------------- stalker

const stalker: Fam = {
  clear: [24, 28, 16, 34, 20, 26],
  shape(v, c) {
    const [rx, ry] = [[27, 18], [27, 14], [28, 16], [33, 14], [25, 19], [27, 17]][v];
    const cx = -8, cy = -(c + ry);
    const hr = 21;
    const head = { x: cx + rx + 6, y: cy - ry - 11, r: hr };
    const path = new Path2D();
    path.addPath(shell(v, cx, cy, rx, ry));
    path.addPath(capsule(cx + rx * 0.55, cy - ry * 0.1, head.x - 3, head.y + 6, ry * 0.75, hr * 0.55));
    return centre({
      path, ...ellBody(cx, cy, rx, ry), x0: cx - rx * 0.62, x1: cx + rx * 0.55,
      tail: [cx - rx * 0.92, cy - ry * 0.2], tailA: T + 0.55, head, headIn: false,
      crest: [head.x - hr * 0.1, head.y - hr * 0.8], back: [cx, cy - ry], shoulder: [cx + rx * 0.45, cy - ry * 0.4],
    }, cx - rx - 16, head.x + hr * 1.3);
  },
  body(b, B, v) {
    b.body.add(B.path, 'main', [B.cx, B.cy, B.rx]);
    if (v === 5) b.near.add(fuzz(B.cx + B.rx * 0.75, B.cy - B.ry * 0.25, B.ry * 0.95, B.ry * 1.05, 9, 0.18, 0.3), 'belly', [B.cx + B.rx * 0.7, B.cy - B.ry * 0.4, B.ry]);
  },
  head(b, B, v) {
    headBall(b, B, v, (sk, x, y, r) => {
      sk.add(ell(x + r * 0.55, y + r * 0.42, r * 0.5, r * 0.34), 'belly', [x + r * 0.5, y + r * 0.3, r * 0.45]);
      sk.then((ctx, pal) => {
        ctx.fillStyle = pal.eye;
        ctx.beginPath();
        ctx.ellipse(x + r * 0.92, y + r * 0.26, r * 0.13, r * 0.09, 0, 0, T * 2);
        ctx.fill();
      });
    }, { turn: 0.15, dy: -0.12, mouthDy: 0.55 });
  },
  crest(b, B, v) {
    const { x: hx, y: hy, r } = B.head;
    const sk = b.crestBack;
    const L: Pt = [hx - r * 0.55, hy - r * 0.55], R: Pt = [hx + r * 0.25, hy - r * 0.82];
    if (v === 0) {
      ear(sk, L[0], L[1], 18, 8, -T / 2 - 0.45, 'main');
      ear(sk, R[0], R[1], 17, 7.5, -T / 2 + 0.2, 'main');
    } else if (v === 1) {
      ear(sk, L[0], L[1], 27, 9, -T / 2 - 0.35, 'main', 2);
      ear(sk, R[0], R[1], 25, 8.5, -T / 2 + 0.22, 'main', -2);
    } else if (v === 2) {
      for (const [p, a] of [[L, -T / 2 - 0.4], [R, -T / 2 + 0.2]] as const) {
        ear(sk, p[0], p[1], 20, 8, a, 'main');
        sk.line(curve([[p[0] + Math.cos(a) * 18, p[1] + Math.sin(a) * 18], [p[0] + Math.cos(a) * 26, p[1] + Math.sin(a) * 26 + 2]]), 'dark', 2.4, [p[0], p[1] - 20, 4]);
      }
    } else if (v === 3) {
      for (const [p, s] of [[L, -1], [R, 1]] as const) {
        const a = -T / 2 + s * 0.35;
        const tip: Pt = [p[0] + Math.cos(a) * 22, p[1] + Math.sin(a) * 22];
        sk.line(curve([p, [p[0] + Math.cos(a) * 11, p[1] + Math.sin(a) * 11], tip]), 'belly', 3.4, [p[0], p[1] - 10, 10]);
        const m: Pt = [p[0] + Math.cos(a) * 12, p[1] + Math.sin(a) * 12];
        sk.line(curve([m, [m[0] + s * 8, m[1] - 5]]), 'belly', 3, [m[0], m[1], 6]);
        sk.line(curve([[tip[0] - s * 2, tip[1] + 4], [tip[0] - s * 8, tip[1] - 3]]), 'belly', 2.6, [tip[0], tip[1], 5]);
      }
    } else if (v === 4) {
      for (const [p, s] of [[L, -1], [R, 1]] as const) {
        const pts = along(p, -T / 2 + s * 0.1 - 0.5, 20, -1.6, 6);
        sk.add(tube(pts, 4, 1.4), 'belly', [p[0], p[1] - 8, 10]);
      }
    } else {
      for (let i = 0; i < 5; i++) {
        const t = -T / 2 - 0.9 + i * 0.32;
        const px = hx - r * 0.2 + Math.cos(t) * r * 0.85, py = hy + Math.sin(t) * r * 0.85;
        b.behind.add(leaf(px, py, 14 - i, 5, t - 0.5, 2), 'acc', [px, py, 8]);
      }
      ear(sk, R[0], R[1], 15, 7, -T / 2 + 0.2, 'main');
    }
  },
  limbs(b, B, v) {
    const xs = [lerp(B.x0, B.x1, 0.08), lerp(B.x0, B.x1, 0.95)];
    xs.forEach((x0, li) => {
      for (const fr of [true, false]) {
        const sk = fr ? b.far : b.near;
        const x = x0 + (fr ? 6 : 0);
        const y = B.under(x) - 4;
        const P: Paint = fr ? 'far' : 'main';
        const hind = li === 0;
        if (v === 0) {
          sk.add(tube([[x, y], [x + 1, y * 0.5], [x + 2, -3.5]], 6, 4.2), P, [x, y, 7]);
          sk.add(ell(x + 3.5, -3.5, 5.6, 3.6), P, [x + 3, -4, 5]);
        } else if (v === 1) {
          sk.add(tube([[x, y], [x + (hind ? -3 : 2), y * 0.45], [x + 1, -3]], 4.6, 2.6), P, [x, y, 6]);
          sk.add(ell(x + 1.5, -2.6, 3.4, 2.8), 'dark', [x + 1, -3, 3]);
        } else if (v === 2) {
          sk.add(tube([[x, y], [x + 7, y * 0.4 - 2], [x + 4, -2.5]], 5.4, 3.6), P, [x, y, 7]);
          fan(sk, [x + 4, -2.5], -0.5, 0.6, 3, 6, 1.8, P);
        } else if (v === 3) {
          sk.add(tube([[x, y], [x + (hind ? -2 : 2), y * 0.5], [x, -3]], 3.8, 2.4), P, [x, y, 5]);
          sk.add(ell(x + 1.5, -2.8, 4, 2.8), fr ? 'accFar' : 'acc', [x + 1, -3, 4]);
        } else if (v === 4) {
          sk.add(tube([[x, y], [x + 1, y * 0.5], [x + 1.5, -5]], 7, 6), P, [x, y, 8]);
          sk.add(fuzz(x + 3, -4.6, 7, 4.8, 7, 0.14), fr ? 'far' : 'belly', [x + 3, -5, 7]);
        } else {
          const pts: Pt[] = hind ? [[x, y], [x + 7, y * 0.55], [x - 2, -9], [x + 2, -3]] : [[x, y], [x + 1, y * 0.5], [x + 2, -3]];
          sk.add(tube(pts, 6, 3.4), P, [x, y, 7]);
          fan(sk, [x + 3, -3], -0.3, 0.5, 3, 6, 2, fr ? 'far' : 'belly');
        }
      }
    });
  },
  tail(b, B, v) {
    const p = B.tail, a = B.tailA;
    const sk = layer(b, -1, p, 'sway', 0.14, 1.5);
    if (v === 0) {
      const pts = along([p[0] + 4, p[1]], a, 34, 1.5, 10);
      sk.add(tube(pts, 4.5, 2.6), 'main', [p[0] - 8, p[1] - 10, 12]);
      const e = pts[pts.length - 1];
      sk.add(fuzz(e[0], e[1], 6.5, 6.5, 7, 0.2), 'acc', [e[0], e[1], 6]);
    } else if (v === 1) {
      const pts = along([p[0] + 4, p[1]], a - 0.1, 32, 1.1, 10);
      const tp = tube(pts, 6, 4, 6);
      sk.add(tp, 'main', [p[0] - 10, p[1] - 10, 16]);
      const e = pts[pts.length - 1];
      sk.then((ctx, pal) => {
        ctx.save();
        ctx.clip(tp);
        ctx.fillStyle = pal.belly[1];
        ctx.beginPath();
        ctx.arc(e[0], e[1], 9, 0, T * 2);
        ctx.fill();
        ctx.restore();
      });
    } else if (v === 2) sk.add(tube(along([p[0] + 4, p[1]], a - 0.5, 40, 1.4, 12), 7, 1), 'main', [p[0] - 10, p[1], 14]);
    else if (v === 3) {
      const pts = along([p[0] + 4, p[1]], a - 0.1, 38, 2.2, 12);
      const tp = tube(pts, 4.5, 3);
      sk.add(tp, 'main', [p[0] - 10, p[1] - 10, 14]);
      sk.then((ctx, pal) => {
        ctx.save();
        ctx.clip(tp);
        ctx.fillStyle = pal.acc[1];
        for (let i = 3; i < pts.length; i += 2) {
          ctx.beginPath();
          ctx.arc(pts[i][0], pts[i][1], 3, 0, T * 2);
          ctx.fill();
        }
        ctx.restore();
      });
    } else if (v === 4) {
      for (const d of [-0.35, 0.25]) {
        const pts = along([p[0] + 4, p[1]], a + d, 30, 1.2 + d, 8);
        sk.add(tube(pts, 4, 2.8), d < 0 ? 'far' : 'main', [p[0] - 8, p[1] - 8, 12]);
        const e = pts[pts.length - 1];
        sk.add(circ(e[0], e[1], 4.5), 'acc', [e[0], e[1], 4]);
      }
    } else {
      const pts = along([p[0] + 4, p[1]], a, 28, 1.0, 8);
      sk.add(tube(pts, 4.5, 3), 'main', [p[0] - 8, p[1] - 8, 12]);
      const e = pts[pts.length - 1];
      const fl = blob([[e[0] + 4, e[1] + 3], [e[0] - 6, e[1] + 2], [e[0] - 8, e[1] - 8], [e[0] - 4, e[1] - 18], [e[0] + 1, e[1] - 9], [e[0] + 4, e[1] - 14], [e[0] + 7, e[1] - 4]], 0.9);
      sk.add(fl, 'elem', [e[0], e[1] - 6, 9], { glow: true });
    }
  },
};

// ---------------------------------------------------------------- bloomer

const bloomer: Fam = {
  clear: [4, 4, 10, 3, 14, 6],
  shape(v, c) {
    const [rx, ry] = [[28, 26], [23, 31], [28, 27], [33, 24], [31, 26], [29, 27]][v];
    const cx = 0, cy = -(c + ry);
    let path: Path2D;
    if (v === 5) path = fuzz(cx, cy, rx, ry, 12, 0.07);
    else {
      const pts: Pt[] = [];
      for (let i = 0; i < 16; i++) {
        const t = (i / 16) * T * 2 - T / 2;
        const up = Math.sin(t) < 0 ? -Math.sin(t) : 0;
        const k = 1 - 0.18 * up ** 3;
        pts.push([cx + Math.cos(t) * rx * k, cy + Math.sin(t) * ry]);
      }
      pts[0] = [cx - 1, cy - ry * 1.18];
      path = blob(pts);
    }
    const head = { x: cx + rx * 0.08, y: cy + ry * 0.12, r: Math.min(rx, ry) * 0.86 };
    return centre({
      path, ...ellBody(cx, cy, rx, ry), x0: cx - rx * 0.5, x1: cx + rx * 0.5,
      tail: [cx - rx * 0.9, cy + ry * 0.3], tailA: T + 0.4, head, headIn: true,
      crest: [cx - 1, cy - ry * 1.05], back: [cx, cy - ry], shoulder: [cx + rx * 0.6, cy + ry * 0.3],
    }, cx - rx - 10, cx + rx + 6);
  },
  body(b, B, v) {
    b.body.add(B.path, 'main', [B.cx, B.cy, Math.max(B.rx, B.ry)]);
    if (v === 2) b.body.then((ctx, pal) => {
      ctx.save();
      ctx.clip(B.path);
      ctx.strokeStyle = pal.lineSoft;
      ctx.lineWidth = 1.5;
      for (let row = 0; row < 4; row++) for (let i = -3; i <= 3; i++) {
        ctx.beginPath();
        ctx.arc(B.cx + i * 9 + (row % 2) * 4.5, B.cy - B.ry * 0.85 + row * 8, 5, 0.15, T - 0.15);
        ctx.stroke();
      }
      ctx.restore();
    });
  },
  head(b, B, v) {
    faceOnBody(b, B, v, { turn: 0.16, gap: 0.38 });
  },
  crest(b, B, v) {
    const [x, y] = B.crest;
    const sk = b.behind;
    if (v === 5) {
      const p = new Path2D();
      p.ellipse(x, y + 8, B.rx * 0.95, B.ry * 0.62, 0, T * 1.02, T * 1.98);
      p.quadraticCurveTo(x, y + 14, x - B.rx * 0.95, y + 6);
      p.closePath();
      b.crestFront.add(p, 'acc', [x, y - 4, B.rx * 0.8]);
      b.crestFront.then((ctx) => {
        ctx.save();
        ctx.clip(p);
        ctx.fillStyle = 'rgba(255,255,255,0.9)';
        for (const [dx, dy, r] of [[-12, -2, 4.5], [4, -8, 3.6], [14, 0, 3], [-2, 3, 2.6]]) {
          ctx.beginPath();
          ctx.arc(x + dx, y + dy, r, 0, T * 2);
          ctx.fill();
        }
        ctx.restore();
      });
      return;
    }
    const top: Pt = [x + 2, y - 14];
    sk.line(curve([[x, y + 8], [x - 1, y - 2], top]), 'leaf', 3.2, [x, y, 8]);
    if (v === 0) {
      sk.add(leaf(x, y + 2, 13, 5, -T / 2 - 1.1, 2), 'leaf', [x - 6, y, 7]);
      flower(sk, top[0], top[1] - 4, 15, 8, 'white', 'acc', 0.2);
    } else if (v === 1) {
      sk.add(leaf(x, y + 2, 13, 5, -T / 2 + 1.0, -2), 'leaf', [x + 6, y, 7]);
      const t = top;
      sk.add(blob([[t[0] - 9, t[1] - 2], [t[0] - 9, t[1] - 14], [t[0] - 4, t[1] - 9], [t[0], t[1] - 17], [t[0] + 4, t[1] - 9], [t[0] + 9, t[1] - 14], [t[0] + 9, t[1] - 2], [t[0], t[1] + 4]], 0.7), 'acc', [t[0], t[1] - 8, 11]);
    } else if (v === 2) {
      sk.add(leaf(top[0], top[1] + 2, 20, 8, -T / 2 - 0.75, 3), 'leaf', [top[0] - 8, top[1] - 6, 11]);
      sk.add(leaf(top[0], top[1] + 2, 18, 7.5, -T / 2 + 0.7, -3), 'leaf', [top[0] + 8, top[1] - 6, 10]);
    } else if (v === 3) {
      sk.add(leaf(top[0], top[1] + 3, 10, 4, -T / 2 - 1.2), 'leaf', [top[0] - 4, top[1], 6]);
      sk.add(leaf(top[0], top[1] + 3, 10, 4, -T / 2 + 1.2), 'leaf', [top[0] + 4, top[1], 6]);
      sk.add(ell(top[0], top[1] - 6, 8, 10), 'acc', [top[0], top[1] - 6, 10]);
      sk.then((ctx, pal) => {
        ctx.strokeStyle = pal.accFar[2];
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(top[0] + 1, top[1] - 6, 4.5, T * 0.2, T * 1.7);
        ctx.moveTo(top[0] - 6, top[1] - 1);
        ctx.quadraticCurveTo(top[0], top[1] + 2, top[0] + 7, top[1] - 4);
        ctx.stroke();
      });
    } else {
      for (const [dx, dy, p] of [[-12, -2, 'acc'], [11, -4, 'white'], [-1, -10, 'acc'], [3, 3, 'white']] as const) {
        sk.line(curve([[x, y + 6], [x + dx * 0.6, y + dy * 0.4], [x + dx, y - 10 + dy]]), 'leaf', 2.2, [x, y, 6]);
        flower(sk, x + dx, y - 12 + dy, 9, 5, p, 'elem', dx * 0.1);
      }
    }
  },
  limbs(b, B, v) {
    const s = B.shoulder;
    const roots = () => {
      for (const [x, fr] of [[B.x0 + 4, false], [B.x1 - 2, false], [B.cx + 6, true]] as const) {
        const sk = fr ? b.far : b.near;
        sk.add(tube([[x, B.under(x) - 4], [x + (x < B.cx ? -3 : 3), -2.5], [x + (x < B.cx ? -7 : 7), -1.5]], 4, 1.5), fr ? 'far' : 'main', [x, -4, 5]);
      }
    };
    if (v === 0) {
      roots();
      b.far.add(leaf(B.cx - B.rx * 0.55, s[1] - 4, 20, 7, T + 0.6, -3), 'leaf', [B.cx - B.rx, s[1], 12]);
      b.near.add(leaf(s[0] - 2, s[1], 22, 7.5, 0.4, 3), 'leaf', [s[0] + 8, s[1] + 4, 12]);
    } else if (v === 1) {
      roots();
      b.near.line(curve(along([s[0] - 2, s[1]], -0.2, 22, 4.2, 12)), 'leaf', 3.4, [s[0] + 6, s[1], 10]);
      b.far.line(curve(along([B.cx - B.rx * 0.6, s[1] - 2], T + 0.2, 20, -4.2, 12)), 'leaf', 3, [B.cx - B.rx, s[1], 10]);
    } else if (v === 2) {
      for (const [x, fr, d] of [[B.x0, false, -1], [B.cx, true, 0.3], [B.x1, false, 1]] as const) {
        const sk = fr ? b.far : b.near;
        const y = B.under(x) - 4;
        sk.add(tube([[x, y], [x + d * 4, y * 0.45], [x + d * 9, -2]], 5, 1.6), fr ? 'far' : 'main', [x, y, 6]);
      }
    } else if (v === 3) {
      for (let i = 0; i < 7; i++) {
        const k = i / 6;
        const x = lerp(B.cx - B.rx * 0.75, B.cx + B.rx * 0.75, k);
        const fr = i % 2 === 1;
        (fr ? b.far : b.near).add(leaf(x, B.under(x) - 7, 13, 5.5, T / 2 + (0.5 - k) * 1.4), fr ? 'accFar' : 'acc', [x, -6, 8]);
      }
    } else if (v === 4) {
      for (const fr of [true, false]) {
        const sk = fr ? b.far : b.near;
        const x = B.cx + (fr ? 7 : -5);
        const y = B.under(x) - 3;
        sk.line(curve([[x, y], [x - 2, y * 0.5], [x + 1, -3]]), 'dark', 2.8, [x, y, 6]);
        sk.add(leaf(x + 1, -2.5, 8, 3, 0.2), fr ? 'far' : 'leaf', [x + 4, -2, 5]);
      }
    } else {
      for (const fr of [true, false]) {
        const sk = fr ? b.far : b.near;
        const x = fr ? B.x1 - 2 : B.x0 + 4;
        sk.add(capsule(x, B.under(x) - 5, x, -5, 6, 6), fr ? 'far' : 'main', [x, -8, 7]);
        sk.add(fuzz(x, -4, 8.5, 4.2, 7, 0.22), 'leaf', [x, -4, 7]);
      }
    }
  },
  tail(b, B, v) {
    const p = B.tail, a = B.tailA;
    const sk = layer(b, -1, p, 'sway', 0.12, 1.4);
    if (v === 0) {
      const pts = along([p[0] + 4, p[1]], a, 26, 4.6, 14);
      sk.line(curve(pts), 'leaf', 3.4, [p[0], p[1], 10]);
      sk.add(leaf(pts[5][0], pts[5][1], 10, 4, a + 2, 2), 'leaf', [pts[5][0], pts[5][1], 6]);
    } else if (v === 1) sk.add(leaf(p[0] + 4, p[1], 28, 9, a + 0.15, 4), 'leaf', [p[0] - 10, p[1] - 4, 14]);
    else if (v === 2) {
      const e: Pt = [p[0] - 14, p[1] - 10];
      sk.line(curve([[p[0] + 3, p[1]], [p[0] - 8, p[1] - 4], e]), 'leaf', 2.6, [p[0], p[1], 8]);
      for (const [dx, dy] of [[-3, 2], [3, 3], [0, -3], [-6, -3]]) sk.add(circ(e[0] + dx, e[1] + dy, 4.2), 'acc', [e[0] + dx, e[1] + dy, 4]);
      sk.then((ctx) => {
        ctx.fillStyle = 'rgba(255,255,255,0.8)';
        for (const [dx, dy] of [[-3, 2], [3, 3], [0, -3], [-6, -3]]) {
          ctx.beginPath();
          ctx.arc(e[0] + dx - 1.3, e[1] + dy - 1.4, 1.2, 0, T * 2);
          ctx.fill();
        }
      });
    } else if (v === 3) {
      const e: Pt = [p[0] - 14, p[1] - 14];
      sk.line(curve([[p[0] + 3, p[1]], [p[0] - 8, p[1] - 4], e]), 'leaf', 2.4, [p[0], p[1], 8]);
      sk.add(fuzz(e[0], e[1], 10, 10, 12, 0.22), 'white', [e[0], e[1], 10], { alpha: 0.85 });
    } else if (v === 4) {
      const pts = along([p[0] + 4, p[1]], a - 0.2, 30, 1.6, 8);
      sk.line(curve(pts), 'leaf', 2.6, [p[0], p[1], 10]);
      for (let i = 2; i < 8; i++) for (const s of [-1, 1]) {
        const q = pts[i];
        const d = Math.atan2(pts[i + 1][1] - q[1], pts[i + 1][0] - q[0]);
        sk.add(leaf(q[0], q[1], 8 - i * 0.6, 2.6, d + s * 0.9), 'leaf', [q[0], q[1], 4]);
      }
    } else {
      const pts = along([p[0] + 3, p[1]], a + 0.2, 20, 0.6, 5);
      sk.line(curve(pts), 'dark', 2.6, [p[0], p[1], 8]);
      const e = pts[pts.length - 1];
      flower(sk, e[0], e[1], 11, 5, 'acc', 'belly');
    }
  },
};

// ---------------------------------------------------------------- drifter

const drifter: Fam = {
  clear: [32, 32, 20, 38, 28, 34],
  hover: true,
  shape(v, c) {
    const [rx, ry] = [[34, 29], [26, 35], [34, 28], [40, 23], [31, 31], [34, 28]][v];
    const cx = 0;
    let cy = -(c + ry * 0.3);
    let path: Path2D;
    if (v === 4) {
      cy = -(c + ry * 0.92);
      path = circ(cx, cy, rx);
    } else if (v === 5) {
      cy = -(c + ry * 0.75);
      path = fuzz(cx, cy, rx, ry * 0.8, 8, 0.12, 0.3);
    } else {
      path = new Path2D();
      path.ellipse(cx, cy, rx, ry, 0, T, T * 2);
      const n = v === 2 ? 7 : 4;
      const bot = cy + ry * 0.3;
      for (let i = 0; i < n; i++) {
        const xa = cx + rx - (i * 2 * rx) / n, xb = cx + rx - ((i + 1) * 2 * rx) / n;
        path.quadraticCurveTo((xa + xb) / 2, bot + (v === 2 ? 7 : 4), xb, i === n - 1 ? cy : bot - 1);
      }
      path.closePath();
    }
    const head = { x: cx + rx * 0.1, y: cy - ry * (v === 4 || v === 5 ? 0.05 : 0.2), r: Math.min(rx, ry) * 0.82 };
    const bottom = v === 4 ? cy + ry * 0.92 : v === 5 ? cy + ry * 0.75 : cy + ry * 0.3;
    return centre({
      path, cx, cy, rx, ry, under: () => bottom, x0: cx - rx * 0.6, x1: cx + rx * 0.6,
      tail: [cx - rx * 0.85, cy + ry * 0.05], tailA: T - 0.2, head, headIn: true,
      crest: [cx, cy - ry * (v === 4 ? 1 : 0.95)], back: [cx, cy - ry], shoulder: [cx + rx * 0.5, cy],
    }, cx - rx - 14, cx + rx);
  },
  body(b, B) {
    b.body.add(B.path, 'jelly', [B.cx, B.cy, Math.max(B.rx, B.ry)], { alpha: 0.9 });
    b.body.then((ctx, pal) => jellyShine(ctx, pal, B));
  },
  head(b, B, v) {
    faceOnBody(b, B, v, { turn: 0.14, gap: 0.38 });
  },
  crest(b, B, v) {
    const [x, y] = B.crest;
    if (v === 0) {
      b.behind.line(curve([[x, y + 6], [x - 2, y - 8]]), 'jelly', 3, [x, y, 6]);
      bulb(b.behind, x - 2, y - 11, 5.5);
    } else if (v === 1) {
      b.body.then((ctx) => {
        ctx.save();
        ctx.clip(B.path);
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        for (const [dx, dy, r] of [[-14, 6, 4], [-2, 2, 5], [12, 7, 3.5], [-22, 16, 2.8]]) {
          ctx.beginPath();
          ctx.ellipse(x + dx, y + dy, r * 1.2, r * 0.8, 0, 0, T * 2);
          ctx.fill();
        }
        ctx.restore();
      });
    } else if (v === 2) {
      const p = blob([[x - 11, y + 6], [x - 12, y - 9], [x - 5, y - 3], [x, y - 13], [x + 5, y - 3], [x + 12, y - 9], [x + 11, y + 6]], 0.35);
      b.crestFront.add(p, 'acc', [x, y - 4, 10]);
      b.crestFront.add(circ(x, y - 13, 2.6), 'elem', [x, y - 13, 3], { glow: true });
    } else if (v === 3) {
      const pts: Pt[] = [[x, y + 4], [x + 4, y - 10], [x + 12, y - 16]];
      b.behind.line(curve(pts), 'dark', 2.2, [x, y, 6]);
      bulb(b.behind, x + 13, y - 17, 4.5);
    } else if (v === 4) {
      b.behind.add(tube(along([x, y + 6], -T / 2, 20, -4.4, 10), 4, 1.6), 'jelly', [x, y - 8, 10], { alpha: 0.9 });
    } else {
      b.behind.add(leaf(x - 8, y + 6, 16, 6, -T / 2 - 0.7, 3), 'acc', [x - 12, y - 4, 8], { alpha: 0.9 });
      b.behind.add(leaf(x + 8, y + 6, 15, 6, -T / 2 + 0.6, -3), 'acc', [x + 12, y - 4, 8], { alpha: 0.9 });
    }
  },
  limbs(b, B, v) {
    const bot = B.under(B.cx);
    const len = -bot - 7;
    const sk = layer(b, -1, [B.cx, bot], 'sway', 0.07, 1.3);
    const n = v === 3 ? 6 : v === 2 ? 7 : v === 5 ? 4 : 4;
    for (let i = 0; i < n; i++) {
      const k = i / (n - 1);
      const x = lerp(B.x0 + 3, B.x1 - 3, k);
      const top: Pt = [x, bot - 3];
      const L = len * (0.82 + 0.18 * Math.sin(i * 2.1));
      if (v === 0) sk.add(tube(along(top, T / 2, L, 0, 8, 0.35, i), 3.4, 1.4), i % 2 ? 'accFar' : 'acc', [x, bot + L / 2, L / 2], { alpha: 0.9 });
      else if (v === 1) {
        const pts = along(top, T / 2, L, 0, 6, 0.15, i);
        sk.line(curve(pts), 'acc', 2.2, [x, bot + L / 2, L / 2]);
        for (const j of [3, 6]) sk.add(circ(pts[j][0], pts[j][1], j === 6 ? 3 : 2.2), 'elem', [pts[j][0], pts[j][1], 3], { glow: j === 6 });
      } else if (v === 2) sk.add(leaf(x, bot - 4, 13 + (i % 2) * 4, 4.5, T / 2 + (0.5 - k) * 0.8, (i % 2 ? 2 : -2)), i % 2 ? 'accFar' : 'acc', [x, bot + 6, 8], { alpha: 0.9 });
      else if (v === 3) sk.line(curve(along(top, T / 2, L, 0, 8, 0.25, i * 1.7)), i % 2 ? 'accFar' : 'acc', 1.8, [x, bot + L / 2, L / 2]);
      else if (v === 4) sk.add(tube(along(top, T / 2 - 0.2, L * 0.85, i % 2 ? 4 : -4, 10), 2.8, 1.4), 'acc', [x, bot + L / 2, L / 2], { alpha: 0.9 });
      else {
        if (i === 1 || i === 2) sk.add(fuzz(x, bot + L * 0.4, 5, L * 0.42, 6, 0.25), 'jelly', [x, bot + L * 0.4, L * 0.4], { alpha: 0.85 });
        else sk.line(curve(along(top, T / 2, L, 0, 6, 0.2, i)), 'acc', 1.8, [x, bot + L / 2, L / 2]);
      }
    }
  },
  tail(b, B, v) {
    const p = B.tail, a = B.tailA;
    const sk = layer(b, -1, p, 'sway', 0.1, 1.2);
    if (v === 0) sk.add(leaf(p[0] + 6, p[1], 30, 10, a + 0.1, 5), 'jelly', [p[0] - 10, p[1], 14], { alpha: 0.8 });
    else if (v === 1) {
      const pts = along([p[0] + 4, p[1]], a, 30, 1.2, 10, 0.2);
      sk.line(curve(pts), 'acc', 2.2, [p[0], p[1], 10]);
      bulb(sk, pts[10][0], pts[10][1], 4.2);
    } else if (v === 2) {
      const pts = along([p[0] + 4, p[1]], a, 30, 0.6, 6);
      sk.line(curve(pts), 'jelly', 2, [p[0], p[1], 10]);
      for (const j of [2, 4, 6]) sk.add(star(pts[j][0], pts[j][1], 6 - j * 0.5, 4, 0.4), 'elem', [pts[j][0], pts[j][1], 4], { glow: true });
    } else if (v === 3) {
      for (const [j, r] of [[0, 5], [1, 3.8], [2, 2.8], [3, 2]]) {
        const x = p[0] - 6 - j * 8, y = p[1] - j * 4;
        sk.add(circ(x, y, r), 'white', [x, y, r], { alpha: 0.5 });
      }
    } else if (v === 4) sk.add(tube(along([p[0] + 4, p[1]], a, 34, 0.2, 12, 0.45), 4, 1.8), 'acc', [p[0] - 10, p[1], 12], { alpha: 0.9 });
    else sk.add(leaf(p[0] + 10, p[1], 36, 9, a, 2), 'elem', [p[0] - 6, p[1], 14], { alpha: 0.7, glow: true });
  },
};

export const FAMILY_ART: Record<Family, Fam> = { crawler, hopper, glider, swimmer, burrower, stalker, bloomer, drifter };


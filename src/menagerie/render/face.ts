import type { Pal } from './palette';
import { star, type Ctx } from './sketch';

export type EyeMode = 'open' | 'blink' | 'happy';

type EyeStyle = 'bean' | 'iris' | 'sleepy' | 'sparkle' | 'doe';
type Mouth = 'smile' | 'open' | 'w' | 'fang' | 'o' | 'grin';

/** head variants are the same look in every family: bright, starry, sleepy, fanged, doe, cheeky */
const FACES: { eye: EyeStyle; mouth: Mouth; er: number; blush: number }[] = [
  { eye: 'bean', mouth: 'smile', er: 0.28, blush: 0.5 },
  { eye: 'sparkle', mouth: 'open', er: 0.3, blush: 0.45 },
  { eye: 'sleepy', mouth: 'w', er: 0.28, blush: 0.55 },
  { eye: 'bean', mouth: 'fang', er: 0.27, blush: 0.4 },
  { eye: 'doe', mouth: 'o', er: 0.32, blush: 0.5 },
  { eye: 'iris', mouth: 'grin', er: 0.28, blush: 0.85 },
];

export interface FaceOpts {
  /** how far the face sits toward the facing side, in head radii */
  turn?: number;
  /** eye spacing in head radii */
  gap?: number;
  /** eye height offset in head radii */
  dy?: number;
  /** mouth offset in head radii */
  mouthDy?: number;
  scale?: number;
  noMouth?: boolean;
  /** clip for the blush */
  clip?: Path2D;
  /** mutated: odd-coloured far eye */
  odd?: boolean;
}

export function drawFace(ctx: Ctx, pal: Pal, x: number, y: number, r: number, v: number, mode: EyeMode, o: FaceOpts = {}): void {
  const f = FACES[v % FACES.length];
  const turn = o.turn ?? 0.22;
  const gap = o.gap ?? 0.37;
  const sc = o.scale ?? 1;
  const fx = x + r * turn;
  const ey = y + r * (o.dy ?? 0.06);
  const er = r * f.er * sc;
  const e1 = fx - r * gap;
  const e2 = fx + r * gap * 0.92;
  // blush under the eyes
  if (f.blush > 0) {
    ctx.save();
    if (o.clip) ctx.clip(o.clip);
    ctx.fillStyle = `hsla(350,95%,72%,${f.blush * 0.75})`;
    for (const [cx, k] of [[e1 - er * 0.35, 1], [e2 + er * 0.35, 0.85]] as const) {
      ctx.beginPath();
      ctx.ellipse(cx, ey + er * 1.45, er * 0.85 * k, er * 0.48, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    if (v === 5) {
      // cheeky: little blush hatch marks
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = er * 0.14;
      for (const cx of [e1 - er * 0.35, e2 + er * 0.35]) {
        for (let i = -1; i <= 1; i++) {
          ctx.beginPath();
          ctx.moveTo(cx + i * er * 0.32 - er * 0.08, ey + er * 1.62);
          ctx.lineTo(cx + i * er * 0.32 + er * 0.1, ey + er * 1.3);
          ctx.stroke();
        }
      }
    }
    ctx.restore();
  }
  eye(ctx, pal, e1, ey, er, f.eye, mode, false, false);
  eye(ctx, pal, e2, ey, er * 0.93, f.eye, mode, true, !!o.odd);
  if (!o.noMouth) mouth(ctx, pal, fx + r * 0.02, y + r * (o.mouthDy ?? 0.46), r * sc, f.mouth, mode);
}

function eye(ctx: Ctx, pal: Pal, x: number, y: number, r: number, style: EyeStyle, mode: EyeMode, far: boolean, odd: boolean): void {
  ctx.lineCap = 'round';
  if (mode !== 'open') {
    ctx.strokeStyle = pal.eye;
    ctx.lineWidth = r * 0.34;
    ctx.beginPath();
    if (mode === 'blink') ctx.arc(x, y - r * 0.55, r * 0.95, Math.PI * 0.2, Math.PI * 0.8);
    else ctx.arc(x, y + r * 0.75, r * 0.95, Math.PI * 1.2, Math.PI * 1.8);
    ctx.stroke();
    return;
  }
  const iris = odd ? pal.elem : pal.iris;
  if (style === 'bean' || style === 'sleepy' || style === 'sparkle') {
    const rx = r * 0.8;
    const g = ctx.createLinearGradient(x, y - r, x, y + r);
    g.addColorStop(0, pal.eye);
    g.addColorStop(0.55, pal.eye);
    g.addColorStop(1, odd ? iris[1] : iris[2]);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, r, 0, 0, Math.PI * 2);
    ctx.fill();
    // a soft lower glint of iris colour gives the eye depth
    ctx.fillStyle = odd ? iris[0] : iris[1];
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.ellipse(x + rx * 0.05, y + r * 0.55, rx * 0.55, r * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#fff';
    if (style === 'sparkle') {
      ctx.fill(star(x - rx * 0.22, y - r * 0.3, r * 0.5, 4, 0.32, 0));
    } else {
      ctx.beginPath();
      ctx.ellipse(x - rx * 0.24, y - r * 0.36, r * 0.36, r * 0.3, -0.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(x + rx * 0.36, y + r * 0.34, r * 0.14, 0, Math.PI * 2);
    ctx.fill();
    if (style === 'sleepy') {
      // a heavy, drowsy lid that sags in the middle
      const lid = (c: Ctx) => {
        c.moveTo(x - rx * 1.2, y - r * 0.12);
        c.quadraticCurveTo(x, y + r * 0.42, x + rx * 1.2, y - r * 0.12);
      };
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(x, y, rx * 1.1, r * 1.1, 0, 0, Math.PI * 2);
      ctx.clip();
      ctx.beginPath();
      lid(ctx);
      ctx.lineTo(x + rx * 1.2, y - r * 1.3);
      ctx.lineTo(x - rx * 1.2, y - r * 1.3);
      ctx.closePath();
      ctx.fillStyle = pal.main[1];
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = pal.eye;
      ctx.lineWidth = r * 0.24;
      ctx.beginPath();
      lid(ctx);
      ctx.stroke();
    }
    return;
  }
  // iris and doe eyes: white sclera, coloured iris
  const rx = r * (style === 'doe' ? 0.86 : 0.82);
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = pal.line;
  ctx.lineWidth = r * 0.16;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, r, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  const ir = r * (style === 'doe' ? 0.74 : 0.66);
  const ix = x + rx * 0.12;
  const iy = y + r * 0.12;
  const g = ctx.createRadialGradient(ix, iy + ir * 0.4, ir * 0.1, ix, iy, ir);
  g.addColorStop(0, iris[0]);
  g.addColorStop(0.6, iris[1]);
  g.addColorStop(1, iris[2]);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(ix, iy, ir * 0.9, ir, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = pal.eye;
  ctx.beginPath();
  ctx.ellipse(ix, iy, ir * 0.46, ir * 0.54, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.ellipse(ix - ir * 0.36, iy - ir * 0.42, ir * 0.36, ir * 0.3, -0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(ix + ir * 0.38, iy + ir * 0.4, ir * 0.13, 0, Math.PI * 2);
  ctx.fill();
  if (style === 'doe') {
    ctx.strokeStyle = pal.eye;
    ctx.lineWidth = r * 0.14;
    const side = far ? 1 : -1;
    for (let i = 0; i < 3; i++) {
      const a = -Math.PI / 2 + side * (0.55 + i * 0.32);
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * rx, y + Math.sin(a) * r);
      ctx.lineTo(x + Math.cos(a) * rx * 1.4, y + Math.sin(a) * r * 1.35);
      ctx.stroke();
    }
  }
}

function mouth(ctx: Ctx, pal: Pal, x: number, y: number, r: number, m: Mouth, mode: EyeMode): void {
  const u = r * 0.12;
  ctx.strokeStyle = pal.eye;
  ctx.fillStyle = pal.eye;
  ctx.lineWidth = r * 0.055;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (mode === 'happy' && m !== 'w' && m !== 'grin') m = 'open';
  if (m === 'smile' || m === 'fang') {
    ctx.beginPath();
    ctx.arc(x, y - u * 0.9, u * 1.05, Math.PI * 0.22, Math.PI * 0.78);
    ctx.stroke();
    if (m === 'fang') {
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = pal.line;
      ctx.lineWidth = r * 0.03;
      ctx.beginPath();
      ctx.moveTo(x + u * 0.25, y + u * 0.02);
      ctx.lineTo(x + u * 0.62, y - u * 0.12);
      ctx.lineTo(x + u * 0.48, y + u * 0.55);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  } else if (m === 'w' || m === 'grin') {
    ctx.beginPath();
    ctx.arc(x - u * 0.55, y - u * 0.35, u * 0.58, Math.PI * 0.1, Math.PI * 0.95);
    ctx.moveTo(x + u * 1.1, y - u * 0.3);
    ctx.arc(x + u * 0.55, y - u * 0.35, u * 0.58, Math.PI * 0.05, Math.PI * 0.9);
    ctx.stroke();
    if (m === 'grin' || mode === 'happy') {
      // a tongue poking out
      ctx.fillStyle = '#ff7f98';
      ctx.strokeStyle = pal.line;
      ctx.lineWidth = r * 0.03;
      ctx.beginPath();
      ctx.ellipse(x + u * 0.05, y + u * 0.45, u * 0.42, u * 0.5, 0, 0, Math.PI);
      ctx.fill();
      ctx.stroke();
    }
  } else if (m === 'open') {
    ctx.beginPath();
    ctx.moveTo(x - u * 0.95, y - u * 0.55);
    ctx.quadraticCurveTo(x, y - u * 0.2, x + u * 0.95, y - u * 0.55);
    ctx.quadraticCurveTo(x + u * 0.8, y + u * 1.05, x, y + u * 1.05);
    ctx.quadraticCurveTo(x - u * 0.8, y + u * 1.05, x - u * 0.95, y - u * 0.55);
    ctx.closePath();
    ctx.fillStyle = '#5a1f2e';
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = '#ff8098';
    ctx.beginPath();
    ctx.ellipse(x, y + u * 1.0, u * 0.75, u * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.lineWidth = r * 0.045;
    ctx.stroke();
  } else {
    ctx.fillStyle = '#5a1f2e';
    ctx.beginPath();
    ctx.ellipse(x, y - u * 0.1, u * 0.42, u * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = r * 0.035;
    ctx.stroke();
  }
}

import { fromPixel } from '../../shared/hex';

export const SQ3 = Math.sqrt(3);
/** drawn hex radius inside the unit cell, leaving a seam between tiles */
export const TILE_R = 0.94;
/** inradius of a drawn tile */
export const TILE_IN = (TILE_R * SQ3) / 2;

/** flat-top axial hex → world x/z (z toward the camera, matching screen-down in 2d) */
export function hexToWorld(q: number, r: number): { x: number; z: number } {
  return { x: 1.5 * q, z: SQ3 * (r + q / 2) };
}

export function worldToHex(x: number, z: number): { q: number; r: number } {
  return fromPixel(x, z, 1);
}

/** true when (x, z) lies inside a flat-top hex of circumradius `rad` centred at (cx, cz) */
export function inHex(x: number, z: number, cx: number, cz: number, rad: number): boolean {
  const dx = Math.abs(x - cx);
  const dz = Math.abs(z - cz);
  const h = (rad * SQ3) / 2;
  return dz <= h && SQ3 * dx + dz <= SQ3 * rad;
}

/** deterministic 0..1 hash of integers */
export function hash01(a: number, b = 0, c = 0): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35) ^ Math.imul(c + 0x165667b1, 0x27d4eb2f);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** small seeded rng for stable scenery */
export function seeded(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface FrameOpts {
  /** camera pitch below horizontal, radians */
  tilt: number;
  /** vertical field of view, degrees */
  fov: number;
  /** viewport in css px */
  w: number;
  h: number;
  /** css px kept free at the top, bottom and each side */
  top: number;
  bottom: number;
  side: number;
}

/** camera solution: position in the camera basis (u along x, v along up, w back from the origin plane) */
export interface Frame {
  u: number;
  v: number;
  w: number;
}

/**
 * smallest camera distance whose view, looking down at `tilt` along -z, fits every point (flat xyz triples) inside
 * the free rect, centred there
 */
export function frameCamera(pts: ArrayLike<number>, o: FrameOpts): Frame {
  const n = Math.floor(pts.length / 3);
  if (!n) return { u: 0, v: 0, w: 20 };
  const st = Math.sin(o.tilt);
  const ct = Math.cos(o.tilt);
  const tv = Math.tan((o.fov * Math.PI) / 360);
  const th = (tv * o.w) / o.h;
  const xl = -1 + (2 * o.side) / o.w;
  const xr = 1 - (2 * o.side) / o.w;
  const yt = 1 - (2 * o.top) / o.h;
  const yb = -1 + (2 * o.bottom) / o.h;
  // basis: right (1,0,0), up (0,ct,-st), forward (0,-st,-ct)
  const a = (i: number) => pts[i * 3];
  const b = (i: number) => pts[i * 3 + 1] * ct - pts[i * 3 + 2] * st;
  const e = (i: number) => -pts[i * 3 + 1] * st - pts[i * 3 + 2] * ct;
  const range = (w: number, coord: (i: number) => number, k: number, lo: number, hi: number) => {
    let min = -Infinity;
    let max = Infinity;
    for (let i = 0; i < n; i++) {
      const d = e(i) + w;
      min = Math.max(min, coord(i) - hi * k * d);
      max = Math.min(max, coord(i) - lo * k * d);
    }
    return [min, max];
  };
  const fits = (w: number) => {
    for (let i = 0; i < n; i++) if (e(i) + w < 1) return false;
    const [ux, uX] = range(w, a, th, xl, xr);
    const [vy, vY] = range(w, b, tv, yb, yt);
    return ux <= uX && vy <= vY;
  };
  let lo = 0;
  let hi = 1;
  while (!fits(hi) && hi < 1e5) hi *= 2;
  for (let k = 0; k < 40; k++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) hi = mid;
    else lo = mid;
  }
  const w = hi;
  // within the feasible shifts, pick the one leaving equal screen slack on both sides
  const centre = (coord: (i: number) => number, k: number, lo0: number, hi0: number, [s0, s1]: number[]) => {
    const slack = (sh: number) => {
      let mn = Infinity;
      let mx = -Infinity;
      for (let i = 0; i < n; i++) {
        const ndc = (coord(i) - sh) / (k * (e(i) + w));
        mn = Math.min(mn, ndc);
        mx = Math.max(mx, ndc);
      }
      return hi0 - mx - (mn - lo0);
    };
    let a0 = s0;
    let a1 = s1;
    for (let it = 0; it < 40; it++) {
      const m = (a0 + a1) / 2;
      if (slack(m) < 0) a0 = m;
      else a1 = m;
    }
    return (a0 + a1) / 2;
  };
  const u = centre(a, th, xl, xr, range(w, a, th, xl, xr));
  const v = centre(b, tv, yb, yt, range(w, b, tv, yb, yt));
  return { u, v, w };
}

/** world position of the camera for a frame */
export function cameraPos(f: Frame, tilt: number): { x: number; y: number; z: number } {
  const st = Math.sin(tilt);
  const ct = Math.cos(tilt);
  // u·right + v·up − w·forward
  return { x: f.u, y: f.v * ct + f.w * st, z: -f.v * st + f.w * ct };
}

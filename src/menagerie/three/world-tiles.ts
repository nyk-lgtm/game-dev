import type { Biome, Tile } from '../core/types';
import { Geo, mix, rgb, scaleC, type RGB, type V3 } from './world-geo';
import { SQ3, TILE_IN, TILE_R, hash01, hexToWorld, seeded, worldToHex } from './world-layout';

/** depth of the tile slab under its top */
export const SLAB = 0.5;
const BEV = 0.07;
const RI = TILE_R - BEV;
const SUB = 5;
/** water surface of a tide pool, relative to the tile top */
export const POOL_Y = -0.06;

const UP: V3 = [0, 1, 0];

interface Pal {
  top: number;
  top2: number;
  lip: number;
}

const PAL: Record<Biome, Pal> = {
  plain: { top: 0x96c955, top2: 0xcfe07a, lip: 0x6a9a3a },
  moss: { top: 0x4c9e46, top2: 0x2f7a3c, lip: 0x3a7434 },
  tide: { top: 0xecd7a0, top2: 0xdcc088, lip: 0xc6a066 },
  ember: { top: 0x5c3d3c, top2: 0x3b2930, lip: 0x30222a },
  frost: { top: 0xf6f9ff, top2: 0xd2e2f6, lip: 0xc2d6f0 },
  spark: { top: 0x8a6dcc, top2: 0x6a4fae, lip: 0x52388a },
};

const C = {
  earth: rgb(0x8c5c40),
  earth2: rgb(0x77503c),
  stone: rgb(0x6d5866),
  rock1: rgb(0x6c5670),
  rock2: rgb(0x4d3f5f),
  rock3: rgb(0x352b48),
  strata: rgb(0x8a6f6a),
  root: rgb(0x5e412f),
  vine: rgb(0x4e8a3c),
  vine2: rgb(0x7cbf55),
  lava: rgb(0xff8a2e),
  lava2: rgb(0xffd060),
  wetsand: rgb(0x9ab79a),
  poolbed: rgb(0x3d8f95),
};

/** what the scene needs to know about one tile while building */
export interface TileInfo {
  tile: Tile;
  idx: number;
  /** owned neighbour on each side (side k faces angle 30° + 60°·k) */
  nbOwned: boolean[];
}

/** water triangles: position + (kind, u, v) */
export class WaterGeo {
  pos: number[] = [];
  w: number[] = [];
  v(p: V3, kind: number, u: number, vv: number): void {
    this.pos.push(p[0], p[1], p[2]);
    this.w.push(kind, u, vv);
  }
}

/** ambient spark list: position, colour, (kind, seed, size, alpha) */
export class AmbientList {
  pos: number[] = [];
  col: number[] = [];
  data: number[] = [];
  add(p: V3, c: RGB, kind: number, seed: number, size: number, alpha: number): void {
    this.pos.push(p[0], p[1], p[2]);
    this.col.push(c[0], c[1], c[2]);
    this.data.push(kind, seed, size, alpha);
  }
}

export const AMB = { halo: 0, ember: 1, firefly: 2, twinkle: 3, snow: 4, mist: 5 } as const;

const corner = (k: number, r: number): [number, number] => [Math.cos((k * Math.PI) / 3) * r, Math.sin((k * Math.PI) / 3) * r];
/** outward normal angle of side k */
const sideAng = (k: number) => Math.PI / 6 + (k * Math.PI) / 3;

/** neighbour tile index on side k, by world geometry */
export function sideNeighbour(t: Tile, k: number, at: Map<string, number>): number | undefined {
  const { x, z } = hexToWorld(t.q, t.r);
  const a = sideAng(k);
  const h = worldToHex(x + Math.cos(a) * SQ3, z + Math.sin(a) * SQ3);
  return at.get(`${h.q},${h.r}`);
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

interface Surf {
  y: number;
  c: RGB;
  gl: number;
}

/** the tile top's height and colour at local (lx, lz) */
function surface(b: Biome, wx: number, wz: number, lx: number, lz: number, fall: number | null): Surf {
  const p = PAL[b];
  const n1 = Math.sin(wx * 2.3 + wz * 1.1) * Math.sin(wz * 2.9 - wx * 0.7);
  const n2 = Math.sin(wx * 5.1 - wz * 3.7 + 1.3) * Math.sin(wz * 4.3 + wx * 2.2);
  const jit = (hash01(Math.round(wx * 100), Math.round(wz * 100)) - 0.5) * 0.06;
  let c = mix(rgb(p.top), rgb(p.top2), smooth(-0.35, 0.6, n1 * 0.7 + n2 * 0.3));
  if (b === 'plain' || b === 'moss') c = mix(c, scaleC(rgb(p.top), 0.72), smooth(0.55, 0.85, n2) * 0.7);
  c = scaleC(c, 1 + jit);
  let y = n2 * 0.012;
  const r = Math.hypot(lx, lz);
  let gl = 0;
  if (b === 'moss') y += n1 * 0.03;
  if (b === 'frost') y += Math.max(0, n1) * 0.045 + Math.max(0, n2) * 0.02;
  if (b === 'ember') y += Math.abs(n2) * 0.03;
  if (b === 'spark') {
    y += n1 * 0.015;
    gl = smooth(0.55, 0.95, n2) * 0.25;
  }
  if (b === 'tide') {
    const bed = smooth(0.56, 0.3, r);
    y -= 0.18 * bed;
    c = mix(c, C.wetsand, smooth(0.62, 0.46, r));
    c = mix(c, C.poolbed, bed);
    if (fall !== null) {
      const a = sideAng(fall);
      const along = lx * Math.cos(a) + lz * Math.sin(a);
      const across = Math.abs(-lx * Math.sin(a) + lz * Math.cos(a));
      const groove = smooth(0.13, 0.05, across) * smooth(0.2, 0.4, along);
      y = Math.min(y, y * (1 - groove) - 0.09 * groove);
      c = mix(c, C.poolbed, groove * 0.8);
    }
  }
  return { y, c, gl };
}

/** one owned tile: top, bevel, slab sides, underbelly and props, in world space */
export function buildTile(g: Geo, wat: WaterGeo, amb: AmbientList, info: TileInfo): void {
  const t = info.tile;
  const { x: cx, z: cz } = hexToWorld(t.q, t.r);
  const rnd = seeded(Math.floor(hash01(t.q + 101, t.r + 57, 7) * 1e9));
  const pal = PAL[t.biome];
  const lip = rgb(pal.lip);
  const ring = Math.max(Math.abs(t.q), Math.abs(t.r), Math.abs(t.q + t.r));

  // a tide tile spills over its most camera-facing open side
  let fall: number | null = null;
  if (t.biome === 'tide') {
    let best = -2;
    for (let k = 0; k < 6; k++) {
      if (info.nbOwned[k]) continue;
      // diagonal front sides, so falls don't pour straight onto the nursery
      const s = Math.sin(sideAng(k)) - (k === 1 ? 0.7 : 0) + (rnd() - 0.5) * 0.3;
      if (s > best) [best, fall] = [s, k];
    }
  }

  const S = (lx: number, lz: number) => surface(t.biome, cx + lx, cz + lz, lx, lz, fall);
  const P = (lx: number, lz: number): [V3, Surf] => {
    const s = S(lx, lz);
    return [[cx + lx, s.y, cz + lz], s];
  };

  // top: each sector subdivided into SUB rows
  for (let k = 0; k < 6; k++) {
    const [ax, az] = corner(k, RI);
    const [bx, bz] = corner(k + 1, RI);
    const pt = (i: number, j: number) => P((ax * (i - j) + bx * j) / SUB, (az * (i - j) + bz * j) / SUB);
    for (let i = 0; i < SUB; i++)
      for (let j = 0; j <= i; j++) {
        const [p0, s0] = pt(i, j), [p1, s1] = pt(i + 1, j), [p2, s2] = pt(i + 1, j + 1);
        g.triH(UP, p0, p1, p2, s0.c, s1.c, s2.c, 0, [s0.gl, s1.gl, s2.gl]);
        if (j < i) {
          const [p3, s3] = pt(i, j + 1);
          g.triH(UP, p0, p2, p3, s0.c, s2.c, s3.c, 0, [s0.gl, s2.gl, s3.gl]);
        }
      }
    // bevel ring down to the slab edge
    for (let j = 0; j < SUB; j++) {
      const u0 = j / SUB, u1 = (j + 1) / SUB;
      const ix0 = ax + (bx - ax) * u0, iz0 = az + (bz - az) * u0;
      const ix1 = ax + (bx - ax) * u1, iz1 = az + (bz - az) * u1;
      const [i0, si0] = P(ix0, iz0);
      const [i1, si1] = P(ix1, iz1);
      const k2 = TILE_R / RI;
      const o0: V3 = [cx + ix0 * k2, -BEV, cz + iz0 * k2];
      const o1: V3 = [cx + ix1 * k2, -BEV, cz + iz1 * k2];
      const out: V3 = [Math.cos(sideAng(k)), 0.6, Math.sin(sideAng(k))];
      g.quadH(out, i0, i1, o1, o0, mix(si0.c, lip, 0.35), mix(si1.c, lip, 0.35), lip, lip);
    }
  }

  // slab sides in bands, with drips of the top hanging over
  const bands: [number, RGB][] = [
    [-BEV, lip],
    [-0.17, mix(lip, C.earth, 0.6)],
    [-0.2, C.earth],
    [-0.36, C.earth2],
    [-SLAB, C.stone],
  ];
  for (let k = 0; k < 6; k++) {
    const [ax, az] = corner(k, TILE_R);
    const [bx, bz] = corner(k + 1, TILE_R);
    const out: V3 = [Math.cos(sideAng(k)), 0, Math.sin(sideAng(k))];
    for (let b = 0; b < bands.length - 1; b++) {
      const [y0, c0] = bands[b];
      const [y1, c1] = bands[b + 1];
      g.quadH(out, [cx + ax, y0, cz + az], [cx + bx, y0, cz + bz], [cx + bx, y1, cz + bz], [cx + ax, y1, cz + az], c0, c0, c1, c1);
    }
    if (info.nbOwned[k]) continue;
    const drips = t.biome === 'ember' || t.biome === 'tide' ? 1 : 4;
    for (let d = 0; d < drips; d++) {
      const u = 0.12 + rnd() * 0.76;
      const w = 0.05 + rnd() * 0.06;
      const len = 0.06 + rnd() * 0.12;
      const px = ax + (bx - ax) * u, pz = az + (bz - az) * u;
      const ex = (bx - ax) * w * 0.5, ez = (bz - az) * w * 0.5;
      const o = 0.006;
      g.triH(out, [cx + px - ex + out[0] * o, -0.15, cz + pz - ez + out[2] * o], [cx + px + ex + out[0] * o, -0.15, cz + pz + ez + out[2] * o], [cx + px + out[0] * o, -0.15 - len, cz + pz + out[2] * o], lip);
    }
    // hanging roots and vines from open edges
    const hang = rnd() < 0.8 ? 1 + Math.floor(rnd() * 2) : 0;
    for (let h = 0; h < hang; h++) {
      const u = 0.15 + rnd() * 0.7;
      const px = cx + ax + (bx - ax) * u + out[0] * 0.02, pz = cz + az + (bz - az) * u + out[2] * 0.02;
      const vine = t.biome === 'moss' || t.biome === 'plain' ? rnd() < 0.6 : rnd() < 0.2;
      const len = 0.5 + rnd() * (vine ? 1.0 : 0.7);
      let x0 = px, y0 = vine ? -0.12 : -0.4, z0 = pz;
      const segs = 4;
      for (let s = 0; s < segs; s++) {
        const x1 = x0 + out[0] * 0.04 + (rnd() - 0.5) * 0.06;
        const z1 = z0 + out[2] * 0.04 + (rnd() - 0.5) * 0.06;
        const y1 = y0 - len / segs;
        const r0 = (vine ? 0.018 : 0.03) * (1 - s / segs) + 0.008;
        const r1 = (vine ? 0.018 : 0.03) * (1 - (s + 1) / segs) + 0.006;
        const col = vine ? mix(C.vine, C.vine2, s / segs) : C.root;
        g.spike([x0, y0, z0], [x1, y1, z1], r0, r1, 4, col, col, rnd());
        if (vine && rnd() < 0.7) {
          const lx = x1 + out[0] * 0.03, lz = z1 + out[2] * 0.03;
          g.tri2([x1, y1, z1], [lx + 0.05, y1 + 0.03, lz], [lx, y1 - 0.05, lz + 0.04], C.vine2, C.vine, C.vine);
        }
        x0 = x1; y0 = y1; z0 = z1;
      }
    }
  }

  // underbelly: a jagged inverted cone; neighbouring cones merge into one rock mass
  const D = 3.1 - 0.55 * ring + rnd() * 0.8;
  const rings: { y: number; r: number; c: RGB; n: number }[] = [
    { y: -SLAB, r: TILE_R, c: C.stone, n: 12 },
    { y: -SLAB - 0.18, r: 0.98, c: C.strata, n: 10 },
    { y: -SLAB - D * 0.3, r: 0.8, c: C.rock1, n: 9 },
    { y: -SLAB - D * 0.62, r: 0.5, c: C.rock2, n: 7 },
    { y: -SLAB - D * 0.88, r: 0.2, c: C.rock3, n: 5 },
  ];
  const tipX = cx + (rnd() - 0.5) * 0.2, tipZ = cz + (rnd() - 0.5) * 0.2;
  const tip: V3 = [tipX, -SLAB - D, tipZ];
  const ringPts = rings.map((rg, ri) => {
    const pts: V3[] = [];
    for (let i = 0; i < rg.n; i++) {
      const a = (i / rg.n) * Math.PI * 2 + ri * 0.3;
      let rr = rg.r;
      if (ri === 0) {
        // the top ring follows the hex outline so it meets the slab
        const k = Math.floor(a / (Math.PI / 3));
        const f = a / (Math.PI / 3) - k;
        const [ax, az] = corner(k, TILE_R);
        const [bx, bz] = corner(k + 1, TILE_R);
        pts.push([cx + ax + (bx - ax) * f, rg.y, cz + az + (bz - az) * f]);
        continue;
      }
      rr *= 0.8 + rnd() * 0.4;
      const shift = ri / rings.length;
      pts.push([cx + (tipX - cx) * shift + Math.cos(a) * rr, rg.y + (rnd() - 0.5) * 0.25, cz + (tipZ - cz) * shift + Math.sin(a) * rr]);
    }
    return pts;
  });
  // per-point shade, with moss creeping over green tiles' rock
  const mossy = t.biome === 'moss' || t.biome === 'plain' || t.biome === 'tide';
  const ringCols = ringPts.map((pts, ri) =>
    pts.map((): RGB => {
      let c = scaleC(rings[ri].c, 0.86 + rnd() * 0.28);
      if (mossy && ri >= 1 && ri <= 2 && rnd() < 0.3) c = mix(c, C.vine, 0.55);
      return c;
    }),
  );
  for (let ri = 0; ri < rings.length; ri++) {
    const A = ringPts[ri];
    const B = ri + 1 < rings.length ? ringPts[ri + 1] : null;
    const CA = ringCols[ri];
    const CB = ri + 1 < rings.length ? ringCols[ri + 1] : null;
    const cb0 = C.rock3;
    if (!B) {
      for (let i = 0; i < A.length; i++) {
        const a = A[i], b = A[(i + 1) % A.length];
        const mx = (a[0] + b[0]) / 2 - tipX, mz = (a[2] + b[2]) / 2 - tipZ;
        g.triH([mx, -0.2, mz], a, b, tip, CA[i], CA[(i + 1) % A.length], cb0);
      }
      continue;
    }
    // stitch rings of different sizes by walking both around
    let i = 0, j = 0;
    while (i < A.length || j < B.length) {
      const fa = i / A.length, fb = j / B.length;
      const a = A[i % A.length], b = B[j % B.length];
      if (fb <= fa && j < B.length) {
        const b2 = B[(j + 1) % B.length];
        const mx = (a[0] + b[0] + b2[0]) / 3 - cx, mz = (a[2] + b[2] + b2[2]) / 3 - cz;
        g.triH([mx, -0.3, mz], a, b, b2, CA[i % A.length], CB![j % B.length], CB![(j + 1) % B.length]);
        j++;
      } else {
        const a2 = A[(i + 1) % A.length];
        const mx = (a[0] + a2[0] + b[0]) / 3 - cx, mz = (a[2] + a2[2] + b[2]) / 3 - cz;
        g.triH([mx, -0.3, mz], a, a2, b, CA[i % A.length], CA[(i + 1) % A.length], CB![j % B.length]);
        i++;
      }
    }
  }
  const rim = info.nbOwned.some((o) => !o);
  if (rim) {
    const R1 = ringPts[2];
    for (let h = 0; h < 2; h++) {
      const p = R1[Math.floor(rnd() * R1.length)];
      const ox = p[0] - cx, oz = p[2] - cz;
      const ol = Math.hypot(ox, oz) || 1;
      let x0 = p[0], y0 = p[1], z0 = p[2];
      const len = 0.5 + rnd() * 0.7;
      for (let k = 0; k < 3; k++) {
        const x1 = x0 + (ox / ol) * 0.03 + (rnd() - 0.5) * 0.08, z1 = z0 + (oz / ol) * 0.03 + (rnd() - 0.5) * 0.08, y1 = y0 - len / 3;
        g.spike([x0, y0, z0], [x1, y1, z1], 0.035 * (1 - k / 3) + 0.01, 0.03 * (1 - (k + 1) / 3) + 0.006, 4, C.root, C.root, rnd());
        x0 = x1; y0 = y1; z0 = z1;
      }
    }
  }
  if (t.biome === 'ember') {
    for (let h = 0; h < 2; h++) {
      const k = Math.floor(rnd() * ringPts[1].length);
      const a = ringPts[1][k];
      const b = ringPts[3][Math.floor((k / ringPts[1].length) * ringPts[3].length)];
      const ox = (a[0] - cx) * 0.04, oz = (a[2] - cz) * 0.04;
      g.spike([a[0] + ox, a[1], a[2] + oz], [b[0] + ox, b[1], b[2] + oz], 0.025, 0.012, 4, C.lava2, C.lava, 0, 1.6);
      amb.add([b[0], b[1], b[2]], rgb(0xff8a3a), AMB.halo, rnd(), 0.6, 0.35);
    }
  }
  // crystals hang from frost and spark undersides
  if (t.biome === 'frost' || t.biome === 'spark') {
    const col = t.biome === 'frost' ? rgb(0xa9e2ff) : rgb(0xff9be8);
    const col2 = t.biome === 'frost' ? rgb(0xe8f8ff) : rgb(0xffe27a);
    for (let h = 0; h < 3; h++) {
      const p = ringPts[1][Math.floor(rnd() * ringPts[1].length)];
      const len = 0.35 + rnd() * 0.5;
      g.spike([p[0], p[1] + 0.05, p[2]], [p[0] + (rnd() - 0.5) * 0.15, p[1] - len, p[2] + (rnd() - 0.5) * 0.15], 0.07, 0, 4, col, col2, rnd(), 0.7);
      amb.add([p[0], p[1] - len * 0.6, p[2]], col, AMB.halo, rnd(), 0.5, 0.25);
    }
  }

  props(g, wat, amb, t, cx, cz, rnd, S, fall);
}

type SurfFn = (lx: number, lz: number) => Surf;

/** a random spot on the tile top between radii, as local coords */
function spot(rnd: () => number, r0: number, r1: number): [number, number] {
  const a = rnd() * Math.PI * 2;
  const r = r0 + Math.sqrt(rnd()) * (r1 - r0);
  return [Math.cos(a) * r, Math.sin(a) * r];
}

function tuft(g: Geo, p: V3, c0: RGB, c1: RGB, h: number, rnd: () => number, blades = 4): void {
  for (let b = 0; b < blades; b++) {
    const a = rnd() * Math.PI;
    const ox = (rnd() - 0.5) * 0.06, oz = (rnd() - 0.5) * 0.06;
    const dx = Math.cos(a) * 0.03, dz = Math.sin(a) * 0.03;
    const lean = 0.06 + rnd() * 0.06;
    const la = rnd() * Math.PI * 2;
    const hh = h * (0.7 + rnd() * 0.5);
    g.tri2(
      [p[0] + ox - dx, p[1], p[2] + oz - dz],
      [p[0] + ox + dx, p[1], p[2] + oz + dz],
      [p[0] + ox + Math.cos(la) * lean, p[1] + hh, p[2] + oz + Math.sin(la) * lean],
      c0,
      c0,
      c1,
      [0, 0, 1],
    );
  }
}

function flower(g: Geo, p: V3, petal: RGB, rnd: () => number, h = 0.12): void {
  const stem = rgb(0x4d8a3a);
  const top: V3 = [p[0] + (rnd() - 0.5) * 0.03, p[1] + h, p[2] + (rnd() - 0.5) * 0.03];
  g.tri2([p[0] - 0.008, p[1], p[2]], [p[0] + 0.008, p[1], p[2]], top, stem, stem, stem, [0, 0, 0.8]);
  const n = 5;
  const r = 0.065;
  const ctr = rgb(0xffe066);
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2, a1 = ((i + 0.5) / n) * Math.PI * 2, a2 = ((i + 1) / n) * Math.PI * 2;
    const q0: V3 = [top[0] + Math.cos(a0) * r * 0.3, top[1], top[2] + Math.sin(a0) * r * 0.3];
    const q1: V3 = [top[0] + Math.cos(a1) * r, top[1] + 0.012, top[2] + Math.sin(a1) * r];
    const q2: V3 = [top[0] + Math.cos(a2) * r * 0.3, top[1], top[2] + Math.sin(a2) * r * 0.3];
    g.triH(UP, top, q0, q1, ctr, petal, petal, 0.8);
    g.triH(UP, top, q1, q2, ctr, petal, petal, 0.8);
  }
}

function mushroom(g: Geo, p: V3, cap: RGB, rnd: () => number, glow = 0, s = 1): void {
  const stem = rgb(0xf3e6d2);
  const h = (0.07 + rnd() * 0.05) * s;
  g.spike(p, [p[0], p[1] + h, p[2]], 0.022 * s, 0.018 * s, 5, stem, stem, rnd());
  const top: V3 = [p[0], p[1] + h + 0.05 * s, p[2]];
  const n = 7;
  const r = (0.06 + rnd() * 0.02) * s;
  const under = scaleC(cap, 0.55);
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
    const e0: V3 = [p[0] + Math.cos(a0) * r, p[1] + h - 0.005, p[2] + Math.sin(a0) * r];
    const e1: V3 = [p[0] + Math.cos(a1) * r, p[1] + h - 0.005, p[2] + Math.sin(a1) * r];
    g.triH(UP, top, e0, e1, scaleC(cap, 1.15), cap, cap, 0, glow);
    g.triH([0, -1, 0], [p[0], p[1] + h, p[2]], e0, e1, under, under, under, 0, glow * 0.5);
  }
}

function bush(g: Geo, p: V3, col: RGB, rnd: () => number, berry: number): void {
  const dark = scaleC(col, 0.6);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + rnd();
    const r = 0.07 + rnd() * 0.03;
    const c: V3 = [p[0] + Math.cos(a) * 0.06, p[1] + r * 0.8, p[2] + Math.sin(a) * 0.05];
    g.blob(c, r, r * 0.9, r, mix(col, rgb(0xd8f08a), 0.25), dark, 6, 4, 0.3, rnd);
    if (rnd() < 0.7) g.blob([c[0] + 0.03, c[1] + r * 0.7, c[2] + 0.04], 0.018, 0.018, 0.018, rgb(berry), scaleC(rgb(berry), 0.7), 4, 2, 0, undefined, 0.3);
  }
}

function rock(g: Geo, p: V3, s: number, col: RGB, rnd: () => number, gl = 0): void {
  g.blob([p[0], p[1] + s * 0.25, p[2]], s, s * 0.7, s * 0.85, col, scaleC(col, 0.6), 5, 3, 0.5, rnd, gl);
}

function crystal(g: Geo, p: V3, c0: RGB, c1: RGB, h: number, rnd: () => number, glow: number, n = 4): void {
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2;
    const tilt = i === 0 ? 0.05 : 0.25 + rnd() * 0.35;
    const hh = h * (i === 0 ? 1 : 0.45 + rnd() * 0.4);
    const b: V3 = [p[0] + Math.cos(a) * 0.02, p[1] - 0.02, p[2] + Math.sin(a) * 0.02];
    const tip: V3 = [b[0] + Math.cos(a) * hh * tilt, b[1] + hh, b[2] + Math.sin(a) * hh * tilt];
    const r = 0.045 + hh * 0.1;
    const mid: V3 = [b[0] + (tip[0] - b[0]) * 0.75, b[1] + (tip[1] - b[1]) * 0.75, b[2] + (tip[2] - b[2]) * 0.75];
    g.spike(b, mid, r, r, 6, c0, mix(c0, c1, 0.6), rnd(), glow);
    g.spike(mid, tip, r, 0, 6, mix(c0, c1, 0.6), c1, 0, glow);
  }
}

function pine(g: Geo, p: V3, s: number, rnd: () => number): void {
  const trunk = rgb(0x6b4a36);
  const green = rgb(0x2f6a4f);
  const snow = rgb(0xf4f8ff);
  g.spike(p, [p[0], p[1] + 0.1 * s, p[2]], 0.03 * s, 0.025 * s, 5, trunk, trunk, 0);
  for (let l = 0; l < 3; l++) {
    const y = p[1] + (0.07 + l * 0.11) * s;
    const r = (0.17 - l * 0.045) * s;
    g.spike([p[0], y, p[2]], [p[0], y + 0.2 * s, p[2]], r, 0, 7, green, snow, rnd());
  }
}

function lily(g: Geo, p: V3, rnd: () => number, flower2: boolean): void {
  const c = rgb(0x5daa4a), c2 = rgb(0x7fc860);
  const r = 0.07 + rnd() * 0.04;
  const notch = rnd() * Math.PI * 2;
  const n = 9;
  for (let i = 0; i < n; i++) {
    const a0 = notch + 0.5 + (i / n) * (Math.PI * 2 - 1), a1 = notch + 0.5 + ((i + 1) / n) * (Math.PI * 2 - 1);
    g.triH(UP, p, [p[0] + Math.cos(a0) * r, p[1], p[2] + Math.sin(a0) * r], [p[0] + Math.cos(a1) * r, p[1], p[2] + Math.sin(a1) * r], c2, c, c);
  }
  if (flower2) {
    const pink = rgb(0xff9ec8), white = rgb(0xfff0f6);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      g.tri2([p[0], p[1] + 0.01, p[2]], [p[0] + Math.cos(a) * 0.045, p[1] + 0.05, p[2] + Math.sin(a) * 0.045], [p[0] + Math.cos(a + 0.6) * 0.03, p[1] + 0.035, p[2] + Math.sin(a + 0.6) * 0.03], white, pink, pink, 0, 0.15);
    }
  }
}

function reed(g: Geo, p: V3, rnd: () => number): void {
  const stem = rgb(0x6e9a45), head = rgb(0x7a4a2e);
  const h = 0.2 + rnd() * 0.12;
  const lx = (rnd() - 0.5) * 0.06, lz = (rnd() - 0.5) * 0.06;
  g.tri2([p[0] - 0.01, p[1], p[2]], [p[0] + 0.01, p[1], p[2]], [p[0] + lx, p[1] + h, p[2] + lz], stem, stem, stem, [0, 0, 1]);
  if (rnd() < 0.6) g.spike([p[0] + lx * 0.8, p[1] + h * 0.75, p[2] + lz * 0.8], [p[0] + lx, p[1] + h * 0.98, p[2] + lz], 0.016, 0.012, 4, head, head, 0, 0, 0.9);
}

/** a glowing crack or vein: a thin ribbon wandering over the top */
function vein(g: Geo, S: SurfFn, cx: number, cz: number, rnd: () => number, c0: RGB, c1: RGB, width: number, glow: number, start: [number, number], steps: number, amb?: AmbientList): void {
  let [x, z] = start;
  let a = rnd() * Math.PI * 2;
  let w = width;
  for (let s = 0; s < steps; s++) {
    a += (rnd() - 0.5) * 1.4;
    const len = 0.1 + rnd() * 0.1;
    let nx = x + Math.cos(a) * len, nz = z + Math.sin(a) * len;
    if (Math.hypot(nx, nz) > 0.7) {
      a += Math.PI * 0.7;
      nx = x + Math.cos(a) * len;
      nz = z + Math.sin(a) * len;
    }
    const w1 = w * 0.8;
    const px = -Math.sin(a), pz = Math.cos(a);
    const y0 = S(x, z).y + 0.006, y1 = S(nx, nz).y + 0.006;
    g.quadH(
      UP,
      [cx + x + px * w, y0, cz + z + pz * w],
      [cx + nx + px * w1, y1, cz + nz + pz * w1],
      [cx + nx - px * w1, y1, cz + nz - pz * w1],
      [cx + x - px * w, y0, cz + z - pz * w],
      c1,
      c0,
      c0,
      c1,
      0,
      glow,
    );
    if (amb && s % 2 === 0) amb.add([cx + x, y0 + 0.02, cz + z], c0, AMB.halo, rnd(), 0.55, 0.3);
    x = nx;
    z = nz;
    w = w1;
  }
}

function props(g: Geo, wat: WaterGeo, amb: AmbientList, t: Tile, cx: number, cz: number, rnd: () => number, S: SurfFn, fall: number | null): void {
  const at = (lx: number, lz: number, dy = 0): V3 => [cx + lx, S(lx, lz).y + dy, cz + lz];
  const b = t.biome;
  if (b === 'plain' || b === 'moss') {
    const grass = b === 'moss' ? [rgb(0x2f7a36), rgb(0x8ad06a)] : [rgb(0x6d9e3a), rgb(0xd6e486)];
    const n = b === 'moss' ? 18 : 10;
    for (let i = 0; i < n; i++) {
      const [lx, lz] = spot(rnd, 0.12, 0.78);
      tuft(g, at(lx, lz, -0.005), grass[0], grass[1], b === 'moss' ? 0.17 : 0.14, rnd, b === 'moss' ? 5 : 4);
    }
    const fl = b === 'moss' ? [0xff8fc4, 0xc59bff, 0xffffff] : [0xfff27a, 0xffffff, 0xffb46b];
    const nf = b === 'moss' ? 5 : 6;
    for (let i = 0; i < nf; i++) {
      const [lx, lz] = spot(rnd, 0.35, 0.78);
      flower(g, at(lx, lz), rgb(fl[Math.floor(rnd() * fl.length)]), rnd, 0.1 + rnd() * 0.08);
    }
    if (rnd() < (b === 'moss' ? 0.8 : 0.6)) {
      const [bx, bz] = spot(rnd, 0.6, 0.72);
      bush(g, at(bx, bz, -0.02), b === 'moss' ? rgb(0x3f8f45) : rgb(0x6fae48), rnd, b === 'moss' ? 0xff6f8f : 0xfff0a0);
    }
    if (b === 'moss') {
      const [mx, mz] = spot(rnd, 0.5, 0.72);
      for (let i = 0; i < 3; i++) {
        const glow = i === 0;
        const p = at(mx + (rnd() - 0.5) * 0.14, mz + (rnd() - 0.5) * 0.14);
        mushroom(g, p, glow ? rgb(0x5fe0d0) : rgb(0xe8574a), rnd, glow ? 0.9 : 0, glow ? 1.1 : 0.8 + rnd() * 0.4);
        if (glow) amb.add([p[0], p[1] + 0.14, p[2]], rgb(0x5fe0d0), AMB.halo, rnd(), 1.1, 0.4);
      }
      const [rx, rz] = spot(rnd, 0.55, 0.72);
      rock(g, at(rx, rz, -0.02), 0.09, rgb(0x6b8a5a), rnd);
      for (let i = 0; i < 3; i++) amb.add(at(...spot(rnd, 0.2, 0.7), 0.35), rgb(0xd8ff7a), AMB.firefly, rnd(), 0.28, 0.9);
    } else {
      if (rnd() < 0.7) {
        const [rx, rz] = spot(rnd, 0.55, 0.75);
        rock(g, at(rx, rz, -0.02), 0.06 + rnd() * 0.04, rgb(0x9c9488), rnd);
      }
      if (rnd() < 0.6) amb.add(at(...spot(rnd, 0.2, 0.7), 0.4), rgb(0xfff09a), AMB.firefly, rnd(), 0.26, 0.8);
    }
  } else if (b === 'tide') {
    // water disc over the sunk pool
    const N = 24;
    const R = 0.56;
    const y = POOL_Y;
    for (let i = 0; i < N; i++) {
      const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2;
      const p0: V3 = [cx, y, cz], p1: V3 = [cx + Math.cos(a1) * R, y, cz + Math.sin(a1) * R], p2: V3 = [cx + Math.cos(a0) * R, y, cz + Math.sin(a0) * R];
      wat.v(p0, 0, 0, 0);
      wat.v(p1, 0, Math.cos(a1) * R, Math.sin(a1) * R);
      wat.v(p2, 0, Math.cos(a0) * R, Math.sin(a0) * R);
    }
    for (let i = 0; i < 3; i++) {
      const [lx, lz] = spot(rnd, 0.12, 0.36);
      lily(g, [cx + lx, y + 0.004, cz + lz], rnd, i === 0);
    }
    for (let i = 0; i < 5; i++) {
      const a = rnd() * Math.PI * 2;
      if (fall !== null && Math.abs(Math.atan2(Math.sin(a - sideAng(fall)), Math.cos(a - sideAng(fall)))) < 0.6) continue;
      const r = 0.52 + rnd() * 0.12;
      const base = at(Math.cos(a) * r, Math.sin(a) * r, -0.01);
      for (let k = 0; k < 3; k++) reed(g, [base[0] + (rnd() - 0.5) * 0.06, base[1], base[2] + (rnd() - 0.5) * 0.06], rnd);
    }
    for (let i = 0; i < 4; i++) {
      const [lx, lz] = spot(rnd, 0.62, 0.78);
      rock(g, at(lx, lz, -0.01), 0.03 + rnd() * 0.03, rgb(rnd() < 0.5 ? 0xb8a89a : 0xe6d6c4), rnd);
    }
    if (rnd() < 0.6) {
      // a starfish on the sand
      const [lx, lz] = spot(rnd, 0.64, 0.76);
      const p = at(lx, lz, 0.008);
      const o = rgb(0xff8a5c);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + rnd();
        g.triH(UP, p, [p[0] + Math.cos(a + 0.5) * 0.02, p[1], p[2] + Math.sin(a + 0.5) * 0.02], [p[0] + Math.cos(a) * 0.06, p[1], p[2] + Math.sin(a) * 0.06], o);
        g.triH(UP, p, [p[0] + Math.cos(a) * 0.06, p[1], p[2] + Math.sin(a) * 0.06], [p[0] + Math.cos(a - 0.5) * 0.02, p[1], p[2] + Math.sin(a - 0.5) * 0.02], o);
      }
    }
    for (let i = 0; i < 2; i++) amb.add([cx + (rnd() - 0.5) * 0.6, y + 0.02, cz + (rnd() - 0.5) * 0.6], rgb(0xffffff), AMB.twinkle, rnd(), 0.5, 0.8);
    if (fall !== null) waterfall(wat, amb, cx, cz, fall, rnd);
  } else if (b === 'ember') {
    for (let i = 0; i < 3; i++) vein(g, S, cx, cz, rnd, C.lava2, C.lava, 0.065, 2.0, spot(rnd, 0.05, 0.45), 4 + Math.floor(rnd() * 3), amb);
    for (let i = 0; i < 3; i++) {
      const [lx, lz] = spot(rnd, 0.55, 0.76);
      const p = at(lx, lz, -0.02);
      const h = 0.12 + rnd() * 0.16;
      g.spike(p, [p[0] + (rnd() - 0.5) * 0.05, p[1] + h, p[2] + (rnd() - 0.5) * 0.05], 0.06 + rnd() * 0.03, 0, 5, rgb(0x2a1e28), rgb(0xff7a3a), rnd(), 0, 0);
    }
    const [px, pz] = spot(rnd, 0.15, 0.35);
    const pp = at(px, pz, 0.004);
    g.blob(pp, 0.16, 0.012, 0.13, rgb(0x2a1d24), rgb(0x2a1d24), 8, 2);
    g.blob([pp[0], pp[1] + 0.006, pp[2]], 0.12, 0.012, 0.095, C.lava2, C.lava, 8, 2, 0, undefined, 2.0);
    amb.add([pp[0], pp[1] + 0.05, pp[2]], rgb(0xff7a2a), AMB.halo, rnd(), 1.4, 0.6);
    const [vx, vz] = spot(rnd, 0.5, 0.7);
    const vp = at(vx, vz, -0.02);
    g.spike(vp, [vp[0], vp[1] + 0.1, vp[2]], 0.13, 0.05, 7, rgb(0x3a2a30), rgb(0x553b3a), rnd());
    g.blob([vp[0], vp[1] + 0.1, vp[2]], 0.045, 0.012, 0.045, C.lava2, C.lava, 6, 2, 0, undefined, 1.8);
    amb.add([vp[0], vp[1] + 0.15, vp[2]], rgb(0xff8a3a), AMB.halo, rnd(), 1.3, 0.55);
    for (let i = 0; i < 4; i++) amb.add([vp[0], vp[1] + 0.1, vp[2]], rgb(0xffb050), AMB.ember, rnd(), 0.3, 1);
    for (let i = 0; i < 4; i++) amb.add(at(...spot(rnd, 0.1, 0.6), 0.02), rgb(0xff9040), AMB.ember, rnd(), 0.26, 0.9);
    for (let i = 0; i < 3; i++) {
      const [lx, lz] = spot(rnd, 0.6, 0.78);
      rock(g, at(lx, lz, -0.01), 0.04 + rnd() * 0.03, rgb(0x2e2430), rnd);
    }
  } else if (b === 'frost') {
    const ice0 = rgb(0x8fd3f5), ice1 = rgb(0xf2fbff);
    for (let i = 0; i < 2; i++) {
      const [lx, lz] = spot(rnd, 0.5, 0.72);
      const p = at(lx, lz, -0.01);
      crystal(g, p, ice0, ice1, 0.28 + rnd() * 0.16, rnd, 0.35);
      amb.add([p[0], p[1] + 0.15, p[2]], rgb(0xbfefff), AMB.halo, rnd(), 0.8, 0.3);
    }
    if (rnd() < 0.8) {
      const [lx, lz] = spot(rnd, 0.6, 0.72);
      pine(g, at(lx, lz, -0.02), 0.9 + rnd() * 0.4, rnd);
    }
    for (let i = 0; i < 3; i++) {
      const [lx, lz] = spot(rnd, 0.3, 0.75);
      rock(g, at(lx, lz, -0.015), 0.05 + rnd() * 0.04, rgb(0xe6eefc), rnd);
    }
    for (let i = 0; i < 5; i++) amb.add(at(...spot(rnd, 0.05, 0.75), 0.05), rgb(0xffffff), AMB.snow, rnd(), 0.22, 0.85);
    for (let i = 0; i < 2; i++) amb.add(at(...spot(rnd, 0.2, 0.7), 0.04), rgb(0xd8f4ff), AMB.twinkle, rnd(), 0.55, 1);
  } else if (b === 'spark') {
    for (let i = 0; i < 3; i++) vein(g, S, cx, cz, rnd, rgb(0xf4dcff), rgb(0xc69aff), 0.03, 1.0, spot(rnd, 0.05, 0.5), 5);
    const cols: [number, number][] = [
      [0xffd84a, 0xfff6c8],
      [0xff8ad8, 0xffe0f6],
      [0x9ad8ff, 0xf2fbff],
    ];
    for (let i = 0; i < 3; i++) {
      const [lx, lz] = spot(rnd, 0.52, 0.74);
      const p = at(lx, lz, -0.01);
      const [c0, c1] = cols[i % cols.length];
      crystal(g, p, rgb(c0), rgb(c1), 0.26 + rnd() * 0.18, rnd, 0.85, 3 + Math.floor(rnd() * 2));
      amb.add([p[0], p[1] + 0.14, p[2]], rgb(c0), AMB.halo, rnd(), 1.0, 0.4);
    }
    for (let i = 0; i < 4; i++) amb.add(at(...spot(rnd, 0.1, 0.75), 0.1 + rnd() * 0.3), rgb(0xfff0a0), AMB.twinkle, rnd(), 0.5, 1);
    for (let i = 0; i < 3; i++) {
      const [lx, lz] = spot(rnd, 0.3, 0.75);
      rock(g, at(lx, lz, -0.01), 0.04, rgb(0x8a6ad0), rnd, 0.1);
    }
  }
}

function waterfall(wat: WaterGeo, amb: AmbientList, cx: number, cz: number, side: number, rnd: () => number): void {
  const a = sideAng(side);
  const ox = Math.cos(a), oz = Math.sin(a);
  const px = -oz, pz = ox;
  // (distance out from the centre, height, half width)
  const path: [number, number, number][] = [
    [0.42, POOL_Y + 0.002, 0.08],
    [TILE_IN - 0.02, -0.075, 0.075],
    [TILE_IN + 0.06, -0.13, 0.08],
    [TILE_IN + 0.12, -0.35, 0.09],
    [TILE_IN + 0.18, -0.8, 0.11],
    [TILE_IN + 0.24, -1.5, 0.13],
    [TILE_IN + 0.29, -2.4, 0.15],
    [TILE_IN + 0.32, -3.4, 0.18],
  ];
  let along = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const [d0, y0, w0] = path[i];
    const [d1, y1, w1] = path[i + 1];
    const seg = Math.hypot(d1 - d0, y1 - y0);
    const a0 = along, a1 = along + seg;
    const L0: V3 = [cx + ox * d0 + px * w0, y0, cz + oz * d0 + pz * w0];
    const R0: V3 = [cx + ox * d0 - px * w0, y0, cz + oz * d0 - pz * w0];
    const L1: V3 = [cx + ox * d1 + px * w1, y1, cz + oz * d1 + pz * w1];
    const R1: V3 = [cx + ox * d1 - px * w1, y1, cz + oz * d1 - pz * w1];
    wat.v(L0, 1, -0.5, a0); wat.v(R0, 1, 0.5, a0); wat.v(R1, 1, 0.5, a1);
    wat.v(L0, 1, -0.5, a0); wat.v(R1, 1, 0.5, a1); wat.v(L1, 1, -0.5, a1);
    along = a1;
  }
  const [dl, yl] = path[path.length - 3];
  for (let i = 0; i < 5; i++)
    amb.add([cx + ox * (dl + 0.1) + (rnd() - 0.5) * 0.3, yl - 0.2 - rnd() * 0.6, cz + oz * (dl + 0.1) + (rnd() - 0.5) * 0.3], rgb(0xe8f6ff), AMB.mist, rnd(), 1.2, 0.18);
  amb.add([cx + ox * (TILE_IN + 0.08), -0.12, cz + oz * (TILE_IN + 0.08)], rgb(0xffffff), AMB.twinkle, rnd(), 0.5, 0.9);
}

/** a little floating nursery islet (local space, top at y 0) with a row of straw nests; returns nest spots */
export function buildNursery(g: Geo, nests: number): V3[] {
  const straw = rgb(0xe8c477), straw2 = rgb(0xc49a4e);
  const grass = rgb(0x9ccc5a), grass2 = rgb(0x6a9a3a);
  const spacing = 0.66;
  const n = Math.max(1, nests);
  const rx = (n * spacing) / 2 + 0.42;
  const rz = 0.62;
  const rnd = seeded(n * 31 + 7);
  const N = 14;
  const rim: V3[] = [];
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    rim.push([Math.cos(a) * rx * (0.95 + rnd() * 0.08), -0.02, Math.sin(a) * rz * (0.95 + rnd() * 0.08)]);
  }
  const ctr: V3 = [0, 0.02, 0];
  for (let i = 0; i < N; i++) g.triH(UP, ctr, rim[i], rim[(i + 1) % N], grass, mix(grass, grass2, 0.4), mix(grass, grass2, 0.4));
  const lip: V3[] = rim.map((p) => [p[0] * 1.02, -0.12, p[2] * 1.02]);
  const mid: V3[] = rim.map((p) => [p[0] * 0.7 + (rnd() - 0.5) * 0.1, -0.5 - rnd() * 0.15, p[2] * 0.7]);
  const low: V3[] = rim.map((p) => [p[0] * 0.35, -0.95 - rnd() * 0.2, p[2] * 0.35]);
  const tip: V3 = [0, -1.5, 0];
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    const out: V3 = [rim[i][0] + rim[j][0], 0, rim[i][2] + rim[j][2]];
    g.quadH(out, rim[i], rim[j], lip[j], lip[i], grass2, grass2, C.earth, C.earth);
    g.quadH(out, lip[i], lip[j], mid[j], mid[i], C.earth, C.earth, C.rock1, C.rock1);
    g.quadH(out, mid[i], mid[j], low[j], low[i], C.rock1, C.rock1, C.rock2, C.rock2);
    g.triH(out, low[i], low[j], tip, C.rock2, C.rock2, C.rock3);
  }
  for (let i = 0; i < 6; i++) {
    const a = rnd() * Math.PI * 2;
    tuft(g, [Math.cos(a) * rx * 0.85, 0, Math.sin(a) * rz * 0.8], rgb(0x6d9e3a), rgb(0xd6e486), 0.09, rnd, 3);
  }
  const out: V3[] = [];
  for (let i = 0; i < n; i++) {
    const nx = -((n - 1) * spacing) / 2 + i * spacing;
    const k = 9;
    for (let j = 0; j < k; j++) {
      const a = (j / k) * Math.PI * 2;
      g.blob([nx + Math.cos(a) * 0.19, 0.05, Math.sin(a) * 0.16], 0.08, 0.05, 0.065, straw, straw2, 5, 2, 0.4, rnd);
    }
    g.blob([nx, 0.03, 0], 0.17, 0.025, 0.14, straw2, straw2, 6, 2);
    out.push([nx, 0.04, 0]);
  }
  return out;
}

/** distant floating islets around the scene */
export function buildIslets(g: Geo): void {
  const rnd = seeded(4242);
  const spots: [number, number, number, number][] = [
    [-15, -2.5, -20, 1.6],
    [17, -4, -16, 1.2],
    [-22, -6, -4, 1.0],
    [24, -3, -30, 1.8],
    [6, -7, -34, 1.1],
    [-30, -1, -36, 1.5],
  ];
  const grass = rgb(0x8ec45c), grass2 = rgb(0x5d9a48);
  for (const [x, y, z, s] of spots) {
    const n = 7;
    const top: V3[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rnd();
      const r = s * (0.8 + rnd() * 0.4);
      top.push([x + Math.cos(a) * r, y + (rnd() - 0.5) * 0.1 * s, z + Math.sin(a) * r * 0.8]);
    }
    const ctr: V3 = [x, y + 0.08 * s, z];
    for (let i = 0; i < n; i++) g.triH(UP, ctr, top[i], top[(i + 1) % n], grass, grass2, grass2);
    const mid: V3[] = top.map((p) => [x + (p[0] - x) * 0.6, y - 1.0 * s, z + (p[2] - z) * 0.6]);
    const tip: V3 = [x + (rnd() - 0.5) * s, y - 2.4 * s, z];
    for (let i = 0; i < n; i++) {
      const a = top[i], b = top[(i + 1) % n], c = mid[i], d = mid[(i + 1) % n];
      const out: V3 = [(a[0] + b[0]) / 2 - x, 0, (a[2] + b[2]) / 2 - z];
      g.quadH(out, a, b, d, c, C.earth, C.earth, C.rock1, C.rock1);
      g.triH(out, c, d, tip, C.rock1, C.rock1, C.rock3);
    }
    if (rnd() < 0.8) {
      const tx = x + (rnd() - 0.5) * s * 0.6, tz = z + (rnd() - 0.5) * s * 0.4;
      g.spike([tx, y, tz], [tx, y + 0.5 * s, tz], 0.08 * s, 0.06 * s, 5, rgb(0x6b4a36), rgb(0x6b4a36));
      g.blob([tx, y + 0.75 * s, tz], 0.4 * s, 0.35 * s, 0.4 * s, rgb(0xf0a3b8), rgb(0xc0708c), 6, 3, 0.4, rnd);
    }
  }
}

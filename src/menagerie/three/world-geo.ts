import * as THREE from 'three';

export type V3 = [number, number, number];
export type RGB = [number, number, number];

const tmp = new THREE.Color();

/** srgb hex → linear rgb triple */
export function rgb(hex: number): RGB {
  tmp.setHex(hex);
  return [tmp.r, tmp.g, tmp.b];
}

export const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const scaleC = (a: RGB, k: number): RGB => [a[0] * k, a[1] * k, a[2] * k];

/** growable flat-shaded triangle soup with colour, sway and glow per vertex */
export class Geo {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  sway: number[] = [];
  glow: number[] = [];

  /** one triangle, counter-clockwise seen from its front */
  tri(a: V3, b: V3, c: V3, ca: RGB, cb: RGB = ca, cc: RGB = ca, sw: V3 | number = 0, gl: V3 | number = 0): void {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    this.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    this.nor.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    this.col.push(ca[0], ca[1], ca[2], cb[0], cb[1], cb[2], cc[0], cc[1], cc[2]);
    if (typeof sw === 'number') this.sway.push(sw, sw, sw);
    else this.sway.push(sw[0], sw[1], sw[2]);
    if (typeof gl === 'number') this.glow.push(gl, gl, gl);
    else this.glow.push(gl[0], gl[1], gl[2]);
  }

  /** a triangle wound so its normal points along `h` */
  triH(h: V3, a: V3, b: V3, c: V3, ca: RGB, cb: RGB = ca, cc: RGB = ca, sw: V3 | number = 0, gl: V3 | number = 0): void {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const d = (uy * vz - uz * vy) * h[0] + (uz * vx - ux * vz) * h[1] + (ux * vy - uy * vx) * h[2];
    if (d >= 0) this.tri(a, b, c, ca, cb, cc, sw, gl);
    else this.tri(a, c, b, ca, cc, cb, typeof sw === 'number' ? sw : [sw[0], sw[2], sw[1]], typeof gl === 'number' ? gl : [gl[0], gl[2], gl[1]]);
  }

  /** a quad wound so its normal points along `h` */
  quadH(h: V3, a: V3, b: V3, c: V3, d: V3, ca: RGB, cb: RGB = ca, cc: RGB = cb, cd: RGB = ca, sw = 0, gl = 0): void {
    this.triH(h, a, b, c, ca, cb, cc, sw, gl);
    this.triH(h, a, c, d, ca, cc, cd, sw, gl);
  }

  /** a quad a-b-c-d (ccw) */
  quad(a: V3, b: V3, c: V3, d: V3, ca: RGB, cb: RGB = ca, cc: RGB = cb, cd: RGB = ca, sw = 0, gl = 0): void {
    this.tri(a, b, c, ca, cb, cc, sw, gl);
    this.tri(a, c, d, ca, cc, cd, sw, gl);
  }

  /** both faces of a thin card */
  tri2(a: V3, b: V3, c: V3, ca: RGB, cb: RGB = ca, cc: RGB = ca, sw: V3 | number = 0, gl: V3 | number = 0): void {
    this.tri(a, b, c, ca, cb, cc, sw, gl);
    const s2: V3 | number = typeof sw === 'number' ? sw : [sw[0], sw[2], sw[1]];
    const g2: V3 | number = typeof gl === 'number' ? gl : [gl[0], gl[2], gl[1]];
    this.tri(a, c, b, ca, cc, cb, s2, g2);
  }

  /** a tapered prism (n sides) from base centre to tip, optional cut top radius; works in any direction */
  spike(base: V3, tip: V3, r0: number, r1: number, n: number, c0: RGB, c1: RGB, rot = 0, gl = 0, sw = 0): void {
    const ax: V3 = [tip[0] - base[0], tip[1] - base[1], tip[2] - base[2]];
    const al = Math.hypot(ax[0], ax[1], ax[2]) || 1;
    const A: V3 = [ax[0] / al, ax[1] / al, ax[2] / al];
    // two perpendiculars to the axis
    const ref: V3 = Math.abs(A[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let P: V3 = [A[1] * ref[2] - A[2] * ref[1], A[2] * ref[0] - A[0] * ref[2], A[0] * ref[1] - A[1] * ref[0]];
    const pl = Math.hypot(P[0], P[1], P[2]);
    P = [P[0] / pl, P[1] / pl, P[2] / pl];
    const Q: V3 = [A[1] * P[2] - A[2] * P[1], A[2] * P[0] - A[0] * P[2], A[0] * P[1] - A[1] * P[0]];
    const dir = (k: number): V3 => {
      const a = rot + (k / n) * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a);
      return [P[0] * c + Q[0] * s, P[1] * c + Q[1] * s, P[2] * c + Q[2] * s];
    };
    const at = (p: V3, d: V3, r: number): V3 => [p[0] + d[0] * r, p[1] + d[1] * r, p[2] + d[2] * r];
    for (let k = 0; k < n; k++) {
      const d0 = dir(k), d1 = dir(k + 1), dm = dir(k + 0.5);
      const a0 = at(base, d0, r0), a1 = at(base, d1, r0);
      if (r1 <= 0) this.triH(dm, a0, a1, tip, c0, c0, c1, [0, 0, sw], gl);
      else {
        const b0 = at(tip, d0, r1), b1 = at(tip, d1, r1);
        this.quadH(dm, a0, a1, b1, b0, c0, c0, c1, c1, 0, gl);
        this.triH(A, b0, b1, tip, c1, c1, c1, sw, gl);
      }
    }
  }

  /** a squashed low-poly ball */
  blob(c: V3, rx: number, ry: number, rz: number, col: RGB, col2: RGB, seg = 6, rings = 4, jit = 0, rnd?: () => number, gl = 0): void {
    const pts: V3[][] = [];
    for (let j = 0; j <= rings; j++) {
      const ph = (j / rings) * Math.PI;
      const row: V3[] = [];
      for (let i = 0; i < seg; i++) {
        const th = (i / seg) * Math.PI * 2;
        const k = 1 + (jit && rnd && j > 0 && j < rings ? (rnd() - 0.5) * jit : 0);
        row.push([c[0] + Math.sin(ph) * Math.cos(th) * rx * k, c[1] + Math.cos(ph) * ry * k, c[2] + Math.sin(ph) * Math.sin(th) * rz * k]);
      }
      pts.push(row);
    }
    for (let j = 0; j < rings; j++) {
      const ca = mix(col2, col, 1 - j / rings), cb = mix(col2, col, 1 - (j + 1) / rings);
      for (let i = 0; i < seg; i++) {
        const a = pts[j][i], b = pts[j][(i + 1) % seg], cc = pts[j + 1][i], d = pts[j + 1][(i + 1) % seg];
        if (j > 0) this.tri(a, b, cc, ca, ca, cb, 0, gl);
        if (j < rings - 1) this.tri(b, d, cc, ca, cb, cb, 0, gl);
      }
    }
  }

  get count(): number {
    return this.pos.length / 3;
  }

  /** appends another geo shifted by (dx, dy, dz) */
  append(g: Geo, dx = 0, dy = 0, dz = 0): void {
    for (let i = 0; i < g.pos.length; i += 3) this.pos.push(g.pos[i] + dx, g.pos[i + 1] + dy, g.pos[i + 2] + dz);
    for (const v of g.nor) this.nor.push(v);
    for (const v of g.col) this.col.push(v);
    for (const v of g.sway) this.sway.push(v);
    for (const v of g.glow) this.glow.push(v);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aSway', new THREE.Float32BufferAttribute(this.sway, 1));
    g.setAttribute('aGlow', new THREE.Float32BufferAttribute(this.glow, 1));
    g.computeBoundingSphere();
    return g;
  }
}

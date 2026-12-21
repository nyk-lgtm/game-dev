import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

export type V3 = [number, number, number];

/** per-vertex surface: skin 1 = coat (pattern, marking), 0.5 = bare skin; glow emissive 0..1; gloss 0..1; soft = fuzz */
export interface Look {
  skin?: number;
  glow?: number;
  gloss?: number;
  soft?: number;
  /** goes into the translucent group */
  glass?: boolean;
}

/** per-vertex paint hook: local = the primitive's own coords before the matrix */
export type Paint = (local: THREE.Vector3, out: { c: THREE.Color; glow: number }) => void;

const _p = new THREE.Vector3();
const _n = new THREE.Vector3();
const _nm = new THREE.Matrix3();
const _out = { c: new THREE.Color(), glow: 0 };

export class Builder {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  mat: number[] = [];
  bone: number[] = [];
  opaque: number[] = [];
  glass: number[] = [];

  get tris(): number {
    return (this.opaque.length + this.glass.length) / 3;
  }

  /** appends a primitive transformed by m, bound rigidly to one bone; disposes geo */
  add(geo: THREE.BufferGeometry, m: THREE.Matrix4, color: THREE.Color, bone: number, look: Look = {}, paint?: Paint): void {
    const P = geo.getAttribute('position');
    const N = geo.getAttribute('normal');
    _nm.getNormalMatrix(m);
    const base = this.pos.length / 3;
    const skin = look.skin ?? 0, gloss = look.gloss ?? 0.5, soft = look.soft ?? 0;
    for (let i = 0; i < P.count; i++) {
      _p.fromBufferAttribute(P, i);
      _out.c.copy(color);
      _out.glow = look.glow ?? 0;
      if (paint) paint(_p, _out);
      _p.applyMatrix4(m);
      _n.fromBufferAttribute(N, i).applyMatrix3(_nm).normalize();
      this.pos.push(_p.x, _p.y, _p.z);
      this.nor.push(_n.x, _n.y, _n.z);
      this.col.push(_out.c.r, _out.c.g, _out.c.b);
      this.mat.push(skin, _out.glow, gloss, soft);
      this.bone.push(bone, 0, 0, 0);
    }
    const flip = m.determinant() < 0;
    const out = look.glass ? this.glass : this.opaque;
    const I = geo.getIndex();
    const n = I ? I.count : P.count;
    for (let i = 0; i < n; i += 3) {
      const a = I ? I.getX(i) : i, b = I ? I.getX(i + 1) : i + 1, c = I ? I.getX(i + 2) : i + 2;
      if (flip) out.push(base + a, base + c, base + b);
      else out.push(base + a, base + b, base + c);
    }
    geo.dispose();
  }

  build(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    geo.setAttribute('aCol', new THREE.Float32BufferAttribute(this.col, 3));
    geo.setAttribute('aMat', new THREE.Float32BufferAttribute(this.mat, 4));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.bone, 4));
    const w = new Float32Array(this.bone.length);
    for (let i = 0; i < w.length; i += 4) w[i] = 1;
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(w, 4));
    const idx = this.opaque.concat(this.glass);
    geo.setIndex(this.pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
    geo.addGroup(0, this.opaque.length, 0);
    if (this.glass.length) geo.addGroup(this.opaque.length, this.glass.length, 1);
    return geo;
  }
}

// ---------------------------------------------------------------- matrices

const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _z = new THREE.Vector3();
const _up = new THREE.Vector3();

/** translate · rotate (xyz euler) · scale */
export function mat(p: V3, r: V3 = [0, 0, 0], s: V3 | number = 1): THREE.Matrix4 {
  _e.set(r[0], r[1], r[2]);
  _q.setFromEuler(_e);
  const ss = typeof s === 'number' ? _s.set(s, s, s) : _s.set(s[0], s[1], s[2]);
  return new THREE.Matrix4().compose(_v.set(p[0], p[1], p[2]), _q, ss);
}

/** frame whose +z points along dir with +y as close to up as possible */
export function aim(p: V3, dir: V3, s: V3 | number = 1, up: V3 = [0, 1, 0], roll = 0): THREE.Matrix4 {
  _z.set(dir[0], dir[1], dir[2]).normalize();
  _up.set(up[0], up[1], up[2]);
  if (Math.abs(_z.dot(_up)) > 0.999) _up.set(0, 0, -1);
  const m = new THREE.Matrix4().lookAt(_z, _v.set(0, 0, 0), _up);
  if (roll) m.multiply(new THREE.Matrix4().makeRotationZ(roll));
  const ss = typeof s === 'number' ? _s.set(s, s, s) : _s.set(s[0], s[1], s[2]);
  m.scale(ss);
  m.setPosition(p[0], p[1], p[2]);
  return m;
}

// ---------------------------------------------------------------- primitives

/** welds seams so deformed shapes shade smoothly */
export function smooth(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  geo.deleteAttribute('uv');
  geo.deleteAttribute('normal');
  const out = mergeVertices(geo, 1e-4);
  geo.dispose();
  out.computeVertexNormals();
  return out;
}

export function deform(geo: THREE.BufferGeometry, fn: (v: THREE.Vector3) => void): THREE.BufferGeometry {
  const P = geo.getAttribute('position');
  for (let i = 0; i < P.count; i++) {
    _p.fromBufferAttribute(P, i);
    fn(_p);
    P.setXYZ(i, _p.x, _p.y, _p.z);
  }
  return smooth(geo);
}

const balls = new Map<number, THREE.BufferGeometry>();

/** a shared unit sphere: read it, never bend it */
export function ball(w = 12, h = 8): THREE.BufferGeometry {
  let g = balls.get(w * 100 + h);
  if (!g) balls.set(w * 100 + h, (g = new THREE.SphereGeometry(1, w, h)));
  return g;
}

/** front half of a unit sphere (+z), for things set into a surface */
export function cap(w = 10, h = 4): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, w, h, 0, Math.PI * 2, 0, Math.PI / 2);
  g.deleteAttribute('uv');
  return g.rotateX(Math.PI / 2);
}

/** a flat disc facing +z */
export function disc(n = 8): THREE.BufferGeometry {
  const g = new THREE.CircleGeometry(1, n);
  g.deleteAttribute('uv');
  return g;
}

/** a unit sphere reshaped by fn, with seam-consistent normals (no vertex welding needed) */
export function sphereDeform(w: number, h: number, fn: (v: THREE.Vector3) => void): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, w, h);
  g.deleteAttribute('uv');
  const P = g.getAttribute('position');
  for (let i = 0; i < P.count; i++) {
    _p.fromBufferAttribute(P, i);
    fn(_p);
    P.setXYZ(i, _p.x, _p.y, _p.z);
  }
  g.computeVertexNormals();
  const N = g.getAttribute('normal');
  const row = w + 1;
  // the u=0 and u=1 columns are the same points, as are each pole's row
  for (let y = 0; y <= h; y++) {
    const a = y * row, b = y * row + w;
    _n.fromBufferAttribute(N, a).add(_v.fromBufferAttribute(N, b)).normalize();
    N.setXYZ(a, _n.x, _n.y, _n.z);
    N.setXYZ(b, _n.x, _n.y, _n.z);
  }
  for (const y of [0, h]) {
    _n.set(0, 0, 0);
    for (let x = 0; x <= w; x++) _n.add(_v.fromBufferAttribute(N, y * row + x));
    _n.normalize();
    for (let x = 0; x <= w; x++) N.setXYZ(y * row + x, _n.x, _n.y, _n.z);
  }
  return g;
}

/** unit sphere pushed out into soft lumps (fur, cloud) */
export function lumpy(w: number, h: number, n: number, amt: number, seed: number, post?: (v: THREE.Vector3) => void): THREE.BufferGeometry {
  const dirs: number[] = [];
  let s = seed;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < n; i++) {
    // fibonacci sphere with a little jitter so lumps don't line up
    const y = 1 - ((i + 0.5) / n) * 2;
    const rad = Math.sqrt(1 - y * y);
    const a = i * 2.39996 + r() * 0.5;
    dirs.push(Math.cos(a) * rad, y, Math.sin(a) * rad);
  }
  return sphereDeform(w, h, (v) => {
    const l = v.length() || 1;
    let k = 0;
    for (let i = 0; i < dirs.length; i += 3) k = Math.max(k, (v.x * dirs[i] + v.y * dirs[i + 1] + v.z * dirs[i + 2]) / l);
    const bump = Math.pow(Math.max(0, (k - 0.75) / 0.25), 1.6);
    v.multiplyScalar(1 + amt * (bump - 0.5));
    post?.(v);
  });
}

/** a leaf/petal along +z: width w, thickness t, curl bends the tip up (+y) */
export function leaf(len: number, w: number, t: number, curl = 0, round = 0.75, seg: [number, number] = [6, 5], post?: (v: THREE.Vector3) => void): THREE.BufferGeometry {
  return sphereDeform(seg[0], seg[1], (v) => {
    const u = (1 - v.y) / 2;
    const rho = Math.hypot(v.x, v.z);
    const a = rho > 1e-6 ? Math.atan2(v.z, v.x) : 0;
    const prof = Math.pow(Math.sin(Math.PI * Math.min(1, u)), round) * (1 - 0.25 * u);
    const k = rho > 1e-6 ? 1 : 0;
    v.set(Math.cos(a) * w * prof * k, Math.sin(a) * t * prof * k + curl * u * u, u * len);
    post?.(v);
  });
}

/** tube along a smooth curve; radius r(t) with t 0..1; caps a blunt end with a dome */
export function tube(pts: V3[], r: (t: number) => number, seg = 6, radial = 5, capEnd = false): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
  curve.arcLengthDivisions = 24;
  const frames = curve.computeFrenetFrames(seg, false);
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  const P = new THREE.Vector3();
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    curve.getPointAt(t, P);
    const rr = Math.max(1e-4, r(t));
    const N = frames.normals[i], B = frames.binormals[i];
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a);
      const nx = N.x * c + B.x * s, ny = N.y * c + B.y * s, nz = N.z * c + B.z * s;
      pos.push(P.x + nx * rr, P.y + ny * rr, P.z + nz * rr);
      nor.push(nx, ny, nz);
    }
  }
  for (let i = 0; i < seg; i++)
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j, b = a + radial + 1;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  if (capEnd) {
    const T = frames.tangents[seg];
    const rr = r(1);
    const c = pos.length / 3;
    pos.push(P.x + T.x * rr * 0.6, P.y + T.y * rr * 0.6, P.z + T.z * rr * 0.6);
    nor.push(T.x, T.y, T.z);
    const ring = seg * (radial + 1);
    for (let j = 0; j < radial; j++) idx.push(ring + j, ring + j + 1, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

/** surface of revolution around +y from [radius, y] pairs */
export function lathe(profile: [number, number][], seg = 12): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(Math.max(1e-4, r), y)), seg);
  g.deleteAttribute('uv');
  return g;
}

/** flat-faceted gem pointing up +y */
export function crystal(r: number, h: number, sides = 5): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry(
    [new THREE.Vector2(0.0001, -h * 0.12), new THREE.Vector2(r, h * 0.12), new THREE.Vector2(r * 0.82, h * 0.7), new THREE.Vector2(0.0001, h)],
    sides,
  );
  const flat = g.toNonIndexed();
  g.dispose();
  flat.computeVertexNormals();
  return flat;
}

export const cone = (r: number, h: number, seg = 6): THREE.BufferGeometry => {
  const g = new THREE.ConeGeometry(r, h, seg, 1, false);
  g.translate(0, h / 2, 0);
  return g;
};

/** an arc in the xy plane bulging up (∩); thickness t */
export function arc(R: number, t: number, sweep = Math.PI, seg = 6): THREE.BufferGeometry {
  const g = new THREE.TorusGeometry(R, t, 3, seg, sweep);
  g.rotateZ((Math.PI - sweep) / 2);
  return g;
}

/** a 5-point star slab facing +z */
export function starSlab(r: number, depth: number, points = 5, inner = 0.45): THREE.BufferGeometry {
  const s = new THREE.Shape();
  for (let i = 0; i < points * 2; i++) {
    const a = Math.PI / 2 + (i / (points * 2)) * Math.PI * 2;
    const rr = i % 2 ? r * inner : r;
    if (i) s.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    else s.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: depth * 0.5, bevelSize: r * 0.12, bevelSegments: 1 });
  g.translate(0, 0, -depth / 2);
  g.deleteAttribute('uv');
  return g;
}

/** point and outward normal on an ellipsoid along a direction from its centre */
export function onSurface(c: V3, r: V3, dir: V3): { p: V3; n: V3 } {
  const l = Math.hypot(dir[0], dir[1], dir[2]) || 1;
  const d: V3 = [dir[0] / l, dir[1] / l, dir[2] / l];
  const t = 1 / Math.sqrt((d[0] / r[0]) ** 2 + (d[1] / r[1]) ** 2 + (d[2] / r[2]) ** 2);
  const p: V3 = [c[0] + d[0] * t, c[1] + d[1] * t, c[2] + d[2] * t];
  const n: V3 = [(p[0] - c[0]) / r[0] ** 2, (p[1] - c[1]) / r[1] ** 2, (p[2] - c[2]) / r[2] ** 2];
  const nl = Math.hypot(n[0], n[1], n[2]) || 1;
  return { p, n: [n[0] / nl, n[1] / nl, n[2] / nl] };
}

/** direction from yaw (toward +x) and pitch (up) around +z */
export const dirOf = (yaw: number, pitch: number): V3 => [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];

export const add3 = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const mirror = (a: V3): V3 => [-a[0], a[1], a[2]];
export const lerp3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

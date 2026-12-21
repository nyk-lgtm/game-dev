import * as THREE from 'three';
import { rarityOf } from '../core/genome';
import type { Genome } from '../core/types';
import { creaturePalette, ELEMENT_COLORS } from '../render/palette';
import { add3, aim, arc, ball, Builder, cap, disc, cone, crystal, deform, dirOf, lathe, leaf, lerp3, lumpy, mat, onSurface, tube, type Look, type Paint, type V3 } from './creature-geo';

export const css = (s: string): THREE.Color => new THREE.Color().setStyle(s);
const rgbC = (c: [number, number, number]): THREE.Color => new THREE.Color().setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace);

export interface Colors {
  main: THREE.Color;
  shade: THREE.Color;
  acc: THREE.Color;
  accDark: THREE.Color;
  belly: THREE.Color;
  elem: THREE.Color;
  elemLight: THREE.Color;
  elemDark: THREE.Color;
  glow: THREE.Color;
  glow2: THREE.Color;
  leaf: THREE.Color;
  eye: THREE.Color;
  iris: THREE.Color;
  irisOdd: THREE.Color;
  cheek: THREE.Color;
  inner: THREE.Color;
  white: THREE.Color;
  dark: THREE.Color;
  beak: THREE.Color;
  horn: THREE.Color;
  petal: THREE.Color;
}

export function colorsOf(g: Genome): Colors {
  const pal = creaturePalette(g);
  const el = ELEMENT_COLORS[g.element];
  const main = css(pal.main[1]);
  const frost = g.element === 'frost';
  return {
    main,
    shade: css(pal.main[2]),
    acc: css(pal.acc[1]),
    accDark: css(pal.acc[2]),
    belly: css(pal.belly[0]),
    elem: css(el.main),
    elemLight: css(el.light),
    elemDark: css(el.dark),
    glow: rgbC(el.glow),
    glow2: rgbC(el.glow2),
    leaf: css(pal.leaf[1]),
    eye: css(pal.eye),
    iris: css(pal.iris[0]),
    irisOdd: css(pal.elem[0]),
    cheek: css(frost ? 'hsl(330,85%,80%)' : 'hsl(350,92%,74%)').lerp(main, 0.18),
    inner: css('hsl(345,85%,82%)').lerp(css(pal.acc[0]), 0.35),
    white: css('#ffffff'),
    dark: css(pal.dark[1]),
    beak: css('hsl(36,95%,62%)'),
    horn: frost ? css('#e8fbff') : g.element === 'ember' ? css('hsl(28,40%,30%)') : css('hsl(40,45%,90%)'),
    petal: css(pal.acc[0]),
  };
}

export interface BoneSpec {
  name: string;
  parent: number;
  pos: V3;
}

export type Gait = 'crawl' | 'hop' | 'flutter' | 'swim' | 'waddle' | 'prowl' | 'sway' | 'float';

export interface Ellip {
  c: V3;
  r: V3;
}

/** everything the animator needs besides the geometry */
export interface RigMeta {
  gait: Gait;
  /** walking limbs: bone, side (-1/1), phase offset in cycles */
  legs: { bone: number; side: number; phase: number }[];
  wings: { bone: number; side: number }[];
  /** chains that trail: tendrils, streamers */
  chains: { a: number; b: number; phase: number }[];
  segs: number[];
  ears: { bone: number; side: number }[];
  crest: number;
  tail: number;
  head: number;
  body: number;
  root: number;
  petals: number;
  eyes: number[];
  arcs: number[];
  mouth: number;
  mouthOpen: number;
  /** how much the head may tilt on its own (0 when the face sits on the body) */
  tilt: number;
  /** creature floats this far off the ground */
  hover: number;
  /** standing height to the top of the crest, scaled */
  height: number;
  /** uniform scale applied to the design */
  k: number;
  headTop: V3;
  bodyC: V3;
  tailTip: V3;
  faceDir: V3;
  bodyR: V3;
}

/** where a part grows out of the body: pivot sunk under the skin, the skin point above it, and the bone that carries both */
export interface Joint {
  p: V3;
  s: V3;
  n: V3;
  bone: number;
}

export class RB {
  b = new Builder();
  bones: BoneSpec[] = [];
  /** triangles of the body as built, so joints follow whatever shape it was bent into */
  private torso: { a: number; b: number; c: number; bone: number }[] = [];
  meta: RigMeta;
  rnd: () => number;
  odd: boolean;
  constructor(public g: Genome, public C: Colors, seed: number) {
    let s = seed >>> 0 || 1;
    this.rnd = () => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), s | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    this.odd = g.mutations >= 2;
    this.meta = {
      gait: 'sway', legs: [], wings: [], chains: [], segs: [], ears: [], crest: 0, tail: 0, head: 0, body: 0, root: 0, petals: -1,
      eyes: [], arcs: [], mouth: 0, mouthOpen: 0, tilt: 1, hover: 0, height: 1, k: 1,
      headTop: [0, 1, 0], bodyC: [0, 0.4, 0], tailTip: [0, 0.3, -0.4], faceDir: [0, 0, 1], bodyR: [0.3, 0.3, 0.3],
    };
  }

  bone(name: string, parent: number, pos: V3): number {
    this.bones.push({ name, parent, pos });
    return this.bones.length - 1;
  }

  put(geo: THREE.BufferGeometry, m: THREE.Matrix4, c: THREE.Color, bone: number, look?: Look, paint?: Paint): void {
    this.b.add(geo, m, c, bone, look, paint);
  }

  /** like put, for the body itself: joints are cast against it */
  flesh(geo: THREE.BufferGeometry, m: THREE.Matrix4, c: THREE.Color, bone: number, look?: Look, paint?: Paint): void {
    const from = this.b.opaque.length;
    this.put(geo, m, c, bone, look, paint);
    const I = this.b.opaque;
    for (let i = from; i < I.length; i += 3) this.torso.push({ a: I[i] * 3, b: I[i + 1] * 3, c: I[i + 2] * 3, bone });
  }

  /** first and last crossing of the body along a ray (d normalised) */
  private cast(o: V3, d: V3): { t: number; far: number; n: V3; bone: number } | null {
    const P = this.b.pos;
    let near = Infinity, far = -Infinity, bone = -1;
    let n: V3 = [0, 1, 0];
    for (const f of this.torso) {
      const { a, b, c } = f;
      const e1x = P[b] - P[a], e1y = P[b + 1] - P[a + 1], e1z = P[b + 2] - P[a + 2];
      const e2x = P[c] - P[a], e2y = P[c + 1] - P[a + 1], e2z = P[c + 2] - P[a + 2];
      const hx = d[1] * e2z - d[2] * e2y, hy = d[2] * e2x - d[0] * e2z, hz = d[0] * e2y - d[1] * e2x;
      const det = e1x * hx + e1y * hy + e1z * hz;
      if (Math.abs(det) < 1e-12) continue;
      const sx = o[0] - P[a], sy = o[1] - P[a + 1], sz = o[2] - P[a + 2];
      const u = (sx * hx + sy * hy + sz * hz) / det;
      if (u < -1e-6 || u > 1 + 1e-6) continue;
      const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
      const v = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
      if (v < -1e-6 || u + v > 1 + 1e-6) continue;
      const t = (e2x * qx + e2y * qy + e2z * qz) / det;
      if (t < 0) continue;
      if (t < near) {
        near = t;
        bone = f.bone;
        const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
        const l = Math.hypot(nx, ny, nz) || 1;
        n = [nx / l, ny / l, nz / l];
      }
      if (t > far) far = t;
    }
    return bone < 0 ? null : { t: near, far, n, bone };
  }

  /** a joint on the body skin seen from `from` along `dir`, its pivot `sink` deep; slides toward the middle when the ray misses */
  joint(from: V3, dir: V3, sink: number): Joint {
    const l = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    const d: V3 = [dir[0] / l, dir[1] / l, dir[2] / l];
    const { c: C, r: R } = this.core;
    const near = (v: number, i: number) => Math.max(C[i] - R[i] * 0.7, Math.min(C[i] + R[i] * 0.7, v));
    const t = (C[0] - from[0]) * d[0] + (C[1] - from[1]) * d[1] + (C[2] - from[2]) * d[2];
    const q = add3(from, d, t);
    const mid: V3 = [0, near(q[1], 1), near(q[2], 2)];
    for (let k = 0; k < 8; k++) {
      const o = add3(lerp3(q, mid, k / 8), d, -4);
      const h = this.cast(o, d);
      if (!h) continue;
      const s = add3(o, d, h.t);
      const chord = h.far - h.t;
      // graze: too thin here to hold a joint
      if (chord < sink * 1.6 && k < 7) continue;
      const deep = Math.min(sink, chord * 0.5);
      // half along the ray, half along the skin's inward normal, so steep flanks still end up well inside
      const inn: V3 = [d[0] - h.n[0], d[1] - h.n[1], d[2] - h.n[2]];
      const il = Math.hypot(inn[0], inn[1], inn[2]) || 1;
      return { p: add3(s, inn, deep / (il * Math.max(0.5, -(inn[0] * h.n[0] + inn[1] * h.n[1] + inn[2] * h.n[2]) / il))), s, n: h.n, bone: h.bone };
    }
    return { p: mid, s: mid, n: [0, -1, 0], bone: this.meta.body };
  }

  /** the body's rough extent, set once the plan is known */
  core: Ellip = { c: [0, 0.3, 0], r: [0.2, 0.2, 0.2] };

  /** ellipsoid blob */
  blob(e: Ellip, c: THREE.Color, bone: number, look?: Look, seg: [number, number] = [16, 12], paint?: Paint): void {
    this.put(ball(seg[0], seg[1]), mat(e.c, [0, 0, 0], e.r), c, bone, look, paint);
  }

  get el(): Genome['element'] {
    return this.g.element;
  }
}

export const COAT: Look = { skin: 1, gloss: 0.6 };
export const BARE: Look = { skin: 0.5, gloss: 0.55 };

/** element finish of the coat */
export function coatLook(rb: RB): Look {
  const el = rb.el;
  return { skin: 1, gloss: el === 'tide' ? 1 : el === 'moss' ? 0.25 : el === 'frost' ? 0.85 : 0.6, soft: el === 'moss' ? 1 : 0 };
}

// ---------------------------------------------------------------- faces

type EyeStyle = 'bean' | 'sparkle' | 'sleepy' | 'iris' | 'doe';
type Mouth = 'smile' | 'open' | 'w' | 'fang' | 'o' | 'grin';
/** head variants keep the 2d faces: bright, starry, sleepy, fanged, doe, cheeky */
const FACES: { eye: EyeStyle; mouth: Mouth; size: number; blush: number }[] = [
  { eye: 'bean', mouth: 'smile', size: 1, blush: 1 },
  { eye: 'sparkle', mouth: 'open', size: 1.08, blush: 0.9 },
  { eye: 'sleepy', mouth: 'w', size: 1, blush: 1 },
  { eye: 'bean', mouth: 'fang', size: 0.95, blush: 0.8 },
  { eye: 'doe', mouth: 'o', size: 1.18, blush: 1 },
  { eye: 'iris', mouth: 'grin', size: 1.04, blush: 1.35 },
];

export interface FaceOpts {
  yaw?: number;
  pitch?: number;
  scale?: number;
  /** where the mouth sits instead of on the head (a snout) */
  mouthOn?: Ellip;
  mouthPitch?: number;
  noMouth?: boolean;
  /** skin colour around the eyes, for lids */
  skin?: THREE.Color;
}

/** eyes, catch-lights, lids, blush, mouths; registers the blink/expression bones */
export function face(rb: RB, H: Ellip, headBone: number, v: number, o: FaceOpts = {}): void {
  const f = FACES[v % 6];
  const C = rb.C;
  const R = Math.min(H.r[0], H.r[1]);
  const yaw = o.yaw ?? 0.42;
  const pitch = o.pitch ?? -0.02;
  const sc = (o.scale ?? 1) * f.size;
  const eh = R * 0.27 * sc;
  const ew = R * 0.2 * sc;
  const ed = ew * 0.45;
  const skin = o.skin ?? C.main;
  for (const side of [-1, 1]) {
    const { p, n } = onSurface(H.c, H.r, dirOf(side * yaw, pitch));
    const eyeC = add3(p, n, -ed * 0.25);
    const eb = rb.bone(side < 0 ? 'eyeL' : 'eyeR', headBone, eyeC);
    rb.meta.eyes.push(eb);
    const m = aim(eyeC, n, [ew, eh, ed]);
    const odd = rb.odd && side > 0;
    const iris = odd ? C.irisOdd : C.iris;
    const dark = C.eye;
    const look: Look = { gloss: 1, glow: odd ? 0.15 : 0 };
    if (f.eye === 'iris') {
      rb.put(cap(12, 5), m, iris, eb, look, (l, out) => {
        const r = Math.hypot(l.x, l.y);
        out.c.copy(r > 0.78 ? dark : iris).lerp(C.white, r < 0.78 ? Math.max(0, -l.y) * 0.25 : 0);
      });
      rb.put(cap(8, 3), aim(add3(eyeC, n, ed * 0.55), n, [ew * 0.42, eh * 0.48, ed * 0.6]), dark, eb, look);
    } else {
      rb.put(cap(12, 5), m, dark, eb, look, (l, out) => {
        const t = THREE.MathUtils.smoothstep(-l.y, -0.05, 0.85);
        out.c.copy(dark).lerp(iris, t * (f.eye === 'sparkle' ? 1 : 0.85));
        if (f.eye === 'sparkle' && l.y < -0.55) out.c.lerp(C.white, 0.35);
      });
    }
    // catch-lights sit toward the key light, the same side on both eyes
    const hi = (x: number, y: number, r: number) => {
      const q = add3(add3(eyeC, n, ed * 0.98), [x * ew, y * eh, 0]);
      rb.put(disc(8), aim(q, n, [r * ew, r * ew * 1.08, 1]), C.white, eb, { glow: 1, gloss: 0 });
    };
    hi(0.32, 0.38, f.eye === 'sparkle' ? 0.42 : 0.36);
    hi(-0.3, -0.32, 0.17);
    if (f.eye === 'sparkle') hi(-0.38, 0.32, 0.11);
    if (f.eye === 'doe') {
      for (const k of [0, 1]) {
        const a = side * (0.8 + k * 0.45);
        const s0 = add3(eyeC, [side * ew * 0.85, eh * (0.55 - k * 0.25), ed * 0.2]);
        rb.put(tube([s0, add3(s0, [Math.sin(a) * ew * 0.3, Math.cos(a) * ew * 0.26 + ew * 0.06, -ed * 0.1])], (t) => ew * 0.11 * (1 - t * 0.6), 2, 5, true), new THREE.Matrix4(), dark, eb, { gloss: 0.3 });
      }
    }
    if (f.eye === 'sleepy') {
      // a heavy lid that half covers the eye
      const lm = aim(add3(eyeC, n, ed * 0.15), n, [ew * 1.15, eh * 0.62, ed * 1.25]);
      lm.multiply(mat([0, 0.75, 0]));
      rb.put(cap(10, 4), lm, skin, headBone, { skin: 0.5, gloss: 0.5 });
      const lid = aim(add3(eyeC, n, ed * 0.55), n, 1);
      lid.multiply(mat([0, eh * 0.28, 0], [0, 0, Math.PI], [1, 0.55, 1]));
      rb.put(arc(ew * 1.0, ew * 0.11, Math.PI * 0.8), lid, dark, headBone, { gloss: 0.2 });
    }
    // happy ^ / sleepy ‿ arcs, hidden until needed
    const ab = rb.bone(side < 0 ? 'arcL' : 'arcR', headBone, add3(p, n, ed * 0.35));
    rb.meta.arcs.push(ab);
    const am = aim(add3(p, n, ed * 0.35), n, 1);
    am.multiply(mat([0, -eh * 0.15, 0], [0, 0, 0], [1, 1.1, 1]));
    rb.put(arc(ew * 0.95, ew * 0.2, Math.PI * 0.85), am, dark, ab, { gloss: 0.4 });
    // blush
    if (f.blush > 0) {
      const bq = onSurface(H.c, H.r, dirOf(side * (yaw + 0.24), pitch - 0.32));
      const bm = aim(add3(bq.p, bq.n, -R * 0.03), bq.n, [ew * 1.05 * f.blush, eh * 0.42 * Math.min(1.2, f.blush), R * 0.05]);
      rb.put(cap(10, 3), bm, C.cheek, headBone, { gloss: 0.15 });
    }
  }
  if (o.noMouth) {
    rb.meta.mouth = rb.bone('mouth', headBone, H.c);
    rb.meta.mouthOpen = rb.bone('mouthOpen', headBone, H.c);
    return;
  }
  const ME = o.mouthOn ?? H;
  const mp = onSurface(ME.c, ME.r, dirOf(0, o.mouthPitch ?? pitch - 0.42));
  const mR = R * 0.105 * sc;
  const mb = rb.bone('mouth', headBone, mp.p);
  rb.meta.mouth = mb;
  const mm = aim(add3(mp.p, mp.n, R * 0.005), mp.n, 1);
  const dark = C.eye;
  const mlook: Look = { gloss: 0.3 };
  const smile = (x: number, r: number, sweep = Math.PI * 0.75) => {
    const m2 = mm.clone().multiply(mat([x, r * 0.6, 0], [0, 0, Math.PI]));
    rb.put(arc(r, mR * 0.24, sweep), m2, dark, mb, mlook);
  };
  if (f.mouth === 'smile' || f.mouth === 'fang') smile(0, mR);
  if (f.mouth === 'grin') smile(0, mR * 1.5, Math.PI * 0.6);
  if (f.mouth === 'w') {
    smile(-mR * 0.62, mR * 0.62, Math.PI * 0.9);
    smile(mR * 0.62, mR * 0.62, Math.PI * 0.9);
  }
  if (f.mouth === 'fang') rb.put(cone(mR * 0.32, mR * 0.55, 6), mm.clone().multiply(mat([mR * 0.45, -mR * 0.15, 0], [Math.PI, 0, 0])), C.white, mb, { gloss: 0.6 });
  if (f.mouth === 'open' || f.mouth === 'o') {
    const big = f.mouth === 'open';
    rb.put(cap(8, 3), mm.clone().multiply(mat([0, -mR * 0.1, 0], [0, 0, 0], big ? [mR * 1.05, mR * 0.75, mR * 0.35] : [mR * 0.5, mR * 0.6, mR * 0.3])), dark, mb, mlook);
    if (big) rb.put(cap(6, 3), mm.clone().multiply(mat([0, -mR * 0.42, mR * 0.12], [0, 0, 0], [mR * 0.6, mR * 0.3, mR * 0.25])), C.inner, mb, mlook);
  }
  // the poke / held mouth: a big open smile
  const ob = rb.bone('mouthOpen', headBone, mp.p);
  rb.meta.mouthOpen = ob;
  rb.put(cap(8, 3), mm.clone().multiply(mat([0, -mR * 0.25, 0], [0, 0, 0], [mR * 1.2, mR * 1.0, mR * 0.4])), dark, ob, mlook);
  rb.put(cap(6, 3), mm.clone().multiply(mat([0, -mR * 0.68, mR * 0.18], [0, 0, 0], [mR * 0.75, mR * 0.4, mR * 0.3])), C.inner, ob, mlook);
}

// ---------------------------------------------------------------- crests

export type CrestKind =
  | 'antennae' | 'antenna' | 'bunny' | 'lop' | 'cat' | 'bear' | 'horns' | 'unicorn' | 'antlers' | 'sprout' | 'flower'
  | 'tulip' | 'mushroom' | 'tuft' | 'fin' | 'crown' | 'frill' | 'feathers' | 'leaves' | 'bobble'
  /** hopper versions of antenna and unicorn: a hopper always has ears */
  | 'bobears' | 'hornears';

const glassy = (rb: RB): boolean => rb.el === 'frost';

/** tip colour/glow for horns and bobbles by element */
function tipPaint(rb: RB, c0: THREE.Color, len: number, from?: V3): Paint | undefined {
  const C = rb.C;
  const o = new THREE.Vector3(...(from ?? [0, 0, 0]));
  if (rb.el === 'ember') return (l, out) => {
    const t = THREE.MathUtils.smoothstep(l.distanceTo(o) / len, 0.45, 1);
    out.c.copy(c0).lerp(C.glow, t);
    out.glow = t * 0.9;
  };
  if (rb.el === 'spark') return (l, out) => {
    const t = THREE.MathUtils.smoothstep(l.distanceTo(o) / len, 0.6, 1);
    out.c.copy(c0).lerp(C.elem, t);
    out.glow = t * 0.7;
  };
  return undefined;
}

function bobbleLook(rb: RB): { c: THREE.Color; look: Look } {
  const el = rb.el;
  if (el === 'spark' || el === 'ember') return { c: rb.C.elemLight, look: { glow: 0.9, gloss: 0.5 } };
  if (el === 'frost') return { c: rb.C.elemLight, look: { glass: true, gloss: 1 } };
  return { c: rb.C.acc, look: { gloss: 0.9 } };
}

export function crest(rb: RB, H: Ellip, head: number, kind: CrestKind, scale = 1): void {
  const C = rb.C;
  const R = H.r[1] * scale;
  const top0 = onSurface(H.c, H.r, [0, 1, 0.08]);
  const top = { p: add3(top0.p, top0.n, -R * 0.07), n: top0.n };
  const pair = (yaw: number, pitch: number, f: (p: V3, n: V3, side: number, bone: number) => void) => {
    for (const side of [-1, 1]) {
      const q = onSurface(H.c, H.r, dirOf(side * yaw, pitch));
      // rooted under the skin, so a wiggle never lifts the base off
      const n = q.n, p = add3(q.p, n, -R * 0.1);
      const eb = rb.bone(side < 0 ? 'earL' : 'earR', head, p);
      rb.meta.ears.push({ bone: eb, side });
      f(p, n, side, eb);
    }
  };
  const single = () => {
    const b = rb.bone('crest', head, top.p);
    rb.meta.crest = b;
    return b;
  };
  switch (kind) {
    case 'bobears':
      crest(rb, H, head, 'bear', scale);
      crest(rb, H, head, 'bobble', scale);
      return;
    case 'hornears':
      crest(rb, H, head, 'lop', scale * 0.92);
      crest(rb, H, head, 'unicorn', scale * 0.8);
      return;
    case 'antennae':
      pair(0.42, 1.05, (p, _n, s, b) => {
        const tip: V3 = add3(p, [s * R * 0.32, R * 0.72, R * 0.12]);
        rb.put(tube([add3(p, [0, -R * 0.05, 0]), add3(p, [s * R * 0.08, R * 0.4, 0]), tip], (t) => R * (0.085 - t * 0.035), 8, 6), new THREE.Matrix4(), C.main, b, { gloss: 0.4 });
        const bl = bobbleLook(rb);
        rb.put(ball(8, 6), mat(tip, [0, 0, 0], R * 0.16), bl.c, b, bl.look);
      });
      return;
    case 'antenna':
    case 'bobble': {
      const b = single();
      const p = top.p;
      const h = kind === 'bobble' ? 0.35 : 0.7;
      const pts: V3[] = kind === 'bobble'
        ? [add3(p, [0, -R * 0.05, 0]), add3(p, [0, R * h * 0.6, 0]), add3(p, [0, R * h, R * 0.04])]
        : [add3(p, [0, -R * 0.05, 0]), add3(p, [0, R * 0.4, -R * 0.06]), add3(p, [0, R * 0.7, R * 0.06]), add3(p, [0, R * 0.62, R * 0.28])];
      rb.put(tube(pts, (t) => R * (0.1 - t * 0.045), 10, 6), new THREE.Matrix4(), C.main, b, { gloss: 0.4, skin: 0.5 });
      const bl = bobbleLook(rb);
      const end = pts[pts.length - 1];
      rb.put(ball(8, 6), mat(end, [0, 0, 0], R * (kind === 'bobble' ? 0.19 : 0.17)), rb.el === 'tide' ? C.elemLight : bl.c, b, rb.el === 'tide' ? { glow: 0.8 } : bl.look);
      return;
    }
    case 'bunny':
    case 'lop':
    case 'cat': {
      const lop = kind === 'lop', cat = kind === 'cat';
      pair(lop ? 1.15 : cat ? 0.62 : 0.35, lop ? 0.55 : cat ? 0.95 : 1.05, (p, n, s, b) => {
        const dir: V3 = lop ? [s * 0.55, -0.35, 0.2] : cat ? add3([s * 0.35, 1, 0.05], n, 0.25) : [s * 0.25, 1, -0.08];
        const len = lop ? R * 1.05 : cat ? R * 0.66 : R * 1.2;
        const m = aim(add3(p, n, -R * (cat ? 0.06 : 0.04)), dir, 1, lop ? [s, 0.2, 1] : [0, 0, 1]);
        if (cat) {
          // plump triangles with a soft tip
          const tri = (w: number, h: number, flat: number) =>
            deform(lathe([[w, 0], [w * 0.97, h * 0.2], [w * 0.72, h * 0.55], [w * 0.3, h * 0.88], [0.0001, h]], 12), (v) => v.set(v.x, v.y, v.z * flat));
          const stand = m.multiply(mat([0, 0, 0], [Math.PI / 2, 0, 0]));
          rb.put(tri(R * 0.32, len, 0.5), stand, C.main, b, BARE);
          rb.put(tri(R * 0.2, len * 0.7, 0.4), stand.clone().multiply(mat([0, len * 0.16, R * 0.105], [-0.1, 0, 0])), C.inner, b, { gloss: 0.3 });
          return;
        }
        rb.put(leaf(len, R * 0.29, R * 0.15, 0, 0.42, [9, 7]), m, C.main, b, BARE);
        rb.put(leaf(len * 0.76, R * 0.17, R * 0.08, 0, 0.5, [7, 5]), m.clone().multiply(mat([0, lop ? -R * 0.09 : R * 0.09, len * 0.14])), C.inner, b, { gloss: 0.3 });
      });
      return;
    }
    case 'bear':
      pair(0.78, 0.82, (p, n, _s, b) => {
        // round discs facing forward, a third sunk into the head
        const m = aim(add3(p, n, R * 0.2), [n[0] * 0.35, 0.18, 1], 1, [0, 1, 0]);
        rb.put(ball(10, 7), m.clone().multiply(mat([0, 0, 0], [0, 0, 0], [R * 0.31, R * 0.31, R * 0.15])), C.main, b, BARE);
        rb.put(ball(8, 5), m.clone().multiply(mat([0, 0, R * 0.085], [0, 0, 0], [R * 0.19, R * 0.19, R * 0.08])), C.main.clone().lerp(C.inner, 0.6), b, { gloss: 0.3 });
      });
      return;
    case 'horns':
      pair(0.5, 1.0, (p, n, s, b) => {
        const base = add3(p, n, -R * 0.05);
        const pts: V3[] = [base, add3(base, [s * R * 0.2, R * 0.28, -R * 0.05]), add3(base, [s * R * 0.42, R * 0.42, -R * 0.15]), add3(base, [s * R * 0.48, R * 0.66, -R * 0.06])];
        if (glassy(rb)) {
          rb.put(crystal(R * 0.12, R * 0.62, 5), aim(base, [s * 0.5, 1, -0.1], 1, [0, 0, 1]).multiply(mat([0, 0, 0], [Math.PI / 2, 0, 0])), C.elemLight, b, { glass: true, gloss: 1 });
          return;
        }
        rb.put(tube(pts, (t) => R * 0.16 * (1 - t * 0.75), 6, 7, true), new THREE.Matrix4(), C.horn, b, { gloss: 0.7 }, tipPaint(rb, C.horn, R * 0.8, base));
      });
      return;
    case 'unicorn': {
      const b = single();
      const p = onSurface(H.c, H.r, [0, 1, 0.45]);
      const m = aim(add3(p.p, p.n, -R * 0.12), [0, 1, 0.35], 1, [0, 0, -1]).multiply(mat([0, 0, 0], [Math.PI / 2, 0, 0]));
      if (glassy(rb)) {
        rb.put(crystal(R * 0.15, R * 0.8, 6), m, C.elemLight, b, { glass: true, gloss: 1 });
        return;
      }
      const L = R * 0.8;
      rb.put(lathe(Array.from({ length: 9 }, (_, i) => [R * 0.18 * (1 - i / 8) * (i % 2 ? 0.86 : 1), (i / 8) * L] as [number, number]), 10), m, C.horn.clone().lerp(C.elemLight, 0.35), b, { gloss: 0.9 }, tipPaint(rb, C.horn, L));
      return;
    }
    case 'antlers':
      pair(0.5, 1.0, (p, _n, s, b) => {
        const c = rb.el === 'frost' ? C.elemLight : C.horn.clone().lerp(C.dark, 0.35);
        const look: Look = glassy(rb) ? { glass: true, gloss: 1 } : { gloss: 0.4 };
        const a = add3(p, [s * R * 0.25, R * 0.45, -R * 0.05]);
        const tip = add3(p, [s * R * 0.4, R * 0.9, -R * 0.12]);
        rb.put(tube([p, a, tip], (t) => R * 0.12 * (1 - t * 0.5), 5, 6, true), new THREE.Matrix4(), c, b, look, tipPaint(rb, c, R, p));
        rb.put(tube([a, add3(a, [s * R * 0.28, R * 0.18, R * 0.05]), add3(a, [s * R * 0.4, R * 0.36, R * 0.1])], (t) => R * 0.085 * (1 - t * 0.45), 5, 6, true), new THREE.Matrix4(), c, b, look);
        const m2 = add3(p, [s * R * 0.13, R * 0.2, 0]);
        rb.put(tube([m2, add3(m2, [-s * R * 0.04, R * 0.22, R * 0.1])], (t) => R * 0.08 * (1 - t * 0.45), 4, 6, true), new THREE.Matrix4(), c, b, look);
      });
      return;
    case 'sprout':
    case 'leaves':
    case 'tulip':
    case 'flower':
    case 'mushroom':
      plantTop(rb, top.p, top.n, single(), kind, R);
      return;
    case 'tuft': {
      const b = single();
      for (let i = 0; i < 3; i++) {
        const a = (i - 1) * 0.55;
        const m = aim(add3(top.p, [0, -R * 0.05, R * 0.04]), [Math.sin(a) * 0.6, 1, 0.25], 1, [0, 0, 1]);
        rb.put(leaf(R * (0.66 - Math.abs(i - 1) * 0.14), R * 0.17, R * 0.12, -R * 0.25, 0.5, [7, 5]), m, i === 1 ? C.acc : C.main, b, i === 1 ? { gloss: 0.5 } : BARE);
      }
      return;
    }
    case 'fin': {
      const b = single();
      const m = aim(add3(top.p, [0, -R * 0.12, R * 0.14]), [0, 0.65, -1], 1, [1, 0, 0]);
      const g = leaf(R * 1.05, R * 0.46, R * 0.09, 0, 0.45, [9, 6]);
      rb.put(g, m, C.acc, b, finLook(rb), finPaint(rb));
      return;
    }
    case 'crown': {
      const b = single();
      for (let i = 0; i < 5; i++) {
        const a = (i - 2) * 0.42;
        const q = onSurface(H.c, H.r, dirOf(a, 1.15));
        const c = rb.el === 'spark' ? C.elem : C.acc;
        const m = aim(add3(q.p, q.n, -R * 0.06), add3(q.n, [0, 0.6, 0]), 1, [0, 0, 1]).multiply(mat([0, 0, 0], [Math.PI / 2, 0, 0]));
        if (glassy(rb)) rb.put(crystal(R * 0.1, R * (0.42 - Math.abs(i - 2) * 0.06), 4), m, C.elemLight, b, { glass: true, gloss: 1 });
        else rb.put(lathe([[R * 0.15, 0], [R * 0.13, R * 0.12], [R * 0.05, R * (0.42 - Math.abs(i - 2) * 0.07)], [0.0001, R * (0.45 - Math.abs(i - 2) * 0.07)]], 8), m, c, b, { gloss: 0.8 }, tipPaint(rb, c, R * 0.4));
      }
      return;
    }
    case 'frill':
      // two soft lobes a side
      pair(1.25, 0.12, (p, _n, s, b) => {
        for (const [up, len] of [[0.75, 0.78], [-0.12, 0.62]] as const)
          rb.put(leaf(R * len, R * 0.2, R * 0.1, R * 0.1, 0.42, [8, 6]), aim(add3(p, [-s * R * 0.04, 0, 0]), [s, up, -0.35], 1, [0, 1, 0]), C.acc, b, { gloss: 0.6 }, (l, out) => {
            const t = THREE.MathUtils.smoothstep(l.z / (R * len), 0.15, 0.9);
            out.c.copy(C.main).lerp(C.acc, Math.min(1, t * 2.5)).lerp(C.elemLight, t * 0.45);
            if (rb.el === 'tide' || rb.el === 'spark') out.glow = t * 0.3;
          });
      });
      return;
    case 'feathers': {
      const b = single();
      for (let i = 0; i < 3; i++) {
        const a = (i - 1) * 0.35;
        const m = aim(add3(top.p, [0, -R * 0.05, R * 0.15]), [Math.sin(a) * 0.5, 1, -0.4 + Math.abs(i - 1) * 0.1], 1, [0, 0, 1]);
        rb.put(leaf(R * (0.8 - Math.abs(i - 1) * 0.18), R * 0.17, R * 0.07, -R * 0.2, 0.45, [7, 5]), m, i === 1 ? C.acc : C.accDark, b, { gloss: 0.5 }, tipPaint(rb, C.acc, R * 0.7));
      }
      return;
    }
  }
}

function finLook(rb: RB): Look {
  return rb.el === 'tide' || rb.el === 'frost' ? { glass: true, gloss: 1 } : { gloss: 0.6 };
}

function finPaint(rb: RB): Paint | undefined {
  const C = rb.C;
  if (rb.el === 'ember' || rb.el === 'spark') return (l, out) => {
    const t = THREE.MathUtils.smoothstep(l.z, 0.0, 0.6);
    out.c.lerp(C.glow, t * 0.6);
    out.glow = t * 0.5;
  };
  return (l, out) => {
    out.c.lerp(C.elemLight, Math.min(1, Math.abs(l.x) * 4) * 0.35);
  };
}

/** flowers, leaves and mushrooms growing at p along n */
export function plantTop(rb: RB, p: V3, n: V3, bone: number, kind: CrestKind, R: number): void {
  const C = rb.C;
  const up: V3 = [n[0] * 0.3, 1, n[2] * 0.3 + 0.05];
  if (kind === 'sprout' || kind === 'tulip' || kind === 'flower') {
    const h = kind === 'sprout' ? R * 0.35 : R * 0.42;
    const end = add3(p, up, h);
    rb.put(tube([add3(p, up, -R * 0.05), add3(p, [0.02, h * 0.6, 0]), end], (t) => R * (0.085 - t * 0.03), 6, 6), new THREE.Matrix4(), C.leaf.clone().multiplyScalar(0.85), bone, { gloss: 0.4 });
    if (kind === 'sprout') {
      for (const s of [-1, 1]) rb.put(leaf(R * 0.58, R * 0.25, R * 0.07, R * 0.12, 0.6, [7, 5]), aim(end, [s, 0.5, 0.1], 1, [0, 1, 0]), C.leaf, bone, { gloss: 0.4 });
      return;
    }
    if (kind === 'tulip') {
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.4;
        rb.put(leaf(R * 0.5, R * 0.22, R * 0.07, -R * 0.15, 0.5, [6, 5]), aim(add3(end, [0, -R * 0.05, 0]), [Math.cos(a) * 0.35, 1, Math.sin(a) * 0.35], 1, [Math.cos(a), 0, Math.sin(a)]), C.petal, bone, { gloss: 0.6 }, (l, out) => out.c.lerp(C.white, Math.max(0, l.z / (R * 0.5) - 0.6)));
      }
      rb.put(leaf(R * 0.55, R * 0.2, R * 0.05, R * 0.15, 0.7, [6, 5]), aim(add3(p, up, h * 0.35), [0.9, 0.5, 0.1], 1, [0, 1, 0]), C.leaf, bone, { gloss: 0.4 });
      return;
    }
    flowerHead(rb, end, [0.05, 0.75, 0.66], bone, R * 0.48, 6);
    return;
  }
  if (kind === 'leaves') {
    for (let i = 0; i < 3; i++) {
      const a = (i - 1) * 0.6;
      rb.put(leaf(R * (0.75 - Math.abs(i - 1) * 0.15), R * 0.22, R * 0.06, R * 0.15, 0.65, [8, 5]), aim(add3(p, up, -R * 0.05), [Math.sin(a), 1, -0.15], 1, [0, 0, 1]), C.leaf, bone, { gloss: 0.4 }, (l, out) => out.c.lerp(C.leaf.clone().offsetHSL(0.03, 0, 0.12), Math.min(1, l.z / R)));
    }
    return;
  }
  // mushroom cap with spots
  const capC = add3(p, up, R * 0.18);
  rb.put(tube([add3(p, up, -R * 0.05), capC], () => R * 0.13, 3, 8), new THREE.Matrix4(), C.belly, bone, { gloss: 0.3 });
  const capProfile: [number, number][] = [[0.0001, 0], [R * 0.55, 0], [R * 0.6, R * 0.08], [R * 0.48, R * 0.3], [R * 0.25, R * 0.42], [0.0001, R * 0.45]];
  rb.put(lathe(capProfile, 12), aim(capC, [0, 0, 1], 1, [0.15, 1, 0]).multiply(mat([0, 0, 0], [-Math.PI / 2, 0, 0])), C.acc, bone, { gloss: 0.7 }, (l, out) => {
    const s = Math.sin(l.x * 40) * Math.sin(l.z * 40) * Math.sin(l.y * 30);
    if (s > 0.55 && l.y > R * 0.08) out.c.copy(C.white);
  });
}

/** a ring of petals round a centre, facing dir */
export function flowerHead(rb: RB, c: V3, dir: V3, bone: number, R: number, n: number, petal?: THREE.Color): void {
  const C = rb.C;
  const base = aim(c, dir, 1, [0, 1, 0]);
  const pc = petal ?? C.petal;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const m = base.clone().multiply(mat([0, 0, -R * 0.05], [0, 0, a])).multiply(mat([0, 0, 0], [-Math.PI / 2 + 0.25, 0, 0]));
    rb.put(leaf(R * 0.9, R * 0.42, R * 0.08, 0, 0.45, [5, 3]), m, pc, bone, { gloss: 0.5, soft: 0.5 }, (l, out) => out.c.lerp(C.white, Math.max(0, l.z / R - 0.5) * 0.5));
  }
  rb.put(ball(8, 6), base.clone().multiply(mat([0, 0, R * 0.05], [0, 0, 0], [R * 0.38, R * 0.38, R * 0.22])), rb.el === 'spark' || rb.el === 'ember' ? C.elemLight : css('hsl(45,95%,62%)'), bone, { gloss: 0.4, glow: rb.el === 'spark' ? 0.6 : 0 }, (l, out) => {
    const s = Math.sin(l.x * 60) * Math.sin(l.y * 60);
    if (s > 0.5) out.c.multiplyScalar(0.8);
  });
}

// ---------------------------------------------------------------- tails

export type TailKind =
  | 'nub' | 'fluff' | 'curl' | 'long' | 'leaf' | 'fin' | 'paddle' | 'poms' | 'flame' | 'fan' | 'ribbon' | 'club' | 'bulb'
  | 'stinger' | 'brush' | 'streamer';

/** how deep each tail sits: flat ones start as a point, so they go in further */
const TAIL_SINK: Partial<Record<TailKind, number>> = { nub: 0.045, fluff: 0.05, brush: 0.055, poms: 0.05, leaf: 0.07, fin: 0.075, fan: 0.075, paddle: 0.06, streamer: 0.07, ribbon: 0.07 };

/** builds a tail out of the rump at p's height pointing along dir (back and up); returns the tip */
export function tail(rb: RB, p0: V3, dir: V3, kind: TailKind, S: number): V3 {
  const C = rb.C;
  const j = rb.joint([p0[0], p0[1], p0[2] - 3], [0, 0, 1], TAIL_SINK[kind] ?? 0.055);
  const p = j.p;
  const b = rb.bone('tail', j.bone, p);
  rb.meta.tail = b;
  // a long tail would stand up like a pole on families that aim their tails high
  const F = aim(p, kind === 'long' ? [dir[0], Math.min(dir[1], 0.2), dir[2]] : dir, 1, [0, 1, 0]);
  const at = (l: V3): V3 => {
    const v = new THREE.Vector3(...l).applyMatrix4(F);
    return [v.x, v.y, v.z];
  };
  const coat = coatLook(rb);
  let tip: V3 = at([0, 0, S * 0.3]);
  // flat tails grow out of a little coat-coloured rump
  if (kind === 'leaf' || kind === 'fin' || kind === 'fan' || kind === 'paddle' || kind === 'streamer' || kind === 'ribbon')
    rb.put(ball(9, 7), F.clone().multiply(mat([0, 0, S * 0.06], [0, 0, 0], [S * 0.085, S * 0.075, S * 0.1])), C.main, b, { ...coat, skin: 0.5 });
  switch (kind) {
    case 'nub':
      rb.put(ball(9, 7), F.clone().multiply(mat([0, S * 0.01, S * 0.06], [0, 0, 0], [S * 0.1, S * 0.1, S * 0.12])), C.main, b, { ...coat, skin: 0.5 });
      break;
    case 'poms':
      // three puffs, big to small, bouncing off the rump
      for (const [y, z, r, c] of [[0.02, 0.08, 0.13, C.main], [0.13, 0.22, 0.1, C.acc], [0.26, 0.29, 0.072, C.belly]] as const)
        rb.put(lumpy(10, 7, 12, 0.08, 7), F.clone().multiply(mat([0, S * y, S * z], [0, 0, 0], S * r)), c, b, { gloss: 0.1, soft: 1 });
      tip = at([0, S * 0.32, S * 0.3]);
      break;
    case 'fluff':
      rb.put(lumpy(12, 9, 18, 0.06, 7), F.clone().multiply(mat([0, S * 0.03, S * 0.1], [0, 0, 0], S * 0.155)), C.belly.clone().lerp(C.main, 0.2), b, { gloss: 0.1, soft: 1 });
      tip = at([0, 0, S * 0.18]);
      break;
    case 'curl': {
      const pts: V3[] = [p];
      for (let i = 1; i <= 10; i++) {
        const t = i / 10;
        const a = t * Math.PI * 1.7;
        const r = S * 0.17 * (1 - t * 0.55);
        pts.push(at([0, Math.sin(a) * r, S * 0.06 + (1 - Math.cos(a)) * r * 0.9]));
      }
      rb.put(tube(pts, (t) => S * (0.085 - t * 0.045) * (t < 0.05 ? 0.45 : 1), 12, 7, true), new THREE.Matrix4(), C.main, b, coat);
      tip = pts[pts.length - 1];
      break;
    }
    case 'long':
    case 'stinger':
    case 'club': {
      // long swishes back and hooks over; the others stand up
      const pts: V3[] = kind === 'long'
        ? [at([0, 0, 0]), at([0, S * 0.02, S * 0.18]), at([0, S * 0.09, S * 0.31]), at([0, S * 0.19, S * 0.37]), at([0, S * 0.26, S * 0.33])]
        : [at([0, 0, 0]), at([0, S * 0.1, S * 0.2]), at([0, S * 0.26, S * 0.3]), at([0, S * 0.4, S * 0.27])];
      const r0 = 0.082;
      rb.put(tube(pts, (t) => S * r0 * (1 - Math.sqrt(t) * 0.42) * (t < 0.05 ? 0.6 : 1), 8, 7, true), new THREE.Matrix4(), C.main, b, coat);
      tip = pts[pts.length - 1];
      if (kind === 'long') rb.put(lumpy(9, 7, 10, 0.1, 3), mat(tip, [0, 0, 0], [S * 0.085, S * 0.095, S * 0.085]), C.acc, b, { gloss: 0.3, soft: 0.6 });
      if (kind === 'stinger') rb.put(cone(S * 0.062, S * 0.14, 9), aim(add3(tip, [0, -S * 0.012, S * 0.005]), [0, 0.6, 1], 1, [0, 1, 0]).multiply(mat([0, 0, 0], [Math.PI / 2, 0, 0])), C.acc, b, { gloss: 0.9 }, tipPaint(rb, C.acc, S * 0.14));
      if (kind === 'club') {
        rb.put(ball(10, 7), mat(tip, [0, 0, 0], S * 0.1), C.accDark, b, { gloss: 0.7 });
        // rounded studs
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2;
          const d: V3 = [Math.cos(a), Math.sin(a), -0.35];
          rb.put(ball(5, 4), mat(add3(tip, d, S * 0.09), [0, 0, 0], S * 0.036), C.acc, b, { gloss: 0.8 });
        }
      }
      break;
    }
    case 'brush': {
      const m = F.clone().multiply(mat([0, S * 0.1, S * 0.2], [-0.4, 0, 0]));
      rb.put(lumpy(10, 7, 10, 0.12, 5, (v) => v.set(v.x * (0.75 - v.z * 0.15), v.y * (0.75 - v.z * 0.15), v.z * 1.15)), m.clone().multiply(mat([0, 0, 0], [0, 0, 0], [S * 0.22, S * 0.22, S * 0.24])), C.main, b, { ...coat, skin: 0.5, soft: 1 }, (l, out) => {
        if (l.z > 0.55) out.c.lerp(C.belly, THREE.MathUtils.smoothstep(l.z, 0.55, 0.8));
      });
      tip = at([0, S * 0.3, S * 0.38]);
      break;
    }
    case 'leaf':
      rb.put(leaf(S * 0.46, S * 0.19, S * 0.05, S * 0.1, 0.55, [8, 6]), F.clone().multiply(mat([0, 0, -S * 0.03], [-0.45, 0, 0])), C.leaf, b, { gloss: 0.4 }, (l, out) => out.c.lerp(C.leaf.clone().offsetHSL(0.04, 0, 0.12), Math.min(1, l.z / (S * 0.4))));
      tip = at([0, S * 0.18, S * 0.36]);
      break;
    case 'fin':
    case 'paddle':
    case 'fan':
    case 'streamer': {
      const look = kind === 'fin' ? finLook(rb) : { gloss: 0.6 };
      if (kind === 'paddle') {
        rb.put(ball(12, 8), F.clone().multiply(mat([0, S * 0.01, S * 0.23], [0.12, 0, 0], [S * 0.16, S * 0.05, S * 0.2])), C.accDark, b, { gloss: 0.5 });
        tip = at([0, 0, S * 0.36]);
        break;
      }
      const n = kind === 'fan' ? 5 : 2;
      for (let i = 0; i < n; i++) {
        const a = n === 2 ? (i ? 0.55 : -0.55) : (i / (n - 1) - 0.5) * 1.4;
        const len = kind === 'streamer' ? S * 0.55 : kind === 'fan' ? S * (0.38 - Math.abs(a) * 0.05) : S * 0.3;
        const w = kind === 'streamer' ? S * 0.06 : kind === 'fan' ? S * 0.095 : S * 0.14;
        const plane = kind === 'fan' ? [0, 1, 0] : [1, 0, 0];
        const m = F.clone().multiply(mat([0, 0, S * 0.03], kind === 'fan' ? [-0.5 - Math.cos(a) * 0.2, a, 0] : [a - 0.25, 0, 0]));
        rb.put(leaf(len, w, S * 0.035, 0, 0.45, [7, 5]), m.multiply(aim([0, 0, 0], [0, 0, 1], 1, plane as V3)), i % 2 ? C.accDark : C.acc, b, look, kind === 'fin' ? finPaint(rb) : tipPaint(rb, C.acc, len));
      }
      tip = at([0, S * 0.1, S * 0.3]);
      break;
    }
    case 'ribbon': {
      // one lazy S; tighter waves read as a zigzag
      const g = leaf(S * 0.62, S * 0.09, S * 0.035, 0, 0.35, [7, 12], (v) => v.set(v.x + Math.sin((v.z / S) * 9.5) * S * 0.055, v.y + v.z * 0.35, v.z));
      rb.put(g, F.clone().multiply(mat([0, 0, 0], [-0.2, 0, 0])), C.acc, b, { gloss: 0.6 }, (l, out) => {
        out.c.lerp(C.elemLight, Math.min(1, l.z / (S * 0.6)) * 0.6);
        out.glow = rb.el === 'spark' || rb.el === 'ember' ? Math.min(1, l.z / (S * 0.6)) * 0.6 : 0;
      });
      tip = at([0, S * 0.24, S * 0.56]);
      break;
    }
    case 'flame':
    case 'bulb': {
      const stalk: V3[] = [at([0, 0, 0]), at([0, S * 0.08, S * 0.12]), at([0, S * 0.18, S * 0.18])];
      rb.put(tube(stalk, (t) => S * 0.08 * (1 - t * 0.35) * (t < 0.05 ? 0.6 : 1), 6, 7), new THREE.Matrix4(), C.main, b, coat);
      tip = stalk[2];
      const gc = rb.el === 'frost' || rb.el === 'tide' ? C.elemLight : rb.el === 'moss' ? css('hsl(60,95%,75%)') : C.glow;
      if (kind === 'bulb') {
        rb.put(ball(10, 7), mat(add3(tip, [0, S * 0.04, -S * 0.02]), [0, 0, 0], S * 0.11), gc, b, { glow: 0.85, gloss: 0.8 });
      } else {
        // twin plumes in a V, coat at the root and glowing toward the ends
        for (const side of [-1, 1])
          rb.put(leaf(S * 0.4, S * 0.1, S * 0.09, -S * 0.05, 0.6, [9, 7]), aim(stalk[1], [side * 0.62, 0.8, -0.5], 1, [0, 0, 1]), gc, b, { gloss: 0.2 }, (l, out) => {
            const t = THREE.MathUtils.smoothstep(l.z / (S * 0.4), 0.2, 0.75);
            out.c.copy(C.main).lerp(gc, t);
            out.glow = t * 0.8;
          });
      }
      tip = add3(tip, [0, S * 0.12, 0]);
      break;
    }
  }
  return tip;
}

// ---------------------------------------------------------------- element touches

/** spots along the back where small decorations can grow: points + normals */
export type BackSpots = { p: V3; n: V3 }[];

export function elementDecor(rb: RB, spots0: BackSpots, H: Ellip, head: number, skipCheekFins: boolean): void {
  const C = rb.C;
  const R = H.r[1];
  // commons stay clean: one accent, more with rarity
  const rarity = rarityOf(rb.g);
  const count = rarity === 'common' ? 1 : rarity === 'uncommon' ? 2 : 3;
  const spots = spots0.slice(0, count).map((s) => {
    const j = rb.joint(add3(s.p, s.n, 1), [-s.n[0], -s.n[1], -s.n[2]], R * 0.05);
    return { p: j.s, n: j.n, bone: j.bone };
  });
  if (rb.el === 'frost') {
    spots.forEach((s, i) => {
      const h = R * (0.5 - i * 0.1);
      const m = aim(add3(s.p, s.n, -R * 0.06), add3(s.n, [0, 0.4, -0.3]), 1, [0, 0, 1]).multiply(mat([0, 0, 0], [Math.PI / 2, 0, 0]));
      rb.put(crystal(R * 0.17, h, 5), m, C.elemLight, s.bone, { glass: true, gloss: 1 });
    });
  } else if (rb.el === 'moss') {
    spots.forEach((s, i) => {
      if (i === 0) {
        flowerHead(rb, add3(s.p, s.n, R * 0.02), add3(s.n, [0, 0.3, 0.2]), s.bone, R * 0.24, 5, css('hsl(330,80%,86%)'));
        return;
      }
      rb.put(leaf(R * 0.42, R * 0.17, R * 0.05, R * 0.08, 0.6, [6, 5]), aim(add3(s.p, s.n, -R * 0.05), add3(s.n, [i > 1 ? 0.5 : -0.5, 0.3, -0.3]), 1, [0, 1, 0]), C.leaf, s.bone, { gloss: 0.4 });
    });
  } else if (rb.el === 'spark') {
    // charge beads set into the back, and freckles of the same light on the brow
    spots.forEach((s, i) => rb.put(ball(9, 7), aim(s.p, s.n, [R * (0.17 - i * 0.025), R * (0.17 - i * 0.025), R * 0.1]), C.glow2, s.bone, { glow: 0.75, gloss: 0.8 }, (l, out) => out.c.lerp(C.white, Math.max(0, l.z) * 0.45)));
    for (const k of [-1, 0, 1]) {
      const q = onSurface(H.c, H.r, dirOf(k * 0.17, 0.72 + (k ? 0 : 0.1)));
      const r = R * (k ? 0.04 : 0.055);
      rb.put(cap(7, 2), aim(add3(q.p, q.n, -R * 0.012), q.n, [r, r, R * 0.035]), C.glow2, head, { glow: 0.75 }, (_l, out) => out.c.lerp(C.white, 0.25));
    }
  } else if (rb.el === 'tide' && !skipCheekFins) {
    for (const side of [-1, 1]) {
      const q = onSurface(H.c, H.r, dirOf(side * 1.45, 0.05));
      const m = aim(add3(q.p, q.n, -R * 0.08), [side * 0.8, 0.25, -0.55], 1, [side, 0, 0.3]);
      rb.put(leaf(R * 0.52, R * 0.24, R * 0.05, 0, 0.45, [7, 5]), m, C.acc, head, { glass: true, gloss: 1 }, finPaint(rb));
    }
  } else if (rb.el === 'ember') {
    spots.slice(0, 2).forEach((s, i) => {
      const m = aim(add3(s.p, s.n, -R * 0.06), add3(s.n, [0, 0.8, -0.2]), 1, [0, 0, 1]);
      rb.put(leaf(R * (0.44 - i * 0.08), R * 0.15, R * 0.15, -R * 0.05, 0.6, [7, 6]), m, C.glow, s.bone, { glow: 0.85 }, (l, out) => out.c.lerp(css('#fff2b0'), Math.max(0, 0.7 - l.z / (R * 0.3))));
    });
  }
}

/** a mutation-born extra: a little glowing star on a curly stalk */
export function starStalk(rb: RB, H: Ellip, head: number): void {
  const R = H.r[1];
  const q = onSurface(H.c, H.r, dirOf(-0.75, 0.85));
  const b = rb.bone('star', head, q.p);
  const pts: V3[] = [add3(q.p, q.n, -R * 0.04), add3(q.p, [-R * 0.12, R * 0.3, 0.02]), add3(q.p, [-R * 0.05, R * 0.5, R * 0.1])];
  rb.put(tube(pts, () => R * 0.03, 8, 5), new THREE.Matrix4(), rb.C.shade, b, { gloss: 0.4 });
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + (i / 10) * Math.PI * 2;
    const r = i % 2 ? R * 0.06 : R * 0.15;
    if (i) s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    else s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: R * 0.04, bevelEnabled: true, bevelSize: R * 0.025, bevelThickness: R * 0.02, bevelSegments: 1 });
  g.deleteAttribute('uv');
  rb.put(g, mat(add3(pts[2], [0, R * 0.08, 0]), [0, 0.3, 0.2]), rb.C.elemLight, b, { glow: 0.9 });
}

import * as THREE from 'three';
import type { Family } from '../core/types';
import { add3, aim, arc, ball, cone, deform, dirOf, lathe, leaf, lerp3, lumpy, mat, onSurface, tube, type Look, type V3 } from './creature-geo';
import { BARE, coatLook, css, flowerHead, type BackSpots, type CrestKind, type Ellip, type Gait, type RB, type TailKind } from './creature-parts';

export interface Plan {
  body: Ellip;
  head: Ellip;
  /** the face sits on the body (no separate head mesh, no head tilt) */
  headIn: boolean;
  face: { yaw: number; pitch: number; scale: number; mouthPitch?: number; noMouth?: boolean };
  /** where the head pivots */
  neck: V3;
  bottom: number;
  hipF: V3;
  hipB: V3;
  side: V3;
  tail: V3;
  tailDir: V3;
  /** how big a tail this body carries */
  tailS: number;
  spots: BackSpots;
  segs?: Ellip[];
  snout?: Ellip;
}

export interface FamDef {
  /** body clearance per limbs variant, when this family supplies the limbs */
  clear: number[];
  gait: Gait;
  crests: CrestKind[];
  tails: TailKind[];
  plan(v: number, hv: number, clear: number): Plan;
  body(rb: RB, P: Plan, v: number, bone: number, head: number): void;
  limbs(rb: RB, P: Plan, v: number, bone: number): void;
}

/** head size/shape per head variant */
const HEADS: V3[] = [[1, 1, 1], [1.04, 1.04, 1.04], [1.12, 0.92, 1.0], [0.98, 1.0, 1.0], [1.0, 1.08, 1.0], [1.06, 1.0, 1.02]];
const headR = (r: number, hv: number): V3 => [r * HEADS[hv][0], r * HEADS[hv][1], r * HEADS[hv][2]];

/** the main coat blob for a body variant: fluffy (5) gets lumps */
function coatBlob(rb: RB, e: Ellip, v: number, bone: number, shape?: (p: THREE.Vector3) => void, seg: [number, number] = [14, 10]): void {
  const g = v === 5 ? lumpy(seg[0], seg[1], 22, 0.1, 11) : new THREE.SphereGeometry(1, seg[0], seg[1]);
  const g2 = shape ? deform(g, shape) : g;
  rb.put(g2, mat(e.c, [0, 0, 0], e.r), rb.C.main, bone, { ...coatLook(rb), soft: v === 5 ? 1 : coatLook(rb).soft });
}

/** armour plates over the back (plated bodies) */
function plates(rb: RB, e: Ellip, bone: number, n = 3, along: 'z' | 'x' = 'z'): void {
  for (let i = 0; i < n; i++) {
    const t = (i - (n - 1) / 2) / n;
    const m = mat(add3(e.c, along === 'z' ? [0, 0, t * e.r[2] * 1.6] : [0, 0, 0]), [0, Math.PI / 2, 0], [e.r[2] * 1.02, e.r[1] * 1.03, e.r[0] * 1.03]);
    const sweep = Math.PI * 0.86;
    const g = new THREE.TorusGeometry(1, 0.09, 3, 10, sweep);
    g.rotateZ((Math.PI - sweep) / 2);
    const sx = Math.sqrt(Math.max(0.05, 1 - (t * 1.6) ** 2));
    m.multiply(mat([0, 0, 0], [0, 0, 0], [sx, sx, 1]));
    rb.put(g, m, rb.C.accDark, bone, { gloss: 0.85 });
  }
}

function backSpots(e: Ellip, dirs: V3[]): BackSpots {
  return dirs.map((d) => onSurface(e.c, e.r, d));
}

// ---------------------------------------------------------------- legs, shared by several families

type LegStyle = 'nub' | 'cone' | 'boot' | 'hook' | 'thin' | 'fuzz' | 'paw' | 'chunky' | 'hoof' | 'stilt' | 'sock' | 'fluffy' | 'stub' | 'claw' | 'tiny' | 'root' | 'vine' | 'bulb';

/** one leg from hip to the ground on its own bone */
function leg(rb: RB, hip: V3, side: number, style: LegStyle, phase: number, parent: number, front = true): void {
  const C = rb.C;
  const h: V3 = [hip[0] * side, hip[1], hip[2]];
  const b = rb.bone('leg', parent, h);
  rb.meta.legs.push({ bone: b, side, phase });
  const foot: V3 = [h[0] * 1.08 + side * 0.01, 0, h[2] + 0.015];
  const L = h[1];
  const coat = coatLook(rb);
  const T = (pts: V3[], r: (t: number) => number, c: THREE.Color, look: Look = BARE, seg = pts.length === 2 ? 1 : 4, radial = 5) =>
    rb.put(tube(pts, r, seg, radial), new THREE.Matrix4(), c, b, look);
  switch (style) {
    case 'nub':
    case 'tiny':
    case 'stub': {
      const r = style === 'stub' ? 0.075 : style === 'tiny' ? 0.035 : 0.042;
      T([h, lerp3(h, foot, 0.6), add3(foot, [0, r * 0.9, 0])], () => r, C.main, coat);
      rb.put(ball(style === 'stub' ? 8 : 7, 5), mat(add3(foot, [0, r * 0.7, r * 0.25]), [0, 0, 0], [r * 1.25, r * 0.85, r * 1.45]), style === 'stub' ? C.main : C.shade, b, BARE);
      return;
    }
    case 'cone':
      rb.put(cone(0.045, Math.max(0.03, L + 0.02), 7), mat(add3(foot, [0, 0, 0]), [Math.PI, 0, 0]).multiply(mat([0, -(L + 0.02), 0])), C.shade, b, BARE);
      rb.put(ball(6, 5), mat(h, [0, 0, 0], 0.05), C.main, b, coat);
      return;
    case 'boot':
      T([h, add3(foot, [0, 0.05, 0])], () => 0.025, C.shade);
      rb.put(ball(8, 6), mat(add3(foot, [0, 0.035, 0.02]), [0, 0, 0], [0.045, 0.038, 0.06]), C.acc, b, { gloss: 0.8 });
      return;
    case 'hook':
      T([h, add3(h, [side * 0.06, -L * 0.3, 0.02]), add3(foot, [side * 0.04, 0.02, 0.03])], (t) => 0.035 * (1 - t * 0.5), C.shade);
      rb.put(cone(0.02, 0.04, 6), mat(add3(foot, [side * 0.04, 0.025, 0.03]), [Math.PI, 0, 0]), C.dark, b, BARE);
      return;
    case 'thin':
      T([h, add3(h, [side * 0.04, -L * 0.4, 0]), add3(foot, [side * 0.02, 0.0, 0])], () => 0.018, C.shade);
      return;
    case 'fuzz':
      rb.put(lumpy(8, 6, 7, 0.25, 5), mat(add3(foot, [0, 0.04, 0.01]), [0, 0, 0], [0.055, 0.045, 0.06]), C.belly, b, { gloss: 0.1, soft: 1 });
      T([h, add3(foot, [0, 0.05, 0])], () => 0.03, C.main, coat);
      return;
    case 'paw':
    case 'chunky':
    case 'sock':
    case 'fluffy': {
      const r = style === 'chunky' ? 0.07 : 0.05;
      const knee = add3(lerp3(h, foot, 0.5), [0, 0, front ? -0.02 : 0.03]);
      rb.put(tube([h, knee, add3(foot, [0, r, 0])], (t) => r * (1.15 - t * 0.25), 5, 6), new THREE.Matrix4(), C.main, b, coat, style === 'sock' ? (l, out) => {
        if (l.y < h[1] * 0.42) out.c.copy(C.belly);
      } : undefined);
      rb.put(ball(8, 6), mat(add3(foot, [0, r * 0.75, r * 0.4]), [0, 0, 0], [r * 1.2, r * 0.8, r * 1.5]), style === 'sock' ? C.belly : C.main, b, BARE);
      if (style === 'fluffy') rb.put(lumpy(8, 6, 8, 0.25, 9), mat(lerp3(h, foot, 0.25), [0, 0, 0], [r * 1.9, r * 2.3, r * 1.9]), C.main, b, { ...coat, soft: 1 });
      return;
    }
    case 'hoof':
    case 'stilt': {
      const r = style === 'stilt' ? 0.03 : 0.04;
      const knee = add3(lerp3(h, foot, 0.45), [0, 0, front ? 0.025 : -0.035]);
      rb.put(tube([h, knee, add3(foot, [0, 0.05, 0])], (t) => r * (1.4 - t * 0.5), 5, 5), new THREE.Matrix4(), C.main, b, coat);
      if (style === 'stilt') rb.put(ball(6, 5), mat(knee, [0, 0, 0], r * 1.35), C.acc, b, { gloss: 0.7 });
      rb.put(lathe([[0.0001, 0], [r * 1.25, 0], [r * 1.05, 0.06], [0.0001, 0.065]], 8), mat(foot), style === 'hoof' ? C.dark : C.acc, b, { gloss: 0.9 });
      return;
    }
    case 'claw': {
      T([h, add3(foot, [0, 0.06, 0.02])], () => 0.06, C.main, coat);
      rb.put(ball(8, 6), mat(add3(foot, [0, 0.04, 0.05]), [0, 0, 0], [0.08, 0.04, 0.075]), C.inner, b, { gloss: 0.4 });
      for (let i = -1; i <= 1; i++) rb.put(cone(0.014, 0.05, 6), aim(add3(foot, [i * 0.035, 0.03, 0.1]), [i * 0.2, -0.3, 1], 1, [0, 1, 0]).multiply(mat([0, 0, 0], [Math.PI / 2, 0, 0])), C.white, b, { gloss: 0.8 });
      return;
    }
    case 'root':
      for (let i = -1; i <= 1; i++) {
        const end = add3(foot, [side * 0.03 + i * 0.03, 0.005, 0.02 + i * 0.035]);
        T([h, lerp3(h, end, 0.5), end], (t) => 0.03 * (1 - t * 0.75), css('hsl(30,40%,45%)').lerp(C.main, 0.3), { gloss: 0.3 }, 3, 4);
      }
      return;
    case 'vine': {
      const pts: V3[] = [];
      for (let i = 0; i <= 6; i++) {
        const t = i / 6;
        pts.push(add3(lerp3(h, foot, t), [Math.sin(t * 9) * 0.025 * side, 0, Math.cos(t * 9) * 0.02]));
      }
      pts[6] = add3(foot, [0, 0.02, 0]);
      T(pts, () => 0.025, C.leaf, { gloss: 0.4 }, 14);
      rb.put(leaf(0.09, 0.04, 0.01, 0.02, 0.7, [6, 5]), aim(lerp3(h, foot, 0.4), [side, 0.4, 0.3], 1, [0, 1, 0]), C.leaf, b, { gloss: 0.4 });
      return;
    }
    case 'bulb':
      T([h, add3(foot, [0, 0.06, 0])], () => 0.035, C.main, coat);
      rb.put(ball(10, 7), mat(add3(foot, [0, 0.055, 0.015]), [0, 0, 0], [0.065, 0.055, 0.07]), C.acc, b, { gloss: 0.7 });
      return;
  }
}

function fourLegs(rb: RB, P: Plan, style: LegStyle, bone: number, gaitPhase: 'diag' | 'pair' = 'diag'): void {
  for (const side of [-1, 1]) {
    leg(rb, P.hipF, side, style, gaitPhase === 'diag' ? (side < 0 ? 0 : 0.5) : side < 0 ? 0 : 0.5, bone, true);
    leg(rb, P.hipB, side, style, gaitPhase === 'diag' ? (side < 0 ? 0.5 : 0) : side < 0 ? 0 : 0.5, bone, false);
  }
}

// ---------------------------------------------------------------- crawler

const crawler: FamDef = {
  clear: [0.07, 0.08, 0.08, 0.08, 0.06, 0.08],
  gait: 'crawl',
  crests: ['antennae', 'antenna', 'feathers', 'leaves', 'sprout', 'tuft'],
  tails: ['nub', 'stinger', 'fan', 'curl', 'club', 'bulb'],
  plan(v, hv, clear) {
    const hr = headR(0.25, hv);
    if (v === 2) {
      const body: Ellip = { c: [0, clear + 0.2, -0.08], r: [0.28, 0.24, 0.36] };
      const head: Ellip = { c: [0, clear + 0.35, 0.3], r: hr };
      return {
        body, head, headIn: false, face: { yaw: 0.42, pitch: -0.02, scale: 1 }, neck: [0, clear + 0.28, 0.2], bottom: clear,
        hipF: [0.17, clear + 0.06, 0.12], hipB: [0.17, clear + 0.06, -0.28], side: [0.26, clear + 0.26, -0.06],
        tail: [0, clear + 0.14, -0.42], tailDir: [0, 0.3, -1], tailS: 1, spots: backSpots(body, [[0, 1, -0.2], [0.35, 0.9, 0.1], [-0.3, 0.9, -0.5]]),
      };
    }
    const radii = [[0.17, 0.19, 0.21], [0.145, 0.16, 0.175, 0.19], [], [0.125, 0.135, 0.145, 0.155, 0.165], [0.22, 0.25], [0.17, 0.19, 0.21]][v];
    const segs: Ellip[] = [];
    let z = 0;
    radii.forEach((r, i) => {
      if (i) z += (radii[i - 1] + r) * 0.72;
      segs.push({ c: [0, clear + r * 0.95, z], r: [r * 1.02, r, r] });
    });
    const f = segs[segs.length - 1], b0 = segs[0];
    const head: Ellip = { c: [0, clear + 0.4, f.c[2] + f.r[2] * 0.55 + 0.11], r: hr };
    const d = -((b0.c[2] - b0.r[2]) + (head.c[2] + hr[2])) / 2;
    for (const s of segs) s.c[2] += d;
    head.c[2] += d;
    const zmin = b0.c[2], zmax = f.c[2];
    const maxR = Math.max(...radii);
    const body: Ellip = { c: [0, clear + maxR, (zmin + zmax) / 2], r: [maxR, maxR, (zmax - zmin) / 2 + maxR] };
    return {
      body, head, headIn: false, face: { yaw: 0.42, pitch: -0.02, scale: 1 }, neck: [0, f.c[1] + 0.05, f.c[2] + 0.06], bottom: clear,
      hipF: [f.r[0] * 0.55, clear + 0.05, f.c[2]], hipB: [b0.r[0] * 0.55, clear + 0.05, b0.c[2]], side: [maxR * 0.92, clear + maxR * 1.05, (zmin + zmax) / 2],
      tail: [0, b0.c[1], b0.c[2] - b0.r[2] * 0.8], tailDir: [0, 0.4, -1], tailS: 0.9,
      spots: segs.slice(0, -1).reverse().map((s, i) => onSurface(s.c, s.r, [i % 2 ? 0.3 : -0.3, 1, -0.1])),
      segs,
    };
  },
  body(rb, P, v, bone) {
    if (!P.segs) {
      coatBlob(rb, P.body, 0, bone, (p) => {
        if (p.y < -0.4) p.y = -0.4 + (p.y + 0.4) * 0.4;
      });
      plates(rb, P.body, bone, 4);
      return;
    }
    P.segs.forEach((s, i) => {
      const sb = rb.bone('seg', bone, s.c);
      rb.meta.segs.push(sb);
      coatBlob(rb, s, v, sb, undefined, P.segs!.length > 3 ? [9, 7] : [11, 8]);
      // a soft collar between segments
      if (i < P.segs!.length - 1) rb.put(new THREE.TorusGeometry(s.r[0] * 0.82, s.r[0] * 0.09, 3, 10), mat(add3(s.c, [0, 0, s.r[2] * 0.55]), [0, 0, 0], 1), rb.C.shade, sb, { gloss: 0.4 });
    });
  },
  limbs(rb, P, v, bone) {
    const style: LegStyle = (['nub', 'cone', 'boot', 'hook', 'thin', 'fuzz'] as const)[v];
    const n = Math.max(2, P.segs ? P.segs.length : 3) * (v === 4 ? 2 : 1) - (v === 4 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0.5 : i / (n - 1);
      const hip = lerp3(P.hipB, P.hipF, t);
      for (const side of [-1, 1]) leg(rb, hip, side, style, t * 1.4 + (side < 0 ? 0 : 0.5), bone);
    }
  },
};

// ---------------------------------------------------------------- hopper

const hopper: FamDef = {
  clear: [0.05, 0.05, 0.05, 0.05, 0.06, 0.2],
  gait: 'hop',
  crests: ['bunny', 'lop', 'antenna', 'bear', 'unicorn', 'cat'],
  tails: ['fluff', 'long', 'curl', 'bolt', 'leaf', 'ribbon'],
  plan(v, hv, clear) {
    const r = ([[0.25, 0.27, 0.24], [0.21, 0.3, 0.21], [0.25, 0.27, 0.24], [0.23, 0.31, 0.26], [0.29, 0.24, 0.27], [0.26, 0.27, 0.25]] as V3[])[v];
    const body: Ellip = { c: [0, clear + r[1] * 0.95, -0.03], r };
    const hr = headR(0.27, hv);
    const head: Ellip = { c: [0, body.c[1] + r[1] * 0.85 + hr[1] * 0.6, 0.03], r: hr };
    return {
      body, head, headIn: false, face: { yaw: 0.42, pitch: -0.04, scale: 1 }, neck: [0, body.c[1] + r[1] * 0.7, 0.02], bottom: clear,
      hipF: [r[0] * 0.5, clear + r[1] * 0.45, 0.13], hipB: [r[0] * 0.72, clear + r[1] * 0.4, -0.05], side: [r[0] * 0.92, body.c[1] + 0.04, 0],
      tail: [0, clear + r[1] * 0.55, -r[2] * 0.95 - 0.03], tailDir: [0, 0.25, -1], tailS: 0.9,
      spots: backSpots(body, [[0, 0.55, -0.85], [0.6, 0.45, -0.65], [-0.6, 0.4, -0.6]]),
    };
  },
  body(rb, P, v, bone) {
    coatBlob(rb, P.body, v, bone, (p) => {
      const k = 1 + Math.max(0, -p.y) * 0.16;
      p.x *= k;
      p.z *= k;
    });
    if (v === 2) plates(rb, P.body, bone, 3);
  },
  limbs(rb, P, v, bone) {
    const C = rb.C;
    const coat = coatLook(rb);
    for (const side of [-1, 1]) {
      // haunch + big foot on one bone, arm on another
      const hip: V3 = [P.hipB[0] * side, P.hipB[1], P.hipB[2]];
      const hb = rb.bone('leg', bone, hip);
      rb.meta.legs.push({ bone: hb, side, phase: 0 });
      const foot: V3 = [hip[0] * 1.02, 0, hip[2] + 0.1];
      if (v === 5) {
        rb.put(tube([hip, add3(lerp3(hip, foot, 0.5), [0, 0, -0.06]), add3(foot, [0, 0.04, -0.03])], (t) => 0.06 * (1 - t * 0.4), 5, 5), new THREE.Matrix4(), C.main, hb, coat);
      } else rb.put(lumpy(9, 6, 6, v === 4 ? 0.2 : 0.04, 3), mat(add3(hip, [side * 0.01, 0, 0]), [0, 0, 0], [0.1, 0.13, 0.15]), C.main, hb, coat);
      const fr: V3 = v === 3 ? [0.055, 0.04, 0.09] : v === 1 ? [0.07, 0.035, 0.13] : [0.075, 0.05, 0.15];
      const fc = v === 0 || v === 4 ? C.belly : v === 1 ? C.acc : C.main;
      if (v === 4) rb.put(lumpy(8, 6, 8, 0.25, 7), mat(add3(foot, [0, fr[1] * 1.2, 0.02]), [0, 0, 0], [fr[0] * 1.3, fr[1] * 1.6, fr[2] * 1.1]), C.belly, hb, { gloss: 0.1, soft: 1 });
      else rb.put(ball(10, 7), mat(add3(foot, [0, fr[1], 0.02]), [0, 0, 0], fr), fc, hb, BARE);
      if (v === 1) for (let i = -1; i <= 1; i++) rb.put(ball(6, 5), mat(add3(foot, [i * 0.04 + side * 0.01, 0.02, 0.14 + (1 - Math.abs(i)) * 0.02]), [0, 0, 0], [0.028, 0.02, 0.028]), C.acc, hb, BARE);
      if (v === 2) for (let i = -1; i <= 1; i++) rb.put(ball(6, 4), mat(add3(foot, [i * 0.03, fr[1] * 1.6, 0.14]), [0, 0, 0], [0.017, 0.012, 0.012]), C.inner, hb, { gloss: 0.2 });
      const sh: V3 = [P.hipF[0] * side, P.hipF[1], P.hipF[2]];
      const ab = rb.bone('arm', bone, sh);
      rb.meta.legs.push({ bone: ab, side, phase: 0.5 });
      const paw: V3 = add3(sh, [side * 0.02, -Math.min(0.14, sh[1] - 0.04), 0.06]);
      rb.put(tube([sh, paw], () => (v === 3 ? 0.03 : 0.042), 4, 5, true), new THREE.Matrix4(), C.main, ab, coat);
      rb.put(ball(6, 5), mat(paw, [0, 0, 0], v === 3 ? 0.035 : 0.048), v === 0 ? C.belly : C.main, ab, BARE);
    }
  },
};

// ---------------------------------------------------------------- glider

const glider: FamDef = {
  clear: [0.1, 0.1, 0.1, 0.1, 0.1, 0.1],
  gait: 'flutter',
  crests: ['feathers', 'tuft', 'antennae', 'cat', 'sprout', 'crown'],
  tails: ['fan', 'streamer', 'curl', 'fluff', 'ribbon', 'leaf'],
  plan(v, _hv, clear) {
    const r = ([[0.33, 0.35, 0.31], [0.28, 0.38, 0.27], [0.33, 0.35, 0.31], [0.3, 0.33, 0.36], [0.37, 0.31, 0.33], [0.34, 0.35, 0.32]] as V3[])[v];
    const body: Ellip = { c: [0, clear + r[1], 0], r };
    return {
      body, head: body, headIn: true, face: { yaw: 0.4, pitch: 0.2, scale: 0.86, noMouth: true }, neck: body.c, bottom: clear,
      hipF: [0.12, clear + 0.06, 0.08], hipB: [0.12, clear + 0.06, -0.1], side: [r[0] * 0.9, body.c[1] + 0.02, -0.04],
      tail: [0, clear + r[1] * 0.45, -r[2] * 0.9], tailDir: [0, -0.15, -1], tailS: 1,
      spots: backSpots(body, [[0, 0.5, -0.85], [0.5, 0.4, -0.75], [-0.5, 0.35, -0.75]]),
    };
  },
  body(rb, P, v, bone, head) {
    coatBlob(rb, P.body, v, bone, (p) => {
      if (p.y < -0.5) p.y = -0.5 + (p.y + 0.5) * 0.6;
    });
    if (v === 2) plates(rb, P.body, bone, 3);
    // beak
    const q = onSurface(P.body.c, P.body.r, dirOf(0, 0.02));
    const m = aim(add3(q.p, q.n, -0.02), [0, -0.25, 1], 1, [0, 1, 0]).multiply(mat([0, 0, 0], [Math.PI / 2, 0, 0], [1, 1, 0.75]));
    rb.put(deform(cone(0.065, 0.11, 10), (p) => p.set(p.x, p.y, p.z * 0.8)), m, rb.C.beak, head, { gloss: 0.8 });
  },
  limbs(rb, P, v, bone) {
    const C = rb.C;
    for (const side of [-1, 1]) {
      const s: V3 = [P.side[0] * side, P.side[1], P.side[2]];
      const wb = rb.bone('wing', bone, s);
      rb.meta.wings.push({ bone: wb, side });
      const out: V3 = [side * 0.95, 0.45, -0.35];
      const base = aim(s, out, 1, [0, 0, 1]);
      if (v === 0 || v === 5) {
        for (let i = 0; i < 4; i++) {
          const a = (i - 1.5) * 0.28;
          const len = v === 5 ? 0.3 - Math.abs(i - 1.5) * 0.03 : 0.26 - i * 0.025;
          const m = base.clone().multiply(mat([0, 0, -0.02], [a * 0.6, -a * side * 0.2, 0]));
          if (v === 5) rb.put(leaf(len, 0.08, 0.015, 0.03, 0.7, [6, 5]), m, C.leaf, wb, { gloss: 0.4 }, (l, o) => o.c.lerp(C.leaf.clone().offsetHSL(0.04, 0, 0.12), Math.min(1, l.z / len)));
          else rb.put(leaf(len, 0.065, 0.02, 0.02, 0.6, [6, 5]), m, i % 2 ? C.acc : C.accDark, wb, { gloss: 0.5 });
        }
      } else if (v === 1) {
        rb.put(lumpy(9, 6, 6, 0.12, 5), base.clone().multiply(mat([0, -0.02, 0.06], [0.4, 0, 0], [0.05, 0.1, 0.13])), C.main, wb, coatLook(rb));
      } else if (v === 2) {
        const tips: V3[] = [[0, 0.04, 0.3], [0, -0.06, 0.26], [0, -0.13, 0.15]];
        for (const t of tips) rb.put(tube([[0, 0, 0], t], (k) => 0.012 * (1 - k * 0.5), 4, 4), base, C.dark, wb, { gloss: 0.3 });
        const memb = deform(new THREE.SphereGeometry(1, 12, 6), (p) => {
          const a = Math.atan2(p.y, p.z);
          const scallop = 1 - 0.25 * Math.abs(Math.sin(a * 3.5));
          p.set(p.x * 0.012, p.y * 0.16 * scallop, p.z * 0.28 * scallop);
        });
        rb.put(memb, base.clone().multiply(mat([0, -0.03, 0.14], [0.25, 0, 0])), C.accDark, wb, { gloss: 0.5, glass: rb.el === 'frost' });
      } else if (v === 3) {
        for (const [y, z, sx, sy] of [[0.06, 0.12, 0.16, 0.13], [-0.08, 0.07, 0.1, 0.08]] as const) {
          rb.put(ball(10, 7), base.clone().multiply(mat([0, y, z], [0, 0, 0], [0.012, sy, sx])), C.acc, wb, { gloss: 0.6, glass: rb.el === 'tide' || rb.el === 'frost' }, (l, o) => {
            const d = Math.hypot(l.y, l.z);
            if (d > 0.72) o.c.copy(C.accDark);
            else if (Math.hypot(l.y - 0.2, l.z - 0.25) < 0.22) { o.c.copy(C.elemLight); o.glow = rb.el === 'spark' ? 0.6 : 0.1; }
          });
        }
      } else {
        for (const [y, len] of [[0.03, 0.34], [-0.04, 0.27]] as const)
          rb.put(leaf(len, 0.06, 0.006, 0, 0.5, [6, 5]), base.clone().multiply(mat([0, y, 0], [y * 3, 0, 0])).multiply(aim([0, 0, 0], [0, 0, 1], 1, [1, 0, 0])), C.elemLight, wb, { glass: true, gloss: 1 }, (l, o) => o.c.lerp(C.acc, Math.min(1, l.z / len) * 0.4));
      }
    }
    // little bird feet
    for (const side of [-1, 1]) {
      const h: V3 = [0.1 * side, P.bottom + 0.06, P.body.c[2] + 0.03];
      const fb = rb.bone('leg', bone, h);
      rb.meta.legs.push({ bone: fb, side, phase: side < 0 ? 0 : 0.5 });
      const f: V3 = [h[0], 0.012, h[2] + 0.02];
      rb.put(tube([h, f], () => 0.016, 3, 5), new THREE.Matrix4(), C.beak, fb, { gloss: 0.5 });
      for (let i = -1; i <= 1; i++) rb.put(tube([f, add3(f, [i * 0.035, -0.005, 0.05 - Math.abs(i) * 0.01])], (t) => 0.013 * (1 - t * 0.4), 2, 5, true), new THREE.Matrix4(), C.beak, fb, { gloss: 0.5 });
    }
  },
};

// ---------------------------------------------------------------- swimmer

const swimmer: FamDef = {
  clear: [0.03, 0.03, 0.07, 0.03, 0.08, 0.03],
  gait: 'swim',
  crests: ['fin', 'frill', 'antenna', 'crown', 'unicorn', 'tuft'],
  tails: ['fin', 'paddle', 'long', 'ribbon', 'fan', 'leaf'],
  plan(v, hv, clear) {
    const r = ([[0.3, 0.26, 0.42], [0.25, 0.23, 0.46], [0.3, 0.26, 0.42], [0.27, 0.25, 0.5], [0.36, 0.32, 0.38], [0.31, 0.27, 0.42]] as V3[])[v];
    const body: Ellip = { c: [0, clear + r[1] * 0.92, -0.08], r };
    const hr = headR(0.28, hv);
    const head: Ellip = { c: [0, clear + r[1] * 1.05, body.c[2] + r[2] * 0.62], r: hr };
    return {
      body, head, headIn: false, face: { yaw: 0.45, pitch: 0.0, scale: 1 }, neck: [0, head.c[1] - 0.05, head.c[2] - 0.12], bottom: clear,
      hipF: [r[0] * 0.62, clear + 0.06, body.c[2] + r[2] * 0.35], hipB: [r[0] * 0.5, clear + 0.06, body.c[2] - r[2] * 0.5], side: [r[0] * 0.85, clear + r[1] * 0.6, body.c[2] + r[2] * 0.25],
      tail: [0, body.c[1] + 0.02, body.c[2] - r[2] * 0.9], tailDir: [0, 0.35, -1], tailS: 1.15,
      spots: backSpots(body, [[0, 1, -0.25], [0.35, 0.9, -0.5], [-0.35, 0.9, 0.05]]),
    };
  },
  body(rb, P, v, bone) {
    coatBlob(rb, P.body, v, bone, (p) => {
      if (p.z < 0) {
        const k = 1 + p.z * 0.42;
        p.x *= k;
        p.y *= k;
      }
      if (p.y < -0.45) p.y = -0.45 + (p.y + 0.45) * 0.4;
    });
    if (v === 2) plates(rb, P.body, bone, 4);
  },
  limbs(rb, P, v, bone) {
    const C = rb.C;
    if (v === 2 || v === 4) {
      fourLegs(rb, P, v === 2 ? 'nub' : 'stub', bone, 'diag');
      return;
    }
    for (const side of [-1, 1]) {
      const s: V3 = [P.side[0] * side, P.side[1], P.side[2]];
      const fb = rb.bone('fin', bone, s);
      rb.meta.legs.push({ bone: fb, side, phase: side < 0 ? 0 : 0.5 });
      const dir: V3 = v === 5 ? [side, -0.05, -0.25] : [side * 0.8, -0.45, -0.4];
      const m = aim(s, dir, 1, [0, 1, 0]);
      const look: Look = v === 3 ? { glass: true, gloss: 1 } : { gloss: 0.7 };
      if (v === 0) rb.put(leaf(0.24, 0.1, 0.03, 0.02, 0.5, [6, 5]), m, C.acc, fb, look);
      else if (v === 1) rb.put(leaf(0.18, 0.12, 0.025, 0.0, 0.4, [6, 5]), m, C.acc, fb, look, (l, o) => o.c.lerp(C.elemLight, Math.min(1, l.z / 0.18) * 0.5));
      else if (v === 3) {
        rb.put(leaf(0.22, 0.12, 0.012, 0.03, 0.45, [6, 5]), m, C.acc, fb, look);
        rb.put(leaf(0.16, 0.09, 0.012, 0.03, 0.45, [6, 5]), m.clone().multiply(mat([0, -0.02, 0], [0.4, 0, 0])), C.elemLight, fb, look);
      } else rb.put(leaf(0.34, 0.12, 0.02, 0.0, 0.35, [6, 5]), m, C.accDark, fb, look, (l, o) => o.c.lerp(C.acc, Math.min(1, l.z / 0.3)));
    }
  },
};

// ---------------------------------------------------------------- burrower

const burrower: FamDef = {
  clear: [0.07, 0.07, 0.05, 0.05, 0.08, 0.07],
  gait: 'waddle',
  crests: ['bear', 'cat', 'horns', 'sprout', 'unicorn', 'tuft'],
  tails: ['nub', 'long', 'club', 'fluff', 'paddle', 'curl'],
  plan(v, hv, clear) {
    const r = ([[0.37, 0.31, 0.35], [0.31, 0.34, 0.32], [0.37, 0.31, 0.35], [0.33, 0.3, 0.42], [0.42, 0.29, 0.36], [0.38, 0.32, 0.36]] as V3[])[v];
    const body: Ellip = { c: [0, clear + r[1], -0.08], r };
    const hr = headR(0.25, hv);
    const head: Ellip = { c: [0, clear + r[1] * 1.28, body.c[2] + r[2] * 0.7], r: hr };
    const snout: Ellip = { c: add3(head.c, [0, -hr[1] * 0.35, hr[2] * 0.78]), r: [hr[0] * 0.44, hr[1] * 0.34, hr[2] * 0.38] };
    return {
      body, head, headIn: false, face: { yaw: 0.47, pitch: 0.12, scale: 0.95 }, neck: [0, head.c[1] - 0.08, head.c[2] - 0.1], bottom: clear,
      hipF: [r[0] * 0.55, clear + 0.06, body.c[2] + r[2] * 0.45], hipB: [r[0] * 0.55, clear + 0.06, body.c[2] - r[2] * 0.5], side: [r[0] * 0.95, body.c[1], body.c[2]],
      tail: [0, clear + r[1] * 0.7, body.c[2] - r[2] * 0.95], tailDir: [0, 0.3, -1], tailS: 0.9,
      spots: backSpots(body, [[0, 1, -0.3], [0.4, 0.85, -0.1], [-0.4, 0.85, -0.45]]), snout,
    };
  },
  body(rb, P, v, bone, head) {
    coatBlob(rb, P.body, v, bone, (p) => {
      if (p.y < -0.5) p.y = -0.5 + (p.y + 0.5) * 0.4;
    });
    if (v === 2) plates(rb, P.body, bone, 4);
    const C = rb.C;
    const S = P.snout!;
    rb.put(ball(10, 8), mat(S.c, [0, 0, 0], S.r), C.belly, head, { skin: 0.5, gloss: 0.5 });
    const tip = onSurface(S.c, S.r, [0, 0.35, 1]);
    rb.put(ball(8, 6), mat(add3(tip.p, tip.n, -0.005), [0, 0, 0], [0.045, 0.034, 0.035]), css('hsl(345,70%,62%)').lerp(C.dark, 0.15), head, { gloss: 1 });
    for (const side of [-1, 1])
      for (let i = 0; i < 2; i++) {
        const a = onSurface(S.c, S.r, dirOf(side * 1.0, 0.1 - i * 0.3));
        rb.put(tube([add3(a.p, a.n, -0.005), add3(a.p, [side * 0.09, 0.02 - i * 0.03, 0.01])], () => 0.004, 2, 3), new THREE.Matrix4(), C.dark, head, { gloss: 0.2 });
      }
  },
  limbs(rb, P, v, bone) {
    const styles: LegStyle[][] = [['stub', 'stub'], ['claw', 'stub'], ['claw', 'tiny'], ['tiny', 'tiny'], ['hoof', 'hoof'], ['fluffy', 'fluffy']];
    const [fs, bs] = styles[v];
    for (const side of [-1, 1]) {
      leg(rb, P.hipF, side, fs, side < 0 ? 0 : 0.5, bone, true);
      leg(rb, P.hipB, side, bs, side < 0 ? 0.5 : 0, bone, false);
    }
  },
};

// ---------------------------------------------------------------- stalker

const stalker: FamDef = {
  clear: [0.3, 0.27, 0.33, 0.4, 0.3, 0.3],
  gait: 'prowl',
  crests: ['cat', 'antlers', 'bunny', 'unicorn', 'crown', 'horns'],
  tails: ['long', 'brush', 'curl', 'flame', 'bolt', 'ribbon'],
  plan(v, hv, clear) {
    const r = ([[0.2, 0.18, 0.3], [0.16, 0.16, 0.3], [0.2, 0.18, 0.3], [0.18, 0.17, 0.36], [0.24, 0.21, 0.28], [0.21, 0.19, 0.3]] as V3[])[v];
    const body: Ellip = { c: [0, clear + r[1] * 0.95, -0.06], r };
    const hr = headR(0.24, hv);
    const head: Ellip = { c: [0, body.c[1] + 0.28, body.c[2] + r[2] * 0.85], r: hr };
    const snout: Ellip = { c: add3(head.c, [0, -hr[1] * 0.38, hr[2] * 0.72]), r: [hr[0] * 0.48, hr[1] * 0.36, hr[2] * 0.42] };
    return {
      body, head, headIn: false, face: { yaw: 0.45, pitch: 0.1, scale: 0.95, mouthPitch: -0.25 }, neck: [0, body.c[1] + 0.12, head.c[2] - 0.1], bottom: clear,
      hipF: [r[0] * 0.55, clear + r[1] * 0.4, body.c[2] + r[2] * 0.55], hipB: [r[0] * 0.55, clear + r[1] * 0.4, body.c[2] - r[2] * 0.55], side: [r[0] * 0.9, body.c[1] + 0.04, body.c[2] + 0.06],
      tail: [0, body.c[1] + 0.06, body.c[2] - r[2] * 0.92], tailDir: [0, 0.75, -1], tailS: 1.1,
      spots: backSpots(body, [[0, 1, -0.3], [0.35, 0.9, 0.1], [-0.35, 0.9, -0.6]]), snout,
    };
  },
  body(rb, P, v, bone, head) {
    coatBlob(rb, P.body, v, bone);
    if (v === 2) plates(rb, P.body, bone, 3);
    const C = rb.C;
    // neck reaches into the head so tilts never open a gap
    const n0: V3 = [0, P.body.c[1] + P.body.r[1] * 0.3, P.body.c[2] + P.body.r[2] * 0.55];
    rb.put(tube([n0, lerp3(n0, P.head.c, 0.5), add3(P.head.c, [0, -0.04, -0.04])], (t) => 0.11 - t * 0.02, 6, 10), new THREE.Matrix4(), C.main, bone, { ...coatLook(rb), skin: 0.5 });
    if (v === 5) rb.put(lumpy(9, 6, 9, 0.2, 13), mat(add3(n0, [0, 0.06, 0.02]), [0, 0, 0], [0.16, 0.15, 0.14]), C.belly, bone, { gloss: 0.1, soft: 1 });
    const S = P.snout!;
    rb.put(ball(10, 8), mat(S.c, [0, 0, 0], S.r), C.belly, head, { skin: 0.5, gloss: 0.5 });
    const tip = onSurface(S.c, S.r, [0, 0.5, 1]);
    rb.put(ball(8, 5), mat(add3(tip.p, tip.n, -0.004), [0.2, 0, 0], [0.04, 0.026, 0.025]), C.dark, head, { gloss: 1 });
  },
  limbs(rb, P, v, bone) {
    fourLegs(rb, P, (['paw', 'chunky', 'hoof', 'stilt', 'sock', 'fluffy'] as const)[v], bone, 'diag');
  },
};

// ---------------------------------------------------------------- bloomer

const bloomer: FamDef = {
  clear: [0.07, 0.06, 0.05, 0.12, 0.12, 0.07],
  gait: 'sway',
  crests: ['flower', 'sprout', 'leaves', 'tulip', 'mushroom', 'antenna'],
  tails: ['leaf', 'curl', 'fluff', 'fan', 'ribbon', 'bulb'],
  plan(v, hv, clear) {
    const r = ([[0.22, 0.21, 0.21], [0.18, 0.23, 0.18], [0.22, 0.21, 0.21], [0.2, 0.24, 0.21], [0.26, 0.19, 0.24], [0.23, 0.21, 0.22]] as V3[])[v];
    const body: Ellip = { c: [0, clear + r[1] * 0.95, -0.02], r };
    const hr = headR(0.26, hv);
    const head: Ellip = { c: [0, body.c[1] + r[1] + hr[1] * 0.55, 0.03], r: hr };
    return {
      body, head, headIn: false, face: { yaw: 0.42, pitch: -0.04, scale: 1 }, neck: [0, body.c[1] + r[1] * 0.8, 0.02], bottom: clear,
      hipF: [r[0] * 0.48, clear + 0.06, 0.07], hipB: [r[0] * 0.48, clear + 0.06, -0.09], side: [r[0] * 0.92, body.c[1] + 0.03, 0],
      tail: [0, clear + r[1] * 0.6, body.c[2] - r[2] * 0.92], tailDir: [0, 0.3, -1], tailS: 0.85,
      spots: backSpots(body, [[0, 0.6, -0.8], [0.6, 0.4, -0.7], [-0.6, 0.4, -0.7]]),
    };
  },
  body(rb, P, v, bone, head) {
    const C = rb.C;
    coatBlob(rb, P.body, v === 5 ? 0 : v, bone, (p) => {
      const k = 1 + Math.max(0, -p.y) * 0.12;
      p.x *= k;
      p.z *= k;
    });
    if (v === 2) {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        rb.put(arc(1, 0.05, Math.PI * 0.9), mat(P.body.c, [0, a, 0], [P.body.r[0] * 1.01, P.body.r[1] * 1.02, P.body.r[2] * 1.01]).multiply(mat([0, 0, 0], [0, Math.PI / 2, 0])), C.shade, bone, { gloss: 0.5 });
      }
    }
    // the petal collar framing the face; its own bone so it can flutter
    const pb = rb.bone('petals', head, P.head.c);
    rb.meta.petals = pb;
    const R = P.head.r[0];
    const n = [9, 11, 7, 6, 8, 12][v];
    const c = add3(P.head.c, [0, 0, -R * 0.35]);
    for (let layer = 0; layer < (v === 2 ? 2 : 1); layer++)
      for (let i = 0; i < n; i++) {
        const a = ((i + layer * 0.5) / n) * Math.PI * 2;
        const len = R * (v === 3 ? 0.95 : v === 1 ? 0.75 : 0.72) * (layer ? 0.8 : 1);
        const w = R * (v === 1 ? 0.18 : v === 3 ? 0.42 : v === 5 ? 0.14 : 0.3);
        const m = mat(c, [0, 0, a]).multiply(mat([0, R * 0.78, -layer * 0.02], [-Math.PI / 2 + (v === 4 ? 0.65 : 0.2), 0, 0]));
        const pc = layer ? C.accDark : C.petal;
        if (v === 5) rb.put(ball(6, 4), m.clone().multiply(mat([0, 0, len * 0.4], [0, 0, 0], [w * 1.4, w, len * 0.55])), C.belly, pb, { gloss: 0.1, soft: 1 });
        else rb.put(leaf(len, w, R * 0.05, R * 0.06, v === 1 ? 0.75 : 0.45, [5, 4]), m, pc, pb, { gloss: 0.55, soft: 0.4 }, (l, o) => o.c.lerp(C.white, Math.max(0, l.z / len - 0.55) * 0.5).lerp(C.acc, Math.max(0, 0.25 - l.z / len)));
      }
  },
  limbs(rb, P, v, bone) {
    const C = rb.C;
    const style: LegStyle = (['root', 'bulb', 'tiny', 'nub', 'vine', 'bulb'] as const)[v];
    if (v === 3) {
      // one stout stem foot
      const b = rb.bone('leg', bone, [0, P.bottom, P.body.c[2]]);
      rb.meta.legs.push({ bone: b, side: 1, phase: 0 });
      rb.put(lathe([[0.0001, 0], [0.12, 0], [0.13, 0.02], [0.085, 0.06], [0.08, P.bottom + 0.05], [0.0001, P.bottom + 0.06]], 14), mat([0, 0, P.body.c[2]]), C.belly, b, { gloss: 0.4 });
    } else for (const side of [-1, 1]) leg(rb, [P.hipF[0], P.hipF[1], (P.hipF[2] + P.hipB[2]) / 2], side, style, side < 0 ? 0 : 0.5, bone);
    if (v === 2) {
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        const at: V3 = add3([0, P.bottom + 0.06, P.body.c[2]], [Math.sin(a) * P.body.r[0] * 0.8, 0, Math.cos(a) * P.body.r[2] * 0.8]);
        rb.put(leaf(0.14, 0.07, 0.015, -0.03, 0.5, [6, 5]), aim(at, [Math.sin(a), -0.35, Math.cos(a)], 1, [0, 1, 0]), C.leaf, bone, { gloss: 0.4 });
      }
    }
    if (v === 1 || v === 4) {
      for (const side of [-1, 1]) {
        const s: V3 = [P.side[0] * side, P.side[1], P.side[2]];
        const ab = rb.bone('arm', bone, s);
        rb.meta.wings.push({ bone: ab, side });
        rb.put(leaf(0.2, 0.08, 0.015, 0.05, 0.7, [6, 5]), aim(s, [side, 0.25, 0.25], 1, [0, 1, 0]), C.leaf, ab, { gloss: 0.4 }, (l, o) => o.c.lerp(C.leaf.clone().offsetHSL(0.04, 0, 0.1), Math.min(1, l.z / 0.2)));
      }
    }
  },
};

// ---------------------------------------------------------------- drifter

const drifter: FamDef = {
  clear: [0.27, 0.28, 0.22, 0.3, 0.27, 0.24],
  gait: 'float',
  crests: ['bobble', 'crown', 'frill', 'tuft', 'fin', 'flower'],
  tails: ['ribbon', 'streamer', 'curl', 'bulb', 'fin', 'leaf'],
  plan(v, _hv, clear) {
    const r = ([[0.36, 0.32, 0.34], [0.3, 0.38, 0.3], [0.37, 0.31, 0.35], [0.42, 0.26, 0.4], [0.33, 0.33, 0.33], [0.36, 0.31, 0.34]] as V3[])[v];
    const bottom = clear;
    const body: Ellip = { c: [0, bottom + r[1] * 0.62, 0], r };
    return {
      body, head: body, headIn: true, face: { yaw: 0.42, pitch: 0.04, scale: 1 }, neck: body.c, bottom,
      hipF: [0.14, bottom + 0.06, 0.12], hipB: [0.14, bottom + 0.06, -0.12], side: [r[0] * 0.95, body.c[1] - 0.04, 0],
      tail: [0, body.c[1] - 0.06, -r[2] * 0.9], tailDir: [0, -0.25, -1], tailS: 1,
      spots: backSpots(body, [[0, 1, -0.15], [0.45, 0.8, -0.3], [-0.45, 0.8, -0.3]]),
    };
  },
  body(rb, P, v, bone) {
    const { c, r } = P.body;
    const look = coatLook(rb);
    if (v === 4) {
      rb.put(ball(14, 10), mat(c, [0, 0, 0], r), rb.C.main, bone, look);
      return;
    }
    if (v === 5) {
      rb.put(deform(lumpy(13, 10, 16, 0.14, 21), (p) => {
        if (p.y < -0.4) p.y = -0.4 + (p.y + 0.4) * 0.35;
      }), mat(c, [0, 0, 0], r), rb.C.main, bone, { ...look, soft: 1 });
      return;
    }
    // a bell: dome over a rim that tucks under
    const prof: [number, number][] = [];
    // follows the ellipse past the face so blush and mouth stay on the surface
    for (let i = 0; i <= 10; i++) {
      const a = (i / 10) * Math.PI * 0.64;
      prof.push([Math.sin(a), Math.cos(a)]);
    }
    prof.push([0.9, -0.55], [0.8, -0.6], [0.55, -0.44], [0.0001, -0.34]);
    const scallops = v === 2 ? 9 : 0;
    // lathe wants the profile bottom-up or the faces point inward
    const g = deform(lathe(prof.reverse(), 16), (p) => {
      if (scallops && p.y < -0.3) {
        const a = Math.atan2(p.z, p.x);
        const k = 1 + 0.08 * Math.cos(a * scallops);
        p.x *= k;
        p.z *= k;
        p.y -= 0.12 * Math.max(0, Math.cos(a * scallops)) * Math.min(1, (-p.y - 0.3) * 4);
      }
    });
    rb.put(g, mat(c, [0, 0, 0], r), rb.C.main, bone, look, (l, o) => {
      if (l.y < -0.35) o.c.lerp(rb.C.acc, 0.35);
    });
    // inner glow under the bell
    rb.put(ball(8, 5), mat(add3(c, [0, -r[1] * 0.45, 0]), [0, 0, 0], [r[0] * 0.55, r[1] * 0.18, r[2] * 0.55]), rb.C.elemLight, bone, { glow: 0.55 });
  },
  limbs(rb, P, v, bone) {
    const C = rb.C;
    const n = [5, 5, 6, 8, 5, 4][v];
    const ringR = Math.min(P.body.r[0], P.body.r[2]) * 0.55;
    const y0 = P.bottom + 0.06;
    const L = Math.max(0.12, y0 - 0.03);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + 0.3;
      const top: V3 = [Math.sin(a) * ringR, y0, P.body.c[2] + Math.cos(a) * ringR];
      const mid: V3 = add3(top, [Math.sin(a) * 0.02, -L * 0.5, Math.cos(a) * 0.02]);
      const end: V3 = add3(top, [Math.sin(a) * 0.04, -L, Math.cos(a) * 0.03]);
      const ba = rb.bone('chainA', bone, top);
      const bb = rb.bone('chainB', ba, mid);
      rb.meta.chains.push({ a: ba, b: bb, phase: i / n });
      const col = i % 2 ? C.acc : C.accDark.clone().lerp(C.acc, 0.4);
      const wig = (k: number): V3 => [Math.sin(k * 7 + i) * 0.015, 0, Math.cos(k * 7 + i) * 0.015];
      if (v === 4) {
        for (let k = 0; k < 4; k++) {
          const p = lerp3(top, end, (k + 0.5) / 4);
          const r = 0.03 - k * 0.003;
          rb.put(ball(6, 5), mat(p, [0, 0, 0], r), k === 3 ? C.elemLight : col, k < 2 ? ba : bb, k === 3 ? { glow: 0.8 } : { gloss: 0.8 });
        }
        continue;
      }
      if (v === 0) {
        const half = (p0: V3, p1: V3, b: number, t0: number) => {
          const g = deform(leaf(L * 0.55, 0.035, 0.008, 0, 0.3, [6, 8]), (p) => p.set(p.x + Math.sin(p.z * 30 + i) * 0.012, p.y, p.z));
          rb.put(g, aim(p0, [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], 1, [Math.sin(a), 0, Math.cos(a)]), col, b, { gloss: 0.6, glass: rb.el === 'frost' }, (l, o) => {
            o.c.lerp(C.elemLight, (t0 + l.z / L) * 0.5);
            o.glow = rb.el === 'spark' || rb.el === 'tide' ? (t0 + l.z / L) * 0.4 : 0;
          });
        };
        half(top, mid, ba, 0);
        half(mid, end, bb, 0.5);
        continue;
      }
      const rr = v === 3 ? 0.013 : v === 5 ? 0.045 : v === 2 ? 0.03 : 0.024;
      const len2 = v === 2 ? 0.55 : 1;
      const midP = lerp3(top, end, 0.5 * len2);
      const endP = lerp3(top, end, len2);
      rb.put(tube([top, add3(lerp3(top, midP, 0.5), wig(0.3)), midP], (t) => rr * (1 - t * 0.2), 6, 5), new THREE.Matrix4(), col, ba, { gloss: 0.6 });
      const tailPts: V3[] = v === 1 || v === 5
        ? [midP, add3(lerp3(midP, endP, 0.6), wig(0.8)), add3(endP, [Math.sin(a) * 0.04, 0.02, Math.cos(a) * 0.04]), add3(endP, [Math.sin(a) * 0.02, 0.05, Math.cos(a) * 0.02])]
        : [midP, add3(lerp3(midP, endP, 0.5), wig(0.7)), endP];
      rb.put(tube(tailPts, (t) => rr * (0.8 - t * 0.55), 5, 5, true), new THREE.Matrix4(), col, bb, { gloss: 0.6 }, (l, o) => {
        if (rb.el === 'spark' || rb.el === 'tide') {
          const k = THREE.MathUtils.smoothstep(-l.y, -(y0 - L * 0.7), -(y0 - L));
          o.c.lerp(C.elemLight, k);
          o.glow = k * 0.7;
        }
      });
    }
  },
};

export const FAM: Record<Family, FamDef> = { crawler, hopper, glider, swimmer, burrower, stalker, bloomer, drifter };
void flowerHead;

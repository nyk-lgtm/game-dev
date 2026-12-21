import * as THREE from 'three';
import type { Family } from '../core/types';
import { add3, aim, ball, dirOf, lathe, leaf, lerp3, lumpy, mat, onSurface, sphereDeform, tube, type Look, type V3 } from './creature-geo';
import { BARE, coatLook, css, type BackSpots, type CrestKind, type Ellip, type Gait, type RB, type TailKind } from './creature-parts';

export interface Plan {
  body: Ellip;
  head: Ellip;
  /** the face sits on the body (no separate head mesh, no head tilt) */
  headIn: boolean;
  /** pitched up, since the island and the cards both look down at them */
  face: { yaw: number; pitch: number; scale: number; mouthPitch?: number; noMouth?: boolean };
  /** where the head pivots */
  neck: V3;
  bottom: number;
  /** where legs hang, as (x, any y, z): the real height comes from the built body */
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

type Shape = (p: THREE.Vector3) => void;

/** flattens fluff lumps where a face sits straight on the body, so blush and eyes don't sink in */
function calmFace(p: THREE.Vector3): void {
  const l = p.length() || 1;
  p.multiplyScalar(1 + (1 / l - 1) * THREE.MathUtils.smoothstep(p.z / l, 0.15, 0.55));
}

/** the main coat blob for a body variant: fluffy (5) gets lumps */
function coatBlob(rb: RB, e: Ellip, v: number, bone: number, shape?: Shape, seg: [number, number] = [15, 10]): void {
  const g = v === 5 ? lumpy(seg[0], seg[1], 22, 0.1, 11, shape) : shape ? sphereDeform(seg[0], seg[1], shape) : ball(seg[0], seg[1]);
  rb.flesh(g, mat(e.c, [0, 0, 0], e.r), rb.C.main, bone, { ...coatLook(rb), soft: v === 5 ? 1 : coatLook(rb).soft });
}

/** overlapping armour bands hugging the back (plated bodies): along the spine, or down an upright back */
function plates(rb: RB, e: Ellip, bone: number, shape?: Shape, n = 3, upright = false): void {
  const cols = 8;
  for (let i = 0; i < n; i++) {
    const z1 = 0.62 - (i * 1.3) / n, z0 = z1 - 1.3 / n - 0.1;
    // front edge tucked in, rear edge lifted over the next band, then a lip back to the skin
    const rows: [number, number][] = [[z1, 1.02], [z1 - 0.05, 1.055], [(z0 + z1) / 2, 1.075], [z0 + 0.03, 1.09], [z0, 1.02]];
    const pos: number[] = [];
    const idx: number[] = [];
    rows.forEach(([z, k], r) => {
      for (let c = 0; c <= cols; c++) {
        const a = ((c / cols) * 2 - 1) * 1.25;
        const lift = c % cols ? k : 0.97;
        const rho = Math.sqrt(Math.max(0.02, 1 - z * z));
        const p = new THREE.Vector3(Math.sin(a) * rho, Math.cos(a) * rho, z);
        if (upright) p.set(p.x, p.z, -p.y);
        shape?.(p);
        pos.push(p.x * lift, p.y * lift, p.z * lift);
        if (r && c) {
          const q = r * (cols + 1) + c;
          idx.push(q, q - 1, q - cols - 1, q - 1, q - cols - 2, q - cols - 1);
        }
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    rb.put(g, mat(e.c, [0, 0, 0], e.r), rb.C.acc.clone().lerp(rb.C.accDark, i % 2 ? 0.45 : 0.1), bone, { gloss: 0.8 });
  }
}

function backSpots(e: Ellip, dirs: V3[]): BackSpots {
  return dirs.map((d) => onSurface(e.c, e.r, d));
}

const UP: V3 = [0, 1, 0];

// ---------------------------------------------------------------- legs, shared by several families

type LegStyle = 'nub' | 'cone' | 'boot' | 'hook' | 'peg' | 'fuzz' | 'paw' | 'chunky' | 'hoof' | 'stilt' | 'sock' | 'fluffy' | 'stub' | 'claw' | 'tiny' | 'root' | 'vine' | 'bulb' | 'bird';

/** hip and ankle radius, foot half-sizes, how far the foot points forward and out */
const LEGS: Record<LegStyle, { hip: number; ankle: number; foot: V3; fwd?: number; out?: number }> = {
  nub: { hip: 0.068, ankle: 0.048, foot: [0.056, 0.04, 0.066], fwd: 0.014, out: 0.012 },
  cone: { hip: 0.075, ankle: 0.036, foot: [0.036, 0.03, 0.036], out: 0.02 },
  boot: { hip: 0.062, ankle: 0.044, foot: [0.06, 0.048, 0.076], fwd: 0.02, out: 0.012 },
  hook: { hip: 0.066, ankle: 0.042, foot: [0.044, 0.034, 0.052], fwd: 0.012, out: 0.045 },
  peg: { hip: 0.054, ankle: 0.038, foot: [0.042, 0.032, 0.046], fwd: 0.008, out: 0.025 },
  fuzz: { hip: 0.062, ankle: 0.046, foot: [0.066, 0.05, 0.072], fwd: 0.012, out: 0.012 },
  paw: { hip: 0.092, ankle: 0.06, foot: [0.076, 0.05, 0.092], fwd: 0.024 },
  chunky: { hip: 0.108, ankle: 0.08, foot: [0.092, 0.056, 0.105], fwd: 0.022 },
  hoof: { hip: 0.092, ankle: 0.056, foot: [0.064, 0.05, 0.066], fwd: 0.004 },
  stilt: { hip: 0.09, ankle: 0.05, foot: [0.066, 0.046, 0.08], fwd: 0.018 },
  sock: { hip: 0.092, ankle: 0.06, foot: [0.074, 0.052, 0.09], fwd: 0.022 },
  fluffy: { hip: 0.104, ankle: 0.066, foot: [0.092, 0.062, 0.102], fwd: 0.018 },
  stub: { hip: 0.105, ankle: 0.082, foot: [0.092, 0.052, 0.108], fwd: 0.024, out: 0.012 },
  claw: { hip: 0.11, ankle: 0.086, foot: [0.112, 0.056, 0.128], fwd: 0.045, out: 0.03 },
  tiny: { hip: 0.086, ankle: 0.062, foot: [0.07, 0.045, 0.082], fwd: 0.018, out: 0.01 },
  root: { hip: 0.09, ankle: 0.052, foot: [0.05, 0.034, 0.05], out: 0.02 },
  vine: { hip: 0.082, ankle: 0.054, foot: [0.066, 0.046, 0.078], fwd: 0.014, out: 0.012 },
  bulb: { hip: 0.082, ankle: 0.054, foot: [0.082, 0.064, 0.09], fwd: 0.014, out: 0.012 },
  bird: { hip: 0.082, ankle: 0.036, foot: [0.034, 0.024, 0.05], fwd: 0.02 },
};

/** one plump leg grown out of the belly over (x, z) down to the ground, on its own bone */
function leg(rb: RB, P: Plan, x: number, z: number, side: number, style: LegStyle, phase: number): void {
  const C = rb.C;
  const D = LEGS[style];
  // limbs borrowed by a slimmer or wider body scale with it
  const f = Math.max(0.8, Math.min(1.1, P.body.r[0] / 0.27));
  const R0 = D.hip * f, R1 = D.ankle * f;
  const [fx, fy, fz] = [D.foot[0] * f, D.foot[1] * f, D.foot[2] * f];
  const j = rb.joint([x * side, 0, z], UP, R0 * 0.9);
  const b = rb.bone('leg', j.bone, j.p);
  rb.meta.legs.push({ bone: b, side, phase });
  const out = D.out ?? 0;
  const foot: V3 = [j.s[0] + side * out, 0, j.s[2] + 0.004];
  const ankle: V3 = add3(foot, [0, Math.min(fy * 1.05, j.s[1] * 0.75), 0]);
  // legs stay one colour with the coat but skip its pattern, which cut them off at the hip
  const look: Look = { skin: 0.5, gloss: coatLook(rb).gloss, soft: coatLook(rb).soft };
  const toe = add3(foot, [side * 0.004, fy * 0.96, D.fwd ?? 0]);
  const L = Math.max(0.02, j.s[1]);
  // widest where it leaves the skin, so the joint reads as a haunch rather than a peg
  const flare = (t: number) => (R1 + (R0 - R1) * Math.pow(1 - THREE.MathUtils.smoothstep(t, 0.2, 0.95), 1.3)) * (t < 0.1 ? 0.72 : 1);
  // small legs come in dozens
  const lite = D.ankle < 0.05;
  const shaft = (c: THREE.Color, paint?: Parameters<RB['put']>[5]) =>
    rb.put(tube([j.p, lerp3(j.p, ankle, 0.5), ankle], flare, lite ? 4 : 5, lite ? 6 : 8), new THREE.Matrix4(), c, b, look, paint);
  const pad = (c: THREE.Color, r: V3 = [fx, fy, fz], l: Look = look) => rb.put(lite ? ball(8, 5) : ball(9, 6), mat(toe, [0, 0, 0], r), c, b, l);
  /** colour the lowest share of the shaft, softly */
  const dip = (c: THREE.Color, h: number) => (l: THREE.Vector3, o: { c: THREE.Color }) => o.c.lerp(c, 1 - THREE.MathUtils.smoothstep(l.y, L * h, L * h + 0.03));
  /** two little toe creases' worth of bumps along the front */
  const toes = (c: THREE.Color, r: number, spread = 0.55) => {
    for (let i = -1; i <= 1; i++) rb.put(ball(5, 4), mat(add3(toe, [i * fx * spread, -fy * 0.3, fz * (0.86 - Math.abs(i) * 0.1)]), [0, 0, 0], [r, r * 0.85, r]), c, b, { gloss: 0.5 });
  };
  switch (style) {
    case 'nub':
    case 'peg':
      shaft(C.main);
      pad(C.shade);
      return;
    case 'tiny':
    case 'stub':
      shaft(C.main);
      pad(C.main);
      toes(C.belly, 0.02 * f);
      return;
    case 'cone':
      shaft(C.main, dip(C.shade, 0.4));
      pad(C.shade);
      return;
    case 'boot':
      shaft(C.main);
      pad(C.acc, undefined, { gloss: 0.85 });
      return;
    case 'hook':
      shaft(C.main);
      pad(C.main);
      rb.put(ball(6, 5), mat(add3(toe, [side * fx * 0.75, -fy * 0.25, fz * 0.45]), [0, 0, 0], [0.024 * f, 0.02 * f, 0.026 * f]), C.dark, b, { gloss: 0.9 });
      return;
    case 'fuzz':
      shaft(C.main);
      rb.put(lumpy(9, 6, 8, 0.2, 5), mat(toe, [0, 0, 0], [fx, fy, fz]), C.belly, b, { gloss: 0.1, soft: 1 });
      return;
    case 'paw':
    case 'chunky':
      shaft(C.main);
      pad(C.main);
      if (style === 'paw') toes(C.belly, 0.02 * f);
      return;
    case 'sock':
      shaft(C.main, dip(C.belly, 0.3));
      pad(C.belly);
      return;
    case 'fluffy':
      shaft(C.main);
      rb.put(lumpy(10, 7, 9, 0.16, 9), mat(toe, [0, 0, 0], [fx, fy, fz]), C.main, b, { ...look, soft: 1 });
      return;
    case 'hoof':
      shaft(C.main);
      rb.put(lathe([[0.0001, 0], [fx * 1.02, 0], [fx * 1.08, fy * 0.5], [fx * 0.9, fy * 1.35], [0.0001, fy * 1.5]], 10), mat(foot), C.dark, b, { gloss: 0.9 });
      return;
    case 'stilt':
      shaft(C.main, dip(C.acc, 0.42));
      pad(C.acc, undefined, { gloss: 0.7 });
      return;
    case 'claw':
      shaft(C.main);
      pad(C.main);
      // rounded digging nubs, not spikes
      for (let i = -1; i <= 1; i++) rb.put(ball(5, 4), mat(add3(toe, [i * fx * 0.55, -fy * 0.35, fz * (0.93 - Math.abs(i) * 0.12)]), [0, 0, 0], [0.024 * f, 0.02 * f, 0.036 * f]), C.white, b, { gloss: 0.8 });
      return;
    case 'root': {
      const wood = css('hsl(28,42%,48%)').lerp(C.main, 0.25);
      shaft(C.main, dip(wood, 0.45));
      for (let i = -1; i <= 1; i++) {
        const end = add3(foot, [side * 0.03 + i * 0.05, 0.018, 0.05 - Math.abs(i - side * 0.3) * 0.028]);
        rb.put(tube([add3(ankle, [0, 0.01, 0]), add3(lerp3(ankle, end, 0.6), [0, 0.004, 0]), end], (t) => 0.036 * (1 - t * 0.5), 3, 5, true), new THREE.Matrix4(), wood, b, { gloss: 0.3 });
      }
      return;
    }
    case 'vine':
      shaft(C.main, dip(C.leaf, 0.5));
      pad(C.leaf);
      rb.put(leaf(0.1, 0.05, 0.014, 0.03, 0.6, [6, 5]), aim(add3(ankle, [side * R1 * 0.6, 0.01, 0]), [side, 0.55, 0.3], 1, [0, 1, 0]), C.leaf, b, { gloss: 0.4 });
      return;
    case 'bulb':
      shaft(C.main);
      pad(C.acc, undefined, { gloss: 0.7 });
      return;
    case 'bird':
      shaft(C.main, dip(C.beak, 0.35));
      for (let i = -1; i <= 1; i++) rb.put(ball(7, 5), mat(add3(foot, [i * 0.036 * f, 0.021, 0.03 - Math.abs(i) * 0.01]), [0, i * 0.4, 0], [0.024 * f, 0.022, 0.05 * f]), C.beak, b, { gloss: 0.6 });
      return;
  }
}

function fourLegs(rb: RB, P: Plan, front: LegStyle, back: LegStyle): void {
  for (const side of [-1, 1]) {
    leg(rb, P, P.hipF[0], P.hipF[2], side, front, side < 0 ? 0 : 0.5);
    leg(rb, P, P.hipB[0], P.hipB[2], side, back, side < 0 ? 0.5 : 0);
  }
}

// ---------------------------------------------------------------- crawler

const crawler: FamDef = {
  clear: [0.07, 0.08, 0.075, 0.08, 0.07, 0.075],
  gait: 'crawl',
  crests: ['antennae', 'antenna', 'feathers', 'leaves', 'sprout', 'tuft'],
  tails: ['nub', 'stinger', 'fan', 'curl', 'club', 'bulb'],
  plan(v, hv, clear) {
    const hr = headR(0.275, hv);
    if (v === 2) {
      const body: Ellip = { c: [0, clear + 0.21, -0.1], r: [0.27, 0.22, 0.34] };
      const head: Ellip = { c: [0, clear + 0.33, 0.24], r: hr };
      return {
        body, head, headIn: false, face: { yaw: 0.42, pitch: 0.18, scale: 1.06 }, neck: [0, clear + 0.28, 0.12], bottom: clear,
        hipF: [0.16, 0, 0.08], hipB: [0.16, 0, -0.3], side: [0.26, clear + 0.24, -0.02],
        tail: [0, clear + 0.18, -0.42], tailDir: [0, 0.3, -1], tailS: 1, spots: backSpots(body, [[0, 1, -0.2], [0.35, 0.9, 0.1], [-0.3, 0.9, -0.5]]),
      };
    }
    const radii = [[0.17, 0.2, 0.22], [0.14, 0.165, 0.19, 0.205], [], [0.13, 0.145, 0.16, 0.175, 0.185], [0.21, 0.24], [0.18, 0.2, 0.215]][v];
    const n = radii.length;
    const segs: Ellip[] = [];
    let z = 0;
    radii.forEach((r, i) => {
      if (i) z += (radii[i - 1] + r) * 0.6;
      // a gentle hump over plump, overlapping rolls
      segs.push({ c: [0, clear + r * 0.95 + Math.sin(((i + 0.6) / n) * Math.PI) * 0.02, z], r: [r * 1.1, r, r * 0.95] });
    });
    const f = segs[n - 1], b0 = segs[0];
    const head: Ellip = { c: [0, clear + 0.35, f.c[2] + f.r[2] * 0.55 + 0.09], r: hr };
    const d = -((b0.c[2] - b0.r[2]) + (head.c[2] + hr[2])) / 2;
    for (const s of segs) s.c[2] += d;
    head.c[2] += d;
    const zmin = b0.c[2], zmax = f.c[2];
    const maxR = Math.max(...radii);
    const body: Ellip = { c: [0, clear + maxR, (zmin + zmax) / 2], r: [maxR, maxR, (zmax - zmin) / 2 + maxR] };
    return {
      body, head, headIn: false, face: { yaw: 0.42, pitch: 0.18, scale: 1.06 }, neck: [0, f.c[1] + 0.05, f.c[2] + 0.06], bottom: clear,
      hipF: [f.r[0] * 0.58, 0, f.c[2]], hipB: [b0.r[0] * 0.58, 0, b0.c[2]], side: [maxR, segs[n >> 1].c[1] + 0.02, segs[n >> 1].c[2]],
      tail: [0, b0.c[1] + 0.02, b0.c[2] - b0.r[2] * 0.8], tailDir: [0, 0.4, -1], tailS: 0.9,
      spots: segs.slice(0, -1).reverse().map((s, i) => onSurface(s.c, s.r, [i % 2 ? 0.3 : -0.3, 1, -0.1])),
      segs,
    };
  },
  body(rb, P, v, bone) {
    if (!P.segs) {
      const shape: Shape = (p) => {
        if (p.y < -0.4) p.y = -0.4 + (p.y + 0.4) * 0.55;
      };
      coatBlob(rb, P.body, 0, bone, shape);
      plates(rb, P.body, bone, shape, 4);
      return;
    }
    P.segs.forEach((s) => {
      const sb = rb.bone('seg', bone, s.c);
      rb.meta.segs.push(sb);
      coatBlob(rb, s, v, sb, undefined, P.segs!.length > 3 ? [11, 8] : [13, 9]);
    });
  },
  limbs(rb, P, v) {
    const style: LegStyle = (['nub', 'cone', 'boot', 'hook', 'peg', 'fuzz'] as const)[v];
    // a pair under the middle of each roll; pegs come in twice the number
    const rows: [number, number][] = [];
    const twice = v === 4;
    if (P.segs) for (const s of P.segs) for (const k of twice ? [-0.42, 0.42] : [0]) rows.push([s.r[0] * 0.58, s.c[2] + s.r[2] * k]);
    else for (let i = 0, n = twice ? 5 : 3; i < n; i++) {
      const h = lerp3(P.hipB, P.hipF, i / (n - 1));
      rows.push([h[0], h[2]]);
    }
    rows.forEach(([x, z], i) => {
      const t = i / Math.max(1, rows.length - 1);
      for (const side of [-1, 1]) leg(rb, P, x, z, side, style, t * 1.4 + (side < 0 ? 0 : 0.5));
    });
  },
};

// ---------------------------------------------------------------- hopper

const hopper: FamDef = {
  clear: [0.055, 0.055, 0.055, 0.055, 0.06, 0.13],
  gait: 'hop',
  crests: ['bunny', 'lop', 'bobears', 'bear', 'hornears', 'cat'],
  tails: ['fluff', 'long', 'curl', 'poms', 'leaf', 'ribbon'],
  plan(v, hv, clear) {
    const r = ([[0.225, 0.215, 0.205], [0.195, 0.24, 0.19], [0.225, 0.215, 0.205], [0.21, 0.24, 0.215], [0.255, 0.195, 0.23], [0.23, 0.215, 0.215]] as V3[])[v];
    const body: Ellip = { c: [0, clear + r[1] * 0.95, -0.03], r };
    const hr = headR(0.3, hv);
    const head: Ellip = { c: [0, body.c[1] + r[1] * 0.62 + hr[1] * 0.58, 0.02], r: hr };
    return {
      body, head, headIn: false, face: { yaw: 0.42, pitch: 0.17, scale: 1.06 }, neck: [0, body.c[1] + r[1] * 0.6, 0], bottom: clear,
      hipF: [r[0] * 0.5, 0, 0.1], hipB: [r[0] * 0.55, 0, -0.07], side: [r[0] * 0.95, body.c[1] - r[1] * 0.35, -0.05],
      tail: [0, clear + r[1] * 0.6, -r[2] * 0.95 - 0.03], tailDir: [0, 0.25, -1], tailS: 0.9,
      spots: backSpots(body, [[0, 0.45, -0.85], [0.6, 0.35, -0.65], [-0.6, 0.3, -0.6]]),
    };
  },
  body(rb, P, v, bone) {
    const shape: Shape = (p) => {
      const k = 1 + Math.max(0, -p.y) * 0.16;
      p.x *= k;
      p.z *= k;
    };
    coatBlob(rb, P.body, v, bone, shape);
    if (v === 2) plates(rb, P.body, bone, shape, 3, true);
  },
  limbs(rb, P, v, bone) {
    const C = rb.C;
    const f = Math.max(0.8, Math.min(1.15, P.body.r[0] / 0.24));
    const look: Look = { skin: 0.5, gloss: coatLook(rb).gloss, soft: coatLook(rb).soft };
    const { c, r } = P.body;
    void bone;
    for (const side of [-1, 1]) {
      // haunch and big foot on one bone: the thigh sits low in the flank and swallows the joint
      const z = P.segs ? P.segs[0].c[2] : c[2] - r[2] * 0.15;
      const hj = rb.joint([side * 2, P.bottom + 0.1 * f, z], [-side, 0, 0], 0.06 * f);
      const hb = rb.bone('leg', hj.bone, hj.p);
      rb.meta.legs.push({ bone: hb, side, phase: 0 });
      const th: V3 = [0.088 * f, Math.min(0.125 * f, hj.s[1] * 0.95), 0.135 * f];
      const haunch = add3(hj.s, [-side * th[0] * 0.35, 0, 0]);
      if (v === 4) rb.put(lumpy(10, 7, 9, 0.14, 3), mat(haunch, [0, 0, 0], th), C.main, hb, { ...look, soft: 1 });
      else rb.put(ball(10, 7), mat(haunch, [0, 0, 0], th), C.main, hb, look);
      const fr: V3 = v === 3 ? [0.062 * f, 0.045, 0.11 * f] : v === 1 ? [0.078 * f, 0.042, 0.15 * f] : [0.076 * f, 0.05, 0.145 * f];
      const foot: V3 = [haunch[0] + side * 0.012, fr[1] * 0.98, haunch[2] + 0.115 * f];
      // springy: a stout shin between the raised haunch and the foot
      if (v === 5) rb.put(tube([haunch, add3(lerp3(haunch, foot, 0.5), [0, 0, -0.04]), add3(foot, [0, 0.01, -0.06])], (t) => (0.085 - t * 0.032) * f, 4, 8), new THREE.Matrix4(), C.main, hb, look);
      const fc = v === 0 || v === 4 ? C.belly : v === 1 ? C.acc : C.main;
      if (v === 4) rb.put(lumpy(10, 7, 9, 0.18, 7), mat(foot, [0, 0, 0], [fr[0] * 1.15, fr[1] * 1.2, fr[2] * 0.95]), fc, hb, { gloss: 0.1, soft: 1 });
      else rb.put(ball(10, 7), mat(foot, [0, side * 0.12, 0], fr), fc, hb, BARE);
      if (v === 1) for (let i = -1; i <= 1; i++) rb.put(ball(7, 5), mat(add3(foot, [(i * 0.044 + side * 0.016) * f, -0.012, (0.13 - Math.abs(i) * 0.016) * f]), [0, 0, 0], [0.032 * f, 0.027, 0.034 * f]), C.acc, hb, BARE);
      if (v === 2) for (let i = -1; i <= 1; i++) rb.put(ball(6, 4), mat(add3(foot, [(i * 0.034 + side * 0.012) * f, 0.022, (0.118 - Math.abs(i) * 0.012) * f]), [0, 0, 0], [0.018, 0.014, 0.014]), C.inner, hb, { gloss: 0.2 });
      // a stubby arm held on the chest
      const R = (v === 3 ? 0.042 : 0.05) * f;
      const seg = P.segs?.[P.segs.length - 1];
      const from: V3 = seg ? seg.c : [c[0], c[1] + (P.headIn ? -r[1] * 0.22 : r[1] * 0.25), c[2]];
      const aj = rb.joint([from[0] + side * 0.82 * 3, from[1], from[2] + 0.58 * 3], [-side * 0.82, 0, -0.58], R * 1.1);
      const ab = rb.bone('arm', aj.bone, aj.p);
      rb.meta.legs.push({ bone: ab, side, phase: 0.5 });
      const paw: V3 = add3(aj.s, [side * 0.012, -0.075, 0.058]);
      rb.put(tube([aj.p, aj.s, paw], (t) => R * (1.3 - t * 0.35), 5, 8), new THREE.Matrix4(), C.main, ab, look);
      rb.put(ball(8, 6), mat(paw, [0, 0, 0], R * 1.04), v === 0 ? C.belly : C.main, ab, BARE);
    }
  },
};

// ---------------------------------------------------------------- glider

const glider: FamDef = {
  clear: [0.075, 0.075, 0.075, 0.075, 0.075, 0.075],
  gait: 'flutter',
  crests: ['feathers', 'tuft', 'antennae', 'cat', 'sprout', 'crown'],
  tails: ['fan', 'streamer', 'curl', 'fluff', 'ribbon', 'leaf'],
  plan(v, _hv, clear) {
    const r = ([[0.35, 0.34, 0.33], [0.3, 0.38, 0.29], [0.35, 0.34, 0.33], [0.32, 0.33, 0.37], [0.39, 0.31, 0.35], [0.36, 0.34, 0.34]] as V3[])[v];
    const body: Ellip = { c: [0, clear + r[1] * 0.9, 0], r };
    return {
      body, head: body, headIn: true, face: { yaw: 0.42, pitch: 0.26, scale: 0.94, noMouth: true }, neck: body.c, bottom: clear,
      hipF: [0.13, 0, 0.09], hipB: [0.13, 0, -0.12], side: [r[0] * 0.9, body.c[1] + 0.01, -0.05],
      tail: [0, clear + r[1] * 0.5, -r[2] * 0.9], tailDir: [0, -0.1, -1], tailS: 1.1,
      spots: backSpots(body, [[0, 0.5, -0.85], [0.5, 0.4, -0.75], [-0.5, 0.35, -0.75]]),
    };
  },
  body(rb, P, v, bone, head) {
    const shape: Shape = (p) => {
      if (v === 5) calmFace(p);
      if (p.y < -0.5) p.y = -0.5 + (p.y + 0.5) * 0.8;
      // a hint of a pear, so the face sits on the narrower half
      const k = 1 - Math.max(0, p.y) * 0.05 + Math.max(0, -p.y) * 0.08;
      p.x *= k;
    };
    coatBlob(rb, P.body, v, bone, shape);
    if (v === 2) plates(rb, P.body, bone, shape, 3, true);
    // a stubby bill
    const q = onSurface(P.body.c, P.body.r, dirOf(0, 0.04));
    rb.put(ball(10, 7), mat(add3(q.p, q.n, 0.004), [0.25, 0, 0], [0.056, 0.034, 0.052]), rb.C.beak, head, { gloss: 0.8 });
  },
  limbs(rb, P, v) {
    const C = rb.C;
    const look: Look = { skin: 0.5, gloss: coatLook(rb).gloss, soft: coatLook(rb).soft };
    for (const side of [-1, 1]) {
      const j = rb.joint([side * 3, P.side[1], P.side[2]], [-side, 0, 0], 0.045);
      const wb = rb.bone('wing', j.bone, j.p);
      rb.meta.wings.push({ bone: wb, side });
      const s = j.p;
      const base = aim(s, [side * 0.9, -0.12, -0.42], 1, [0, 0, 1]);
      // every wing starts from the same soft shoulder, whatever grows out of it
      rb.put(ball(9, 7), base.clone().multiply(mat([0, 0, 0.045], [0, 0, 0], [0.075, 0.05, 0.075])), C.main, wb, look);
      if (v === 0 || v === 5) {
        for (let i = 0; i < 3; i++) {
          const len = 0.34 - i * 0.05;
          const m = base.clone().multiply(mat([(1 - i) * 0.035 * -side, i * 0.008, 0], [0, (i - 1) * 0.42 * side, 0]));
          if (v === 5) rb.put(leaf(len, 0.1, 0.022, 0.03, 0.55, [8, 6]), m, C.leaf, wb, { gloss: 0.4 }, (l, o) => o.c.lerp(C.leaf.clone().offsetHSL(0.04, 0, 0.12), Math.min(1, l.z / len)));
          else rb.put(leaf(len, 0.088, 0.034, 0.0, 0.42, [8, 6]), m, C.main, wb, look, (l, o) => o.c.lerp(i % 2 ? C.accDark : C.acc, THREE.MathUtils.smoothstep(l.z / len, 0.35, 0.6)));
        }
      } else if (v === 1) {
        rb.put(lumpy(11, 8, 9, 0.14, 5), base.clone().multiply(mat([0, 0, 0.13], [0, 0, 0], [0.12, 0.055, 0.16])), C.main, wb, { ...look, soft: 1 }, (l, o) => o.c.lerp(C.belly, THREE.MathUtils.smoothstep(l.z, 0.2, 0.7) * 0.8));
      } else if (v === 2) {
        const memb = sphereDeform(14, 7, (p) => {
          const a = Math.atan2(p.x * side, p.z);
          const scallop = 1 - 0.2 * Math.abs(Math.sin(a * 2.5)) * (Math.abs(a) < 2.2 ? 1 : 0);
          p.set(p.x * 0.17 * scallop, p.y * 0.02, p.z * 0.2 * scallop);
        });
        rb.put(memb, base.clone().multiply(mat([0, 0, 0.17])), C.accDark, wb, { gloss: 0.5 });
        for (const [a, l] of [[-0.6, 0.22], [0.05, 0.33], [0.65, 0.23]]) rb.put(tube([[0, 0, 0.02], [Math.sin(a) * l, 0.012, Math.cos(a) * l]], (k) => 0.022 * (1 - k * 0.5), 3, 5, true), base, C.main, wb, look);
      } else if (v === 3) {
        for (const [x, z, sx, sz] of [[0.06, 0.17, 0.14, 0.165], [-0.09, 0.11, 0.1, 0.11]] as const)
          rb.put(ball(12, 7), base.clone().multiply(mat([x * -side, x < 0 ? -0.008 : 0.008, z], [0, 0, 0], [sx, 0.022, sz])), C.acc, wb, { gloss: 0.6 }, (l, o) => {
            const d = Math.hypot(l.x, l.z);
            if (d > 0.78) o.c.copy(C.accDark);
            else if (Math.hypot(l.x, l.z - 0.3) < 0.3) o.c.copy(C.elemLight);
          });
      } else {
        for (const [a, len] of [[0.28, 0.38], [-0.42, 0.3]] as const)
          rb.put(leaf(len, 0.09, 0.012, 0, 0.38, [8, 6]), base.clone().multiply(mat([0, a * 0.03, 0], [0, -a * side, 0])), C.elemLight, wb, { glass: true, gloss: 1 }, (l, o) => o.c.lerp(C.acc, Math.min(1, l.z / len) * 0.5));
      }
    }
    for (const side of [-1, 1]) leg(rb, P, P.segs ? P.hipF[0] : 0.115, P.segs ? P.segs[P.segs.length >> 1].c[2] : P.body.c[2] + 0.03, side, 'bird', side < 0 ? 0 : 0.5);
  },
};

// ---------------------------------------------------------------- swimmer

const swimmer: FamDef = {
  clear: [0.03, 0.03, 0.085, 0.03, 0.095, 0.03],
  gait: 'swim',
  crests: ['fin', 'frill', 'antenna', 'crown', 'unicorn', 'tuft'],
  tails: ['fin', 'paddle', 'long', 'ribbon', 'fan', 'leaf'],
  plan(v, hv, clear) {
    const r = ([[0.27, 0.23, 0.4], [0.235, 0.21, 0.44], [0.27, 0.23, 0.4], [0.25, 0.23, 0.47], [0.33, 0.28, 0.37], [0.28, 0.24, 0.4]] as V3[])[v];
    const body: Ellip = { c: [0, clear + r[1] * 0.85, -0.1], r };
    const h0 = headR(0.29, hv);
    // a wide, low head that melts into the body
    const hr: V3 = [h0[0] * 1.16, h0[1] * 0.94, h0[2]];
    const head: Ellip = { c: [0, clear + hr[1] * 0.93, body.c[2] + r[2] * 0.62], r: hr };
    return {
      body, head, headIn: false, face: { yaw: 0.47, pitch: 0.17, scale: 1.06 }, neck: [0, head.c[1] - 0.05, head.c[2] - 0.12], bottom: clear,
      hipF: [r[0] * 0.62, 0, body.c[2] + r[2] * 0.3], hipB: [r[0] * 0.5, 0, body.c[2] - r[2] * 0.45], side: [r[0] * 0.85, clear + r[1] * 0.55, body.c[2] + r[2] * 0.05],
      tail: [0, body.c[1] + 0.02, body.c[2] - r[2] * 0.9], tailDir: [0, 0.2, -1], tailS: 1.15,
      spots: backSpots(body, [[0, 1, -0.25], [0.35, 0.9, -0.5], [-0.35, 0.9, 0.05]]),
    };
  },
  body(rb, P, v, bone) {
    const shape: Shape = (p) => {
      if (p.z < 0) {
        const k = 1 + p.z * 0.3;
        p.x *= k;
        p.y *= k;
      }
      if (p.y < -0.45) p.y = -0.45 + (p.y + 0.45) * 0.6;
    };
    coatBlob(rb, P.body, v, bone, shape);
    if (v === 2) plates(rb, P.body, bone, shape, 4);
  },
  limbs(rb, P, v) {
    const C = rb.C;
    if (v === 2 || v === 4) {
      const s = v === 2 ? 'nub' : 'stub';
      fourLegs(rb, P, s, s);
      return;
    }
    for (const side of [-1, 1]) {
      const j = rb.joint([side * 3, P.side[1], P.side[2]], [-side, 0, 0], 0.045);
      const fb = rb.bone('fin', j.bone, j.p);
      rb.meta.legs.push({ bone: fb, side, phase: side < 0 ? 0 : 0.5 });
      const dir: V3 = v === 5 ? [side, -0.12, -0.35] : [side * 0.9, -0.35, -0.3];
      const m = aim(j.p, dir, 1, [0, 1, 0]);
      const look: Look = v === 3 ? { glass: true, gloss: 1 } : { gloss: 0.7 };
      const bare: Look = { skin: 0.5, gloss: coatLook(rb).gloss, soft: coatLook(rb).soft };
      // a fleshy root in coat colour, then the paddle takes over
      rb.put(ball(9, 7), m.clone().multiply(mat([0, 0, 0.045], [0, 0, 0], [0.07, 0.048, 0.075])), C.main, fb, bare);
      const paddle = (len: number, w: number, t: number, c: THREE.Color, curl = 0, l = look) =>
        rb.put(leaf(len, w, t, curl, 0.36, [9, 7]), m, c, fb, l, (p, o) => { if (v !== 3) o.c.copy(C.main).lerp(c, THREE.MathUtils.smoothstep(p.z / len, 0.25, 0.55)); });
      if (v === 0) paddle(0.27, 0.1, 0.042, C.acc);
      else if (v === 1) paddle(0.22, 0.125, 0.045, C.acc);
      else if (v === 3) {
        paddle(0.3, 0.12, 0.022, C.acc, 0.03);
        rb.put(leaf(0.22, 0.09, 0.02, 0.03, 0.4, [8, 6]), m.clone().multiply(mat([0, -0.02, 0], [0.4, 0, 0])), C.elemLight, fb, look);
      } else paddle(0.38, 0.12, 0.03, C.accDark);
    }
  },
};

// ---------------------------------------------------------------- burrower

const burrower: FamDef = {
  clear: [0.075, 0.075, 0.07, 0.07, 0.085, 0.08],
  gait: 'waddle',
  crests: ['bear', 'cat', 'horns', 'sprout', 'unicorn', 'tuft'],
  tails: ['nub', 'long', 'club', 'fluff', 'paddle', 'curl'],
  plan(v, hv, clear) {
    const r = ([[0.36, 0.29, 0.35], [0.31, 0.31, 0.32], [0.36, 0.29, 0.35], [0.33, 0.28, 0.42], [0.41, 0.28, 0.36], [0.37, 0.3, 0.36]] as V3[])[v];
    const body: Ellip = { c: [0, clear + r[1] * 0.82, -0.08], r };
    const h0 = headR(0.27, hv);
    const hr: V3 = [h0[0] * 1.08, h0[1] * 0.96, h0[2]];
    const head: Ellip = { c: [0, clear + r[1] * 1.0, body.c[2] + r[2] * 0.68], r: hr };
    const snout: Ellip = { c: add3(head.c, [0, -hr[1] * 0.2, hr[2] * 0.82]), r: [hr[0] * 0.46, hr[1] * 0.34, hr[2] * 0.36] };
    return {
      body, head, headIn: false, face: { yaw: 0.49, pitch: 0.26, scale: 1 }, neck: [0, head.c[1] - 0.08, head.c[2] - 0.1], bottom: clear,
      hipF: [r[0] * 0.62, 0, body.c[2] + r[2] * 0.4], hipB: [r[0] * 0.55, 0, body.c[2] - r[2] * 0.5], side: [r[0] * 0.95, body.c[1], body.c[2]],
      tail: [0, clear + r[1] * 0.75, body.c[2] - r[2] * 0.95], tailDir: [0, 0.3, -1], tailS: 0.9,
      spots: backSpots(body, [[0, 1, -0.3], [0.4, 0.85, -0.1], [-0.4, 0.85, -0.45]]), snout,
    };
  },
  body(rb, P, v, bone, head) {
    const shape: Shape = (p) => {
      if (p.y < -0.5) p.y = -0.5 + (p.y + 0.5) * 0.64;
    };
    coatBlob(rb, P.body, v, bone, shape);
    if (v === 2) plates(rb, P.body, bone, shape, 4);
    const C = rb.C;
    const S = P.snout!;
    rb.put(ball(10, 7), mat(S.c, [0, 0, 0], S.r), C.belly, head, { skin: 0.5, gloss: 0.5 });
    const tip = onSurface(S.c, S.r, [0, 0.45, 1]);
    rb.put(ball(9, 6), mat(add3(tip.p, tip.n, -0.008), [0, 0, 0], [0.052, 0.036, 0.034]), css('hsl(345,70%,62%)').lerp(C.dark, 0.15), head, { gloss: 1 });
  },
  limbs(rb, P, v) {
    const [fs, bs] = ([['stub', 'stub'], ['claw', 'stub'], ['claw', 'tiny'], ['tiny', 'tiny'], ['hoof', 'hoof'], ['fluffy', 'fluffy']] as LegStyle[][])[v];
    fourLegs(rb, P, fs, bs);
  },
};

// ---------------------------------------------------------------- stalker

const stalker: FamDef = {
  clear: [0.15, 0.13, 0.155, 0.21, 0.15, 0.14],
  gait: 'prowl',
  crests: ['cat', 'antlers', 'bunny', 'unicorn', 'crown', 'horns'],
  tails: ['long', 'brush', 'curl', 'flame', 'poms', 'ribbon'],
  plan(v, hv, clear) {
    const r = ([[0.2, 0.18, 0.31], [0.175, 0.165, 0.32], [0.2, 0.18, 0.31], [0.185, 0.17, 0.37], [0.235, 0.205, 0.3], [0.21, 0.19, 0.31]] as V3[])[v];
    const body: Ellip = { c: [0, clear + r[1] * 0.95, -0.1], r };
    const h0 = headR(0.27, hv);
    const hr: V3 = [h0[0] * 1.08, h0[1] * 0.96, h0[2]];
    const head: Ellip = { c: [0, body.c[1] + 0.19, body.c[2] + r[2] * 0.95], r: hr };
    const snout: Ellip = { c: add3(head.c, [0, -hr[1] * 0.24, hr[2] * 0.8]), r: [hr[0] * 0.42, hr[1] * 0.32, hr[2] * 0.36] };
    return {
      body, head, headIn: false, face: { yaw: 0.47, pitch: 0.24, scale: 1, mouthPitch: -0.2 }, neck: [0, body.c[1] + 0.08, head.c[2] - 0.12], bottom: clear,
      hipF: [r[0] * 0.55, 0, body.c[2] + r[2] * 0.5], hipB: [r[0] * 0.55, 0, body.c[2] - r[2] * 0.55], side: [r[0] * 0.9, body.c[1] + 0.02, body.c[2] + 0.04],
      tail: [0, body.c[1] + 0.05, body.c[2] - r[2] * 0.92], tailDir: [0, 0.45, -1], tailS: 1.1,
      spots: backSpots(body, [[0, 1, -0.3], [0.35, 0.9, 0.1], [-0.35, 0.9, -0.6]]), snout,
    };
  },
  body(rb, P, v, bone, head) {
    coatBlob(rb, P.body, v, bone);
    if (v === 2) plates(rb, P.body, bone, undefined, 3);
    const C = rb.C;
    // neck reaches into the head so tilts never open a gap
    const n0: V3 = [0, P.body.c[1] + P.body.r[1] * 0.1, P.body.c[2] + P.body.r[2] * 0.5];
    rb.put(tube([n0, lerp3(n0, P.head.c, 0.5), add3(P.head.c, [0, -0.04, -0.04])], (t) => 0.15 - t * 0.01, 6, 10), new THREE.Matrix4(), C.main, bone, { ...coatLook(rb), skin: 0.5 });
    if (v === 5) rb.put(lumpy(11, 8, 9, 0.18, 13), mat(add3(n0, [0, 0.03, 0.07]), [0, 0, 0], [0.18, 0.16, 0.16]), C.belly, bone, { gloss: 0.1, soft: 1 });
    const S = P.snout!;
    rb.put(ball(10, 7), mat(S.c, [0, 0, 0], S.r), C.belly, head, { skin: 0.5, gloss: 0.5 });
    const tip = onSurface(S.c, S.r, [0, 0.6, 1]);
    rb.put(ball(9, 6), mat(add3(tip.p, tip.n, -0.006), [0.2, 0, 0], [0.042, 0.028, 0.026]), C.dark, head, { gloss: 1 });
  },
  limbs(rb, P, v) {
    const s = (['paw', 'chunky', 'hoof', 'stilt', 'sock', 'fluffy'] as const)[v];
    fourLegs(rb, P, s, s);
  },
};

// ---------------------------------------------------------------- bloomer

const bloomer: FamDef = {
  clear: [0.075, 0.08, 0.075, 0.07, 0.085, 0.08],
  gait: 'sway',
  crests: ['flower', 'sprout', 'leaves', 'tulip', 'mushroom', 'antenna'],
  tails: ['leaf', 'curl', 'fluff', 'fan', 'ribbon', 'bulb'],
  plan(v, hv, clear) {
    const r = ([[0.2, 0.185, 0.19], [0.17, 0.2, 0.17], [0.2, 0.185, 0.19], [0.185, 0.205, 0.19], [0.235, 0.17, 0.215], [0.205, 0.185, 0.2]] as V3[])[v];
    const body: Ellip = { c: [0, clear + r[1] * 0.95, -0.02], r };
    const hr = headR(0.28, hv);
    const head: Ellip = { c: [0, body.c[1] + r[1] * 0.65 + hr[1] * 0.62, 0.03], r: hr };
    return {
      body, head, headIn: false, face: { yaw: 0.42, pitch: 0.17, scale: 1.06 }, neck: [0, body.c[1] + r[1] * 0.7, 0.02], bottom: clear,
      hipF: [r[0] * 0.55, 0, 0.06], hipB: [r[0] * 0.55, 0, -0.08], side: [r[0] * 0.92, body.c[1] + 0.03, 0],
      tail: [0, clear + r[1] * 0.6, body.c[2] - r[2] * 0.92], tailDir: [0, 0.3, -1], tailS: 0.8,
      spots: backSpots(body, [[0, 0.5, -0.8], [0.6, 0.3, -0.7], [-0.6, 0.3, -0.7]]),
    };
  },
  body(rb, P, v, bone, head) {
    const C = rb.C;
    const shape: Shape = (p) => {
      // a bulb: widest low down
      const k = 1 + Math.max(0, -p.y) * 0.22;
      p.x *= k;
      p.z *= k;
    };
    coatBlob(rb, P.body, v === 5 ? 0 : v, bone, shape);
    if (v === 2) plates(rb, P.body, bone, shape, 3, true);
    // the petal collar framing the face; its own bone so it can flutter
    const pb = rb.bone('petals', head, P.head.c);
    rb.meta.petals = pb;
    const R = P.head.r[0];
    const n = [7, 9, 6, 5, 7, 10][v];
    const c = add3(P.head.c, [0, 0, -R * 0.25]);
    for (let layer = 0; layer < (v === 2 ? 2 : 1); layer++)
      for (let i = 0; i < n; i++) {
        const a = ((i + layer * 0.5) / n) * Math.PI * 2;
        const len = R * (v === 3 ? 1.0 : v === 1 ? 0.85 : 0.86) * (layer ? 0.9 : 1);
        const w = R * (v === 1 ? 0.3 : v === 3 ? 0.56 : v === 5 ? 0.2 : 0.42);
        const m = mat(c, [0, 0, a]).multiply(mat([0, R * 0.62, -layer * 0.03], [-Math.PI / 2 + (v === 4 ? 0.5 : 0.18), 0, 0]));
        const pc = layer ? C.accDark : C.petal;
        if (v === 5) rb.put(ball(8, 6), m.clone().multiply(mat([0, 0, len * 0.5], [0, 0, 0], [w * 1.25, w, len * 0.42])), C.belly, pb, { gloss: 0.1, soft: 1 });
        else rb.put(leaf(len, w, R * 0.07, R * 0.08, v === 1 ? 0.6 : 0.4, v === 2 ? [7, 5] : [8, 6]), m, pc, pb, { gloss: 0.55, soft: 0.4 }, (l, o) => o.c.lerp(C.white, Math.max(0, l.z / len - 0.55) * 0.5).lerp(C.acc, Math.max(0, 0.45 - l.z / len)));
      }
  },
  limbs(rb, P, v, bone) {
    const C = rb.C;
    const style: LegStyle = (['root', 'bulb', 'tiny', 'nub', 'vine', 'bulb'] as const)[v];
    const z = P.segs ? P.segs[P.segs.length >> 1].c[2] : (P.hipF[2] + P.hipB[2]) / 2 + 0.01;
    void bone;
    if (v === 3) {
      // one stout stem on a skirt of leaf toes
      const j = rb.joint([0, 0, z], UP, 0.07);
      const b = rb.bone('leg', j.bone, j.p);
      rb.meta.legs.push({ bone: b, side: 1, phase: 0 });
      const R = Math.min(0.15, P.body.r[0] * 0.75);
      rb.put(tube([j.p, lerp3(j.p, [j.s[0], 0.03, j.s[2]], 0.6), [j.s[0], 0.03, j.s[2]]], (t) => R * (t < 0.1 ? 0.5 : 1 - THREE.MathUtils.smoothstep(t, 0.1, 0.7) * 0.25), 5, 12), new THREE.Matrix4(), C.main, b, { skin: 0.5, gloss: 0.5 });
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const d: V3 = [Math.sin(a), 0, Math.cos(a)];
        rb.put(ball(8, 6), mat([j.s[0] + d[0] * R * 0.85, 0.036, j.s[2] + d[2] * R * 0.85], [0, a, 0], [0.066, 0.038, 0.085]), C.leaf, b, { gloss: 0.4 });
      }
    } else for (const side of [-1, 1]) leg(rb, P, P.hipF[0], z, side, style, side < 0 ? 0 : 0.5);
    if (v === 2) {
      // a ruff of leaves under the belly, rooted in it
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        const d: V3 = [Math.sin(a), 0, Math.cos(a)];
        const y = P.bottom + P.body.r[1] * 0.42;
        const mid = P.segs ? z : P.body.c[2];
        const j = rb.joint([d[0] * 3, y, mid + d[2] * 3], [-d[0], 0, -d[2]], 0.04);
        rb.put(leaf(0.2, 0.09, 0.02, -0.03, 0.42, [6, 4]), aim(j.p, [d[0], -0.5, d[2]], 1, [0, 1, 0]), C.leaf, j.bone, { gloss: 0.4 }, (l, o) => o.c.lerp(C.leaf.clone().offsetHSL(0.04, 0, 0.1), Math.min(1, l.z / 0.2)));
      }
    }
    if (v === 1 || v === 4) {
      for (const side of [-1, 1]) {
        const j = rb.joint([side * 3, P.side[1], P.side[2]], [-side, 0, 0], 0.045);
        const ab = rb.bone('arm', j.bone, j.p);
        rb.meta.wings.push({ bone: ab, side });
        const m = aim(j.p, [side, 0.12, 0.3], 1, [0, 1, 0]);
        rb.put(ball(8, 6), m.clone().multiply(mat([0, 0, 0.035], [0, 0, 0], [0.05, 0.042, 0.06])), C.main, ab, { skin: 0.5, gloss: 0.5 });
        rb.put(leaf(0.24, 0.085, 0.028, 0.04, 0.45, [8, 6]), m, C.leaf, ab, { gloss: 0.4 }, (l, o) => o.c.lerp(C.leaf.clone().offsetHSL(0.04, 0, 0.1), Math.min(1, l.z / 0.2)));
      }
    }
  },
};

// ---------------------------------------------------------------- drifter

const drifter: FamDef = {
  clear: [0.2, 0.21, 0.17, 0.22, 0.2, 0.18],
  gait: 'float',
  crests: ['bobble', 'crown', 'frill', 'tuft', 'fin', 'flower'],
  tails: ['ribbon', 'streamer', 'curl', 'bulb', 'fin', 'leaf'],
  plan(v, _hv, clear) {
    const r = ([[0.37, 0.34, 0.35], [0.32, 0.38, 0.32], [0.38, 0.33, 0.36], [0.42, 0.29, 0.4], [0.34, 0.34, 0.34], [0.37, 0.33, 0.35]] as V3[])[v];
    const bottom = clear;
    const body: Ellip = { c: [0, bottom + r[1] * 0.62, 0], r };
    return {
      body, head: body, headIn: true, face: { yaw: 0.44, pitch: 0.2, scale: 1.04 }, neck: body.c, bottom,
      hipF: [0.17, 0, 0.13], hipB: [0.17, 0, -0.13], side: [r[0] * 0.95, body.c[1] - 0.04, -0.03],
      tail: [0, body.c[1] - 0.02, -r[2] * 0.9], tailDir: [0, -0.1, -1], tailS: 1,
      spots: backSpots(body, [[0, 1, -0.3], [0.45, 0.8, -0.4], [-0.45, 0.8, -0.4]]),
    };
  },
  body(rb, P, v, bone) {
    const { c, r } = P.body;
    const look = coatLook(rb);
    if (v === 4) {
      rb.flesh(ball(16, 12), mat(c, [0, 0, 0], r), rb.C.main, bone, look);
      return;
    }
    if (v === 5) {
      rb.flesh(lumpy(18, 13, 16, 0.14, 21, (p) => {
        calmFace(p);
        if (p.y < -0.4) p.y = -0.4 + (p.y + 0.4) * 0.35;
      }), mat(c, [0, 0, 0], r), rb.C.main, bone, { ...look, soft: 1 });
      return;
    }
    // a bell whose underside tucks in, on a frill of fat round lobes
    const prof: [number, number][] = [];
    // follows the ellipse past the face so blush and mouth stay on the surface
    for (let i = 0; i <= 10; i++) {
      const a = (i / 10) * Math.PI * 0.66;
      prof.push([Math.sin(a), Math.cos(a)]);
    }
    prof.push([0.78, -0.52], [0.45, -0.46], [0.0001, -0.42]);
    // lathe wants the profile bottom-up or the faces point inward
    rb.flesh(lathe(prof.reverse(), 16), mat(c, [0, 0, 0], r), rb.C.main, bone, look);
    const n = v === 2 ? 10 : 8;
    const lobe = v === 2 ? rb.C.acc : rb.C.main.clone().lerp(rb.C.belly, 0.4);
    for (let i = 0; i < n; i++) {
      const a = ((i + 0.5) / n) * Math.PI * 2;
      rb.put(ball(8, 5), mat([c[0] + Math.sin(a) * r[0] * 0.79, c[1] - r[1] * 0.52, c[2] + Math.cos(a) * r[2] * 0.79], [0, a, 0], [r[0] * (2.75 / n), r[1] * 0.2, r[2] * 0.2]), lobe, bone, { skin: 0.5, gloss: look.gloss, soft: look.soft });
    }
    // inner glow under the bell
    rb.put(ball(8, 5), mat(add3(c, [0, -r[1] * 0.44, 0]), [0, 0, 0], [r[0] * 0.5, r[1] * 0.12, r[2] * 0.5]), rb.C.elemLight, bone, { glow: 0.55 });
  },
  limbs(rb, P, v) {
    const C = rb.C;
    const n = [6, 6, 7, 8, 6, 5][v];
    const seg = P.segs?.[P.segs.length >> 1];
    const mid: V3 = seg ? seg.c : P.body.c;
    const ringR = Math.min(seg ? seg.r[0] : P.body.r[0], seg ? seg.r[2] : P.body.r[2]) * 0.62;
    const rr = [0.05, 0.05, 0.056, 0.042, 0.05, 0.062][v] * Math.max(0.75, Math.min(1.1, P.body.r[0] / 0.32));
    for (let i = 0; i < n; i++) {
      // an arm on each side of the middle rather than one dead centre
      const a = ((i + 0.5) / n) * Math.PI * 2;
      const out: V3 = [Math.sin(a), 0, Math.cos(a)];
      const j = rb.joint([mid[0] + out[0] * ringR, 0, mid[2] + out[2] * ringR], UP, rr * (v === 4 ? 1.4 : 1.1));
      const L = Math.max(0.05, j.s[1] - 0.035) * (v === 2 ? 0.8 : 1);
      const kn = add3(j.s, [out[0] * 0.012, -L * 0.42, out[2] * 0.012]);
      const end = add3(j.s, [out[0] * 0.05, -L, out[2] * 0.05]);
      const ba = rb.bone('chainA', j.bone, j.p);
      const bb = rb.bone('chainB', ba, kn);
      rb.meta.chains.push({ a: ba, b: bb, phase: i / n });
      const glowTip = rb.el === 'spark' || rb.el === 'tide';
      const tint = (l: THREE.Vector3, o: { c: THREE.Color; glow: number }) => {
        const t = THREE.MathUtils.clamp((j.s[1] - l.y) / L, 0, 1);
        o.c.copy(C.main).lerp(C.acc, THREE.MathUtils.smoothstep(t, 0.1, 0.65));
        if (glowTip) {
          o.c.lerp(C.elemLight, THREE.MathUtils.smoothstep(t, 0.7, 1));
          o.glow = THREE.MathUtils.smoothstep(t, 0.7, 1) * 0.6;
        }
      };
      const look: Look = { gloss: 0.6 };
      if (v === 4) {
        // strings of beads that overlap like a caterpillar's
        for (let k = 0; k < 4; k++) rb.put(ball(7, 5), mat(k ? lerp3(j.s, end, (k - 0.35) / 2.65) : j.p, [0, 0, 0], rr * (1.12 - k * 0.12)), k === 3 ? C.elemLight : k ? C.acc : C.main, k < 2 ? ba : bb, k === 3 ? { glow: 0.6 } : { gloss: 0.8 });
        continue;
      }
      const flat = v === 0;
      const r = (t: number) => rr * (1.15 - 0.55 * t);
      const upper = tube([j.p, j.s, add3(kn, [0, -rr * 0.3, 0])], (t) => r(t * 0.5), 4, 6);
      rb.put(upper, new THREE.Matrix4(), C.main, ba, look, tint);
      // the lower half starts inside the upper one, so a bend never splits it
      const curl: V3[] = v === 1 || v === 5
        ? [add3(kn, [0, rr * 0.4, 0]), lerp3(kn, end, 0.6), add3(end, [out[0] * 0.035, 0.005, out[2] * 0.035]), add3(end, [out[0] * 0.065, 0.045, out[2] * 0.065])]
        : [add3(kn, [0, rr * 0.4, 0]), lerp3(kn, end, 0.6), add3(end, [out[0] * 0.02, 0, out[2] * 0.02])];
      rb.put(tube(curl, (t) => r(0.42 + t * 0.58) * (flat ? 1.1 : 1), 5, 6, true), new THREE.Matrix4(), C.acc, bb, look, tint);
    }
  },
};

export const FAM: Record<Family, FamDef> = { crawler, hopper, glider, swimmer, burrower, stalker, bloomer, drifter };

import * as THREE from 'three';
import { encodeGenome } from '../core/code';
import { rarityOf } from '../core/genome';
import { ELEMENTS, type Genome, type Rarity } from '../core/types';
import { RARITY_STYLE } from '../render/palette';
import type { CreatureRig, RigState } from './api';
import { FAM, type Plan } from './creature-families';
import { Fx } from './creature-fx';
import type { V3 } from './creature-geo';
import { creatureMaterials, creatureUniforms, LIGHT, SHAPE, type CreatureUniforms } from './creature-mat';
import { colorsOf, crest, elementDecor, face, RB, starStalk, tail, type BoneSpec, type Gait, type RigMeta } from './creature-parts';

export interface Model {
  key: string;
  geo: THREE.BufferGeometry;
  bones: BoneSpec[];
  meta: RigMeta;
  u: CreatureUniforms;
  mats: [THREE.ShaderMaterial, THREE.ShaderMaterial];
  arcAxes: V3[];
  tris: number;
  rarity: Rarity;
  refs: number;
}

export function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** element finish: spec, highlight sharpness, terminator softness, id */
const EL_FINISH: Record<Genome['element'], [number, number, number]> = {
  tide: [1.0, 90, 0.04],
  ember: [0.45, 40, 0.12],
  moss: [0.22, 18, 0.3],
  frost: [0.95, 120, 0.06],
  spark: [0.7, 60, 0.1],
};

export const keyOf = (g: Genome): string => encodeGenome(g);

/** the body with every limb and the tail grown out of it, before the face, crest and scaling */
export function growBody(g: Genome): { rb: RB; P: Plan; tip: V3; clear: number } {
  const rb = new RB(g, colorsOf(g), hashStr(keyOf(g)));
  const front = FAM[g.family];
  const back = FAM[g.chimera ?? g.family];
  const p = g.parts;
  const clear = back.clear[p.limbs % 6];
  const P = front.plan(p.body % 6, p.head % 6, clear);
  const m = rb.meta;
  m.gait = back.gait;
  m.tilt = P.headIn ? 0 : front === FAM.swimmer ? 0.35 : 1;
  const root = rb.bone('root', -1, [0, 0, 0]);
  const body = rb.bone('body', root, P.body.c);
  const head = rb.bone('head', body, P.neck);
  m.root = root;
  m.body = body;
  m.head = head;
  rb.core = P.body;
  front.body(rb, P, p.body % 6, body, head);
  back.limbs(rb, P, p.limbs % 6, body);
  const tip = tail(rb, P.tail, P.tailDir, back.tails[p.tail % 6], P.tailS);
  return { rb, P, tip, clear };
}

/** geometry, bones and animation meta for a genome; pure (no WebGL) */
export function buildModel(g: Genome): Model {
  const key = keyOf(g);
  const seed = hashStr(key);
  const { rb, P, tip, clear } = growBody(g);
  const C = rb.C;
  const p = g.parts;
  const front = FAM[g.family];
  const back = FAM[g.chimera ?? g.family];
  const m = rb.meta;
  const head = m.head;
  if (!P.headIn) {
    const hv = p.head % 6;
    const seg: [number, number] = [15, 10];
    rb.blob(P.head, C.main, head, { skin: 0.5, gloss: g.element === 'tide' ? 0.9 : g.element === 'moss' ? 0.3 : 0.6, soft: g.element === 'moss' ? 0.6 : 0 }, seg);
    // cheeky heads get round cheek puffs
    if (hv === 5)
      for (const side of [-1, 1]) {
        const r = P.head.r;
        rb.blob({ c: [P.head.c[0] + side * r[0] * 0.55, P.head.c[1] - r[1] * 0.35, P.head.c[2] + r[2] * 0.35], r: [r[0] * 0.42, r[1] * 0.36, r[2] * 0.4] }, C.main, head, { skin: 0.5, gloss: 0.6 }, [10, 7]);
      }
  }
  face(rb, P.head, head, p.head % 6, { ...P.face, mouthOn: P.snout });
  const ck = front.crests[p.crest % 6];
  crest(rb, P.head, head, ck);
  if (g.mutations >= 3) starStalk(rb, P.head, head);
  elementDecor(rb, P.spots, P.head, head, ck === 'fin' || ck === 'frill' || ck === 'lop' || P.headIn);

  // size: tall or long plans are scaled to read about as big
  const pos = rb.b.pos;
  let maxY = 0, minZ = 1e9, maxZ = -1e9, maxX = 0, minY = 1e9;
  for (let i = 0; i < pos.length; i += 3) {
    maxX = Math.max(maxX, Math.abs(pos[i]));
    maxY = Math.max(maxY, pos[i + 1]);
    minY = Math.min(minY, pos[i + 1]);
    minZ = Math.min(minZ, pos[i + 2]);
    maxZ = Math.max(maxZ, pos[i + 2]);
  }
  const headTop = P.head.c[1] + P.head.r[1];
  const size = Math.max(headTop, (maxZ - minZ) * 0.78, maxX * 2 * 0.82);
  const k = size > 1.08 ? 1.04 / size : size < 0.82 ? 0.86 / size : 1;
  if (k !== 1) {
    for (let i = 0; i < pos.length; i++) pos[i] *= k;
    for (const b of rb.bones) b.pos = [b.pos[0] * k, b.pos[1] * k, b.pos[2] * k];
  }
  // feet rest on y = 0 (lumps can dip a hair below)
  if (minY < 0 && minY > -0.03) for (let i = 1; i < pos.length; i += 3) pos[i] -= minY * k;
  const K = (v: V3): V3 => [v[0] * k, v[1] * k, v[2] * k];
  m.k = k;
  m.height = maxY * k;
  m.headTop = K([P.head.c[0], headTop, P.head.c[2]]);
  m.bodyC = K(P.body.c);
  m.bodyR = K(P.body.r);
  m.tailTip = K(tip);
  m.faceDir = P.headIn ? [0, Math.sin(P.face.pitch), Math.cos(P.face.pitch)] : [0, 0, 0];
  if (back.gait === 'float') m.hover = clear;

  const arcAxes = m.arcs.map((b) => {
    const bp = rb.bones[b].pos;
    const hc = K(P.head.c);
    const d: V3 = [bp[0] - hc[0], bp[1] - hc[1], bp[2] - hc[2]];
    const l = Math.hypot(d[0], d[1], d[2]) || 1;
    return [d[0] / l, d[1] / l, d[2] / l] as V3;
  });

  const geo = rb.b.build();
  const u = creatureUniforms();
  u.uAcc.value.copy(C.acc);
  u.uBelly.value.copy(C.belly);
  u.uGlowCol.value.copy(C.glow);
  u.uGlowCol2.value.copy(C.glow2);
  const fin = EL_FINISH[g.element];
  u.uEl.value.set(fin[0], fin[1], fin[2], ELEMENTS.indexOf(g.element));
  u.uPattern.value = p.pattern % 6;
  u.uMark.value = g.marking;
  u.uPatGlow.value = g.mutations >= 1 ? 0.3 : 0;
  const rarity = rarityOf(g);
  u.uShimmer.value = rarity === 'rare' ? 1 : rarity === 'epic' ? 2 : rarity === 'mythic' ? 3 : 0;
  u.uSeed.value = (seed % 97) + 0.5;
  u.uBodyC.value.set(...m.bodyC);
  u.uBodyR.value.set(...m.bodyR);
  u.uFaceDir.value.set(...m.faceDir);
  return { key, geo, bones: rb.bones, meta: m, u, mats: creatureMaterials(u), arcAxes, tris: rb.b.tris, rarity, refs: 0 };
}

// ---------------------------------------------------------------- model cache

const models = new Map<string, Model>();
const idle: string[] = [];
const IDLE_MAX = 30;

export function getModel(g: Genome): Model {
  const key = keyOf(g);
  let m = models.get(key);
  if (!m) {
    m = buildModel(g);
    models.set(key, m);
  }
  const i = idle.indexOf(key);
  if (i >= 0) idle.splice(i, 1);
  m.refs++;
  return m;
}

export function releaseModel(m: Model): void {
  if (--m.refs > 0) return;
  idle.push(m.key);
  while (idle.length > IDLE_MAX) {
    const k = idle.shift()!;
    const old = models.get(k);
    if (old && old.refs <= 0) {
      old.geo.dispose();
      old.mats[0].dispose();
      old.mats[1].dispose();
      models.delete(k);
    }
  }
}

// ---------------------------------------------------------------- the rig

const CADENCE: Record<Gait, number> = { hop: 1.5, crawl: 1.6, flutter: 1.2, swim: 1.1, waddle: 2.0, prowl: 1.4, sway: 1.1, float: 0.8 };
const TAU = Math.PI * 2;
const _q = new THREE.Quaternion();
const _ax = new THREE.Vector3();

function rgb(css: string): [number, number, number] {
  const c = new THREE.Color().setStyle(css, THREE.SRGBColorSpace);
  c.convertLinearToSRGB();
  return [c.r, c.g, c.b];
}

const PINK: [number, number, number] = [1, 0.42, 0.62];
const EL_FX: Record<Genome['element'], { shape: number; c: [number, number, number]; every: number }> = {
  tide: { shape: SHAPE.bubble, c: [0.7, 0.95, 1], every: 1.4 },
  ember: { shape: SHAPE.glow, c: [1, 0.55, 0.18], every: 0.6 },
  moss: { shape: SHAPE.glow, c: [0.85, 1, 0.45], every: 1.6 },
  frost: { shape: SHAPE.sparkle, c: [0.85, 0.95, 1], every: 1.1 },
  spark: { shape: SHAPE.sparkle, c: [1, 0.92, 0.45], every: 0.7 },
};

export interface RigOpts {
  /** extra rarity flourish (showcase) */
  showy?: boolean;
  /** no ambient particles (portraits) */
  still?: boolean;
}

export function makeRig(g: Genome, o: RigOpts = {}): CreatureRig & { model: Model; mesh: THREE.SkinnedMesh; fx: Fx; bonesList: THREE.Bone[] } {
  const M = getModel(g);
  const meta = M.meta;
  const bones = M.bones.map((s) => {
    const b = new THREE.Bone();
    b.name = s.name;
    return b;
  });
  const rest = new Float32Array(bones.length * 3);
  M.bones.forEach((s, i) => {
    const par = s.parent >= 0 ? M.bones[s.parent].pos : [0, 0, 0];
    bones[i].position.set(s.pos[0] - par[0], s.pos[1] - par[1], s.pos[2] - par[2]);
    rest[i * 3] = bones[i].position.x;
    rest[i * 3 + 1] = bones[i].position.y;
    rest[i * 3 + 2] = bones[i].position.z;
    if (s.parent >= 0) bones[s.parent].add(bones[i]);
  });
  const mesh = new THREE.SkinnedMesh(M.geo, M.mats);
  mesh.add(bones[0]);
  mesh.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  mesh.bind(skeleton);
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, meta.height * 0.5, 0), Math.max(0.9, meta.height));
  mesh.castShadow = true;
  const root = new THREE.Group();
  root.add(mesh);
  const fx = new Fx();
  root.add(fx.points);
  const seed = (hashStr(M.key) % 1000) / 1000;
  let rs = hashStr(M.key) ^ (Math.random() * 1e9);
  const rnd = () => {
    rs = (Math.imul(rs, 1664525) + 1013904223) >>> 0;
    return rs / 4294967296;
  };
  const st = { walk: 0, held: 0, sleep: 0, face: 0, phase: rnd(), blinkAt: 1 + rnd() * 3, lastPoke: undefined as number | undefined, emitT: rnd(), rarT: rnd(), zT: 0 };
  const rare = M.rarity;
  const rc = rgb(RARITY_STYLE[rare].color);
  const efx = EL_FX[g.element];
  const B = bones;
  const legs = meta.legs, wings = meta.wings, chains = meta.chains, ears = meta.ears;
  const hover = meta.hover;
  const R = B[meta.root], body = B[meta.body], head = B[meta.head];
  const tailB = meta.tail ? B[meta.tail] : null;
  const petals = meta.petals >= 0 ? B[meta.petals] : null;
  const ht = meta.headTop, bc = meta.bodyC, br = meta.bodyR;

  const emitRarity = () => {
    const a = rnd() * TAU, r = Math.max(br[0], br[2]) * (0.9 + rnd() * 0.5);
    const y = 0.15 + rnd() * meta.height;
    if (rare === 'mythic') {
      const c = 0.5 + 0.5 * Math.sin(st.rarT * 3);
      fx.emit(SHAPE.sparkle, Math.cos(a) * r, y, bc[2] + Math.sin(a) * r, 0, 0.12, 0, 0.12, 1, 0.75 + 0.25 * c, 0.4 + 0.6 * (1 - c), 1, 1.1);
    } else fx.emit(SHAPE.sparkle, Math.cos(a) * r, y, bc[2] + Math.sin(a) * r, 0, 0.1, 0, rare === 'epic' ? 0.11 : 0.09, rc[0], rc[1], rc[2], 1, 0.9);
  };

  const emitElement = () => {
    const a = rnd() * TAU;
    const c = efx.c;
    switch (g.element) {
      case 'ember':
        fx.emit(efx.shape, bc[0] + Math.cos(a) * br[0] * 0.6, bc[1] + br[1] * 0.6, bc[2] + Math.sin(a) * br[2] * 0.5, 0, 0.3, 0, 0.07 + rnd() * 0.04, c[0], c[1] * (0.8 + rnd() * 0.3), c[2], 1, 1.3, 0.04);
        break;
      case 'tide':
        fx.emit(efx.shape, bc[0] + Math.cos(a) * br[0] * 0.9, bc[1], bc[2] + Math.sin(a) * br[2] * 0.6, 0, 0.18, 0, 0.06 + rnd() * 0.04, c[0], c[1], c[2], 0.9, 1.6, 0.03);
        break;
      case 'moss':
        fx.emit(efx.shape, Math.cos(a) * br[0] * 1.2, 0.2 + rnd() * meta.height * 0.8, bc[2] + Math.sin(a) * br[2], 0.03, 0.05, 0, 0.045, c[0], c[1], c[2], 0.9, 2.2, 0.06);
        break;
      case 'frost':
        fx.emit(efx.shape, Math.cos(a) * br[0] * 1.1, 0.15 + rnd() * meta.height * 0.9, bc[2] + Math.sin(a) * br[2] * 1.1, 0, -0.03, 0, 0.08, c[0], c[1], c[2], 1, 0.9);
        break;
      case 'spark':
        fx.emit(efx.shape, Math.cos(a) * br[0] * 1.05, bc[1] + (rnd() - 0.3) * br[1] * 1.4, bc[2] + Math.sin(a) * br[2] * 1.05, 0, 0, 0, 0.1, c[0], c[1], c[2], 1, 0.28);
        break;
    }
  };

  const update = (t: number, dt: number, s: RigState) => {
    dt = Math.min(Math.max(dt, 0), 0.1);
    LIGHT.uTime.value = t;
    const a8 = 1 - Math.exp(-dt * 8);
    st.walk += (Math.max(0, Math.min(1, s.walk)) - st.walk) * a8;
    st.held += ((s.held ? 1 : 0) - st.held) * a8;
    st.sleep += ((s.sleepy ? 1 : 0) - st.sleep) * (1 - Math.exp(-dt * 3));
    st.face += (Math.max(-1, Math.min(1, s.facing)) - st.face) * (1 - Math.exp(-dt * 5));
    st.phase += dt * CADENCE[meta.gait] * st.walk;
    const H = st.held, W = st.walk * (1 - H), Z = st.sleep * (1 - H);
    const tp = st.phase * TAU;
    const p = s.poke;
    const poked = p !== undefined && p >= 0 && p < 1.4;

    for (let i = 0; i < B.length; i++) {
      B[i].position.set(rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2]);
      B[i].rotation.set(0, 0, 0);
      B[i].scale.set(1, 1, 1);
    }

    // breathing
    const bf = Z > 0.5 ? 1.3 : 2.4;
    const brth = Math.sin(t * bf + seed * 9);
    body.scale.set(1 + brth * 0.012 * (1 + Z), 1 + brth * 0.026 * (1 + Z * 1.2) + H * 0.05, 1 + brth * 0.012 * (1 + Z));

    let lift = 0;
    let sq = 0;
    const gait = meta.gait;
    if (gait === 'hop') {
      const u = st.phase - Math.floor(st.phase);
      const air = u < 0.55 ? Math.sin((Math.PI * u) / 0.55) : 0;
      const land = u >= 0.55 ? Math.sin((Math.PI * (u - 0.55)) / 0.45) : 0;
      lift = air * 0.2 * W;
      sq = land * 0.11 * W - air * 0.06 * W;
      for (const l of legs) B[l.bone].rotation.x = (l.phase ? air * 0.7 : -air * 0.9) * W;
      for (const e of ears) B[e.bone].rotation.x = (-air * 0.4 + land * 0.35) * W;
    } else if (gait === 'crawl') {
      meta.segs.forEach((sb, i) => {
        B[sb].position.y += Math.max(0, Math.sin(tp - i * 1.2)) * 0.035 * W + Math.sin(t * 2 - i * 0.8) * 0.005;
        B[sb].rotation.y = Math.sin(tp - i * 0.9) * 0.09 * W;
      });
      for (const l of legs) B[l.bone].rotation.x = Math.sin(tp * 2 + l.phase * TAU) * 0.55 * W;
      head.rotation.x += Math.sin(tp) * 0.06 * W;
    } else if (gait === 'flutter') {
      const burst = Math.pow(Math.max(0, Math.sin(t * 0.7 + seed * 20)), 12);
      const flap = Math.max(W, burst * 0.6, H);
      const fl = Math.sin(t * 24) * 0.75 * flap;
      for (const w of wings) {
        B[w.bone].rotation.z = w.side * (fl - 0.1 * Z);
        B[w.bone].rotation.y = -w.side * (0.15 * (1 - flap));
      }
      lift = W * (0.14 + Math.sin(t * 5) * 0.025);
      R.rotation.x = 0.12 * W;
      for (const l of legs) B[l.bone].rotation.x = Math.max(W, H) * 0.35;
    } else if (gait === 'swim') {
      R.rotation.y += Math.sin(tp) * 0.22 * W + Math.sin(t * 1.3 + seed * 5) * 0.04;
      R.rotation.z = Math.sin(tp + 0.6) * 0.05 * W;
      lift = Math.abs(Math.sin(tp)) * 0.025 * W;
      for (const l of legs) B[l.bone].rotation.x = Math.sin(tp + l.phase * TAU) * 0.45 * W + Math.sin(t * 2.1 + l.side) * 0.06;
      if (tailB) tailB.rotation.y += Math.sin(tp - 1) * 0.55 * W;
    } else if (gait === 'waddle') {
      R.rotation.z = Math.sin(tp) * 0.13 * W;
      lift = Math.abs(Math.sin(tp)) * 0.03 * W;
      for (const l of legs) B[l.bone].rotation.x = Math.sin(tp + l.phase * TAU) * 0.5 * W;
    } else if (gait === 'prowl') {
      for (const l of legs) B[l.bone].rotation.x = Math.sin(tp + l.phase * TAU) * 0.55 * W;
      body.position.y += Math.sin(tp * 2) * 0.012 * W - 0.015 * W;
      head.rotation.x -= Math.sin(tp * 2) * 0.03 * W;
      if (tailB) tailB.rotation.y += Math.sin(tp) * 0.25 * W;
    } else if (gait === 'sway') {
      R.rotation.z = Math.sin(tp) * 0.12 * W + Math.sin(t * 1.3 + seed * 7) * 0.035 * (1 - Z);
      lift = Math.abs(Math.sin(tp)) * 0.035 * W;
      for (const l of legs) B[l.bone].rotation.x = Math.sin(tp + l.phase * TAU) * 0.5 * W;
      for (const w of wings) B[w.bone].rotation.z = w.side * (Math.sin(t * 2 + w.side) * 0.12 + Math.sin(tp) * 0.35 * W);
    } else {
      lift = Math.sin(t * 1.6 + seed * 9) * 0.035 * (1 - H) + W * 0.03;
      R.rotation.x = 0.15 * W;
      R.rotation.z = Math.sin(t * 1.1 + seed) * 0.04;
      const pulse = Math.sin(t * 2.2 + seed);
      body.scale.y *= 1 + pulse * 0.035;
      body.scale.x *= 1 - pulse * 0.02;
      body.scale.z *= 1 - pulse * 0.02;
    }
    for (const c of chains) {
      const ph = c.phase * TAU;
      B[c.a].rotation.x = Math.sin(t * 2.2 - ph) * 0.15 + W * 0.35 + H * Math.sin(t * 5 + ph) * 0.25;
      B[c.a].rotation.z = Math.sin(t * 1.7 + ph) * 0.1;
      B[c.b].rotation.x = Math.sin(t * 2.2 - ph - 1.1) * 0.25 + W * 0.3;
    }
    if (petals) {
      petals.rotation.z = Math.sin(t * 1.7 + seed) * 0.06 + W * Math.sin(tp * 2) * 0.1;
      const ps = 1 + Math.sin(t * 2 + seed) * 0.025;
      petals.scale.set(ps, ps, 1);
    }
    if (tailB) {
      tailB.rotation.y += Math.sin(t * 1.8 + seed * 13) * 0.15 * (1 - Z);
      tailB.rotation.x += 0.3 * H + Z * 0.15;
    }
    for (const e of ears) {
      B[e.bone].rotation.z += e.side * Math.sin(t * 1.1 + seed * 3 + e.side) * 0.05;
      if (poked) B[e.bone].rotation.z += e.side * Math.sin(p! * 22) * Math.exp(-p! * 3) * 0.35;
    }

    // held: dangle and swing
    if (H > 0.01) {
      R.rotation.z += Math.sin(t * 3.3) * 0.14 * H;
      for (const l of legs) {
        const bx = B[l.bone];
        bx.rotation.x = bx.rotation.x * (1 - H) + (0.3 + Math.sin(t * 6 + l.phase * 6) * 0.3) * H;
      }
      for (const w of wings) B[w.bone].rotation.z = B[w.bone].rotation.z * (1 - H) + w.side * Math.sin(t * 26) * 0.6 * H;
    }

    // head: idle glances, sleepy droop, face the camera when turned
    const tilt = meta.tilt;
    head.rotation.y = (Math.sin(t * 0.45 + seed * 11) * 0.18 * (1 - W) * (1 - Z) - st.face * 0.35) * tilt;
    head.rotation.x += (Math.sin(t * 0.9 + seed * 5) * 0.03 - 0.1 * (1 - Z) + Z * 0.2) * tilt;
    if (poked) head.rotation.z = Math.sin(p! * 6) * Math.exp(-p! * 2) * 0.22 * (tilt || 0.5);
    if (!tilt && poked) R.rotation.z += Math.sin(p! * 6) * Math.exp(-p! * 2) * 0.1;

    // poke boing, squash pivot at the feet
    if (poked) {
      const k = Math.sin(p! * 17) * Math.exp(-p! * 4.2) * 0.28;
      sq -= k;
      if (p! < 0.35) lift += Math.sin((Math.PI * p!) / 0.35) * 0.08;
    }
    R.position.y += (lift + hover * 0) * (1 - H);
    R.scale.set(1 + sq * 0.5, 1 - sq, 1 + sq * 0.5);
    R.rotation.y += st.face * 0.8;

    // eyes
    let blink = 1;
    if (t < st.blinkAt - 10) st.blinkAt = t + 1 + rnd() * 3;
    if (t > st.blinkAt) {
      const u = (t - st.blinkAt) / 0.15;
      if (u >= 1) st.blinkAt = t + 1.8 + rnd() * 3.5;
      else blink = Math.abs(Math.cos(u * Math.PI));
      blink = Math.max(0.08, blink);
    }
    const happy = poked && p! < 1.25;
    const closed = Z > 0.5 && !happy;
    const wide = H > 0.5 && !happy ? 1.18 : 1;
    const open = happy || closed ? 0 : blink;
    for (const e of meta.eyes) B[e].scale.set(wide * (open ? 1 : 0), wide * open, wide * (open ? 1 : 0));
    meta.arcs.forEach((ab, i) => {
      const on = happy || closed ? 1 : 0;
      B[ab].scale.set(on, on, on);
      if (closed) {
        const ax = M.arcAxes[i];
        B[ab].quaternion.copy(_q.setFromAxisAngle(_ax.set(ax[0], ax[1], ax[2]), Math.PI));
      }
    });
    const mo = (poked && p! < 0.9) ? 1 : H > 0.5 ? 0.6 : 0;
    B[meta.mouth].scale.setScalar(mo ? 0 : 1);
    B[meta.mouthOpen].scale.setScalar(mo);

    // particles
    if (!o.still) {
      if (p !== undefined && p >= 0 && p < 0.3 && (st.lastPoke === undefined || p < st.lastPoke - 1e-4)) {
        for (let i = 0; i < 3; i++) {
          const x = (i - 1) * 0.12;
          fx.emit(SHAPE.heart, ht[0] + x, ht[1] + 0.02 + i % 2 * 0.06, ht[2] + 0.05, x * 0.8, 0.5 + (i % 2) * 0.12, 0.05, 0.15 - (i % 2) * 0.03, PINK[0], PINK[1], PINK[2], 1, 1.1, 0.04);
        }
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * TAU;
          fx.emit(SHAPE.sparkle, ht[0], ht[1] * 0.7, ht[2], Math.cos(a) * 0.5, Math.sin(a) * 0.4 + 0.15, 0.1, 0.1, 1, 0.95, 0.7, 1, 0.45);
        }
      }
      st.lastPoke = p;
      if (Z > 0.5) {
        st.zT -= dt;
        if (st.zT <= 0) {
          st.zT = 1.4;
          fx.emit(SHAPE.z, ht[0] + 0.1, ht[1] + 0.02, ht[2], 0.06, 0.18, 0, 0.13, 0.85, 0.9, 1, 0.95, 1.8, 0.03);
        }
      }
      st.emitT -= dt;
      if (st.emitT <= 0) {
        st.emitT = efx.every * (0.6 + rnd() * 0.8) * (o.showy ? 0.6 : 1);
        emitElement();
      }
      if (rare !== 'common' && rare !== 'uncommon') {
        st.rarT -= dt;
        if (st.rarT <= 0) {
          st.rarT = (rare === 'mythic' ? 0.35 : rare === 'epic' ? 0.7 : 1.6) * (0.6 + rnd() * 0.8) * (o.showy ? 0.5 : 1);
          emitRarity();
        }
      }
    }
    if (rare === 'mythic') {
      const c = 0.5 + 0.5 * Math.sin(t * 1.5);
      fx.pin(0, SHAPE.halo, ht[0], ht[1] + 0.09 + Math.sin(t * 2) * 0.015 + lift * (1 - H), ht[2] - 0.02, 0.36, 1, 0.78 + 0.2 * c, 0.35 + 0.4 * (1 - c), 0.9);
    }
    fx.update(dt);
  };

  return {
    root,
    height: meta.height,
    update,
    dispose() {
      root.remove(mesh);
      root.remove(fx.points);
      fx.dispose();
      skeleton.dispose();
      releaseModel(M);
    },
    model: M,
    mesh,
    fx,
    bonesList: bones,
  };
}

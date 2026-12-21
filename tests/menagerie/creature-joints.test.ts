import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FAMILIES, type Family, type Genome } from '../../src/menagerie/core/types';
import type { RigState } from '../../src/menagerie/three/api';
import { buildModel, growBody, makeRig } from '../../src/menagerie/three/creature-rig';

/** how deep a joint must sit under the skin (a creature is about 1 tall) */
const MARGIN = 0.025;

const genome = (family: Family, donor: Family, body: number, v: number, crest = 0): Genome => ({
  family,
  element: 'moss',
  parts: { head: v, body, limbs: v, tail: v, crest, pattern: 0, hue: 200, hue2: 30 },
  genes: [{ trait: 'swift', tier: 1 }],
  mutations: 0,
  marking: 0,
  ...(donor === family ? {} : { chimera: donor }),
});

/** what the checks need, from a bare body or a whole rig */
interface Shape {
  pos: ArrayLike<number>;
  index: ArrayLike<number>;
  /** bone of each vertex */
  bone: (v: number) => number;
  /** 1 on the patterned coat, which only the body itself wears */
  coat: (v: number) => number;
  meta: ReturnType<typeof growBody>['rb']['meta'];
  bones: ReturnType<typeof growBody>['rb']['bones'];
}

type Tris = { bone: number; idx: number[] };

/** the body's coat triangles, one closed blob per bone */
function torsoOf(s: Shape): Tris[] {
  const own = [s.meta.body, ...s.meta.segs];
  const by = new Map<number, number[]>();
  for (let i = 0; i < s.index.length; i += 3) {
    const b = s.bone(s.index[i]);
    if (!own.includes(b) || s.coat(s.index[i]) < 0.9) continue;
    if (!by.has(b)) by.set(b, []);
    by.get(b)!.push(s.index[i], s.index[i + 1], s.index[i + 2]);
  }
  return [...by].map(([bone, idx]) => ({ bone, idx }));
}

/** every vertex where the skeleton currently puts it */
function posed(r: ReturnType<typeof makeRig>): Float32Array {
  const P = r.model.geo.getAttribute('position').array;
  const B = r.model.geo.getAttribute('skinIndex').array;
  r.root.updateMatrixWorld(true);
  const M = r.bonesList.map((b, i) => new THREE.Matrix4().multiplyMatrices(b.matrixWorld, r.mesh.skeleton.boneInverses[i]).elements);
  const out = new Float32Array(P.length);
  for (let i = 0; i < P.length; i += 3) {
    const e = M[B[(i / 3) * 4]];
    const x = P[i], y = P[i + 1], z = P[i + 2];
    out[i] = e[0] * x + e[4] * y + e[8] * z + e[12];
    out[i + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
    out[i + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
  }
  return out;
}

const RAYS = [[0.267, 0.534, 0.802], [-0.62, 0.71, -0.334], [0.81, -0.43, 0.398]];

function inside(P: ArrayLike<number>, idx: number[], x: number, y: number, z: number, rays = 3): boolean {
  let votes = 0;
  for (let k = 0; k < rays && votes * 2 < rays && (votes + rays - k) * 2 > rays; k++) {
    const [dx, dy, dz] = RAYS[k];
    let odd = false;
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
      const ax = P[a], ay = P[a + 1], az = P[a + 2];
      const ux = P[b] - ax, uy = P[b + 1] - ay, uz = P[b + 2] - az;
      const vx = P[c] - ax, vy = P[c + 1] - ay, vz = P[c + 2] - az;
      const hx = dy * vz - dz * vy, hy = dz * vx - dx * vz, hz = dx * vy - dy * vx;
      const det = ux * hx + uy * hy + uz * hz;
      if (Math.abs(det) < 1e-14) continue;
      const sx = x - ax, sy = y - ay, sz = z - az;
      const s = (sx * hx + sy * hy + sz * hz) / det;
      if (s < 0 || s > 1) continue;
      const qx = sy * uz - sz * uy, qy = sz * ux - sx * uz, qz = sx * uy - sy * ux;
      const t = (dx * qx + dy * qy + dz * qz) / det;
      if (t < 0 || s + t > 1) continue;
      if ((vx * qx + vy * qy + vz * qz) / det > 0) odd = !odd;
    }
    if (odd) votes++;
  }
  return votes * 2 > rays;
}

const tri = new THREE.Triangle();
const near = new THREE.Vector3();

/** depth of a point under the skin; negative = that far outside */
function depth(P: ArrayLike<number>, torso: Tris[], p: THREE.Vector3): number {
  let best = -Infinity;
  for (const t of torso) {
    // anything past this is deep enough not to care how deep
    let d = 0.04;
    for (let i = 0; i < t.idx.length; i += 3) {
      tri.a.fromArray(P as number[], t.idx[i] * 3);
      if (tri.a.distanceToSquared(p) > 0.045) continue;
      tri.b.fromArray(P as number[], t.idx[i + 1] * 3);
      tri.c.fromArray(P as number[], t.idx[i + 2] * 3);
      tri.closestPointToPoint(p, near);
      d = Math.min(d, near.distanceToSquared(p));
    }
    d = Math.sqrt(d);
    best = Math.max(best, inside(P, t.idx, p.x, p.y, p.z) ? d : -d);
  }
  return best;
}

/** limbs and tail as [name, bone, the vertices nearest its pivot] */
function limbsOf(s: Shape): [string, number, number[]][] {
  const { meta } = s;
  const list: number[] = [...meta.legs.map((l) => l.bone), ...meta.wings.map((w) => w.bone), ...meta.chains.map((c) => c.a), meta.tail];
  return list.map((b) => {
    const p = s.bones[b].pos;
    const near: [number, number][] = [];
    for (let i = 0; i < s.pos.length / 3; i++)
      if (s.bone(i) === b) near.push([Math.hypot(s.pos[i * 3] - p[0], s.pos[i * 3 + 1] - p[1], s.pos[i * 3 + 2] - p[2]), i]);
    return [s.bones[b].name, b, near.sort((x, y) => x[0] - y[0]).slice(0, 12).map((v) => v[1])];
  });
}

/** joints that sit too shallow, or whose limb doesn't start under the skin */
function loose(P: ArrayLike<number>, torso: Tris[], limbs: [string, number, number[]][], pivot: (bone: number, out: THREE.Vector3) => THREE.Vector3): string[] {
  const v = new THREE.Vector3();
  return limbs.flatMap(([name, b, root]) => {
    const d = depth(P, torso, pivot(b, v));
    let under = 0;
    for (let i = 0; d > 0 && under < 3 && i < root.length; i++) {
      const q = root[i] * 3;
      if (torso.some((t) => inside(P, t.idx, P[q], P[q + 1], P[q + 2], 1))) under++;
    }
    return d < MARGIN || under < 3 ? [`${name} ${d.toFixed(3)} deep, ${under} rooted`] : [];
  });
}

const STILL: RigState = { walk: 0, held: false, sleepy: false, facing: 0 };
type Rig = ReturnType<typeof makeRig>;
const run = (r: Rig, s: Partial<RigState>, steps: number, dt = 0.1) => {
  for (let i = 0; i < steps; i++) r.update(i * dt, dt, { ...STILL, ...s });
};
/** through a full walk cycle, then held, dozing and poked */
const MOVES: ((r: Rig) => void)[] = [
  (r) => run(r, { walk: 1 }, 10),
  ...Array.from({ length: 3 }, (_, i) => (r: Rig) => r.update(1 + i * 0.13, 0.1, { ...STILL, walk: 1, facing: i % 2 ? 1 : -1 })),
  (r) => run(r, { held: true }, 8),
  (r) => r.update(1.05, 0.1, { ...STILL, held: true }),
  (r) => run(r, { sleepy: true }, 12),
  ...[0.1, 0.28].map((poke) => (r: Rig) => r.update(2 + poke, 0.02, { ...STILL, poke })),
];

const label = (g: Genome) => `${g.family}+${g.chimera ?? 'own'} body${g.parts.body} limbs${g.parts.limbs}`;

describe('creature joints', () => {
  it.each(FAMILIES)('every limb and tail grows out of every %s body, chimeras included', (f) => {
    const bad: string[] = [];
    for (const donor of FAMILIES)
      for (let body = 0; body < 6; body++)
        for (let v = 0; v < 6; v++) {
          const g = genome(f, donor, body, v);
          const { rb } = growBody(g);
          const { pos, opaque, glass, bone, mat } = rb.b;
          const s: Shape = { pos, index: opaque.concat(glass), bone: (i) => bone[i * 4], coat: (i) => mat[i * 4], meta: rb.meta, bones: rb.bones };
          const why = loose(pos, torsoOf(s), limbsOf(s), (b, out) => out.fromArray(rb.bones[b].pos));
          if (why.length) bad.push(`${label(g)}: ${why[0]}`);
        }
    expect(bad).toEqual([]);
  });

  it('joints stay closed through walking, dangling, dozing and pokes', () => {
    const bad: string[] = [];
    FAMILIES.forEach((f, i) =>
      FAMILIES.forEach((donor, k) => {
        for (let v = (i + k) % 2; v < 6; v += 2) {
          const g = genome(f, donor, (v + i + k) % 6, v);
          const r = makeRig(g, { still: true });
          const { geo, meta, bones } = r.model;
          const B = geo.getAttribute('skinIndex').array, M = geo.getAttribute('aMat').array;
          const s: Shape = { pos: geo.getAttribute('position').array, index: geo.getIndex()!.array, bone: (j) => B[j * 4], coat: (j) => M[j * 4], meta, bones };
          const torso = torsoOf(s), limbs = limbsOf(s);
          MOVES.forEach((move, n) => {
            move(r);
            const why = loose(posed(r), torso, limbs, (b, out) => out.setFromMatrixPosition(r.bonesList[b].matrixWorld));
            if (why.length) bad.push(`${label(g)} move ${n}: ${why[0]}`);
          });
          r.dispose();
        }
      }),
    );
    expect(bad).toEqual([]);
  });

  it('no part is inside out', () => {
    const wrong: string[] = [];
    const [a, b, c, n] = [0, 0, 0, 0].map(() => new THREE.Vector3());
    for (const f of FAMILIES)
      for (let v = 0; v < 6; v++) {
        const m = buildModel(genome(f, f, v, v, v));
        const P = m.geo.getAttribute('position'), N = m.geo.getAttribute('normal'), B = m.geo.getAttribute('skinIndex'), I = m.geo.getIndex()!;
        const by = new Map<string, [number, number]>();
        for (let i = 0; i < I.count; i += 3) {
          a.fromBufferAttribute(P, I.getX(i));
          b.fromBufferAttribute(P, I.getX(i + 1)).sub(a);
          c.fromBufferAttribute(P, I.getX(i + 2)).sub(a);
          b.cross(c);
          if (b.lengthSq() < 1e-14) continue;
          n.fromBufferAttribute(N, I.getX(i)).add(a.fromBufferAttribute(N, I.getX(i + 1))).add(a.fromBufferAttribute(N, I.getX(i + 2)));
          const name = m.bones[B.getX(I.getX(i))].name;
          const t = by.get(name) ?? by.set(name, [0, 0]).get(name)!;
          t[0]++;
          if (b.dot(n) < 0) t[1]++;
          // plates get their normals from their winding, so hold everything on the body to its middle as well
          if (name === 'body') {
            const o = by.get('body outward') ?? by.set('body outward', [0, 0]).get('body outward')!;
            o[0]++;
            if (b.dot(a.fromBufferAttribute(P, I.getX(i)).sub(c.fromArray(m.meta.bodyC))) < 0) o[1]++;
          }
        }
        for (const [name, [all, back]] of by) if (back > all * (name === 'body outward' ? 0.35 : 0.06)) wrong.push(`${f}${v} ${name} ${back}/${all}`);
        m.geo.dispose();
      }
    expect(wrong).toEqual([]);
  });
});

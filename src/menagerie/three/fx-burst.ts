import * as THREE from 'three';
import type { WorldUniforms } from './world-mats';

const MAX = 640;
const RINGS = 12;
/** ring slot reserved for the drop marker under a held creature */
const MARKER = 0;

export const SHAPE = { dot: 0, sparkle: 1, petal: 2, confetti: 3, star: 4 } as const;

export interface EmitOpts {
  n: number;
  shape: number;
  colors: THREE.Color[];
  /** spawn spread radius */
  spread?: number;
  /** speed range */
  speed?: [number, number];
  /** extra upward speed */
  up?: number;
  /** gravity (positive pulls down) */
  grav?: number;
  drag?: number;
  life?: [number, number];
  size?: [number, number];
  /** tangential swirl speed around the origin's vertical axis */
  swirl?: number;
  /** 0 = sphere, 1 = flat ring outward */
  flat?: number;
}

export interface Bursts {
  points: THREE.Points;
  rings: THREE.InstancedMesh;
  emit(at: THREE.Vector3, o: EmitOpts): void;
  ring(at: THREE.Vector3, color: THREE.Color, size: number, life?: number, delay?: number): void;
  /** the ground marker under a held creature; null hides it */
  marker(at: THREE.Vector3 | null, color?: THREE.Color): void;
  update(dt: number): void;
  dispose(): void;
}

export function createBursts(U: WorldUniforms): Bursts {
  const pos = new Float32Array(MAX * 3);
  const col = new Float32Array(MAX * 3);
  const prm = new Float32Array(MAX * 4);
  const vel = new Float32Array(MAX * 3);
  const life = new Float32Array(MAX);
  const maxLife = new Float32Array(MAX);
  const size = new Float32Array(MAX);
  const shape = new Float32Array(MAX);
  const spin = new Float32Array(MAX);
  const rot = new Float32Array(MAX);
  const grav = new Float32Array(MAX);
  const drag = new Float32Array(MAX);
  let next = 0;
  let alive = 0;

  const geo = new THREE.BufferGeometry();
  const aPos = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
  const aCol = new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage);
  const aPrm = new THREE.BufferAttribute(prm, 4).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', aPos);
  geo.setAttribute('color', aCol);
  geo.setAttribute('aP', aPrm);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uScale: U.uScale },
    transparent: true,
    depthWrite: false,
    depthTest: false,
    vertexShader: /* glsl */ `
attribute vec4 aP; // size, alpha, shape, rot
attribute vec3 color;
uniform float uScale;
varying vec3 vCol;
varying vec3 vP;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aP.y > 0.0 ? aP.x * uScale / -mv.z : 0.0;
  vCol = color;
  vP = aP.yzw;
}`,
    fragmentShader: /* glsl */ `
varying vec3 vCol;
varying vec3 vP;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  float cs = cos(vP.z), sn = sin(vP.z);
  q = vec2(q.x * cs - q.y * sn, q.x * sn + q.y * cs);
  float d = length(q) * 2.0;
  float a;
  vec3 c = vCol;
  float sh = vP.y;
  if (sh < 0.5) {
    a = exp(-d * d * 4.0);
  } else if (sh < 1.5) {
    float cr = max(1.0 - abs(q.x) * 12.0, 0.0) * (1.0 - abs(q.y) * 2.0) + max(1.0 - abs(q.y) * 12.0, 0.0) * (1.0 - abs(q.x) * 2.0);
    a = clamp(cr * 1.4, 0.0, 1.0) + exp(-d * d * 10.0);
    c = mix(c, vec3(1.0), exp(-d * d * 18.0));
  } else if (sh < 2.5) {
    float e = length(vec2(q.x * 2.2, q.y)) * 2.0;
    a = 1.0 - smoothstep(0.75, 0.95, e);
    c *= 0.85 + 0.3 * (0.5 - q.y);
  } else if (sh < 3.5) {
    a = step(abs(q.x), 0.3) * step(abs(q.y), 0.16);
    c *= 0.9 + q.x;
  } else {
    float ang = atan(q.y, q.x);
    float r = 0.5 + 0.5 * pow(abs(cos(ang * 2.5)), 2.0);
    a = 1.0 - smoothstep(r * 0.82, r * 0.95, d);
    c = mix(c, vec3(1.0, 1.0, 0.85), smoothstep(0.5, 0.0, d) * 0.6);
  }
  if (a < 0.02) discard;
  gl_FragColor = vec4(c, a * vP.x);
  #include <colorspace_fragment>
}`,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 20;

  // flat expanding rings on the ground
  const rgeo = new THREE.PlaneGeometry(1, 1);
  rgeo.rotateX(-Math.PI / 2);
  const rcol = new Float32Array(RINGS * 4);
  const aRing = new THREE.InstancedBufferAttribute(rcol, 4).setUsage(THREE.DynamicDrawUsage);
  rgeo.setAttribute('aRing', aRing);
  const rmat = new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
attribute vec4 aRing;
varying vec4 vRing;
varying vec2 vUv;
void main() {
  vRing = aRing;
  vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
}`,
    fragmentShader: /* glsl */ `
varying vec4 vRing;
varying vec2 vUv;
void main() {
  float d = length(vUv - 0.5) * 2.0;
  float a = smoothstep(0.7, 0.9, d) * (1.0 - smoothstep(0.92, 1.0, d)) + smoothstep(0.2, 1.0, d) * 0.18 * (1.0 - step(1.0, d));
  gl_FragColor = vec4(vRing.rgb, 1.0);
  #include <colorspace_fragment>
  gl_FragColor.rgb *= a * vRing.a;
}`,
  });
  const rings = new THREE.InstancedMesh(rgeo, rmat, RINGS);
  rings.frustumCulled = false;
  rings.renderOrder = 19;
  const rPos = new Float32Array(RINGS * 3);
  const rLife = new Float32Array(RINGS);
  const rMax = new Float32Array(RINGS);
  const rSize = new Float32Array(RINGS);
  const rDelay = new Float32Array(RINGS);
  const rColor = Array.from({ length: RINGS }, () => new THREE.Color());
  let rNext = 1;
  let markerOn = false;
  const m4 = new THREE.Matrix4();
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < RINGS; i++) rings.setMatrixAt(i, zero);

  const rand = (a: number, b: number) => a + Math.random() * (b - a);

  return {
    points,
    rings,
    emit(at, o) {
      const [s0, s1] = o.speed ?? [0.6, 1.6];
      const [l0, l1] = o.life ?? [0.6, 1.2];
      const [z0, z1] = o.size ?? [0.12, 0.22];
      const spread = o.spread ?? 0.1;
      for (let k = 0; k < o.n; k++) {
        const i = next;
        next = (next + 1) % MAX;
        const th = Math.random() * Math.PI * 2;
        const ph = o.flat ? Math.PI / 2 - (Math.random() - 0.5) * 0.4 : Math.acos(1 - 2 * Math.random());
        const dx = Math.sin(ph) * Math.cos(th), dy = Math.abs(Math.cos(ph)) * (o.flat ? 0.3 : 1), dz = Math.sin(ph) * Math.sin(th);
        const sp = rand(s0, s1);
        pos[i * 3] = at.x + dx * spread;
        pos[i * 3 + 1] = at.y + dy * spread;
        pos[i * 3 + 2] = at.z + dz * spread;
        vel[i * 3] = dx * sp + (o.swirl ? -dz * o.swirl : 0);
        vel[i * 3 + 1] = dy * sp + (o.up ?? 0);
        vel[i * 3 + 2] = dz * sp + (o.swirl ? dx * o.swirl : 0);
        const c = o.colors[k % o.colors.length];
        col[i * 3] = c.r;
        col[i * 3 + 1] = c.g;
        col[i * 3 + 2] = c.b;
        maxLife[i] = life[i] = rand(l0, l1);
        size[i] = rand(z0, z1);
        shape[i] = o.shape;
        rot[i] = Math.random() * Math.PI * 2;
        spin[i] = (Math.random() - 0.5) * (o.shape === SHAPE.sparkle ? 2 : 10);
        grav[i] = o.grav ?? 2;
        drag[i] = o.drag ?? 1.5;
      }
      alive = MAX;
    },
    ring(at, color, sz, lf = 0.7, delay = 0) {
      const i = rNext;
      rNext = rNext + 1 >= RINGS ? 1 : rNext + 1;
      rPos[i * 3] = at.x;
      rPos[i * 3 + 1] = at.y;
      rPos[i * 3 + 2] = at.z;
      rLife[i] = rMax[i] = lf;
      rSize[i] = sz;
      rDelay[i] = delay;
      rColor[i].copy(color);
    },
    marker(at, color) {
      markerOn = !!at;
      if (!at) {
        rings.setMatrixAt(MARKER, zero);
        rcol[MARKER * 4 + 3] = 0;
      } else {
        m4.makeScale(1.3, 1, 1.3).setPosition(at);
        rings.setMatrixAt(MARKER, m4);
        const c = color ?? rColor[0].setRGB(1, 1, 1);
        rcol[0] = c.r;
        rcol[1] = c.g;
        rcol[2] = c.b;
        rcol[3] = 0.9;
      }
      rings.instanceMatrix.needsUpdate = true;
      aRing.needsUpdate = true;
    },
    update(dt) {
      if (alive) {
        let any = 0;
        for (let i = 0; i < MAX; i++) {
          if (life[i] <= 0) {
            if (prm[i * 4 + 1] !== 0) prm[i * 4 + 1] = 0;
            continue;
          }
          any++;
          life[i] -= dt;
          const k = Math.exp(-drag[i] * dt);
          vel[i * 3] *= k;
          vel[i * 3 + 1] = vel[i * 3 + 1] * k - grav[i] * dt;
          vel[i * 3 + 2] *= k;
          pos[i * 3] += vel[i * 3] * dt;
          pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
          pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
          rot[i] += spin[i] * dt;
          const f = Math.max(0, life[i] / maxLife[i]);
          const pop = Math.min(1, (1 - f) * 8);
          prm[i * 4] = size[i] * (0.4 + 0.6 * pop) * (shape[i] === SHAPE.sparkle ? 0.6 + 0.4 * Math.sin(life[i] * 18 + i) : 1);
          prm[i * 4 + 1] = Math.min(1, f * 2.5);
          prm[i * 4 + 2] = shape[i];
          prm[i * 4 + 3] = rot[i];
        }
        aPos.needsUpdate = true;
        aCol.needsUpdate = true;
        aPrm.needsUpdate = true;
        if (!any) alive = 0;
      }
      let ringsDirty = markerOn;
      for (let i = 1; i < RINGS; i++) {
        if (rLife[i] <= 0 && rcol[i * 4 + 3] === 0) continue;
        ringsDirty = true;
        if (rDelay[i] > 0) {
          rDelay[i] -= dt;
          rings.setMatrixAt(i, zero);
          continue;
        }
        rLife[i] -= dt;
        const f = Math.max(0, rLife[i] / rMax[i]);
        const e = 1 - Math.pow(f, 2.5);
        const s = rSize[i] * (0.25 + 0.75 * e);
        m4.makeScale(s, 1, s).setPosition(rPos[i * 3], rPos[i * 3 + 1], rPos[i * 3 + 2]);
        rings.setMatrixAt(i, f > 0 ? m4 : zero);
        rcol[i * 4] = rColor[i].r;
        rcol[i * 4 + 1] = rColor[i].g;
        rcol[i * 4 + 2] = rColor[i].b;
        rcol[i * 4 + 3] = f > 0 ? Math.min(1, f * 1.6) : 0;
      }
      if (markerOn) rcol[MARKER * 4 + 3] = 0.6 + 0.3 * Math.sin(U.uTime.value * 6);
      if (ringsDirty) {
        rings.instanceMatrix.needsUpdate = true;
        aRing.needsUpdate = true;
      }
    },
    dispose() {
      geo.dispose();
      mat.dispose();
      rgeo.dispose();
      rmat.dispose();
      rings.dispose();
    },
  };
}

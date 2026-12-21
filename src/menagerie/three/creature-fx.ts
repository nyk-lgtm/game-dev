import * as THREE from 'three';
import { FX_UNIFORMS, fxMaterial } from './creature-mat';

const _sz = new THREE.Vector2();

/** a tiny pooled particle system: one draw call, no per-frame allocation */
export class Fx {
  points: THREE.Points;
  private pos: Float32Array;
  private size: Float32Array;
  private color: Float32Array;
  private shape: Float32Array;
  private life: Float32Array;
  private max: Float32Array;
  private vel: Float32Array;
  private base: Float32Array;
  private spin: Float32Array;
  private srcCol: Float32Array;
  private srcShape: Float32Array;
  private geo = new THREE.BufferGeometry();
  private n = 0;

  constructor(private cap = 24) {
    const MAX = cap;
    this.pos = new Float32Array(MAX * 3);
    this.size = new Float32Array(MAX);
    this.color = new Float32Array(MAX * 4);
    this.shape = new Float32Array(MAX);
    this.life = new Float32Array(MAX);
    this.max = new Float32Array(MAX);
    this.vel = new Float32Array(MAX * 3);
    this.base = new Float32Array(MAX * 5);
    this.spin = new Float32Array(MAX);
    this.srcCol = new Float32Array(MAX * 3);
    this.srcShape = new Float32Array(MAX);
    const g = this.geo;
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.color, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aShape', new THREE.BufferAttribute(this.shape, 1).setUsage(THREE.DynamicDrawUsage));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.6, 0), 1.6);
    g.setDrawRange(0, 0);
    this.points = new THREE.Points(g, fxMaterial());
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
    this.points.visible = false;
    this.points.onBeforeRender = (renderer, _scene, camera) => {
      renderer.getDrawingBufferSize(_sz);
      const ortho = (camera as THREE.OrthographicCamera).isOrthographicCamera;
      FX_UNIFORMS.uPx.value = _sz.y * camera.projectionMatrix.elements[5] * 0.5;
      FX_UNIFORMS.uOrtho.value = ortho ? 1 : 0;
    };
  }

  /** life in s; rgb is display colour; fade: 0 out, 1 in-out */
  emit(shape: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, r: number, g: number, b: number, a: number, life: number, spin = 0): void {
    let i = -1;
    for (let k = 0; k < this.cap - 4; k++)
      if (this.life[k] <= 0) {
        i = k;
        break;
      }
    if (i < 0) return;
    this.life[i] = life;
    this.max[i] = life;
    this.vel[i * 3] = vx;
    this.vel[i * 3 + 1] = vy;
    this.vel[i * 3 + 2] = vz;
    this.base[i * 5] = x;
    this.base[i * 5 + 1] = y;
    this.base[i * 5 + 2] = z;
    this.base[i * 5 + 3] = size;
    this.base[i * 5 + 4] = a;
    this.spin[i] = spin;
    this.srcShape[i] = shape;
    this.srcCol[i * 3] = r;
    this.srcCol[i * 3 + 1] = g;
    this.srcCol[i * 3 + 2] = b;
  }

  /** a particle at a fixed spot every frame (halo); index from the end so emitters never take it */
  pin(slot: number, shape: number, x: number, y: number, z: number, size: number, r: number, g: number, b: number, a: number): void {
    const i = this.cap - 1 - slot;
    this.life[i] = 1e9;
    this.max[i] = 1e9;
    this.base[i * 5] = x;
    this.base[i * 5 + 1] = y;
    this.base[i * 5 + 2] = z;
    this.base[i * 5 + 3] = size;
    this.base[i * 5 + 4] = a;
    this.vel[i * 3] = this.vel[i * 3 + 1] = this.vel[i * 3 + 2] = 0;
    this.spin[i] = 0;
    this.srcShape[i] = shape;
    this.srcCol[i * 3] = r;
    this.srcCol[i * 3 + 1] = g;
    this.srcCol[i * 3 + 2] = b;
  }

  unpin(slot: number): void {
    this.life[this.cap - 1 - slot] = 0;
  }

  clear(): void {
    this.life.fill(0);
  }

  update(dt: number): void {
    let n = 0;
    for (let i = 0; i < this.cap; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const L = this.max[i];
      const age = L - this.life[i];
      const u = Math.min(1, age / L);
      const sp = this.spin[i];
      const bx = this.base[i * 5] + this.vel[i * 3] * age + (sp ? Math.sin(age * 5 + i) * sp : 0);
      const by = this.base[i * 5 + 1] + this.vel[i * 3 + 1] * age;
      const bz = this.base[i * 5 + 2] + this.vel[i * 3 + 2] * age;
      this.pos[n * 3] = bx;
      this.pos[n * 3 + 1] = by;
      this.pos[n * 3 + 2] = bz;
      const pop = L > 1e8 ? 1 : Math.min(1, age * 8) * (1 - u * u);
      this.size[n] = this.base[i * 5 + 3] * (L > 1e8 ? 1 : 0.6 + 0.4 * Math.min(1, age * 6));
      this.color[n * 4] = this.srcCol[i * 3];
      this.color[n * 4 + 1] = this.srcCol[i * 3 + 1];
      this.color[n * 4 + 2] = this.srcCol[i * 3 + 2];
      this.color[n * 4 + 3] = this.base[i * 5 + 4] * pop;
      this.shape[n] = this.srcShape[i];
      n++;
    }
    this.n = n;
    this.geo.setDrawRange(0, n);
    this.points.visible = n > 0;
    if (n) {
      for (const k of ['position', 'aSize', 'aColor', 'aShape']) (this.geo.getAttribute(k) as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  get count(): number {
    return this.n;
  }

  dispose(): void {
    this.geo.dispose();
  }
}

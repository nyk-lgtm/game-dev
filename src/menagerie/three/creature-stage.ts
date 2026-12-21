import * as THREE from 'three';
import { rarityOf } from '../core/genome';
import type { Genome, Rarity } from '../core/types';
import { RARITY_STYLE } from '../render/palette';
import type { RigState, Showcase } from './api';
import { makeEgg, EGG_H } from './creature-egg';
import { Fx } from './creature-fx';
import { Builder, lathe } from './creature-geo';
import { applyLight, creatureMaterials, creatureUniforms, saveLight, SHAPE, STUDIO } from './creature-mat';
import { keyOf, makeRig } from './creature-rig';

const STILL: RigState = { walk: 0, held: false, sleepy: false, facing: 0 };

// ---------------------------------------------------------------- portraits

interface PortraitKit {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  cam: THREE.PerspectiveCamera;
  out: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  size: number;
}

let kit: PortraitKit | null = null;
const cache = new Map<string, string>();
const CACHE_MAX = 400;

function getKit(px: number): PortraitKit {
  if (!kit) {
    const canvas = document.createElement('canvas');
    const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true, powerPreference: 'low-power' });
    renderer.setPixelRatio(1);
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    canvas.addEventListener('webglcontextlost', () => {
      kit = null;
    });
    const out = document.createElement('canvas');
    kit = { renderer, scene: new THREE.Scene(), cam: new THREE.PerspectiveCamera(24, 1, 0.05, 20), out, ctx: out.getContext('2d')!, size: 0 };
  }
  if (kit.size < px) {
    kit.size = Math.max(128, Math.ceil(px / 64) * 64);
    kit.renderer.setSize(kit.size, kit.size, false);
  }
  return kit;
}

function remember(key: string, url: string): string {
  cache.set(key, url);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
  return url;
}

/** frames a box from a 3/4 front view, filling the square */
function frame(cam: THREE.PerspectiveCamera, min: THREE.Vector3, max: THREE.Vector3, azim = -0.42, elev = 0.3, fill = 0.94): void {
  const c = new THREE.Vector3().addVectors(min, max).multiplyScalar(0.5);
  const size = new THREE.Vector3().subVectors(max, min);
  const dir = new THREE.Vector3(Math.sin(azim) * Math.cos(elev), Math.sin(elev), Math.cos(azim) * Math.cos(elev));
  // the box's extent across the view, roughly
  const w = Math.abs(size.x * Math.cos(azim)) + Math.abs(size.z * Math.sin(azim));
  const h = size.y * Math.cos(elev) + (Math.abs(size.z * Math.cos(azim)) + Math.abs(size.x * Math.sin(azim))) * Math.sin(elev);
  const half = Math.max(w, h) / 2 / fill;
  const dist = half / Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) + Math.max(size.x, size.z) * 0.3;
  cam.position.copy(c).addScaledVector(dir, dist);
  cam.lookAt(c);
  cam.updateMatrixWorld();
}

function snap(k: PortraitKit, px: number, obj: THREE.Object3D): string {
  const r = k.renderer;
  const saved = saveLight();
  applyLight(STUDIO);
  k.scene.add(obj);
  r.setScissorTest(true);
  r.setViewport(0, 0, px, px);
  r.setScissor(0, 0, px, px);
  r.clear();
  r.render(k.scene, k.cam);
  r.setScissorTest(false);
  k.scene.remove(obj);
  applyLight(saved);
  if (k.out.width !== px) {
    k.out.width = px;
    k.out.height = px;
  } else k.ctx.clearRect(0, 0, px, px);
  k.ctx.drawImage(r.domElement, 0, k.size - px, px, px, 0, 0, px, px);
  return k.out.toDataURL('image/png');
}

const _min = new THREE.Vector3();
const _max = new THREE.Vector3();

/** synchronous transparent PNG data URL of the creature from a 3/4 front view, cached */
export function portrait(g: Genome, px: number): string {
  px = Math.max(16, Math.round(px));
  const key = keyOf(g) + ':' + px;
  const hit = cache.get(key);
  if (hit) return hit;
  const k = getKit(px);
  const rig = makeRig(g, { still: true });
  rig.update(0.6, 0, STILL);
  const box = rig.model.geo.boundingBox ?? (rig.model.geo.computeBoundingBox(), rig.model.geo.boundingBox!);
  _min.copy(box.min);
  _max.copy(box.max);
  if (rig.model.rarity === 'mythic') _max.y += 0.12;
  frame(k.cam, _min, _max);
  const rare = rig.model.rarity;
  if (rare === 'rare' || rare === 'epic' || rare === 'mythic') {
    const c = new THREE.Color().setStyle(RARITY_STYLE[rare].color);
    const spots: [number, number, number][] = [[_max.x * 0.9, _max.y * 0.85, 0.1], [_min.x * 0.85, _max.y * 0.45, 0.15], [_max.x * 0.7, _max.y * 0.25, 0.25]];
    spots.slice(0, rare === 'rare' ? 1 : rare === 'epic' ? 2 : 3).forEach(([x, y, z], i) => rig.fx.emit(SHAPE.sparkle, x, y, z, 0, 0, 0, 0.1 - i * 0.015, c.r, c.g, c.b, 1, 50));
    rig.fx.update(0.3);
  }
  const url = snap(k, px, rig.root);
  rig.dispose();
  return remember(key, url);
}

export function eggPortrait(g: Genome, px: number): string {
  px = Math.max(16, Math.round(px));
  const key = 'egg:' + keyOf(g) + ':' + px;
  const hit = cache.get(key);
  if (hit) return hit;
  const k = getKit(px);
  const egg = makeEgg(g);
  egg.update(0, 0, 0);
  _min.set(-0.3, 0, -0.3);
  _max.set(0.3, EGG_H, 0.3);
  frame(k.cam, _min, _max, 0.35, 0.25, 0.8);
  const url = snap(k, px, egg.root);
  egg.dispose();
  return remember(key, url);
}

// ---------------------------------------------------------------- showcase

const RAYS_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
/** also hands on the canvas position, -1..1, so the rays can fade before the canvas cuts them off */
const HALO_VERT = /* glsl */ `
varying vec2 vUv, vAt;
void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); vAt = gl_Position.xy / gl_Position.w; }
`;
const RAYS_FRAG = /* glsl */ `
uniform float uT, uAmt, uRainbow;
uniform vec3 uCol;
varying vec2 vUv, vAt;
void main() {
  float r = length(vUv);
  float a = atan(vUv.y, vUv.x);
  float rays = smoothstep(0.35, 1.0, sin(a * 9.0 + uT * 0.4) * 0.5 + 0.5) * 0.8 + smoothstep(0.6, 1.0, sin(a * 5.0 - uT * 0.25) * 0.5 + 0.5) * 0.5;
  float fall = smoothstep(1.0, 0.15, r);
  vec3 c = uCol;
  if (uRainbow > 0.5) c = 0.55 + 0.45 * cos(6.2831 * (a / 6.2831 + uT * 0.05) + vec3(0.0, 2.1, 4.2));
  float glow = smoothstep(0.75, 0.0, r) * 0.55;
  float k = (rays * fall * 0.5 + glow) * uAmt * smoothstep(1.0, 0.45, length(vAt));
  gl_FragColor = vec4(c * k, 0.0);
}
`;

const SHADOW_FRAG = /* glsl */ `
uniform float uA;
varying vec2 vUv;
void main() { float r = length(vUv); float a = smoothstep(1.0, 0.0, r); gl_FragColor = vec4(0.12, 0.08, 0.2, a * a * uA); }
`;

function pedestal(rim: THREE.Color): THREE.Mesh {
  const b = new Builder();
  // a low dark glassy puck tinted by rarity, so the creature stays the brightest thing in the slot
  const body = new THREE.Color().setStyle('#352f5c').lerp(rim, 0.12);
  b.add(lathe([[0.0001, -0.07], [0.38, -0.07], [0.42, -0.05], [0.43, -0.02], [0.41, 0], [0.0001, 0]], 36), new THREE.Matrix4(), body, 0, { gloss: 0.9 });
  b.add(new THREE.TorusGeometry(0.415, 0.007, 4, 48).rotateX(Math.PI / 2), new THREE.Matrix4().makeTranslation(0, -0.004, 0), rim, 0, { gloss: 0.6, glow: 0.7 });
  return new THREE.Mesh(b.build(), creatureMaterials(creatureUniforms()));
}

export function createShowcase(canvas: HTMLCanvasElement): Showcase {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(26, 1, 0.05, 30);
  const turn = new THREE.Group();
  scene.add(turn);
  let ped = pedestal(new THREE.Color().setStyle(RARITY_STYLE.common.color));
  scene.add(ped);
  const shadowMat = new THREE.ShaderMaterial({
    uniforms: { uA: { value: 0.45 } },
    vertexShader: RAYS_VERT,
    fragmentShader: SHADOW_FRAG,
    transparent: true,
    depthWrite: false,
  });
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), shadowMat);
  shadow.position.y = 0.003;
  scene.add(shadow);
  const rayU = { uT: { value: 0 }, uAmt: { value: 0 }, uRainbow: { value: 0 }, uCol: { value: new THREE.Color() } };
  const rays = new THREE.Mesh(
    new THREE.PlaneGeometry(3.2, 3.2),
    new THREE.ShaderMaterial({
      uniforms: rayU, vertexShader: HALO_VERT, fragmentShader: RAYS_FRAG, transparent: true, depthWrite: false,
      // pure add that leaves alpha alone, so the rays also glow over a transparent canvas
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    }),
  );
  rays.renderOrder = -1;
  scene.add(rays);
  const burst = new Fx(48);
  scene.add(burst.points);

  let rig: ReturnType<typeof makeRig> | null = null;
  let egg: ReturnType<typeof makeEgg> | null = null;
  let rarity: Rarity = 'common';
  let hatch = false;
  let t0 = -1;
  let popped = false;
  let flourished = false;
  let w = 1, h = 1;
  const state: RigState = { walk: 0, held: false, sleepy: false, facing: 0 };
  let height = 1;
  let wide = 0.8;
  const rc = new THREE.Color();

  const fit = () => {
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
    // the creature fills ~70% of the height; room above for a poke's stretch, the halo and hearts
    const top = height * 1.15 + 0.17;
    const bot = -0.1;
    const Hv = Math.max(height / 0.7, top - bot + 0.08);
    const Wv = Math.max(wide * 1.25, 1.02);
    const tan = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    const dist = Math.max(Hv / 2 / tan, Wv / 2 / (tan * cam.aspect));
    const elev = 0.2;
    const cy = (top + bot) / 2;
    cam.position.set(0, cy + Math.sin(elev) * dist, Math.cos(elev) * dist);
    cam.lookAt(0, cy, 0);
    rays.position.set(0, cy + 0.1, -0.9);
    rays.lookAt(cam.position);
  };

  const sparkleRing = (n: number, y: number, speed: number, size: number, rainbow: boolean, life = 0.9) => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const c = rainbow ? new THREE.Color().setHSL(i / n, 0.9, 0.7) : rc;
      burst.emit(SHAPE.sparkle, Math.cos(a) * 0.1, y, Math.sin(a) * 0.1, Math.cos(a) * speed, (Math.random() - 0.2) * speed * 0.6, Math.sin(a) * speed, size, c.r, c.g, c.b, 1, life * (0.7 + Math.random() * 0.5));
    }
  };

  return {
    show(g, opts = {}) {
      rig?.dispose();
      if (rig) turn.remove(rig.root);
      egg?.dispose();
      if (egg) turn.remove(egg.root);
      egg = null;
      burst.clear();
      rig = makeRig(g, { showy: true });
      height = rig.height;
      turn.add(rig.root);
      rarity = opts.rarity ?? rarityOf(g);
      rc.setStyle(RARITY_STYLE[rarity].color);
      scene.remove(ped);
      (ped.material as THREE.Material[]).forEach((m) => m.dispose());
      ped.geometry.dispose();
      ped = pedestal(rc.clone());
      scene.add(ped);
      hatch = !!opts.hatch;
      if (hatch) {
        egg = makeEgg(g);
        turn.add(egg.root);
        rig.root.visible = false;
      }
      popped = !hatch;
      flourished = false;
      t0 = -1;
      const box = rig.model.geo.boundingBox ?? (rig.model.geo.computeBoundingBox(), rig.model.geo.boundingBox!);
      const foot = Math.max(box.max.x - box.min.x, (box.max.z - box.min.z) * 0.8);
      shadow.scale.setScalar(Math.min(0.8, foot * 1.1 + 0.1));
      wide = Math.max(box.max.x - box.min.x, box.max.z - box.min.z);
      void keyOf;
      fit();
    },
    resize(W, H, dpr) {
      w = Math.max(1, W);
      h = Math.max(1, H);
      renderer.setPixelRatio(Math.min(dpr, 2));
      renderer.setSize(w, h, false);
      fit();
    },
    render(t, dt) {
      if (t0 < 0) t0 = t;
      const tau = t - t0;
      rayU.uT.value = t;
      const rr = ['common', 'uncommon', 'rare', 'epic', 'mythic'].indexOf(rarity);
      rayU.uCol.value.copy(rc);
      rayU.uRainbow.value = rarity === 'mythic' ? 1 : 0;
      const showAt = hatch ? 2.45 : 0;
      const target = (rr >= 2 ? 0.35 + (rr - 2) * 0.25 : rr === 1 ? 0.12 : 0) * Math.min(1, Math.max(0, (tau - showAt) / 0.6));
      rayU.uAmt.value += (target + (hatch && tau > 1.6 && tau < 2.6 ? 0.5 : 0) - rayU.uAmt.value) * Math.min(1, dt * 4);
      turn.rotation.y = Math.sin(Math.max(0, tau - showAt - 0.8) * 0.35) * 0.85;
      if (hatch && egg && rig) {
        if (tau < 2.0) {
          const c = Math.pow(tau / 2.0, 1.3);
          egg.update(t, dt, c);
          egg.root.scale.set(1, 1, 1);
        } else if (tau < 2.35) {
          const u = (tau - 2.0) / 0.35;
          egg.update(t, dt, 1);
          const k = Math.sin(u * Math.PI) * 0.12;
          egg.root.scale.set(1 + k, 1 - k * 1.2, 1 + k);
        } else {
          const u = tau - 2.35;
          egg.update(t, dt, 1);
          egg.cap.position.set(0.47 * 0 + u * 0.6, 0.47 + u * 2.2 - u * u * 4, u * 0.3);
          egg.cap.rotation.set(u * 4, 0, -u * 6);
          egg.shell.scale.setScalar(Math.max(0.001, 1 - u * 3));
          if (!popped) {
            popped = true;
            rig.root.visible = true;
            sparkleRing(16, EGG_H * 0.6, 1.6, 0.13, rarity === 'mythic');
            for (let i = 0; i < 10; i++) {
              const a = Math.random() * Math.PI * 2;
              burst.emit(SHAPE.disc, Math.cos(a) * 0.15, EGG_H * 0.55, Math.sin(a) * 0.15, Math.cos(a) * 1.1, 0.8 + Math.random(), Math.sin(a) * 1.1, 0.05 + Math.random() * 0.04, 0.98, 0.95, 0.9, 1, 0.7);
            }
            burst.emit(SHAPE.glow, 0, EGG_H * 0.5, 0, 0, 0, 0, 1.6, 1, 0.95, 0.85, 1, 0.45);
          }
          if (u > 0.6) {
            turn.remove(egg.root);
            egg.dispose();
            egg = null;
          }
        }
      }
      if (rig) {
        const since = tau - showAt;
        if (since >= 0) {
          // drop in with an overshoot, land with a squash
          const u = Math.min(1, since / 0.35);
          const s = since < 0.35 ? 0.4 + 0.6 * u : 1;
          rig.root.scale.setScalar(s);
          rig.root.position.y = since < 0.35 ? (1 - u) * 0.35 + Math.sin(u * Math.PI) * 0.2 : 0;
          state.poke = since > 0.3 && since < 3 ? since - 0.3 : undefined;
          if (!flourished && since > 0.4) {
            flourished = true;
            if (rr >= 2) sparkleRing(rr === 4 ? 22 : rr === 3 ? 16 : 10, height * 0.5, 1.1, 0.12, rarity === 'mythic', 1.2);
          }
        }
        rig.update(t, dt, state);
      }
      burst.update(dt);
      const saved = saveLight();
      applyLight(STUDIO);
      renderer.render(scene, cam);
      applyLight(saved);
    },
    dispose() {
      rig?.dispose();
      egg?.dispose();
      burst.dispose();
      (ped.material as THREE.Material[]).forEach((m) => m.dispose());
      ped.geometry.dispose();
      shadow.geometry.dispose();
      shadowMat.dispose();
      rays.geometry.dispose();
      (rays.material as THREE.Material).dispose();
      renderer.dispose();
    },
  };
}

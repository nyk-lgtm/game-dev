import * as THREE from 'three';
import type { Genome } from '../core';
import type { RigState } from '../three/api';
import { buildCreature } from '../three/creature';
import { SHAPE, createBursts } from '../three/fx-burst';
import { buildClouds } from '../three/world';
import { Geo } from '../three/world-geo';
import { cloudMaterial, islandMaterial, seaMaterial, skyMaterial, worldUniforms } from '../three/world-mats';
import { AmbientList, WaterGeo, buildTile } from '../three/world-tiles';
import { reducedFx } from '../../shared/settings';
import { TUNE, bruteGenome, canFuse, cast, reach, speedOf, type Body, type Ev, type Round, type You } from './core';

const TILT = (50 * Math.PI) / 180;
const FOV = 30;
const MID_Z = -0.87;
const C = (h: number) => new THREE.Color(h);
const GOLD = [C(0xffd257), C(0xfff1b8), C(0xffa04d)];
const DUST = [C(0xf4e3c4), C(0xd8c19a), C(0xffffff)];
const FUSE = [C(0xc785ff), C(0x7ef0c8), C(0xffffff), C(0xff8db2)];
const SPRAY = [C(0xa8e6ff), C(0xffffff), C(0x6fd3ff)];
const PETAL = [C(0xff8db2), C(0xffb0d0), C(0xffd257)];
const PETALS = 6;

interface Actor {
  rig: ReturnType<typeof buildCreature>;
  holder: THREE.Group;
  tilt: THREE.Group;
  genome: Genome;
  yaw: number;
  hitAt: number;
  popAt: number;
  st: RigState;
}

export interface Aim {
  angle: number;
  power: number;
}

export interface ShoveView {
  resize(): void;
  start(s: Round): void;
  on(s: Round, e: Ev): void;
  render(s: Round, aim: Aim | null, t: number, dt: number): void;
  screen(x: number, y: number, z: number): { x: number; y: number };
  /** the world direction a drag of (dx, dy) css px points in */
  dir(dx: number, dy: number): number;
  shake(k: number): void;
  /** draw calls and triangles of the last frame */
  cost(): { calls: number; triangles: number };
}

export function createView(canvas: HTMLCanvasElement): ShoveView {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const U = worldUniforms();
  const scene = new THREE.Scene();
  scene.background = U.uHaze.value.clone();
  scene.fog = new THREE.Fog(U.uHaze.value.getHex(), 40, 160);
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 500);
  scene.add(new THREE.HemisphereLight(0xc4ccff, 0xffb48a, 1.45));
  const sun = new THREE.DirectionalLight(0xffdcb4, 2.5);
  sun.position.set(6, 12, 4);
  sun.target.position.set(0, 0, MID_Z);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.025;
  sun.shadow.radius = 3;
  Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 1, far: 30 });
  scene.add(sun, sun.target);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 24, 12), skyMaterial(U));
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), seaMaterial(U));
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = -22;
  const clouds = new THREE.Mesh(buildClouds(), cloudMaterial(U));
  clouds.frustumCulled = false;
  clouds.renderOrder = 1;
  scene.add(sky, sea, clouds);

  const land = islandMaterial(U);
  let tiles: THREE.Mesh[] = [];
  let goneAt: number[] = [];
  const fx = createBursts(U);
  scene.add(fx.points, fx.rings);

  // the aim: a row of dots and a landing ring
  const dots = new THREE.InstancedMesh(new THREE.CircleGeometry(0.1, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.95, depthTest: false, toneMapped: false }), 14);
  const land1 = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.5, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.95, depthTest: false, toneMapped: false }));
  dots.frustumCulled = false;
  dots.renderOrder = land1.renderOrder = 8;
  scene.add(dots, land1);
  // lunge warnings and fusion halos under creatures
  const halo = new THREE.InstancedMesh(new THREE.RingGeometry(0.52, 0.7, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false }), 12);
  halo.frustumCulled = false;
  halo.renderOrder = 4;
  scene.add(halo);

  // bloom flowers: petals and hearts, one instance each per flower
  const petals = new THREE.InstancedMesh(new THREE.SphereGeometry(0.2, 10, 6).scale(1, 0.4, 0.62), new THREE.MeshStandardMaterial({ roughness: 0.6 }), PETALS * 3);
  const hearts = new THREE.InstancedMesh(new THREE.SphereGeometry(0.16, 12, 8).scale(1, 0.7, 1), new THREE.MeshStandardMaterial({ color: 0xffd257, roughness: 0.5, emissive: 0x6a4a00 }), 3);
  petals.castShadow = hearts.castShadow = true;
  petals.frustumCulled = hearts.frustumCulled = false;
  scene.add(petals, hearts);
  const bloomAt = new Map<string, { born: number; boing: number }>();
  const bkey = (x: number, z: number) => `${x.toFixed(3)},${z.toFixed(3)}`;
  const q4 = new THREE.Quaternion();
  const e3 = new THREE.Euler();
  const sv = new THREE.Vector3();

  const actors = new Map<number, Actor>();
  const spare = new Map<Genome, Actor[]>();
  let W = 1, H = 1, dist = 24, now = 0, quake = 0;
  const v = new THREE.Vector3();
  const m4 = new THREE.Matrix4();
  const white = C(0xffffff), red = C(0xff4d5e), gold = C(0xffd257);

  const makeActor = (g: Genome): Actor => {
    const rig = buildCreature(g);
    const holder = new THREE.Group();
    const tilt = new THREE.Group();
    tilt.add(rig.root);
    holder.add(tilt);
    return { rig, holder, tilt, genome: g, yaw: 0, hitAt: -9, popAt: -9, st: { walk: 0, held: false, sleepy: false, facing: 0 } };
  };
  const keyed = new Map<string, Genome>();
  const same = (g: Genome) => {
    const k = JSON.stringify(g);
    if (!keyed.has(k)) keyed.set(k, g);
    return keyed.get(k)!;
  };
  const take = (g0: Genome) => {
    const g = same(g0);
    const a = spare.get(g)?.pop() ?? makeActor(g);
    a.hitAt = a.popAt = -9;
    a.holder.scale.setScalar(1);
    scene.add(a.holder);
    return a;
  };
  const give = (id: number) => {
    const a = actors.get(id);
    if (!a) return;
    scene.remove(a.holder);
    actors.delete(id);
    if (!spare.has(a.genome)) spare.set(a.genome, []);
    spare.get(a.genome)!.push(a);
  };

  function buildLand(s: Round) {
    for (const t of tiles) {
      scene.remove(t);
      t.geometry.dispose();
    }
    goneAt = s.tiles.map(() => -1);
    const biomes = ['plain', 'plain', 'moss', 'plain', 'plain'] as const;
    tiles = s.tiles.map((t, i) => {
      const g = new Geo();
      const wat = new WaterGeo(), amb = new AmbientList();
      // whole tiles with every side drawn, since any neighbour may fall away
      buildTile(g, wat, amb, { tile: { q: t.q, r: t.r, biome: biomes[(i * 7 + s.seed) % 5], owned: true } as never, idx: i, nbOwned: [false, false, false, false, false, false] });
      const mesh = new THREE.Mesh(g.build(), land);
      mesh.receiveShadow = true;
      scene.add(mesh);
      return mesh;
    });
  }

  function place(a: Actor, b: Body | You, s: Round, t: number, dt: number) {
    const mine = b === s.you;
    const u = s.you;
    const size = b.brute ? 2.5 : 1.5;
    const sp = speedOf(b);
    let y = 0, squash = 1, spin = 0, roll = 0, k = 1;
    if (b.mode === 'drop') y = Math.max(0, b.t * b.t * 26);
    if (mine && u.air > 0) y = Math.sin(Math.PI * (1 - u.air / 0.5)) * 1.7;
    if (mine && u.under > 0) y = -0.95;
    if (mine && u.hover > 0) y = Math.min(0.55, u.hover * 1.5);
    // a drift rises fast, hangs, then drops on its last tenth
    if (mine && u.float > 0) y = Math.min(1.5, (TUNE.float - u.float) * 6, u.float * 15);
    if (mine && u.curl > 0) {
      spin = t * 16;
      k = 0.82;
      squash = 1.1;
    }
    if (mine && u.skid > 0) roll = Math.sin(t * 9) * 0.12;
    if (b.mode === 'fall') {
      y = 1.4 * b.t - 9 * b.t * b.t;
      spin = b.t * 9;
      k = Math.max(0.05, 1 - b.t * 0.55);
    }
    if (b.mode === 'dazed') roll = Math.sin(t * 13) * 0.16 * Math.min(1, b.t) + Math.min(1.1, sp * 0.13);
    if (b.mode === 'wind') squash = 0.8 + Math.sin(t * 42) * 0.035;
    const dash = Math.min(1, sp / 10);
    const pop = t - a.popAt;
    if (pop < 0.5) k *= 1 + Math.sin((pop / 0.5) * Math.PI) * 0.35;
    const turn = Math.atan2(Math.sin(b.face - a.yaw), Math.cos(b.face - a.yaw));
    a.yaw += turn * Math.min(1, dt * (sp > 3 ? 22 : 9));
    a.holder.position.set(b.x, y, b.z);
    a.holder.rotation.y = a.yaw;
    a.tilt.rotation.set(dash * 0.25 + spin, 0, roll);
    a.holder.scale.set(size * k * (1 - dash * 0.12) * (2 - squash), size * k * squash * (1 - dash * 0.1), size * k * (1 + dash * 0.28));
    a.st.walk = b.mode === 'walk' && !mine ? 0.8 : dash;
    a.st.held = b.mode === 'fall' || b.mode === 'drop';
    a.st.poke = t - a.hitAt < 1.4 ? t - a.hitAt : undefined;
    a.rig.root.visible = !(mine && u.safe > 0 && Math.floor(t * 14) % 3 === 0);
    a.rig.update(t, dt, a.st);
  }

  return {
    resize() {
      const r = canvas.getBoundingClientRect();
      W = r.width || 1;
      H = r.height || 1;
      const dpr = Math.min(2, devicePixelRatio || 1);
      renderer.setPixelRatio(dpr);
      renderer.setSize(W, H, false);
      camera.aspect = W / H;
      const tan = Math.tan((FOV * Math.PI) / 360);
      // the island is 8 wide and about 11 deep; leave room for the hud
      dist = Math.max(8.4 / 2 / (tan * camera.aspect), 12.4 / 2 / tan) + 2;
      camera.updateProjectionMatrix();
      U.uScale.value = (H * dpr * camera.projectionMatrix.elements[5]) / 2;
    },
    start(s) {
      for (const id of [...actors.keys()]) give(id);
      buildLand(s);
      // everyone a round can send is built now, so no arrival stutters
      for (const g0 of [...cast(s.seed), bruteGenome(s.seed)]) {
        const g = same(g0);
        if (!spare.get(g)?.length) spare.set(g, [makeActor(g)]);
      }
    },
    shake(k) {
      if (!reducedFx()) quake = Math.max(quake, k);
    },
    on(s, e) {
      const at = (x: number, z: number, y = 0.4) => v.set(x, y, z);
      if (e.k === 'hit') {
        const a = actors.get(e.id);
        if (a) a.hitAt = now;
        fx.emit(at(e.x, e.z), { n: 10, shape: SHAPE.star, colors: GOLD, speed: [2, 5], up: 1.5, grav: 7, life: [0.3, 0.6], size: [0.14, 0.26] });
        fx.ring(at(e.x, e.z, 0.1), white, 0.8 + e.f * 0.1, 0.35);
      } else if (e.k === 'hurt') {
        actors.get(0)!.hitAt = now;
        fx.emit(at(e.x, e.z), { n: 12, shape: SHAPE.dot, colors: [red, white], speed: [2, 5], up: 1, grav: 6, life: [0.3, 0.6], size: [0.1, 0.2] });
      } else if (e.k === 'slam') {
        const c = e.m === 'burrower' ? DUST : [white, C(0xa8e6ff)];
        fx.emit(at(e.x, e.z, 0.1), { n: 26, shape: SHAPE.dot, colors: c, speed: [3, 6], up: 2, grav: 8, flat: 1, life: [0.35, 0.7], size: [0.14, 0.3] });
        fx.ring(at(e.x, e.z, 0.08), c[0], 2.6, 0.45);
      } else if (e.k === 'bloom') {
        bloomAt.set(bkey(e.x, e.z), { born: now, boing: -9 });
        fx.emit(at(e.x, e.z, 0.2), { n: 16, shape: SHAPE.dot, colors: PETAL, speed: [1, 3], up: 2, grav: 5, life: [0.4, 0.8], size: [0.12, 0.22] });
      } else if (e.k === 'boing') {
        let near = '', nd = 9;
        for (const f of s.blooms) {
          const d = Math.hypot(f.x - e.x, f.z - e.z);
          if (d < nd) [near, nd] = [bkey(f.x, f.z), d];
        }
        const b = bloomAt.get(near);
        if (b) b.boing = now;
        fx.ring(at(e.x, e.z, 0.1), PETAL[0], 1.1, 0.3);
      } else if (e.k === 'bounce') {
        fx.emit(at(e.x, e.z, 0.15), { n: 18, shape: SHAPE.dot, colors: SPRAY, speed: [2, 4], up: 2.5, grav: 8, life: [0.3, 0.6], size: [0.12, 0.24] });
      } else if (e.k === 'move') {
        if (e.m === 'drifter') fx.ring(at(e.x, e.z, 0.1), C(0xc785ff), 6.4, 0.9);
        else if (e.m === 'swimmer') fx.emit(at(e.x, e.z, 0.1), { n: 14, shape: SHAPE.dot, colors: SPRAY, speed: [1, 3], up: 2, grav: 7, life: [0.3, 0.6], size: [0.12, 0.24] });
        else if (e.m === 'burrower') fx.emit(at(e.x, e.z, 0.05), { n: 18, shape: SHAPE.dot, colors: DUST, speed: [1, 3], up: 3, grav: 9, life: [0.3, 0.6], size: [0.12, 0.26] });
        else fx.ring(at(e.x, e.z, 0.1), C(0x7ef0c8), 1.4, 0.35);
      } else if (e.k === 'fuse') {
        give(e.id);
        give(0);
        const a = take(s.you.genome);
        a.popAt = now;
        a.yaw = s.you.face;
        actors.set(0, a);
        fx.emit(at(e.x, e.z, 0.6), { n: 60, shape: SHAPE.sparkle, colors: FUSE, speed: [2, 7], up: 2, grav: 2, swirl: 3, life: [0.6, 1.2], size: [0.2, 0.42] });
        fx.ring(at(e.x, e.z, 0.1), FUSE[0], 4.4, 0.7);
        fx.ring(at(e.x, e.z, 0.12), FUSE[1], 3, 0.6, 0.1);
      } else if (e.k === 'out') {
        fx.emit(at(e.x, e.z, 0.2), { n: e.brute ? 50 : 18, shape: SHAPE.confetti, colors: [...GOLD, ...FUSE], speed: [2, 5], up: 4, grav: 7, life: [0.6, 1.2], size: [0.12, 0.24] });
      } else if (e.k === 'crumble') {
        const t = s.tiles[e.tile];
        goneAt[e.tile] = now;
        fx.emit(at(t.x, t.z, 0), { n: 24, shape: SHAPE.dot, colors: DUST, speed: [1, 3], up: 1.5, grav: 6, spread: 0.7, life: [0.4, 0.9], size: [0.14, 0.3] });
      }
    },
    render(s, aim, t, dt) {
      now = t;
      dt = Math.min(dt, 0.1);
      U.uTime.value = t;
      const u = s.you;

      // a little lean toward the action, and shakes that die quickly
      quake *= Math.exp(-dt * 9);
      const lx = u.x * 0.1 + Math.sin(t * 71) * quake, lz = MID_Z + 0.35 + (u.z - MID_Z) * 0.08 + Math.cos(t * 83) * quake;
      camera.position.set(lx, Math.sin(TILT) * dist, lz + Math.cos(TILT) * dist);
      camera.lookAt(lx, 0, lz);
      camera.updateMatrixWorld();
      sky.position.copy(camera.position);
      const fog = scene.fog as THREE.Fog;
      fog.near = dist + 10;
      fog.far = dist + 110;

      tiles.forEach((m, i) => {
        const st = s.tiles[i];
        if (st.s === 'warn') m.position.set(Math.sin(t * 47 + i) * 0.045, -0.05 - (1 - st.t / 2) * 0.09, Math.cos(t * 53 + i) * 0.045);
        else if (st.s === 'gone') {
          const g = t - goneAt[i];
          m.position.y = -7 * g * g;
          m.visible = m.position.y > -30;
        }
      });

      const seen = new Set<number>([0]);
      if (!actors.has(0)) actors.set(0, take(u.genome));
      place(actors.get(0)!, u, s, t, dt);
      let h = 0;
      for (const b of s.foes) {
        seen.add(b.id);
        let a = actors.get(b.id);
        if (!a) {
          a = take(b.genome);
          a.yaw = b.face;
          actors.set(b.id, a);
        }
        place(a, b, s, t, dt);
        const warn = b.mode === 'wind', glow = canFuse(s, b);
        if ((warn || glow || b.mode === 'drop') && h < 12) {
          const k = (b.r / 0.44) * (warn ? 0.9 + 0.5 * b.t : glow ? 1.15 + Math.sin(t * 7) * 0.12 : 1);
          halo.setMatrixAt(h, m4.makeScale(k, 1, k).setPosition(b.x, 0.07, b.z));
          halo.setColorAt(h++, warn ? red : glow ? (Math.floor(t * 6) % 2 ? FUSE[0] : FUSE[1]) : white);
        }
      }
      halo.count = h;
      halo.instanceMatrix.needsUpdate = true;
      if (halo.instanceColor) halo.instanceColor.needsUpdate = true;
      for (const id of [...actors.keys()]) if (!seen.has(id)) give(id);
      if (speedOf(u) > 4 && u.mode === 'walk' && u.under <= 0) fx.emit(v.set(u.x, 0.35 + (u.hover > 0 ? 0.4 : 0), u.z), { n: 1, shape: SHAPE.dot, colors: [white, C(0xffe9c9)], speed: [0, 0.4], grav: 0, life: [0.2, 0.4], size: [0.2, 0.36], spread: 0.2 });
      if (u.skid > 0 && speedOf(u) > 2) fx.emit(v.set(u.x, 0.1, u.z), { n: 2, shape: SHAPE.dot, colors: SPRAY, speed: [0.5, 1.5], up: 1.2, grav: 5, life: [0.25, 0.5], size: [0.12, 0.22], spread: 0.3 });
      if (u.float > 0) fx.emit(v.set(u.x + Math.sin(t * 5) * 1.8, 0.3, u.z + Math.cos(t * 5) * 1.8), { n: 1, shape: SHAPE.sparkle, colors: FUSE, speed: [0.3, 0.8], grav: 0, swirl: 2, life: [0.3, 0.6], size: [0.14, 0.24] });
      if (u.under > 0) fx.emit(v.set(u.x, 0.06, u.z), { n: 2, shape: SHAPE.dot, colors: DUST, speed: [0.5, 1.5], up: 1.4, grav: 6, life: [0.25, 0.5], size: [0.14, 0.26], spread: 0.25 });

      let n = 0;
      s.blooms.forEach((f, i) => {
        const b = bloomAt.get(bkey(f.x, f.z));
        const age = b ? now - b.born : 1;
        const pop = Math.min(1, age / 0.25) * (age < 0.4 ? 1 + Math.sin((age / 0.4) * Math.PI) * 0.3 : 1);
        const bo = b && now - b.boing < 0.3 ? 1 + Math.sin(((now - b.boing) / 0.3) * Math.PI) * 0.35 : 1;
        const k = pop * bo * Math.min(1, f.t / 0.4);
        hearts.setMatrixAt(i, m4.compose(sv.set(f.x, 0.28, f.z), q4.identity(), v.set(k, k, k)));
        for (let p = 0; p < PETALS; p++) {
          const a = (p / PETALS) * Math.PI * 2 + i;
          e3.set(0.35, a, 0, 'YXZ');
          m4.compose(sv.set(f.x + Math.sin(a) * 0.2 * k, 0.2, f.z + Math.cos(a) * 0.2 * k), q4.setFromEuler(e3), v.set(k, k, k));
          petals.setMatrixAt(n, m4);
          petals.setColorAt(n++, PETAL[p % 2]);
        }
      });
      petals.count = n;
      hearts.count = s.blooms.length;
      petals.instanceMatrix.needsUpdate = hearts.instanceMatrix.needsUpdate = true;
      if (petals.instanceColor) petals.instanceColor.needsUpdate = true;
      if (bloomAt.size > 8) for (const key of [...bloomAt.keys()].slice(0, 4)) bloomAt.delete(key);

      dots.visible = land1.visible = !!aim && aim.power > 0.12;
      if (aim && dots.visible) {
        const r = reach(s, aim.angle, aim.power);
        const c = r.safe ? white : red;
        const n = 14;
        for (let i = 0; i < n; i++) {
          const f = (i + 1) / (n + 1);
          const k = 0.7 + f * 0.6;
          dots.setMatrixAt(i, m4.makeScale(k, 1, k).setPosition(u.x + (r.x - u.x) * f, 0.1, u.z + (r.z - u.z) * f));
        }
        dots.instanceMatrix.needsUpdate = true;
        (dots.material as THREE.MeshBasicMaterial).color.copy(c);
        (land1.material as THREE.MeshBasicMaterial).color.copy(r.safe ? gold : red);
        land1.position.set(r.x, 0.1, r.z);
        land1.scale.setScalar(1 + Math.sin(t * 9) * 0.08);
      }
      fx.update(dt);
      renderer.render(scene, camera);
    },
    screen(x, y, z) {
      v.set(x, y, z).project(camera);
      return { x: ((v.x + 1) / 2) * W, y: ((1 - v.y) / 2) * H };
    },
    cost: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }),
    // the ground is seen at a slant, so screen-down covers more ground than screen-across
    dir: (dx, dy) => Math.atan2(dx, dy / Math.sin(TILT)),
  };
}

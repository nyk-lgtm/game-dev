import * as THREE from 'three';
import type { Element, Genome, Tile } from '../core/types';
import type { CreatureRig, EggRig, GlowKind, RigState, WorldView } from './api';
import { buildCreature, buildEgg } from './creature';
import { SHAPE, createBursts } from './fx-burst';
import { Geo } from './world-geo';
import { TILE_IN, TILE_R, frameCamera, hexToWorld, inHex, seeded, type Frame } from './world-layout';
import {
  ambientMaterial,
  birdMaterial,
  cloudMaterial,
  ghostMaterial,
  glowMaterial,
  islandMaterial,
  seaMaterial,
  skyMaterial,
  waterMaterial,
  worldUniforms,
} from './world-mats';
import { AmbientList, POOL_Y, SLAB, WaterGeo, buildIslets, buildNursery, buildTile, sideNeighbour } from './world-tiles';

const TILT = (40 * Math.PI) / 180;
const FOV = 30;
const SEA_Y = -22;
/** world size of a 1-unit creature rig */
export const CREATURE_SCALE = 1.15;
const HOLD_LIFT = 0.75;
const WANDER_R = 0.34;
const MAX_TILES = 64;

const BIOMES = ['tide', 'ember', 'moss', 'frost', 'spark', 'plain'];
const EL_HEX: Record<Element, number> = { tide: 0x4fd8ec, ember: 0xff7a3c, moss: 0x7ee05a, frost: 0xc8f2ff, spark: 0xffd84a };
const GLOW_HEX: Record<GlowKind, number> = { good: 0x5dff7e, bad: 0xff3b4e, plain: 0xffffff, buy: 0xffc23a };
const BIOME_TINT: Record<string, number> = { tide: 0x5fd0e0, ember: 0xff8040, moss: 0x6cd060, frost: 0xd8f0ff, spark: 0xb98aff, plain: 0xb6dc78 };
const GLOW_KINDS: GlowKind[] = ['good', 'bad', 'plain', 'buy'];

const enum Mode {
  Wander,
  Travel,
  Held,
  Fall,
  Leave,
}

interface Crit {
  id: number;
  genome: Genome;
  rig: CreatureRig;
  holder: THREE.Group;
  tile: number;
  x: number;
  y: number;
  z: number;
  vy: number;
  tx: number;
  tz: number;
  pause: number;
  look: number;
  facing: number;
  speed: number;
  hop: number;
  mode: Mode;
  pokeAt: number;
  squashAt: number;
  leaveAt: number;
  stamp: number;
  state: RigState;
}

interface EggSlot {
  id: number;
  rig: EggRig;
  holder: THREE.Group;
  crack: number;
  slot: number;
  stamp: number;
}

const easeOutBack = (x: number) => {
  const c1 = 1.5;
  return 1 + (c1 + 1) * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};

export function createWorld(canvas: HTMLCanvasElement): WorldView {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const U = worldUniforms();
  const scene = new THREE.Scene();
  scene.background = U.uHaze.value.clone();
  scene.fog = new THREE.Fog(U.uHaze.value.getHex(), 40, 160);
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 500);

  // golden-hour key from the right, cool sky fill and a warm bounce
  const hemi = new THREE.HemisphereLight(0xb4bfff, 0xffb48a, 1.25);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffd0a0, 2.6);
  const sunDir = new THREE.Vector3(0.72, 0.62, 0.32).normalize();
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.025;
  sun.shadow.radius = 3;
  scene.add(sun, sun.target);

  const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 24, 12), skyMaterial(U));
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  scene.add(sky);

  const seaMat = seaMaterial(U);
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), seaMat);
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = SEA_Y;
  scene.add(sea);

  const islandMat = islandMaterial(U);

  // distant islets share the island material
  const isletGeo = new Geo();
  buildIslets(isletGeo);
  const islets = new THREE.Mesh(isletGeo.build(), islandMat);
  scene.add(islets);

  const cloudMat = cloudMaterial(U);
  const clouds = new THREE.Mesh(buildClouds(), cloudMat);
  clouds.frustumCulled = false;
  clouds.renderOrder = 1;
  scene.add(clouds);

  const birdMat = birdMaterial(U);
  const birds = new THREE.Mesh(buildBirds(7), birdMat);
  birds.frustumCulled = false;
  scene.add(birds);

  // the island itself
  const island = new THREE.Group();
  scene.add(island);
  const staticMesh = new THREE.Mesh(new THREE.BufferGeometry(), islandMat);
  // only creatures and eggs cast: the island's own shadows land on nothing that reads at phone size
  staticMesh.receiveShadow = true;
  island.add(staticMesh);
  const waterMat = waterMaterial(U);
  const water = new THREE.Mesh(new THREE.BufferGeometry(), waterMat);
  water.renderOrder = 2;
  island.add(water);
  const ambMat = ambientMaterial(U);
  const ambient = new THREE.Points(new THREE.BufferGeometry(), ambMat);
  ambient.frustumCulled = false;
  ambient.renderOrder = 6;
  island.add(ambient);

  const ghostGeo = hexPrismGhost();
  const gTint = new THREE.InstancedBufferAttribute(new Float32Array(MAX_TILES * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const gMode = new THREE.InstancedBufferAttribute(new Float32Array(MAX_TILES * 2), 2).setUsage(THREE.DynamicDrawUsage);
  ghostGeo.setAttribute('aTint', gTint);
  ghostGeo.setAttribute('aMode', gMode);
  const ghosts = new THREE.InstancedMesh(ghostGeo, ghostMaterial(U), MAX_TILES);
  ghosts.count = 0;
  ghosts.frustumCulled = false;
  ghosts.renderOrder = 3;
  island.add(ghosts);

  const glowGeo = hexGlowGeo();
  const glC = new THREE.InstancedBufferAttribute(new Float32Array(MAX_TILES * 4), 4).setUsage(THREE.DynamicDrawUsage);
  glowGeo.setAttribute('aGlowC', glC);
  const glowMat = glowMaterial(U);
  glowMat.side = THREE.DoubleSide;
  const glows = new THREE.InstancedMesh(glowGeo, glowMat, MAX_TILES);
  glows.count = 0;
  glows.frustumCulled = false;
  glows.renderOrder = 4;
  island.add(glows);

  const critLayer = new THREE.Group();
  island.add(critLayer);

  const nursery = new THREE.Group();
  const nurseryMesh = new THREE.Mesh(new THREE.BufferGeometry(), islandMat);
  nurseryMesh.receiveShadow = true;
  nursery.add(nurseryMesh);
  island.add(nursery);
  let nests: [number, number, number][] = [];
  let nestCount = -1;

  const fx = createBursts(U);
  scene.add(fx.points, fx.rings);

  // ---------------------------------------------------------------- state
  let W = 390,
    H = 844,
    DPR = 1;
  let tiles: Tile[] = [];
  let shownSet = new Set<number>();
  const owned = new Uint8Array(MAX_TILES);
  const glowOf = new Int8Array(MAX_TILES).fill(-1);
  const nextGlow = new Int8Array(MAX_TILES);
  const ghostSlot = new Int16Array(MAX_TILES).fill(-1);
  const ghostAppear = new Float32Array(MAX_TILES);
  let ghostIdx: number[] = [];
  let tilesSig = -1;
  let shownSig = -1;
  let frameSig = '';
  let padTop = 110,
    padBottom = 190;
  const goal: Frame = { u: 0, v: 0, w: 30 };
  const cur: Frame = { u: 0, v: 0, w: 30 };
  let framed = false;
  const nurseryGoal = new THREE.Vector3();
  let nurseryPlaced = false;
  let now = 0;
  const islandCenter = new THREE.Vector3();
  let islandRadius = 3;

  const rising = new Map<number, { start: number; group: THREE.Group; geos: THREE.BufferGeometry[] }>();
  const crits = new Map<number, Crit>();
  const eggs = new Map<number, EggSlot>();
  /** where eggs were when they vanished, so hatchlings start there */
  const goneEggs = new Map<number, { x: number; y: number; z: number; t: number }>();
  let stamp = 0;
  let eggStamp = 0;
  let heldId: number | null = null;
  const holdPt = new THREE.Vector3();

  // scratch
  const v3 = new THREE.Vector3();
  const v3b = new THREE.Vector3();
  const ndc = new THREE.Vector2();
  const ray = new THREE.Raycaster();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const col = new THREE.Color();
  const col2 = new THREE.Color();
  const m4 = new THREE.Matrix4();
  const target = new THREE.Vector3();

  const tileKey = new Map<string, number>();

  const center = (i: number) => hexToWorld(tiles[i].q, tiles[i].r);
  const tcx = new Float32Array(MAX_TILES);
  const tcz = new Float32Array(MAX_TILES);
  const groundAt = (i: number, x: number, z: number) => {
    if (i < 0 || !tiles[i]) return 0;
    if (tiles[i].biome !== 'tide') return 0.01;
    return Math.hypot(x - tcx[i], z - tcz[i]) < 0.5 ? POOL_Y - 0.03 : 0.01;
  };

  // ---------------------------------------------------------------- building

  function infoFor(i: number) {
    const t = tiles[i];
    const nb: boolean[] = [];
    for (let k = 0; k < 6; k++) {
      const j = sideNeighbour(t, k, tileKey);
      nb.push(j !== undefined && (owned[j] === 1 || rising.has(j)));
    }
    return { tile: t, idx: i, nbOwned: nb };
  }

  function setGeo(mesh: THREE.Mesh | THREE.Points, g: THREE.BufferGeometry) {
    mesh.geometry.dispose();
    mesh.geometry = g;
  }

  function waterGeo(w: WaterGeo): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(w.pos, 3));
    g.setAttribute('aWater', new THREE.Float32BufferAttribute(w.w, 3));
    g.computeBoundingSphere();
    return g;
  }

  function rebuildStatic() {
    const g = new Geo();
    const wat = new WaterGeo();
    const amb = new AmbientList();
    for (let i = 0; i < tiles.length; i++) if (owned[i] && !rising.has(i)) buildTile(g, wat, amb, infoFor(i));
    // a few fireflies drifting round the rim
    for (let i = 0; i < tiles.length; i++) {
      if (!owned[i] || (i * 7) % 3) continue;
      const c = center(i);
      amb.add([c.x + Math.sin(i * 2.1) * 0.9, 0.5 + (i % 3) * 0.2, c.z + Math.cos(i * 1.7) * 0.9], [1, 0.85, 0.45], 2, (i * 0.137) % 1, 0.26, 0.8);
    }
    setGeo(staticMesh, g.build());
    setGeo(water, waterGeo(wat));
    const ag = new THREE.BufferGeometry();
    ag.setAttribute('position', new THREE.Float32BufferAttribute(amb.pos, 3));
    ag.setAttribute('color', new THREE.Float32BufferAttribute(amb.col, 3));
    ag.setAttribute('aData', new THREE.Float32BufferAttribute(amb.data, 4));
    setGeo(ambient, ag);
  }

  function rebuildNursery(n: number) {
    const k = Math.max(2, n);
    if (k === nestCount) return;
    nestCount = k;
    const g = new Geo();
    nests = buildNursery(g, k);
    setGeo(nurseryMesh, g.build());
  }

  function startRise(i: number) {
    if (rising.has(i) || !tiles[i]) return;
    const g = new Geo();
    const wat = new WaterGeo();
    const amb = new AmbientList();
    const wasOwned = owned[i];
    owned[i] = 1;
    buildTile(g, wat, amb, infoFor(i));
    owned[i] = wasOwned;
    const group = new THREE.Group();
    const geos = [g.build(), waterGeo(wat)];
    const m = new THREE.Mesh(geos[0], islandMat);
    m.receiveShadow = true;
    const w = new THREE.Mesh(geos[1], waterMat);
    w.renderOrder = 2;
    group.add(m, w);
    group.position.y = -4;
    island.add(group);
    rising.set(i, { start: now, group, geos });
    if (owned[i]) rebuildStatic();
  }

  function updateGhosts() {
    ghostIdx = [];
    ghostSlot.fill(-1);
    for (const i of shownSet) if (!owned[i] && !rising.has(i)) ghostIdx.push(i);
    ghostIdx.sort((a, b) => a - b);
    ghostIdx.forEach((i, s) => {
      ghostSlot[i] = s;
      const c = center(i);
      m4.makeTranslation(c.x, 0, c.z);
      ghosts.setMatrixAt(s, m4);
      col.setHex(BIOME_TINT[tiles[i].biome] ?? 0xffffff);
      gTint.setXYZ(s, col.r, col.g, col.b);
    });
    ghosts.count = ghostIdx.length;
    ghosts.instanceMatrix.needsUpdate = true;
    gTint.needsUpdate = true;
    applyGlows();
  }

  function applyGlows() {
    let n = 0;
    for (let i = 0; i < tiles.length && i < MAX_TILES; i++) {
      const k = glowOf[i];
      const s = ghostSlot[i];
      if (s >= 0) gMode.setXY(s, k === 3 ? 1 : 0, ghostAppear[i]);
      if (k < 0) continue;
      const c = center(i);
      m4.makeTranslation(c.x, owned[i] ? 0.055 : 0.02, c.z);
      glows.setMatrixAt(n, m4);
      col.setHex(GLOW_HEX[GLOW_KINDS[k]]);
      glC.setXYZW(n, col.r, col.g, col.b, k === 3 ? 0.16 : 1);
      n++;
    }
    glows.count = n;
    glows.instanceMatrix.needsUpdate = true;
    glC.needsUpdate = true;
    gMode.needsUpdate = true;
  }

  function reframe() {
    const pts: number[] = [];
    let minX = Infinity,
      maxX = -Infinity,
      maxZ = -Infinity,
      minZ = Infinity;
    const shownList = shownSet.size ? [...shownSet] : tiles.map((_, i) => i).filter((i) => owned[i]);
    for (const i of shownList) {
      const c = center(i);
      minX = Math.min(minX, c.x);
      maxX = Math.max(maxX, c.x);
      minZ = Math.min(minZ, c.z);
      maxZ = Math.max(maxZ, c.z);
      // ghosts may be clipped a little at the edges; owned tiles never
      const rr = owned[i] ? TILE_R : 0.5;
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3;
        const x = c.x + Math.cos(a) * rr, z = c.z + Math.sin(a) * rr;
        pts.push(x, 0, z, x, -SLAB, z);
      }
      // room for a creature standing on the back row
      pts.push(c.x, 1.25, c.z - 0.2);
    }
    if (!shownList.length) pts.push(0, 0, 0);
    // never zoom closer than a seven-hex cluster
    const mx = Number.isFinite(minX) ? (minX + maxX) / 2 : 0,
      mz = Number.isFinite(minZ) ? (minZ + maxZ) / 2 : 0;
    pts.push(mx - 3.3, 0, mz, mx + 3.3, 0, mz, mx, 0, mz - 2.4, mx, 0, mz + 2.4);
    // the nursery floats just in front of the shown tiles
    const nx = Number.isFinite(minX) ? (minX + maxX) / 2 : 0;
    const nz = (Number.isFinite(maxZ) ? maxZ : 0) + TILE_IN + 0.8;
    nurseryGoal.set(nx, -0.6, nz);
    if (!nurseryPlaced) {
      nursery.position.copy(nurseryGoal);
      nurseryPlaced = true;
    }
    const nw = Math.max(2, nestCount) * 0.33 + 0.4;
    pts.push(nx - nw, -0.6, nz + 0.6, nx + nw, -0.6, nz + 0.6, nx, -0.6 + 0.8, nz, nx, -1.6, nz);
    // a glimpse of the underbelly
    pts.push(nx, -2.2, (minZ + maxZ) / 2);
    const f = frameCamera(pts, { tilt: TILT, fov: FOV, w: W, h: H, top: padTop, bottom: padBottom, side: 8 });
    goal.u = f.u;
    goal.v = f.v;
    goal.w = f.w;
    if (!framed) {
      cur.u = f.u;
      cur.v = f.v;
      cur.w = f.w;
      framed = true;
    }
    islandCenter.set((minX + maxX) / 2 || 0, 0, (minZ + maxZ) / 2 || 0);
    islandRadius = Math.max(2, (maxX - minX) / 2 + 1.5, (maxZ - minZ) / 2 + 1.5);
    seaMat.uniforms.uCenter.value.copy(islandCenter);
    cloudMat.uniforms.uCenter.value.copy(islandCenter);
    birdMat.uniforms.uCenter.value.copy(islandCenter);
    // a tight shadow frustum around the island
    const r = islandRadius + 1.2;
    sun.target.position.copy(islandCenter);
    sun.position.copy(islandCenter).addScaledVector(sunDir, 30);
    const sc = sun.shadow.camera;
    sc.left = -r;
    sc.right = r;
    sc.top = r;
    sc.bottom = -r;
    sc.near = 20;
    sc.far = 42;
    sc.updateProjectionMatrix();
  }

  function tileHash(list: Tile[]): number {
    let h = list.length;
    for (const t of list) h = (Math.imul(h, 31) + t.q * 7 + t.r * 131 + BIOMES.indexOf(t.biome) * 17 + (t.owned ? 1009 : 0)) | 0;
    return h;
  }

  // ---------------------------------------------------------------- creatures

  function pickTarget(c: Crit) {
    const ce = center(c.tile);
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * WANDER_R;
    c.tx = ce.x + Math.cos(a) * r;
    c.tz = ce.z + Math.sin(a) * r;
  }

  function spawn(id: number, genome: Genome, tile: number): Crit {
    const rig = buildCreature(genome);
    const holder = new THREE.Group();
    holder.add(rig.root);
    rig.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = true;
    });
    holder.scale.setScalar(CREATURE_SCALE);
    critLayer.add(holder);
    const ce = tiles[tile] ? center(tile) : { x: 0, z: 0 };
    const c: Crit = {
      id,
      genome,
      rig,
      holder,
      tile,
      x: ce.x,
      y: 0,
      z: ce.z,
      vy: 0,
      tx: ce.x,
      tz: ce.z,
      pause: Math.random() * 2,
      look: 0,
      facing: Math.random() < 0.5 ? -0.5 : 0.5,
      speed: 0,
      hop: 0,
      mode: Mode.Wander,
      pokeAt: -1,
      squashAt: -10,
      leaveAt: 0,
      stamp,
      state: { walk: 0, held: false, sleepy: false, facing: 0 },
    };
    // the page may add the hatchling before or after it drops the egg
    const live = eggs.get(id);
    if (live) {
      live.holder.getWorldPosition(v3);
      goneEggs.set(id, { x: v3.x, y: v3.y, z: v3.z, t: now });
    }
    const egg = goneEggs.get(id);
    if (egg && now - egg.t < 10) {
      // hatchlings hop over from the nursery
      c.x = egg.x;
      c.y = egg.y;
      c.z = egg.z;
      c.mode = Mode.Travel;
      c.squashAt = now;
    } else {
      const a = Math.random() * Math.PI * 2;
      c.x += Math.cos(a) * 0.15;
      c.z += Math.sin(a) * 0.15;
      c.y = groundAt(tile, c.x, c.z);
    }
    c.state.facing = c.facing;
    pickTarget(c);
    holder.position.set(c.x, c.y, c.z);
    crits.set(id, c);
    return c;
  }

  function stepCrit(c: Crit, t: number, dt: number) {
    let walk = 0;
    let face = c.facing;
    const has = c.tile >= 0 && c.tile < tiles.length;
    const cex = has ? tcx[c.tile] : c.x,
      cez = has ? tcz[c.tile] : c.z;
    let tilt = 0;
    switch (c.mode) {
      case Mode.Held: {
        const k = 1 - Math.exp(-dt * 22);
        const px = c.x;
        c.x += (holdPt.x - c.x) * k;
        c.z += (holdPt.z - c.z) * k;
        c.y += (holdPt.y + Math.sin(t * 5) * 0.04 - c.y) * k;
        const vx = dt > 0 ? (c.x - px) / dt : 0;
        tilt = Math.max(-0.5, Math.min(0.5, -vx * 0.06));
        face = Math.max(-1, Math.min(1, vx * 0.3));
        break;
      }
      case Mode.Fall: {
        c.vy -= 22 * dt;
        c.y += c.vy * dt;
        const tileHere = inHex(c.x, c.z, cex, cez, TILE_R) ? c.tile : -1;
        const gy = groundAt(tileHere, c.x, c.z);
        if (c.y <= gy) {
          c.y = gy;
          c.vy = 0;
          c.squashAt = t;
          if (inHex(c.x, c.z, cex, cez, TILE_R * 0.8)) {
            c.mode = Mode.Wander;
            c.pause = 0.6;
          } else c.mode = Mode.Travel;
        }
        break;
      }
      case Mode.Travel: {
        const dx = cex - c.x,
          dz = cez - c.z;
        const d = Math.hypot(dx, dz);
        const sp = 2.3;
        if (d < 0.25) {
          c.mode = Mode.Wander;
          c.pause = 0.4;
          c.hop = 0;
          c.y = groundAt(c.tile, c.x, c.z);
          c.squashAt = t;
          pickTarget(c);
          break;
        }
        const step = Math.min(d, sp * dt);
        c.x += (dx / d) * step;
        c.z += (dz / d) * step;
        c.hop += step / 0.42;
        const base = groundAt(inHex(c.x, c.z, cex, cez, TILE_R) ? c.tile : -1, c.x, c.z);
        // a hatchling starts below the island top; climb while hopping
        const floor = c.y < base - 0.05 ? c.y + (base - c.y) * Math.min(1, dt * 3) : base;
        c.y = floor + Math.abs(Math.sin(c.hop * Math.PI)) * 0.28;
        walk = 1;
        face = Math.abs(dx) / d > 0.2 ? Math.sign(dx) : face * 0.9;
        break;
      }
      case Mode.Wander: {
        if (!inHex(c.x, c.z, cex, cez, TILE_R * 0.85)) {
          c.mode = Mode.Travel;
          break;
        }
        if (c.pause > 0) {
          c.pause -= dt;
          c.speed = Math.max(0, c.speed - dt * 3);
          if (c.look > 0) {
            c.look -= dt;
            face = 0;
          }
          if (c.pause <= 0) {
            pickTarget(c);
            c.look = 0;
          }
        } else {
          const dx = c.tx - c.x,
            dz = c.tz - c.z;
          const d = Math.hypot(dx, dz);
          if (d < 0.03) {
            c.pause = 1.2 + Math.random() * 3.5;
            if (Math.random() < 0.4) c.look = Math.min(c.pause, 1 + Math.random() * 1.5);
          } else {
            c.speed = Math.min(1, c.speed + dt * 2.5);
            const step = Math.min(d, 0.42 * c.speed * dt);
            c.x += (dx / d) * step;
            c.z += (dz / d) * step;
            face = Math.abs(dx) / d > 0.25 ? Math.sign(dx) * Math.min(1, Math.abs(dx) / d + 0.3) : c.facing;
          }
        }
        walk = c.speed * 0.6;
        c.y += (groundAt(c.tile, c.x, c.z) - c.y) * Math.min(1, dt * 8);
        break;
      }
      case Mode.Leave: {
        const f = Math.max(0, 1 - (t - c.leaveAt) / 0.3);
        c.holder.scale.setScalar(CREATURE_SCALE * f);
        break;
      }
    }
    c.facing += (face - c.facing) * Math.min(1, dt * 7);
    c.holder.position.set(c.x, c.y, c.z);
    c.holder.rotation.z = c.holder.rotation.z + (tilt - c.holder.rotation.z) * Math.min(1, dt * 10);
    if (c.mode !== Mode.Leave) {
      // squash on landing
      const s = t - c.squashAt;
      const sq = s < 0.6 ? Math.exp(-s * 9) * Math.cos(s * 22) * 0.2 : 0;
      c.holder.scale.set(CREATURE_SCALE * (1 + sq), CREATURE_SCALE * (1 - sq), CREATURE_SCALE * (1 + sq));
    }
    const st = c.state;
    st.walk = walk;
    st.held = c.mode === Mode.Held;
    st.facing = c.facing;
    st.poke = c.pokeAt >= 0 ? t - c.pokeAt : undefined;
    c.rig.update(t, dt, st);
  }

  function dropCrit(c: Crit) {
    if (c.mode !== Mode.Held) return;
    c.mode = Mode.Fall;
    c.vy = 0.5;
  }

  // ---------------------------------------------------------------- eggs

  function placeEggs(dt: number, t: number) {
    const k = 1 - Math.exp(-dt * 6);
    for (const e of eggs.values()) {
      const n = nests[e.slot];
      if (!n) {
        e.holder.visible = false;
        continue;
      }
      e.holder.visible = true;
      e.holder.position.x += (n[0] - e.holder.position.x) * k;
      e.holder.position.y = n[1];
      e.holder.position.z += (n[2] - e.holder.position.z) * k;
      e.rig.update(t, dt, e.crack);
    }
  }

  function worldOf(at: { tile?: number; id?: number }, out: THREE.Vector3): boolean {
    if (at.id !== undefined) {
      const c = crits.get(at.id);
      if (c && c.mode !== Mode.Leave) {
        out.set(c.x, c.y + c.rig.height * CREATURE_SCALE * 0.5, c.z);
        return true;
      }
      const e = eggs.get(at.id);
      if (e) {
        e.holder.getWorldPosition(out);
        out.y += 0.35;
        return true;
      }
      const g = goneEggs.get(at.id);
      if (g) {
        out.set(g.x, g.y + 0.35, g.z);
        return true;
      }
    }
    if (at.tile !== undefined && tiles[at.tile]) {
      const c = center(at.tile);
      out.set(c.x, 0.05, c.z);
      return true;
    }
    return false;
  }

  function toScreen(p: THREE.Vector3): { x: number; y: number } {
    v3b.copy(p).project(camera);
    return { x: ((v3b.x + 1) / 2) * W, y: ((1 - v3b.y) / 2) * H };
  }

  function groundUnder(x: number, y: number, out: THREE.Vector3, level: number): boolean {
    ndc.set((x / W) * 2 - 1, 1 - (y / H) * 2);
    ray.setFromCamera(ndc, camera);
    plane.constant = -level;
    return ray.ray.intersectPlane(plane, out) !== null;
  }

  // ---------------------------------------------------------------- view

  const view: WorldView = {
    resize(w, h, dpr) {
      W = Math.max(1, w);
      H = Math.max(1, h);
      DPR = Math.min(2, dpr || 1);
      renderer.setPixelRatio(DPR);
      renderer.setSize(W, H, false);
      camera.aspect = W / H;
      camera.updateProjectionMatrix();
      if (tiles.length) reframe();
    },

    setTiles(list, shown, top, bottom) {
      const th = tileHash(list);
      let sh = shown.length;
      for (const i of shown) sh = (Math.imul(sh, 33) + i) | 0;
      const fsig = `${top},${bottom},${W},${H}`;
      tiles = list;
      if (th === tilesSig && sh === shownSig && fsig === frameSig) return;
      const structural = th !== tilesSig;
      list.forEach((t, i) => {
        if (i >= MAX_TILES) return;
        const c = hexToWorld(t.q, t.r);
        tcx[i] = c.x;
        tcz[i] = c.z;
      });
      tilesSig = th;
      shownSig = sh;
      frameSig = fsig;
      padTop = top;
      padBottom = bottom;
      tileKey.clear();
      list.forEach((t, i) => tileKey.set(`${t.q},${t.r}`, i));
      const prevShown = shownSet;
      shownSet = new Set(shown);
      for (const i of shownSet) if (!prevShown.has(i)) ghostAppear[i] = prevShown.size ? 0 : 1;
      if (structural) {
        for (let i = 0; i < MAX_TILES; i++) owned[i] = list[i]?.owned ? 1 : 0;
        rebuildStatic();
      }
      updateGhosts();
      reframe();
    },

    setCreatures(list) {
      stamp++;
      for (const e of list) {
        let c = crits.get(e.id);
        if (!c || c.mode === Mode.Leave) {
          if (c) disposeCrit(c);
          c = spawn(e.id, e.genome, e.tile);
        }
        c.stamp = stamp;
        if (c.tile !== e.tile) {
          c.tile = e.tile;
          if (c.mode === Mode.Wander) c.mode = Mode.Travel;
          pickTarget(c);
        }
      }
      for (const c of crits.values())
        if (c.stamp !== stamp && c.mode !== Mode.Leave) {
          c.mode = Mode.Leave;
          c.leaveAt = now;
          if (heldId === c.id) heldId = null;
        }
    },

    setEggs(list) {
      eggStamp++;
      rebuildNursery(list.length);
      list.forEach((e, slot) => {
        let s = eggs.get(e.id);
        if (!s) {
          const rig = buildEgg(e.genome);
          const holder = new THREE.Group();
          holder.add(rig.root);
          holder.scale.setScalar(0.62);
          rig.root.traverse((o) => {
            if ((o as THREE.Mesh).isMesh) o.castShadow = true;
          });
          const n = nests[slot];
          if (n) holder.position.set(n[0], n[1], n[2]);
          nursery.add(holder);
          s = { id: e.id, rig, holder, crack: e.crack, slot, stamp: eggStamp };
          eggs.set(e.id, s);
        }
        s.slot = slot;
        s.crack = e.crack;
        s.stamp = eggStamp;
      });
      for (const [id, s] of eggs) {
        if (s.stamp === eggStamp) continue;
        s.holder.getWorldPosition(v3);
        goneEggs.set(id, { x: v3.x, y: v3.y, z: v3.z, t: now });
        nursery.remove(s.holder);
        s.rig.dispose();
        eggs.delete(id);
      }
    },

    setGlows(list) {
      nextGlow.fill(-1);
      for (const g of list) if (g.tile >= 0 && g.tile < MAX_TILES) nextGlow[g.tile] = GLOW_KINDS.indexOf(g.kind);
      let changed = false;
      for (let i = 0; i < MAX_TILES; i++)
        if (glowOf[i] !== nextGlow[i]) {
          glowOf[i] = nextGlow[i];
          changed = true;
        }
      if (changed) applyGlows();
    },

    hold(id, x, y) {
      if (id === null) {
        if (heldId !== null) {
          const c = crits.get(heldId);
          if (c) dropCrit(c);
        }
        heldId = null;
        fx.marker(null);
        return;
      }
      const c = crits.get(id);
      if (!c) return;
      if (heldId !== id) {
        if (heldId !== null) {
          const o = crits.get(heldId);
          if (o) dropCrit(o);
        }
        heldId = id;
        c.mode = Mode.Held;
        c.squashAt = now;
      }
      if (groundUnder(x, y, v3, 0)) {
        holdPt.set(v3.x, HOLD_LIFT, v3.z);
        col2.setHex(EL_HEX[c.genome.element]);
        v3.y = 0.06;
        fx.marker(v3, col2);
      }
    },

    poke(id) {
      const c = crits.get(id);
      if (!c) return;
      c.pokeAt = now;
      if (c.mode === Mode.Wander) {
        c.pause = Math.max(c.pause, 1.2);
        c.look = 1.2;
        c.squashAt = now;
      }
    },

    burst(kind, at, element) {
      if (kind === 'buy' && at.tile !== undefined) startRise(at.tile);
      if (!worldOf(at, target)) return;
      const el = element ?? (at.id !== undefined ? crits.get(at.id)?.genome.element : undefined);
      const ec = new THREE.Color(el ? EL_HEX[el] : 0xffffff);
      const white = new THREE.Color(0xffffff);
      const gold = new THREE.Color(0xffcf4a);
      const ground = v3.set(target.x, 0.06, target.z);
      if (at.id !== undefined) {
        const c = crits.get(at.id);
        if (c) ground.y = c.y + 0.04;
      }
      switch (kind) {
        case 'hatch':
          fx.emit(target, { n: 16, shape: SHAPE.confetti, colors: [new THREE.Color(0xfff4dc), ec, new THREE.Color(0xffe0b0)], speed: [1.2, 2.6], up: 1.2, grav: 5, life: [0.7, 1.2], size: [0.12, 0.2] });
          fx.emit(target, { n: 14, shape: SHAPE.sparkle, colors: [white, ec, gold], speed: [1, 2.2], up: 0.6, grav: 0.5, life: [0.6, 1.1], size: [0.25, 0.42] });
          fx.emit(target, { n: 6, shape: SHAPE.dot, colors: [ec], speed: [0.2, 0.5], grav: -0.3, life: [0.6, 0.9], size: [0.7, 1.1] });
          fx.ring(ground, ec, 2.2, 0.7);
          fx.ring(ground, white, 1.4, 0.5, 0.12);
          break;
        case 'place':
          fx.emit(ground, { n: 10, shape: SHAPE.dot, colors: [new THREE.Color(0xfff0dc)], speed: [0.8, 1.4], flat: 1, grav: -0.2, drag: 4, life: [0.4, 0.7], size: [0.3, 0.5] });
          fx.emit(target, { n: 8, shape: SHAPE.sparkle, colors: [ec, white], speed: [0.6, 1.4], up: 0.8, grav: 0.6, life: [0.5, 0.9], size: [0.22, 0.34] });
          fx.ring(ground, ec, 1.9, 0.55);
          break;
        case 'buy': {
          const leaves = [new THREE.Color(0x8ed86a), new THREE.Color(0xffa3c8), new THREE.Color(0xfff27a), new THREE.Color(0x6cc0ff)];
          fx.emit(v3b.set(target.x, 0.3, target.z), { n: 22, shape: SHAPE.sparkle, colors: [gold, white], spread: 0.7, speed: [0.3, 1], up: 1.8, grav: 0.8, life: [0.8, 1.4], size: [0.25, 0.4] });
          fx.emit(v3b.set(target.x, 0.6, target.z), { n: 18, shape: SHAPE.petal, colors: leaves, spread: 0.4, speed: [1.2, 2.4], up: 1.6, grav: 2.2, drag: 2.2, life: [1.1, 1.8], size: [0.14, 0.2] });
          fx.ring(ground, gold, 2.6, 0.8, 0.25);
          fx.ring(ground, white, 1.8, 0.6, 0.45);
          break;
        }
        case 'splice': {
          const pink = new THREE.Color(0xff7ae0);
          const cyan = new THREE.Color(0x7af0ff);
          fx.emit(target, { n: 28, shape: SHAPE.sparkle, colors: [pink, cyan, ec, white], spread: 0.45, speed: [0.2, 0.6], swirl: 3.2, up: 1.4, grav: -0.2, drag: 1.2, life: [0.9, 1.5], size: [0.22, 0.38] });
          fx.emit(target, { n: 8, shape: SHAPE.dot, colors: [pink, cyan], speed: [0.3, 0.8], grav: -0.4, life: [0.7, 1.1], size: [0.7, 1.0] });
          fx.ring(ground, pink, 2.4, 0.8);
          fx.ring(ground, cyan, 1.6, 0.7, 0.15);
          break;
        }
        case 'star':
          fx.emit(target, { n: 9, shape: SHAPE.star, colors: [gold, new THREE.Color(0xfff2a0)], speed: [1.4, 2.4], up: 2.2, grav: 4, drag: 1.4, life: [0.9, 1.3], size: [0.3, 0.42] });
          fx.emit(target, { n: 12, shape: SHAPE.sparkle, colors: [gold, white], speed: [0.8, 1.8], up: 0.8, grav: 0.4, life: [0.5, 1], size: [0.2, 0.32] });
          fx.ring(ground, gold, 2.0, 0.6);
          break;
      }
    },

    render(t, dt) {
      now = t;
      dt = Math.min(dt, 0.1);
      U.uTime.value = t;

      // camera: ease to the frame, with a slow idle drift around the focus
      const k = 1 - Math.exp(-dt * 2.6);
      cur.u += (goal.u - cur.u) * k;
      cur.v += (goal.v - cur.v) * k;
      cur.w += (goal.w - cur.w) * k;
      const st = Math.sin(TILT),
        ct = Math.cos(TILT);
      const cpy = cur.v * ct + cur.w * st,
        cpz = -cur.v * st + cur.w * ct;
      const fx0 = cur.u,
        fy = cur.v * Math.cos(TILT),
        fz = -cur.v * Math.sin(TILT);
      target.set(fx0, fy, fz);
      const yaw = Math.sin(t * 0.11) * 0.035;
      const dx = cur.u - fx0,
        dz = cpz - fz;
      camera.position.set(fx0 + dx * Math.cos(yaw) + dz * Math.sin(yaw), cpy + Math.sin(t * 0.17) * 0.12, fz - dx * Math.sin(yaw) + dz * Math.cos(yaw));
      camera.lookAt(target);
      camera.updateMatrixWorld();
      sky.position.copy(camera.position);
      const fog = scene.fog as THREE.Fog;
      fog.near = cur.w + 10;
      fog.far = cur.w + 110;
      U.uScale.value = (H * DPR * camera.projectionMatrix.elements[5]) / 2;

      // nursery eases to its spot and bobs
      const nk = 1 - Math.exp(-dt * 3);
      nursery.position.x += (nurseryGoal.x - nursery.position.x) * nk;
      nursery.position.z += (nurseryGoal.z - nursery.position.z) * nk;
      nursery.position.y = nurseryGoal.y + Math.sin(t * 0.9) * 0.05;
      nursery.rotation.z = Math.sin(t * 0.7) * 0.015;
      placeEggs(dt, t);

      for (const c of crits.values()) {
        stepCrit(c, t, dt);
        if (c.mode === Mode.Leave && t - c.leaveAt > 0.3) disposeCrit(c);
      }

      if (rising.size) {
        for (const [i, r] of rising) {
          const p = Math.min(1, (t - r.start) / 0.95);
          r.group.position.y = -4 * (1 - easeOutBack(p));
          if (p >= 1) {
            island.remove(r.group);
            for (const g of r.geos) g.dispose();
            rising.delete(i);
            rebuildStatic();
            updateGhosts();
          }
        }
      }

      let fading = false;
      for (const i of ghostIdx) {
        if (ghostAppear[i] < 1) {
          ghostAppear[i] = Math.min(1, ghostAppear[i] + dt * 2);
          fading = true;
        }
      }
      if (fading) applyGlows();

      if (goneEggs.size) for (const [id, g] of goneEggs) if (t - g.t > 12) goneEggs.delete(id);
      fx.update(dt);
      renderer.render(scene, camera);
    },

    pickTile(x, y) {
      for (const level of [0, -SLAB * 0.6]) {
        if (!groundUnder(x, y, v3, level)) continue;
        let best = -1;
        let bd = Infinity;
        for (let i = 0; i < tiles.length; i++) {
          if (!owned[i] && !shownSet.has(i)) continue;
          const c = center(i);
          const d = Math.hypot(v3.x - c.x, v3.z - c.z);
          if (d < bd) [best, bd] = [i, d];
        }
        if (best >= 0 && bd < TILE_IN * 1.02) return best;
      }
      return null;
    },

    pickCreature(x, y) {
      let best: number | null = null;
      let bd = Infinity;
      for (const c of crits.values()) {
        if (c.mode === Mode.Leave) continue;
        const h = c.rig.height * CREATURE_SCALE;
        const lo = toScreen(v3.set(c.x, c.y, c.z));
        const lx = lo.x,
          ly = lo.y;
        const hi = toScreen(v3.set(c.x, c.y + h, c.z));
        const mx = (lx + hi.x) / 2,
          my = (ly + hi.y) / 2;
        const half = Math.abs(ly - hi.y) / 2;
        const r = Math.max(30, half * 1.15);
        const d = Math.hypot(x - mx, (y - my) * 0.85);
        if (d < r && d - r * 0.3 < bd) [best, bd] = [c.id, d - r * 0.3];
      }
      return best;
    },

    screenOf(at) {
      if (at.id !== undefined) {
        const c = crits.get(at.id);
        if (c) return toScreen(v3.set(c.x, c.y + c.rig.height * CREATURE_SCALE + 0.15, c.z));
      }
      if (!worldOf(at, v3)) return null;
      return toScreen(v3);
    },

    dispose() {
      for (const c of [...crits.values()]) disposeCrit(c);
      for (const e of eggs.values()) e.rig.dispose();
      eggs.clear();
      for (const r of rising.values()) for (const g of r.geos) g.dispose();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else mat?.dispose();
      });
      fx.dispose();
      renderer.dispose();
    },
  };

  function disposeCrit(c: Crit) {
    critLayer.remove(c.holder);
    c.rig.dispose();
    crits.delete(c.id);
    if (heldId === c.id) heldId = null;
  }

  // a hook for the look-dev page and perf probes
  (view as WorldView & { debug?: unknown }).debug = { renderer, scene, camera };
  return view;
}

/** a ghost tile: a hex top (edge 0 centre → 1 rim) and fading sides */
function hexPrismGhost(): THREE.BufferGeometry {
  const pos: number[] = [];
  const gh: number[] = [];
  const r = TILE_R * 0.97;
  for (let k = 0; k < 6; k++) {
    const a0 = (k * Math.PI) / 3,
      a1 = ((k + 1) * Math.PI) / 3;
    const x0 = Math.cos(a0) * r,
      z0 = Math.sin(a0) * r,
      x1 = Math.cos(a1) * r,
      z1 = Math.sin(a1) * r;
    pos.push(0, 0, 0, x1, 0, z1, x0, 0, z0);
    gh.push(0, 0, 1, 0, 1, 0);
    pos.push(x0, 0, z0, x1, 0, z1, x1, -SLAB, z1, x0, 0, z0, x1, -SLAB, z1, x0, -SLAB, z0);
    for (let i = 0; i < 6; i++) gh.push(0, 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aGhost', new THREE.Float32BufferAttribute(gh, 2));
  return g;
}

/** a tile highlight: a floor hex (edge 0 → 1) and a curtain wall (height 0 → 1) */
function hexGlowGeo(): THREE.BufferGeometry {
  const pos: number[] = [];
  const part: number[] = [];
  const r = TILE_R * 0.96;
  const hgt = 0.55;
  for (let k = 0; k < 6; k++) {
    const a0 = (k * Math.PI) / 3,
      a1 = ((k + 1) * Math.PI) / 3;
    const x0 = Math.cos(a0) * r,
      z0 = Math.sin(a0) * r,
      x1 = Math.cos(a1) * r,
      z1 = Math.sin(a1) * r;
    pos.push(0, 0, 0, x1, 0, z1, x0, 0, z0);
    part.push(0, 0, 1, 0, 1, 0);
    pos.push(x0, 0, z0, x1, 0, z1, x1, hgt, z1, x0, 0, z0, x1, hgt, z1, x0, hgt, z0);
    part.push(0, 1, 0, 1, 1, 1, 0, 1, 1, 1, 1, 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 2));
  return g;
}

/** billboard cloud puffs: a few clusters under and around the island */
export function buildClouds(): THREE.BufferGeometry {
  const rnd = seeded(99);
  const pos: number[] = [];
  const ctr: number[] = [];
  const cl: number[] = [];
  const idx: number[] = [];
  const puffs: [number, number, number, number, number, number][] = [];
  for (let i = 0; i < 12; i++) {
    // clusters frame the island from the sides and drift beneath it
    const side = i % 2 ? 1 : -1;
    const below = i < 4;
    const x = below ? (rnd() - 0.5) * 30 : side * (9 + rnd() * 26);
    const y = below ? -10 - rnd() * 5 : -4 - rnd() * 7;
    const z = below ? -8 + rnd() * 14 : -36 + rnd() * 34;
    const s = below ? 2.4 + rnd() * 1.6 : 2.6 + rnd() * 3.2;
    const sp = 0.18 + rnd() * 0.25;
    const n = 2 + Math.floor(rnd() * 3);
    for (let k = 0; k < n; k++) puffs.push([x + (k - n / 2) * s * 0.9 + rnd() * s * 0.3, y + rnd() * s * 0.25, z + rnd() * 0.5, s * (0.6 + rnd() * 0.5), sp, 0.9 + rnd() * 0.15]);
  }
  // far ones first
  puffs.sort((a, b) => a[2] - b[2] || a[1] - b[1]);
  puffs.forEach(([x, y, z, s, sp, shade], i) => {
    const corners = [
      [-1, -0.6],
      [1, -0.6],
      [1, 1],
      [-1, 1],
    ];
    for (const [cx, cy] of corners) {
      pos.push(cx, cy, 0);
      ctr.push(x, y, z);
      cl.push(s, (i * 0.618) % 1, sp, shade);
    }
    const b = i * 4;
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aCenter', new THREE.Float32BufferAttribute(ctr, 3));
  g.setAttribute('aCloud', new THREE.Float32BufferAttribute(cl, 4));
  g.setIndex(idx);
  return g;
}

function buildBirds(n: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const bd: number[] = [];
  for (let i = 0; i < n; i++) {
    const s = i / n + 0.05;
    const w = 0.42;
    // body and two wings
    pos.push(0, 0, 0.18, -0.05, 0, -0.12, 0.05, 0, -0.12);
    bd.push(s, 0, 0, s, 0, 0, s, 0, 0);
    pos.push(0, 0, 0.06, -w, 0.02, -0.02, 0, 0, -0.08);
    bd.push(s, 0, 0, s, 1, 0, s, 0, 0);
    pos.push(0, 0, 0.06, 0, 0, -0.08, w, 0.02, -0.02);
    bd.push(s, 0, 0, s, 0, 0, s, 1, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aBird', new THREE.Float32BufferAttribute(bd, 3));
  return g;
}

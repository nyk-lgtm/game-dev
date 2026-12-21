import * as THREE from 'three';
import { Rng } from '../shared/rng';
import { rarityOf } from './core/genome';
import { ELEMENTS, FAMILIES, PART_SLOTS, RARITIES, TRAITS, type Family, type Genome, type Rarity } from './core/types';
import { RARITY_STYLE } from './render/palette';
import type { CreatureRig, EggRig, RigState } from './three/api';
import { buildCreature, buildEgg, createShowcase, eggPortrait, portrait } from './three/creature';
import { lathe, Builder } from './three/creature-geo';
import { applyLight, creatureMaterials, creatureUniforms, STUDIO } from './three/creature-mat';
import { makeRig } from './three/creature-rig';

const q = new URLSearchParams(location.search);
const seed = Number(q.get('seed') ?? 1) >>> 0;
const onlyFam = q.get('fam') as Family | null;
const root = document.getElementById('root')!;
const W = Math.min(innerWidth, 430);

function randomGenome(rng: Rng, family?: Family): Genome {
  const hue = rng.int(0, 359);
  const fam = family ?? rng.pick(FAMILIES);
  const nGenes = rng.int(1, 3);
  const traits = rng.shuffle([...TRAITS]).slice(0, nGenes);
  return {
    family: fam,
    element: rng.pick(ELEMENTS),
    parts: {
      head: rng.int(0, 5), body: rng.int(0, 5), limbs: rng.int(0, 5), tail: rng.int(0, 5), crest: rng.int(0, 5), pattern: rng.int(0, 5),
      hue, hue2: (hue + rng.int(90, 270)) % 360,
    },
    genes: traits.map((trait) => ({ trait, tier: 1 })),
    mutations: 0,
    marking: 0,
  };
}

/** genes and mutations that land on a rarity */
function withRarity(g: Genome, r: Rarity): Genome {
  const out: Genome = { ...g, parts: { ...g.parts }, genes: [] };
  const set = (tiers: number[], muts: number) => {
    out.genes = tiers.map((tier, i) => ({ trait: TRAITS[i], tier }));
    out.mutations = muts;
  };
  if (r === 'common') set([1], 0);
  else if (r === 'uncommon') set([2, 2], 0);
  else if (r === 'rare') set([2, 2, 3], 0);
  else if (r === 'epic') set([3, 3, 4], 2);
  else set([5, 3], 1);
  return out;
}

function heading(text: string, tag = 'h2'): void {
  const h = document.createElement(tag);
  h.textContent = text;
  root.appendChild(h);
}

// ---------------------------------------------------------------- lazy portraits

const timings: number[] = [];
const io = new IntersectionObserver(
  (es) => {
    for (const e of es) {
      if (!e.isIntersecting) continue;
      const img = e.target as HTMLImageElement & { make?: () => string };
      io.unobserve(img);
      const t0 = performance.now();
      img.src = img.make!();
      timings.push(performance.now() - t0);
      perf();
    }
  },
  { rootMargin: '200px' },
);

function cell(parent: HTMLElement, make: () => string, label: string, px: number, color?: string): void {
  const c = document.createElement('div');
  c.className = 'cell';
  const img = document.createElement('img') as HTMLImageElement & { make?: () => string };
  img.width = px;
  img.height = px;
  img.make = make;
  io.observe(img);
  c.appendChild(img);
  const t = document.createElement('div');
  t.className = 'tag';
  t.textContent = label;
  if (color) t.style.color = color;
  c.appendChild(t);
  parent.appendChild(c);
}

function grid(cols: number): HTMLElement {
  const g = document.createElement('div');
  g.className = 'grid';
  g.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
  root.appendChild(g);
  return g;
}

const perfBox = document.createElement('div');
perfBox.id = 'perf';
document.body.appendChild(perfBox);
const info: Record<string, unknown> = {};
(window as unknown as { __info: unknown }).__info = info;
function perf(): void {
  const n = timings.length;
  const sorted = [...timings].sort((a, b) => a - b);
  const warm = sorted.slice(0, Math.max(1, Math.floor(n * 0.9)));
  info.portraits = n;
  info.portraitMedian = sorted[Math.floor(n / 2)] ?? 0;
  info.portraitMean = warm.reduce((s, v) => s + v, 0) / warm.length;
  perfBox.textContent = `${n} portraits · median ${(info.portraitMedian as number).toFixed(1)} ms` + (info.fps ? ` · stage ${(info.fps as number).toFixed(0)} fps` : '');
}

// ---------------------------------------------------------------- live stage

const SHADOW_V = 'varying vec2 vUv; void main(){ vUv = uv*2.0-1.0; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }';
const SHADOW_F = 'varying vec2 vUv; void main(){ float a = smoothstep(1.0,0.0,length(vUv)); gl_FragColor = vec4(0.1,0.08,0.2,a*a*0.4); }';

function liveStage(): void {
  heading('Live stage: tap a creature to poke it');
  const bar = document.createElement('div');
  bar.className = 'bar';
  root.appendChild(bar);
  const canvas = document.createElement('canvas');
  canvas.className = 'stage';
  const H = Math.round(W * 1.15);
  canvas.style.width = `${W}px`;
  canvas.style.height = `${H}px`;
  root.appendChild(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(W, H, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(30, W / H, 0.1, 50);
  cam.position.set(0, 6.4, 7.6);
  cam.lookAt(0, 0.3, 0.25);
  // a grassy disc to stand on
  const b = new Builder();
  b.add(lathe([[0.0001, -0.3], [2.5, -0.3], [2.65, -0.15], [2.6, 0], [0.0001, 0]], 40), new THREE.Matrix4(), new THREE.Color().setStyle('#8fd07a'), 0, { gloss: 0.15, soft: 1 });
  const ground = new THREE.Mesh(b.build(), creatureMaterials(creatureUniforms()));
  scene.add(ground);
  const shadowMat = new THREE.ShaderMaterial({ vertexShader: SHADOW_V, fragmentShader: SHADOW_F, transparent: true, depthWrite: false });
  const shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

  const rng = new Rng(seed * 31 + 7);
  const fams = [...FAMILIES];
  const spots: [number, number][] = [[-1.6, -0.9], [-0.55, -1.0], [0.55, -0.95], [1.6, -0.85], [-1.6, 0.6], [-0.55, 0.55], [0.55, 0.6], [1.6, 0.55]];
  const rigs: { rig: CreatureRig; x: number; z: number; poke?: number; g: Genome }[] = [];
  let mode: 'idle' | 'walk' | 'held' | 'sleepy' = 'idle';
  let facing = 0;
  const all = () => [...rigs];
  const build = () => {
    for (const r of rigs) {
      scene.remove(r.rig.root);
      r.rig.dispose();
    }
    rigs.length = 0;
    fams.forEach((f, i) => {
      const g = randomGenome(rng, f);
      const rig = buildCreature(g);
      const [x, z] = spots[i];
      rig.root.position.set(x, 0, z);
      scene.add(rig.root);
      const sh = new THREE.Mesh(shadowGeo, shadowMat);
      sh.scale.setScalar(0.9);
      sh.position.y = 0.005;
      rig.root.add(sh);
      rigs.push({ rig, x, z, g });
    });
    const eggs = [0, 0.4, 0.75, 0.97];
    eggRigs.forEach((e) => {
      scene.remove(e.root);
      e.dispose();
    });
    eggRigs.length = 0;
    eggs.forEach((c, i) => {
      const e = buildEgg(randomGenome(rng));
      e.root.scale.setScalar(0.62);
      e.root.position.set(-1.35 + i * 0.9, 0, 1.75);
      (e.root as THREE.Object3D & { crack?: number }).userData.crack = c;
      scene.add(e.root);
      eggRigs.push(e);
    });
    info.draws = undefined;
  };
  const eggRigs: EggRig[] = [];
  build();
  const btn = (label: string, fn: () => void) => {
    const x = document.createElement('button');
    x.textContent = label;
    x.onclick = fn;
    bar.appendChild(x);
  };
  btn('Idle', () => (mode = 'idle'));
  btn('Walk', () => (mode = 'walk'));
  btn('Held', () => (mode = 'held'));
  btn('Sleepy', () => (mode = 'sleepy'));
  btn('Poke', () => all().forEach((r) => (r.poke = performance.now() / 1000)));
  btn('Turn', () => (facing = facing === 0 ? 1 : facing === 1 ? -1 : 0));
  btn('New', build);
  (window as unknown as { __stage: unknown }).__stage = { set: (m: typeof mode, f = 0) => ((mode = m), (facing = f)), poke: () => all().forEach((r) => (r.poke = performance.now() / 1000)), rigs, renderer };
  canvas.addEventListener('pointerdown', (e) => {
    const rect = canvas.getBoundingClientRect();
    const px = e.clientX - rect.left, py = e.clientY - rect.top;
    let best: (typeof rigs)[number] | null = null, bd = 60;
    const v = new THREE.Vector3();
    for (const r of rigs) {
      v.set(r.x, r.rig.height * 0.5, r.z).project(cam);
      const d = Math.hypot((v.x * 0.5 + 0.5) * W - px, (0.5 - v.y * 0.5) * H - py);
      if (d < bd) {
        bd = d;
        best = r;
      }
    }
    if (best) best.poke = performance.now() / 1000;
  });
  const st: RigState = { walk: 0, held: false, sleepy: false, facing: 0 };
  let last = performance.now() / 1000;
  const frames: number[] = [];
  const tick = () => {
    const now = performance.now() / 1000;
    const dt = now - last;
    last = now;
    frames.push(dt);
    if (frames.length > 60) frames.shift();
    info.fps = frames.length / frames.reduce((s, v) => s + v, 0);
    rigs.forEach((r, i) => {
      st.walk = mode === 'walk' ? 1 : 0;
      st.held = mode === 'held';
      st.sleepy = mode === 'sleepy';
      st.facing = facing || (mode === 'walk' ? (i % 2 ? 1 : -1) : 0);
      st.poke = r.poke === undefined ? undefined : now - r.poke;
      r.rig.root.position.y = st.held ? 0.35 : 0;
      r.rig.update(now, dt, st);
    });
    eggRigs.forEach((e) => e.update(now, dt, e.root.userData.crack as number));
    renderer.render(scene, cam);
    info.draws = renderer.info.render.calls;
    info.tris = renderer.info.render.triangles;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// ---------------------------------------------------------------- showcase

function showcase(): void {
  heading('Showcase: hatch and reveal');
  const bar = document.createElement('div');
  bar.className = 'bar';
  root.appendChild(bar);
  const canvas = document.createElement('canvas');
  canvas.className = 'stage show';
  // ?sq=236 tries the game's square reveal slot
  const sq = Number(q.get('sq')) || 0;
  const SW = sq || W;
  const H = sq || Math.round(W * 1.05);
  canvas.style.width = `${SW}px`;
  canvas.style.height = `${H}px`;
  root.appendChild(canvas);
  const sc = createShowcase(canvas);
  sc.resize(SW, H, devicePixelRatio);
  const rng = new Rng(seed * 17 + 3);
  let k = 0;
  const show = (hatch: boolean, r?: Rarity) => {
    const g0 = randomGenome(rng, FAMILIES[k++ % 8]);
    if (rng.next() < 0.3) g0.chimera = rng.pick(FAMILIES.filter((f) => f !== g0.family));
    const g = withRarity(g0, r ?? RARITIES[(k + 1) % 5]);
    if (r === 'mythic' || r === 'epic') g.marking = 1 + (k % 3);
    sc.show(g, { hatch });
    label.textContent = `${g.family}${g.chimera ? '+' + g.chimera : ''} · ${g.element} · ${rarityOf(g)}`;
  };
  const label = document.createElement('div');
  label.className = 'note';
  const btn = (text: string, fn: () => void) => {
    const x = document.createElement('button');
    x.textContent = text;
    x.onclick = fn;
    bar.appendChild(x);
  };
  btn('Hatch', () => show(true));
  for (const r of RARITIES) btn(RARITY_STYLE[r].label, () => show(false, r));
  root.appendChild(label);
  (window as unknown as { __show: unknown }).__show = { show, sc };
  show(true, (q.get('rarity') as Rarity) ?? 'epic');
  const tick = () => {
    // screenshots drive the clock themselves
    if (!(window as unknown as { __pause?: boolean }).__pause) sc.render(performance.now() / 1000, 1 / 60);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// ---------------------------------------------------------------- portrait grids

function grids(): void {
  const px = Number(q.get('px') ?? 72);
  const cols = (n: number) => (px > 100 ? Math.max(2, Math.floor(W / (px + 8))) : n);
  heading('Every family × element');
  for (const f of FAMILIES) {
    if (onlyFam && f !== onlyFam) continue;
    const g0 = randomGenome(new Rng(seed * 101 + FAMILIES.indexOf(f)), f);
    const gr = grid(cols(5));
    for (const el of ELEMENTS) {
      const g: Genome = { ...g0, element: el, parts: { ...g0.parts } };
      cell(gr, () => portrait(g, px * 2), `${f} ${el}`, px);
    }
  }

  heading('Rarity: common → mythic');
  for (let row = 0; row < 2; row++) {
    const gr = grid(cols(5));
    const g0 = randomGenome(new Rng(seed * 7 + row), FAMILIES[(seed + row * 3) % 8]);
    for (const r of RARITIES) {
      const g = withRarity(g0, r);
      cell(gr, () => portrait(g, px * 2), RARITY_STYLE[r].label, px, RARITY_STYLE[r].color);
    }
  }

  heading('Markings 0-3, then mutations 0-3');
  for (const what of ['marking', 'mutations'] as const) {
    const gr = grid(cols(4));
    const g0 = randomGenome(new Rng(seed * 13 + (what === 'marking' ? 1 : 2)), what === 'marking' ? 'burrower' : 'hopper');
    for (let i = 0; i < 4; i++) {
      const g: Genome = { ...g0, parts: { ...g0.parts }, genes: [{ trait: 'swift', tier: 1 }], [what]: i };
      cell(gr, () => portrait(g, px * 2), `${what} ${i}`, px);
    }
  }

  heading('Chimeras (body + limbs/tail)');
  const cg = grid(cols(4));
  FAMILIES.forEach((f, i) => {
    for (const d of [3, 5]) {
      const g = randomGenome(new Rng(seed * 19 + i * 7 + d), f);
      g.chimera = FAMILIES[(i + d) % 8];
      cell(cg, () => portrait(g, px * 2), `${f}+${g.chimera}`, px);
    }
  });

  heading('Eggs (portraits) and 40 random');
  const eg = grid(8);
  FAMILIES.forEach((f, i) => {
    const g = randomGenome(new Rng(seed * 3 + i), f);
    cell(eg, () => eggPortrait(g, 96), f.slice(0, 5), 44);
  });
  const rg = grid(cols(5));
  const rng = new Rng(seed * 5);
  for (let i = 0; i < 40; i++) {
    const g = randomGenome(rng);
    if (rng.next() < 0.15) g.chimera = rng.pick(FAMILIES.filter((x) => x !== g.family));
    const r = rarityOf(withRarity(g, RARITIES[Math.floor(rng.next() ** 2 * 5)]));
    const gg = withRarity(g, r);
    cell(rg, () => portrait(gg, px * 2), `${g.family}${g.chimera ? '+' : ''}`, px, RARITY_STYLE[r].color);
  }

  heading('Part variants: each family, each slot 0-5');
  for (const fam of FAMILIES) {
    if (onlyFam && fam !== onlyFam) continue;
    heading(fam, 'h3');
    const base = randomGenome(new Rng(seed * 101 + FAMILIES.indexOf(fam)), fam);
    for (const slot of PART_SLOTS) {
      const gr = grid(cols(6));
      for (let v = 0; v < 6; v++) {
        const g: Genome = { ...base, parts: { ...base.parts, [slot]: v } };
        cell(gr, () => portrait(g, Math.max(120, px * 2)), `${slot} ${v}`, Math.max(60, px));
      }
    }
  }
}

// ---------------------------------------------------------------- contact sheet

/** plain commons, families down and seeds across, in one canvas; ?view=front|low|back|game &state=idle|walk|held|sleepy|poke &px= &n= &chim=1 &var=limbs &el= &hue= &<slot>= */
function sheet(): void {
  const px = Number(q.get('px') ?? 150);
  const n = Number(q.get('n') ?? 6);
  const steps = Number(q.get('steps') ?? 24);
  const state = q.get('state') ?? 'idle';
  const slot = q.get('var') as (typeof PART_SLOTS)[number] | null;
  const [az, el] = ({ front: [-0.45, 0.2], low: [-1.15, -0.04], back: [2.5, 0.25], game: [0, 0.7] } as Record<string, [number, number]>)[q.get('view') ?? 'front'];
  const fams = onlyFam ? [onlyFam] : FAMILIES;
  const canvas = document.createElement('canvas');
  canvas.id = 'sheet';
  root.appendChild(canvas);
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  r.setSize(px * n, px * fams.length);
  r.setClearColor(0xa9d8c8, 1);
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.clear();
  r.setScissorTest(true);
  applyLight(STUDIO);
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(20, 1, 0.1, 30);
  cam.position.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(4.4);
  cam.position.y += 0.56;
  cam.lookAt(0, 0.56, 0);
  fams.forEach((f, row) => {
    for (let i = 0; i < n; i++) {
      const g = randomGenome(new Rng((seed + (slot ? 0 : i)) * 101 + FAMILIES.indexOf(f)), f);
      g.genes = [{ trait: TRAITS[0], tier: 1 }];
      if (slot) g.parts[slot] = i % 6;
      // ?el=spark&crest=0&tail=3&hue=50 pins what a lookalike check needs
      const el = q.get('el') as Genome['element'] | null;
      if (el) g.element = el;
      for (const k of [...PART_SLOTS, 'hue', 'hue2'] as const) if (q.has(k)) g.parts[k] = Number(q.get(k));
      if (q.get('chim')) g.chimera = FAMILIES[(FAMILIES.indexOf(f) + 1 + (i % 7)) % 8];
      const rig = makeRig(g, { still: true });
      const st: RigState = { walk: state === 'walk' ? 1 : 0, held: state === 'held', sleepy: state === 'sleepy', facing: 0 };
      for (let k = 0; k < steps; k++) {
        if (state === 'poke') st.poke = k * 0.04;
        rig.update(k * 0.04, 0.04, st);
      }
      scene.add(rig.root);
      const y = (fams.length - 1 - row) * px;
      r.setViewport(i * px, y, px, px);
      r.setScissor(i * px, y, px, px);
      r.render(scene, cam);
      scene.remove(rig.root);
      rig.dispose();
    }
  });
  info.sheet = true;
}

const nav = document.createElement('div');
nav.className = 'note';
nav.innerHTML = `seed ${seed} · <a href="?seed=${seed + 1}">next set</a> · <a href="?seed=${seed}&only=grids">grids only</a> · <a href="?seed=${seed}&only=live">live only</a>`;
root.appendChild(nav);
const only = q.get('only');
if (!only || only === 'live') liveStage();
if (!only || only === 'live' || only === 'show') showcase();
if (!only || only === 'grids') grids();
if (only === 'fam') grids();
if (only === 'sheet') sheet();

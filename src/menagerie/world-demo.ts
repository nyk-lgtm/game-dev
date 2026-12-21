import * as THREE from 'three';
import {
  FAMILIES,
  TUNE,
  advance,
  biomeFactor,
  buyEgg,
  buyTile,
  buyable,
  newGame,
  place,
  type Element,
  type State,
} from './core';
import type { GlowKind } from './three/api';
import { createWorld } from './three/world';

type Size = 'start' | 'mid' | 'late';

const q = new URLSearchParams(location.search);
const seed = Number(q.get('seed') ?? 7);
let size = (q.get('s') as Size) || 'mid';
if (q.has('clean')) document.body.classList.add('clean');
if (q.has('nozones')) document.body.classList.add('nozones');

/** a sample island at one of three stages, built with the real core */
function sample(sz: Size): State {
  const s = newGame(seed);
  if (sz === 'late') s.known = [...FAMILIES];
  s.bloom = 1e12;
  advance(s, 0);
  if (sz === 'start') {
    // only the centre bought; the shore creature stands on it
    s.tiles.forEach((t, i) => (t.owned = i === 0));
    for (const c of s.creatures) c.tile = 0;
    buyEgg(s, s.known[0]);
    advance(s, 2);
    return s;
  }
  if (sz === 'late') s.tiles.forEach((t) => (t.owned = true));
  const n = sz === 'mid' ? 5 : 19;
  for (let i = 0; i < n; i++) buyEgg(s, s.known[i % s.known.length]);
  advance(s, TUNE.eggHatch + 1);
  const eggsNow = sz === 'mid' ? 1 : 2;
  for (let i = 0; i < eggsNow; i++) buyEgg(s, s.known[i % s.known.length]);
  advance(s, 2);
  return s;
}

let s = sample(size);
const canvas = document.getElementById('c') as HTMLCanvasElement;
const world = createWorld(canvas);
const info = document.getElementById('info')!;
const tag = document.getElementById('tag')!;
const TOP = 110;
const BOTTOM = 190;
let glowBuy = q.has('glow');
let simT = 0;

function resize() {
  world.resize(innerWidth, innerHeight, devicePixelRatio);
}
addEventListener('resize', resize);
resize();

const shown = () => [...s.tiles.flatMap((t, i) => (t.owned ? [i] : [])), ...buyable(s)];

function sync() {
  world.setTiles(s.tiles, shown(), TOP, BOTTOM);
  world.setCreatures(q.has('nocrit') ? [] : s.creatures.flatMap((c) => (c.tile === null ? [] : [{ id: c.id, genome: c.genome, tile: c.tile }])));
  world.setEggs(
    s.eggs
      .filter((e) => e.hatchAt >= 0)
      .map((e) => ({ id: e.id, genome: e.genome, crack: Math.max(0, Math.min(1, 1 - (e.hatchAt - s.t) / TUNE.eggHatch)) })),
  );
}

// ---------------------------------------------------------------- input

let drag: { id: number; x: number; y: number; moved: boolean } | null = null;
let held: number | null = null;

function dragGlows(id: number) {
  const c = s.creatures.find((k) => k.id === id);
  if (!c) return;
  const list: { tile: number; kind: GlowKind }[] = [];
  s.tiles.forEach((t, i) => {
    if (!t.owned) return;
    const f = biomeFactor(c.genome.element as Element, t.biome);
    list.push({ tile: i, kind: f > 1 ? 'good' : f < 1 ? 'bad' : 'plain' });
  });
  world.setGlows(list);
}

function idleGlows() {
  world.setGlows(glowBuy ? buyable(s).map((tile) => ({ tile, kind: 'buy' as GlowKind })) : []);
}

canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  const id = world.pickCreature(e.clientX, e.clientY);
  drag = id === null ? null : { id, x: e.clientX, y: e.clientY, moved: false };
  if (drag === null) {
    const tile = world.pickTile(e.clientX, e.clientY);
    if (tile === null) return;
    if (!s.tiles[tile].owned) {
      if (buyTile(s, tile).ok) {
        sync();
        world.burst('buy', { tile });
        idleGlows();
        floatText('+1 tile', { tile });
      }
    } else floatText(s.tiles[tile].biome, { tile });
  }
});
canvas.addEventListener('pointermove', (e) => {
  if (!drag) return;
  if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 8) {
    drag.moved = true;
    held = drag.id;
    dragGlows(drag.id);
  }
  if (drag.moved) world.hold(drag.id, e.clientX, e.clientY);
});
canvas.addEventListener('pointerup', (e) => {
  if (!drag) return;
  if (drag.moved) {
    const tile = world.pickTile(e.clientX, e.clientY);
    if (tile !== null && s.tiles[tile].owned) {
      place(s, drag.id, tile);
      sync();
      world.burst('place', { tile });
    }
    world.hold(null, 0, 0);
    held = null;
    idleGlows();
  } else {
    world.poke(drag.id);
    floatText('♥', { id: drag.id });
  }
  drag = null;
});

let tagUntil = 0;
let tagAt: { tile?: number; id?: number } = {};
function floatText(text: string, at: { tile?: number; id?: number }) {
  tag.textContent = text;
  tagAt = at;
  tagUntil = performance.now() + 1200;
}

// ---------------------------------------------------------------- buttons

const bar = document.getElementById('bar')!;
function button(label: string, fn: () => void, on?: () => boolean) {
  const b = document.createElement('button');
  b.textContent = label;
  b.onclick = () => {
    fn();
    if (on) b.classList.toggle('on', on());
  };
  if (on) b.classList.toggle('on', on());
  bar.appendChild(b);
  return b;
}

function setSize(sz: Size) {
  size = sz;
  s = sample(sz);
  simT = 0;
  idleGlows();
}
const placed = () => s.creatures.filter((c) => c.tile !== null);
const any = <T>(a: T[]): T | undefined => a[Math.floor(Math.random() * a.length)];

const demo = {
  setSize,
  burst(kind: 'hatch' | 'place' | 'buy' | 'splice' | 'star') {
    const c = any(placed());
    if (kind === 'buy') {
      const t = any(buyable(s));
      if (t === undefined) return;
      buyTile(s, t);
      sync();
      world.burst('buy', { tile: t });
      idleGlows();
    } else if (kind === 'place') {
      const t = c?.tile;
      if (t !== undefined && t !== null) world.burst('place', { tile: t }, c!.genome.element);
    } else if (kind === 'hatch') {
      // hatch the oldest incubating egg; the loop's advance fires the burst and the hatchling hops over
      const egg = s.eggs.find((e) => e.hatchAt >= 0);
      if (egg) egg.hatchAt = s.t;
      else buyEgg(s, s.known[0]);
    } else if (c) world.burst(kind, { id: c.id }, c.genome.element);
  },
  hold(on: boolean) {
    const c = placed()[0];
    if (!c) return;
    if (!on) {
      world.hold(null, 0, 0);
      held = null;
      idleGlows();
      return;
    }
    held = c.id;
    dragGlows(c.id);
    world.hold(c.id, innerWidth * 0.62, innerHeight * 0.45);
  },
  glow(on: boolean) {
    glowBuy = on;
    idleGlows();
  },
  info() {
    const r = (world as unknown as { debug: { renderer: THREE.WebGLRenderer } }).debug.renderer;
    return { calls: r.info.render.calls, triangles: r.info.render.triangles, geometries: r.info.memory.geometries, textures: r.info.memory.textures, programs: r.info.programs?.length };
  },
  get world() {
    return world;
  },
  get state() {
    return s;
  },
};
(window as unknown as { __demo: typeof demo }).__demo = demo;

button('Start', () => setSize('start'));
button('Mid', () => setSize('mid'));
button('Late', () => setSize('late'));
button('Gold', () => demo.glow(!glowBuy), () => glowBuy);
button('Hold', () => demo.hold(held === null), () => held !== null);
for (const k of ['hatch', 'place', 'buy', 'splice', 'star'] as const) button(k[0].toUpperCase() + k.slice(1), () => demo.burst(k));
button('HUD', () => document.body.classList.toggle('nozones'));

idleGlows();

// ---------------------------------------------------------------- loop

let last = performance.now();
let frames = 0;
let fpsAt = last;
let fps = 0;
function frame(nowMs: number) {
  const dt = Math.min(0.1, (nowMs - last) / 1000);
  last = nowMs;
  simT += dt;
  // eggs creep toward hatching; the demo keeps the sim clock slow so they stay on the nursery
  const ev = advance(s, dt * 0.15);
  for (const e of ev) if (e.k === 'hatch') world.burst('hatch', { id: e.creature });
  sync();
  world.render(nowMs / 1000, dt);
  frames++;
  if (nowMs - fpsAt > 1000) {
    fps = Math.round((frames * 1000) / (nowMs - fpsAt));
    frames = 0;
    fpsAt = nowMs;
    const i = demo.info();
    info.textContent = `${size} · ${placed().length} creatures · ${s.eggs.length} eggs · ${fps} fps · ${i.calls} calls · ${(i.triangles / 1000).toFixed(1)}k tris`;
  }
  if (performance.now() < tagUntil) {
    const p = world.screenOf(tagAt);
    tag.style.display = p ? 'block' : 'none';
    if (p) tag.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -100%)`;
    tag.style.left = '0';
    tag.style.top = '0';
  } else tag.style.display = 'none';
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

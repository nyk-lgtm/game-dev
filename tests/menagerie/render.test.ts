import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ELEMENTS, FAMILIES, PART_SLOTS, PART_VARIANTS, type Genome, type Tile } from '../../src/menagerie/core/types';

// canvas stubs that fail on what a real canvas rejects: non-finite numbers and negative radii
const bad: string[] = [];

function checkArgs(name: string, args: unknown[]): void {
  for (const a of args) if (typeof a === 'number' && !Number.isFinite(a)) bad.push(`${name}(${args.join(', ')})`);
  if (name === 'arc' && (args[2] as number) < 0) bad.push(`arc radius ${args[2]}`);
  if (name === 'ellipse' && ((args[2] as number) < 0 || (args[3] as number) < 0)) bad.push(`ellipse radii ${args[2]}, ${args[3]}`);
}

let draws = 0;
const DRAWS = new Set(['fill', 'stroke', 'drawImage', 'fillRect', 'fillText']);

class FakePath2D {
  constructor(_p?: unknown) {}
}
for (const m of ['moveTo', 'lineTo', 'arc', 'arcTo', 'ellipse', 'bezierCurveTo', 'quadraticCurveTo', 'rect', 'roundRect', 'closePath', 'addPath'])
  (FakePath2D.prototype as unknown as Record<string, unknown>)[m] = function (...a: unknown[]) {
    checkArgs(m, a);
  };

const gradient = { addColorStop: () => {} };

function fakeContext(canvas: unknown): unknown {
  const props: Record<string, unknown> = { canvas };
  return new Proxy(props, {
    get(t, k) {
      if (k in t) return t[k as string];
      if (k === 'getImageData') return undefined;
      if (k === 'measureText') return () => ({ width: 10 });
      return (...a: unknown[]) => {
        checkArgs(String(k), a);
        if (DRAWS.has(String(k))) draws++;
        return gradient;
      };
    },
    set(t, k, v) {
      t[k as string] = v;
      return true;
    },
  });
}

class FakeCanvas {
  style: Record<string, string> = {};
  constructor(public width = 300, public height = 150) {}
  getContext(): unknown {
    return fakeContext(this);
  }
}

const saved: Record<string, unknown> = {};
beforeAll(() => {
  const g = globalThis as Record<string, unknown>;
  for (const k of ['Path2D', 'OffscreenCanvas', 'document']) saved[k] = g[k];
  g.Path2D = FakePath2D;
  g.OffscreenCanvas = FakeCanvas;
  g.document = { createElement: () => new FakeCanvas() };
});
afterAll(() => {
  const g = globalThis as Record<string, unknown>;
  for (const k of Object.keys(saved)) g[k] = saved[k];
});

const R = () => import('../../src/menagerie/render/index');
const C = () => import('../../src/menagerie/render/creature');

function genome(over: Partial<Genome> = {}, parts: Partial<Genome['parts']> = {}): Genome {
  return {
    family: 'crawler',
    element: 'tide',
    parts: { head: 0, body: 0, limbs: 0, tail: 0, crest: 0, pattern: 0, hue: 200, hue2: 40, ...parts },
    genes: [{ trait: 'gatherer', tier: 1 }],
    mutations: 0,
    marking: 0,
    ...over,
  };
}

const ctx = () => fakeContext(new FakeCanvas()) as CanvasRenderingContext2D;

describe('menagerie render', () => {
  it('draws every family with every variant of every slot', async () => {
    const { drawCreature } = await R();
    let n = 0;
    for (const family of FAMILIES)
      for (const slot of PART_SLOTS)
        for (let v = 0; v < PART_VARIANTS; v++) {
          const g = genome({ family, element: ELEMENTS[n % ELEMENTS.length] }, { [slot]: v, hue: (n * 47) % 360, hue2: (n * 89) % 360 });
          const before = draws;
          drawCreature(ctx(), g, 100, 100, 60, n * 0.37, { seedId: n, poke: n % 3 === 0 ? 0.2 : undefined, facing: n % 2 ? 1 : -1, dpr: 2 });
          expect(draws, `${family} ${slot} ${v}`).toBeGreaterThan(before);
          n++;
        }
    expect(bad).toEqual([]);
  });

  it('draws chimeras, markings, mutations and every rarity', async () => {
    const { drawCreature, creaturePortrait } = await R();
    let n = 0;
    for (const family of FAMILIES)
      for (const chimera of FAMILIES) {
        if (chimera === family) continue;
        const g = genome({ family, chimera, marking: n % 4, mutations: n % 5, element: ELEMENTS[n % 5] }, { head: n % 6, body: (n >> 1) % 6, limbs: (n >> 2) % 6 });
        drawCreature(ctx(), g, 0, 0, 40, n, { happy: true, rarity: (['common', 'uncommon', 'rare', 'epic', 'mythic'] as const)[n % 5] });
        n++;
      }
    expect(creaturePortrait(genome({ family: 'drifter', marking: 3 }), 64).style.width).toBe('64px');
    expect(bad).toEqual([]);
  });

  it('keeps sprite and genome keys stable', async () => {
    const { genomeKey, spriteKey } = await C();
    const a = genome({ family: 'hopper', chimera: 'glider', marking: 2 }, { tail: 4, hue: 120 });
    const b = JSON.parse(JSON.stringify(a)) as Genome;
    b.genes = [{ trait: 'keen', tier: 5 }];
    expect(genomeKey(a)).toBe(genomeKey(b));
    expect(spriteKey(a, 1.5, 0, 'open')).toBe(spriteKey(b, 1.5, 0, 'open'));
    expect(genomeKey(a)).not.toBe(genomeKey({ ...a, parts: { ...a.parts, tail: 5 } }));
    expect(spriteKey(a, 1.5, 0, 'open')).not.toBe(spriteKey(a, 1.5, 0, 'blink'));
  });

  it('draws eggs at every crack and hatch bursts', async () => {
    const { drawEgg, drawHatchBurst, eggPortrait } = await R();
    for (const family of FAMILIES)
      for (const crack of [0, 0.3, 0.6, 0.9, 1]) drawEgg(ctx(), genome({ family, element: ELEMENTS[FAMILIES.indexOf(family) % 5] }), 50, 80, 50, crack * 3, crack);
    for (const element of ELEMENTS) for (const p of [0, 0.2, 0.5, 1]) drawHatchBurst(ctx(), 50, 50, 50, p, element);
    expect(eggPortrait(genome(), 48).style.width).toBe('48px');
    expect(bad).toEqual([]);
  });

  it('lays out the island and picks the tile under a point', async () => {
    const { makeIslandLayout, drawIsland, drawTileGlow } = await R();
    const biomes = ['plain', ...ELEMENTS] as const;
    const tiles: Tile[] = [];
    for (let q = -3; q <= 3; q++)
      for (let r = Math.max(-3, -q - 3); r <= Math.min(3, -q + 3); r++)
        tiles.push({ q, r, biome: biomes[tiles.length % biomes.length], owned: Math.abs(q) + Math.abs(r) + Math.abs(q + r) <= 2 });
    const L = makeIslandLayout(tiles, 390, 600, 60, 560);
    expect(L.centres).toHaveLength(tiles.length);
    expect(L.bounds.y0).toBeGreaterThanOrEqual(60 - 1e-6);
    expect(L.bounds.y1).toBeLessThanOrEqual(560 + 1e-6);
    tiles.forEach((_, i) => expect(L.pick(L.centres[i].x, L.centres[i].y)).toBe(i));
    expect(L.pick(-50, -50)).toBeNull();
    for (const t of [0, 1.3, 40]) drawIsland(ctx(), tiles, L, t, 390, 600);
    drawTileGlow(ctx(), L, 0, '#fff', 2);
    expect(bad).toEqual([]);
  });
});

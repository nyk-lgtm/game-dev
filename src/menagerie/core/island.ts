import { DIRS } from '../../shared/hex';
import { ELEMENTS, type Biome, type Element, type Tile } from './types';
import { ISLAND_RADIUS, OPPOSED, T_TILES, TUNE, rngFor } from './tune';

const BIOMES: Biome[] = [...ELEMENTS, 'plain'];
const BIOME_WEIGHTS = [1, 1, 1, 1, 1, 1.5];

/** ring k's hexes, walking from the east-ish corner clockwise */
function ring(k: number): { q: number; r: number }[] {
  if (k === 0) return [{ q: 0, r: 0 }];
  const out: { q: number; r: number }[] = [];
  let h = { q: DIRS[4].q * k, r: DIRS[4].r * k };
  for (let side = 0; side < 6; side++)
    for (let i = 0; i < k; i++) {
      out.push(h);
      h = { q: h.q + DIRS[side].q, r: h.r + DIRS[side].r };
    }
  return out;
}

/** radius-3 island: centre + ring 1 owned; ring 1 holds `home` and at least one other element */
export function makeTiles(seed: number, home: Element): Tile[] {
  const rng = rngFor(seed, T_TILES);
  const total = BIOME_WEIGHTS.reduce((n, v) => n + v, 0);
  const pickBiome = (): Biome => {
    let x = rng.next() * total;
    for (let i = 0; i < BIOMES.length; i++) if ((x -= BIOME_WEIGHTS[i]) < 0) return BIOMES[i];
    return 'plain';
  };
  const tiles: Tile[] = [];
  for (let k = 0; k <= ISLAND_RADIUS; k++)
    for (const h of ring(k)) tiles.push({ q: h.q, r: h.r, biome: k === 0 ? 'plain' : pickBiome(), owned: k <= 1 });
  const first = tiles.slice(1, 7);
  const homeAt = rng.int(0, 5);
  first[homeAt].biome = home;
  if (!first.some((t) => t.biome !== home && t.biome !== 'plain')) {
    const others = ELEMENTS.filter((e) => e !== home && OPPOSED[home] !== e);
    first[(homeAt + rng.int(1, 5)) % 6].biome = rng.pick(others);
  }
  return tiles;
}

const nbCache = new WeakMap<Tile[], number[][]>();

/** indices of each tile's neighbours (cached per tiles array) */
export function neighbourIndex(tiles: Tile[]): number[][] {
  let nb = nbCache.get(tiles);
  if (nb && nb.length === tiles.length) return nb;
  const at = new Map(tiles.map((t, i) => [`${t.q},${t.r}`, i]));
  nb = tiles.map((t) =>
    DIRS.map((d) => at.get(`${t.q + d.q},${t.r + d.r}`)).filter((i): i is number => i !== undefined),
  );
  nbCache.set(tiles, nb);
  return nb;
}

/** output factor of an element on a biome */
export const biomeFactor = (el: Element, biome: Biome): number =>
  biome === el ? TUNE.own : biome === OPPOSED[el] ? TUNE.opposed : 1;

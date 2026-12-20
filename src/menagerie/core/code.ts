import { mixSeed } from '../../shared/rng';
import { ELEMENTS, FAMILIES, PART_SLOTS, PART_VARIANTS, TRAITS, type Genome } from './types';
import { MAX_GENES, MAX_TIER } from './tune';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const CODE_V = 0;
// version 2, family 3, chimera 4, element 3, parts 6×3, hues 2×9, gene count 3, genes 4×6, mutations 8, marking 2
const PAYLOAD = 85;
const CHECK = 11;
export const CODE_LEN = (PAYLOAD + CHECK) / 6;

function checksum(bits: number[]): number {
  let h = 0x6d656e;
  for (let i = 0; i < bits.length; i += 16) {
    let w = 0;
    for (let j = i; j < Math.min(i + 16, bits.length); j++) w = (w << 1) | bits[j];
    h = mixSeed(h, w);
  }
  return h & ((1 << CHECK) - 1);
}

/** a 16-char URL-safe code for a genome, with a checksum */
export function encodeGenome(g: Genome): string {
  const bits: number[] = [];
  const put = (v: number, n: number) => {
    for (let i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1);
  };
  put(CODE_V, 2);
  put(FAMILIES.indexOf(g.family), 3);
  put(g.chimera ? FAMILIES.indexOf(g.chimera) + 1 : 0, 4);
  put(ELEMENTS.indexOf(g.element), 3);
  for (const s of PART_SLOTS) put(g.parts[s], 3);
  put(g.parts.hue, 9);
  put(g.parts.hue2, 9);
  put(g.genes.length, 3);
  for (let i = 0; i < MAX_GENES; i++) {
    const x = g.genes[i];
    put(x ? TRAITS.indexOf(x.trait) : 0, 3);
    put(x ? x.tier : 0, 3);
  }
  put(Math.min(255, g.mutations), 8);
  put(g.marking, 2);
  put(checksum(bits), CHECK);
  let out = '';
  for (let i = 0; i < bits.length; i += 6) {
    let v = 0;
    for (let j = 0; j < 6; j++) v = (v << 1) | bits[i + j];
    out += ALPHABET[v];
  }
  return out;
}

/** the genome a code stands for, or null for a broken or tampered code */
export function decodeGenome(code: string): Genome | null {
  const c = code.trim();
  if (c.length !== CODE_LEN) return null;
  const bits: number[] = [];
  for (const ch of c) {
    const v = ALPHABET.indexOf(ch);
    if (v < 0) return null;
    for (let i = 5; i >= 0; i--) bits.push((v >>> i) & 1);
  }
  let at = 0;
  const get = (n: number) => {
    let v = 0;
    for (let i = 0; i < n; i++) v = (v << 1) | bits[at++];
    return v;
  };
  if (get(2) !== CODE_V) return null;
  const fam = get(3);
  const chim = get(4);
  const el = get(3);
  const parts: number[] = PART_SLOTS.map(() => get(3));
  const hue = get(9);
  const hue2 = get(9);
  const n = get(3);
  const raw = Array.from({ length: MAX_GENES }, () => ({ trait: get(3), tier: get(3) }));
  const mutations = get(8);
  const marking = get(2);
  if (checksum(bits.slice(0, PAYLOAD)) !== get(CHECK)) return null;
  if (chim > FAMILIES.length || chim === fam + 1 || el >= ELEMENTS.length) return null;
  if (parts.some((p) => p >= PART_VARIANTS) || hue >= 360 || hue2 >= 360 || n > MAX_GENES || marking > 3) return null;
  const genes = raw.slice(0, n);
  if (genes.some((x) => x.trait >= TRAITS.length || x.tier < 1 || x.tier > MAX_TIER)) return null;
  if (new Set(genes.map((x) => x.trait)).size !== n) return null;
  if (raw.slice(n).some((x) => x.trait || x.tier)) return null;
  const g: Genome = {
    family: FAMILIES[fam],
    element: ELEMENTS[el],
    parts: {
      head: parts[0],
      body: parts[1],
      limbs: parts[2],
      tail: parts[3],
      crest: parts[4],
      pattern: parts[5],
      hue,
      hue2,
    },
    genes: genes.map((x) => ({ trait: TRAITS[x.trait], tier: x.tier })),
    mutations,
    marking,
  };
  if (chim) g.chimera = FAMILIES[chim - 1];
  return g;
}

import { describe, expect, it } from 'vitest';
import { ELEMENTS, FAMILIES, PART_SLOTS, PART_VARIANTS, type Genome } from '../../src/menagerie/core/types';
import { buildModel } from '../../src/menagerie/three/creature-rig';

const base = (family: Genome['family'], element: Genome['element'] = 'moss'): Genome => ({
  family,
  element,
  parts: { head: 0, body: 0, limbs: 0, tail: 0, crest: 0, pattern: 0, hue: 200, hue2: 30 },
  genes: [{ trait: 'swift', tier: 1 }],
  mutations: 0,
  marking: 0,
});

function check(g: Genome): { tris: number; bones: number; height: number } {
  const m = buildModel(g);
  const pos = m.geo.getAttribute('position').array as Float32Array;
  let minY = Infinity;
  let finite = true;
  for (let i = 0; i < pos.length; i++) finite &&= Number.isFinite(pos[i]);
  for (let i = 1; i < pos.length; i += 3) minY = Math.min(minY, pos[i]);
  expect(finite).toBe(true);
  expect(minY).toBeGreaterThan(-0.05);
  expect(m.bones.every((b) => b.pos.every(Number.isFinite))).toBe(true);
  m.geo.dispose();
  return { tris: m.tris, bones: m.bones.length, height: m.meta.height };
}

describe('3d creatures', () => {
  it('every family, slot variant and element builds within budget', () => {
    let worst = { tris: 0, what: '' };
    const run = (g: Genome, what: string) => {
      const r = check(g);
      if (r.tris > worst.tris) worst = { tris: r.tris, what };
      expect(r.height, what).toBeGreaterThan(0.55);
      expect(r.height, what).toBeLessThan(1.6);
    };
    for (const fam of FAMILIES) {
      for (const slot of PART_SLOTS)
        for (let v = 0; v < PART_VARIANTS; v++) {
          const g = base(fam);
          g.parts[slot] = v;
          run(g, `${fam} ${slot}${v}`);
        }
      // elements add their own decor, so try them on the plainest and the busiest variants
      for (const el of ELEMENTS)
        for (const v of [0, 2, 5]) {
          const g = base(fam, el);
          for (const slot of PART_SLOTS) g.parts[slot] = v;
          run(g, `${fam} ${el} all${v}`);
        }
    }
    expect(worst.tris, worst.what).toBeLessThanOrEqual(3600);
  });

  it('chimeras of every pair build, with markings and mutations', () => {
    for (const a of FAMILIES)
      for (const b of FAMILIES) {
        if (a === b) continue;
        const g = base(a, 'spark');
        g.chimera = b;
        g.mutations = 3;
        g.marking = 2;
        g.parts = { head: 5, body: 5, limbs: 5, tail: 5, crest: 5, pattern: 5, hue: 10, hue2: 250 };
        const r = check(g);
        expect(r.bones).toBeLessThan(64);
      }
  });
});

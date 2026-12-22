// a bot that aims at whoever is nearest a drop: npx vite-node scripts/menagerie/shove.ts [rounds]
import { HZ, MOVERS, TUNE, canLaunch, launch, move, newRound, onGround, reach, speedOf, starter, step, tapsOf, type Mover, type Round } from '../../src/menagerie/shove/core';
import { rngFor, type Genome } from '../../src/menagerie/core';
import { starsFor } from '../../src/menagerie/shove/link';

export interface Skill {
  /** seconds between launches */
  react: number;
  /** aim error in radians */
  aim: number;
  /** share of launches it checks for the drop */
  care: number;
}
export const SKILLS: Record<string, Skill> = { novice: { react: 1.3, aim: 0.3, care: 0.5 }, human: { react: 0.8, aim: 0.14, care: 0.85 }, good: { react: 0.45, aim: 0.05, care: 1 } };

/** plays three of one starter unless given a team, so each move is measured on its own */
export function playBot(seed: number, f: Mover, k: Skill, team?: Genome[]): { s: Round; firstOut: number; firstFuse: number; fell: number; why: Record<string, number> } {
  const s = newRound(seed, team ?? [starter(f), starter(f), starter(f)]);
  const rng = rngFor(seed, 9);
  let next = 0.8, tap = Infinity, clock = 0, firstOut = -1, firstFuse = -1, fell = 0, last = '';
  const why: Record<string, number> = {};
  while (!s.over && clock < 200) {
    clock += 1 / HZ;
    if (clock >= tap) {
      move(s);
      tap = s.you.used < tapsOf(s.you.genome).length ? clock + 0.35 : Infinity;
    }
    if (clock >= next && canLaunch(s) && speedOf(s.you) < 1.5) {
      let best: [number, number, number] | null = null;
      for (const b of s.foes) {
        if (b.mode === 'drop' || b.mode === 'fall') continue;
        const a = Math.atan2(b.x - s.you.x, b.z - s.you.z), d = Math.hypot(b.x - s.you.x, b.z - s.you.z);
        let edge = 0;
        while (edge < 8 && onGround(s, b.x + Math.sin(a) * edge, b.z + Math.cos(a) * edge)) edge += 0.4;
        const v = -d - edge * 1.4 - (b.brute ? 1 : 0);
        if (!best || v > best[0]) best = [v, a, Math.min(1, 0.55 + d * 0.06 + edge * 0.08)];
      }
      if (best) {
        const a = best[1] + (rng.next() - 0.5) * 2 * k.aim;
        let p = best[2];
        const careful = rng.next() < k.care;
        if (careful) while (p > 0.45 && !reach(s, a, p).safe) p -= 0.08;
        // nobody within safe reach: head back to the middle instead
        if (careful && !reach(s, a, p).safe) launch(s, Math.atan2(-s.you.x, -0.87 - s.you.z), 0.5);
        else launch(s, a, p);
        next = clock + k.react * (0.7 + rng.next() * 0.6);
        tap = rng.next() < 0.6 ? clock + 0.12 + rng.next() * 0.3 : Infinity;
      }
    }
    step(s);
    for (const e of s.ev) {
      if (e.k === 'out' && firstOut < 0) firstOut = clock;
      if (e.k === 'fuse' && firstFuse < 0) firstFuse = clock;
      if (e.k === 'launch' || e.k === 'hurt') last = e.k;
      if (e.k === 'move') last = e.m;
      if (e.k === 'fell') {
        fell++;
        why[last] = (why[last] ?? 0) + 1;
      }
    }
    s.ev.length = 0;
  }
  return { s, firstOut, firstFuse, fell, why };
}

// TUNE=digF:9,pull:16 tries other numbers
for (const kv of process.env.TUNE?.split(',') ?? []) {
  const [k, v] = kv.split(':');
  if (k in TUNE && !Array.isArray(TUNE[k as keyof typeof TUNE])) (TUNE as Record<string, unknown>)[k] = Number(v);
}

if (!process.env.VITEST) {
  const n = Number(process.argv[2] ?? 60);
  const med = (v: number[]) => v.sort((a, b) => a - b)[Math.floor(v.length / 2)];
  const only = process.env.MOVER?.split(',') ?? MOVERS;
  const skills = process.env.SKILL?.split(',') ?? Object.keys(SKILLS);
  for (const [name, k] of Object.entries(SKILLS).filter(([n]) => skills.includes(n)))
    for (const f of MOVERS.filter((m) => only.includes(m))) {
      const r = Array.from({ length: n }, (_, i) => playBot(i + 1, f, k));
      console.log(
        `${name.padEnd(7)} ${f.padEnd(9)} score ${String(med(r.map((x) => x.s.score))).padStart(5)} p75 ${String(r.map((x) => x.s.score).sort((a, b) => a - b)[Math.floor(n * 0.75)]).padStart(5)}  stars ${[0, 1, 2, 3].map((k) => r.filter((x) => starsFor(x.s.score) === k).length).join('/')}  outs ${med(r.map((x) => x.s.outs))}  combo ${med(r.map((x) => x.s.bestCombo))}  falls ${(r.reduce((a, x) => a + x.fell, 0) / n).toFixed(1)}  lasted ${med(r.map((x) => Math.round(x.s.t)))} s, full ${Math.round((100 * r.filter((x) => x.s.t >= 75).length) / n)}%  first out ${med(r.map((x) => x.firstOut)).toFixed(1)} s  first fuse ${med(r.map((x) => x.firstFuse)).toFixed(0)} s  fusions ${med(r.map((x) => x.s.fusions))}  falls by ${JSON.stringify(r.reduce((a, x) => (Object.entries(x.why).forEach(([k, v]) => (a[k] = (a[k] ?? 0) + v)), a), {} as Record<string, number>))}`,
      );
    }
}

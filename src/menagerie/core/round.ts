import { FAMILIES, type Egg, type Family, type GameEvent, type State } from './types';
import { T_ROUND, TUNE, rngFor } from './tune';
import { bearRarity, cleanGenome, cloneGenome, rollRarity, wildGenome } from './genome';
import { creatureById } from './game';
import { STARS, TEAM, type Result, type Ticket } from '../shove/link';

export type BankResult =
  | { ok: true; events: GameEvent[]; stars: number; eggs: number[]; fused: number | null }
  | { ok: false; error: string };

/** a ticket for the next round with these creatures, in drop-in order */
export function bookRound(s: State, team: number[]): Ticket | { error: string } {
  const need = Math.min(TEAM, s.creatures.length);
  if (need < 1) return { error: 'Hatch a creature first' };
  if (team.length !== need) return { error: need === TEAM ? `Pick ${TEAM} creatures` : `Pick ${need}` };
  if (new Set(team).size !== team.length) return { error: 'Pick each creature once' };
  const members = team.map((id) => creatureById(s, id));
  if (members.some((c) => !c)) return { error: 'No such creature' };
  const seed = Math.floor(rngFor(s.seed, T_ROUND, s.rounds).next() * 4294967296);
  return { n: s.rounds, seed, team: [...team], genomes: members.map((c) => cloneGenome(c!.genome)), names: s.seed };
}

/** pays a finished round back to the island: wild eggs by stars, the fused creature as an egg, families met */
export function bankRound(s: State, r: Result): BankResult {
  if (r.daily) return { ok: false, error: 'Daily rounds pay nothing to the island' };
  if (r.n !== s.rounds) return { ok: false, error: 'That round was already counted' };
  const n = s.rounds++;
  const met = (Array.isArray(r.met) ? r.met : []).filter((f, i, a) => FAMILIES.includes(f) && a.indexOf(f) === i);
  const pool: Family[] = met.length ? met : s.known;
  const stars = Number.isFinite(r.stars) ? Math.max(0, Math.min(STARS.length, Math.floor(r.stars))) : 0;
  const events: GameEvent[] = [];
  const eggs: Egg[] = [];
  for (let k = 0; k < stars; k++) {
    const rng = rngFor(s.seed, T_ROUND, n, k);
    const g = wildGenome(rng, pool[k % pool.length]);
    eggs.push({ id: s.nextId++, genome: bearRarity(g, rollRarity(rng, TUNE.wildOdds), rng), hatchAt: s.t + TUNE.eggHatch, from: 'round' });
  }
  const fusedGenome = r.fused ? cleanGenome(r.fused) : null;
  const fused = fusedGenome ? { id: s.nextId++, genome: fusedGenome, hatchAt: s.t + TUNE.eggHatch, from: 'round' as const } : null;
  if (fused) eggs.push(fused);
  s.eggs.push(...eggs);
  const fams = [...met, ...eggs.flatMap((e) => (e.genome.chimera ? [e.genome.family, e.genome.chimera] : [e.genome.family]))];
  for (const f of fams) {
    if (s.known.includes(f)) continue;
    s.known.push(f);
    events.push({ k: 'family', t: s.t, family: f });
  }
  return { ok: true, events, stars, eggs: eggs.map((e) => e.id), fused: fused?.id ?? null };
}

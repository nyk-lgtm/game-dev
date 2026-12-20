// starter teams on tier-1 expeditions: how often they limp home and what they bring back
import { autoRun } from '../../src/menagerie/core/expedition';
import { newGame } from '../../src/menagerie/core';
import { ELEMENTS } from '../../src/menagerie/core/types';

const N = Number(process.argv[2] ?? 300);
const tier = Number(process.argv[3] ?? 1);
let limped = 0, eggs = 0, ess = 0, genes = 0, stops = 0, wins = 0;
for (let i = 0; i < N; i++) {
  const s = newGame(1000 + i);
  const g = s.eggs[0].genome;
  const r = autoRun(1000 + i, 0, [g, g, g], ELEMENTS[i % ELEMENTS.length], tier, s.known);
  if (r.limped) limped++;
  eggs += r.loot.eggs.length;
  ess += r.loot.essence;
  genes += r.loot.genes.length;
  stops += r.stops;
  wins += r.wins;
}
const f = (x: number) => (x / N).toFixed(2);
console.log(`tier ${tier}: limped ${f(limped * 100)}% · stops ${f(stops)} · wins ${f(wins)} · essence ${f(ess)} · genes ${f(genes)} · eggs ${f(eggs)}`);

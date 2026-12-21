import type { Genome } from '../core/types';
import type { CreatureRig, EggRig } from './api';
import { makeEgg } from './creature-egg';
import { makeRig } from './creature-rig';

export { createShowcase, eggPortrait, portrait } from './creature-stage';
export { applyLight as setCreatureLight, saveLight as creatureLight, type LightPreset } from './creature-mat';

/** a creature scene object about 1 unit tall, feet at y = 0, facing +z */
export function buildCreature(g: Genome): CreatureRig {
  return makeRig(g);
}

/** an egg about 0.72 units tall resting on y = 0 */
export function buildEgg(g: Genome): EggRig {
  return makeEgg(g);
}

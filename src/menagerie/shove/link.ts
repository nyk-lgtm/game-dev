// how the island and a round hand over: the island writes a ticket and opens the round page,
// the round writes its result and goes back, and only the island ever changes the island's save
import type { Family, Genome, Trait } from '../core/types';

export const TEAM = 3;
/** score for one, two and three stars; the bots score about novice 2-3k, human 2.5-5k, good 3-5.6k */
export const STARS = [1200, 2500, 4000];

export interface Ticket {
  /** the island's round counter when this round was booked; a result only counts against the same n */
  n: number;
  seed: number;
  /** creature ids, in the order they drop in */
  team: number[];
  genomes: Genome[];
  /** YYYY-MM-DD for the daily round, which uses its own fixed team and pays nothing to the island */
  daily?: string;
  /** the island's seed, so the round names creatures as the island does */
  names?: number;
}

export interface Result {
  n: number;
  daily?: string;
  score: number;
  stars: number;
  outs: number;
  fusions: number;
  bestCombo: number;
  /** the last creature fused in the round; it comes home as an egg */
  fused: Genome | null;
  /** families shoved off, most first; the island picks reward eggs from them */
  met: Family[];
}

/** keys in the shared 'menagerie.' store */
/** what a gene does in a round; gatherer and nester only work on the island */
export const GENE_INFO: Partial<Record<Trait, string>> = {
  swift: 'launches farther',
  strong: 'shoves harder',
  hardy: 'climbs back after one fall',
  tender: 'longer combo window',
  keen: 'fuses sooner',
};
/** epic and mythic creatures can use each move twice a launch */
export const EPIC_INFO = 'each move twice';

export const TICKET_KEY = 'shoveTicket';
export const RESULT_KEY = 'shoveResult';

export const starsFor = (score: number): number => STARS.filter((s) => score >= s).length;

/** each family's body move in a round, for the team picker and the round's buttons */
export const MOVE_INFO: Record<Family, { name: string; does: string }> = {
  hopper: { name: 'Leap', does: 'Jump over them and slam down' },
  glider: { name: 'Swoop', does: 'Bank onto the nearest, even out over the drop' },
  burrower: { name: 'Dig', does: 'Pass under them and burst up' },
  stalker: { name: 'Pounce', does: 'Dash again at the nearest' },
  crawler: { name: 'Curl', does: 'Roll up heavy and plough through' },
  swimmer: { name: 'Skid', does: 'Slide fast and bounce off the rim' },
  bloomer: { name: 'Bloom', does: 'Leave a bouncy flower behind' },
  drifter: { name: 'Drift', does: 'Float up, pull them in, drop' },
};

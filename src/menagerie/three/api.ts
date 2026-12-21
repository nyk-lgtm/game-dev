// contract between the 3d modules and the page; implementations live beside it
import type { Element, Genome, Rarity, Tile } from '../core/types';

/** what a creature is doing this frame; the rig blends between states */
export interface RigState {
  /** 0..1 walking speed share */
  walk: number;
  /** seconds since the last tap, undefined when never tapped */
  poke?: number;
  /** held by the finger */
  held: boolean;
  /** offline/idle doze */
  sleepy: boolean;
  /** -1..1, which way it looks along x */
  facing: number;
}

/** one creature as a scene object (creature.ts) */
export interface CreatureRig {
  root: import('three').Object3D;
  /** standing height in world units, for floats and picking */
  height: number;
  update(t: number, dt: number, s: RigState): void;
  dispose(): void;
}

/** a hatching egg (creature.ts) */
export interface EggRig {
  root: import('three').Object3D;
  /** crack 0..1 */
  update(t: number, dt: number, crack: number): void;
  dispose(): void;
}

export type GlowKind = 'good' | 'bad' | 'plain' | 'buy';

/** the island scene (world.ts); x/y are CSS px within the canvas */
export interface WorldView {
  resize(w: number, h: number, dpr: number): void;
  /** frame the camera on `shown` (owned + buyable tile indices); top/bottom = CSS px kept free for the HUD and dock */
  setTiles(tiles: Tile[], shown: number[], top: number, bottom: number): void;
  /** creatures standing on tiles; idempotent, cheap to call every frame */
  setCreatures(list: { id: number; genome: Genome; tile: number }[]): void;
  /** eggs incubating at the island's front edge */
  setEggs(list: { id: number; genome: Genome; crack: number }[]): void;
  setGlows(list: { tile: number; kind: GlowKind }[]): void;
  /** creature id following the finger, or null to drop it */
  hold(id: number | null, x: number, y: number): void;
  poke(id: number): void;
  /** one-shot effects */
  burst(kind: 'hatch' | 'place' | 'buy' | 'splice' | 'star', at: { tile?: number; id?: number }, element?: Element): void;
  render(t: number, dt: number): void;
  pickTile(x: number, y: number): number | null;
  pickCreature(x: number, y: number): number | null;
  /** where to anchor floating text over a creature or tile, in CSS px */
  screenOf(at: { tile?: number; id?: number }): { x: number; y: number } | null;
  dispose(): void;
}

/** turntable stage for the reveal and detail sheet (creature.ts) */
export interface Showcase {
  show(g: Genome, opts?: { hatch?: boolean; rarity?: Rarity }): void;
  resize(w: number, h: number, dpr: number): void;
  render(t: number, dt: number): void;
  dispose(): void;
}

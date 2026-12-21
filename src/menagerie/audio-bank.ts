import { BANKS } from './audio-bank-index';
import type { Note } from './audio-cues';
import band from './sounds/band.ogg';
import toys from './sounds/toys.ogg';

/** a stretch of a decoded bank */
export interface Take {
  buf: AudioBuffer;
  /** midi pitch at rate 1 */
  root: number;
  at: number;
  secs: number;
  gain: number;
  /** where its endless part begins, counted from the start of the take */
  loop?: number;
}

/** after a failed download, leave the network alone for this long */
const RETRY_MS = 20_000;

/** the recordings; empty until they have been fetched, so ask `covers` first */
export class Bank {
  private takes = new Map<string, Take[]>();
  private turn = 0;
  private busy: Promise<boolean> | null = null;
  private failedAt = -1e9;
  loaded = 0;

  /** fetches what is missing, small sounds first; resolves to whether everything is here; safe to call again */
  load(c: BaseAudioContext): Promise<boolean> {
    if (this.busy) return this.busy;
    if (performance.now() - this.failedAt < RETRY_MS) return Promise.resolve(false);
    this.busy = (async () => {
      try {
        for (const [i, url] of [toys, band].entries()) {
          if (i < this.loaded) continue;
          const r = await fetch(url);
          if (!r.ok) throw new Error(`${r.status}`);
          this.add(i ? 'band' : 'toys', await c.decodeAudioData(await r.arrayBuffer()));
          this.loaded = i + 1;
        }
        return true;
      } catch {
        this.failedAt = performance.now();
        this.busy = null;
        return false;
      }
    })();
    return this.busy;
  }

  private add(name: keyof typeof BANKS, buf: AudioBuffer) {
    for (const [inst, root, at, secs, gain, loop] of BANKS[name]) {
      const list = this.takes.get(inst) ?? [];
      list.push({ buf, root, at, secs, gain, loop });
      this.takes.set(inst, list);
    }
  }

  has(inst: string): boolean {
    return this.takes.has(inst);
  }

  covers(notes: Note[]): boolean {
    return notes.every((x) => this.takes.has(x.i));
  }

  /** the take nearest in pitch; takes at the same pitch are played in turn */
  pick(inst: string, n: number, turn = this.turn++): Take {
    const list = this.takes.get(inst)!;
    const near = Math.min(...list.map((x) => Math.abs(x.root - n)));
    const same = list.filter((x) => Math.abs(x.root - n) < near + 0.3);
    return same[turn % same.length];
  }
}

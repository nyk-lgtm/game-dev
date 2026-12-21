import { Rng, mixSeed } from '../shared/rng';
import { deg, type Inst, type Note } from './audio-cues';

/** open voicings with no thirds stacked against each other, so any can follow any */
const FIELDS = [
  [0, 3, 6],
  [-1, 2, 5],
  [0, 4, 7],
  [1, 3, 7],
  [-2, 1, 5],
  [2, 4, 8],
];
const VOICES: [Inst, number][] = [
  ['kalimba', 5],
  ['bell', 3],
  ['flute', 2],
  ['glass', 2],
];
/** the loose pulse the phrases lean on, in seconds */
const BEAT = 0.44;

/** writes the island's evening music as it goes: slow pads, short phrases, long rests; never the same twice */
export class Composer {
  private rng: Rng;
  private padAt = 0;
  private phraseAt = 5;
  private field = 0;
  private spot = 7;
  /** a longer hush comes round every couple of minutes */
  private hushAt: number;
  /** little tunes of the creatures on the island, quoted now and then */
  motifs: number[][] = [];

  constructor(seed: number) {
    this.rng = new Rng(mixSeed(seed, 0x6d7573));
    this.hushAt = 90 + this.rng.next() * 70;
  }

  /** every phrase and chord that begins before `until` (seconds since the music began) and wasn't returned yet */
  take(until: number): Note[] {
    const out: Note[] = [];
    // in time order, so how often it is asked never changes the tune
    while (Math.min(this.padAt, this.phraseAt) < until) this.padAt <= this.phraseAt ? this.pad(out) : this.phrase(out);
    return out.sort((a, b) => a.at - b.at);
  }

  private pad(out: Note[]) {
    const r = this.rng;
    this.field = (this.field + r.int(1, FIELDS.length - 1)) % FIELDS.length;
    const d = 15 + r.next() * 8;
    FIELDS[this.field].forEach((g, i) => out.push({ i: 'pad', at: this.padAt + i * 0.9 * r.next(), n: deg(g), v: 0.15 - i * 0.015, d, wet: 0.8 }));
    this.padAt += d * (0.58 + r.next() * 0.12);
  }

  private phrase(out: Note[]) {
    const r = this.rng;
    if (this.phraseAt > this.hushAt) {
      this.phraseAt += 16 + r.next() * 14;
      this.hushAt = this.phraseAt + 80 + r.next() * 90;
      return;
    }
    let x = r.next() * VOICES.reduce((n, v) => n + v[1], 0);
    const inst = VOICES.find((v) => (x -= v[1]) < 0)![0];
    const quote = this.motifs.length && r.next() < 0.35 ? r.pick(this.motifs) : null;
    const count = quote ? quote.length : r.int(2, 5);
    const v = 0.24 + r.next() * 0.1;
    let at = this.phraseAt;
    for (let i = 0; i < count; i++) {
      if (quote) this.spot = 5 + quote[i];
      else {
        this.spot += r.pick([-2, -1, -1, 1, 1, 2, 3]);
        if (this.spot > 12) this.spot -= 4;
        if (this.spot < 3) this.spot += 3;
        // phrases come to rest on a note of the pad
        if (i === count - 1) this.spot = 5 + ((FIELDS[this.field][r.int(0, 2)] + 10) % 5);
      }
      const long = inst === 'flute' ? 0.9 : inst === 'glass' ? 1.8 : 1.3;
      out.push({ i: inst, at, n: deg(this.spot), v: v * (inst === 'flute' ? 0.6 : 1) * (0.85 + r.next() * 0.3), d: long, pan: (r.next() - 0.5) * 0.7, wet: 1.3 });
      at += BEAT * r.pick(quote ? [1, 1, 2] : [1, 2, 2, 3]) * (0.96 + r.next() * 0.08);
    }
    this.phraseAt = at + 4 + r.next() * 9;
  }
}

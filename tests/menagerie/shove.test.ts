import { describe, expect, it } from 'vitest';
import { HZ, MOVERS, ROUND, TUNE, canFuse, launch, move, movesOf, newRound, onGround, reach, speedOf, starter, step, type Round } from '../../src/menagerie/shove/core';
import { SKILLS, playBot } from '../../scripts/menagerie/shove';

const run = (s: Round, secs: number) => {
  for (let i = 0; i < secs * HZ; i++) step(s);
};

describe('shove off', () => {
  it('replays exactly from a seed and the same play', () => {
    const a = playBot(3, 'glider', SKILLS.human).s;
    const b = playBot(3, 'glider', SKILLS.human).s;
    expect([a.score, a.outs, a.tick, a.you.x]).toEqual([b.score, b.outs, b.tick, b.you.x]);
    expect(newRound(1, starter('hopper')).tiles.every((t) => Number.isInteger(t.r))).toBe(true);
  });

  it('waits for the first launch, which can shove the first one off', () => {
    const s = newRound(4, starter('hopper'));
    run(s, 3);
    expect(s.t).toBe(0);
    expect(s.foes).toHaveLength(1);
    launch(s, Math.PI, 1);
    run(s, 2);
    expect(s.outs).toBeGreaterThanOrEqual(1);
    expect(s.you.lives).toBe(3);
  });

  it('stops where the aim says when nothing is in the way', () => {
    for (const p of [0.4, 0.6, 0.8]) {
      const s = newRound(2, starter('hopper'));
      s.foes = [];
      const r = reach(s, 0.6, p);
      launch(s, 0.6, p);
      s.spawnT = 99;
      run(s, 1.5);
      if (r.safe) expect(Math.hypot(s.you.x - r.x, s.you.z - r.z)).toBeLessThan(0.15);
      else expect(s.you.lives).toBe(2);
    }
  });

  it('fuses with another family when the meter is full, and both moves work in one launch', () => {
    const s = newRound(6, starter('hopper'));
    const b = s.foes[0];
    s.meter = TUNE.fuse[0];
    expect(canFuse(s, b)).toBe(true);
    launch(s, Math.PI, 1);
    run(s, 0.8);
    expect(movesOf(s.you.genome)).toEqual(['hopper', b.genome.family]);
    expect(s.fusions).toBe(1);
    run(s, 0.6);
    s.foes = [];
    launch(s, 0, 0.3);
    expect(move(s)).toBe('hopper');
    run(s, 0.55);
    expect(move(s)).toBe(b.genome.family);
    expect(move(s)).toBeNull();
  });

  it('never throws you off by your own move, whichever it is', () => {
    for (const f of MOVERS)
      for (let k = 0; k < 24; k++) {
        const s = newRound(k, starter(f));
        s.foes = [];
        launch(s, (k / 24) * Math.PI * 2, 0.15);
        s.spawnT = 99;
        run(s, 0.05);
        expect(onGround(s, s.you.x, s.you.z)).toBe(true);
        move(s);
        run(s, 3);
        expect(s.you.lives, `${f} ${k}`).toBe(3);
        expect(speedOf(s.you)).toBeLessThan(0.1);
      }
  });

  it('is learnable: quick first shove, and better play lasts longer', () => {
    const play = (k: keyof typeof SKILLS) => MOVERS.flatMap((f) => [1, 2, 3, 4, 5, 6].map((seed) => playBot(seed, f, SKILLS[k])));
    const [novice, good] = [play('novice'), play('good')];
    const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
    expect(mean(novice.map((r) => r.firstOut))).toBeLessThan(6);
    expect(mean(novice.map((r) => r.s.t))).toBeGreaterThan(40);
    expect(mean(good.map((r) => r.s.t))).toBeGreaterThan(mean(novice.map((r) => r.s.t)));
    expect(good.filter((r) => r.s.t >= ROUND).length).toBeGreaterThan(good.length * 0.7);
  });
});

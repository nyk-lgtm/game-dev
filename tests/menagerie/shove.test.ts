import { describe, expect, it } from 'vitest';
import { HZ, MOVERS, ROUND, TUNE, canFuse, dailyTeam, fuseNeed, launch, launchSpeed, move, movesOf, newRound, onGround, reach, speedOf, starter, starterTeam, step, tapsOf, type Mover, type Round } from '../../src/menagerie/shove/core';
import { bearRarity, rarityOf, rngFor, type Genome, type Trait } from '../../src/menagerie/core';
import { SKILLS, playBot } from '../../scripts/menagerie/shove';

const trio = (f: Mover) => [starter(f), starter(f), starter(f)];
const withGene = (g: Genome, trait: Trait, tier: number): Genome => ({ ...g, genes: [{ trait, tier }] });
const run = (s: Round, secs: number) => {
  for (let i = 0; i < secs * HZ; i++) step(s);
};

describe('shove off', () => {
  it('replays exactly from a seed and the same play', () => {
    const a = playBot(3, 'glider', SKILLS.human).s;
    const b = playBot(3, 'glider', SKILLS.human).s;
    expect([a.score, a.outs, a.tick, a.you.x]).toEqual([b.score, b.outs, b.tick, b.you.x]);
    expect(newRound(1, trio('hopper')).tiles.every((t) => Number.isInteger(t.r))).toBe(true);
  });

  it('waits for the first launch, which can shove the first one off', () => {
    const s = newRound(4, trio('hopper'));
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
      const s = newRound(2, trio('hopper'));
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
    const s = newRound(6, trio('hopper'));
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
        const s = newRound(k, trio(f));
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

  it('brings in the next of the team when one falls, and ends when all three have', () => {
    const team = starterTeam('crawler');
    const s = newRound(5, team);
    s.foes = [];
    s.spawnT = 99;
    launch(s, 0, 1);
    run(s, 2);
    expect(s.you.lives).toBe(2);
    expect(s.you.genome).toBe(team[1]);
    expect(s.over).toBe(false);
    for (const k of [0, 1]) {
      run(s, 1.2);
      launch(s, 0, 1);
      run(s, 2);
      expect(s.you.lives, `fall ${k}`).toBe(1 - k);
    }
    expect(s.over).toBe(true);
  });

  it('a hardy one is caught once, then falls like anyone', () => {
    const s = newRound(5, [withGene(starter('hopper'), 'hardy', 1), starter('glider')]);
    s.foes = [];
    s.spawnT = 99;
    launch(s, 0, 1);
    run(s, 2);
    expect([s.you.lives, s.member]).toEqual([2, 0]);
    run(s, 1.2);
    launch(s, 0, 1);
    run(s, 2);
    expect([s.you.lives, s.member]).toEqual([1, 1]);
  });

  it('genes change the round: swift launches farther, keen fuses sooner, epic taps each move twice', () => {
    const plain = newRound(1, [starter('hopper')]);
    expect(launchSpeed(newRound(1, [withGene(starter('hopper'), 'swift', 3)]))).toBeGreaterThan(launchSpeed(plain) * 1.15);
    expect(fuseNeed(newRound(1, [withGene(starter('hopper'), 'keen', 1)]))).toBe(fuseNeed(plain) - 1);
    const epic = bearRarity(starter('swimmer'), 'epic', rngFor(3));
    expect(rarityOf(epic)).toBe('epic');
    expect(tapsOf(epic)).toEqual(['swimmer', 'swimmer']);
    expect(tapsOf(starter('swimmer'))).toEqual(['swimmer']);
  });

  it('the daily team is the same all day and differs between days', () => {
    expect(dailyTeam(11)).toEqual(dailyTeam(11));
    expect(dailyTeam(11)).not.toEqual(dailyTeam(12));
    expect(new Set(dailyTeam(11).map((g) => g.family)).size).toBe(3);
  });

  it('a bloom kicks a walker back, a skid bounces off the rim, a drift pulls them in', () => {
    const s = newRound(3, trio('bloomer'));
    s.spawnT = 99;
    const b = s.foes[0];
    launch(s, Math.PI, 0.3);
    run(s, 0.1);
    move(s);
    expect(s.blooms).toHaveLength(1);
    const f = s.blooms[0];
    Object.assign(b, { x: f.x, z: f.z - 1.2, vx: 0, vz: 3, mode: 'walk' });
    run(s, 0.5);
    expect(b.vz).toBeLessThan(0);

    const k = newRound(3, trio('swimmer'));
    k.foes = [];
    k.spawnT = 99;
    launch(k, 0, 0.2);
    run(k, 0.05);
    move(k);
    let bounced = false;
    for (let i = 0; i < 2 * HZ; i++) {
      step(k);
      bounced ||= k.ev.some((e) => e.k === 'bounce');
      k.ev.length = 0;
    }
    expect(bounced).toBe(true);
    expect(k.you.lives).toBe(3);

    const d = newRound(3, trio('drifter'));
    d.spawnT = 99;
    const c = d.foes[0];
    Object.assign(d.you, { x: 0, z: -2 });
    Object.assign(c, { x: 0, z: -4.1 });
    launch(d, Math.PI, 0.15);
    run(d, 0.02);
    move(d);
    run(d, 0.6);
    expect(Math.hypot(c.x - d.you.x, c.z - d.you.z)).toBeLessThan(1.6);
  });
});

import { describe, expect, it } from 'vitest';
import { BREW, Brew, usesFor, type Grade } from '../src/client/looktest/brew.ts';
import { HERB_KINDS, POTIONS, mixOf, type HerbKind } from '../src/client/looktest/potions.ts';

/** Plays a brew. `wander`: how far the stirring strays. `late`: how many seconds each press is off. `pushes`: how often to gamble. */
function play(a: HerbKind, b: HerbKind, wander: number, late: number, pushes: number, seed = 1): Brew {
  let n = seed;
  const random = () => { n = (n * 16807) % 2147483647; return n / 2147483647; };
  const brew = new Brew(mixOf(a, b), [a, b], random), errors = new Map<object, number>();
  let speed = 0, stray = 0;
  for (let i = 0; i < 60 * 40 && !brew.grade; i += 1) {
    if (i % 15 === 0) stray = (random() * 2 - 1) * wander;
    speed += ((brew.zone + stray) * BREW.fast * brew.dir - speed) * 0.25;
    brew.update(1 / 60, speed);
    const beat = brew.next;
    if (beat && !errors.has(beat)) errors.set(beat, (random() * 2 - 1) * late);
    if (beat && brew.t >= beat.at + errors.get(beat)!) brew.press(beat.key);
    if (brew.phase === 'choose' && brew.t > 0.3) { if (brew.round < pushes) brew.push(); else brew.bottle(); }
  }
  return brew;
}
const pair = (i: number): [HerbKind, HerbKind] => [HERB_KINDS[i % 4]!, HERB_KINDS[(i >> 2) % 4]!];
describe('look test brewing', () => {
  it('makes a different potion from every pair of herbs', () => {
    expect(new Set(HERB_KINDS.flatMap((a, i) => HERB_KINDS.slice(i).map((b) => mixOf(a, b).id))).size).toBe(10);
    expect(mixOf('bog', 'ember')).toBe(mixOf('ember', 'bog'));
  });
  it('climbs one grade per clean round, for every pair', () => {
    for (let i = 0; i < 16; i += 1) for (const [pushes, grade] of [[0, 'B'], [1, 'A'], [2, 'S']] as const) expect(play(...pair(i), 0, 0, pushes).grade, `${pair(i)} ${pushes}`).toBe(grade);
  });
  it('is over quickly when bottled early, and stirring well makes it quicker', () => {
    const times = Array.from({ length: 16 }, (_, i) => play(...pair(i), 0, 0, 0).clock);
    expect(Math.max(...times)).toBeLessThan(6.5);
    expect(play('moss', 'moss', 0, 0, 0).clock).toBeLessThan(play('moss', 'moss', 0.5, 0, 0).clock);
  });
  it('spoils a brew that nobody stirs or catches', () => {
    const brew = new Brew(POTIONS.fire, ['ember', 'ember']);
    for (let i = 0; i < 60 * 40 && !brew.grade; i += 1) brew.update(1 / 60, 0);
    expect(brew.grade).toBe('D');
  });
  it('boils over to a C when a push goes wrong, however good it was', () => {
    const brew = new Brew(POTIONS.heal, ['moss', 'moss'], () => 0.5);
    const beatIt = (skip: boolean) => { while (brew.phase === 'beat') { const b = brew.next; if (b && !skip && brew.t >= b.at) brew.press(b.key); brew.update(1 / 60, 0); } };
    while (brew.phase !== 'beat') brew.update(1 / 60, brew.zone * BREW.fast * brew.dir);
    brew.steady = false;
    beatIt(false);
    brew.update(0.2, 0);
    brew.push();
    beatIt(false);
    expect(brew.now).toBe('A');
    brew.update(0.2, 0);
    brew.push();
    beatIt(true);
    expect(brew.grade).toBe('C');
    expect(brew.boiled).toBe(true);
  });
  it('forgives one missed beat after steady stirring, and only one', () => {
    const brew = new Brew(POTIONS.heal, ['moss', 'moss'], () => 0.5);
    while (brew.phase !== 'beat') brew.update(1 / 60, brew.zone * BREW.fast * brew.dir);
    expect(brew.steady).toBe(true);
    const wrong = () => { const b = brew.next!; while (brew.t < b.at) brew.update(1 / 60, 0); brew.press((b.key + 1) % 4); return b.hit; };
    expect(wrong()).toBe('good');
    expect(wrong()).toBe('miss');
  });
  it('bottles itself if the player hesitates, and quick brewing gives a plain B', () => {
    const brew = play('moss', 'root', 0, 0, 0);
    expect(brew.grade).toBe('B');
    const quick = new Brew(POTIONS.acid, ['ember', 'bog'], Math.random, true);
    for (let i = 0; i < 120 && !quick.grade; i += 1) quick.update(1 / 60, 0);
    expect(quick.grade).toBe('B');
    expect(quick.clock).toBeLessThan(1);
  });
  it('makes pushing a real gamble', () => {
    const tally = (wander: number, late: number, pushes: number) => {
      const list = Array.from({ length: 240 }, (_, i) => play(...pair(i), wander, late, pushes, i * 97 + 5).grade!), out: Record<string, number> = {};
      for (const g of list) out[g] = (out[g] ?? 0) + 1;
      return { out, worth: list.reduce((n, g) => n + ({ D: 0.5, C: 1, B: 1.5, A: 2.5, S: 4 } as Record<Grade, number>)[g], 0) / list.length };
    };
    for (const [name, wander, late] of [['rough', 0.3, 0.17], ['fair', 0.18, 0.13], ['sharp', 0.1, 0.1]] as const) console.log(name, [0, 1, 2].map((p) => { const r = tally(wander, late, p); return `push ${p}: ${JSON.stringify(r.out)} worth x${r.worth.toFixed(2)}`; }).join(' | '));
    expect(tally(0.3, 0.17, 2).worth).toBeLessThan(tally(0.3, 0.17, 0).worth * 1.25);
    expect(tally(0.1, 0.1, 2).worth).toBeGreaterThan(tally(0.1, 0.1, 0).worth);
  });
  it('turns grades into uses, never fewer than one', () => {
    expect(usesFor(POTIONS.strong, 'D')).toBe(1);
    expect(usesFor(POTIONS.acid, 'S')).toBe(POTIONS.acid.uses * 4);
  });
});

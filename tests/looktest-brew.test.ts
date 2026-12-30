import { describe, expect, it } from 'vitest';
import { BREW, Brew, gradeOf, usesFor } from '../src/client/looktest/brew.ts';
import { HERB_KINDS, POTIONS, mixOf, type HerbKind } from '../src/client/looktest/potions.ts';

/** Plays a brew. `wander` is how far the stirring strays, `late` how many seconds each press is off. */
function play(a: HerbKind, b: HerbKind, wander: number, late: number, seed = 1): Brew {
  let n = seed;
  const random = () => { n = (n * 16807) % 2147483647; return n / 2147483647; };
  const brew = new Brew(mixOf(a, b), [a, b], random), errors = Array.from({ length: 8 }, () => (random() * 2 - 1) * late);
  let speed = 0, stray = 0;
  for (let i = 0; i < 60 * 30 && !brew.grade; i += 1) {
    if (i % 15 === 0) stray = (random() * 2 - 1) * wander;
    speed += ((brew.zone + stray) * BREW.fast * brew.dir - speed) * 0.25;
    brew.update(1 / 60, speed);
    const beat = brew.next, k = brew.beats.indexOf(beat!);
    if (beat && brew.t >= beat.at + errors[k]!) brew.press(beat.key);
  }
  return brew;
}
describe('look test brewing', () => {
  it('makes a different potion from every pair of herbs', () => {
    const made = HERB_KINDS.flatMap((a, i) => HERB_KINDS.slice(i).map((b) => mixOf(a, b).id));
    expect(new Set(made).size).toBe(10);
    expect(mixOf('bog', 'ember')).toBe(mixOf('ember', 'bog'));
  });
  it('spoils a brew that nobody stirs or catches', () => {
    const brew = new Brew(POTIONS.fire, ['ember', 'ember']);
    for (let i = 0; i < 60 * 30 && !brew.grade; i += 1) brew.update(1 / 60, 0);
    expect(brew.grade).toBe('D');
    expect(brew.beats.every((b) => b.hit === 'miss')).toBe(true);
  });
  it('can be brewed perfectly with every pair', () => {
    for (const a of HERB_KINDS) for (const b of HERB_KINDS) expect(play(a, b, 0, 0).grade, `${a}+${b}`).toBe('S');
  });
  it('rewards care: steady hands beat rough ones, and a perfect brew is rare', () => {
    const grades = (wander: number, late: number) => Array.from({ length: 60 }, (_, i) => play(HERB_KINDS[i % 4]!, HERB_KINDS[(i >> 2) % 4]!, wander, late, i * 97 + 5));
    const mean = (list: Brew[]) => list.reduce((n, x) => n + x.score, 0) / list.length;
    const rough = grades(0.3, 0.2), fair = grades(0.16, 0.11), sharp = grades(0.08, 0.06);
    expect(mean(rough)).toBeLessThan(mean(fair));
    expect(mean(fair)).toBeLessThan(mean(sharp));
    expect(fair.filter((x) => x.grade === 'S').length).toBeLessThan(6);
    const tally = (l: Brew[]) => ['S', 'A', 'B', 'C', 'D'].map((g) => `${g}${l.filter((x) => x.grade === g).length}`).join(' ');
    console.log('rough', tally(rough), '| fair', tally(fair), '| sharp', tally(sharp));
  });
  it('counts a wrong button or a wild press as a miss, and stirring backwards as nothing', () => {
    const brew = new Brew(POTIONS.heal, ['moss', 'moss']);
    while (brew.phase !== 'beat') brew.update(1 / 60, -9);
    expect(brew.stirred).toEqual([0, 0]);
    const b = brew.next!;
    while (brew.t < b.at) brew.update(1 / 60, 0);
    brew.press((b.key + 1) % 4);
    expect(b.hit).toBe('miss');
  });
  it('turns grades into uses, never fewer than one', () => {
    expect(gradeOf(1).times).toBeGreaterThan(gradeOf(0.5).times * 3);
    expect(usesFor(POTIONS.strong, 'D')).toBe(1);
    expect(usesFor(POTIONS.acid, 'S')).toBe(POTIONS.acid.uses * 4);
  });
});

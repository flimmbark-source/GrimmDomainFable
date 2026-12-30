/**
 * One brew, played by hand. Each herb is stirred in turn, and each fights back
 * in its own way; then the reaction is caught on the beat. No drawing here.
 */
import type { HerbKind, Potion } from './potions.ts';

export type Grade = 'S' | 'A' | 'B' | 'C' | 'D';
export type Hit = 'perfect' | 'good' | 'miss';
/** Share of the best possible score needed, and what it does to the uses. */
export const GRADES: { grade: Grade; from: number; times: number }[] = [
  { grade: 'S', from: 0.95, times: 4 }, { grade: 'A', from: 0.8, times: 2.5 }, { grade: 'B', from: 0.6, times: 1.5 }, { grade: 'C', from: 0.35, times: 1 }, { grade: 'D', from: -1, times: 0.5 },
];
export const gradeOf = (score: number) => GRADES.find((g) => score >= g.from)!;
export const usesFor = (p: Potion, grade: Grade, more = 1) => Math.max(1, Math.round(p.uses * GRADES.find((g) => g.grade === grade)!.times * more));

export const BREW = {
  add: 0.65, stir: 2.7, settle: 0.55, lead: 1.0, finish: 1.7,
  /** Stirring speed, in radians a second, that pins the needle. */
  fast: 17,
  /** Seconds either side of the beat. */
  perfect: 0.04, good: 0.12,
  /** Beats, and the seconds between them: the special flasks are livelier. */
  beats: { attack: [4, 0.72], blast: [5, 0.6], escape: [5, 0.62], body: [5, 0.66] } as Record<Potion['slot'], [number, number]>,
};
/** How each herb behaves in the glass. `half` is half the width of the good band. */
export const TEMPER: Record<HerbKind, { half: number; grip: number }> = {
  ember: { half: 0.115, grip: 9 }, // leaps to a new heat without warning
  moss: { half: 0.13, grip: 8 }, // slow and kind
  bog: { half: 0.12, grip: 8 }, // turns against you half-way
  root: { half: 0.095, grip: 4.5 }, // heavy: slow to answer, and wants more and more
};
export interface Beat { at: number; key: number; hit: Hit | null; off: number }
export type Phase = 'add' | 'stir' | 'beat' | 'done';

export class Brew {
  phase: Phase = 'add';
  part = 0;
  t = 0;
  /** Seconds since the brew began. */
  clock = 0;
  /** 0..1: how fast it is being stirred the right way. */
  needle = 0;
  zone = 0.5;
  dir = 1;
  readonly beats: Beat[] = [];
  readonly stirred = [0, 0];
  score = 0;
  grade: Grade | null = null;
  /** Everything that has happened, in order. Readers keep their own place. */
  readonly events: ('plop' | 'stir' | 'turn' | 'flare' | 'beats' | Hit | 'graded' | 'over')[] = [];
  private counted = 0;
  private hot = 0;
  private aim = 0.5;
  private leapIn = 0;
  private settle = 0;
  readonly potion: Potion;
  readonly herbs: readonly [HerbKind, HerbKind];
  private readonly random: () => number;
  constructor(potion: Potion, herbs: readonly [HerbKind, HerbKind], random: () => number = Math.random) {
    this.potion = potion;
    this.herbs = herbs;
    this.random = random;
  }
  get herb(): HerbKind { return this.herbs[Math.min(1, this.part)]!; }
  get half(): number { return TEMPER[this.herb].half; }
  /** The beat that a press would be judged against. */
  get next(): Beat | null { return this.beats.find((b) => !b.hit) ?? null; }
  private go(phase: Phase): void { this.phase = phase; this.t = 0; }

  /** `omega`: how fast the player is turning, in radians a second; positive is clockwise. */
  update(dt: number, omega: number): void {
    this.t += dt;
    this.clock += dt;
    const push = this.phase === 'stir' ? Math.max(0, omega * this.dir) / BREW.fast : 0;
    this.needle += (Math.min(1, push) - this.needle) * (1 - Math.exp(-TEMPER[this.herb].grip * dt));
    if (this.phase === 'add' && this.t >= BREW.add) {
      this.events.push('plop', 'stir');
      this.counted = this.hot = 0;
      this.settle = BREW.settle;
      this.dir = 1;
      this.aim = this.zone = this.herb === 'root' ? 0.42 : 0.5;
      this.leapIn = 0.8;
      this.go('stir');
    } else if (this.phase === 'stir') this.stir(dt);
    else if (this.phase === 'beat') {
      for (const b of this.beats) if (!b.hit && this.t > b.at + BREW.good) this.judge(b, 'miss', BREW.good);
      if (this.beats.every((b) => b.hit) && this.t > this.beats[this.beats.length - 1]!.at + 0.3) this.finish();
    } else if (this.phase === 'done' && this.t >= BREW.finish) this.events.push('over');
  }
  private stir(dt: number): void {
    const u = this.t / BREW.stir;
    if (this.herb === 'ember') {
      this.leapIn -= dt;
      if (this.leapIn <= 0) {
        const to = 0.32 + this.random() * 0.5;
        this.aim = Math.abs(to - this.aim) < 0.16 ? (this.aim > 0.57 ? this.aim - 0.24 : this.aim + 0.24) : to;
        this.leapIn = 0.8;
        this.settle = Math.max(this.settle, 0.24);
        this.events.push('flare');
      }
    } else if (this.herb === 'moss') this.aim = 0.52 + Math.sin(this.t * 2.1) * 0.12;
    else if (this.herb === 'bog') {
      this.aim = 0.5 + Math.sin(this.t * 2.6 + 1) * 0.09;
      if (this.dir > 0 && u > 0.5) { this.dir = -1; this.needle = 0; this.settle = 0.5; this.events.push('turn'); }
    } else this.aim = 0.42 + u * 0.36;
    this.zone += (this.aim - this.zone) * (1 - Math.exp(-14 * dt));
    this.settle -= dt;
    if (this.settle <= 0) {
      const off = Math.abs(this.needle - this.zone) / this.half;
      // Full marks near the middle, fading to nothing a little outside the band.
      this.hot += dt * Math.max(0, Math.min(1, 1 - (off - 0.4) / 0.9));
      this.counted += dt;
    }
    this.stirred[this.part] = this.counted ? this.hot / this.counted : 0;
    if (this.t < BREW.stir) return;
    if (this.part === 0) { this.part = 1; this.go('add'); return; }
    const [n, gap] = BREW.beats[this.potion.slot];
    let at = BREW.lead;
    for (let i = 0; i < n; i += 1) {
      this.beats.push({ at, key: Math.floor(this.random() * 4), hit: null, off: 0 });
      // The last beats come in a rush.
      at += gap * (i >= n - 3 ? 0.78 : 1);
    }
    this.go('beat');
    this.events.push('beats');
  }
  press(key: number): void {
    if (this.phase !== 'beat') return;
    const b = this.next;
    if (!b || this.t < b.at - 0.4) return; // far too early to mean anything
    const off = this.t - b.at, late = Math.abs(off);
    this.judge(b, key !== b.key || late > BREW.good ? 'miss' : late <= BREW.perfect ? 'perfect' : 'good', off);
  }
  private judge(b: Beat, hit: Hit, off: number): void {
    b.hit = hit;
    b.off = off;
    this.events.push(hit);
  }
  private finish(): void {
    const beats = this.beats.reduce((n, b) => n + (b.hit === 'perfect' ? 1 : b.hit === 'good' ? 0.6 : 0), 0) / this.beats.length;
    this.score = (this.stirred[0]! + this.stirred[1]!) * 0.25 + beats * 0.5;
    this.grade = gradeOf(this.score).grade;
    this.go('done');
    this.events.push('graded');
  }
}

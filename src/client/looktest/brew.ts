/**
 * One brew, played by hand. Stir until it catches, hit the beat, then choose:
 * bottle what you have, or push it for the next grade and risk it all boiling
 * over. No drawing here.
 */
import type { HerbKind, Potion } from './potions.ts';

export type Grade = 'S' | 'A' | 'B' | 'C' | 'D';
export type Hit = 'perfect' | 'good' | 'miss';
/** Worst to best, with what each does to the uses. */
export const LADDER: readonly { grade: Grade; times: number }[] = [{ grade: 'D', times: 0.5 }, { grade: 'C', times: 1 }, { grade: 'B', times: 1.5 }, { grade: 'A', times: 2.5 }, { grade: 'S', times: 4 }];
export const timesOf = (g: Grade) => LADDER.find((l) => l.grade === g)!.times;
export const usesFor = (p: Potion, grade: Grade, more = 1) => Math.max(1, Math.round(p.uses * timesOf(grade) * more));

export const BREW = {
  add: 0.32,
  /** Seconds to catch if stirred well the whole time, and how long before it goes on regardless. */
  stir: 2, limit: 7, settle: 0.35, lead: 0.72, tail: 0.18, choose: 2.6, finish: 1.05, quick: 0.55,
  /** Stirring speed, in radians a second, that pins the needle. */
  fast: 17,
  /** Seconds either side of the beat. Each push leaves less room. */
  perfect: 0.045, good: [0.125, 0.105, 0.085],
  /** Beats in each round, and the seconds between them. Every push is longer and faster. */
  rounds: [[3, 0.56], [4, 0.47], [5, 0.4]] as readonly (readonly [number, number])[],
  /** Extra uses for every perfect beat. */
  perfectBonus: 0.06,
};
/** How each herb behaves in the glass. `half` is half the width of the good band. */
export const TEMPER: Record<HerbKind, { half: number; grip: number }> = {
  ember: { half: 0.125, grip: 10 }, // leaps to a new heat without warning
  moss: { half: 0.15, grip: 9 }, // slow and kind
  bog: { half: 0.135, grip: 9 }, // turns against you
  root: { half: 0.115, grip: 5.5 }, // heavy: slow to answer, and wants more and more
};
export interface Beat { at: number; key: number; hit: Hit | null; off: number }
export type Phase = 'add' | 'stir' | 'beat' | 'choose' | 'done';
export type Happening = 'plop' | 'stir' | 'turn' | 'flare' | 'catch' | 'beats' | Hit | 'saved' | 'climb' | 'push' | 'boil' | 'graded' | 'over';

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
  /** 0..1: how near the stirring is to catching. */
  fill = 0;
  /** Never let it wander: one missed beat will be forgiven. */
  steady = true;
  round = 0;
  level = 1;
  perfects = 0;
  beats: Beat[] = [];
  grade: Grade | null = null;
  boiled = false;
  /** Everything that has happened, in order. Readers keep their own place. */
  readonly events: Happening[] = [];
  private astray = 0;
  private aim = 0.5;
  private leapIn = 0.7;
  private settle = 0;
  readonly potion: Potion;
  readonly herbs: readonly [HerbKind, HerbKind];
  readonly quick: boolean;
  private readonly random: () => number;
  constructor(potion: Potion, herbs: readonly [HerbKind, HerbKind], random: () => number = Math.random, quick = false) {
    this.potion = potion;
    this.herbs = herbs;
    this.random = random;
    this.quick = quick;
  }
  get herb(): HerbKind { return this.herbs[Math.min(1, this.part)]!; }
  get half(): number { return TEMPER[this.herb].half; }
  get bonus(): number { return 1 + this.perfects * BREW.perfectBonus; }
  /** Room for error on this round's beats. */
  get room(): number { return BREW.good[this.round]!; }
  /** The grade it would be bottled at now. */
  get now(): Grade { return LADDER[this.level]!.grade; }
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
      this.events.push('plop');
      if (this.part === 0) { this.part = 1; this.go('add'); return; }
      if (this.quick) { this.level = 2; this.finish(); return; }
      this.part = 0;
      this.settle = BREW.settle;
      this.aim = this.zone = this.herb === 'root' ? 0.4 : 0.5;
      this.go('stir');
      this.events.push('stir');
    } else if (this.phase === 'stir') this.stir(dt);
    else if (this.phase === 'beat') {
      for (const b of this.beats) if (!b.hit && this.t > b.at + this.room) this.judge(b, 'miss', this.room);
      if (this.beats.every((b) => b.hit) && this.t > this.beats[this.beats.length - 1]!.at + BREW.tail) this.weigh();
    } else if (this.phase === 'choose' && this.t >= BREW.choose) this.finish();
    else if (this.phase === 'done' && this.t >= BREW.finish) this.events.push('over');
  }
  private stir(dt: number): void {
    // The first herb rules the first half, the second takes over from there.
    if (this.part === 0 && this.fill >= 0.5) { this.part = 1; this.settle = 0.28; this.leapIn = 0.6; this.dir = 1; if (this.herb === 'bog') this.turn(); else this.events.push('flare'); }
    const u = this.part ? (this.fill - 0.5) * 2 : this.fill * 2;
    if (this.herb === 'ember') {
      this.leapIn -= dt;
      if (this.leapIn <= 0) {
        const to = 0.32 + this.random() * 0.46;
        this.aim = Math.abs(to - this.aim) < 0.16 ? (this.aim > 0.55 ? this.aim - 0.24 : this.aim + 0.24) : to;
        this.leapIn = 0.75;
        this.settle = Math.max(this.settle, 0.24);
        this.events.push('flare');
      }
    } else if (this.herb === 'moss') this.aim = 0.52 + Math.sin(this.clock * 2.1) * 0.12;
    else if (this.herb === 'bog') {
      this.aim = 0.5 + Math.sin(this.clock * 2.6) * 0.09;
      if (this.part === 0 && this.dir > 0 && u > 0.45) this.turn();
    } else this.aim = 0.4 + u * 0.34;
    this.zone += (this.aim - this.zone) * (1 - Math.exp(-14 * dt));
    this.settle -= dt;
    const off = Math.abs(this.needle - this.zone) / this.half;
    const good = Math.max(0, Math.min(1, 1 - (off - 0.5) / 0.9));
    this.fill = Math.min(1, this.fill + (dt / BREW.stir) * good);
    if (this.settle <= 0) { this.astray = off > 1.15 ? this.astray + dt : Math.max(0, this.astray - dt); if (this.astray > 0.45) this.steady = false; }
    if (this.fill < 1 && this.t < BREW.limit) return;
    if (this.fill < 0.6) { this.level = 0; this.steady = false; }
    this.events.push('catch');
    this.startRound();
  }
  private turn(): void { this.dir = -1; this.needle = 0; this.settle = 0.45; this.events.push('turn'); }
  private startRound(): void {
    const [n, gap] = BREW.rounds[this.round]!, k = this.potion.slot === 'attack' ? 1.08 : 1;
    let was = -1;
    this.beats = Array.from({ length: n }, (_, i) => {
      let key = Math.floor(this.random() * 4);
      if (key === was && this.random() < 0.6) key = (key + 1) % 4;
      was = key;
      return { at: BREW.lead + i * gap * k, key, hit: null, off: 0 };
    });
    this.go('beat');
    this.events.push('beats');
  }
  press(key: number): void {
    if (this.phase !== 'beat') return;
    const b = this.next;
    if (!b || this.t < b.at - 0.3) return; // far too early to mean anything
    const off = this.t - b.at, late = Math.abs(off);
    this.judge(b, key !== b.key || late > this.room ? 'miss' : late <= BREW.perfect ? 'perfect' : 'good', off);
  }
  private judge(b: Beat, hit: Hit, off: number): void {
    b.off = off;
    if (hit === 'miss' && this.steady) { this.steady = false; b.hit = 'good'; this.events.push('saved'); return; }
    b.hit = hit;
    if (hit === 'perfect') this.perfects += 1;
    this.events.push(hit);
  }
  /** A clean round climbs one grade. A missed beat ends it: early on that costs nothing, later it costs the lot. */
  private weigh(): void {
    const missed = this.beats.filter((b) => b.hit === 'miss').length;
    if (!missed) {
      this.level += 1;
      this.events.push('climb');
      if (this.level >= 4 || this.round >= BREW.rounds.length - 1) this.finish(); else this.go('choose');
      return;
    }
    if (this.round > 0) { this.level = 1; this.boiled = true; this.events.push('boil'); } else if (missed === this.beats.length) this.level = 0;
    this.finish();
  }
  bottle(): void { if (this.phase === 'choose') this.finish(); }
  push(): void {
    if (this.phase !== 'choose' || this.t < 0.12) return;
    this.round += 1;
    this.events.push('push');
    this.startRound();
  }
  private finish(): void {
    this.grade = this.now;
    this.go('done');
    this.events.push('graded');
  }
}

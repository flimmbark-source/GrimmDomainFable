/**
 * The lie of the land: a camp in the middle of a dark wood, three guarded
 * places round it, old roads between them, and one gate home. Layout only;
 * main.ts builds it and ambush.ts plays it.
 */
import type { FoeKind } from './foes.ts';
import type { HerbKind } from './potions.ts';
import { noise3, smooth } from './shapes.ts';

export interface Place { x: number; z: number }
/** Half the width of the ground she can walk on, and of the ground that is drawn. */
export const HALF = 48, EDGE = 68;
export const CAMP: Place = { x: 0, z: 0 }, GATE: Place = { x: -24.5, z: 27 };
export type SiteId = 'chapel' | 'stones' | 'graves';
export const SITES: readonly (Place & { id: SiteId; name: string; r: number })[] = [
  { id: 'chapel', name: 'Sunken Chapel', x: 33, z: -33, r: 9 },
  { id: 'stones', name: 'Drowned Stones', x: -36, z: -31, r: 9 },
  { id: 'graves', name: 'Old Graveyard', x: 37, z: 25, r: 9 },
];
/** Left by someone who did not come back. Off the roads, so only a wanderer finds them. */
export const CACHES: readonly Place[] = [{ x: -42.5, z: 6 }, { x: 5, z: -29 }, { x: 13, z: 25 }];

const ROADS: readonly (readonly (readonly [number, number])[])[] = [
  [[-29, 32], [-24, 26.5], [-17, 17], [-9, 9], [-3.5, 5], [2, 2.4], [5, -3.5], [8.6, -8], [15, -17], [22, -26], [33, -33]],
  [[-9, 9], [-18, 5], [-25, -4], [-28, -17], [-36, -31]],
  [[8.6, -8], [19, -6], [27, 1], [30, 13], [37, 25]],
  [[-36, -31], [-23, -41], [-6, -39], [12, -42], [33, -33]],
  [[33, -33], [43, -18], [40, -2], [42, 12], [37, 25]],
  [[37, 25], [24, 36], [6, 34], [-10, 37], [-24, 26.5]],
];
/** Smooth curve through the points, sampled about every 0.7 m. */
function curve(points: readonly (readonly [number, number])[]): Place[] {
  const out: Place[] = [], P = (i: number) => points[Math.max(0, Math.min(points.length - 1, i))]!;
  for (let i = 0; i < points.length - 1; i += 1) {
    const [a, b, c, d] = [P(i - 1), P(i), P(i + 1), P(i + 2)], n = Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / 0.7);
    for (let k = 0; k < n; k += 1) {
      const t = k / n, f = (j: 0 | 1) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t);
      out.push({ x: f(0), z: f(1) });
    }
  }
  const e = points[points.length - 1]!;
  out.push({ x: e[0], z: e[1] });
  return out;
}
export const roads: readonly Place[][] = ROADS.map(curve);

// Distances and heights are worked out once on a grid, because they are asked for thousands of times a frame.
const STEP = 0.4, SIDE = Math.ceil((EDGE * 2) / STEP) + 2;
function grid(value: (x: number, z: number) => number): (x: number, z: number) => number {
  const g = new Float32Array(SIDE * SIDE);
  for (let j = 0; j < SIDE; j += 1) for (let i = 0; i < SIDE; i += 1) g[j * SIDE + i] = value(i * STEP - EDGE, j * STEP - EDGE);
  return (x, z) => {
    const u = Math.max(0, Math.min(SIDE - 1.001, (x + EDGE) / STEP)), v = Math.max(0, Math.min(SIDE - 1.001, (z + EDGE) / STEP)), i = u | 0, j = v | 0, a = u - i, b = v - j, c = j * SIDE + i;
    return (g[c]! * (1 - a) + g[c + 1]! * a) * (1 - b) + (g[c + SIDE]! * (1 - a) + g[c + SIDE + 1]! * a) * b;
  };
}
const FAR = 6;
/** Metres to the nearest road, up to six. */
export const roadDistance = (() => {
  const g = new Float32Array(SIDE * SIDE).fill(FAR), reach = Math.ceil(FAR / STEP);
  for (const road of roads) for (const p of road) {
    const ci = Math.round((p.x + EDGE) / STEP), cj = Math.round((p.z + EDGE) / STEP);
    for (let j = Math.max(0, cj - reach); j <= Math.min(SIDE - 1, cj + reach); j += 1) for (let i = Math.max(0, ci - reach); i <= Math.min(SIDE - 1, ci + reach); i += 1) {
      const d = Math.hypot(i * STEP - EDGE - p.x, j * STEP - EDGE - p.z);
      if (d < g[j * SIDE + i]!) g[j * SIDE + i] = d;
    }
  }
  return grid((x, z) => g[Math.round((z + EDGE) / STEP) * SIDE + Math.round((x + EDGE) / STEP)]!);
})();
export const siteDistance = (x: number, z: number) => Math.min(...SITES.map((s) => Math.hypot(s.x - x, s.z - z)));
export const heightAt = grid((x, z) => {
  const open = Math.min(Math.hypot(x, z), siteDistance(x, z) + 1.5, Math.hypot(x - GATE.x, z - GATE.z) + 4);
  return noise3(x * 0.16, 0, z * 0.16) * 0.55 + noise3(x * 0.5, 3, z * 0.5) * 0.14 + smooth(9, 22, open) * 1.9 * smooth(1.5, 4, roadDistance(x, z));
});

/** Enemies who live in the wood. They keep to their place until something draws them out. */
export interface Post extends Place { crew: Partial<Record<FoeKind, number>>; r: number; site?: SiteId }
export const POSTS: readonly Post[] = [
  { ...SITES[0]!, r: 6, crew: { thrall: 4, shield: 2, archer: 1 }, site: 'chapel' },
  { ...SITES[1]!, r: 6, crew: { thrall: 4, archer: 2, priest: 1 }, site: 'stones' },
  { ...SITES[2]!, r: 6, crew: { thrall: 3, hound: 3 }, site: 'graves' },
  { x: -25, z: -5, r: 3, crew: { thrall: 2 } }, { x: 25, z: -1, r: 3, crew: { hound: 2 } }, { x: 19, z: -22, r: 3, crew: { thrall: 2 } },
  { x: -10, z: -39, r: 3, crew: { thrall: 2, archer: 1 } }, { x: 12, z: -42, r: 3, crew: { thrall: 1, shield: 1 } }, { x: 41, z: -4, r: 3, crew: { thrall: 2, archer: 1 } },
  { x: 14, z: 35, r: 3, crew: { hound: 2, thrall: 1 } }, { x: -9, z: 36.5, r: 3, crew: { thrall: 2 } },
];
/** Where herbs grow. Further out they are richer, and each place favours its own. */
export interface Patch extends Place { from: number; to: number; n: number; kinds: readonly HerbKind[]; pluck: number }
export const PATCHES: readonly Patch[] = [
  { ...CAMP, from: 5, to: 15, n: 8, kinds: ['ember', 'moss', 'bog', 'root'], pluck: 2 },
  { x: 33, z: -33, from: 4, to: 14, n: 7, kinds: ['moss', 'moss', 'ember'], pluck: 3 },
  { x: -36, z: -31, from: 4, to: 14, n: 7, kinds: ['bog', 'bog', 'moss'], pluck: 3 },
  { x: 37, z: 25, from: 4, to: 14, n: 7, kinds: ['root', 'root', 'ember'], pluck: 3 },
  { x: -26, z: -8, from: 0, to: 9, n: 3, kinds: ['bog', 'root', 'ember'], pluck: 2 },
  { x: 25, z: -4, from: 0, to: 9, n: 3, kinds: ['ember', 'root', 'moss'], pluck: 2 },
  { x: 0, z: -36, from: 0, to: 14, n: 5, kinds: ['moss', 'bog', 'ember'], pluck: 3 },
  { x: 2, z: 32, from: 0, to: 14, n: 4, kinds: ['root', 'ember', 'bog'], pluck: 2 },
];

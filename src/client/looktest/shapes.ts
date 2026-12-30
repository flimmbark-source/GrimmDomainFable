/**
 * Shape builders for the Dark Wood look test: crooked trunks, painted-leaf
 * crowns, rounded rocks and worn masonry. Everything is smooth shaded and
 * textured; vertex colour only adds the painted light and dark (dark roots,
 * mossy tops) on top of the texture.
 */
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type Rng = () => number;
export function rng(seed: number): Rng {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const between = (r: Rng, a: number, b: number) => a + (b - a) * r();
export const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Cheap smooth 3D noise in -1..1. */
export function noise3(x: number, y: number, z: number): number {
  const h = (i: number, j: number, k: number) => {
    let n = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 2147483647 ^ 0x5bd1e995);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 2147483648 - 1;
  };
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const f = (t: number) => t * t * (3 - 2 * t);
  const u = f(x - xi), v = f(y - yi), w = f(z - zi);
  const l = THREE.MathUtils.lerp;
  return l(
    l(l(h(xi, yi, zi), h(xi + 1, yi, zi), u), l(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), u), v),
    l(l(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), u), l(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), u), v), w);
}

export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
  if (!merged) throw new Error('look test: geometries do not match');
  return merged;
}

export interface LimbOptions {
  sides?: number;
  /** Depth of the lengthwise ridges, as a share of the radius. */
  ridge?: number;
  /** Rings per metre. */
  detail?: number;
  /** Metres of limb per texture repeat. */
  texture?: number;
  shade?: (p: THREE.Vector3, normal: THREE.Vector3) => THREE.Color;
}

/** A tapering, ridged limb following a curve. */
export function limb(points: THREE.Vector3[], radius: (t: number) => number, o: LimbOptions = {}): THREE.BufferGeometry {
  const sides = o.sides ?? 12;
  const ridge = o.ridge ?? 0.12;
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const rings = Math.max(5, Math.ceil(curve.getLength() * (o.detail ?? 1.7)));
  const frames = curve.computeFrenetFrames(rings, false);
  const length = curve.getLength();
  const pos: number[] = [], uv: number[] = [], index: number[] = [];
  const around = Math.max(1, Math.round((radius(0.15) * 6.28) / (o.texture ?? 2)));
  for (let i = 0; i <= rings; i += 1) {
    const t = i / rings;
    const c = curve.getPointAt(t);
    const n = frames.normals[i]!, b = frames.binormals[i]!;
    for (let j = 0; j <= sides; j += 1) {
      const a = (j / sides) * Math.PI * 2;
      const wave = Math.sin(a * 5 + t * 5) * 0.6 + Math.sin(a * 3 - t * 3 + 1) * 0.7;
      const r = radius(t) * (1 + ridge * wave);
      pos.push(c.x + (n.x * Math.cos(a) + b.x * Math.sin(a)) * r, c.y + (n.y * Math.cos(a) + b.y * Math.sin(a)) * r,
        c.z + (n.z * Math.cos(a) + b.z * Math.sin(a)) * r);
      uv.push((j / sides) * around, (t * length) / (o.texture ?? 2));
      if (i < rings && j < sides) {
        const p = i * (sides + 1) + j, q = p + sides + 1;
        index.push(p, p + 1, q, p + 1, q + 1, q);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  // Close the seam in the lighting.
  const nor = g.getAttribute('normal') as THREE.BufferAttribute;
  for (let i = 0; i <= rings; i += 1) {
    const p = i * (sides + 1), q = p + sides;
    const v = new THREE.Vector3(nor.getX(p) + nor.getX(q), nor.getY(p) + nor.getY(q), nor.getZ(p) + nor.getZ(q)).normalize();
    nor.setXYZ(p, v.x, v.y, v.z);
    nor.setXYZ(q, v.x, v.y, v.z);
  }
  paint(g, o.shade ?? (() => new THREE.Color(1, 1, 1)));
  return g;
}

export function paint(g: THREE.BufferGeometry, shade: (p: THREE.Vector3, n: THREE.Vector3) => THREE.Color): void {
  const pos = g.getAttribute('position'), nor = g.getAttribute('normal');
  const out = new Float32Array(pos.count * 3);
  const p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 1) {
    shade(p.fromBufferAttribute(pos, i), n.fromBufferAttribute(nor, i)).toArray(out, i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(out, 3));
}

const BARK_DARK = new THREE.Color(0.2, 0.2, 0.27);
const BARK_LIGHT = new THREE.Color(1, 0.95, 0.9);
const MOSS = new THREE.Color(0.5, 0.88, 0.5);
/** Dark at the roots, lighter up high, moss on whatever faces the sky. */
function barkShade(height: number) {
  return (p: THREE.Vector3, n: THREE.Vector3) => {
    const c = BARK_DARK.clone().lerp(BARK_LIGHT, 0.25 + 0.75 * smooth(-0.1, height * 0.45, p.y));
    const moss = smooth(0.1, 0.75, n.y + noise3(p.x * 1.6, p.y * 1.6, p.z * 1.6) * 0.45) * (1 - smooth(height * 0.4, height * 0.8, p.y));
    return c.lerp(MOSS, moss * 0.8);
  };
}

export interface TreeShape { wood: THREE.BufferGeometry; crown: THREE.BufferGeometry | null }
export interface TreeOptions { height: number; girth: number; crook: number; branches: number; crown: number; bare?: boolean; claws?: boolean }

export function tree(seed: number, o: TreeOptions): TreeShape {
  const r = rng(seed);
  const shade = barkShade(o.height);
  const wood: THREE.BufferGeometry[] = [], crown: THREE.BufferGeometry[] = [];
  const lean = r() * 6.28;
  const trunk: THREE.Vector3[] = [new THREE.Vector3(0, -0.4, 0)];
  let x = 0, z = 0;
  for (let i = 1; i <= 5; i += 1) {
    const side = lean + (i % 2 ? 0 : Math.PI * 0.8) + between(r, -0.5, 0.5);
    x += Math.cos(side) * o.crook * between(r, 0.5, 1);
    z += Math.sin(side) * o.crook * between(r, 0.5, 1);
    trunk.push(new THREE.Vector3(x, (o.height * 0.74 * i) / 5, z));
  }
  const flare = (t: number) => o.girth * (0.36 + 0.64 * (1 - t) ** 1.3 + 0.75 * Math.exp(-t * 13));
  wood.push(limb(trunk, flare, { sides: 13, ridge: 0.13, shade }));
  const spine = new THREE.CatmullRomCurve3(trunk, false, 'centripetal');

  // Clawed roots gripping the ground.
  const roots = 6 + Math.floor(r() * 3);
  for (let i = 0; i < roots; i += 1) {
    const a = (i / roots) * 6.28 + between(r, -0.3, 0.3);
    const len = o.girth * between(r, 2.8, 4.8);
    const bend = between(r, -0.6, 0.6);
    const at = (d: number, y: number, k: number) => new THREE.Vector3(Math.cos(a + bend * k) * d, y, Math.sin(a + bend * k) * d);
    wood.push(limb([at(o.girth * 0.3, o.girth * 1.7, 0), at(o.girth * 1.15, o.girth * 0.75, 0.1), at(len * 0.6, o.girth * 0.28, 0.5), at(len * 0.85, o.girth * 0.05, 0.9), at(len, -o.girth * 0.5, 1.2)],
      (t) => o.girth * 0.42 * (1 - t * 0.78), { sides: 6, ridge: 0.1, shade }));
  }

  const clumpAt = (p: THREE.Vector3, size: number) => crown.push(leafClump(r, p, size));
  for (let i = 0; i < o.branches; i += 1) {
    const t = o.bare ? between(r, 0.35, 0.98) : 0.52 + (0.46 * i) / o.branches;
    const start = spine.getPointAt(t);
    const a = lean + i * 2.4 + between(r, -0.4, 0.4);
    const len = o.height * between(r, 0.3, 0.46) * (1.25 - t * 0.6);
    const droop = o.bare ? between(r, -0.05, 0.4) : between(r, 0.1, 0.5);
    const kink = between(r, -0.9, 0.9);
    const p = (d: number, up: number, k: number) => start.clone().add(new THREE.Vector3(Math.cos(a + kink * k) * d, up, Math.sin(a + kink * k) * d));
    const path = [start.clone(), p(len * 0.3, len * 0.2, 0.1), p(len * 0.62, len * (0.24 + droop * 0.4), 0.7), p(len, len * (0.2 + droop), 0.4)];
    const thick = flare(t) * 0.62;
    wood.push(limb(path, (u) => thick * (1 - u * 0.82), { sides: 6, ridge: 0.08, shade }));
    if (o.bare) {
      for (let k = 0; k < 3; k += 1) {
        const from = new THREE.CatmullRomCurve3(path).getPointAt(between(r, 0.45, 0.95));
        const b = a + between(r, -1.4, 1.4), l = len * between(r, 0.25, 0.5);
        wood.push(limb([from, from.clone().add(new THREE.Vector3(Math.cos(b) * l * 0.5, l * 0.2, Math.sin(b) * l * 0.5)), from.clone().add(new THREE.Vector3(Math.cos(b + 0.5) * l, l * between(r, 0, 0.7), Math.sin(b + 0.5) * l))],
          (u) => thick * 0.36 * (1 - u * 0.9), { sides: 4, ridge: 0, shade }));
      }
    } else {
      clumpAt(path[3]!, o.crown * between(r, 0.8, 1.1));
      clumpAt(path[2]!.clone().add(new THREE.Vector3(0, o.crown * 0.25, 0)), o.crown * between(r, 0.65, 0.9));
    }
  }
  if (!o.bare) {
    const top = trunk[5]!;
    clumpAt(top.clone().add(new THREE.Vector3(0, o.crown * 0.45, 0)), o.crown * 1.15);
    clumpAt(top.clone().add(new THREE.Vector3(o.crown * 0.6, 0, -o.crown * 0.4)), o.crown * 0.9);
  }
  return { wood: mergeVertices(merge(wood), 1e-3), crown: crown.length ? mergeVertices(merge(crown), 1e-3) : null };
}

/** A puff of painted leaf cards, lit as one round mass like classic RTS trees. */
export function leafClump(r: Rng, centre: THREE.Vector3, size: number): THREE.BufferGeometry {
  const cards: THREE.BufferGeometry[] = [];
  const n = 7;
  for (let i = 0; i < n; i += 1) {
    const up = 1 - (i / (n - 1)) * 1.25;
    const a = i * 2.4 + r() * 0.8;
    const flat = Math.sqrt(Math.max(0, 1 - up * up));
    const dir = new THREE.Vector3(Math.cos(a) * flat, up, Math.sin(a) * flat).normalize();
    const g = new THREE.PlaneGeometry(size * between(r, 1.25, 1.6), size * between(r, 1.25, 1.6), 2, 2);
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    // Cup each card so its rim folds down around the mass.
    for (let k = 0; k < pos.count; k += 1) pos.setZ(k, -0.42 * (pos.getX(k) ** 2 + pos.getY(k) ** 2) / size);
    g.rotateZ(r() * 6.28);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir));
    g.translate(centre.x + dir.x * size * 0.42, centre.y + dir.y * size * 0.32, centre.z + dir.z * size * 0.42);
    const nor = g.getAttribute('normal') as THREE.BufferAttribute;
    const p = new THREE.Vector3();
    for (let k = 0; k < pos.count; k += 1) {
      p.fromBufferAttribute(pos, k).sub(centre).multiplyScalar(1 / size);
      p.y += 0.25;
      p.normalize();
      nor.setXYZ(k, p.x, p.y, p.z);
    }
    paint(g, (q) => {
      const h = smooth(-size * 0.6, size * 0.7, q.y - centre.y);
      return new THREE.Color(0.24, 0.3, 0.42).lerp(new THREE.Color(1.08, 1.05, 0.92), h);
    });
    cards.push(g);
  }
  return merge(cards);
}

/** Boulder: chunky planes with softened edges. */
export function rock(seed: number, size: THREE.Vector3, detail = 6): THREE.BufferGeometry {
  const r = rng(seed);
  const g = new THREE.IcosahedronGeometry(1, detail);
  const cuts = Array.from({ length: 13 }, () => ({
    n: new THREE.Vector3(between(r, -1, 1), between(r, -0.7, 1), between(r, -1, 1)).normalize(), d: between(r, 0.6, 0.86) }));
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 1) {
    p.fromBufferAttribute(pos, i);
    for (const c of cuts) {
      const over = p.dot(c.n) - c.d;
      if (over > 0) p.addScaledVector(c.n, -over * 0.94);
    }
    p.addScaledVector(p.clone().normalize(), noise3(p.x * 2.5 + seed, p.y * 2.5, p.z * 2.5) * 0.05);
    pos.setXYZ(i, p.x * size.x, p.y * size.y, p.z * size.z);
  }
  smoothNormals(g);
  paint(g, (q, n) => shadeStone(q.y / size.y * 0.5 + 0.5, n, q));
  return g;
}

/** Smooth lighting across an unindexed mesh by averaging normals at shared points. */
export function smoothNormals(g: THREE.BufferGeometry): void {
  g.computeVertexNormals();
  const pos = g.getAttribute('position'), nor = g.getAttribute('normal') as THREE.BufferAttribute;
  const sums = new Map<string, THREE.Vector3>();
  const key = (i: number) => `${Math.round(pos.getX(i) * 500)},${Math.round(pos.getY(i) * 500)},${Math.round(pos.getZ(i) * 500)}`;
  for (let i = 0; i < pos.count; i += 1) {
    const k = key(i), v = sums.get(k) ?? new THREE.Vector3();
    v.x += nor.getX(i); v.y += nor.getY(i); v.z += nor.getZ(i);
    sums.set(k, v);
  }
  for (let i = 0; i < pos.count; i += 1) {
    const v = sums.get(key(i))!.clone().normalize();
    nor.setXYZ(i, v.x, v.y, v.z);
  }
}

function shadeStone(h: number, n: THREE.Vector3, p: THREE.Vector3): THREE.Color {
  const c = new THREE.Color(0.28, 0.3, 0.4).lerp(new THREE.Color(1.12, 1.08, 1), smooth(-0.05, 0.85, h));
  const moss = smooth(0.35, 0.95, n.y + noise3(p.x * 1.3 + 9, p.y * 1.3, p.z * 1.3) * 0.5);
  return c.lerp(new THREE.Color(0.55, 0.85, 0.5), moss * 0.55);
}

/** One worn building stone: rounded, dented, with a lighter painted rim. */
export function block(r: Rng, w: number, h: number, d: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d, 4, 3, 4).toNonIndexed();
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const seed = r() * 90;
  const bevel = Math.min(w, h, d) * 0.2;
  const half = new THREE.Vector3(w / 2, h / 2, d / 2);
  const p = new THREE.Vector3(), core = new THREE.Vector3();
  const rim = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i += 1) {
    p.fromBufferAttribute(pos, i);
    core.set(THREE.MathUtils.clamp(p.x, -half.x + bevel, half.x - bevel), THREE.MathUtils.clamp(p.y, -half.y + bevel, half.y - bevel), THREE.MathUtils.clamp(p.z, -half.z + bevel, half.z - bevel));
    const out = p.clone().sub(core);
    const axes = Number(Math.abs(out.x) > 1e-4) + Number(Math.abs(out.y) > 1e-4) + Number(Math.abs(out.z) > 1e-4);
    rim[i] = axes > 1 ? 1 : 0;
    if (out.lengthSq() > 0) out.normalize().multiplyScalar(bevel);
    p.copy(core).add(out);
    p.addScaledVector(p.clone().normalize(), noise3(p.x * 2 + seed, p.y * 2, p.z * 2 + seed) * bevel * 0.7);
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  smoothNormals(g);
  const tone = between(r, 0.8, 1.12);
  let i = 0;
  paint(g, (q, n) => {
    const c = shadeStone(q.y / h + 0.5, n, q).multiplyScalar(tone * (1 + 0.32 * rim[i]! * Math.max(0, n.y + 0.4)));
    i += 1;
    return c;
  });
  return g;
}

/** Plain lit part (planks, cloth) with a vertical painted gradient. */
export function part(g: THREE.BufferGeometry, low: THREE.Color, high: THREE.Color): THREE.BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g;
  flat.computeBoundingBox();
  const b = flat.boundingBox!;
  paint(flat, (p) => low.clone().lerp(high, smooth(b.min.y, b.max.y, p.y)));
  return flat;
}

/**
 * The hunting pack for the look test: Scout, Thrall and Brute. Built like the
 * Alchemist, as painted parts on bones, but each type is made once and copied,
 * and every enemy draws with just two materials.
 */
import * as THREE from 'three';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { ball, tone, tube, turned } from './alchemist.ts';
import { bakeCharacter } from './bake.ts';
import { texture } from './materials.ts';
import { merge, smooth } from './shapes.ts';

export type FoeKind = 'scout' | 'thrall' | 'brute';
export type FoeAct = 'move' | 'attack' | 'horn' | 'stagger' | 'dead';
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const NAMES = ['body', 'torso', 'head', 'legL', 'legR', 'armL', 'armR', 'elbowL', 'elbowR', 'prop'] as const;
type Name = (typeof NAMES)[number];

const dye = (g: THREE.BufferGeometry, hex: number, lift = 1) => {
  const c = new THREE.Color(hex);
  return tone(g, c.clone().multiply(new THREE.Color(0.3, 0.3, 0.42)), c.clone().multiplyScalar(1.45 * lift));
};
let hide: THREE.Texture | null = null;
function skinMaterial(): THREE.MeshLambertMaterial {
  hide ??= texture('hide');
  const m = new THREE.MeshLambertMaterial({ map: hide, vertexColors: true });
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', `
      float edge = pow(1.0 - clamp(dot(normalize(vNormal), normalize(vViewPosition)), 0.0, 1.0), 2.4);
      totalEmissiveRadiance += vec3(0.3, 0.12, 0.1) * edge + diffuseColor.rgb * 0.12;`);
  };
  return m;
}
const glowing = () => new THREE.MeshBasicMaterial({ vertexColors: true });

interface Rig { root: THREE.Group; bones: Record<Name, THREE.Bone>; add(at: Name, ...parts: THREE.BufferGeometry[]): void; lit(at: Name, g: THREE.BufferGeometry, hex: number, gain?: number): void }
function rig(size: { hip: number; stance: number; torso: number; neck: [number, number]; shoulder: [number, number]; elbow: number }): Rig {
  const root = new THREE.Group();
  const bones = {} as Record<Name, THREE.Bone>;
  const bone = (name: Name, parent: THREE.Object3D, x: number, y: number, z: number) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    bones[name] = b;
  };
  bone('body', root, 0, 0, 0);
  bone('legL', bones.body, -size.stance, size.hip, 0);
  bone('legR', bones.body, size.stance, size.hip, 0);
  bone('torso', bones.body, 0, size.hip + size.torso, 0);
  bone('head', bones.torso, 0, size.neck[0], size.neck[1]);
  bone('armL', bones.torso, -size.shoulder[0], size.shoulder[1], 0);
  bone('armR', bones.torso, size.shoulder[0], size.shoulder[1], 0);
  bone('elbowL', bones.armL, 0, -size.elbow, 0);
  bone('elbowR', bones.armR, 0, -size.elbow, 0);
  bone('prop', bones.elbowL, 0, -size.elbow, 0.02);
  const cover = skinMaterial();
  return {
    root, bones,
    add: (at, ...parts) => bones[at].add(new THREE.Mesh(merge(parts), cover)),
    lit: (at, g, hex, gain = 1.6) => bones[at].add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(gain) }))),
  };
}
const torus = (r: number, w: number, x: number, y: number, z: number) => new THREE.TorusGeometry(r, w, 5, 14).rotateX(1.571).translate(x, y, z);

function buildScout(): THREE.Group {
  const r = rig({ hip: 0.5, stance: 0.13, torso: 0.1, neck: [0.42, 0.16], shoulder: [0.24, 0.32], elbow: 0.27 });
  const skin = 0x9a6a4a, rag = 0x9a2f2a, strap = 0x4a3424;
  for (const leg of ['legL', 'legR'] as const) r.add(leg, dye(tube([V(0, 0, 0), V(0, -0.2, 0.07), V(0, -0.42, 0)], 0.075, 0.05), skin), dye(ball(0, -0.45, 0.08, 0.075, 0.05, 0.16), skin));
  r.add('torso', dye(ball(0, 0.18, 0.02, 0.25, 0.3, 0.2), rag), dye(turned([[0.3, -0.2], [0.27, -0.05], [0.2, 0.06]], 12), rag), dye(torus(0.235, 0.035, 0, 0.02, 0.01), strap),
    dye(turned([[0.36, 0.2], [0.3, 0.32], [0.17, 0.44], [0.12, 0.46]], 12), rag, 1.15));
  // Huge ears and eyes: made to notice you.
  r.add('head', dye(ball(0, 0.13, 0.03, 0.22, 0.19, 0.21), skin), dye(ball(0, 0.03, 0.16, 0.13, 0.08, 0.12), skin), dye(tube([V(0, 0.1, 0.2), V(0, 0.06, 0.33), V(0, 0.0, 0.38)], 0.05, 0.02), skin, 1.2),
    ...[-1, 1].flatMap((s) => [dye(tube([V(s * 0.16, 0.16, -0.02), V(s * 0.38, 0.28, -0.08), V(s * 0.62, 0.42, -0.2)], 0.09, 0.01), skin, 1.1)]),
    dye(ball(0, 0.2, -0.05, 0.225, 0.17, 0.2), rag));
  for (const s of [-1, 1]) {
    r.lit('head', ball(s * 0.095, 0.15, 0.19, 0.075, 0.085, 0.05), 0xffd23a, 1.7);
    r.lit('head', ball(s * 0.09, 0.145, 0.236, 0.024, 0.045, 0.016), 0x140a08, 1);
  }
  for (const [a, e] of [['armL', 'elbowL'], ['armR', 'elbowR']] as const) {
    r.add(a, dye(tube([V(0, 0.02, 0), V(0, -0.27, 0)], 0.06, 0.048), skin));
    r.add(e, dye(tube([V(0, 0, 0), V(0, -0.24, 0.02)], 0.048, 0.042), skin), dye(ball(0, -0.28, 0.02, 0.07, 0.075, 0.06), skin));
  }
  // The horn.
  r.add('prop', dye(tube([V(0, 0.02, 0.02), V(0.02, -0.12, 0.1), V(0, -0.16, 0.28), V(0, -0.04, 0.44)], 0.03, 0.12), 0xd9c69a), dye(torus(0.125, 0.022, 0, 0, 0).rotateX(0.9).translate(0, -0.03, 0.45), 0xb88a36));
  return r.root;
}
function buildThrall(): THREE.Group {
  const r = rig({ hip: 0.56, stance: 0.14, torso: 0.1, neck: [0.5, 0.12], shoulder: [0.27, 0.4], elbow: 0.3 });
  const flesh = 0x7c8f78, rag = 0x54484c, sack = 0x8c7a5c;
  for (const leg of ['legL', 'legR'] as const) r.add(leg, dye(tube([V(0, 0, 0), V(0, -0.26, 0.04), V(0, -0.5, 0)], 0.09, 0.07), rag), dye(ball(0, -0.5, 0.06, 0.09, 0.065, 0.16), 0x3c302c));
  const skirt = new THREE.CylinderGeometry(0.21, 0.31, 0.36, 14, 2, true);
  const sp = skirt.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < sp.count; i += 1) if (sp.getY(i) < -0.1) sp.setY(i, sp.getY(i) + 0.09 * Math.sin(i * 2.6));
  r.add('torso', dye(ball(0, 0.24, 0, 0.27, 0.34, 0.2), rag), dye(skirt.translate(0, -0.06, 0), rag, 1.1), dye(tube([V(-0.22, 0.42, 0.1), V(0, 0.22, 0.22), V(0.2, 0.0, 0.14)], 0.035), 0x6b5030), dye(torus(0.22, 0.035, 0, 0.02, 0), 0x6b5030),
    dye(ball(-0.24, 0.46, -0.02, 0.15, 0.1, 0.15), 0x6d6f78));
  // A tied sack with holes burned for the eyes.
  r.add('head', dye(ball(0, 0.16, 0.02, 0.2, 0.225, 0.2), sack), dye(tube([V(0, 0.34, 0), V(0.04, 0.44, -0.04), V(0.13, 0.5, -0.08)], 0.075, 0.04), sack), dye(torus(0.15, 0.028, 0, 0.0, 0.01), 0x6b5030));
  for (const s of [-1, 1]) r.lit('head', ball(s * 0.075, 0.185, 0.195, 0.04, 0.03, 0.025), 0xff6a2a, 1.9);
  for (const [a, e] of [['armL', 'elbowL'], ['armR', 'elbowR']] as const) {
    r.add(a, dye(tube([V(0, 0.03, 0), V(0, -0.3, 0)], 0.075, 0.06), flesh));
    r.add(e, dye(tube([V(0, 0, 0), V(0, -0.28, 0.02)], 0.06, 0.055), flesh), dye(ball(0, -0.33, 0.02, 0.085, 0.09, 0.075), flesh), dye(torus(0.068, 0.02, 0, -0.2, 0.01), 0x6b5030));
  }
  r.add('prop', dye(tube([V(0, 0.04, -0.12), V(0, 0.03, 0.2), V(0, 0.05, 0.58)], 0.035, 0.09), 0x6d4b30), ...[0.4, 0.5].flatMap((z) => [dye(new THREE.ConeGeometry(0.028, 0.12, 5).translate(0, 0.17, z), 0x9aa0aa), dye(new THREE.ConeGeometry(0.028, 0.12, 5).rotateZ(1.9).translate(-0.11, 0.0, z), 0x9aa0aa)]));
  return r.root;
}
function buildBrute(): THREE.Group {
  const r = rig({ hip: 0.62, stance: 0.27, torso: 0.18, neck: [0.92, 0.42], shoulder: [0.7, 0.78], elbow: 0.56 });
  const hideC = 0x6d7a5a, iron = 0x6f7884, strap = 0x4c3322;
  for (const leg of ['legL', 'legR'] as const) r.add(leg, dye(tube([V(0, 0.05, 0), V(0, -0.5, 0)], 0.2, 0.15), strap), dye(ball(0, -0.52, 0.1, 0.19, 0.12, 0.27), 0x33251e));
  r.add('torso', dye(ball(0, 0.26, 0.06, 0.6, 0.52, 0.5), hideC, 1.05), dye(ball(0, 0.66, -0.02, 0.76, 0.48, 0.5), hideC), dye(turned([[0.55, -0.42], [0.58, -0.15], [0.5, 0.0]], 14), strap), dye(torus(0.55, 0.075, 0, -0.02, 0.03), strap),
    dye(new THREE.CylinderGeometry(0.17, 0.17, 0.07, 10).rotateX(1.571).translate(0, -0.02, 0.6), 0xb88a36), dye(tube([V(-0.55, 0.95, 0.2), V(-0.1, 0.62, 0.52), V(0.45, 0.1, 0.45)], 0.07), strap),
    // Iron shoulder with spikes.
    dye(ball(-0.68, 0.9, 0, 0.36, 0.27, 0.36), iron, 1.1), ...[[-0.72, 1.24, 0], [-0.95, 1.1, 0.12], [-0.5, 1.2, -0.12]].map(([x, y, z], i) => dye(new THREE.ConeGeometry(0.075, 0.3, 6).rotateZ([0.1, 0.7, -0.35][i]!).translate(x!, y!, z!), 0xcfc7b0)));
  r.add('head', dye(ball(0, 0.1, 0.02, 0.24, 0.23, 0.24), hideC, 1.1), dye(ball(0, -0.03, 0.12, 0.21, 0.13, 0.17), hideC, 1.1), dye(ball(0, 0.2, 0, 0.265, 0.19, 0.265), iron),
    ...[-1, 1].flatMap((s) => [dye(tube([V(s * 0.2, 0.26, 0), V(s * 0.45, 0.34, 0.02), V(s * 0.56, 0.6, 0.1)], 0.085, 0.012), 0xd8ccac), dye(new THREE.ConeGeometry(0.04, 0.2, 6).translate(s * 0.12, 0.08, 0.27), 0xe6dcc0)]));
  for (const s of [-1, 1]) r.lit('head', ball(s * 0.09, 0.11, 0.25, 0.04, 0.026, 0.03), 0xff4020, 2);
  for (const [a, e] of [['armL', 'elbowL'], ['armR', 'elbowR']] as const) {
    r.add(a, dye(tube([V(0, 0.08, 0), V(0, -0.25, 0.02), V(0, -0.56, 0)], 0.24, 0.18), hideC));
    r.add(e, dye(tube([V(0, 0.04, 0), V(0, -0.25, 0.02), V(0, -0.5, 0.03)], 0.19, 0.17), hideC), dye(torus(0.2, 0.05, 0, -0.36, 0.02), iron), dye(ball(0, -0.6, 0.04, 0.2, 0.19, 0.19), hideC, 1.1));
  }
  // A club that used to be a tree.
  r.add('prop', dye(tube([V(0, -0.02, -0.3), V(0, 0, 0.4), V(0, 0.08, 1.35)], 0.08, 0.25), 0x5c4030), dye(ball(0, 0.08, 1.35, 0.25, 0.25, 0.14), 0x5c4030), dye(torus(0.2, 0.04, 0, 0, 0).rotateX(1.5).translate(0, 0.05, 0.98), iron),
    ...[0, 1.6, 3.2, 4.8].map((a) => dye(new THREE.ConeGeometry(0.06, 0.24, 6).rotateZ(-a).translate(Math.sin(a) * 0.3, 0.08 + Math.cos(a) * 0.3, 1.16), 0xaab0b8)));
  return r.root;
}

const prototypes = new Map<FoeKind, THREE.Group>();
function prototype(kind: FoeKind): THREE.Group {
  let p = prototypes.get(kind);
  if (!p) {
    p = kind === 'scout' ? buildScout() : kind === 'thrall' ? buildThrall() : buildBrute();
    bakeCharacter(p, glowing());
    prototypes.set(kind, p);
  }
  return p;
}
export function warmFoes(): THREE.Group[] { return (['scout', 'thrall', 'brute'] as const).map(prototype); }

export interface FoeBody {
  root: THREE.Object3D;
  /** `u` is progress through the current act, 0..1. */
  pose(dt: number, act: FoeAct, u: number, pace: number): void;
  flash: number;
}
export function createFoe(kind: FoeKind, seed: number): FoeBody {
  const root = clone(prototype(kind));
  const cover = skinMaterial();
  root.traverse((o) => { if (o instanceof THREE.SkinnedMesh && o.material instanceof THREE.MeshLambertMaterial) o.material = cover; });
  const b = {} as Record<Name, THREE.Object3D>;
  for (const n of NAMES) b[n] = root.getObjectByName(n)!;
  const hip = b.legL.position.y;
  const heavy = kind === 'brute', sly = kind === 'scout';
  const scale = kind === 'scout' ? 1.12 : kind === 'thrall' ? 1.04 + (seed % 5) * 0.03 : 1.18;
  root.scale.setScalar(scale);
  let phase = seed * 1.7, t = seed, w = 0;
  const api: FoeBody = {
    root,
    flash: 0,
    pose(dt, act, u, pace) {
      t += dt;
      w += ((act === 'move' ? pace : 0) - w) * Math.min(1, dt * 9);
      phase += dt * (heavy ? 7 : sly ? 14 : 10) * Math.max(0.3, pace);
      const s = Math.sin(phase), c2 = Math.cos(phase * 2), breath = Math.sin(t * 2.1);
      const lift = heavy ? 0.09 : 0.06;
      b.body.position.set(0, w * lift * (1 - c2) * 0.6, 0);
      b.body.rotation.set(0, 0, w * s * (heavy ? 0.1 : 0.06));
      b.torso.rotation.set((sly ? 0.42 : heavy ? 0.12 : 0.26) + w * 0.14 + breath * 0.02, w * s * 0.16, sly ? 0 : Math.sin(t * 0.9) * 0.05);
      b.head.rotation.set((sly ? -0.62 : heavy ? -0.32 : -0.4) - w * 0.12, (1 - w) * Math.sin(t * (sly ? 1.5 : 0.7)) * (sly ? 0.65 : 0.25), Math.sin(t * 1.1) * 0.06);
      b.legL.rotation.x = -w * s * 0.8;
      b.legR.rotation.x = w * s * 0.8;
      b.legL.position.y = hip + w * Math.max(0, Math.cos(phase)) * 0.1;
      b.legR.position.y = hip + w * Math.max(0, -Math.cos(phase)) * 0.1;
      // Thralls reach for you as they run.
      const reach = kind === 'thrall' ? w * 0.75 : 0;
      b.armR.rotation.set(-reach - 0.15 - w * s * (heavy ? 0.5 : 0.35), 0, 0.16);
      b.elbowR.rotation.set(-0.45 - w * 0.3, 0, 0);
      b.armL.rotation.set(-reach * 0.5 - 0.25 + w * s * 0.4, 0, -0.18);
      b.elbowL.rotation.set(heavy ? -0.5 : -0.7, 0, 0);
      b.prop.rotation.set(heavy ? 0.55 : 0.2, 0, 0);
      if (act === 'attack') {
        const wind = smooth(0, 0.42, u), hit = smooth(0.46, 0.6, u), rest = smooth(0.7, 1, u);
        const swing = (wind - hit) * (1 - rest);
        b.armL.rotation.x = -0.25 - wind * 2.5 + hit * 2.1 + rest * 0.4;
        b.elbowL.rotation.x = -0.7 - wind * 0.5 + hit * 1.0;
        if (heavy) { b.armR.rotation.x = b.armL.rotation.x * 0.8; b.elbowR.rotation.x = b.elbowL.rotation.x; }
        b.torso.rotation.x += -swing * 0.45 + hit * (1 - rest) * 0.45;
        b.torso.rotation.y = swing * -0.35 + hit * (1 - rest) * 0.3;
        b.body.position.z = hit * (1 - rest) * 0.18;
      } else if (act === 'horn') {
        const up = smooth(0, 0.22, u) * (1 - smooth(0.92, 1, u));
        b.armL.rotation.set(-0.25 - up * 1.35, 0, -0.18 + up * 0.75);
        b.elbowL.rotation.x = -0.7 - up * 1.35;
        b.prop.rotation.x = 0.2 + up * 1.3;
        b.torso.rotation.x -= up * 0.55;
        b.head.rotation.set(-0.35 * up, 0, 0);
        b.torso.scale.setScalar(1 + up * 0.05 * Math.sin(t * 40));
      } else if (act === 'stagger') {
        const k = Math.sin(Math.min(1, u) * Math.PI);
        b.torso.rotation.x -= k * 0.85;
        b.head.rotation.x -= k * 0.4;
        b.armL.rotation.set(-0.4 - k * 0.9, 0, -0.18 - k * 1.1);
        b.armR.rotation.set(-0.4 - k * 0.9, 0, 0.16 + k * 1.1);
        b.body.position.y += k * 0.1;
      } else if (act === 'dead') {
        const fall = smooth(0, 0.35, u);
        b.body.rotation.x = -fall * 1.45;
        b.body.position.y = fall * 0.16 + Math.sin(Math.min(1, u * 3) * Math.PI) * 0.35 - smooth(0.7, 1, u) * 1.1;
        b.armL.rotation.x = b.armR.rotation.x = -fall * 2.4;
        b.legL.rotation.x = -fall * 0.5;
      }
      api.flash = Math.max(0, api.flash - dt * 6);
      cover.emissive.setRGB(api.flash, api.flash * 0.85, api.flash * 0.6);
      const squash = api.flash * 0.22;
      root.scale.set(scale * (1 + squash), scale * (1 - squash), scale * (1 + squash));
    },
  };
  return api;
}

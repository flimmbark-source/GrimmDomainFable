/**
 * The Alchemist, first version, for the look test. Short, stout, wild-haired,
 * bent under a backpack laboratory. Built as chunky painted parts on joints,
 * the way classic RTS units were, and animated by posing those joints.
 * She stands on the origin and faces +Z.
 */
import * as THREE from 'three';
import { bakeCharacter } from './bake.ts';
import { texture } from './materials.ts';
import { between, limb, merge, paint, rng, smooth } from './shapes.ts';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const RIM = new THREE.Color(0.14, 0.22, 0.34);

/** Painted surface with a cool moonlit edge, so she reads against dark ground. */
function coat(name: string, repeatX = 1, repeatY = 1, patch?: (s: { vertexShader: string; uniforms: Record<string, THREE.IUniform> }) => void): THREE.MeshLambertMaterial {
  const map = texture(name);
  map.repeat.set(repeatX, repeatY);
  const m = new THREE.MeshLambertMaterial({ map, vertexColors: true });
  m.onBeforeCompile = (s) => {
    s.uniforms.rim = { value: RIM };
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 rim;')
      .replace('#include <emissivemap_fragment>', `
        float edge = pow(1.0 - clamp(dot(normalize(vNormal), normalize(vViewPosition)), 0.0, 1.0), 2.6);
        totalEmissiveRadiance += rim * edge * (0.3 + 0.7 * diffuseColor.rgb) + diffuseColor.rgb * 0.1;`);
    patch?.(s);
  };
  return m;
}

const LOW = new THREE.Color(0.32, 0.3, 0.42), HIGH = new THREE.Color(1.22, 1.16, 1.06);
/** Painted light: dark underneath, light on top. */
export function tone(g: THREE.BufferGeometry, low = LOW, high = HIGH): THREE.BufferGeometry {
  const f = g.index ? g.toNonIndexed() : g;
  f.computeBoundingBox();
  const { min, max } = f.boundingBox!;
  paint(f, (p, n) => low.clone().lerp(high, THREE.MathUtils.clamp(smooth(min.y, max.y, p.y) * 0.65 + (n.y * 0.5 + 0.5) * 0.4, 0, 1)));
  return f;
}
export const ball = (x: number, y: number, z: number, rx: number, ry = rx, rz = rx) => new THREE.SphereGeometry(1, 12, 8).scale(rx, ry, rz).translate(x, y, z);
export const turned = (profile: [number, number][], sides = 14) => new THREE.LatheGeometry(profile.map(([a, b]) => new THREE.Vector2(a, b)), sides);
export const tube = (points: THREE.Vector3[], from: number, to = from, sides = 7) => limb(points, (t) => from + (to - from) * t, { sides, ridge: 0, texture: 0.8, detail: 5 });

export interface Alchemist {
  root: THREE.Group;
  /** Advance the animation. `pace` is 0 standing .. 1 at full speed, negative when backing away. */
  update(dt: number, pace: number): void;
  /** `rate` speeds the throw up; `yaw` turns her upper body towards the target. */
  throwVial(rate?: number, yaw?: number, cutIn?: boolean): void;
  /** Sideways lean while strafing, -1..1. */
  lean: number;
  /** Bent low, sneaking. 0..1 */
  crouch: number;
  /** Reaching down to pick something. 0..1 */
  gather: number;
  /** Mid-throw, from wind-up to recovery. */
  readonly casting: boolean;
  /** 0 standing .. 1 knocked out. */
  fallen: number;
  /** World position of the throwing hand. */
  hand(out: THREE.Vector3): THREE.Vector3;
  /** True for one update, when the vial leaves the hand. */
  released: boolean;
}

export function createAlchemist(): Alchemist {
  const r = rng(2026);
  const stride = { value: 0 };
  const lag = { value: 0 };
  const robe = coat('robe', 1, 1);
  const skirtCoat = coat('robe', 2, 1, (s) => {
    s.uniforms.stride = stride;
    s.uniforms.lag = lag;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float stride, lag;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float low = smoothstep(0.62, 0.05, position.y);
        transformed.z += low * (stride * sign(position.x) * smoothstep(0.0, 0.2, abs(position.x)) * 0.2 - lag * 0.16);
        transformed.y += low * abs(stride) * 0.03;`);
  });
  const leather = coat('leather'), brass = coat('brass'), hair = coat('hair', 1, 1), skin = coat('skin');
  const joint = (parent: THREE.Object3D, x: number, y: number, z: number) => {
    const o = new THREE.Bone();
    o.position.set(x, y, z);
    parent.add(o);
    return o;
  };
  const add = (parent: THREE.Object3D, m: THREE.Material, ...parts: THREE.BufferGeometry[]) => {
    const mesh = new THREE.Mesh(merge(parts.map((p) => (p.getAttribute('color') ? (p.index ? p.toNonIndexed() : p) : tone(p)))), m);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  const root = new THREE.Group();
  const body = joint(root, 0, 0, 0);

  // ---- Legs: mostly boots -------------------------------------------------
  const legs = [-1, 1].map((side) => {
    const leg = joint(body, side * 0.18, 0.5, 0);
    add(leg, leather,
      tone(turned([[0.1, -0.42], [0.145, -0.34], [0.13, -0.2], [0.17, -0.12], [0.18, -0.09], [0.14, -0.08]], 14)),
      tone(ball(0, -0.41, 0.075, 0.135, 0.105, 0.22)), tone(ball(0, -0.42, 0.24, 0.1, 0.085, 0.09)));
    return leg;
  });

  // ---- Robe -----------------------------------------------------------------
  const hips = joint(body, 0, 0, 0);
  const skirt = new THREE.CylinderGeometry(0.33, 0.52, 0.6, 40, 6, true).translate(0, 0.42, 0);
  const sp = skirt.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < sp.count; i += 1) {
    const a = Math.atan2(sp.getX(i), sp.getZ(i)), low = smooth(0.72, 0.1, sp.getY(i));
    const fold = 1 + low * (0.075 * Math.sin(a * 9) + 0.04 * Math.sin(a * 5 + 1));
    const ragged = low > 0.97 ? 0.05 * Math.sin(a * 13) + 0.04 * Math.sin(a * 29) : 0;
    sp.setXYZ(i, sp.getX(i) * fold, sp.getY(i) + ragged, sp.getZ(i) * fold * 0.94);
  }
  skirt.computeVertexNormals();
  skirtCoat.side = THREE.DoubleSide;
  add(hips, skirtCoat, tone(skirt, new THREE.Color(0.36, 0.3, 0.46)));

  // ---- Torso --------------------------------------------------------------------
  const torso = joint(body, 0, 0.68, 0);
  add(torso, robe, tone(turned([[0.3, -0.06], [0.41, 0.03], [0.44, 0.16], [0.4, 0.31], [0.32, 0.44], [0.23, 0.53], [0.14, 0.57], [0, 0.58]], 14).scale(1, 1, 0.92)),
    // Rolled collar and a shoulder cape, thrown back.
    tone(new THREE.TorusGeometry(0.21, 0.075, 8, 22).rotateX(1.45).translate(0, 0.52, 0.02)),
    tone(turned([[0.5, 0.27], [0.47, 0.36], [0.37, 0.47], [0.2, 0.55]], 14).scale(1, 1, 0.9)));
  // Leather apron, belt and chest strap.
  const apron = new THREE.CylinderGeometry(0.455, 0.53, 0.62, 16, 5, true, -0.62, 1.24).translate(0, -0.18, 0.012).scale(1, 1, 0.94);
  leather.side = THREE.DoubleSide;
  add(torso, leather, tone(apron), tone(new THREE.TorusGeometry(0.435, 0.05, 8, 30).rotateX(1.571).scale(1, 1.35, 0.94).translate(0, 0.03, 0)),
    tube([V(-0.3, 0.44, 0.2), V(-0.08, 0.3, 0.41), V(0.2, 0.1, 0.43), V(0.4, 0.02, 0.2)], 0.042));
  add(torso, brass, tone(new THREE.TorusGeometry(0.075, 0.024, 6, 14).translate(0, 0.03, 0.46)));

  // ---- Bottles -------------------------------------------------------------------------
  const glass = (colour: number) => new THREE.MeshLambertMaterial({ color: colour, emissive: colour, emissiveIntensity: 0.16, vertexColors: true });
  const brew = { green: glass(0x4fc02c), amber: glass(0xf08a1c), rose: glass(0xc93a86), blue: glass(0x2f93d6) };
  const shine = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const flask = (parent: THREE.Object3D, m: THREE.Material, size: number, x: number, y: number, z: number, tall = 1) => {
    const o = joint(parent, x, y, z);
    add(o, m, tone(turned([[0, 0], [0.7, 0.05], [1, 0.45], [1, 0.8 * tall], [0.62, 1.25 * tall], [0.3, 1.5 * tall], [0.3, 1.9 * tall], [0, 1.9 * tall]], 14).scale(size, size, size), new THREE.Color(0.16, 0.18, 0.3), new THREE.Color(1.5, 1.5, 1.35)));
    add(o, leather, tone(new THREE.CylinderGeometry(size * 0.3, size * 0.24, size * 0.4, 8).translate(0, size * 2.02 * tall, 0), new THREE.Color(0.9, 0.8, 0.7), new THREE.Color(1.5, 1.35, 1.15)),
      tone(new THREE.TorusGeometry(size * 0.34, size * 0.09, 6, 12).rotateX(1.571).translate(0, size * 1.62 * tall, 0)));
    const glint = new THREE.Mesh(ball(-size * 0.62, size * 0.95 * tall, size * 0.62, size * 0.13, size * 0.28, size * 0.08), shine);
    o.add(glint);
    return o;
  };
  const belt = [flask(torso, brew.rose, 0.075, -0.38, -0.16, 0.26), flask(torso, brew.blue, 0.065, 0.42, -0.14, 0.18, 1.2), flask(torso, brew.amber, 0.06, 0.47, -0.13, -0.02)];

  // ---- Head --------------------------------------------------------------------------------
  const neck = joint(torso, 0, 0.6, 0.05);
  const head = joint(neck, 0, 0.02, 0);
  const warm = new THREE.Color(0.62, 0.42, 0.44), bright = new THREE.Color(1.12, 1.06, 1);
  add(head, skin, tone(ball(0, 0.23, 0, 0.27, 0.265, 0.26), warm, bright), tone(ball(0, 0.1, 0.07, 0.2, 0.13, 0.18), warm, bright),
    tone(ball(-0.13, 0.14, 0.18, 0.085, 0.07, 0.06), new THREE.Color(1, 0.5, 0.45), new THREE.Color(1.15, 0.8, 0.74)), tone(ball(0.13, 0.14, 0.18, 0.085, 0.07, 0.06), new THREE.Color(1, 0.5, 0.45), new THREE.Color(1.15, 0.8, 0.74)),
    tone(ball(0, 0.185, 0.29, 0.066, 0.06, 0.09), new THREE.Color(0.95, 0.5, 0.45), new THREE.Color(1.2, 0.95, 0.88)),
    tone(ball(-0.28, 0.2, 0, 0.045, 0.085, 0.06), warm, bright), tone(ball(0.28, 0.2, 0, 0.045, 0.085, 0.06), warm, bright));
  const white = new THREE.MeshLambertMaterial({ color: 0xf4ead6, emissive: 0x4a4640 }), ink = new THREE.MeshLambertMaterial({ color: 0x1d1420 });
  const eyes: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    const eye = joint(head, s * 0.095, 0.255, 0.232);
    eye.add(new THREE.Mesh(ball(0, 0, 0, 0.056, 0.062, 0.035), white));
    const dot = new THREE.Mesh(ball(-s * 0.008, -0.004, 0.026, 0.026, 0.03, 0.016), ink);
    eye.add(dot);
    eyes.push(eye);
    add(head, hair, tube([V(s * 0.035, 0.32, 0.262), V(s * 0.1, 0.355, 0.25), V(s * 0.185, 0.33, 0.2)], 0.032, 0.014, 7));
  }
  // A lopsided grin.
  head.add(new THREE.Mesh(tube([V(-0.085, 0.085, 0.232), V(0, 0.062, 0.252), V(0.105, 0.1, 0.224)], 0.014, 0.014, 6), ink));
  // Hair like a small explosion, tied in a knot.
  const tufts: THREE.BufferGeometry[] = [tone(ball(0, 0.32, -0.045, 0.285, 0.23, 0.265))];
  for (let i = 0; i < 22; i += 1) {
    const a = (i / 22) * 6.28 + between(r, -0.12, 0.12), front = Math.cos(a);
    if (front > 0.72) continue;
    const y = 0.3 + between(r, -0.12, 0.14), len = between(r, 0.2, 0.36);
    const at = (d: number, up: number, twist: number) => V(Math.sin(a + twist) * d, y + up, Math.cos(a + twist) * d - 0.03);
    tufts.push(tone(tube([at(0.19, 0, 0), at(0.29, 0.05, 0.12), at(0.25 + len * 0.6, 0.09, 0.3), at(0.22 + len, between(r, -0.02, 0.24), 0.36)], 0.088, 0.008, 7)));
  }
  tufts.push(tone(ball(0.02, 0.6, -0.12, 0.125, 0.115, 0.125)));
  for (const a of [0.4, 2, 3.7, 5.2]) tufts.push(tone(tube([V(0.02, 0.62, -0.12), V(0.02 + Math.sin(a) * 0.11, 0.72, -0.12 + Math.cos(a) * 0.11), V(0.02 + Math.sin(a) * 0.22, 0.75, -0.12 + Math.cos(a) * 0.2)], 0.05, 0.006, 6)));
  add(head, hair, ...tufts);
  // Brass goggles pushed up on her forehead, and a quill through the knot.
  add(head, leather, tone(new THREE.TorusGeometry(0.283, 0.026, 6, 28).rotateX(1.35).translate(0, 0.38, -0.02)));
  const lens = new THREE.MeshLambertMaterial({ color: 0x2fd0c2, emissive: 0x1aa79c, emissiveIntensity: 0.9 });
  for (const s of [-1, 1]) {
    const frame = new THREE.TorusGeometry(0.074, 0.027, 8, 18).rotateX(-0.62).rotateY(s * 0.28).translate(s * 0.098, 0.445, 0.228);
    add(head, brass, tone(frame, new THREE.Color(0.55, 0.45, 0.45), new THREE.Color(1.3, 1.25, 1.1)));
    head.add(new THREE.Mesh(ball(0, 0, 0, 0.066, 0.066, 0.026).rotateX(-0.62).rotateY(s * 0.28).translate(s * 0.098, 0.445, 0.228), lens));
  }
  head.add(new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.38, 5).scale(1, 1, 0.25).rotateZ(-1.05).translate(-0.17, 0.72, -0.13), new THREE.MeshLambertMaterial({ color: 0xe9d9b4, emissive: 0x3a2c1a })));

  // ---- Arms: big gloves --------------------------------------------------------------------------
  const arms = [-1, 1].map((side): Arm => {
    const shoulder = joint(torso, side * 0.36, 0.4, 0.02);
    add(shoulder, robe, tone(ball(0, -0.01, 0, 0.15, 0.14, 0.15)), tone(tube([V(0, 0, 0), V(side * 0.02, -0.16, 0), V(side * 0.01, -0.3, 0)], 0.125, 0.12)));
    const elbow = joint(shoulder, side * 0.01, -0.29, 0);
    add(elbow, robe, tone(turned([[0.18, -0.24], [0.19, -0.22], [0.13, -0.06], [0.12, 0.03], [0, 0.06]], 14)));
    const hand = joint(elbow, 0, -0.29, 0);
    const fingers: THREE.BufferGeometry[] = [tone(turned([[0.12, 0.06], [0.135, 0.1], [0.1, 0.0]], 14)), tone(ball(0, -0.06, 0, 0.115, 0.11, 0.125))];
    for (const f of [-0.075, 0, 0.075]) fingers.push(tone(tube([V(side * -0.01, -0.11, f), V(side * -0.02, -0.19, f * 1.1), V(side * -0.065, -0.225, f)], 0.043, 0.036, 7)));
    fingers.push(tone(tube([V(side * -0.06, -0.05, 0.07), V(side * -0.13, -0.11, 0.1), V(side * -0.13, -0.17, 0.08)], 0.043, 0.035, 7)));
    add(hand, leather, ...fingers);
    return { shoulder, elbow, hand };
  }) as [Arm, Arm];
  const held = flask(arms[0].hand, brew.green, 0.088, 0.075, -0.29, 0.02);

  // ---- Backpack laboratory ----------------------------------------------------------------------------
  const pack = joint(torso, 0, 0.12, -0.36);
  const wood = coat('wood', 0.7, 0.7);
  const plank = (w: number, h: number, d: number, x: number, y: number, z: number, turn = 0) => tone(new THREE.BoxGeometry(w, h, d).rotateZ(turn).translate(x, y, z));
  add(pack, wood, plank(0.86, 0.07, 0.48, 0, -0.16, -0.24), plank(0.9, 0.06, 0.5, 0, 0.42, -0.24), plank(0.07, 1.16, 0.07, -0.42, 0.38, -0.04, 0.03), plank(0.07, 1.22, 0.07, 0.42, 0.4, -0.04, -0.03),
    plank(0.065, 0.62, 0.065, -0.42, 0.13, -0.45), plank(0.065, 0.62, 0.065, 0.42, 0.13, -0.45), plank(0.96, 0.065, 0.06, 0, 0.9, -0.04, 0.04));
  add(pack, leather, tone(new THREE.CapsuleGeometry(0.135, 0.72, 6, 14).rotateZ(1.571).translate(0, -0.33, -0.22)), tone(new THREE.BoxGeometry(0.62, 0.42, 0.1).translate(0, 0.12, -0.03)),
    ...[-0.26, 0.26].map((x) => tone(new THREE.TorusGeometry(0.143, 0.022, 6, 16).rotateY(1.571).translate(x, -0.33, -0.22))),
    // Straps over her shoulders.
    ...[-0.24, 0.24].map((x) => tube([V(x, 0.36, 0.0), V(x, 0.47, 0.22), V(x * 1.06, 0.3, 0.63), V(x * 1.1, -0.02, 0.68)], 0.04)));
  // The big retort, with its copper spout looping over to a smaller flask.
  const jars = [flask(pack, brew.green, 0.19, -0.2, -0.11, -0.25), flask(pack, brew.amber, 0.13, 0.2, -0.12, -0.3, 1.15), flask(pack, brew.rose, 0.15, 0.22, 0.46, -0.24, 1.05)];
  add(pack, brass, tone(turned([[0, 0.46], [0.17, 0.47], [0.215, 0.6], [0.19, 0.74], [0.1, 0.84], [0.075, 0.95], [0.13, 1.0], [0.1, 1.08], [0, 1.12]], 14).translate(-0.2, 0, -0.24), new THREE.Color(0.5, 0.36, 0.36), new THREE.Color(1.35, 1.2, 1)),
    tone(tube([V(-0.2, 1.05, -0.24), V(-0.16, 1.3, -0.24), V(0.08, 1.32, -0.24), V(0.17, 1.12, -0.24), V(0.27, 1.0, -0.24), V(0.22, 0.78, -0.24)], 0.034), new THREE.Color(0.7, 0.45, 0.4), new THREE.Color(1.3, 1.1, 0.95)),
    tone(new THREE.TorusGeometry(0.205, 0.02, 6, 20).rotateX(1.571).translate(-0.2, 0.62, -0.24)));
  // Rolled recipes.
  const parchment = skin;
  for (const [x, z, lean] of [[0.02, -0.4, 0.14], [0.1, -0.44, -0.16], [-0.02, -0.46, 0.3]] as const) {
    add(pack, parchment, tone(new THREE.CylinderGeometry(0.045, 0.045, 0.52, 10).rotateZ(lean).translate(x, 0.7, z), new THREE.Color(0.7, 0.7, 0.62), new THREE.Color(1.2, 1.25, 1.1)));
  }
  // A dangling ladle and lantern.
  const dangles = [joint(pack, -0.5, 0.36, -0.2), joint(pack, 0.5, 0.42, -0.2)];
  add(dangles[0]!, brass, tone(tube([V(0, 0, 0), V(0, -0.3, 0)], 0.018)), tone(ball(0, -0.36, 0.03, 0.075, 0.06, 0.075)));
  add(dangles[1]!, brass, tone(new THREE.CylinderGeometry(0.07, 0.085, 0.03, 8).translate(0, -0.29, 0)), tone(new THREE.ConeGeometry(0.1, 0.09, 8).translate(0, -0.09, 0)), tone(tube([V(0, 0, 0), V(0, -0.08, 0)], 0.012)));
  dangles[1]!.add(new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.15, 8).translate(0, -0.2, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.5, 0.5) })));

  // Glass, eyes and lenses share one self-lit painted material.
  const flat = new THREE.MeshLambertMaterial({ vertexColors: true });
  flat.onBeforeCompile = (m) => { m.fragmentShader = m.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * 0.45;'); };
  bakeCharacter(root, flat);
  let holding = true;
  root.scale.setScalar(1.08);

  // ---- Animation --------------------------------------------------------------------------------------------
  let t = 0, phase = 0, moving = 0, cast = -1, twist = 0, castRate = 1, castYaw = 0;
  const THROW = 0.95, RELEASE = 0.42;
  const key = (u: number, frames: [number, number][]) => {
    for (let i = 1; i < frames.length; i += 1) {
      const a = frames[i - 1]!, b = frames[i]!;
      if (u <= b[0]) return a[1] + (b[1] - a[1]) * smooth(a[0], b[0], u);
    }
    return frames[frames.length - 1]![1];
  };
  const api: Alchemist = {
    root,
    released: false,
    hand: (out) => held.getWorldPosition(out),
    fallen: 0,
    get casting() { return cast >= 0; },
    lean: 0,
    crouch: 0,
    gather: 0,
    throwVial: (rate = 1, yaw = 0, cutIn = false) => {
      if (cast >= 0 && !cutIn) return;
      cast = 0;
      castRate = rate;
      castYaw = THREE.MathUtils.clamp(yaw, -1.7, 1.7);
    },
    update(dt, pace) {
      t += dt;
      const amount = Math.abs(pace);
      moving += (amount - moving) * Math.min(1, dt * 16);
      phase += dt * 6.283 * 2.15 * Math.max(0.35, amount) * (pace < 0 ? -1 : 1);
      const w = moving, idle = 1 - w;
      const s = Math.sin(phase), c2 = Math.cos(phase * 2), breath = Math.sin(t * 1.9);
      // Waddle: a stout body bounces and rolls over each planted boot.
      body.position.y = w * (0.055 - 0.055 * c2) + idle * breath * 0.004;
      body.rotation.z = w * s * 0.085;
      body.rotation.x = w * (pace < 0 ? -0.08 : 0.15) + api.crouch * 0.2;
      body.rotation.z += -api.lean * 0.16;
      legs.forEach((leg, i) => {
        const p = phase + (i ? Math.PI : 0);
        leg.rotation.x = -w * Math.sin(p) * 0.85;
        leg.position.y = 0.5 + w * Math.max(0, Math.cos(p)) * 0.13;
      });
      stride.value = w * s;
      lag.value += (w - lag.value) * Math.min(1, dt * 6);
      torso.scale.set(1, 1 + idle * breath * 0.012, 1 + idle * breath * 0.018);
      torso.rotation.set(0.06 + w * 0.05, w * s * 0.14, -w * s * 0.04);
      torso.rotation.x += api.crouch * 0.28 + api.gather * 0.75;
      // Idle: she studies the vial, then checks over her shoulder.
      const glance = Math.sin(t * 0.55) > 0.72 ? 1 : 0;
      twist += (glance - twist) * Math.min(1, dt * 5);
      head.rotation.set(idle * (-0.2 - twist * 0.12 + breath * 0.02) - w * 0.36 + w * c2 * 0.03, idle * (-0.36 + twist * 1.15) - w * s * 0.1, idle * 0.05 * Math.sin(t * 0.8));
      const blink = Math.sin(t * 1.3) > 0.985 || Math.sin(t * 0.77 + 2) > 0.992 ? 0.12 : 1;
      eyes.forEach((e) => { e.scale.y = blink; });
      const [right, left] = arms;
      const swirl = Math.sin(t * 4.2) * 0.09;
      right.shoulder.rotation.set(idle * (-0.72 + breath * 0.02) + w * (s * 0.6 - 0.35), 0, -0.2 - idle * 0.02);
      right.elbow.rotation.set(idle * -1.35 + w * -0.95, 0, idle * swirl);
      left.shoulder.rotation.set(idle * (-0.3 + breath * 0.02) - w * s * 0.75, 0, 0.26 + idle * 0.12);
      left.elbow.rotation.set(idle * -0.95 - w * 0.6, 0, idle * -0.4);
      right.hand.rotation.set(0.75 * idle, 0, swirl * idle);
      // The pack follows late and never quite settles.
      pack.rotation.set(-w * 0.05 + w * c2 * 0.045, 0, -w * Math.sin(phase - 0.7) * 0.07 + idle * Math.sin(t * 1.9 - 0.6) * 0.006);
      jars.forEach((j, i) => { j.rotation.z = w * Math.sin(phase * 2 + i * 2) * 0.06; });
      belt.forEach((b, i) => { b.rotation.set(w * Math.sin(phase * 2 + i) * 0.25, 0, w * Math.sin(phase + i * 1.7) * 0.3); });
      dangles.forEach((d, i) => { d.rotation.set(w * Math.sin(phase * 2 - 1 + i) * 0.4, 0, (i ? 1 : -1) * w * 0.12 + Math.sin(t * 1.4 + i) * 0.04 - w * Math.sin(phase - 1) * 0.3); });

      api.released = false;
      if (cast >= 0) {
        const before = cast / THROW;
        cast += dt * castRate;
        const u = cast / THROW;
        api.released = before < RELEASE && u >= RELEASE;
        const k = key(u, [[0, 0], [0.16, 1], [0.72, 1], [1, 0]]);
        const over = (o: THREE.Object3D, x: number, y: number, z: number) => {
          o.rotation.set(THREE.MathUtils.lerp(o.rotation.x, x, k), THREE.MathUtils.lerp(o.rotation.y, y, k), THREE.MathUtils.lerp(o.rotation.z, z, k));
        };
        over(torso, key(u, [[0, 0], [0.3, -0.24], [0.5, 0.42], [1, 0.1]]), castYaw + key(u, [[0, 0], [0.3, -0.62], [0.5, 0.5], [1, 0.1]]), 0);
        over(right.shoulder, key(u, [[0, -0.8], [0.3, -3.5], [0.44, -2.1], [0.58, -0.5], [1, -0.7]]), 0, -0.24);
        over(right.elbow, key(u, [[0, -1.2], [0.3, -1.1], [0.46, -0.12], [1, -0.9]]), 0, 0);
        over(left.shoulder, key(u, [[0, -0.3], [0.3, -1.5], [0.55, 0.5], [1, -0.2]]), 0, 0.4);
        over(head, key(u, [[0, 0], [0.3, -0.12], [0.5, -0.2], [1, 0]]), key(u, [[0, 0], [0.3, 0.5], [0.5, -0.35], [1, 0]]), 0);
        body.position.y += key(u, [[0, 0], [0.3, 0.0], [0.42, 0.11], [0.56, 0], [1, 0]]);
        holding = u < RELEASE;
        held.scale.setScalar(holding ? 1 : 0.0001);
        if (u >= 1) cast = -1;
      } else if (!holding) {
        holding = true;
        held.scale.setScalar(0.05);
      }
      if (api.fallen > 0) {
        const f = smooth(0, 1, api.fallen);
        body.rotation.x = f * 1.35;
        body.position.y = f * 0.22;
      }
      if (holding && held.scale.x < 1) held.scale.setScalar(Math.min(1, held.scale.x + dt * 4));
    },
  };
  return api;
}
interface Arm { shoulder: THREE.Object3D; elbow: THREE.Object3D; hand: THREE.Object3D }

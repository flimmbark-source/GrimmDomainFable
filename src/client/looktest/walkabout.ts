/**
 * The hero controller for the look test: move with the keys, aim with the
 * mouse, and do both at once. Local only; the real game moves heroes on the
 * server.
 */
import * as THREE from 'three';
import { createAlchemist } from './alchemist.ts';
import { HALF } from './world.ts';

export interface Blocker { x: number; z: number; r: number; /** Too low to hide behind. */ low?: boolean }
export interface Toss { at: () => THREE.Vector3; land: (p: THREE.Vector3) => void; /** Animation speed. */ rate: number; /** Metres per second. */ speed: number; arc: number; size: number; colour: THREE.Color; /** Checked along the flight; return a point to burst there. */ touch?: (from: THREE.Vector3, to: THREE.Vector3) => THREE.Vector3 | null; /** A second vial, thrown together with the first. */ also?: () => THREE.Vector3; /** Bare hands: lands at the moment of the swing, with nothing thrown. */ melee?: boolean; /** May cut short the follow-through of the last throw. */ cutIn?: boolean }
interface Vial { mesh: THREE.Mesh; toss: Toss; from: THREE.Vector3; to: THREE.Vector3; age: number; time: number }

/** Movement numbers, in metres and seconds. */
export const MOVE = { speed: 5.6, sneak: 0.5, backwards: 0.85, start: 20, stop: 26, dodgeSpeed: 15, dodgeTime: 0.24, safeTime: 0.32 };
const BODY = 0.42, CELL = 0.35;
const N = Math.ceil((HALF * 2) / CELL);

export function createWalkabout(scene: THREE.Scene, heightAt: (x: number, z: number) => number, blockers: Blocker[], start: THREE.Vector3, soft: THREE.Texture) {
  const her = createAlchemist();
  const p = her.root.position;
  p.set(start.x, heightAt(start.x, start.z), start.z);
  scene.add(her.root);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.7, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x9be86a, transparent: true, opacity: 0.55, depthWrite: false }));
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ alphaMap: soft, color: 0x02060c, transparent: true, opacity: 0.8, depthWrite: false }));
  scene.add(ring, shadow);

  // Walkable grid for everyone who has to find a way round things.
  const mid = (i: number) => (i + 0.5) * CELL - HALF;
  const cellOf = (v: number) => THREE.MathUtils.clamp(Math.floor((v + HALF) / CELL), 0, N - 1);
  const open = new Uint8Array(N * N).fill(1);
  for (const b of blockers) {
    const r = b.r + 0.45;
    for (let j = cellOf(b.z - r); j <= cellOf(b.z + r); j += 1) for (let i = cellOf(b.x - r); i <= cellOf(b.x + r); i += 1) if (Math.hypot(b.x - mid(i), b.z - mid(j)) < r) open[j * N + i] = 0;
  }
  // Only what stands near her matters from moment to moment.
  let near: Blocker[] = [];
  const nearAt = new THREE.Vector2(1e9, 0);
  function look(): void {
    if (Math.hypot(p.x - nearAt.x, p.z - nearAt.y) < 4) return;
    nearAt.set(p.x, p.z);
    near = blockers.filter((b) => Math.hypot(b.x - p.x, b.z - p.z) < 34);
  }
  look();

  const vel = new THREE.Vector2(), steer = new THREE.Vector2(), aim = new THREE.Vector3(p.x, 0, p.z + 4), push = new THREE.Vector2();
  const control = { sneaking: false, /** Face the cursor even while running. */ combat: false, down: false, speed: 1, gathering: 0, /** Swollen with strength, 0..1. */ mighty: 0 };
  const dash = { x: 0, z: 0, left: 0, safe: 0 };
  let facing = 0.35, toss: Toss | null = null, pop = 0, bulk = 0;
  const vials: Vial[] = [];
  const vialShape = new THREE.SphereGeometry(0.11, 10, 7);
  const glows = new Map<THREE.Color, THREE.MeshBasicMaterial>();

  /** Slide round posts and trunks instead of catching on them. */
  function settle(): void {
    look();
    for (let pass = 0; pass < 3; pass += 1) for (const b of near) {
      const dx = p.x - b.x, dz = p.z - b.z, need = b.r * 0.94 + BODY - 0.04, d = Math.hypot(dx, dz);
      if (d >= need) continue;
      p.x = b.x + (dx / (d || 1)) * need;
      p.z = b.z + (dz / (d || 1)) * need;
    }
    p.x = THREE.MathUtils.clamp(p.x, -HALF + 1.5, HALF - 1.5);
    p.z = THREE.MathUtils.clamp(p.z, -HALF + 1.5, HALF - 1.5);
    p.y = heightAt(p.x, p.z);
  }
  const wrap = (a: number) => THREE.MathUtils.euclideanModulo(a + Math.PI, Math.PI * 2) - Math.PI;
  const yawTo = (t: THREE.Vector3) => Math.atan2(t.x - p.x, t.z - p.z);

  return {
    position: p, velocity: vel, steer, aim, push, control, open, N, mid, cellOf, heightAt,
    /** Everything solid within 30 m or so. */
    get near() { return near; },
    get facing() { return facing; },
    set facing(v: number) { facing = v; },
    get safe() { return dash.safe > 0; },
    get dodging() { return dash.left > 0; },
    get throwing() { return toss !== null || her.casting; },
    /** Never stops her feet. Returns false if her hands are full. */
    toss(t: Toss): boolean {
      if (toss || (her.casting && !t.cutIn) || control.down || dash.left > 0) return false;
      toss = t;
      her.throwVial(t.rate, wrap(yawTo(t.at()) - facing), t.cutIn);
      return true;
    },
    dodge(): boolean {
      if (dash.left > 0 || control.down) return false;
      const way = steer.lengthSq() > 0 ? steer.clone().normalize() : new THREE.Vector2(Math.sin(facing), Math.cos(facing));
      Object.assign(dash, { x: way.x, z: way.y, left: MOVE.dodgeTime, safe: MOVE.safeTime });
      return true;
    },
    squash(): void { pop = 1; },
    reset(to: THREE.Vector3): void {
      p.set(to.x, heightAt(to.x, to.z), to.z);
      look();
      vel.set(0, 0);
      push.set(0, 0);
      toss = null;
      dash.left = dash.safe = 0;
      control.down = false;
      her.fallen = 0;
      vials.splice(0).forEach((v) => scene.remove(v.mesh));
    },
    update(dt: number): void {
      dash.safe = Math.max(0, dash.safe - dt);
      const top = MOVE.speed * control.speed * (control.sneaking ? MOVE.sneak : 1);
      if (control.down) vel.set(0, 0);
      else if (dash.left > 0) {
        dash.left -= dt;
        const k = MOVE.dodgeSpeed * (0.55 + 0.45 * Math.max(0, dash.left / MOVE.dodgeTime));
        vel.set(dash.x * k, dash.z * k);
        if (dash.left <= 0) vel.setLength(top * Math.min(1, steer.length()));
      } else {
        // Quick to start, quicker to stop: tight, but not robotic.
        const go = control.gathering > 0 ? 0 : top, wantX = steer.x * go, wantZ = steer.y * go, rate = 1 - Math.exp(-(steer.lengthSq() > 0 && control.gathering <= 0 ? MOVE.start : MOVE.stop) * dt);
        vel.x += (wantX - vel.x) * rate;
        vel.y += (wantZ - vel.y) * rate;
      }
      p.x += (vel.x + push.x) * dt;
      p.z += (vel.y + push.y) * dt;
      push.multiplyScalar(Math.exp(-9 * dt));
      settle();

      const speed = vel.length(), going = speed > 0.4, run = Math.atan2(vel.x, vel.y);
      const target = toss ? yawTo(toss.at()) : yawTo(aim);
      const want = dash.left > 0 ? run : control.combat || her.casting || !going ? target : run;
      if (!control.down && control.gathering <= 0) facing += wrap(want - facing) * (1 - Math.exp(-(dash.left > 0 ? 40 : 20) * dt));
      const across = wrap(run - facing), ahead = Math.cos(across);
      her.lean += ((going ? Math.sin(across) * Math.min(1, speed / MOVE.speed) : 0) - her.lean) * Math.min(1, dt * 12);
      her.crouch += ((control.sneaking ? 1 : 0) - her.crouch) * Math.min(1, dt * 12);
      her.gather += ((control.gathering > 0 ? 1 : 0) - her.gather) * Math.min(1, dt * 12);
      her.fallen = control.down ? Math.min(1, her.fallen + dt * 2.4) : 0;
      her.root.rotation.y = facing;
      her.update(dt, Math.min(1.25, speed / MOVE.speed) * (ahead < -0.25 ? -1 : 1));
      // Squash when hit, stretch along a dodge, then settle.
      pop = Math.max(0, pop - dt * 5);
      const stretch = dash.left > 0 ? 0.14 : 0, sq = pop * pop * 0.2;
      bulk += (control.mighty - bulk) * Math.min(1, dt * 9);
      const big = 1.08 * (1 + bulk * 0.32);
      her.root.scale.set(big * (1 + sq - stretch * 0.5), big * (1 - sq - stretch * 0.6), big * (1 + sq + stretch));

      if (her.released && toss?.melee) {
        const t = toss;
        toss = null;
        t.land(p);
      } else if (her.released && toss) {
        let glow = glows.get(toss.colour);
        if (!glow) glows.set(toss.colour, (glow = new THREE.MeshBasicMaterial({ color: toss.colour })));
        const from = her.hand(new THREE.Vector3());
        for (const aimAt of toss.also ? [toss.at, toss.also] : [toss.at]) {
          const mesh = new THREE.Mesh(vialShape, glow), to = aimAt().clone();
          mesh.scale.setScalar(toss.size);
          mesh.position.copy(from);
          scene.add(mesh);
          vials.push({ mesh, toss, from: from.clone(), to, age: 0, time: Math.max(0.07, from.distanceTo(to) / toss.speed) });
        }
        toss = null;
      } else if (toss && !her.casting) toss = null;
      for (const v of [...vials]) {
        v.age += dt;
        const u = Math.min(1, v.age / v.time);
        const was = v.mesh.position.clone();
        v.mesh.position.lerpVectors(v.from, v.to, u);
        v.mesh.position.y += Math.sin(u * Math.PI) * v.toss.arc * v.from.distanceTo(v.to);
        const struck = v.toss.touch?.(was, v.mesh.position) ?? null;
        if (struck || u >= 1) { scene.remove(v.mesh); vials.splice(vials.indexOf(v), 1); v.toss.land(struck ?? v.to); }
      }
      ring.position.set(p.x, p.y + 0.06, p.z);
      shadow.position.set(p.x, p.y + 0.05, p.z);
    },
  };
}
export type Walkabout = ReturnType<typeof createWalkabout>;

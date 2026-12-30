/**
 * Lets you walk the Alchemist around the look-test clearing and throw a vial.
 * Local and throwaway: the real game moves heroes on the server.
 */
import * as THREE from 'three';
import { createAlchemist } from './alchemist.ts';

export interface Blocker { x: number; z: number; r: number; /** Too low to hide behind. */ low?: boolean }
interface Vial { mesh: THREE.Object3D; from: THREE.Vector3; to: THREE.Vector3; age: number; time: number; land: ((at: THREE.Vector3) => void) | null; chase: (() => THREE.Vector3) | null }
interface Splash { ring: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; drops: THREE.Mesh[]; speeds: THREE.Vector3[]; age: number }

const SPEED = 5.2, BODY = 0.45, REACH = 9;

export function createWalkabout(scene: THREE.Scene, heightAt: (x: number, z: number) => number, blockers: Blocker[], start: THREE.Vector3, soft: THREE.Texture) {
  const her = createAlchemist();
  her.root.position.set(start.x, heightAt(start.x, start.z), start.z);
  let facing = 0.35, path: THREE.Vector3[] = [], aim: THREE.Vector3 | null = null;
  let toss: { at: () => THREE.Vector3; land: () => void } | null = null;
  const steer = new THREE.Vector2();
  const dash = { x: 0, z: 0, left: 0 };
  const hooks: { onBurst: ((at: THREE.Vector3) => void) | null; slow: number; down: boolean } = { onBurst: null, slow: 1, down: false };
  scene.add(her.root);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.7, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x9be86a, transparent: true, opacity: 0.55, depthWrite: false }));
  scene.add(ring);
  const mark = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.32, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xd8f6a8, transparent: true, opacity: 0, depthWrite: false }));
  scene.add(mark);
  const vialShape = new THREE.SphereGeometry(0.11, 10, 7);
  const vials: Vial[] = [], splashes: Splash[] = [];
  const liquid = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 1.9, 0.35) });
  const decal = (size: number, material: THREE.MeshBasicMaterial) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2), material);
    scene.add(m);
    return m;
  };
  // Painted light on the ground instead of a real one, and a blob shadow, as classic RTS games did.
  const flash = decal(6.5, new THREE.MeshBasicMaterial({ map: soft, color: 0x6fe03a, transparent: true, opacity: 0, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }));
  const shadow = decal(2.1, new THREE.MeshBasicMaterial({ alphaMap: soft, color: 0x02060c, transparent: true, opacity: 0.8, depthWrite: false }));

  // Walkable grid, worked out once: the clearing never changes.
  const CELL = 0.35, HALF = 20, N = Math.ceil((HALF * 2) / CELL);
  const open = new Uint8Array(N * N);
  const mid = (i: number) => (i + 0.5) * CELL - HALF;
  const cellOf = (v: number) => THREE.MathUtils.clamp(Math.floor((v + HALF) / CELL), 0, N - 1);
  const free = (x: number, z: number) => blockers.every((b) => Math.hypot(b.x - x, b.z - z) >= b.r + BODY);
  for (let i = 0; i < N * N; i += 1) open[i] = free(mid(i % N), mid(Math.floor(i / N))) ? 1 : 0;
  const clear = (a: THREE.Vector3, b: THREE.Vector3) => {
    const steps = Math.ceil(a.distanceTo(b) / 0.15);
    for (let i = 0; i <= steps; i += 1) if (!free(THREE.MathUtils.lerp(a.x, b.x, i / steps), THREE.MathUtils.lerp(a.z, b.z, i / steps))) return false;
    return true;
  };
  /** Shortest way to the reachable cell nearest the click, then straightened. */
  function findPath(from: THREE.Vector3, to: THREE.Vector3): THREE.Vector3[] {
    const start = cellOf(from.z) * N + cellOf(from.x);
    const cost = new Float32Array(N * N).fill(Infinity), back = new Int32Array(N * N).fill(-1);
    const buckets: number[][] = [[start]];
    cost[start] = 0;
    let best = start, bestGap = Infinity;
    for (let b = 0; b < buckets.length; b += 1) {
      for (const c of buckets[b] ?? []) {
        if (Math.round(cost[c]! * 5) !== b) continue;
        const cx = c % N, cz = Math.floor(c / N), gap = Math.hypot(mid(cx) - to.x, mid(cz) - to.z);
        if (gap < bestGap) { bestGap = gap; best = c; }
        for (let dz = -1; dz <= 1; dz += 1) for (let dx = -1; dx <= 1; dx += 1) {
          const nx = cx + dx, nz = cz + dz, n = nz * N + nx;
          if ((!dx && !dz) || nx < 0 || nz < 0 || nx >= N || nz >= N || !open[n]) continue;
          if (dx && dz && (!open[cz * N + nx] || !open[nz * N + cx])) continue;
          const next = cost[c]! + (dx && dz ? 1.4 : 1);
          if (next < cost[n]!) { cost[n] = next; back[n] = c; (buckets[Math.round(next * 5)] ??= []).push(n); }
        }
      }
    }
    const cells: THREE.Vector3[] = [];
    for (let c = best; c !== -1 && c !== start; c = back[c]!) cells.unshift(new THREE.Vector3(mid(c % N), 0, mid(Math.floor(c / N))));
    if (free(to.x, to.z) && bestGap < CELL) cells.push(to.clone().setY(0));
    const out: THREE.Vector3[] = [];
    let at = from.clone().setY(0);
    while (cells.length) {
      let far = 0;
      for (let i = cells.length - 1; i > 0; i -= 1) if (clear(at, cells[i]!)) { far = i; break; }
      at = cells[far]!;
      out.push(at);
      cells.splice(0, far + 1);
    }
    return out;
  }
  function step(dt: number): number {
    const p = her.root.position;
    /** Move by hand, sliding along whatever is in the way. */
    const nudge = (dx: number, dz: number) => {
      if (free(p.x + dx, p.z + dz)) { p.x += dx; p.z += dz; } else if (free(p.x + dx, p.z)) p.x += dx; else if (free(p.x, p.z + dz)) p.z += dz;
      p.x = THREE.MathUtils.clamp(p.x, -HALF + 1, HALF - 1);
      p.z = THREE.MathUtils.clamp(p.z, -HALF + 1, HALF - 1);
      p.y = heightAt(p.x, p.z);
    };
    if (hooks.down) return 0;
    if (dash.left > 0) {
      dash.left -= dt;
      nudge(dash.x * 14 * dt, dash.z * 14 * dt);
      turnTo(Math.atan2(dash.x, dash.z), dt, 25);
      return 1;
    }
    if (aim) return 0;
    let left = SPEED * hooks.slow * dt;
    if (steer.lengthSq() > 0) {
      path = [];
      const was = p.clone();
      nudge(steer.x * left, steer.y * left);
      turnTo(Math.atan2(steer.x, steer.y), dt, 12);
      return Math.min(1, was.distanceTo(p) / Math.max(1e-5, SPEED * dt));
    }
    const from = p.clone();
    while (path.length && left > 1e-5) {
      const d = Math.hypot(path[0]!.x - p.x, path[0]!.z - p.z);
      if (d <= left) { p.x = path[0]!.x; p.z = path[0]!.z; left -= d; path.shift(); continue; }
      p.x += ((path[0]!.x - p.x) / d) * left;
      p.z += ((path[0]!.z - p.z) / d) * left;
      left = 0;
    }
    p.y = heightAt(p.x, p.z);
    const went = Math.hypot(p.x - from.x, p.z - from.z);
    if (went > 1e-4) turnTo(Math.atan2(p.x - from.x, p.z - from.z), dt, 11);
    return Math.min(1, went / Math.max(1e-5, SPEED * dt));
  }
  function turnTo(yaw: number, dt: number, rate: number): void {
    const diff = THREE.MathUtils.euclideanModulo(yaw - facing + Math.PI, Math.PI * 2) - Math.PI;
    facing += diff * Math.min(1, dt * rate);
  }
  function burst(at: THREE.Vector3): void {
    const r = new THREE.Mesh(new THREE.RingGeometry(0.55, 1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x9dff5a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    r.position.copy(at).setY(at.y + 0.08);
    const drops: THREE.Mesh[] = [], speeds: THREE.Vector3[] = [];
    for (let i = 0; i < 16; i += 1) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.05 + (i % 4) * 0.022, 7, 6), liquid);
      m.position.copy(at);
      const a = i * 2.4, v = 1.2 + (i % 5) * 0.6;
      speeds.push(new THREE.Vector3(Math.cos(a) * v, 2.6 + (i % 3) * 1.1, Math.sin(a) * v));
      drops.push(m);
      scene.add(m);
    }
    scene.add(r);
    flash.position.copy(at).setY(at.y + 0.1);
    flash.material.opacity = 1;
    splashes.push({ ring: r, drops, speeds, age: 0 });
  }

  return {
    position: her.root.position,
    hooks, steer, findPath, free, heightAt, blockers,
    grid: { open, N, CELL, HALF, mid, cellOf },
    get facing() { return facing; },
    get busy() { return aim !== null || toss !== null || her.casting || dash.left > 0; },
    /** Quick toss at a moving target, without breaking stride. */
    tossAt(at: () => THREE.Vector3, land: () => void): void {
      if (aim || toss || her.casting || hooks.down) return;
      toss = { at, land };
      const p = at();
      const yaw = Math.atan2(p.x - her.root.position.x, p.z - her.root.position.z) - facing;
      her.throwVial(true, THREE.MathUtils.euclideanModulo(yaw + Math.PI, Math.PI * 2) - Math.PI);
    },
    dodge(): void {
      if (dash.left > 0 || hooks.down) return;
      const way = steer.lengthSq() > 0 ? steer : path[0] ? new THREE.Vector2(path[0].x - her.root.position.x, path[0].z - her.root.position.z).normalize() : new THREE.Vector2(Math.sin(facing), Math.cos(facing));
      Object.assign(dash, { x: way.x, z: way.y, left: 0.27 });
      aim = null;
    },
    reset(at: THREE.Vector3): void {
      her.root.position.set(at.x, heightAt(at.x, at.z), at.z);
      path = [];
      aim = toss = null;
      hooks.down = false;
      her.fallen = 0;
    },
    goTo(p: THREE.Vector3): void {
      path = findPath(her.root.position, p);
      const end = path[path.length - 1] ?? her.root.position;
      mark.position.set(end.x, heightAt(end.x, end.z) + 0.07, end.z);
      mark.material.opacity = 0.9;
    },
    throwAt(p: THREE.Vector3): void {
      if (aim || toss || her.casting || hooks.down) return;
      const d = p.clone().sub(her.root.position).setY(0);
      if (d.length() > REACH) d.setLength(REACH);
      aim = her.root.position.clone().add(d);
      aim.y = heightAt(aim.x, aim.z);
      her.throwVial();
    },
    face(yaw: number): void { facing = yaw; },
    update(dt: number): void {
      const pace = step(dt);
      if (aim) turnTo(Math.atan2(aim.x - her.root.position.x, aim.z - her.root.position.z), dt, 14);
      her.root.rotation.y = facing;
      her.update(dt, pace);
      if (hooks.down) her.fallen = Math.min(1, her.fallen + dt * 2.4);
      if (her.released && toss) {
        const mesh = new THREE.Mesh(vialShape, liquid);
        mesh.scale.setScalar(0.75);
        const from = her.hand(new THREE.Vector3()), to = toss.at().clone();
        scene.add(mesh);
        vials.push({ mesh, from, to, age: 0, time: 0.12 + from.distanceTo(to) * 0.035, land: toss.land, chase: toss.at });
        toss = null;
      }
      if (her.released && aim) {
        const mesh = new THREE.Mesh(vialShape, liquid);
        const from = her.hand(new THREE.Vector3());
        scene.add(mesh);
        vials.push({ mesh, from, to: aim, age: 0, time: 0.32 + from.distanceTo(aim) * 0.05, land: null, chase: null });
        aim = null;
      }
      for (const v of [...vials]) {
        v.age += dt;
        const u = Math.min(1, v.age / v.time);
        if (v.chase) v.to.copy(v.chase());
        v.mesh.position.lerpVectors(v.from, v.to, u).setY(THREE.MathUtils.lerp(v.from.y, v.to.y, u) + Math.sin(u * Math.PI) * (v.chase ? 0.25 : 0.8 + v.from.distanceTo(v.to) * 0.17));
        if (u >= 1) { scene.remove(v.mesh); vials.splice(vials.indexOf(v), 1); if (v.land) v.land(v.to); else { burst(v.to); hooks.onBurst?.(v.to); } }
      }
      flash.material.opacity = Math.max(0, flash.material.opacity - dt * 2.2);
      flash.visible = flash.material.opacity > 0;
      shadow.position.copy(her.root.position).setY(her.root.position.y + 0.05);
      for (const s of [...splashes]) {
        s.age += dt;
        s.ring.scale.setScalar(0.4 + Math.sqrt(Math.min(1, s.age / 0.5)) * 1.9);
        s.ring.material.opacity = Math.max(0, 1 - s.age / 0.5);
        s.drops.forEach((d, i) => { s.speeds[i]!.y -= 9.8 * dt; d.position.addScaledVector(s.speeds[i]!, dt); d.scale.setScalar(Math.max(0.01, 1 - s.age / 0.75)); });
        if (s.age > 0.75) { scene.remove(s.ring, ...s.drops); s.ring.geometry.dispose(); s.ring.material.dispose(); s.drops.forEach((d) => d.geometry.dispose()); splashes.splice(splashes.indexOf(s), 1); }
      }
      ring.position.copy(her.root.position).setY(her.root.position.y + 0.06);
      mark.material.opacity = Math.max(0, mark.material.opacity - dt * 1.8);
      mark.scale.setScalar(0.6 + mark.material.opacity * 0.6);
    },
  };
}

export type Walkabout = ReturnType<typeof createWalkabout>;

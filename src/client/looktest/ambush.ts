/**
 * Rough ambush for the look test: a Scout patrols, notices her, blows a horn,
 * and a pack closes in from the trees. Local and throwaway, to judge the
 * feeling. The real rules will run on the server with the game's own senses.
 */
import * as THREE from 'three';
import { createFoe, type FoeAct, type FoeBody, type FoeKind } from './foes.ts';
import { sound } from './sound.ts';
import type { Walkabout } from './walkabout.ts';

/** Every number here is a first guess to tune by playing. */
export const AMBUSH = {
  heroHp: 150, regen: 9,
  auto: { range: 8, every: 0.8, damage: 14 },
  burst: { radius: 2.5, damage: 40, cooldown: 4, push: 5 },
  dodge: { cooldown: 2 },
  sight: { range: 9.5, halfArc: 0.95, near: 2.2, fill: 1.15, farRate: 0.4, fade: 4 },
  horn: { length: 1.8, sounds: 1 },
  pack: { thralls: 12, brutes: 2, over: 3.4 },
  lose: 4, search: 6, nextScout: 12,
};
const KINDS: Record<FoeKind, { hp: number; speed: number; radius: number; reach: number; damage: number; swing: number; rest: number; height: number }> = {
  scout: { hp: 60, speed: 4.4, radius: 0.35, reach: 1.15, damage: 5, swing: 0.7, rest: 1, height: 1.6 },
  thrall: { hp: 40, speed: 4.1, radius: 0.4, reach: 1.25, damage: 5, swing: 0.85, rest: 1.1, height: 1.7 },
  brute: { hp: 240, speed: 3.2, radius: 0.85, reach: 2.2, damage: 18, swing: 1.35, rest: 1.5, height: 2.7 },
};
export type Mood = 'calm' | 'noticed' | 'hunted' | 'searching' | 'dead';

interface Foe {
  kind: FoeKind; body: FoeBody; live: boolean; hp: number; x: number; z: number; yaw: number; act: FoeAct; u: number; length: number;
  rest: number; struck: boolean; pushX: number; pushZ: number; wait: number; rise: number; path: THREE.Vector3[]; aware: number; seenHurt: number;
}
interface Pop { sprite: THREE.Sprite; age: number }

export function createAmbush(scene: THREE.Scene, hero: Walkabout, trunks: { x: number; z: number; s: number }[], soft: THREE.Texture) {
  const { open, N, mid, cellOf } = hero.grid;
  const state = { mood: 'calm' as Mood, hp: AMBUSH.heroHp, attention: 0, burst: 0, dodge: 0, hurt: 0, shake: 0, kills: 0, hunters: 0 };
  let trail = 0, since = 0, unseen = 0, autoIn = 0, scoutIn = 1.5, beat = 0, beats = 0, fieldIn = 0, alarmed = false, spawnClock = 0;
  const lastSeen = new THREE.Vector3();
  const waiting: { foe: Foe; at: number; x: number; z: number }[] = [];

  const foes: Foe[] = [];
  const recruit = (kind: FoeKind, n: number) => {
    for (let i = 0; i < n; i += 1) {
      const body = createFoe(kind, foes.length + 1);
      body.root.visible = false;
      scene.add(body.root);
      foes.push({ kind, body, live: false, hp: 0, x: 0, z: 0, yaw: 0, act: 'move', u: 0, length: 1, rest: 0, struck: false, pushX: 0, pushZ: 0, wait: 0, rise: 0, path: [], aware: 0, seenHurt: 0 });
    }
  };
  recruit('scout', 1);
  recruit('thrall', AMBUSH.pack.thralls);
  recruit('brute', AMBUSH.pack.brutes);
  const scout = foes[0]!;

  // ---- Shared dressing: blob shadows, health bars, vision cone, signs, numbers -------
  const blobs = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ alphaMap: soft, color: 0x02060c, transparent: true, opacity: 0.75, depthWrite: false }), foes.length);
  const bars = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false }), foes.length * 2);
  bars.renderOrder = 20;
  blobs.frustumCulled = bars.frustumCulled = false;
  const ink = new THREE.Color(0x12090a), blood = new THREE.Color(0xd8412c);
  foes.forEach((_, i) => { bars.setColorAt(i * 2, ink); bars.setColorAt(i * 2 + 1, blood); });
  scene.add(blobs, bars);
  const RAYS = 30;
  const coneShape = new THREE.BufferGeometry();
  coneShape.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((RAYS + 2) * 3), 3));
  coneShape.setIndex(Array.from({ length: RAYS }, (_, i) => [0, i + 1, i + 2]).flat());
  const cone = new THREE.Mesh(coneShape, new THREE.MeshBasicMaterial({ color: 0xffd87a, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }));
  cone.frustumCulled = false;
  cone.renderOrder = 3;
  scene.add(cone);
  const glyph = (text: string, colour: string, size = 1) => {
    const c = document.createElement('canvas');
    c.width = c.height = 96;
    const pen = c.getContext('2d')!;
    pen.font = `bold ${text.length > 1 ? 54 : 84}px Georgia, serif`;
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    pen.lineWidth = 11;
    pen.strokeStyle = '#140808';
    pen.strokeText(text, 48, 50);
    pen.fillStyle = colour;
    pen.fillText(text, 48, 50);
    const m = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, depthWrite: false, toneMapped: false, transparent: true });
    m.map!.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(m);
    s.scale.setScalar(size);
    s.renderOrder = 21;
    s.visible = false;
    scene.add(s);
    return s;
  };
  const signs = { ask: glyph('?', '#ffd84a'), cry: glyph('!', '#ff4a2c', 1.25) };
  const pops: Pop[] = [], spare = new Map<string, THREE.Sprite[]>();
  const pop = (text: string, colour: string, x: number, y: number, z: number, size: number) => {
    const key = text + colour, sprite = spare.get(key)?.pop() ?? glyph(text, colour);
    sprite.userData.key = key;
    sprite.scale.setScalar(size);
    sprite.position.set(x, y, z);
    sprite.material.opacity = 1;
    sprite.visible = true;
    pops.push({ sprite, age: 0 });
  };
  const warn = new THREE.Mesh(new THREE.CircleGeometry(1, 30).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff3a1c, transparent: true, opacity: 0, depthWrite: false }));
  warn.renderOrder = 3;
  scene.add(warn);

  // ---- Senses ---------------------------------------------------------------------------
  const walls = hero.blockers.filter((b) => !b.low && b.r >= 0.6);
  /** How far along a ray before something tall blocks it. */
  function reachOf(x: number, z: number, dx: number, dz: number, far: number): number {
    let best = far;
    for (const b of walls) {
      const ox = b.x - x, oz = b.z - z, along = ox * dx + oz * dz;
      if (along <= 0 || along - b.r > best) continue;
      const off = Math.abs(ox * dz - oz * dx), r = b.r * 0.85;
      if (off < r) best = Math.min(best, Math.max(0, along - Math.sqrt(r * r - off * off)));
    }
    return best;
  }
  function sees(x: number, z: number, far: number): boolean {
    const dx = hero.position.x - x, dz = hero.position.z - z, d = Math.hypot(dx, dz);
    return d < far && (d < 1 || reachOf(x, z, dx / d, dz / d, d) >= d - 0.05);
  }

  // One map of distances to where she was last seen, shared by the whole pack.
  const field = new Float32Array(N * N);
  const queue = new Int32Array(N * N);
  function spread(to: THREE.Vector3): void {
    field.fill(1e6);
    let head = 0, tail = 0;
    const start = cellOf(to.z) * N + cellOf(to.x);
    field[start] = 0;
    queue[tail++] = start;
    while (head < tail) {
      const c = queue[head++]!, cx = c % N, cz = (c - cx) / N, next = field[c]! + 1;
      for (let k = 0; k < 4; k += 1) {
        const nx = cx + (k === 0 ? 1 : k === 1 ? -1 : 0), nz = cz + (k === 2 ? 1 : k === 3 ? -1 : 0);
        if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
        const n = nz * N + nx;
        if (!open[n] || field[n]! <= next) continue;
        field[n] = next;
        queue[tail++] = n;
      }
    }
  }
  function downhill(x: number, z: number): [number, number] {
    const cx = cellOf(x), cz = cellOf(z);
    let best = field[cz * N + cx]!, bx = 0, bz = 0;
    for (let dz = -2; dz <= 2; dz += 1) for (let dx = -2; dx <= 2; dx += 1) {
      const nx = cx + dx, nz = cz + dz;
      if ((!dx && !dz) || nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
      const v = field[nz * N + nx]!;
      if (v < best && open[(cz + Math.sign(dz)) * N + cx + Math.sign(dx)]) { best = v; bx = dx; bz = dz; }
    }
    const l = Math.hypot(bx, bz) || 1;
    return [bx / l, bz / l];
  }

  // ---- The pack ---------------------------------------------------------------------------
  function place(f: Foe, x: number, z: number, wait = 0): void {
    Object.assign(f, { live: true, hp: KINDS[f.kind].hp, x, z, yaw: Math.atan2(hero.position.x - x, hero.position.z - z), act: 'move', u: 0, rest: 0.4, pushX: 0, pushZ: 0, wait, rise: 0, path: [], aware: 0, seenHurt: 0 });
    f.body.root.visible = true;
  }
  function sendScout(): void {
    trail = 0;
    spread(hero.position);
    let best = -1, score = -1e9;
    for (let i = 0; i < 400; i += 1) {
      const c = Math.floor(Math.random() * N * N), x = mid(c % N), z = mid(Math.floor(c / N));
      const d = Math.hypot(x - hero.position.x, z - hero.position.z);
      if (!open[c] || field[c]! > 1e5 || d < 11 || d > 19) continue;
      const s = -Math.abs(d - 14) + (sees(x, z, 30) ? -4 : 0);
      if (s > score) { score = s; best = c; }
    }
    if (best >= 0) place(scout, mid(best % N), mid(Math.floor(best / N)));
  }
  /** Points in the trees, on different sides, from which she can be reached. */
  function soundAlarm(): void {
    alarmed = true;
    spread(hero.position);
    const sectors = Array.from({ length: 5 }, () => ({ cell: -1, score: -1e9 }));
    for (let c = 0; c < N * N; c += 1) {
      if (!open[c] || field[c]! > 1e5) continue;
      const x = mid(c % N), z = mid(Math.floor(c / N)), dx = x - hero.position.x, dz = z - hero.position.z, d = Math.hypot(dx, dz);
      if (d < 9.5 || d > 17) continue;
      const cover = trunks.reduce((m, t) => Math.min(m, Math.hypot(t.x - x, t.z - z)), 9);
      const s = -Math.abs(d - 11.5) - cover * 1.2 - field[c]! * 0.05;
      const k = Math.min(4, Math.floor(((Math.atan2(dz, dx) + Math.PI) / (Math.PI * 2)) * 5));
      if (s > sectors[k]!.score) sectors[k] = { cell: c, score: s };
    }
    const doors = sectors.filter((s) => s.cell >= 0);
    if (!doors.length) return;
    foes.slice(1).forEach((foe, i, all) => {
      const door = doors[i % doors.length]!, at = foe.kind === 'brute' ? AMBUSH.pack.over * 0.8 : (i / all.length) * AMBUSH.pack.over;
      waiting.push({ foe, at, x: mid(door.cell % N), z: mid(Math.floor(door.cell / N)) });
    });
    spawnClock = 0;
  }
  function hurtFoe(f: Foe, damage: number, fromX: number, fromZ: number, push: number): void {
    if (!f.live || f.act === 'dead') return;
    f.hp -= damage;
    f.body.flash = 1;
    f.seenHurt = 3;
    const d = Math.hypot(f.x - fromX, f.z - fromZ) || 1, weight = f.kind === 'brute' ? 0.25 : 1;
    f.pushX += ((f.x - fromX) / d) * push * weight;
    f.pushZ += ((f.z - fromZ) / d) * push * weight;
    pop(String(damage), damage > 20 ? '#ffb43a' : '#f4f0d8', f.x, hero.heightAt(f.x, f.z) + KINDS[f.kind].height + 0.3, f.z, damage > 20 ? 0.95 : 0.72);
    if (f.hp <= 0) {
      Object.assign(f, { act: 'dead', u: 0, length: 1.5 });
      state.kills += 1;
      sound.die();
    } else sound.hit();
  }
  function hurtHero(damage: number): void {
    if (state.mood === 'dead') return;
    state.hp = Math.max(0, state.hp - damage);
    state.hurt = 1;
    state.shake = Math.max(state.shake, damage > 10 ? 0.5 : 0.14);
    sound.hurt();
    if (state.hp <= 0) { setMood('dead'); hero.hooks.down = true; }
  }
  function setMood(m: Mood): void {
    if (state.mood === m) return;
    if (m === 'calm' && (state.mood === 'hunted' || state.mood === 'searching')) { sound.safe(); scoutIn = AMBUSH.nextScout; alarmed = false; }
    state.mood = m;
    since = 0;
  }
  hero.hooks.onBurst = (at) => {
    sound.smash();
    state.shake = Math.max(state.shake, 0.22);
    for (const f of foes) if (f.live && Math.hypot(f.x - at.x, f.z - at.z) < AMBUSH.burst.radius + KINDS[f.kind].radius) hurtFoe(f, AMBUSH.burst.damage, at.x, at.z, AMBUSH.burst.push);
  };

  function walk(f: Foe, dx: number, dz: number, speed: number, dt: number): void {
    const x = f.x + (dx * speed + f.pushX) * dt, z = f.z + (dz * speed + f.pushZ) * dt;
    const ok = (a: number, b: number) => open[cellOf(b) * N + cellOf(a)] === 1;
    if (ok(x, z)) { f.x = x; f.z = z; } else if (ok(x, f.z)) f.x = x; else if (ok(f.x, z)) f.z = z; else if (!ok(f.x, f.z)) { f.x = x; f.z = z; }
    f.pushX *= Math.exp(-7 * dt);
    f.pushZ *= Math.exp(-7 * dt);
  }
  const face = (f: Foe, yaw: number, dt: number, rate: number) => { f.yaw += (THREE.MathUtils.euclideanModulo(yaw - f.yaw + Math.PI, Math.PI * 2) - Math.PI) * Math.min(1, dt * rate); };

  function patrol(f: Foe, dt: number): number {
    const dx = hero.position.x - f.x, dz = hero.position.z - f.z, d = Math.hypot(dx, dz), S = AMBUSH.sight;
    const off = Math.abs(THREE.MathUtils.euclideanModulo(Math.atan2(dx, dz) - f.yaw + Math.PI, Math.PI * 2) - Math.PI);
    const visible = sees(f.x, f.z, S.range) && (off < S.halfArc || d < S.near);
    f.aware = THREE.MathUtils.clamp(f.aware + dt * (visible ? (1 - (1 - S.farRate) * (d / S.range)) / S.fill : -1 / S.fade), 0, 1);
    if (f.hp < KINDS.scout.hp) f.aware = 1;
    state.attention = f.aware;
    trail += dt;
    if (f.aware >= 1) {
      Object.assign(f, { act: 'horn', u: 0, length: AMBUSH.horn.length, struck: false });
      lastSeen.copy(hero.position);
      unseen = 0;
      setMood('hunted');
      sound.notice();
      return 0;
    }
    if (f.aware > 0.4) {
      if (state.mood === 'calm') { setMood('noticed'); sound.notice(); }
      face(f, Math.atan2(dx, dz), dt, 5);
      return 0;
    }
    if (state.mood === 'noticed') setMood('calm');
    if (!f.path.length) {
      f.wait -= dt;
      if (f.wait > 0) { f.yaw += Math.sin(f.wait * 2.2) * dt * 1.3; return 0; }
      // Wander towards signs of life: the fire, the ruin, the path.
      const spots = [[-1.6, 4.9], [6.4, -4], [-9, 9], [3.4, 2.2], [0, -5], [-3, -5.6], [hero.position.x, hero.position.z], [hero.position.x, hero.position.z]] as const;
      // After a while he picks up her trail, so the wood never stays quiet for long.
      const [x, z] = trail > 16 ? spots[spots.length - 1]! : spots[Math.floor(Math.random() * spots.length)]!;
      f.path = hero.findPath(new THREE.Vector3(f.x, 0, f.z), new THREE.Vector3(x + Math.random() * 2 - 1, 0, z + Math.random() * 2 - 1));
      f.wait = 1 + Math.random() * 1.6;
      return 0;
    }
    const to = f.path[0]!, tx = to.x - f.x, tz = to.z - f.z, td = Math.hypot(tx, tz);
    if (td < 0.25) { f.path.shift(); return 0.5; }
    face(f, Math.atan2(tx, tz), dt, 6);
    walk(f, tx / td, tz / td, 2.1, dt);
    return 0.5;
  }

  function hunt(f: Foe, i: number, dt: number, swinging: number): number {
    const K = KINDS[f.kind], target = state.mood === 'hunted' ? hero.position : lastSeen;
    let dx = target.x - f.x, dz = target.z - f.z;
    const d = Math.hypot(dx, dz) || 0.001;
    f.rest -= dt;
    if (state.mood === 'hunted' && d < K.reach && f.rest <= 0 && (f.kind !== 'thrall' || swinging < 5)) {
      Object.assign(f, { act: 'attack', u: 0, length: K.swing, struck: false });
      return 0;
    }
    const direct = d < 7 && (d < 1 || reachOf(f.x, f.z, dx / d, dz / d, d) >= d - 0.05);
    if (direct) { dx /= d; dz /= d; } else [dx, dz] = downhill(f.x, f.z);
    // Close in to arm's length, then circle to fill the ring, but leave one gap.
    const stand = K.reach * 0.82;
    if (direct && d < stand) { dx *= -0.35; dz *= -0.35; }
    let sx = 0, sz = 0;
    foes.forEach((o, j) => {
      if (j === i || !o.live || o.act === 'dead') return;
      const ox = f.x - o.x, oz = f.z - o.z, gap = Math.hypot(ox, oz) || 0.01, need = K.radius + KINDS[o.kind].radius + 0.28;
      if (gap < need) { sx += (ox / gap) * (need - gap) * 2.4; sz += (oz / gap) * (need - gap) * 2.4; }
    });
    if (direct && d < 3.4) {
      const mine = Math.atan2(f.x - target.x, f.z - target.z), away = THREE.MathUtils.euclideanModulo(mine - gapYaw + Math.PI, Math.PI * 2) - Math.PI;
      if (Math.abs(away) < 0.55) { const k = Math.sign(away || 1) * 0.9; sx += Math.cos(mine) * k; sz -= Math.sin(mine) * k; }
    }
    let mx = dx + sx, mz = dz + sz;
    const m = Math.hypot(mx, mz);
    if (m > 1) { mx /= m; mz /= m; }
    const settled = direct && d < K.reach && Math.hypot(sx, sz) < 0.25;
    walk(f, settled ? 0 : mx, settled ? 0 : mz, K.speed * (state.mood === 'searching' ? 0.5 : 1), dt);
    face(f, direct ? Math.atan2(target.x - f.x, target.z - f.z) : Math.atan2(mx, mz), dt, 9);
    return settled ? 0 : Math.min(1, m) * (state.mood === 'searching' ? 0.5 : 1);
  }
  let gapYaw = 0;

  const m4 = new THREE.Matrix4(), at = new THREE.Vector3(), size = new THREE.Vector3(), flat = new THREE.Quaternion();
  return {
    state, scout,
    foes,
    canBurst: () => state.burst <= 0 && state.mood !== 'dead',
    usedBurst: () => { state.burst = AMBUSH.burst.cooldown; },
    canDodge: () => state.dodge <= 0 && state.mood !== 'dead',
    usedDodge: () => { state.dodge = AMBUSH.dodge.cooldown; },
    restart(start: THREE.Vector3): void {
      foes.forEach((f) => { f.live = false; f.body.root.visible = false; });
      waiting.length = 0;
      state.hp = AMBUSH.heroHp;
      state.kills = state.burst = state.dodge = state.hurt = 0;
      alarmed = false;
      state.mood = 'calm';
      scoutIn = 3;
      hero.reset(start);
    },
    update(dt: number, camera: THREE.Camera): void {
      since += dt;
      state.burst = Math.max(0, state.burst - dt);
      state.dodge = Math.max(0, state.dodge - dt);
      state.hurt = Math.max(0, state.hurt - dt * 2.5);
      state.shake = Math.max(0, state.shake - dt * 1.6);
      if (state.mood === 'calm') state.hp = Math.min(AMBUSH.heroHp, state.hp + AMBUSH.regen * dt);
      if (!scout.live && (state.mood === 'calm')) { scoutIn -= dt; if (scoutIn <= 0) sendScout(); }

      spawnClock += dt;
      for (const w of [...waiting]) if (spawnClock >= w.at) {
        waiting.splice(waiting.indexOf(w), 1);
        place(w.foe, w.x + Math.random() * 0.8 - 0.4, w.z + Math.random() * 0.8 - 0.4);
      }
      const chasing = state.mood === 'hunted' || state.mood === 'searching';
      if (chasing) {
        const spotted = foes.some((f) => f.live && f.act !== 'dead' && sees(f.x, f.z, 9.5));
        if (spotted) { lastSeen.copy(hero.position); unseen = 0; if (state.mood === 'searching') setMood('hunted'); } else unseen += dt;
        fieldIn -= dt;
        if (fieldIn <= 0) { spread(lastSeen); fieldIn = 0.22; }
        const left = foes.some((f) => f.live && f.act !== 'dead') || waiting.length > 0;
        if (!left) setMood('calm');
        else if (state.mood === 'hunted' && unseen > AMBUSH.lose && !waiting.length) setMood('searching');
        else if (state.mood === 'searching' && since > AMBUSH.search) {
          // They give up and slip back into the trees.
          foes.forEach((f) => { if (f.live && f.act !== 'dead') Object.assign(f, { act: 'dead', u: 0.7, length: 1.5 }); });
          setMood('calm');
        }
      }
      if (state.mood === 'hunted') {
        beat -= dt;
        if (beat <= 0) { sound.drum(beats % 4 === 0); beats += 1; beat = 0.36; }
        gapYaw += dt * 0.25;
        autoIn -= dt;
        if (autoIn <= 0 && !hero.busy) {
          let near: Foe | null = null, best = AMBUSH.auto.range;
          for (const f of foes) {
            const d = Math.hypot(f.x - hero.position.x, f.z - hero.position.z) - (f.kind === 'scout' && f.act === 'horn' ? 3 : 0);
            if (f.live && f.act !== 'dead' && f.rise > 0.6 && d < best && sees(f.x, f.z, 12)) { best = d; near = f; }
          }
          if (near) {
            const f = near, spot = new THREE.Vector3();
            autoIn = AMBUSH.auto.every;
            hero.tossAt(() => spot.set(f.x, hero.heightAt(f.x, f.z) + KINDS[f.kind].height * 0.6, f.z), () => hurtFoe(f, AMBUSH.auto.damage, hero.position.x, hero.position.z, 1.6));
          }
        }
      }

      const swinging = foes.filter((f) => f.live && f.kind === 'thrall' && f.act === 'attack').length;
      let crowd = 0, winding: Foe | null = null;
      foes.forEach((f, i) => {
        if (!f.live) return;
        const K = KINDS[f.kind];
        f.rise = Math.min(1, f.rise + dt * 2.2);
        f.seenHurt = Math.max(0, f.seenHurt - dt);
        let pace = 0;
        if (f.act === 'move') {
          if (state.mood === 'dead') pace = 0;
          else if (f === scout && !alarmed && !chasing) pace = patrol(f, dt);
          else if (chasing) pace = hunt(f, i, dt, swinging);
          else walk(f, 0, 0, 0, dt);
        } else {
          const before = f.u;
          f.u += dt / f.length;
          walk(f, 0, 0, 0, dt);
          if (f.act === 'attack') {
            const d = Math.hypot(hero.position.x - f.x, hero.position.z - f.z);
            if (f.u < 0.45) face(f, Math.atan2(hero.position.x - f.x, hero.position.z - f.z), dt, f.kind === 'brute' ? 2.5 : 7);
            if (f.kind === 'brute' && f.u < 0.55) winding = f;
            if (!f.struck && f.u >= 0.55) {
              f.struck = true;
              if (f.kind === 'brute') { sound.slam(); state.shake = Math.max(state.shake, 0.35); }
              const sx = f.x + Math.sin(f.yaw) * 1.4, sz = f.z + Math.cos(f.yaw) * 1.4;
              const hit = f.kind === 'brute' ? Math.hypot(hero.position.x - sx, hero.position.z - sz) < 1.75 : d < K.reach + 0.35;
              if (hit) hurtHero(K.damage);
            }
          }
          if (f.act === 'horn' && !alarmed && before * f.length < AMBUSH.horn.sounds && f.u * f.length >= AMBUSH.horn.sounds) { sound.horn(); soundAlarm(); state.shake = 0.3; }
          if (f.u >= 1) {
            if (f.act === 'dead') { f.live = false; f.body.root.visible = false; return; }
            f.rest = K.rest * (0.7 + Math.random() * 0.6);
            f.act = 'move';
          }
        }
        if (f.act !== 'dead' && Math.hypot(f.x - hero.position.x, f.z - hero.position.z) < 1.5 + K.radius * 0.4) crowd += f.kind === 'brute' ? 2 : 1;
        f.body.pose(dt, f.act, Math.min(1, f.u), pace);
        f.body.root.position.set(f.x, hero.heightAt(f.x, f.z) - (1 - f.rise) * 1.5, f.z);
        f.body.root.rotation.y = f.yaw;
      });
      state.hunters = foes.filter((f) => f.live && f.act !== 'dead').length + waiting.length;
      // Being packed in slows her: dodge, or burst a hole.
      hero.hooks.slow = crowd >= 5 ? 0.55 : crowd >= 3 ? 0.75 : 1;

      // ---- Draw the shared dressing -------------------------------------------------
      foes.forEach((f, i) => {
        const K = KINDS[f.kind], show = f.live && f.act !== 'dead', y = hero.heightAt(f.x, f.z);
        blobs.setMatrixAt(i, m4.compose(at.set(f.x, y + 0.05, f.z), flat, size.setScalar(show ? K.radius * 3.6 : 0)));
        const wide = f.kind === 'brute' ? 1.5 : 0.85, hurt = show && f.hp < K.hp && f.hp > 0;
        at.set(f.x, y + K.height + 0.25, f.z);
        bars.setMatrixAt(i * 2, m4.compose(at, camera.quaternion, size.set(hurt ? wide + 0.08 : 0, hurt ? 0.19 : 0, 1)));
        const share = Math.max(0, f.hp / K.hp), side = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
        at.addScaledVector(side, (-(1 - share) * wide) / 2);
        bars.setMatrixAt(i * 2 + 1, m4.compose(at, camera.quaternion, size.set(hurt ? wide * share : 0, hurt ? 0.11 : 0, 1)));
      });
      blobs.instanceMatrix.needsUpdate = bars.instanceMatrix.needsUpdate = true;

      const watching = scout.live && scout.act === 'move' && !chasing && state.mood !== 'dead';
      cone.visible = watching;
      if (watching) {
        const p = coneShape.getAttribute('position') as THREE.BufferAttribute;
        p.setXYZ(0, scout.x, hero.heightAt(scout.x, scout.z) + 0.14, scout.z);
        for (let i = 0; i <= RAYS; i += 1) {
          const a = scout.yaw - AMBUSH.sight.halfArc + (i / RAYS) * AMBUSH.sight.halfArc * 2, dx = Math.sin(a), dz = Math.cos(a), far = reachOf(scout.x, scout.z, dx, dz, AMBUSH.sight.range);
          p.setXYZ(i + 1, scout.x + dx * far, hero.heightAt(scout.x + dx * far, scout.z + dz * far) + 0.14, scout.z + dz * far);
        }
        p.needsUpdate = true;
        cone.material.color.setHex(0xffd87a).lerp(new THREE.Color(0xff3a1c), scout.aware);
        cone.material.opacity = 0.13 + scout.aware * 0.2;
      }
      const above = hero.heightAt(scout.x, scout.z) + 2.7;
      signs.ask.visible = watching && scout.aware > 0.12;
      signs.ask.position.set(scout.x, above, scout.z);
      signs.ask.material.opacity = Math.min(1, 0.35 + scout.aware);
      signs.cry.visible = scout.live && scout.act === 'horn';
      signs.cry.position.set(scout.x, above + Math.sin(since * 14) * 0.06, scout.z);
      const w = winding as Foe | null;
      warn.material.opacity = w ? 0.12 + w.u * 0.5 : 0;
      warn.visible = w !== null;
      if (w) { const x = w.x + Math.sin(w.yaw) * 1.4, z = w.z + Math.cos(w.yaw) * 1.4; warn.position.set(x, hero.heightAt(x, z) + 0.12, z); warn.scale.setScalar(1.75); }
      for (const p of [...pops]) {
        p.age += dt;
        p.sprite.position.y += dt * 1.7;
        p.sprite.material.opacity = Math.min(1, (0.75 - p.age) * 3);
        if (p.age > 0.75) {
          p.sprite.visible = false;
          pops.splice(pops.indexOf(p), 1);
          const key = String(p.sprite.userData.key);
          (spare.get(key) ?? spare.set(key, []).get(key)!).push(p.sprite);
        }
      }
    },
  };
}

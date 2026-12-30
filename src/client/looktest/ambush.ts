/**
 * The hunt, for the look test. Calm foraging, a Scout who notices, a horn, and
 * three rising waves; then the quiet, a level and a talent. Local and
 * throwaway, to judge the feeling. The real rules will run on the server.
 */
import * as THREE from 'three';
import { createFoe, type FoeAct, type FoeBody, type FoeKind } from './foes.ts';
import { createFx } from './fx.ts';
import { sound } from './sound.ts';
import type { Walkabout } from './walkabout.ts';

/** Every number here is a guess to tune by playing. */
export const RULES = {
  hp: 150, regen: 6,
  shot: { range: 8.5, every: 0.48, damage: 22, splash: 1.1, share: 0.5, sneakAttack: 3 },
  burst: { range: 9, radius: 2.7, damage: 60, push: 9, refill: 5, own: 2, carry: 6 },
  draught: { heal: 55, start: 1, carry: 3 },
  dodge: { cooldown: 1.1 },
  sight: { range: 9.5, halfArc: 0.95, near: 2.2, fill: 1.15, farRate: 0.4, fade: 3, sneakFill: 0.45, sneakRange: 0.72 },
  horn: { length: 1.8, sounds: 1 },
  waves: [
    { thralls: 8, brutes: 0, sides: 2, over: 1.6, next: 8 },
    { thralls: 14, brutes: 0, sides: 5, over: 2.2, next: 11 },
    { thralls: 13, brutes: 2, sides: 5, over: 3, next: 99 },
  ],
  /** Each hunt survived makes the next one this much bigger. */
  growth: 0.18, overlap: 4,
  attackers: 4, lose: 4, search: 6, firstScout: 7, nextScout: 16, trail: 24,
  xp: { thrall: 5, scout: 12, brute: 35, escape: 45 }, levels: [110, 330, 620, 980, 1400, 1900],
  herbs: 7, gather: 0.65, regrow: 26,
};
const KINDS: Record<FoeKind, { hp: number; speed: number; radius: number; reach: number; blow: number; damage: number; swing: number; hit: number; rest: number; height: number }> = {
  scout: { hp: 60, speed: 4.4, radius: 0.35, reach: 1.3, blow: 0.8, damage: 6, swing: 0.8, hit: 0.55, rest: 1.2, height: 1.6 },
  thrall: { hp: 40, speed: 4.3, radius: 0.4, reach: 1.45, blow: 0.85, damage: 10, swing: 0.85, hit: 0.55, rest: 0.9, height: 1.7 },
  brute: { hp: 420, speed: 3.3, radius: 0.85, reach: 2.4, blow: 1.9, damage: 28, swing: 1.6, hit: 0.55, rest: 1.3, height: 2.7 },
};
export type Mood = 'calm' | 'noticed' | 'hunted' | 'searching' | 'dead';

const mods = () => ({ damage: 0, haste: 1, splash: 1, twin: false, burstSize: 1, refill: 1, speed: 1, dodge: 1, hp: 0, sip: 1 });
type Mods = ReturnType<typeof mods>;
export interface Talent { id: string; name: string; text: string; icon: string; apply: (m: Mods) => void }
export const TALENTS: Talent[] = [
  { id: 'glass', name: 'Hot Glass', text: '+10 vial damage', icon: 'items/firepot.svg', apply: (m) => { m.damage += 10; } },
  { id: 'hands', name: 'Quick Hands', text: '+30% throw speed', icon: 'items/quickhand_charm.svg', apply: (m) => { m.haste *= 1.3; } },
  { id: 'splash', name: 'Wide Splash', text: '+70% splash size', icon: 'items/smoke.svg', apply: (m) => { m.splash *= 1.7; } },
  { id: 'twin', name: 'Twin Vials', text: 'Throw at 2 enemies', icon: 'items/throwing_knife.svg', apply: (m) => { m.twin = true; } },
  { id: 'boom', name: 'Big Burst', text: '+40% burst size', icon: 'items/flash_powder.svg', apply: (m) => { m.burstSize *= 1.4; } },
  { id: 'brew', name: 'Fast Brew', text: 'Bursts refill 40% faster', icon: 'items/candle.svg', apply: (m) => { m.refill *= 0.6; } },
  { id: 'feet', name: 'Light Feet', text: '+12% run speed', icon: 'items/courier_boots.svg', apply: (m) => { m.speed *= 1.12; } },
  { id: 'roll', name: 'Slippery', text: 'Dodge returns 45% faster', icon: 'player-hud/evade.webp', apply: (m) => { m.dodge *= 0.55; } },
  { id: 'hide', name: 'Tough Hide', text: '+45 health', icon: 'items/ironbark_charm.svg', apply: (m) => { m.hp += 45; } },
];

interface Foe {
  kind: FoeKind; body: FoeBody; live: boolean; hp: number; x: number; z: number; yaw: number; act: FoeAct; u: number; length: number;
  rest: number; struck: boolean; pushX: number; pushZ: number; wait: number; rise: number; aware: number; pace: number; goal: THREE.Vector3 | null; blowX: number; blowZ: number;
}
interface Herb { kind: 'ember' | 'moss'; x: number; z: number; group: THREE.Object3D; ready: boolean; regrow: number; grown: number }

export function createAmbush(scene: THREE.Scene, hero: Walkabout, trunks: { x: number; z: number; s: number }[], soft: THREE.Texture, plant: (kind: 'ember' | 'moss') => THREE.Object3D) {
  const { open, N, mid, cellOf, heightAt } = hero;
  const fx = createFx(scene, heightAt, soft);
  const state = {
    mood: 'calm' as Mood, hp: RULES.hp, maxHp: RULES.hp, attention: 0, bursts: RULES.burst.own, burstIn: 0, draughts: RULES.draught.start, dodge: 0,
    hurt: 0, trauma: 0, freeze: 0, kills: 0, hunts: 0, hunters: 0, wave: 0, xp: 0, level: 1, offers: [] as Talent[], owed: 0, hint: 0, mods: mods(),
    /** Set while a herb is in reach: how far picking it has got. */
    picking: null as { x: number; z: number; u: number } | null,
  };
  let trail = 0, since = 0, unseen = 0, shotIn = 0, scoutIn = RULES.firstScout, beat = 0, beats = 0, fieldIn = 0, alarmed = false, waveClock = 0, gapYaw = 0, clock = 0, bigHeld = false;
  const lastSeen = new THREE.Vector3();
  const waiting: { kind: FoeKind; at: number; x: number; z: number }[] = [];
  const input = { fire: false, gather: false };

  const foes: Foe[] = [];
  const recruit = (kind: FoeKind, n: number) => {
    for (let i = 0; i < n; i += 1) {
      const body = createFoe(kind, foes.length + 1);
      body.root.visible = false;
      scene.add(body.root);
      foes.push({ kind, body, live: false, hp: 0, x: 0, z: 0, yaw: 0, act: 'move', u: 0, length: 1, rest: 0, struck: false, pushX: 0, pushZ: 0, wait: 0, rise: 0, aware: 0, pace: 1, goal: null, blowX: 0, blowZ: 0 });
    }
  };
  recruit('scout', 1);
  recruit('thrall', 20);
  recruit('brute', 2);
  const scout = foes[0]!;
  const alive = (f: Foe) => f.live && f.act !== 'dead';

  // ---- Shared dressing ---------------------------------------------------------------------
  const blobs = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ alphaMap: soft, color: 0x02060c, transparent: true, opacity: 0.75, depthWrite: false }), foes.length);
  const bars = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false }), foes.length * 2);
  bars.renderOrder = 20;
  blobs.frustumCulled = bars.frustumCulled = false;
  const nothing = new THREE.Matrix4().makeScale(0, 0, 0);
  foes.forEach((_, i) => {
    bars.setColorAt(i * 2, new THREE.Color(0x12090a));
    bars.setColorAt(i * 2 + 1, new THREE.Color(0xd8412c));
    blobs.setMatrixAt(i, nothing);
    bars.setMatrixAt(i * 2, nothing);
    bars.setMatrixAt(i * 2 + 1, nothing);
  });
  scene.add(blobs, bars);
  const RAYS = 30;
  const coneShape = new THREE.BufferGeometry();
  coneShape.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((RAYS + 2) * 3), 3));
  coneShape.setIndex(Array.from({ length: RAYS }, (_, i) => [0, i + 1, i + 2]).flat());
  const cone = new THREE.Mesh(coneShape, new THREE.MeshBasicMaterial({ color: 0xffd87a, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }));
  cone.frustumCulled = false;
  cone.renderOrder = 3;
  scene.add(cone);
  // Where the burst will land, always under the cursor.
  const reticle = new THREE.Mesh(new THREE.RingGeometry(0.955, 1, 56).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffb45a, transparent: true, opacity: 0.5, depthWrite: false, depthTest: false }));
  reticle.renderOrder = 4;
  scene.add(reticle);
  const glyph = (text: string, colour: string, size = 1) => {
    const c = document.createElement('canvas');
    c.width = c.height = 96;
    const pen = c.getContext('2d')!;
    pen.font = `bold ${text.length > 2 ? 40 : text.length > 1 ? 54 : 84}px Georgia, serif`;
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    pen.lineWidth = 11;
    pen.lineJoin = 'round';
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
  const pops: { sprite: THREE.Sprite; age: number; key: string; size: number }[] = [], spare = new Map<string, THREE.Sprite[]>();
  const pop = (text: string, colour: string, x: number, y: number, z: number, size: number) => {
    const key = text + colour, sprite = spare.get(key)?.pop() ?? glyph(text, colour);
    sprite.position.set(x + Math.random() * 0.5 - 0.25, y, z);
    sprite.visible = true;
    pops.push({ sprite, age: 0, key, size });
  };

  // ---- Senses ---------------------------------------------------------------------------------
  const walls = hero.blockers.filter((b) => !b.low && b.r >= 0.6);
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
  const fields = { hunt: new Float32Array(N * N), scout: new Float32Array(N * N) };
  const queue = new Int32Array(N * N);
  function spread(field: Float32Array, x: number, z: number): void {
    field.fill(1e6);
    let head = 0, tail = 0;
    const cx = cellOf(x), cz = cellOf(z);
    // She can squeeze where they can't: start from every open cell beside her.
    for (let r = 0; r <= 4 && !tail; r += 1) for (let dz = -r; dz <= r; dz += 1) for (let dx = -r; dx <= r; dx += 1) {
      const nx = cx + dx, nz = cz + dz;
      if (nx < 0 || nz < 0 || nx >= N || nz >= N || !open[nz * N + nx] || field[nz * N + nx] === 0) continue;
      field[nz * N + nx] = 0;
      queue[tail++] = nz * N + nx;
    }
    while (head < tail) {
      const c = queue[head++]!, x0 = c % N, z0 = (c - x0) / N, next = field[c]! + 1;
      for (let k = 0; k < 4; k += 1) {
        const nx = x0 + (k === 0 ? 1 : k === 1 ? -1 : 0), nz = z0 + (k === 2 ? 1 : k === 3 ? -1 : 0);
        if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
        const n = nz * N + nx;
        if (!open[n] || field[n]! <= next) continue;
        field[n] = next;
        queue[tail++] = n;
      }
    }
  }
  function downhill(field: Float32Array, x: number, z: number): [number, number] {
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

  // ---- Arrivals ----------------------------------------------------------------------------------
  function place(f: Foe, x: number, z: number): void {
    Object.assign(f, { live: true, hp: KINDS[f.kind].hp, x, z, yaw: Math.atan2(hero.position.x - x, hero.position.z - z), act: 'move', u: 0, rest: 0.25, pushX: 0, pushZ: 0, wait: 0, rise: 0, aware: 0, goal: null, pace: f.kind === 'thrall' ? 0.88 + Math.random() * 0.36 : 1 });
    f.body.root.visible = true;
  }
  function sendScout(): void {
    trail = 0;
    spread(fields.hunt, hero.position.x, hero.position.z);
    let best = -1, score = -1e9;
    for (let i = 0; i < 400; i += 1) {
      const c = Math.floor(Math.random() * N * N), x = mid(c % N), z = mid(Math.floor(c / N)), d = Math.hypot(x - hero.position.x, z - hero.position.z);
      if (!open[c] || fields.hunt[c]! > 1e5 || d < 11 || d > 19) continue;
      const s = -Math.abs(d - 14) + (sees(x, z, 30) ? -4 : 0);
      if (s > score) { score = s; best = c; }
    }
    if (best >= 0) place(scout, mid(best % N), mid(Math.floor(best / N)));
  }
  function sendWave(): void {
    const wave = RULES.waves[state.wave];
    if (!wave) return;
    state.wave += 1;
    waveClock = 0;
    spread(fields.hunt, hero.position.x, hero.position.z);
    const ways = Array.from({ length: 6 }, () => ({ cell: -1, score: -1e9 }));
    for (let c = 0; c < N * N; c += 1) {
      if (!open[c] || fields.hunt[c]! > 1e5) continue;
      const x = mid(c % N), z = mid(Math.floor(c / N)), dx = x - hero.position.x, dz = z - hero.position.z, d = Math.hypot(dx, dz);
      if (d < 9.5 || d > 17) continue;
      const cover = trunks.reduce((m, t) => Math.min(m, Math.hypot(t.x - x, t.z - z)), 9);
      const s = -Math.abs(d - 11.5) - cover * 1.2 - fields.hunt[c]! * 0.05;
      const k = Math.min(5, Math.floor(((Math.atan2(dz, dx) + Math.PI) / (Math.PI * 2)) * 6));
      if (s > ways[k]!.score) ways[k] = { cell: c, score: s };
    }
    const doors = ways.filter((w) => w.cell >= 0).sort(() => Math.random() - 0.5).slice(0, wave.sides);
    if (!doors.length) return;
    const add = (kind: FoeKind, at: number, k: number) => { const c = doors[k % doors.length]!.cell; waiting.push({ kind, at: clock + at, x: mid(c % N), z: mid(Math.floor(c / N)) }); };
    const crowd = Math.round(wave.thralls * (1 + RULES.growth * state.hunts));
    for (let i = 0; i < crowd; i += 1) add('thrall', (i / crowd) * wave.over, i);
    for (let i = 0; i < wave.brutes; i += 1) add('brute', 1 + i * 6, i + 1);
    if (state.wave > 1) { sound.horn(); shake(0.35); }
  }
  const shake = (t: number) => { state.trauma = Math.min(1, state.trauma + t); };

  // ---- Harm ------------------------------------------------------------------------------------------
  function hurtFoe(f: Foe, damage: number, fromX: number, fromZ: number, push: number, big: boolean): void {
    if (!alive(f)) return;
    const K = KINDS[f.kind], y = heightAt(f.x, f.z);
    f.hp -= damage;
    f.body.flash = 1;
    const d = Math.hypot(f.x - fromX, f.z - fromZ) || 1, weight = f.kind === 'brute' ? 0.22 : 1;
    f.pushX += ((f.x - fromX) / d) * push * weight;
    f.pushZ += ((f.z - fromZ) / d) * push * weight;
    pop(String(Math.round(damage)), big ? '#ffb43a' : '#f4f0d8', f.x, y + K.height + 0.2, f.z, big ? 1 : 0.7);
    fx.burst(f.x, y + K.height * 0.6, f.z, big ? 0xffc04a : 0x9dff5a, big ? 5 : 3, 3.2);
    if (f.hp <= 0) {
      Object.assign(f, { act: 'dead', u: 0, length: 0.95 });
      state.kills += 1;
      fx.burst(f.x, y + K.height * 0.5, f.z, f.kind === 'brute' ? 0x7f9a5a : 0xb5a078, f.kind === 'brute' ? 26 : 8, f.kind === 'brute' ? 6 : 4.2);
      fx.motes(f.x, y + 0.8, f.z, f.kind === 'brute' ? 9 : f.kind === 'scout' ? 4 : 2);
      gain(RULES.xp[f.kind]);
      sound.die();
      if (f.kind === 'brute') { shake(0.6); state.freeze = Math.max(state.freeze, 0.12); }
    } else {
      // Light enemies are knocked out of whatever they were doing; Brutes only by a burst.
      if (f.act !== 'horn' && (f.kind !== 'brute' || (big && f.act !== 'stagger')) && (big || f.act !== 'attack' || f.u < KINDS[f.kind].hit * 0.5)) { Object.assign(f, { act: 'stagger', u: 0, length: f.kind === 'brute' ? 0.7 : big ? 0.4 : 0.2 }); f.rest = Math.max(f.rest, 0.25); }
      sound.hit();
    }
  }
  function hurtHero(damage: number, x: number, z: number): void {
    if (state.mood === 'dead' || hero.safe) return;
    state.hp = Math.max(0, state.hp - damage);
    state.hurt = 1;
    const heavy = damage > 15, d = Math.hypot(hero.position.x - x, hero.position.z - z) || 1;
    shake(heavy ? 0.65 : 0.28);
    state.freeze = Math.max(state.freeze, heavy ? 0.09 : 0.035);
    hero.push.set(((hero.position.x - x) / d) * (heavy ? 11 : 3), ((hero.position.z - z) / d) * (heavy ? 11 : 3));
    hero.squash();
    fx.burst(hero.position.x, hero.position.y + 1.1, hero.position.z, 0xff5a3a, heavy ? 10 : 4, 3.6);
    sound.hurt();
    if (state.hp <= 0) { setMood('dead'); hero.control.down = true; shake(1); state.freeze = 0.25; }
  }
  function gain(xp: number): void {
    state.xp += xp;
    while (state.level <= RULES.levels.length && state.xp >= RULES.levels[state.level - 1]!) {
      state.level += 1;
      state.owed += 1;
      sound.level();
      fx.ring(hero.position.x, hero.position.z, 3, 0x7fffd8);
    }
  }
  const taken = new Set<string>();
  function offer(): void {
    if (!state.owed || state.offers.length) return;
    const left = TALENTS.filter((t) => !taken.has(t.id)).sort(() => Math.random() - 0.5).slice(0, 3);
    if (left.length) state.offers = left; else state.owed = 0;
  }
  function setMood(m: Mood): void {
    if (state.mood === m) return;
    const was = state.mood;
    state.mood = m;
    since = 0;
    if (m === 'calm' && (was === 'hunted' || was === 'searching')) {
      if (was === 'searching') gain(RULES.xp.escape);
      sound.safe();
      scoutIn = RULES.nextScout;
      if (alarmed) state.hunts += 1;
      alarmed = false;
      waiting.length = 0;
      state.wave = 0;
      beats = 0;
    }
  }

  // ---- Her attacks -----------------------------------------------------------------------------------------
  const GREEN = new THREE.Color(0.55, 1.9, 0.35), ORANGE = new THREE.Color(2.2, 1.0, 0.25);
  const chest = (f: Foe, out: THREE.Vector3) => out.set(f.x, heightAt(f.x, f.z) + KINDS[f.kind].height * 0.6, f.z);
  /** Prefer whoever is closest to the cursor, among those close to her. */
  function pick(skip: Foe | null): Foe | null {
    let best: Foe | null = null, score = 1e9;
    for (const f of foes) {
      if (!alive(f) || f === skip || f.rise < 0.5) continue;
      const d = Math.hypot(f.x - hero.position.x, f.z - hero.position.z);
      if (d > RULES.shot.range || !sees(f.x, f.z, RULES.shot.range + 1)) continue;
      const s = d + Math.hypot(f.x - hero.aim.x, f.z - hero.aim.z) * 0.55 - (d < 2 ? 2.5 : 0) - (f.act === 'horn' ? 6 : 0);
      if (s < score) { score = s; best = f; }
    }
    return best;
  }
  function splashAt(p: THREE.Vector3, main: Foe | null, damage: number): void {
    const radius = RULES.shot.splash * state.mods.splash;
    if (main) hurtFoe(main, damage, hero.position.x, hero.position.z, 3.2, damage >= 60);
    for (const f of foes) if (f !== main && alive(f) && Math.hypot(f.x - p.x, f.z - p.z) < radius + KINDS[f.kind].radius) hurtFoe(f, main ? damage * RULES.shot.share : damage, p.x, p.z, 2.4, false);
    if (!main) { fx.burst(p.x, p.y + 0.2, p.z, 0x9dff5a, 5, 3); sound.hit(); }
  }
  function shoot(): void {
    const manual = input.fire, hidden = state.mood === 'calm' || state.mood === 'noticed';
    if (!manual && (state.mood !== 'hunted' || !alarmed)) return; // stopping the horn is hers to do
    let mark = pick(null);
    // Holding fire goes where you point, snapping gently to someone near the cursor.
    if (manual && mark && Math.hypot(mark.x - hero.aim.x, mark.z - hero.aim.z) > 1.6) mark = foes.filter((f) => alive(f) && Math.hypot(f.x - hero.aim.x, f.z - hero.aim.z) < 1.6)[0] ?? null;
    if (!manual && !mark) return;
    const damage = (RULES.shot.damage + state.mods.damage) * (hidden ? RULES.shot.sneakAttack : 1), target = mark, spot = new THREE.Vector3(), rate = 2.5 * state.mods.haste;
    if (target) chest(target, spot);
    else {
      const d = Math.min(RULES.shot.range, Math.hypot(hero.aim.x - hero.position.x, hero.aim.z - hero.position.z)), a = Math.atan2(hero.aim.x - hero.position.x, hero.aim.z - hero.position.z);
      spot.set(hero.position.x + Math.sin(a) * d, 0, hero.position.z + Math.cos(a) * d);
      spot.y = heightAt(spot.x, spot.z) + 0.15;
    }
    const second = state.mods.twin && target ? pick(target) : null;
    const ok = hero.toss({ at: () => (target && target.live ? chest(target, spot) : spot), rate, speed: 26, arc: 0.05, size: 0.85, colour: GREEN, land: (p) => {
      splashAt(p, target && alive(target) ? target : null, damage);
      if (second && alive(second)) { fx.burst(p.x, p.y, p.z, 0x9dff5a, 4, 4); splashAt(chest(second, new THREE.Vector3()), second, damage * 0.8); }
    } });
    if (ok) { shotIn = RULES.shot.every / state.mods.haste; sound.swing(); }
  }
  const burstSpot = new THREE.Vector3();
  function aimBurst(out: THREE.Vector3): THREE.Vector3 {
    const dx = hero.aim.x - hero.position.x, dz = hero.aim.z - hero.position.z, d = Math.hypot(dx, dz) || 1, k = Math.min(1, RULES.burst.range / d);
    out.set(hero.position.x + dx * k, 0, hero.position.z + dz * k);
    out.y = heightAt(out.x, out.z);
    return out;
  }
  function burst(): boolean {
    if (state.bursts < 1) return false;
    const spot = aimBurst(new THREE.Vector3());
    if (!hero.toss({ at: () => spot, rate: 1.9, speed: 17, arc: 0.2, size: 1.5, colour: ORANGE, cutIn: true, land: (p) => {
      const radius = RULES.burst.radius * state.mods.burstSize;
      fx.ring(p.x, p.z, radius, 0xffa03a);
      fx.burst(p.x, p.y + 0.3, p.z, 0xffa03a, 22, 7);
      sound.smash();
      sound.slam();
      let n = 0;
      for (const f of foes) if (alive(f) && Math.hypot(f.x - p.x, f.z - p.z) < radius + KINDS[f.kind].radius) { hurtFoe(f, RULES.burst.damage + state.mods.damage, p.x, p.z, RULES.burst.push, true); n += 1; }
      shake(n ? 0.5 : 0.25);
      if (n) state.freeze = Math.max(state.freeze, Math.min(0.09, 0.04 + n * 0.012));
    } })) return false;
    state.bursts -= 1;
    sound.throwBig();
    return true;
  }

  // Presses made a moment too early are remembered instead of lost.
  const buffer = { burst: 0, dodge: 0 };

  // ---- Herbs ---------------------------------------------------------------------------------------------------
  const herbs: Herb[] = Array.from({ length: RULES.herbs }, (_, i) => {
    const kind = i % 3 === 2 ? 'moss' as const : 'ember' as const, group = plant(kind);
    scene.add(group);
    return { kind, x: 0, z: 0, group, ready: false, regrow: 0, grown: 0 };
  });
  function sow(h: Herb): void {
    spread(fields.scout, 1.5, 3.6);
    for (let t = 0; t < 900; t += 1) {
      const c = Math.floor(Math.random() * N * N), x = mid(c % N), z = mid(Math.floor(c / N));
      if (!open[c] || fields.scout[c]! > 1e5 || Math.hypot(x, z) > 15 || Math.hypot(x - hero.position.x, z - hero.position.z) < 5) continue;
      if (Math.hypot(x + 1.6, z - 1.6) < 4 || herbs.some((o) => o.ready && Math.hypot(o.x - x, o.z - z) < 4)) continue;
      Object.assign(h, { x, z, ready: true, grown: 0 });
      h.group.position.set(x, heightAt(x, z), z);
      return;
    }
  }
  herbs.forEach(sow);
  function forage(dt: number): void {
    let near: Herb | null = null;
    for (const h of herbs) {
      if (!h.ready) { h.regrow -= dt; if (h.regrow <= 0) sow(h); }
      h.grown = Math.min(1, h.grown + dt * 1.5);
      h.group.scale.setScalar(h.ready ? h.grown * (1 + Math.sin(clock * 2.4 + h.x) * 0.04) : 0);
      if (h.ready && Math.hypot(h.x - hero.position.x, h.z - hero.position.z) < 1.5) near = h;
    }
    const c = hero.control, h = near as Herb | null;
    if (h && input.gather && state.mood !== 'dead' && hero.steer.lengthSq() === 0) {
      c.gathering += dt;
      if (c.gathering >= RULES.gather) {
        c.gathering = 0;
        input.gather = false;
        h.ready = false;
        h.regrow = RULES.regrow;
        fx.burst(h.x, heightAt(h.x, h.z) + 0.4, h.z, h.kind === 'ember' ? 0xffa03a : 0x7fffb0, 12, 3.4);
        if (h.kind === 'ember') state.bursts = Math.min(RULES.burst.carry, state.bursts + 1); else state.draughts = Math.min(RULES.draught.carry, state.draughts + 1);
        pop('+1', h.kind === 'ember' ? '#ffb43a' : '#8dffb8', h.x, heightAt(h.x, h.z) + 1.4, h.z, 1.1);
        gain(8);
        sound.pick();
      }
    } else c.gathering = 0;
    state.picking = h ? { x: h.x, z: h.z, u: c.gathering / RULES.gather } : null;
  }

  // ---- Enemy minds -------------------------------------------------------------------------------------------------
  function walk(f: Foe, dx: number, dz: number, speed: number, dt: number): void {
    const x = f.x + (dx * speed + f.pushX) * dt, z = f.z + (dz * speed + f.pushZ) * dt;
    const ok = (a: number, b: number) => open[cellOf(b) * N + cellOf(a)] === 1;
    if (ok(x, z)) { f.x = x; f.z = z; } else if (ok(x, f.z)) f.x = x; else if (ok(f.x, z)) f.z = z; else if (!ok(f.x, f.z)) { f.x = x; f.z = z; }
    f.pushX *= Math.exp(-8 * dt);
    f.pushZ *= Math.exp(-8 * dt);
  }
  const wrap = (a: number) => THREE.MathUtils.euclideanModulo(a + Math.PI, Math.PI * 2) - Math.PI;
  const face = (f: Foe, yaw: number, dt: number, rate: number) => { f.yaw += wrap(yaw - f.yaw) * Math.min(1, dt * rate); };
  const HAUNTS = [[-1.6, 5.4], [6.4, -4], [-9, 9], [3.4, 2.2], [0, -5], [-3, -5.6], [9, -9]] as const;

  function patrol(f: Foe, dt: number): number {
    const dx = hero.position.x - f.x, dz = hero.position.z - f.z, d = Math.hypot(dx, dz), S = RULES.sight, sly = hero.control.sneaking;
    const range = S.range * (sly ? S.sneakRange : 1), off = Math.abs(wrap(Math.atan2(dx, dz) - f.yaw));
    const visible = sees(f.x, f.z, range) && (off < S.halfArc || d < S.near);
    f.aware = THREE.MathUtils.clamp(f.aware + dt * (visible ? ((1 - (1 - S.farRate) * (d / range)) / S.fill) * (sly ? S.sneakFill : 1) : -1 / S.fade), 0, 1);
    if (f.hp < KINDS.scout.hp) f.aware = 1;
    state.attention = f.aware;
    trail += dt;
    if (f.aware >= 1) {
      Object.assign(f, { act: 'horn', u: 0, length: RULES.horn.length, struck: false });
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
    if (!f.goal) {
      f.wait -= dt;
      if (f.wait > 0) { f.yaw += Math.sin(f.wait * 2.2) * dt * 1.3; return 0; }
      const [x, z] = trail > RULES.trail ? [hero.position.x, hero.position.z] as const : HAUNTS[Math.floor(Math.random() * HAUNTS.length)]!;
      f.goal = new THREE.Vector3(x + Math.random() * 2 - 1, 0, z + Math.random() * 2 - 1);
      spread(fields.scout, f.goal.x, f.goal.z);
      f.wait = 1 + Math.random() * 1.4;
      return 0;
    }
    if (fields.scout[cellOf(f.z) * N + cellOf(f.x)]! < 2) { f.goal = null; return 0.4; }
    const [gx, gz] = downhill(fields.scout, f.x, f.z);
    if (!gx && !gz) { f.goal = null; return 0; }
    face(f, Math.atan2(gx, gz), dt, 4.5);
    walk(f, Math.sin(f.yaw), Math.cos(f.yaw), 2.2, dt);
    return 0.5;
  }

  function hunt(f: Foe, i: number, dt: number, swinging: number): number {
    const K = KINDS[f.kind], seen = state.mood === 'hunted', target = seen ? hero.position : lastSeen;
    let dx = target.x - f.x, dz = target.z - f.z;
    const d = Math.hypot(dx, dz) || 0.001;
    f.rest -= dt;
    if (seen && d < K.reach && f.rest <= 0 && (f.kind === 'brute' || swinging < RULES.attackers)) {
      Object.assign(f, { act: 'attack', u: 0, length: K.swing, struck: false });
      return 0;
    }
    const direct = d < 7 && (d < 1 || reachOf(f.x, f.z, dx / d, dz / d, d) >= d - 0.05);
    if (direct) { dx /= d; dz /= d; } else [dx, dz] = downhill(fields.hunt, f.x, f.z);
    if (direct && d < K.reach * 0.75) { dx *= -0.4; dz *= -0.4; }
    let sx = 0, sz = 0;
    foes.forEach((o, j) => {
      if (j === i || !alive(o)) return;
      const ox = f.x - o.x, oz = f.z - o.z, gap = Math.hypot(ox, oz) || 0.01, need = K.radius + KINDS[o.kind].radius + 0.3;
      if (gap < need) { sx += (ox / gap) * (need - gap) * 2.6; sz += (oz / gap) * (need - gap) * 2.6; }
    });
    if (direct && d < 3.6) { // always leave one way out of the ring
      const mine = Math.atan2(f.x - target.x, f.z - target.z), away = wrap(mine - gapYaw);
      if (Math.abs(away) < 0.6) { const k = Math.sign(away || 1); sx += Math.cos(mine) * k; sz -= Math.sin(mine) * k; }
    }
    let mx = dx + sx, mz = dz + sz;
    const m = Math.hypot(mx, mz);
    if (m > 1) { mx /= m; mz /= m; }
    const settled = direct && d < K.reach * 0.95 && Math.hypot(sx, sz) < 0.25;
    if (!settled) walk(f, mx, mz, K.speed * f.pace * (seen ? 1 : 0.5), dt); else walk(f, 0, 0, 0, dt);
    face(f, direct ? Math.atan2(target.x - f.x, target.z - f.z) : Math.atan2(mx, mz), dt, 10);
    return settled ? 0 : Math.min(1, m) * (seen ? 1 : 0.5);
  }

  const m4 = new THREE.Matrix4(), at = new THREE.Vector3(), size = new THREE.Vector3(), flat = new THREE.Quaternion(), side = new THREE.Vector3();
  return {
    state, foes, scout, input, herbs,
    pressBurst(): void { if (state.bursts < 1) { sound.empty(); state.hint = 1; } else buffer.burst = 0.35; },
    pressDodge(): void { buffer.dodge = 0.2; },
    drink(): void {
      if (state.mood === 'dead') return;
      if (!state.draughts || state.hp >= state.maxHp) { sound.empty(); return; }
      state.draughts -= 1;
      state.hp = Math.min(state.maxHp, state.hp + RULES.draught.heal);
      fx.burst(hero.position.x, hero.position.y + 1.2, hero.position.z, 0x7fffb0, 14, 3.4);
      pop(`+${RULES.draught.heal}`, '#8dffb8', hero.position.x, hero.position.y + 2.6, hero.position.z, 1.2);
      sound.drink();
    },
    choose(i: number): void {
      const t = state.offers[i];
      if (!t) return;
      const hpWas = state.mods.hp;
      t.apply(state.mods);
      taken.add(t.id);
      state.maxHp = RULES.hp + state.mods.hp;
      state.hp += state.mods.hp - hpWas;
      hero.control.speed = state.mods.speed;
      state.offers = [];
      state.owed -= 1;
      fx.ring(hero.position.x, hero.position.z, 2.6, 0xffd87a);
      sound.level();
      offer();
    },
    restart(start: THREE.Vector3): void {
      foes.forEach((f) => { f.live = false; f.body.root.visible = false; });
      waiting.length = 0;
      taken.clear();
      Object.assign(state, { mood: 'calm', hp: RULES.hp, maxHp: RULES.hp, attention: 0, bursts: RULES.burst.own, burstIn: 0, draughts: RULES.draught.start, dodge: 0, hurt: 0, trauma: 0, freeze: 0, kills: 0, hunts: 0, wave: 0, xp: 0, level: 1, offers: [], owed: 0, mods: mods() });
      hero.control.speed = 1;
      alarmed = false;
      scoutIn = RULES.firstScout;
      hero.reset(start);
    },
    update(dt: number, camera: THREE.Camera): void {
      clock += dt;
      since += dt;
      state.dodge = Math.max(0, state.dodge - dt);
      state.hint = Math.max(0, state.hint - dt * 3);
      state.hurt = Math.max(0, state.hurt - dt * 2.5);
      // The two she brews herself come back; foraged ones are extra.
      if (state.bursts < RULES.burst.own) { state.burstIn += dt / (RULES.burst.refill * state.mods.refill); if (state.burstIn >= 1) { state.burstIn = 0; state.bursts += 1; } } else state.burstIn = 0;
      if (state.mood === 'calm') { state.hp = Math.min(state.maxHp, state.hp + RULES.regen * dt); if (since > 1.2) offer(); }
      const chasing = state.mood === 'hunted' || state.mood === 'searching';
      hero.control.combat = chasing || input.fire;
      if (!scout.live && state.mood === 'calm' && !state.offers.length) { scoutIn -= dt; if (scoutIn <= 0) sendScout(); }

      buffer.dodge -= dt;
      buffer.burst -= dt;
      if (buffer.dodge > 0 && state.dodge <= 0 && hero.dodge()) { buffer.dodge = 0; state.dodge = RULES.dodge.cooldown * state.mods.dodge; sound.dodge(); fx.burst(hero.position.x, hero.position.y + 0.2, hero.position.z, 0xb9a88a, 6, 2.4); }
      if (buffer.burst > 0 && burst()) buffer.burst = 0;
      shotIn -= dt;
      if (shotIn <= 0 && buffer.burst <= 0 && !hero.throwing && !hero.dodging && state.mood !== 'dead' && hero.control.gathering <= 0) shoot();
      forage(dt);

      for (const w of [...waiting]) if (clock >= w.at) {
        const f = foes.find((o) => o.kind === w.kind && !o.live);
        if (!f) continue; // everyone is on the field; the next one waits
        waiting.splice(waiting.indexOf(w), 1);
        place(f, w.x + Math.random() * 0.9 - 0.45, w.z + Math.random() * 0.9 - 0.45);
      }
      const count = foes.filter(alive).length;
      if (chasing) {
        if (foes.some((f) => alive(f) && sees(f.x, f.z, 10))) { lastSeen.copy(hero.position); unseen = 0; if (state.mood === 'searching') setMood('hunted'); } else unseen += dt;
        fieldIn -= dt;
        if (fieldIn <= 0) { spread(fields.hunt, lastSeen.x, lastSeen.z); fieldIn = 0.18; }
        waveClock += dt;
        const wave = RULES.waves[state.wave - 1], more = alarmed && state.wave < RULES.waves.length;
        if (state.mood === 'hunted' && more && wave && !waiting.length && (waveClock > wave.next + wave.over || (count <= RULES.overlap && waveClock > wave.over + 0.6))) sendWave();
        else if (!count && !waiting.length && !more) setMood('calm');
        else if (state.mood === 'hunted' && unseen > RULES.lose) setMood('searching');
        else if (state.mood === 'searching' && since > RULES.search) {
          foes.forEach((f) => { if (alive(f)) Object.assign(f, { act: 'dead', u: 0.72, length: 1.5 }); });
          setMood('calm');
        }
      }
      if (state.mood === 'hunted') {
        beat -= dt;
        if (beat <= 0) { sound.drum(beats % 4 === 0); beats += 1; beat = 0.42 - Math.min(3, state.wave) * 0.045; }
        gapYaw += dt * 0.3;
      }

      const swinging = foes.filter((f) => alive(f) && f.kind !== 'brute' && f.act === 'attack').length;
      foes.forEach((f, i) => {
        if (!f.live) return;
        const K = KINDS[f.kind];
        f.rise = Math.min(1, f.rise + dt * 2.4);
        let pace = 0;
        if (f.act === 'move') {
          if (f === scout && !alarmed && !chasing && state.mood !== 'dead') pace = patrol(f, dt);
          else if (chasing) pace = hunt(f, i, dt, swinging);
          else walk(f, 0, 0, 0, dt);
        } else {
          const before = f.u;
          f.u += dt / f.length;
          walk(f, 0, 0, 0, dt);
          if (f.act === 'attack') {
            // He commits to a spot part-way through the wind-up. Step out of the circle and it misses.
            if (f.u < K.hit * 0.62) {
              face(f, Math.atan2(hero.position.x - f.x, hero.position.z - f.z), dt, f.kind === 'brute' ? 5 : 12);
              const out = f.kind === 'brute' ? 1.7 : 0.95;
              f.blowX = f.x + Math.sin(f.yaw) * out;
              f.blowZ = f.z + Math.cos(f.yaw) * out;
            }
            if (f.u < K.hit) fx.warn(f.blowX, f.blowZ, K.blow, f.u / K.hit);
            if (!f.struck && f.u >= K.hit) {
              f.struck = true;
              if (f.kind === 'brute') { sound.slam(); shake(0.4); fx.ring(f.blowX, f.blowZ, K.blow, 0xff6a3a); fx.burst(f.blowX, heightAt(f.blowX, f.blowZ) + 0.1, f.blowZ, 0x8a6a4a, 14, 5); } else sound.swing();
              if (Math.hypot(hero.position.x - f.blowX, hero.position.z - f.blowZ) < K.blow + 0.22) hurtHero(K.damage, f.x, f.z);
            }
          }
          if (f.act === 'horn' && !alarmed && before * f.length < RULES.horn.sounds && f.u * f.length >= RULES.horn.sounds) { sound.horn(); alarmed = true; state.wave = 0; sendWave(); shake(0.4); }
          if (f.u >= 1) {
            if (f.act === 'dead') { f.live = false; f.body.root.visible = false; return; }
            if (f.act === 'attack') f.rest = K.rest * (0.7 + Math.random() * 0.6);
            f.act = 'move';
          }
        }
        f.body.pose(dt, f.act, Math.min(1, f.u), pace);
        f.body.root.position.set(f.x, heightAt(f.x, f.z) - (1 - f.rise) * 1.5, f.z);
        f.body.root.rotation.y = f.yaw;
      });
      state.hunters = count + waiting.length;
      const got = fx.update(dt, hero.position);
      if (got) sound.mote(fx.collected);

      // ---- Draw the shared dressing ---------------------------------------------------------------
      side.set(1, 0, 0).applyQuaternion(camera.quaternion);
      foes.forEach((f, i) => {
        const K = KINDS[f.kind], show = alive(f), y = heightAt(f.x, f.z), wide = f.kind === 'brute' ? 1.6 : 0.85, hurt = show && f.hp < K.hp;
        blobs.setMatrixAt(i, m4.compose(at.set(f.x, y + 0.05, f.z), flat, size.setScalar(show ? K.radius * 3.6 : 0)));
        at.set(f.x, y + K.height + 0.25, f.z);
        bars.setMatrixAt(i * 2, m4.compose(at, camera.quaternion, size.set(hurt ? wide + 0.08 : 0, hurt ? 0.19 : 0, 1)));
        const share = Math.max(0, f.hp / K.hp);
        at.addScaledVector(side, (-(1 - share) * wide) / 2);
        bars.setMatrixAt(i * 2 + 1, m4.compose(at, camera.quaternion, size.set(hurt ? wide * share : 0, hurt ? 0.11 : 0, 1)));
      });
      blobs.instanceMatrix.needsUpdate = bars.instanceMatrix.needsUpdate = true;
      const big = state.bursts >= 1;
      if (big && !bigHeld) reticle.scale.setScalar(4);
      bigHeld = big;
      aimBurst(burstSpot);
      reticle.position.set(burstSpot.x, burstSpot.y + 0.1, burstSpot.z);
      reticle.scale.setScalar(THREE.MathUtils.lerp(reticle.scale.x, RULES.burst.radius * state.mods.burstSize, Math.min(1, dt * 12)));
      reticle.material.opacity = state.mood === 'dead' ? 0 : big ? (chasing ? 0.6 : 0.26) : 0.09;

      const watching = scout.live && scout.act === 'move' && !chasing && state.mood !== 'dead';
      cone.visible = watching;
      if (watching) {
        const range = RULES.sight.range * (hero.control.sneaking ? RULES.sight.sneakRange : 1), p = coneShape.getAttribute('position') as THREE.BufferAttribute;
        p.setXYZ(0, scout.x, heightAt(scout.x, scout.z) + 0.14, scout.z);
        for (let i = 0; i <= RAYS; i += 1) {
          const a = scout.yaw - RULES.sight.halfArc + (i / RAYS) * RULES.sight.halfArc * 2, dx = Math.sin(a), dz = Math.cos(a), far = reachOf(scout.x, scout.z, dx, dz, range);
          p.setXYZ(i + 1, scout.x + dx * far, heightAt(scout.x + dx * far, scout.z + dz * far) + 0.14, scout.z + dz * far);
        }
        p.needsUpdate = true;
        cone.material.color.setHex(0xffd87a).lerp(new THREE.Color(0xff3a1c), scout.aware);
        cone.material.opacity = 0.13 + scout.aware * 0.2;
      }
      const above = heightAt(scout.x, scout.z) + 2.7;
      signs.ask.visible = watching && scout.aware > 0.12;
      signs.ask.position.set(scout.x, above, scout.z);
      signs.ask.material.opacity = Math.min(1, 0.35 + scout.aware);
      signs.cry.visible = scout.live && scout.act === 'horn';
      signs.cry.position.set(scout.x, above + Math.sin(since * 14) * 0.06, scout.z);
      for (const p of [...pops]) {
        p.age += dt;
        // Pop past full size, settle, drift, fade.
        const u = Math.min(1, p.age / 0.16), over = 1 + 2.7 * (u - 1) ** 3 + 1.7 * (u - 1) ** 2;
        p.sprite.scale.setScalar(p.size * over);
        p.sprite.position.y += dt * 1.5;
        p.sprite.material.opacity = Math.min(1, (0.7 - p.age) * 4);
        if (p.age > 0.7) { p.sprite.visible = false; pops.splice(pops.indexOf(p), 1); (spare.get(p.key) ?? spare.set(p.key, []).get(p.key)!).push(p.sprite); }
      }
    },
  };
}

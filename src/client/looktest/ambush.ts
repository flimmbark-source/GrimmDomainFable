/**
 * The hunt, for the look test. Calm foraging, a Scout who notices, a horn, and
 * three rising waves; then the quiet, a level and a talent. Local and
 * throwaway, to judge the feeling. The real rules will run on the server.
 */
import * as THREE from 'three';
import { Brew, usesFor } from './brew.ts';
import { createFoe, FOE_KINDS, type FoeAct, type FoeBody, type FoeKind } from './foes.ts';
import { createFx } from './fx.ts';
import { sound } from './sound.ts';
import { HERBS, HERB_KINDS, POTIONS, POTION_LIST, SLOTS, mixOf, type HerbKind, type Potion, type PotionId, type Slot } from './potions.ts';
import { CACHES, GATE, PATCHES, POSTS, SITES, roads, type SiteId } from './world.ts';
import type { Walkabout } from './walkabout.ts';

/** Every number here is a guess to tune by playing. */
export const RULES = {
  hp: 150, regen: 3,
  shot: { range: 10, every: 0.38, assist: 0.13, splash: 1.1, share: 0.5, sneakAttack: 3 },
  /** Damage by basic vial. `bottle` is what she throws when the vials run out. */
  vial: { acid: 22, frost: 16, rust: 34, bottle: 8, chill: 2.2 },
  burst: { range: 9, radius: 2.7, damage: 60, push: 9 },
  thunder: { radius: 3.6, damage: 30, stun: 2.5 },
  smoke: { radius: 3.6, hides: 5 }, tar: { radius: 3.1, lasts: 8 }, slowed: 0.42,
  quick: { speed: 1.45, lasts: 5 },
  strong: { lasts: 6, damage: 45, reach: 2.4, halfArc: 1.05, push: 11, every: 0.36, tough: 0.7 },
  heal: 55,
  kit: { acid: 80, fire: 4, smoke: 1, heal: 2 } as Partial<Record<PotionId, number>>,
  dodge: { cooldown: 1.1 },
  sight: { range: 9.5, halfArc: 0.95, near: 2.2, fill: 1.15, farRate: 0.4, fade: 3, sneakFill: 0.45, sneakRange: 0.72 },
  horn: { length: 1.6, sounds: 0.6 },
  /** Who comes, wave by wave. Each wave adds a new problem to the last one. */
  waves: [
    { crew: { thrall: 7, hound: 3 }, sides: 3, over: 1.6, next: 7 },
    { crew: { thrall: 9, hound: 2, archer: 3, shield: 2 }, sides: 5, over: 2.4, next: 10 },
    { crew: { thrall: 9, hound: 3, archer: 3, shield: 2, priest: 1, brute: 1 }, sides: 6, over: 3, next: 99 },
  ] as { crew: Partial<Record<FoeKind, number>>; sides: number; over: number; next: number }[],
  /** How many of each can exist, and how many can be on the field together. */
  pool: { scout: 4, thrall: 20, hound: 8, archer: 6, shield: 6, priest: 2, brute: 2 } as Record<FoeKind, number>, field: 20,
  /** 1 aims exactly at where she is heading, 0 at where she stands. */
  lead: 0.85,
  /** With all three petals in her pack, these keep coming until she is home. */
  flood: { crew: { thrall: 8, hound: 2, archer: 2, shield: 1 }, sides: 6, over: 3, next: 11 } as { crew: Partial<Record<FoeKind, number>>; sides: number; over: number; next: number },
  hound: { leap: 17, circle: 4.3 }, arrow: { speed: 17, range: 12 }, guard: { halfArc: 1.05, turn: 2.6 },
  /** The Priest's mark: while it lasts, the pack is faster and always knows where she is. */
  glyph: { radius: 2.6, lasts: 7, haste: 1.28 },
  /** Each night in a row makes every wave this much bigger. */
  growth: 0.35, overlap: 7,
  lose: 4, search: 6, searchSight: 5.8, firstScout: 14, nextScout: 14, /** Seconds before a Scout comes to look where she is. Each petal shortens it. */ trail: 55,
  xp: { thrall: 5, scout: 12, hound: 9, archer: 11, shield: 14, priest: 20, brute: 35 } as Record<FoeKind, number>, /** For getting away: this much, plus this much for each enemy left behind. */ escape: 40, perHunter: 6, levels: [130, 380, 720, 1150, 1650, 2250],
  gather: 0.42, regrow: 55, petal: 1.1, cache: 0.8,
  /** Guards see less far than a Scout, but there are more of them. */
  guardSight: 7.6, rouse: 9,
  /** Seconds at the gate to get through it, and with all three petals. */
  leave: 1.8, leaveLast: 3.4,
};
interface Kind {
  hp: number; speed: number; radius: number; height: number; bar: number;
  /** Starts an attack inside `reach`; `keep` is the distance a ranged enemy holds. */
  reach: number; keep: number; blow: number; damage: number;
  /** Seconds for the whole attack, the moment it lands (0..1), and the pause after. */
  swing: number; hit: number; rest: number;
  /** How many of this kind may attack at once. */
  turns: number;
  /** Knockback taken, and whether plain vials interrupt it. */
  weight: number; steady: boolean;
}
const KINDS: Record<FoeKind, Kind> = {
  // Raises the alarm. One vial from hiding kills him; once he has seen you it is a race.
  scout: { hp: 66, speed: 4.4, radius: 0.35, height: 1.6, bar: 0.85, reach: 1.3, keep: 0, blow: 0.8, damage: 8, swing: 0.8, hit: 0.55, rest: 1.2, turns: 1, weight: 1, steady: false },
  // Fills the ring.
  thrall: { hp: 40, speed: 4.9, radius: 0.4, height: 1.7, bar: 0.85, reach: 1.45, keep: 0, blow: 0.85, damage: 12, swing: 0.8, hit: 0.55, rest: 0.65, turns: 5, weight: 1, steady: false },
  // Faster than you. Leaps in a straight line: step aside, then hit it while it recovers.
  hound: { hp: 44, speed: 6.5, radius: 0.45, height: 1.2, bar: 0.85, reach: 5.4, keep: 0, blow: 0.8, damage: 15, swing: 1.1, hit: 0.5, rest: 1.5, turns: 3, weight: 1.1, steady: false },
  // Punishes standing off. Cross his line, use trees, or interrupt the draw.
  archer: { hp: 40, speed: 3.8, radius: 0.35, height: 2, bar: 0.85, reach: 9.5, keep: 6.8, blow: 0.45, damage: 15, swing: 1.5, hit: 0.75, rest: 1.5, turns: 2, weight: 1, steady: false },
  // Vials break on his front. Get round him, or burst him to knock the shield down.
  shield: { hp: 88, speed: 3.5, radius: 0.5, height: 1.8, bar: 1, reach: 1.8, keep: 0, blow: 1.05, damage: 16, swing: 1.15, hit: 0.5, rest: 1.2, turns: 2, weight: 0.4, steady: true },
  // No blow of his own. Kill him first, or leave the glyph before it closes.
  priest: { hp: 66, speed: 3.3, radius: 0.4, height: 2.2, bar: 0.85, reach: 10, keep: 7.2, blow: 0, damage: 0, swing: 1.7, hit: 0.76, rest: 5, turns: 1, weight: 0.9, steady: false },
  // Bars the way out.
  brute: { hp: 420, speed: 3.4, radius: 0.85, height: 2.7, bar: 1.6, reach: 2.4, keep: 0, blow: 1.9, damage: 32, swing: 1.6, hit: 0.55, rest: 1.2, turns: 2, weight: 0.22, steady: true },
};
export type Mood = 'home' | 'calm' | 'noticed' | 'hunted' | 'searching' | 'dead';

const mods = () => ({ damage: 0, haste: 1, splash: 1, twin: false, burstSize: 1, yield: 1, speed: 1, dodge: 1, hp: 0, sip: 1 });
type Mods = ReturnType<typeof mods>;
export interface Talent { id: string; name: string; text: string; icon: string; apply: (m: Mods) => void }
export const TALENTS: Talent[] = [
  { id: 'glass', name: 'Hot Glass', text: '+10 vial damage', icon: 'items/firepot.svg', apply: (m) => { m.damage += 10; } },
  { id: 'hands', name: 'Quick Hands', text: '+30% throw speed', icon: 'items/quickhand_charm.svg', apply: (m) => { m.haste *= 1.3; } },
  { id: 'splash', name: 'Wide Splash', text: '+70% splash size', icon: 'items/smoke.svg', apply: (m) => { m.splash *= 1.7; } },
  { id: 'twin', name: 'Twin Vials', text: 'Throw 2 vials at once', icon: 'items/throwing_knife.svg', apply: (m) => { m.twin = true; } },
  { id: 'boom', name: 'Big Burst', text: '+40% blast size', icon: 'items/flash_powder.svg', apply: (m) => { m.burstSize *= 1.4; } },
  { id: 'brew', name: 'Fast Brew', text: '+50% uses per brew', icon: 'items/candle.svg', apply: (m) => { m.yield *= 1.5; } },
  { id: 'feet', name: 'Light Feet', text: '+12% run speed', icon: 'items/courier_boots.svg', apply: (m) => { m.speed *= 1.12; } },
  { id: 'roll', name: 'Slippery', text: 'Dodge returns 45% faster', icon: 'player-hud/evade.webp', apply: (m) => { m.dodge *= 0.55; } },
  { id: 'hide', name: 'Tough Hide', text: '+45 health', icon: 'items/ironbark_charm.svg', apply: (m) => { m.hp += 45; } },
];

interface PostState { x: number; z: number; r: number; site?: SiteId; crew: Partial<Record<FoeKind, number>>; left: Partial<Record<FoeKind, number>>; awake: boolean }
interface Foe {
  kind: FoeKind; body: FoeBody; live: boolean; hp: number; x: number; z: number; yaw: number; act: FoeAct; u: number; length: number;
  /** Hunters chase her. Guards keep to their post. Scouts walk the roads. */
  role: 'hunter' | 'guard' | 'scout'; post: PostState | null; field: Float32Array | null; trail: number;
  rest: number; struck: boolean; /** The direction an attack is committed to. */ line: number; pushX: number; pushZ: number; wait: number; rise: number; /** Seconds of slowness left. */ slow: number; /** Giving up: walks off into the woods. */ leaving: number; aware: number; pace: number; goal: THREE.Vector3 | null; blowX: number; blowZ: number;
}
interface Herb { patch: (typeof PATCHES)[number]; kind: HerbKind; x: number; z: number; group: THREE.Object3D; ready: boolean; regrow: number; grown: number }
/** Things to find that are not herbs. */
interface Find { kind: 'petal' | 'cache'; site?: SiteId; x: number; z: number; group: THREE.Object3D; ready: boolean }

export function createAmbush(scene: THREE.Scene, hero: Walkabout, trunks: { x: number; z: number; s: number }[], soft: THREE.Texture, haze: THREE.Texture, plant: (kind: HerbKind | 'petal' | 'cache') => THREE.Object3D) {
  const { open, N, mid, cellOf, heightAt } = hero;
  const fx = createFx(scene, heightAt, soft);
  const state = {
    mood: 'calm' as Mood, hp: RULES.hp, maxHp: RULES.hp, attention: 0, dodge: 0,
    /** Uses left of every potion she has brewed, and the one in each slot. */
    bag: {} as Record<PotionId, number>, slots: {} as Record<Slot, PotionId>, known: new Set<PotionId>(), herbs: {} as Record<HerbKind, number>,
    /** How many of the uses in the bag are masterwork, and which recipes she could brew in her sleep. */
    fine: {} as Record<PotionId, number>, mastered: new Set<PotionId>(),
    mixing: false, brewing: null as Brew | null, found: null as PotionId | null,
    /** Moonpetals in her pack, how far through the gate she is, and which night in a row this is. */
    petals: 0, leaving: 0, night: 1, clock: 0, watcher: null as Foe | null,
    hidden: 0, quick: 0, strong: 0, /** They will not stop coming. */ flood: false, nudge: null as Slot | null,
    hurt: 0, trauma: 0, freeze: 0, kills: 0, hunts: 0, hunters: 0, wave: 0, xp: 0, level: 1, offers: [] as Talent[], owed: 0, hint: 0, marked: 0, mods: mods(),
    /** Set while a herb is in reach: how far picking it has got. */
    picking: null as { x: number; z: number; u: number; kind: 'herb' | 'petal' | 'cache' } | null,
  };
  function resetKit(): void {
    for (const p of POTION_LIST) { state.bag[p.id] = RULES.kit[p.id] ?? 0; state.fine[p.id] = 0; }
    for (const h of HERB_KINDS) state.herbs[h] = 0;
    state.slots = { attack: 'acid', blast: 'fire', escape: 'smoke', body: 'heal' };
    Object.assign(state, { petals: 0, leaving: 0, clock: 0, watcher: null, mixing: false, brewing: null, found: null, hidden: 0, quick: 0, strong: 0, flood: false, nudge: null });
  }
  const learn = () => { state.known = new Set(Object.keys(RULES.kit) as PotionId[]); state.mastered = new Set(); };
  learn();
  resetKit();
  let since = 0, unseen = 0, /** Seconds since anyone last managed to attack. */ dull = 0, shotIn = 0, scoutIn = RULES.firstScout, beat = 0, beats = 0, fieldIn = 0, alarmed = false, waveClock = 0, gapYaw = 0, clock = 0, bigHeld = false;
  const lastSeen = new THREE.Vector3();
  const waiting: { kind: FoeKind; at: number; x: number; z: number }[] = [];
  const input = { fire: false, /** Stirring speed, radians a second, clockwise. */ stir: 0 };
  let plucking = false, heard = 0;

  const foes: Foe[] = [];
  const recruit = (kind: FoeKind, n: number) => {
    for (let i = 0; i < n; i += 1) {
      const body = createFoe(kind, foes.length + 1);
      body.root.visible = false;
      scene.add(body.root);
      foes.push({ kind, body, role: 'hunter', post: null, field: kind === 'scout' ? new Float32Array(N * N) : null, trail: 0, live: false, hp: 0, x: 0, z: 0, yaw: 0, act: 'move', u: 0, length: 1, rest: 0, struck: false, line: 0, pushX: 0, pushZ: 0, wait: 0, rise: 0, slow: 0, leaving: 0, aware: 0, pace: 1, goal: null, blowX: 0, blowZ: 0 });
    }
  };
  for (const kind of FOE_KINDS) recruit(kind, RULES.pool[kind]);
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
  const cones = Array.from({ length: 10 }, () => {
    const mesh = new THREE.Mesh(coneShape.clone(), new THREE.MeshBasicMaterial({ color: 0xffd87a, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }));
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    scene.add(mesh);
    return mesh;
  });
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
  let around: Walkabout['near'] | null = null, walls: Walkabout['near'] = [], cover: typeof trunks = [];
  function lookRound(): void {
    if (around === hero.near) return;
    around = hero.near;
    walls = around.filter((b) => !b.low && b.r >= 0.6);
    cover = trunks.filter((t) => Math.hypot(t.x - hero.position.x, t.z - hero.position.z) < 24);
  }
  lookRound();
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
  const fields = { hunt: new Float32Array(N * N), home: new Float32Array(N * N) };
  const queue = new Int32Array(N * N);
  function spread(field: Float32Array, x: number, z: number, limit = 1e5): void {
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
      if (next > limit) return;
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

  /** Can something on foot charge straight from here to there? Logs and stones count. */
  function clearRun(x: number, z: number, dx: number, dz: number, far: number): boolean {
    for (let d = 0.5; d < far; d += 0.3) if (!open[cellOf(z + dz * d) * N + cellOf(x + dx * d)]) return false;
    return true;
  }

  spread(fields.home, 1.5, 3.6);
  const canStand = (x: number, z: number) => { const c = cellOf(z) * N + cellOf(x); return open[c] === 1 && fields.home[c]! < 1e5; };
  const toHer = (f: { x: number; z: number }) => Math.hypot(f.x - hero.position.x, f.z - hero.position.z);

  // ---- Arrivals ----------------------------------------------------------------------------------
  function place(f: Foe, x: number, z: number): void {
    Object.assign(f, { live: true, hp: KINDS[f.kind].hp, x, z, yaw: Math.atan2(hero.position.x - x, hero.position.z - z), act: 'move', u: 0, rest: 0.25, pushX: 0, pushZ: 0, wait: 0, rise: 0, slow: 0, leaving: 0, aware: 0, goal: null, role: 'hunter', post: null, pace: f.kind === 'thrall' ? 0.88 + Math.random() * 0.36 : 1 });
    f.body.root.visible = true;
  }
  const posts: PostState[] = POSTS.map((p) => ({ ...p, left: { ...p.crew }, awake: false }));
  /** People a place as she comes near, and lets it rest again once she is far away. */
  function mind(): void {
    for (const p of posts) {
      const d = toHer(p);
      if (!p.awake && d < 30) {
        p.awake = true;
        for (const [kind, n] of Object.entries(p.left) as [FoeKind, number][]) for (let i = 0; i < n; i += 1) {
          const f = foes.find((o) => o.kind === kind && !o.live);
          if (!f) continue;
          let x = p.x, z = p.z;
          for (let t = 0; t < 60; t += 1) {
            const a = Math.random() * 6.28, q = p.r * (0.4 + Math.random() * 0.6);
            x = p.x + Math.cos(a) * q;
            z = p.z + Math.sin(a) * q;
            if (canStand(x, z) && !foes.some((o) => o.live && Math.hypot(o.x - x, o.z - z) < 1.3)) break;
          }
          place(f, x, z);
          Object.assign(f, { role: 'guard', post: p, yaw: Math.random() * 6.28, rise: 1, wait: Math.random() * 3 });
        }
      } else if (p.awake && d > 40) {
        p.awake = false;
        for (const f of foes) if (f.live && f.role === 'guard' && f.post === p) { f.live = false; f.body.root.visible = false; }
      }
    }
  }
  /** The wood closes ranks: places she has thinned out are partly refilled, away from her. */
  function restock(): void {
    for (const p of posts) if (!p.awake) for (const [kind, n] of Object.entries(p.crew) as [FoeKind, number][]) p.left[kind] = Math.max(p.left[kind] ?? 0, Math.ceil(n * 0.6));
  }
  function sendScout(): void {
    const f = foes.find((o) => o.kind === 'scout' && !o.live);
    if (!f) return;
    let bx = 0, bz = 0, score = -1e9;
    for (let i = 0; i < 300; i += 1) {
      const a = Math.random() * 6.28, d = 18 + Math.random() * 9, x = hero.position.x + Math.cos(a) * d, z = hero.position.z + Math.sin(a) * d;
      if (Math.abs(x) > 46 || Math.abs(z) > 46 || !canStand(x, z)) continue;
      const s = Math.random() * 3 + (sees(x, z, 40) ? -6 : 0) + Math.min(4, foes.reduce((m, o) => (o.live && o.role === 'scout' ? Math.min(m, Math.hypot(o.x - x, o.z - z)) : m), 40) * 0.2);
      if (s > score) { score = s; bx = x; bz = z; }
    }
    if (score > -1e9) { place(f, bx, bz); Object.assign(f, { role: 'scout', post: null, trail: 0, goal: null, wait: 0.5 }); }
  }
  /** How many waves one alarm brings. With all three petals there is no end to it. */
  const most = () => (state.petals >= 3 ? 1e9 : 1 + state.petals);
  function sendWave(delay = 0): void {
    if (state.wave >= most()) return;
    const wave = RULES.waves[state.wave] ?? RULES.flood;
    state.flood = state.petals >= 3;
    state.wave += 1;
    waveClock = 0;
    spread(fields.hunt, hero.position.x, hero.position.z, 90);
    const ways = Array.from({ length: 6 }, () => ({ cell: -1, score: -1e9 }));
    for (let j = cellOf(hero.position.z - 17); j <= cellOf(hero.position.z + 17); j += 1) for (let i = cellOf(hero.position.x - 17); i <= cellOf(hero.position.x + 17); i += 1) {
      const c = j * N + i;
      if (!open[c] || fields.hunt[c]! > 1e5) continue;
      const x = mid(c % N), z = mid(Math.floor(c / N)), dx = x - hero.position.x, dz = z - hero.position.z, d = Math.hypot(dx, dz);
      if (d < 9.5 || d > 17) continue;
      const shade = cover.reduce((m, t) => Math.min(m, Math.hypot(t.x - x, t.z - z)), 9);
      const s = -Math.abs(d - 11.5) - shade * 1.2 - fields.hunt[c]! * 0.05;
      const k = Math.min(5, Math.floor(((Math.atan2(dz, dx) + Math.PI) / (Math.PI * 2)) * 6));
      if (s > ways[k]!.score) ways[k] = { cell: c, score: s };
    }
    const doors = ways.filter((w) => w.cell >= 0).sort(() => Math.random() - 0.5).slice(0, wave.sides);
    if (!doors.length) return;
    const crew = (Object.entries(wave.crew) as [FoeKind, number][]).flatMap(([kind, n]) => Array.from({ length: Math.min(RULES.pool[kind] + 4, Math.round(n * (1 + RULES.growth * Math.min(4, state.night - 1)))) }, (_, k) => ({ kind, order: k / n + Math.random() * 0.3 })));
    crew.sort((a, b) => a.order - b.order).forEach(({ kind }, i) => {
      const c = doors[i % doors.length]!.cell;
      waiting.push({ kind, at: clock + delay + (i / crew.length) * wave.over, x: mid(c % N), z: mid(Math.floor(c / N)) });
    });
    if (wave.crew.hound) sound.growl();
    if (state.wave > 1 || delay) { sound.horn(); shake(0.35); }
  }
  const shake = (t: number) => { state.trauma = Math.min(1, state.trauma + t); };

  // ---- Harm ------------------------------------------------------------------------------------------
  function hurtFoe(f: Foe, damage: number, fromX: number, fromZ: number, push: number, big: boolean): void {
    if (!alive(f)) return;
    const K = KINDS[f.kind], y = heightAt(f.x, f.z);
    f.hp -= damage;
    f.body.flash = 1;
    const d = Math.hypot(f.x - fromX, f.z - fromZ) || 1, weight = K.weight;
    f.pushX += ((f.x - fromX) / d) * push * weight;
    f.pushZ += ((f.z - fromZ) / d) * push * weight;
    pop(String(Math.round(damage)), big ? '#ffb43a' : '#f4f0d8', f.x, y + K.height + 0.2, f.z, big ? 1 : 0.7);
    fx.burst(f.x, y + K.height * 0.6, f.z, big ? 0xffc04a : 0x9dff5a, big ? 5 : 3, 3.2);
    if (f.hp <= 0) {
      Object.assign(f, { act: 'dead', u: 0, length: 0.95 });
      state.kills += 1;
      if (f.post) f.post.left[f.kind] = Math.max(0, (f.post.left[f.kind] ?? 0) - 1);
      // A body dropping nearby makes the others look up.
      if (f.role !== 'hunter') for (const o of foes) if (alive(o) && o.role !== 'hunter' && Math.hypot(o.x - f.x, o.z - f.z) < 6) o.aware = Math.min(0.95, o.aware + 0.5);
      fx.burst(f.x, y + K.height * 0.5, f.z, f.kind === 'brute' ? 0x7f9a5a : 0xb5a078, f.kind === 'brute' ? 26 : 8, f.kind === 'brute' ? 6 : 4.2);
      fx.motes(f.x, y + 0.8, f.z, f.kind === 'brute' ? 9 : f.kind === 'thrall' ? 2 : 4);
      gain(RULES.xp[f.kind]);
      if (f.kind === 'priest' && !foes.some((o) => o.kind === 'priest' && alive(o))) state.marked = 0;
      sound.die();
      if (f.kind === 'brute') { shake(0.6); state.freeze = Math.max(state.freeze, 0.12); }
    } else {
      // Vials knock light enemies out of whatever they were doing; the steady ones need a burst.
      const early = f.act !== 'attack' || f.u < K.hit * (K.keep ? 1 : 0.5);
      if (f.act !== 'horn' && (big ? !K.steady || f.act !== 'stagger' : !K.steady && early)) {
        Object.assign(f, { act: 'stagger', u: 0, length: f.kind === 'shield' ? 1.7 : f.kind === 'brute' ? 0.7 : big ? 0.4 : 0.2 });
        f.rest = Math.max(f.rest, K.keep ? 0.8 : 0.25);
      }
      sound.hit();
      if (f.role !== 'hunter') f.aware = 1;
    }
  }
  function hurtHero(damage: number, x: number, z: number): void {
    if (state.mood === 'dead' || state.mood === 'home' || hero.safe) return;
    if (state.strong > 0) damage *= RULES.strong.tough;
    plucking = false;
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
    if (state.mixing || !state.owed || state.offers.length) return;
    const left = TALENTS.filter((t) => !taken.has(t.id)).sort(() => Math.random() - 0.5).slice(0, 3);
    if (left.length) state.offers = left; else state.owed = 0;
  }
  function setMood(m: Mood): void {
    if (state.mood === m) return;
    const was = state.mood;
    state.mood = m;
    since = 0;
    if (m === 'hunted') dull = 0;
    if (m === 'hunted' && state.brewing && !state.brewing.grade) for (const h of state.brewing.herbs) state.herbs[h] += 1; // snatched off the burner in time
    if (m === 'hunted' || m === 'dead' || m === 'home') { state.mixing = false; state.brewing = null; }
    if (m === 'calm' || m === 'dead') { state.flood = false; state.marked = 0; clearArrows(); }
    if (m === 'calm' && (was === 'hunted' || was === 'searching')) {
      if (was === 'searching' || foes.some((f) => alive(f) && f.role === 'hunter')) {
        const left = foes.filter((f) => alive(f) && f.role === 'hunter');
        const xp = RULES.escape + RULES.perHunter * left.length;
        gain(xp);
        pop(`+${xp}`, '#8ff5d8', hero.position.x, hero.position.y + 2.8, hero.position.z, 1.5);
        for (const f of left) Object.assign(f, { leaving: 3.2, act: 'move', u: 0 });
      }
      sound.safe();
      scoutIn = RULES.nextScout;
      if (alarmed) state.hunts += 1;
      alarmed = false;
      waiting.length = 0;
      state.wave = 0;
      beats = 0;
    }
  }

  const wrap = (a: number) => THREE.MathUtils.euclideanModulo(a + Math.PI, Math.PI * 2) - Math.PI;
  // ---- Her attacks -----------------------------------------------------------------------------------------
  const GLOW = Object.fromEntries(POTION_LIST.map((p) => [p.id, new THREE.Color(p.hex).multiplyScalar(1.9)])) as Record<PotionId, THREE.Color>, GLASS = new THREE.Color(0.7, 0.8, 0.85);
  type Basic = 'acid' | 'frost' | 'rust' | 'bottle';
  /** True while his shield is between him and that point. */
  const guards = (f: Foe, x: number, z: number) => f.kind === 'shield' && f.body.guard && f.act !== 'stagger' && Math.abs(wrap(Math.atan2(x - f.x, z - f.z) - f.yaw)) < RULES.guard.halfArc;
  function splashAt(p: THREE.Vector3, main: Foe | null, damage: number, vial: Basic, star: boolean): void {
    const radius = RULES.shot.splash * state.mods.splash * (star && vial === 'acid' ? 2 : 1), share = star && vial === 'acid' ? 0.85 : RULES.shot.share;
    if (star && vial === 'rust') damage *= 1.6;
    if (star) fx.burst(p.x, p.y + 0.2, p.z, 0xffe08a, 5, 4);
    const shielded = main && guards(main, hero.position.x, hero.position.z);
    if (shielded && vial !== 'rust') {
      // Glass on iron: nothing behind the shield is touched.
      fx.burst(p.x, p.y + 0.15, p.z, 0xe8f0ff, 9, 4.6);
      main.pushX += Math.sin(main.yaw) * -1.6;
      main.pushZ += Math.cos(main.yaw) * -1.6;
      sound.clang();
      return;
    }
    const chill = (f: Foe) => { if (vial === 'frost') { f.slow = RULES.vial.chill; if (star && alive(f) && f.act !== 'horn') Object.assign(f, { act: 'stagger', u: 0, length: 1 }); fx.burst(f.x, heightAt(f.x, f.z) + 0.5, f.z, 0xbfeaff, 3, 2.2); } };
    if (main) { hurtFoe(main, damage, hero.position.x, hero.position.z, 3.2, damage >= 60 || Boolean(shielded)); chill(main); }
    for (const f of foes) if (f !== main && alive(f) && Math.hypot(f.x - p.x, f.z - p.z) < radius + KINDS[f.kind].radius) hurtFoe(f, main ? damage * share : damage, p.x, p.z, 2.4, false), chill(f);
    if (!main) { fx.burst(p.x, p.y + 0.2, p.z, 0x9dff5a, 5, 3); sound.hit(); }
  }
  /** The first enemy a vial passes close to on this stretch of its flight. */
  function inPath(a: THREE.Vector3, b: THREE.Vector3): Foe | null {
    const lx = b.x - a.x, lz = b.z - a.z, ll = lx * lx + lz * lz || 1e-6;
    let first: Foe | null = null, soonest = 2;
    for (const f of foes) {
      if (!alive(f) || f.rise < 0.4) continue;
      const u = THREE.MathUtils.clamp(((f.x - a.x) * lx + (f.z - a.z) * lz) / ll, 0, 1);
      if (Math.hypot(a.x + lx * u - f.x, a.z + lz * u - f.z) < KINDS[f.kind].radius + 0.28 && u < soonest) { soonest = u; first = f; }
    }
    return first;
  }
  /** Her only basic attack, and only while the player holds it: straight where they point. */
  /** Masterwork uses go first. */
  const takeFine = (id: PotionId) => { if (state.fine[id] < 1) return false; state.fine[id] -= 1; return true; };
  function shoot(): void {
    if (!input.fire) return;
    const from = hero.position, hidden = state.mood === 'calm' || state.mood === 'noticed';
    let yaw = Math.atan2(hero.aim.x - from.x, hero.aim.z - from.z), nearest = RULES.shot.assist;
    // A nudge for near misses, no more than a few degrees.
    for (const f of foes) {
      const d = Math.hypot(f.x - from.x, f.z - from.z), off = wrap(Math.atan2(f.x - from.x, f.z - from.z) - yaw);
      if (alive(f) && d < RULES.shot.range && Math.abs(off) < Math.abs(nearest) && sees(f.x, f.z, RULES.shot.range)) nearest = off;
    }
    if (nearest !== RULES.shot.assist) yaw += nearest;
    const aimed = (turn: number) => {
      const dx = Math.sin(yaw + turn), dz = Math.cos(yaw + turn), d = Math.max(0.6, reachOf(from.x, from.z, dx, dz, RULES.shot.range)), p = new THREE.Vector3(from.x + dx * d, 0, from.z + dz * d);
      p.y = heightAt(p.x, p.z) + 0.7;
      return () => p;
    };
    const id = state.slots.attack, vial: Basic = state.bag[id] > 0 ? id as Basic : 'bottle';
    const damage = (RULES.vial[vial] + (vial === 'bottle' ? 0 : state.mods.damage)) * (hidden ? RULES.shot.sneakAttack : 1), twin = state.mods.twin && vial !== 'bottle';
    const star = vial !== 'bottle' && state.fine[vial] > 0;
    let target: Foe | null = null;
    const ok = hero.toss({
      at: aimed(twin ? -0.09 : 0), ...(twin ? { also: aimed(0.09) } : {}), rate: 2.9 * state.mods.haste, speed: 24, arc: 0, size: 0.95, colour: vial === 'bottle' ? GLASS : GLOW[vial],
      touch: (a, b) => { target = inPath(a, b); return target ? new THREE.Vector3(target.x, heightAt(target.x, target.z) + KINDS[target.kind].height * 0.55, target.z) : null; },
      land: (p) => { const main = target; target = null; splashAt(p, main && alive(main) ? main : null, damage, vial, star); },
    });
    if (!ok) return;
    state.hidden = 0;
    if (vial !== 'bottle') { takeFine(id); state.bag[id] -= 1; if (!state.bag[id]) runOut('attack'); }
    shotIn = RULES.shot.every / state.mods.haste;
    sound.swing();
  }
  function runOut(slot: Slot): void { state.nudge = slot; state.hint = 1; sound.empty(); }
  /** Strength: fists instead of vials. Everything in front of her goes flying, shields and all. */
  function punch(): void {
    if (!input.fire) return;
    const S = RULES.strong, yaw = Math.atan2(hero.aim.x - hero.position.x, hero.aim.z - hero.position.z);
    if (!hero.toss({ at: () => hero.aim, rate: 2.8, speed: 1, arc: 0, size: 1, colour: GLASS, melee: true, land: (p) => {
      let n = 0;
      for (const f of foes) {
        const d = Math.hypot(f.x - p.x, f.z - p.z);
        if (!alive(f) || d > S.reach + KINDS[f.kind].radius || (d > 0.9 && Math.abs(wrap(Math.atan2(f.x - p.x, f.z - p.z) - yaw)) > S.halfArc)) continue;
        hurtFoe(f, S.damage + state.mods.damage, p.x, p.z, S.push, true);
        n += 1;
      }
      const x = p.x + Math.sin(yaw) * 1.3, z = p.z + Math.cos(yaw) * 1.3;
      fx.ring(x, z, 1.5, 0xe05ad0);
      sound.punch();
      if (n) { shake(0.3 + n * 0.05); state.freeze = Math.max(state.freeze, 0.05); }
    } })) return;
    hero.push.set(Math.sin(yaw) * 5, Math.cos(yaw) * 5);
    state.hidden = 0;
    shotIn = S.every;
  }
  const burstSpot = new THREE.Vector3();
  function aimBurst(out: THREE.Vector3): THREE.Vector3 {
    const dx = hero.aim.x - hero.position.x, dz = hero.aim.z - hero.position.z, d = Math.hypot(dx, dz) || 1, k = Math.min(1, RULES.burst.range / d);
    out.set(hero.position.x + dx * k, 0, hero.position.z + dz * k);
    out.y = heightAt(out.x, out.z);
    return out;
  }
  /** Throws a flask at the ground under the cursor. */
  function lob(id: PotionId, land: (p: THREE.Vector3) => void): boolean {
    const spot = aimBurst(new THREE.Vector3());
    if (!hero.toss({ at: () => spot, rate: 1.9, speed: 17, arc: 0.2, size: 1.5, colour: GLOW[id], cutIn: true, land })) return false;
    sound.throwBig();
    return true;
  }
  /** What each special potion does. Returns false if her hands are full, so the press is kept a moment. */
  const DO: Record<Exclude<PotionId, 'acid' | 'frost' | 'rust'>, (star: boolean) => boolean> = {
    fire: (star) => lob('fire', (p) => blast(p, RULES.burst.radius * (star ? 1.5 : 1), RULES.burst.damage, RULES.burst.push, 0xffa03a, 0)),
    thunder: (star) => lob('thunder', (p) => { sound.thunder(); blast(p, RULES.thunder.radius, RULES.thunder.damage, 2, 0xffe04a, RULES.thunder.stun * (star ? 1.8 : 1)); }),
    tar: (star) => lob('tar', (p) => {
      const pool = pools.reduce((a, b) => (a.left < b.left ? a : b));
      pool.left = RULES.tar.lasts;
      pool.size = RULES.tar.radius * (star ? 1.6 : 1);
      pool.mesh.position.set(p.x, p.y + 0.07, p.z);
      fx.burst(p.x, p.y + 0.2, p.z, 0x3a2a40, 16, 4);
      sound.tar();
    }),
    smoke: (star) => {
      state.hidden = RULES.smoke.hides * (star ? 1.7 : 1);
      puff(hero.position);
      sound.smoke();
      if (state.mood === 'hunted') { lastSeen.copy(hero.position); setMood('searching'); }
      return true;
    },
    quick: (star) => { state.quick = RULES.quick.lasts * (star ? 1.8 : 1); fx.ring(hero.position.x, hero.position.z, 2, 0xe6f0ff); sound.rush(); return true; },
    heal: (star) => {
      const by = star ? state.maxHp : RULES.heal;
      state.hp = Math.min(state.maxHp, state.hp + by);
      fx.burst(hero.position.x, hero.position.y + 1.2, hero.position.z, 0x7fffb0, 14, 3.4);
      pop(`+${by}`, '#8dffb8', hero.position.x, hero.position.y + 2.6, hero.position.z, 1.2);
      sound.drink();
      return true;
    },
    strong: (star) => { state.strong = RULES.strong.lasts * (star ? 1.7 : 1); fx.ring(hero.position.x, hero.position.z, 2.6, 0xe05ad0); shake(0.4); sound.roar(); return true; },
  };
  function blast(p: THREE.Vector3, size: number, damage: number, push: number, hex: number, stun: number): void {
    const radius = size * state.mods.burstSize;
    fx.ring(p.x, p.z, radius, hex);
    fx.burst(p.x, p.y + 0.3, p.z, hex, 22, 7);
    sound.smash();
    sound.slam();
    let n = 0;
    for (const f of foes) if (alive(f) && Math.hypot(f.x - p.x, f.z - p.z) < radius + KINDS[f.kind].radius) {
      hurtFoe(f, damage + state.mods.damage, p.x, p.z, push, true);
      if (stun && alive(f)) Object.assign(f, { act: 'stagger', u: 0, length: stun });
      n += 1;
    }
    state.hidden = 0;
    shake(n ? 0.5 : 0.25);
    if (n) state.freeze = Math.max(state.freeze, Math.min(0.09, 0.04 + n * 0.012));
  }
  // Tar on the ground, and smoke in the air.
  const pools = Array.from({ length: 3 }, () => {
    const mesh = new THREE.Mesh(new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x0b0710, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -60 }));
    mesh.renderOrder = 2;
    mesh.visible = false;
    scene.add(mesh);
    return { mesh, left: 0, size: RULES.tar.radius };
  });
  const wisps = Array.from({ length: 22 }, () => {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: haze, color: 0xaebccb, transparent: true, depthWrite: false }));
    sprite.renderOrder = 6;
    sprite.visible = false;
    scene.add(sprite);
    return { sprite, age: 99, vx: 0, vz: 0, size: 1 };
  });
  function puff(at: THREE.Vector3): void {
    wisps.forEach((w, i) => {
      const a = i * 2.4, r = Math.sqrt((i + 0.5) / wisps.length) * RULES.smoke.radius;
      Object.assign(w, { age: -i * 0.008, vx: Math.cos(a) * r * 1.6, vz: Math.sin(a) * r * 1.6, size: 2.4 + (i % 4) * 0.5 });
      w.sprite.position.set(at.x, at.y + 0.5 + (i % 5) * 0.28, at.z);
      w.sprite.material.rotation = a;
    });
  }
  function drift(dt: number): void {
    for (const w of wisps) {
      w.age += dt;
      w.sprite.visible = w.age > 0 && w.age < RULES.smoke.hides + 0.8;
      if (!w.sprite.visible) continue;
      const slow = Math.exp(-3.2 * dt);
      w.vx *= slow; w.vz *= slow;
      w.sprite.position.x += w.vx * dt * 1.9;
      w.sprite.position.z += w.vz * dt * 1.9;
      w.sprite.position.y += dt * 0.12;
      w.sprite.material.rotation += dt * 0.15;
      w.sprite.scale.setScalar(w.size * Math.min(1, 0.3 + w.age * 2.6));
      w.sprite.material.opacity = 0.62 * Math.min(1, w.age * 6) * Math.min(1, Math.max(0, RULES.smoke.hides + 0.8 - w.age));
    }
    for (const p of pools) {
      p.left = Math.max(0, p.left - dt);
      p.mesh.visible = p.left > 0;
      p.mesh.scale.setScalar(p.size * Math.min(1, (RULES.tar.lasts - p.left) * 5 + 0.2));
      p.mesh.material.opacity = 0.8 * Math.min(1, p.left);
      if (p.left > 0) for (const f of foes) if (alive(f) && Math.hypot(f.x - p.mesh.position.x, f.z - p.mesh.position.z) < p.size) f.slow = Math.max(f.slow, 0.5);
    }
  }

  // Presses made a moment too early are remembered instead of lost.
  const buffer = { dodge: 0, blast: 0, escape: 0, body: 0 };
  function useSlot(slot: Exclude<Slot, 'attack'>): void {
    const id = state.slots[slot] as keyof typeof DO;
    if (state.bag[id] < 1 || !DO[id](state.fine[id] > 0)) return;
    takeFine(id);
    buffer[slot] = 0;
    state.bag[id] -= 1;
  }

  // ---- Herbs ---------------------------------------------------------------------------------------------------
  const herbs: Herb[] = PATCHES.flatMap((patch) => Array.from({ length: patch.n }, (_, i) => {
    const kind = patch.kinds[i % patch.kinds.length]!, group = plant(kind);
    scene.add(group);
    return { patch, kind, x: 0, z: 0, group, ready: false, regrow: 0, grown: 0 };
  }));
  function sow(h: Herb): void {
    const p = h.patch;
    for (let t = 0; t < 300; t += 1) {
      const a = Math.random() * 6.28, q = Math.sqrt(p.from ** 2 + Math.random() * (p.to ** 2 - p.from ** 2)), x = p.x + Math.cos(a) * q, z = p.z + Math.sin(a) * q;
      if (Math.abs(x) > 45.5 || Math.abs(z) > 45.5 || !canStand(x, z) || Math.hypot(x - hero.position.x, z - hero.position.z) < 5) continue;
      if (Math.hypot(x + 1.6, z - 1.6) < 4 || SITES.some((s) => Math.hypot(s.x - x, s.z - z) < 3) || herbs.some((o) => o.ready && Math.hypot(o.x - x, o.z - z) < 2.6)) continue;
      Object.assign(h, { x, z, ready: true, grown: 0 });
      h.group.position.set(x, heightAt(x, z), z);
      return;
    }
    h.regrow = 5;
  }
  herbs.forEach(sow);
  const finds: Find[] = [...SITES.map((s) => ({ kind: 'petal' as const, site: s.id, x: s.x, z: s.z })), ...CACHES.map((c) => ({ kind: 'cache' as const, x: c.x, z: c.z }))].map((f) => {
    const group = plant(f.kind);
    group.position.set(f.x, heightAt(f.x, f.z) + (f.kind === 'petal' ? 1 : 0.75), f.z);
    scene.add(group);
    return { ...f, group, ready: true };
  });
  function takeFind(f: Find): void {
    f.ready = false;
    const y = heightAt(f.x, f.z) + 1.4;
    if (f.kind === 'cache') {
      state.owed += 1;
      for (const h of HERB_KINDS) state.herbs[h] += 2;
      fx.burst(f.x, y, f.z, 0xffe08a, 18, 5);
      pop('+2', '#ffe08a', f.x, y, f.z, 1.2);
      sound.found();
      return;
    }
    state.petals += 1;
    gain(60);
    fx.ring(f.x, f.z, 9, 0xbfe4ff);
    fx.burst(f.x, y, f.z, 0xdff2ff, 30, 7);
    sound.petal();
    sound.roar();
    shake(0.9);
    restock();
    // The whole wood hears it. Those who were guarding it are on her at once; the rest are on their way.
    for (const o of foes) if (alive(o) && o.role !== 'hunter' && Math.hypot(o.x - f.x, o.z - f.z) < 15) { o.role = 'hunter'; o.rest = 0.5 + Math.random(); }
    lastSeen.copy(hero.position);
    unseen = 0;
    setMood('hunted');
    alarmed = true;
    state.wave = 0;
    waiting.length = 0;
    sendWave(3);
  }
  function forage(dt: number): void {
    let near: Herb | Find | null = null;
    for (const f of finds) {
      f.group.visible = f.ready;
      if (f.ready && Math.hypot(f.x - hero.position.x, f.z - hero.position.z) < 2) near = f;
    }
    for (const h of herbs) {
      if (!h.ready) { h.regrow -= dt; if (h.regrow <= 0) sow(h); }
      h.grown = Math.min(1, h.grown + dt * 1.5);
      h.group.scale.setScalar(h.ready ? h.grown * (1 + Math.sin(clock * 2.4 + h.x) * 0.04) : 0);
      if (!near && h.ready && Math.hypot(h.x - hero.position.x, h.z - hero.position.z) < 1.5) near = h;
    }
    const c = hero.control, h = near as Herb | Find | null, b = state.brewing, takes = !h || 'patch' in h ? RULES.gather : h.kind === 'petal' ? RULES.petal : RULES.cache;
    if (!h || state.mood === 'dead' || hero.dodging) plucking = false;
    if (b) { // grinding a mix: hands busy, feet still
      c.gathering += dt;
      b.update(dt, input.stir);
      const news = b.events.slice(heard);
      heard += news.length;
      for (const e of news) {
        if (e === 'plop') sound.plop(); else if (e === 'flare') sound.flare(); else if (e === 'turn') sound.turn(); else if (e === 'catch') sound.flare(); else if (e === 'beats') sound.tick();
        else if (e === 'perfect' || e === 'good' || e === 'miss') sound.beat(e, b.round * 3 + b.beats.filter((o) => o.hit).length);
        else if (e === 'saved') sound.beat('good', 1); else if (e === 'climb') sound.climb(b.level); else if (e === 'push') sound.push(b.round); else if (e === 'boil') { sound.smash(); shake(0.4); }
        else if (e === 'graded') { sound.grade(b.grade!); bottleUp(b); } else if (e === 'over') { state.brewing = null; break; }
      }
      if (b.phase === 'stir' && Math.random() < dt * 9 * b.needle) sound.bubble();
    } else if (h && plucking) {
      c.gathering += dt;
      if (c.gathering >= takes && !('patch' in h)) { plucking = false; takeFind(h); }
      else if (c.gathering >= takes && 'patch' in h) {
        plucking = false;
        h.ready = false;
        h.regrow = RULES.regrow;
        state.herbs[h.kind] += h.patch.pluck;
        fx.burst(h.x, heightAt(h.x, h.z) + 0.4, h.z, new THREE.Color(HERBS[h.kind].hex).getHex(), 12, 3.4);
        pop(`+${h.patch.pluck}`, HERBS[h.kind].hex, h.x, heightAt(h.x, h.z) + 1.4, h.z, 1.1);
        gain(4);
        sound.pick();
      }
    }
    if (!plucking && !state.brewing) c.gathering = 0;
    state.picking = h ? { x: h.x, z: h.z, u: plucking ? c.gathering / takes : 0, kind: 'patch' in h ? 'herb' : h.kind } : null;
  }
  const quiet = () => state.mood === 'calm' || state.mood === 'noticed';
  function bottleUp(b: Brew): void {
    const p = b.potion;
    const fresh = !state.known.has(p.id), was = state.slots[p.slot];
    state.known.add(p.id);
    state.bag[p.id] = Math.min(Math.round(p.max * state.mods.yield), state.bag[p.id] + usesFor(p, b.grade!, state.mods.yield * b.bonus));
    if (b.grade === 'S') state.fine[p.id] = Math.min(state.bag[p.id], state.fine[p.id] + usesFor(p, 'S', state.mods.yield * b.bonus));
    if (b.grade === 'S' || b.grade === 'A') state.mastered.add(p.id);
    // Goes straight to hand only if that slot has run dry.
    if (!state.bag[was]) state.slots[p.slot] = p.id;
    if (fresh) { state.found = p.id; gain(25); }
    gain({ S: 20, A: 10, B: 5, C: 0, D: 0 }[b.grade!]);
    fx.burst(hero.position.x, hero.position.y + 0.9, hero.position.z, new THREE.Color(p.hex).getHex(), 14, 3);
  }

  // ---- Enemy minds -------------------------------------------------------------------------------------------------
  function walk(f: Foe, dx: number, dz: number, speed: number, dt: number): void {
    const x = f.x + (dx * speed + f.pushX) * dt, z = f.z + (dz * speed + f.pushZ) * dt;
    const ok = (a: number, b: number) => open[cellOf(b) * N + cellOf(a)] === 1;
    if (ok(x, z)) { f.x = x; f.z = z; } else if (ok(x, f.z)) f.x = x; else if (ok(f.x, z)) f.z = z; else if (!ok(f.x, f.z)) { f.x = x; f.z = z; }
    f.pushX *= Math.exp(-8 * dt);
    f.pushZ *= Math.exp(-8 * dt);
  }
  const face = (f: Foe, yaw: number, dt: number, rate: number) => { f.yaw += wrap(yaw - f.yaw) * Math.min(1, dt * rate); };
  /** He has her. A Scout blows his horn; a guard just calls the others at his post. */
  function rouse(f: Foe): void {
    lastSeen.copy(hero.position);
    unseen = 0;
    if (f.role === 'scout') Object.assign(f, { act: 'horn', u: 0, length: RULES.horn.length, struck: false });
    else for (const o of foes) if (alive(o) && o.role === 'guard' && Math.hypot(o.x - f.x, o.z - f.z) < RULES.rouse) { o.role = 'hunter'; o.rest = Math.random() * 0.6; }
    f.role = 'hunter';
    setMood('hunted');
    sound.notice();
    if (f.kind !== 'scout') sound.growl();
  }
  function patrol(f: Foe, dt: number): number {
    const dx = hero.position.x - f.x, dz = hero.position.z - f.z, d = Math.hypot(dx, dz), S = RULES.sight, sly = hero.control.sneaking, scouting = f.role === 'scout';
    const range = (scouting ? S.range : RULES.guardSight) * (sly ? S.sneakRange : 1), off = Math.abs(wrap(Math.atan2(dx, dz) - f.yaw));
    const visible = state.hidden <= 0 && sees(f.x, f.z, range) && (off < S.halfArc || d < S.near * (sly ? 0.6 : 1));
    f.aware = f.aware >= 1 ? 1 : THREE.MathUtils.clamp(f.aware + dt * (visible ? ((1 - (1 - S.farRate) * (d / range)) / S.fill) * (sly ? S.sneakFill : 1) : -1 / S.fade), 0, 1);
    f.trail += dt;
    if (f.aware >= 1) { rouse(f); return 0; }
    if (f.aware > 0.4) { face(f, Math.atan2(dx, dz), dt, 5); return 0; }
    if (!f.goal) {
      f.wait -= dt;
      if (f.wait > 0) { f.yaw += Math.sin(f.wait * 2.2 + f.x) * dt * 1.1; return 0; }
      if (f.field) { // a Scout follows the roads, and sooner or later her trail
        const near = roads.flat().filter((p) => { const q = Math.hypot(p.x - f.x, p.z - f.z); return q > 9 && q < 24; }), p = f.trail > RULES.trail / (1 + state.petals * 0.6) ? hero.position : near[Math.floor(Math.random() * near.length)];
        if (f.trail > RULES.trail / (1 + state.petals * 0.6)) f.trail = 0;
        f.wait = 1 + Math.random() * 1.6;
        if (!p) return 0;
        f.goal = new THREE.Vector3(p.x, 0, p.z);
        spread(f.field, p.x, p.z, 160);
        return 0;
      }
      const post = f.post;
      f.wait = 1.6 + Math.random() * 3.4;
      if (post) for (let t = 0; t < 12; t += 1) {
        const a = Math.random() * 6.28, q = post.r * (0.35 + Math.random() * 0.65), x = post.x + Math.cos(a) * q, z = post.z + Math.sin(a) * q, gx = x - f.x, gz = z - f.z, g = Math.hypot(gx, gz);
        if (g > 1.5 && canStand(x, z) && clearRun(f.x, f.z, gx / g, gz / g, g)) { f.goal = new THREE.Vector3(x, 0, z); break; }
      }
      return 0;
    }
    let gx = f.goal.x - f.x, gz = f.goal.z - f.z;
    const g = Math.hypot(gx, gz);
    if (g < 0.6 || (f.field && f.field[cellOf(f.z) * N + cellOf(f.x)]! < 2)) { f.goal = null; return 0.4; }
    if (f.field) { [gx, gz] = downhill(f.field, f.x, f.z); if (!gx && !gz) { f.goal = null; return 0; } } else { gx /= g; gz /= g; }
    face(f, Math.atan2(gx, gz), dt, 4.5);
    const was = f.x + f.z * 7, speed = scouting ? 2.3 : f.kind === 'hound' ? 1.9 : 1.2;
    walk(f, Math.sin(f.yaw), Math.cos(f.yaw), speed, dt);
    if (!f.field && f.x + f.z * 7 === was) f.goal = null;
    return speed * 0.24;
  }

  /** Would the player see someone standing there, with the camera resting on her? Nobody shoots from outside the picture. */
  const shot = new THREE.Vector3(), looking = new THREE.Vector3();
  function inPicture(f: Foe, camera: THREE.Camera): boolean {
    camera.getWorldDirection(looking);
    const t = (0.8 - camera.position.y) / Math.min(-0.1, looking.y);
    shot.copy(camera.position).addScaledVector(looking, t);
    shot.set(shot.x + f.x - hero.position.x, 1.2, shot.z + f.z - hero.position.z).project(camera);
    return Math.abs(shot.x) < 0.94 && shot.y < 0.9 && shot.y > -0.8;
  }
  /** Searching: each one spreads out to look somewhere different, further out as time passes. */
  const guess = new THREE.Vector3();
  function hunch(i: number): THREE.Vector3 {
    const a = i * 2.4 + gapYaw, r = Math.min(7, 1 + since * 1.3), dx = Math.cos(a), dz = Math.sin(a), far = reachOf(lastSeen.x, lastSeen.z, dx, dz, r);
    return guess.set(lastSeen.x + dx * far, 0, lastSeen.z + dz * far);
  }
  function hunt(f: Foe, i: number, dt: number, busy: Record<FoeKind, number>, camera: THREE.Camera): number {
    const K = KINDS[f.kind], seen = state.mood === 'hunted', target = seen ? hero.position : hunch(i);
    let dx = target.x - f.x, dz = target.z - f.z;
    const d = Math.hypot(dx, dz) || 0.001, far = K.keep ? 12 : 7;
    f.rest -= dt;
    const direct = d < far && (d < 1 || reachOf(f.x, f.z, dx / d, dz / d, d) >= d - 0.05);
    // The rest of the pack only has to be near; a leap or a shot also needs a clear line.
    const ready = seen && d < K.reach && f.rest <= 0 && f.rise >= 1 && busy[f.kind] < K.turns && !(f.kind === 'hound' && f.slow > 0) && (K.reach < 3 || (direct && (f.kind !== 'hound' || (d > 1.6 && clearRun(f.x, f.z, dx / d, dz / d, d - 0.6))))) && !(f.kind === 'priest' && state.marked > 1) && (!K.keep || inPicture(f, camera));
    if (ready) {
      busy[f.kind] += 1;
      dull = 0;
      Object.assign(f, { act: 'attack', u: 0, length: K.swing, struck: false, line: f.yaw });
      if (f.kind === 'priest') { // drawn a little ahead of where she is running
        f.blowX = hero.position.x + hero.velocity.x * 0.3;
        f.blowZ = hero.position.z + hero.velocity.y * 0.3;
        sound.chant();
      } else if (f.kind === 'archer') sound.draw(); else if (f.kind === 'hound') sound.growl();
      return 0;
    }
    // Seeing her is not the same as being able to walk to her: go round railings and logs.
    const straight = direct && (d < 1.2 || clearRun(f.x, f.z, dx / d, dz / d, d - 0.7));
    if (straight || (direct && K.keep && d < K.keep)) { dx /= d; dz /= d; } else [dx, dz] = downhill(fields.hunt, f.x, f.z);
    if (!straight && !(direct && K.keep && d < K.keep)) { /* following the way round */ }
    else if (direct && K.keep) { const k = d < 3.5 ? -1 : d < K.keep && inPicture(f, camera) ? 0 : 1; dx *= k; dz *= k; }
    else if (direct && f.kind === 'hound' && d < RULES.hound.circle + 1.5) {
      // Prowls round her, waiting for its turn to leap.
      const out = THREE.MathUtils.clamp(d - RULES.hound.circle, -1, 1), way = i % 2 ? 1 : -1, ox = dx;
      dx = ox * out - dz * way * 0.75;
      dz = dz * out + ox * way * 0.75;
    } else if (direct && d < K.reach * 0.75) { dx *= -0.4; dz *= -0.4; }
    let sx = 0, sz = 0;
    foes.forEach((o, j) => {
      if (j === i || !alive(o)) return;
      const ox = f.x - o.x, oz = f.z - o.z, gap = Math.hypot(ox, oz) || 0.01, need = K.radius + KINDS[o.kind].radius + 0.3;
      if (gap < need) { sx += (ox / gap) * (need - gap) * 2.6; sz += (oz / gap) * (need - gap) * 2.6; }
    });
    if (direct && d < 3.6 && !K.keep && f.kind !== 'hound') { // always leave one way out of the ring
      const mine = Math.atan2(f.x - target.x, f.z - target.z), away = wrap(mine - gapYaw);
      if (Math.abs(away) < 0.6) { const k = Math.sign(away || 1); sx += Math.cos(mine) * k; sz -= Math.sin(mine) * k; }
    }
    let mx = dx + sx, mz = dz + sz;
    const m = Math.hypot(mx, mz);
    if (m > 1) { mx /= m; mz /= m; }
    const settled = direct && f.kind !== 'hound' && (K.keep ? !dx && !dz : d < K.reach * 0.95) && Math.hypot(sx, sz) < 0.25;
    if (!settled) walk(f, mx, mz, K.speed * f.pace * (f.slow > 0 ? RULES.slowed : 1) * (seen ? 1 : 0.6) * (state.marked > 0 ? RULES.glyph.haste : 1), dt); else walk(f, 0, 0, 0, dt);
    face(f, direct && f.kind !== 'hound' ? Math.atan2(target.x - f.x, target.z - f.z) : Math.atan2(mx, mz), dt, f.kind === 'shield' ? RULES.guard.turn : 10);
    return settled ? 0 : Math.min(1, m) * (seen ? 1 : 0.5);
  }

  // ---- Arrows and glyphs --------------------------------------------------------------------------------------------
  const arrowShape = new THREE.CylinderGeometry(0.035, 0.035, 1.1, 5).rotateX(Math.PI / 2), arrowPaint = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.35, 0.8) });
  const arrows = Array.from({ length: 8 }, () => { const mesh = new THREE.Mesh(arrowShape, arrowPaint); mesh.visible = false; scene.add(mesh); return { mesh, yaw: 0, left: 0 }; });
  function clearArrows(): void { for (const a of arrows) { a.left = 0; a.mesh.visible = false; } }
  function loose(f: Foe): void {
    const a = arrows.find((o) => o.left <= 0);
    if (!a) return;
    const dx = Math.sin(f.line), dz = Math.cos(f.line);
    a.yaw = f.line;
    a.left = reachOf(f.x, f.z, dx, dz, RULES.arrow.range);
    a.mesh.visible = true;
    a.mesh.rotation.y = a.yaw;
    a.mesh.position.set(f.x + dx * 0.4, heightAt(f.x, f.z) + 1.25, f.z + dz * 0.4);
    sound.loose();
  }
  function flyArrows(dt: number): void {
    for (const a of arrows) {
      if (a.left <= 0) continue;
      const step = Math.min(a.left, RULES.arrow.speed * dt), p = a.mesh.position, hx = hero.position.x - p.x, hz = hero.position.z - p.z, dx = Math.sin(a.yaw), dz = Math.cos(a.yaw);
      const along = THREE.MathUtils.clamp(hx * dx + hz * dz, 0, step), miss = Math.hypot(hx - dx * along, hz - dz * along);
      a.left -= step;
      p.x += dx * step;
      p.z += dz * step;
      p.y += (heightAt(p.x, p.z) + 1.1 - p.y) * Math.min(1, dt * 8);
      if (miss < KINDS.archer.blow && !hero.safe && state.mood !== 'dead') { hurtHero(KINDS.archer.damage, p.x - dx, p.z - dz); a.left = 0; }
      else if (a.left <= 0) fx.burst(p.x, p.y, p.z, 0xc9a878, 4, 2.6);
      if (a.left <= 0) a.mesh.visible = false;
    }
  }
  const VIOLET = 0xb45aff;
  /** A ring of runes. The same mark is used on the ground and above her head. */
  const runes = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const pen = c.getContext('2d')!;
    pen.translate(128, 128);
    pen.strokeStyle = pen.fillStyle = '#fff';
    for (const [r, w] of [[122, 7], [92, 4]] as const) { pen.lineWidth = w; pen.beginPath(); pen.arc(0, 0, r, 0, 7); pen.stroke(); }
    pen.lineWidth = 5;
    for (let i = 0; i < 10; i += 1) { pen.save(); pen.rotate((i / 10) * Math.PI * 2); pen.beginPath(); pen.moveTo(-8, -99); pen.lineTo(0, -115); pen.lineTo(8, -99); if (i % 2) { pen.moveTo(0, -115); pen.lineTo(0, -97); } pen.stroke(); pen.restore(); }
    // An open eye.
    pen.lineWidth = 9;
    pen.beginPath(); pen.moveTo(-62, 0); pen.quadraticCurveTo(0, -54, 62, 0); pen.quadraticCurveTo(0, 54, -62, 0); pen.stroke();
    pen.beginPath(); pen.arc(0, 0, 17, 0, 7); pen.fill();
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const seals = Array.from({ length: RULES.pool.priest }, () => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: runes, color: new THREE.Color(VIOLET).multiplyScalar(1.7), transparent: true, depthWrite: false, depthTest: false }));
    mesh.renderOrder = 4;
    mesh.visible = false;
    scene.add(mesh);
    return mesh;
  });
  const mark = new THREE.Sprite(new THREE.SpriteMaterial({ map: runes, color: new THREE.Color(VIOLET).multiplyScalar(2.8), transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
  mark.renderOrder = 21;
  mark.visible = false;
  scene.add(mark);

  /** One attack, by whoever is making it. All of them show where they will land first. */
  function strike(f: Foe, dt: number): void {
    const K = KINDS[f.kind], h = hero.position, toHer = Math.atan2(h.x - f.x, h.z - f.z), lands = !f.struck && f.u >= K.hit;
    if (lands) f.struck = true;
    if (f.kind === 'priest') {
      face(f, toHer, dt, 6);
      if (!lands) return;
      fx.ring(f.blowX, f.blowZ, RULES.glyph.radius, VIOLET);
      if (Math.hypot(h.x - f.blowX, h.z - f.blowZ) < RULES.glyph.radius) { state.marked = RULES.glyph.lasts; sound.marked(); shake(0.35); }
      return;
    }
    if (f.kind === 'archer' || f.kind === 'hound') {
      const leap = f.kind === 'hound', u = f.u / K.hit;
      if (u < 0.72) {
        // Aims at where she will be if she keeps running. Changing direction after he commits beats it.
        const d = Math.hypot(h.x - f.x, h.z - f.z), ahead = RULES.lead * ((1 - 0.72) * K.hit * K.swing + d / (leap ? RULES.hound.leap : RULES.arrow.speed));
        face(f, Math.atan2(h.x + hero.velocity.x * ahead - f.x, h.z + hero.velocity.y * ahead - f.z), dt, 14);
        f.line = f.yaw;
      }
      if (u < 1) { const long = leap ? 5.2 : RULES.arrow.range; fx.lane(f.x, f.z, f.line, reachOf(f.x, f.z, Math.sin(f.line), Math.cos(f.line), long), leap ? 1.1 : 0.4, u, u >= 0.72); }
      if (!leap) { if (lands) loose(f); return; }
      if (lands) { sound.swing(); f.blowX = 0; }
      if (f.struck && f.u < 0.78) {
        walk(f, Math.sin(f.line), Math.cos(f.line), RULES.hound.leap, dt);
        // blowX remembers whether this leap has bitten already.
        if (!f.blowX && Math.hypot(h.x - f.x, h.z - f.z) < K.blow && !hero.safe) { f.blowX = 1; hurtHero(K.damage, f.x - Math.sin(f.line), f.z - Math.cos(f.line)); }
      }
      return;
    }
    const brute = f.kind === 'brute', shield = f.kind === 'shield';
    // He commits to a spot part-way through the wind-up. Step out of the circle and it misses.
    if (f.u < K.hit * 0.62) {
      face(f, toHer, dt, brute ? 5 : shield ? RULES.guard.turn * 1.5 : 12);
      const out = brute ? 1.7 : shield ? 1.2 : 0.95;
      f.blowX = f.x + Math.sin(f.yaw) * out;
      f.blowZ = f.z + Math.cos(f.yaw) * out;
    }
    if (f.u < K.hit) fx.warn(f.blowX, f.blowZ, K.blow, f.u / K.hit);
    if (!lands) return;
    if (brute) { sound.slam(); shake(0.4); fx.ring(f.blowX, f.blowZ, K.blow, 0xff6a3a); fx.burst(f.blowX, heightAt(f.blowX, f.blowZ) + 0.1, f.blowZ, 0x8a6a4a, 14, 5); } else sound.swing();
    if (Math.hypot(h.x - f.blowX, h.z - f.blowZ) < K.blow + 0.22) hurtHero(K.damage, f.x, f.z);
  }

  const RED = new THREE.Color(0xff3a1c);
  const m4 = new THREE.Matrix4(), at = new THREE.Vector3(), size = new THREE.Vector3(), flat = new THREE.Quaternion(), side = new THREE.Vector3();
  return {
    state, foes, input, herbs, finds, posts,
    pressDodge(): void { if (!state.mixing) buffer.dodge = 0.2; },
    /** Blast, escape or body: whatever she has in that slot. */
    use(slot: Exclude<Slot, 'attack'>): void {
      if (state.mood === 'dead' || state.mood === 'home' || state.mixing) return;
      const id = state.slots[slot];
      const wasted = (id === 'heal' && state.hp >= state.maxHp) || (id === 'smoke' && state.marked > 0);
      if (state.bag[id] < 1 || wasted) runOut(slot); else buffer[slot] = 0.35;
    },
    /** True when a press should pick the herb beside her rather than act. */
    canGather(): boolean { return state.picking !== null && !state.mixing && (quiet() || state.picking.kind !== 'herb'); },
    gather(): void { if (state.picking && !state.mixing && state.mood !== 'dead' && hero.control.gathering <= 0) { plucking = true; input.fire = false; } },
    toggleMix(open = !state.mixing): void {
      if (open && (!quiet() || state.offers.length)) { sound.empty(); return; }
      if (state.mixing === open) return;
      state.mixing = open;
      state.brewing = null;
      state.found = null;
      plucking = input.fire = false;
      sound.tick();
    },
    canBrew(a: HerbKind, b: HerbKind): boolean {
      const p = mixOf(a, b);
      return (a === b ? state.herbs[a] >= 2 : state.herbs[a] >= 1 && state.herbs[b] >= 1) && !(state.known.has(p.id) && state.bag[p.id] >= Math.round(p.max * state.mods.yield));
    },
    /** `quick`: no work, plain result. Only for recipes she has brewed at A or better. */
    brew(a: HerbKind, b: HerbKind, quick = false): boolean {
      if (!state.mixing || state.brewing || !this.canBrew(a, b) || (quick && !state.mastered.has(mixOf(a, b).id))) { sound.empty(); return false; }
      state.herbs[a] -= 1;
      state.herbs[b] -= 1;
      state.found = null;
      state.brewing = new Brew(mixOf(a, b), [a, b], Math.random, quick);
      heard = 0;
      input.stir = 0;
      return true;
    },
    /** One of the four beat buttons. */
    strike(key: number): void { state.brewing?.press(key); },
    bottle(): void { state.brewing?.bottle(); },
    push(): void { state.brewing?.push(); },
    /** Only between hunts, so what she carries into one is a decision. */
    equip(id: PotionId): void { if (quiet() && state.known.has(id)) { state.slots[POTIONS[id].slot] = id; sound.pick(); } },
    choose(i: number): void {
      const t = state.offers[i];
      if (!t) return;
      const hpWas = state.mods.hp;
      t.apply(state.mods);
      taken.add(t.id);
      state.maxHp = RULES.hp + state.mods.hp;
      state.hp += state.mods.hp - hpWas;
      state.offers = [];
      state.owed -= 1;
      fx.ring(hero.position.x, hero.position.z, 2.6, 0xffd87a);
      sound.level();
      offer();
    },
    /** `next`: carry on to the following night, with a talent for every petal brought home. Otherwise start over. */
    restart(start: THREE.Vector3, next = false): void {
      const boons = next ? state.petals : 0, night = next ? state.night + 1 : 1;
      foes.forEach((f) => { f.live = false; f.body.root.visible = false; });
      waiting.length = 0;
      clearArrows();
      taken.clear();
      Object.assign(state, { mood: 'calm', hp: RULES.hp, maxHp: RULES.hp, attention: 0, dodge: 0, hurt: 0, trauma: 0, freeze: 0, marked: 0, kills: 0, hunts: 0, wave: 0, xp: 0, level: 1, offers: [], owed: 0, mods: mods() });
      Object.assign(state, { night, owed: boons });
      resetKit();
      plucking = false;
      posts.forEach((q) => { q.awake = false; q.left = { ...q.crew }; });
      finds.forEach((f) => { f.ready = true; });
      foes.forEach((f) => { f.role = 'hunter'; f.post = null; });
      pools.forEach((q) => { q.left = 0; });
      wisps.forEach((w) => { w.age = 99; });
      buffer.dodge = buffer.blast = buffer.escape = buffer.body = 0;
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
      state.hidden = Math.max(0, state.hidden - dt);
      state.quick = Math.max(0, state.quick - dt);
      state.strong = Math.max(0, state.strong - dt);
      hero.control.speed = state.mods.speed * (state.quick > 0 ? RULES.quick.speed : 1);
      hero.control.mighty = state.strong > 0 ? Math.min(1, state.strong * 2) : 0;
      if (state.quick > 0 && hero.velocity.length() > 2 && Math.random() < dt * 30) fx.burst(hero.position.x, hero.position.y + 0.3, hero.position.z, 0xdfeaff, 1, 1.4);
      drift(dt);
      if (state.mood === 'calm') { state.hp = Math.min(state.maxHp, state.hp + RULES.regen * dt); if (since > 1.2) offer(); }
      if (state.mood === 'home') { fx.update(dt, hero.position); return; }
      if (state.mood !== 'dead') state.clock += dt;
      lookRound();
      mind();
      const chasing = state.mood === 'hunted' || state.mood === 'searching';
      
      const scouts = foes.filter((f) => alive(f) && f.role === 'scout');
      if (state.mood === 'calm' && !state.offers.length && !state.brewing && scouts.length < Math.min(4, state.petals + state.night)) { scoutIn -= dt; if (scoutIn <= 0) { sendScout(); scoutIn = RULES.nextScout; } }
      // Scouts left far behind are let go, so new ones can come from somewhere useful.
      for (const f of scouts) if (toHer(f) > 44) { f.live = false; f.body.root.visible = false; }

      buffer.dodge -= dt;
      buffer.blast -= dt;
      buffer.escape -= dt;
      buffer.body -= dt;
      if (buffer.dodge > 0 && state.dodge <= 0 && hero.dodge()) { buffer.dodge = 0; state.dodge = RULES.dodge.cooldown * state.mods.dodge; sound.dodge(); fx.burst(hero.position.x, hero.position.y + 0.2, hero.position.z, 0xb9a88a, 6, 2.4); }
      if (state.mood !== 'dead') for (const slot of ['blast', 'escape', 'body'] as const) if (buffer[slot] > 0) useSlot(slot);
      shotIn -= dt;
      if (shotIn <= 0 && buffer.blast <= 0 && !state.mixing && !hero.throwing && !hero.dodging && state.mood !== 'dead' && hero.control.gathering <= 0) { if (state.strong > 0) punch(); else shoot(); }
      forage(dt);

      const hunting = (f: Foe) => alive(f) && f.role === 'hunter' && f.leaving <= 0;
      let crowd = foes.filter(hunting).length;
      for (const w of [...waiting]) if (clock >= w.at && crowd < RULES.field) {
        const f = foes.find((o) => o.kind === w.kind && !o.live);
        if (!f) continue; // everyone is on the field; the next one waits
        waiting.splice(waiting.indexOf(w), 1);
        crowd += 1;
        place(f, w.x + Math.random() * 0.9 - 0.45, w.z + Math.random() * 0.9 - 0.45);
      }
      const count = foes.filter(hunting).length;
      if (chasing) {
        // Hunting, they track her all round. Searching, they have to be looking her way.
        const keen = state.mood === 'hunted', spotted = (f: Foe) => hunting(f) && sees(f.x, f.z, keen ? 10 : RULES.searchSight) && (keen || Math.abs(wrap(Math.atan2(hero.position.x - f.x, hero.position.z - f.z) - f.yaw)) < 1.1);
        if (state.marked > 0 || (state.hidden <= 0 && foes.some(spotted))) { lastSeen.copy(hero.position); unseen = 0; if (state.mood === 'searching') setMood('hunted'); } else unseen += dt;
        fieldIn -= dt;
        if (fieldIn <= 0) { spread(fields.hunt, lastSeen.x, lastSeen.z, 170); fieldIn = 0.18; }
        waveClock += dt;
        dull += dt;
        const wave = RULES.waves[state.wave - 1] ?? RULES.flood, more = alarmed && state.wave < most();
        if (state.mood === 'hunted' && more && !waiting.length && (waveClock > wave.next + wave.over || (count <= RULES.overlap && waveClock > wave.over + 0.6))) sendWave();
        else if (!count && !waiting.length && !more) setMood('calm');
        else if (!more && dull > 15) setMood('calm'); // nobody can get at her: they lose heart
        else if (state.mood === 'hunted' && unseen > RULES.lose) setMood('searching');
        else if (state.mood === 'searching' && since > RULES.search) {
          setMood('calm');
        }
      }
      if (state.mood === 'hunted') {
        beat -= dt;
        if (beat <= 0) { sound.drum(beats % 4 === 0); beats += 1; beat = 0.42 - Math.min(3, state.wave) * 0.045; }
        gapYaw += dt * 0.3;
      }

      state.marked = Math.max(0, state.marked - dt);
      const busy = Object.fromEntries(FOE_KINDS.map((k) => [k, 0])) as Record<FoeKind, number>;
      for (const f of foes) if (alive(f) && f.act === 'attack') busy[f.kind] += 1;
      foes.forEach((f, i) => {
        if (!f.live) return;
        const K = KINDS[f.kind], gone = toHer(f);
        f.body.root.visible = gone < 30;
        if (gone > 34 && f.role === 'guard') return;
        f.slow = Math.max(0, f.slow - dt);
        f.rise = f.leaving > 0 && f.leaving < 0.6 ? f.leaving / 0.6 : Math.min(1, f.rise + dt * 2.4);
        let pace = 0;
        if (f.leaving > 0 && f.act !== 'dead') {
          // Gives up and trudges off, then the woods close behind him.
          f.leaving -= dt;
          if (f.leaving <= 0) { f.live = false; f.body.root.visible = false; return; }
          const yaw = Math.atan2(f.x - hero.position.x, f.z - hero.position.z) + Math.sin(i * 2.1) * 0.6;
          face(f, yaw, dt, 4);
          walk(f, Math.sin(f.yaw), Math.cos(f.yaw), 2.6, dt);
          f.act = 'move';
          pace = 0.55;
        } else if (f.act === 'move') {
          if (f.role !== 'hunter') { if (state.mood !== 'dead') pace = patrol(f, dt); }
          else if (chasing) pace = hunt(f, i, dt, busy, camera);
          else walk(f, 0, 0, 0, dt);
        } else {
          const before = f.u;
          f.u += dt / f.length;
          walk(f, 0, 0, 0, dt);
          if (f.act === 'attack') strike(f, dt);
          if (f.act === 'horn' && !alarmed && before * f.length < RULES.horn.sounds && f.u * f.length >= RULES.horn.sounds) { sound.horn(); alarmed = true; state.wave = 0; sendWave(); shake(0.4); }
          if (f.u >= 1) {
            if (f.act === 'dead') { f.live = false; f.body.root.visible = false; return; }
            if (f.act === 'attack') f.rest = K.rest * (0.7 + Math.random() * 0.6);
            f.act = 'move';
          }
        }
        // His shield is down from the moment he bashes until he has recovered.
        f.body.guard = !(f.act === 'attack' && f.u > K.hit);
        if (f.body.root.visible) f.body.pose(dt, f.act, Math.min(1, f.u), pace);
        f.body.root.position.set(f.x, heightAt(f.x, f.z) - (1 - f.rise) * 1.5, f.z);
        f.body.root.rotation.y = f.yaw;
      });
      flyArrows(dt);
      if (state.mood !== 'dead' && !state.mixing && hero.control.gathering <= 0) {
        const p = hero.position, yaw = Math.atan2(hero.aim.x - p.x, hero.aim.z - p.z);
        fx.thread(p.x, p.z, yaw, reachOf(p.x, p.z, Math.sin(yaw), Math.cos(yaw), RULES.shot.range), input.fire || state.mood !== 'calm' ? 0.85 : 0.6);
      }
      // The most suspicious pair of eyes on her decides how open the great eye is.
      let watcher: Foe | null = null;
      for (const f of foes) if (alive(f) && f.role !== 'hunter' && f.aware > (watcher?.aware ?? 0)) watcher = f;
      state.watcher = watcher;
      state.attention = watcher?.aware ?? 0;
      if (state.mood === 'calm' && state.attention > 0.4) { setMood('noticed'); sound.notice(); } else if (state.mood === 'noticed' && state.attention <= 0.4) setMood('calm');
      // The way home.
      const atGate = state.petals > 0 && (state.mood as Mood) !== 'dead' && Math.hypot(hero.position.x - GATE.x, hero.position.z - GATE.z) < 2.7;
      state.leaving = THREE.MathUtils.clamp(state.leaving + (atGate ? dt / (state.petals >= 3 ? RULES.leaveLast : RULES.leave) : -dt * 1.5), 0, 1);
      if (state.leaving >= 1) {
        setMood('home');
        waiting.length = 0;
        clearArrows();
        foes.forEach((f) => { f.live = false; f.body.root.visible = false; });
        fx.ring(GATE.x, GATE.z, 8, 0xffe08a);
        sound.home();
      }
      state.hunters = count + waiting.length;
      const got = fx.update(dt, hero.position);
      if (got) sound.mote(fx.collected);

      // ---- Draw the shared dressing ---------------------------------------------------------------
      side.set(1, 0, 0).applyQuaternion(camera.quaternion);
      foes.forEach((f, i) => {
        const K = KINDS[f.kind], show = alive(f), y = heightAt(f.x, f.z), wide = K.bar, hurt = show && f.hp < K.hp;
        blobs.setMatrixAt(i, m4.compose(at.set(f.x, y + 0.05, f.z), flat, size.setScalar(show ? K.radius * 3.6 : 0)));
        at.set(f.x, y + K.height + 0.25, f.z);
        bars.setMatrixAt(i * 2, m4.compose(at, camera.quaternion, size.set(hurt ? wide + 0.08 : 0, hurt ? 0.19 : 0, 1)));
        const share = Math.max(0, f.hp / K.hp);
        at.addScaledVector(side, (-(1 - share) * wide) / 2);
        bars.setMatrixAt(i * 2 + 1, m4.compose(at, camera.quaternion, size.set(hurt ? wide * share : 0, hurt ? 0.11 : 0, 1)));
      });
      blobs.instanceMatrix.needsUpdate = bars.instanceMatrix.needsUpdate = true;
      let seal = 0;
      for (const f of foes) if (f.kind === 'priest') {
        const mesh = seals[seal++]!, u = f.u / KINDS.priest.hit;
        mesh.visible = f.live && f.act === 'attack' && u < 1;
        if (!mesh.visible) continue;
        mesh.position.set(f.blowX, heightAt(f.blowX, f.blowZ) + 0.12, f.blowZ);
        mesh.rotation.y = clock * 0.9;
        mesh.scale.setScalar(RULES.glyph.radius * Math.min(1, 0.6 + u * 1.2));
        mesh.material.opacity = 0.2 + u * 0.4;
      }
      mark.visible = state.marked > 0;
      mark.position.set(hero.position.x, hero.position.y + 3, hero.position.z);
      // Shrinks away as it wears off.
      mark.scale.setScalar(0.85 + 0.55 * (state.marked / RULES.glyph.lasts) + Math.sin(clock * 9) * 0.04);
      const big = state.bag[state.slots.blast] >= 1 && !state.mixing;
      if (big && !bigHeld) reticle.scale.setScalar(4);
      bigHeld = big;
      aimBurst(burstSpot);
      reticle.position.set(burstSpot.x, burstSpot.y + 0.1, burstSpot.z);
      reticle.scale.setScalar(THREE.MathUtils.lerp(reticle.scale.x, (state.slots.blast === 'thunder' ? RULES.thunder.radius : RULES.burst.radius) * state.mods.burstSize, Math.min(1, dt * 12)));
      reticle.material.opacity = state.mood === 'dead' ? 0 : big ? (chasing ? 0.6 : 0.26) : 0.09;

      let used = 0;
      if (state.mood !== 'dead') for (const f of foes) {
        if (used >= cones.length || !alive(f) || f.role === 'hunter' || f.act !== 'move' || toHer(f) > 20) continue;
        const mesh = cones[used++]!, range = (f.role === 'scout' ? RULES.sight.range : RULES.guardSight) * (hero.control.sneaking ? RULES.sight.sneakRange : 1), p = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
        mesh.visible = true;
        p.setXYZ(0, f.x, heightAt(f.x, f.z) + 0.14, f.z);
        for (let i = 0; i <= RAYS; i += 1) {
          const a = f.yaw - RULES.sight.halfArc + (i / RAYS) * RULES.sight.halfArc * 2, dx = Math.sin(a), dz = Math.cos(a), far = reachOf(f.x, f.z, dx, dz, range);
          p.setXYZ(i + 1, f.x + dx * far, heightAt(f.x + dx * far, f.z + dz * far) + 0.14, f.z + dz * far);
        }
        p.needsUpdate = true;
        mesh.material.color.setHex(0xffd87a).lerp(RED, f.aware);
        mesh.material.opacity = 0.1 + f.aware * 0.22;
      }
      for (; used < cones.length; used += 1) cones[used]!.visible = false;
      const w = state.watcher, horn = foes.find((f) => f.live && f.act === 'horn');
      signs.ask.visible = w !== null && w.aware > 0.12 && state.mood !== 'dead';
      if (w) { signs.ask.position.set(w.x, heightAt(w.x, w.z) + KINDS[w.kind].height + 1, w.z); signs.ask.material.opacity = Math.min(1, 0.35 + w.aware); }
      signs.cry.visible = horn !== undefined;
      if (horn) signs.cry.position.set(horn.x, heightAt(horn.x, horn.z) + 2.7 + Math.sin(clock * 14) * 0.06, horn.z);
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

/**
 * Dark Wood look test. One moonlit clearing, no gameplay, no server.
 * Purpose: judge whether painted textures, crooked shapes and night lighting
 * reach the classic RTS look before any system is built on them.
 * Open /looktest.html on the dev server.
 */
import * as THREE from 'three';
import { bakeScenery } from './bake.ts';
import { bakeGround, flame, foliage, groundBlend, heroView, mist, painted, projected, texture } from './materials.ts';
import { RULES, createAmbush, type Mood } from './ambush.ts';
import { createLock } from './lock.ts';
import { createMixer } from './mixer.ts';
import { HERB_KINDS, MORTAR_ICON, POTIONS, SLOTS, potionIcon, type HerbKind, type Slot } from './potions.ts';
import { BUTTON, createPad, type PadState } from './pad.ts';
import { sound, toggleMute, wakeSound } from './sound.ts';
import { createWalkabout, type Blocker } from './walkabout.ts';
import { between, block, limb, merge, noise3, paint, part, rng, rock, smooth, tree, type TreeShape } from './shapes.ts';

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: devicePixelRatio < 2, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.15;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x070f16);
scene.fog = new THREE.Fog(0x0b1a24, 34, 66);
const time = { value: 0 };
const r = rng(41);
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const FIRE = V(-1.6, 0, 1.6);

// ---- Ground -----------------------------------------------------------
const PATH = new THREE.CatmullRomCurve3([V(-17, 0, 17), V(-9, 0, 9), V(-3.5, 0, 5), V(2, 0, 2.4), V(5, 0, -3.5), V(8.6, 0, -8), V(15, 0, -17)]).getPoints(90);
const pathDistance = (x: number, z: number) => Math.min(...PATH.map((p) => Math.hypot(p.x - x, p.z - z)));
const RUIN = V(7.4, 0, -6.2);
function heightAt(x: number, z: number): number {
  const d = Math.hypot(x, z);
  return noise3(x * 0.16, 0, z * 0.16) * 0.55 + noise3(x * 0.5, 3, z * 0.5) * 0.14 + smooth(9, 22, d) * 1.9 * (1 - smooth(4, 1.5, pathDistance(x, z)));
}
interface Spot { x: number; z: number; s: number }
const trunks: Spot[] = [];

const GROUND = 72, blend = groundBlend();
function buildGround() {
  const size = GROUND, n = 130;
  const g = new THREE.PlaneGeometry(size, size, n, n).rotateX(-Math.PI / 2);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const mixer = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, heightAt(x, z));
    const wob = noise3(x * 0.6, 7, z * 0.6) * 0.9 + noise3(x * 1.9, 4, z * 1.9) * 0.35;
    const camp = 1 - smooth(2.2, 4.6, Math.hypot(x - FIRE.x, (z - FIRE.z) * 1.15) + wob);
    mixer[i * 3] = Math.max(1 - smooth(0.7, 2.1, pathDistance(x, z) + wob), camp);
    const under = trunks.reduce((m, t) => Math.max(m, 1 - smooth(1.5 * t.s, 4.4 * t.s, Math.hypot(t.x - x, t.z - z))), 0);
    mixer[i * 3 + 1] = Math.min(0.9, under * 0.62 + smooth(0.25, 0.7, noise3(x * 0.22 + 5, 1, z * 0.22)) * 0.5);
    mixer[i * 3 + 2] = (1 - smooth(2.2, 4.4, Math.hypot(x - RUIN.x, z - RUIN.z) + wob)) * 0.95;
  }
  g.setAttribute('mixer', new THREE.BufferAttribute(mixer, 3));
  g.computeVertexNormals();
  paint(g, (p) => {
    // Painted-in shade where trunks meet the floor.
    let k = 1;
    for (const t of trunks) k *= 0.42 + 0.58 * smooth(0.5 * t.s, 3 * t.s, Math.hypot(t.x - p.x, t.z - p.z));
    k *= 0.9 + 0.2 * noise3(p.x * 0.35, 2, p.z * 0.35);
    return new THREE.Color(0.35 + 0.65 * k, 0.4 + 0.6 * k, 0.5 + 0.5 * k).multiplyScalar(0.35 + 0.65 * k);
  });
  const mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.receiveShadow = true;
  mesh.renderOrder = 1; // after the trees, so hidden floor is never shaded
  scene.add(mesh);
  return mesh;
}

// ---- Trees ------------------------------------------------------------
const bark = painted('bark');
const greenLeaves = foliage('foliage', time, 0.05, 0.1), rustLeaves = foliage('foliage_rust', time, 0.05, 0.06);
function solid(g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, turn = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(g, m);
  mesh.position.set(x, y, z);
  mesh.rotation.y = turn;
  mesh.castShadow = mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}
function plant(shape: TreeShape, spots: Spot[], leaves: THREE.Material): void {
  const place = (g: THREE.BufferGeometry, m: THREE.Material, receive = true) => {
    const mesh = new THREE.InstancedMesh(g, m, spots.length);
    const o = new THREE.Object3D();
    spots.forEach((s, i) => {
      o.position.set(s.x, heightAt(s.x, s.z) - 0.1, s.z);
      o.rotation.y = (s.x * 12.9 + s.z * 7.7) % 6.28;
      o.scale.setScalar(s.s);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    });
    mesh.castShadow = true;
    mesh.receiveShadow = receive;
    mesh.frustumCulled = false;
    scene.add(mesh);
  };
  place(shape.wood, bark);
  if (shape.crown) place(shape.crown, leaves, false);
}
function buildForest(): void {
  const shapes = [
    tree(3, { height: 9.5, girth: 0.62, crook: 0.7, branches: 6, crown: 2.1 }),
    tree(11, { height: 8.4, girth: 0.72, crook: 0.95, branches: 5, crown: 2.3 }),
    tree(27, { height: 10.5, girth: 0.58, crook: 0.6, branches: 7, crown: 1.9 }),
    tree(35, { height: 8, girth: 0.6, crook: 1.05, branches: 5, crown: 2 }),
    tree(52, { height: 8.6, girth: 0.6, crook: 1.1, branches: 9, crown: 0, bare: true }),
  ];
  const groups: Spot[][] = shapes.map(() => []);
  for (let tries = 0, placed = 0; tries < 4000 && placed < 115; tries += 1) {
    const x = between(r, -33, 33), z = between(r, -34, 24);
    const oval = Math.hypot(x / 1.35, z < 0 ? z / 0.95 : z / 1.02);
    if (oval < 8.6 || pathDistance(x, z) < 2.9 || Math.hypot(x - RUIN.x, z - RUIN.z) < 5 || Math.hypot(x + 11, z + 5) < 5) continue;
    // Keep the view of the camp open towards the camera.
    if (z > 6.5 && Math.abs(x) < 9 && z < 20) continue;
    if (trunks.some((t) => Math.hypot(t.x - x, t.z - z) < (oval < 16 ? 2.9 : 3.5))) continue;
    const spot = { x, z, s: between(r, 0.8, 1.15) };
    trunks.push(spot);
    const near = oval < 14 && r() < 0.24;
    groups[near ? 4 : Math.floor(r() * 4)]!.push(spot);
    placed += 1;
  }
  shapes.forEach((s, i) => { if (groups[i]!.length) plant(s, groups[i]!, i === 3 ? rustLeaves : greenLeaves); });
  // The witch-oak: one huge old tree holding the west side of the clearing.
  const oak = { x: -10.6, z: -4.6, s: 1 };
  trunks.push({ ...oak, s: 2.1 });
  plant(tree(77, { height: 12, girth: 1.45, crook: 1.25, branches: 12, crown: 0, bare: true }), [oak], greenLeaves);
}

// ---- Ruin ---------------------------------------------------------------
function buildRuin(): void {
  const stone = projected('stone', 2.6);
  const s = rng(9);
  const parts: THREE.BufferGeometry[] = [];
  const put = (g: THREE.BufferGeometry, x: number, y: number, z: number, yaw = 0, roll = 0, tilt = 0) => {
    g.rotateX(tilt).rotateZ(roll).rotateY(yaw).translate(x, y, z);
    parts.push(g);
  };
  const jit = (a: number) => between(s, -a, a);
  // Two piers and a broken arch.
  for (const side of [-1, 1]) {
    put(block(s, 1.75, 0.5, 1.75), side * 2, 0.15, 0, jit(0.08));
    const tall = side < 0 ? 6 : 5;
    for (let i = 0; i < tall; i += 1) put(block(s, 1.24 + jit(0.08), 0.62, 1.2 + jit(0.08)), side * 2 + jit(0.05), 0.7 + i * 0.6, jit(0.05), jit(0.1));
    put(block(s, 1.65, 0.36, 1.6), side * 2, 0.62 + tall * 0.6, 0, jit(0.06));
  }
  for (let i = 0; i <= 8; i += 1) {
    if (i === 6 || i === 7) continue;
    const a = Math.PI - (i / 8) * Math.PI;
    const drop = i > 5 ? -0.6 : 0;
    put(block(s, 0.92, 1.0, 1.05), Math.cos(a) * 2, 4.45 + drop + Math.sin(a) * 1.75, 0, 0, a - Math.PI / 2 + jit(0.05));
  }
  // Tumbled walls either side.
  const wall = (x0: number, z0: number, dx: number, dz: number, heights: number[]) => {
    const yaw = Math.atan2(-dz, dx);
    heights.forEach((h, i) => {
      for (let k = 0; k < h; k += 1) {
        const off = i * 1.12 + (k % 2 ? 0.45 : 0);
        put(block(s, 1.16 + jit(0.12), 0.58, 0.86 + jit(0.08)), x0 + dx * off, 0.25 + k * 0.55, z0 + dz * off, yaw + jit(0.09), jit(0.03));
      }
    });
  };
  wall(-3.6, 0, -0.94, 0.34, [4, 4, 3, 2, 1]);
  wall(3.6, 0, 0.8, 0.6, [4, 3, 3, 1, 1]);
  // Fallen stones.
  for (const [x, z, w] of [[0.7, 1.9, 0.95], [1.8, 2.7, 0.8], [-0.5, 3.1, 0.7], [3, 3.2, 0.9], [-3.4, 2.4, 0.75], [1.1, -1.8, 0.9]] as const) {
    put(block(s, w * 1.25, w * 0.8, w), x, w * 0.26, z, jit(3), jit(0.35), jit(0.3));
  }
  const g = merge(parts);
  const mesh = solid(g, stone, RUIN.x, heightAt(RUIN.x, RUIN.z) - 0.05, RUIN.z, -0.42);
  mesh.updateMatrixWorld();
  // Old gravestones leaning by the wall.
  const graves: THREE.BufferGeometry[] = [];
  for (const [x, z, h, lean] of [[2.4, -8.6, 1.35, 0.16], [0.6, -9.4, 1.1, -0.22], [-1.4, -8.9, 1.5, 0.08], [-3.2, -9.8, 1.0, 0.3]] as const) {
    const slab = block(s, 0.95, h, 0.34);
    const top = slab.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < top.count; i += 1) { // round the shoulders
      const y = top.getY(i), edge = Math.abs(top.getX(i)) / 0.48;
      if (y > h * 0.2) top.setY(i, y - edge * edge * 0.3 * smooth(h * 0.2, h * 0.5, y));
    }
    slab.rotateX(-0.12).rotateZ(lean).rotateY(jit(0.3) + 0.15).translate(x, heightAt(x, z) + h * 0.38, z);
    graves.push(slab);
  }
  solid(merge(graves), stone);
}

// ---- Rocks, plants --------------------------------------------------------
function buildRocks(): void {
  const mat = projected('stone', 5.2);
  const s = rng(5);
  for (const [x, z, w] of [[-6.6, -8.4, 1.7], [-5, -9.2, 1.05], [11.6, 1.6, 1.8], [10.4, 3.2, 1], [12.6, 3.6, 1.2], [-13, 4.6, 1.5], [-11.8, 5.9, 0.85], [4.4, 7.4, 0.9], [5.5, 8, 0.6], [-7.2, 2, 0.55], [2.6, -5.4, 0.5]] as const) {
    solid(rock(Math.floor(s() * 999), V(w * between(s, 0.95, 1.2), w * between(s, 0.75, 1), w)), mat, x, heightAt(x, z) + w * 0.24, z, s() * 6);
  }
  const ring: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 11; i += 1) {
    const a = (i / 11) * 6.28;
    ring.push(rock(i + 60, V(0.27, 0.22, 0.24), 3).rotateY(a * 2).translate(Math.cos(a) * 0.98, 0.06, Math.sin(a) * 0.98));
  }
  solid(merge(ring), projected('stone', 1.6), FIRE.x, heightAt(FIRE.x, FIRE.z), FIRE.z);
}
/** Soft round dot: glows, embers, blob shadows. */
const soft = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const pen = c.getContext('2d')!;
  const fade = pen.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [at, v] of [[0, 255], [0.2, 190], [0.45, 90], [0.7, 28], [1, 0]] as const) fade.addColorStop(at, `rgb(${v},${v},${v})`);
  pen.fillStyle = fade;
  pen.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
})();
/** Painted pool of light on the floor: looks like a lamp, costs almost nothing. */
const pools = new Map<number, THREE.MeshBasicMaterial>();
function groundGlow(x: number, z: number, size: number, colour: number): void {
  let m = pools.get(colour);
  if (!m) pools.set(colour, (m = new THREE.MeshBasicMaterial({ map: soft, color: colour, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -40 })));
  const g = new THREE.PlaneGeometry(size, size, 8, 8).rotateX(-Math.PI / 2);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i += 1) p.setXYZ(i, p.getX(i) + x, heightAt(p.getX(i) + x, p.getZ(i) + z) + 0.08, p.getZ(i) + z);
  scene.add(new THREE.Mesh(g, m));
}
/** Haze around a flame, in place of a full-screen bloom pass. */
function halo(x: number, y: number, z: number, size: number, colour: number, strength: number): void {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: soft, color: colour, transparent: true, opacity: strength, depthWrite: false, blending: THREE.AdditiveBlending }));
  s.position.set(x, y, z);
  s.scale.setScalar(size);
  scene.add(s);
}
function paintAll(g: THREE.BufferGeometry, c: THREE.Color): THREE.BufferGeometry {
  const f = g.toNonIndexed();
  paint(f, () => c);
  return f;
}
function buildPlants(): void {
  const s = rng(88);
  const cross = (w: number, h: number, n: number) => {
    const cards: THREE.BufferGeometry[] = [];
    for (let i = 0; i < n; i += 1) {
      const g = new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0).rotateX(-0.28).rotateY((i / n) * 6.28 + 0.4).toNonIndexed();
      const nor = g.getAttribute('normal') as THREE.BufferAttribute;
      for (let k = 0; k < nor.count; k += 1) nor.setXYZ(k, 0, 1, 0);
      paint(g, (p) => new THREE.Color(0.34, 0.4, 0.5).lerp(new THREE.Color(1.1, 1.08, 0.95), smooth(0, h, p.y)));
      cards.push(g);
    }
    return merge(cards);
  };
  const scatter = (g: THREE.BufferGeometry, m: THREE.Material, count: number, ok: (x: number, z: number) => boolean, lo: number, hi: number) => {
    const mesh = new THREE.InstancedMesh(g, m, count);
    const o = new THREE.Object3D();
    let i = 0;
    for (let t = 0; t < 40000 && i < count; t += 1) {
      const x = between(s, -24, 24), z = between(s, -22, 15);
      if (!ok(x, z)) continue;
      o.position.set(x, heightAt(x, z) - 0.12, z);
      o.rotation.set(0, s() * 6.28, 0);
      o.scale.setScalar(between(s, lo, hi));
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
      i += 1;
    }
    mesh.count = i;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    scene.add(mesh);
  };
  const clear = (x: number, z: number) => pathDistance(x, z) > 1.5 && Math.hypot(x - FIRE.x, z - FIRE.z) > 4 && Math.hypot(x - RUIN.x, z - RUIN.z) > 2.4;
  const nearTree = (x: number, z: number) => trunks.some((t) => { const d = Math.hypot(t.x - x, t.z - z); return d > 1.1 * t.s && d < 2.8 * t.s; });
  scatter(cross(1.2, 0.8, 3), foliage('tuft', time, 0.05, 0.16), 620, (x, z) => clear(x, z) && noise3(x * 0.4, 5, z * 0.4) > -0.15, 0.55, 1.15);
  scatter(cross(1.7, 1.25, 4), foliage('fern', time, 0.04, 0.14), 240, (x, z) => clear(x, z) && nearTree(x, z), 0.65, 1.25);
  // Glowing mushrooms: small cold lights that lead the eye into the dark.
  const cap = new THREE.LatheGeometry([[0.05, 0.13], [0.2, 0.11], [0.27, 0.1], [0.25, 0.17], [0.19, 0.26], [0.1, 0.31], [0, 0.32]].map(([a, b]) => new THREE.Vector2(a, b)), 12);
  const stem = new THREE.CylinderGeometry(0.035, 0.055, 0.2, 7).translate(0, 0.06, 0);
  const spots = [[0, 0.31, 0.03, 0.05], [0.13, 0.25, 0.08, 0.04], [-0.1, 0.27, 0.11, 0.035], [0.04, 0.24, -0.15, 0.045], [-0.16, 0.2, -0.05, 0.035]].map(([x, y, z, q]) => paintAll(new THREE.SphereGeometry(q!, 7, 5).scale(1, 0.6, 1).translate(x!, y!, z!), new THREE.Color(1.5, 1.7, 1.5)));
  const capShape = merge([part(cap, new THREE.Color(0.3, 0.95, 1), new THREE.Color(0.1, 0.24, 0.42)), ...spots]);
  const capMat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x0a4450, emissiveIntensity: 0.5 });
  const stemMat = new THREE.MeshLambertMaterial({ color: 0xb8c9b8, emissive: 0x2a6a70, emissiveIntensity: 0.6 });
  for (const [cx, cz] of [[-8.3, -2.2], [-12.4, -1.6], [3.4, -8.8], [12.8, -1.2], [-5.6, 9.4], [9.4, 6.4]] as const) {
    for (let i = 0; i < 6; i += 1) {
      const x = cx + between(s, -1.1, 1.1), z = cz + between(s, -0.8, 0.8), k = between(s, 0.45, 1.05);
      for (const [g, m] of [[capShape, capMat], [stem, stemMat]] as const) solid(g, m, x, heightAt(x, z), z).scale.setScalar(k);
    }
    groundGlow(cx, cz, 4.2, 0x0f555c);
  }
}

// ---- Camp: signs that somebody was here a minute ago --------------------------
const DARK = new THREE.Color(0.35, 0.34, 0.4), LIT = new THREE.Color(1.15, 1.08, 1);
function buildCamp(): void {
  const wood = painted('wood');
  const at = (x: number, z: number) => heightAt(x, z);
  const shade = (p: THREE.Vector3, n: THREE.Vector3) => DARK.clone().lerp(LIT, smooth(-0.6, 0.8, n.y + p.y * 0.1));
  const log = (a: THREE.Vector3, b: THREE.Vector3, w: number) => limb([a, a.clone().lerp(b, 0.5).add(V(0, 0.03, 0.04)), b], () => w, { sides: 9, ridge: 0.06, texture: 1.1, shade });
  const y = at(FIRE.x, FIRE.z);
  const sticks: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i += 1) { const a = i * 1.05; sticks.push(log(V(Math.cos(a) * 0.72, 0.08, Math.sin(a) * 0.72), V(Math.cos(a) * 0.06, 0.62, Math.sin(a) * 0.06), 0.095)); }
  solid(merge(sticks), bark, FIRE.x, y, FIRE.z);
  // Log seats.
  solid(merge([log(V(-1.1, 0.3, 0), V(1.1, 0.3, 0), 0.32)]), bark, FIRE.x - 0.4, at(FIRE.x, FIRE.z + 2.5), FIRE.z + 2.5, 0.14);
  solid(merge([log(V(-1, 0.28, 0), V(1, 0.28, 0), 0.3)]), bark, FIRE.x + 2.5, at(FIRE.x + 2.5, FIRE.z), FIRE.z - 0.2, 1.45);
  // Cooking pot pulled off the heat.
  const pot = new THREE.LatheGeometry([[0, 0], [0.26, 0.03], [0.4, 0.2], [0.42, 0.38], [0.34, 0.52], [0.4, 0.57], [0.33, 0.58], [0.3, 0.46], [0, 0.44]].map(([a, b]) => new THREE.Vector2(a, b)), 18);
  solid(pot, new THREE.MeshPhongMaterial({ color: 0x3b3f49, specular: 0x6f7f96, shininess: 22 }), FIRE.x + 1.15, y + 0.1, FIRE.z + 0.95);

  // Patched canvas lean-to.
  const tent = new THREE.Group();
  const cloth = new THREE.PlaneGeometry(3.9, 3.4, 26, 20);
  const cp = cloth.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < cp.count; i += 1) {
    const u = cp.getX(i) / 1.95, v = cp.getY(i) / 1.7 * 0.5 + 0.5; // v: 0 ground .. 1 ridge
    const sag = Math.sin((u * 0.5 + 0.5) * Math.PI) * 0.3 * v + Math.abs(Math.sin(u * 7)) * 0.07 * (1 - v);
    cp.setXYZ(i, cp.getX(i) * (1 + 0.12 * (1 - v)), v * 2.35 - sag, -(1 - v) * 2.2 + noise3(u * 2, v * 2, 1) * 0.12);
  }
  cloth.computeVertexNormals();
  paint(cloth, (p, n) => new THREE.Color(1.5, 0.62, 0.6).lerp(new THREE.Color(4.4, 2.3, 1.7), smooth(0, 2.4, p.y)).multiplyScalar(0.78 + 0.35 * Math.abs(n.z) + noise3(p.x * 3, p.y * 3, 2) * 0.16));
  const canvasMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, map: clothTexture() });
  const sheet = new THREE.Mesh(cloth, canvasMat);
  sheet.castShadow = sheet.receiveShadow = true;
  const frame = new THREE.Mesh(merge([log(V(-1.85, 0, 0.1), V(-1.72, 2.75, 0), 0.08), log(V(1.85, 0, 0.1), V(1.7, 2.7, 0), 0.08), log(V(-2.2, 2.38, 0), V(2.2, 2.36, 0), 0.075)]), bark);
  frame.castShadow = true;
  tent.add(sheet, frame);
  tent.position.set(-4.7, at(-4.7, -2.2), -2.2);
  tent.rotation.y = 1.95;
  scene.add(tent);
  const roll = part(new THREE.CapsuleGeometry(0.24, 1.3, 6, 12).rotateZ(1.57).scale(1, 0.8, 1), new THREE.Color(0.08, 0.07, 0.12), new THREE.Color(0.3, 0.13, 0.13));
  solid(roll, new THREE.MeshLambertMaterial({ vertexColors: true }), -4.5, at(-4.5, -2) + 0.2, -2.0, 1.95);

    // Crates, a barrel, a chopping stump.
  const crate = (w: number, h: number) => {
    const p: THREE.BufferGeometry[] = [part(new THREE.BoxGeometry(w, h, w), DARK, LIT)];
    for (const e of [-1, 1]) for (const f of [-1, 1]) p.push(part(new THREE.BoxGeometry(0.13, h * 1.05, 0.13).translate((e * w) / 2, 0, (f * w) / 2), DARK, LIT.clone().multiplyScalar(1.15)));
    for (const e of [-1, 1]) for (const v of [-1, 1]) {
      p.push(part(new THREE.BoxGeometry(w * 1.04, 0.12, 0.08).translate(0, v * h * 0.45, (e * w) / 2), DARK, LIT));
      p.push(part(new THREE.BoxGeometry(0.08, 0.12, w * 1.04).translate((e * w) / 2, v * h * 0.45, 0), DARK, LIT));
    }
    return merge(p);
  };
  solid(crate(0.95, 0.8), wood, -8.1, at(-8.1, 0.6) + 0.38, 0.6, 0.5);
  solid(crate(0.7, 0.6), wood, -7.9, at(-8.1, 0.6) + 1.06, 0.55, 0.95);
  const barrelShape = new THREE.LatheGeometry(Array.from({ length: 9 }, (_, i) => new THREE.Vector2(0.4 + Math.sin((i / 8) * Math.PI) * 0.12, (i / 8) * 1.05)), 18);
  const buv = barrelShape.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < buv.count; i += 1) buv.setXY(i, buv.getX(i) * 2, buv.getY(i) * 0.7);
  const lid = new THREE.CircleGeometry(0.4, 18).rotateX(-1.57).translate(0, 1.0, 0);
  solid(merge([part(barrelShape, DARK, LIT), part(lid, LIT, LIT)]), wood, -6.95, at(-6.95, 1.15) - 0.02, 1.15);
  const iron = new THREE.MeshPhongMaterial({ color: 0x3f4650, specular: 0x7f8fa6, shininess: 24 });
  for (const h of [0.2, 0.82]) solid(new THREE.TorusGeometry(0.47, 0.032, 6, 24).rotateX(1.57), iron, -6.95, at(-6.95, 1.15) + h, 1.15);
  solid(limb([V(0, -0.2, 0), V(0.02, 0.2, 0), V(0, 0.55, 0)], (t) => 0.5 - t * 0.1 + Math.exp(-t * 8) * 0.25, { sides: 14, texture: 1.2, shade }), bark, 2.9, at(2.9, 5.1), 5.1);
  solid(part(new THREE.CircleGeometry(0.42, 18).rotateX(-1.57), new THREE.Color(1.3, 1.1, 0.85), new THREE.Color(1.3, 1.1, 0.85)), wood, 2.9, at(2.9, 5.1) + 0.56, 5.1);
  // Axe left in the stump.
  const axe = new THREE.Group();
  const haft = new THREE.Mesh(merge([log(V(0, 0, 0), V(0.75, 0.75, 0), 0.045)]), bark);
  const bladeShape = new THREE.Shape([new THREE.Vector2(-0.06, 0.14), new THREE.Vector2(0.06, 0.12), new THREE.Vector2(0.14, -0.3), new THREE.Vector2(-0.2, -0.26)]);
  const blade = new THREE.Mesh(new THREE.ExtrudeGeometry(bladeShape, { depth: 0.07, bevelSize: 0.015, bevelThickness: 0.015 }), iron);
  haft.castShadow = blade.castShadow = true;
  axe.add(haft, blade);
  axe.position.set(2.85, at(2.9, 5.1) + 0.72, 5.1);
  axe.rotation.y = 0.7;
  scene.add(axe);

  // Lantern on a crooked post where the path leaves for the ruin.
  const lx = 4.1, lz = 0.4, ly = at(lx, lz);
  solid(merge([limb([V(0, -0.3, 0), V(0.1, 1.1, 0.05), V(-0.08, 2.2, 0), V(0.12, 3, 0)], (t) => 0.13 * (1 - t * 0.4), { sides: 8, texture: 1, shade }), limb([V(0.05, 2.7, 0), V(-0.4, 2.98, 0), V(-0.82, 2.82, 0)], (t) => 0.075 * (1 - t * 0.4), { sides: 6, texture: 1, shade })]), bark, lx, ly, lz);
  const pane = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 1.75, 0.5) });
  const lamp = solid(new THREE.CylinderGeometry(0.13, 0.16, 0.32, 6), pane, lx - 0.82, ly + 2.35, lz);
  lamp.castShadow = false;
  solid(new THREE.ConeGeometry(0.25, 0.2, 6), iron, lx - 0.82, ly + 2.6, lz).castShadow = false;
  solid(new THREE.CylinderGeometry(0.2, 0.17, 0.07, 6), iron, lx - 0.82, ly + 2.17, lz).castShadow = false;
  const glow = new THREE.PointLight(0xffb765, 8, 8, 1.4);
  glow.position.set(lx - 0.82, ly + 2.3, lz + 0.1);
  scene.add(glow);
  flickers.push({ light: glow, base: 8, speed: 5 });
}
function clothTexture(): THREE.Texture {
  const t = texture('dirt');
  t.repeat.set(1.4, 1.2);
  return t;
}

// ---- Light, fire, air ------------------------------------------------------------
const flickers: { light: THREE.PointLight; base: number; speed: number }[] = [];
const embers: THREE.Points[] = [];
function buildLight(): void {
  scene.add(new THREE.HemisphereLight(0x86b4d6, 0x34504a, 2.3));
  const moon = new THREE.DirectionalLight(0xb4d2ff, 4.2);
  moon.position.set(-15, 27, -17);
  moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  Object.assign(moon.shadow.camera, { left: -26, right: 26, top: 24, bottom: -24, near: 1, far: 80 });
  moon.shadow.bias = -0.0006;
  moon.shadow.normalBias = 0.05;
  scene.add(moon);
  const y = heightAt(FIRE.x, FIRE.z);
  const fire = new THREE.PointLight(0xff9d52, 46, 16, 1.6);
  fire.position.set(FIRE.x, y + 1.35, FIRE.z + 0.1);
  fire.castShadow = true;
  fire.shadow.mapSize.set(512, 512);
  fire.shadow.bias = -0.004;
  fire.shadow.normalBias = 0.06;
  fire.shadow.camera.near = 0.75;
  scene.add(fire);
  flickers.push({ light: fire, base: 46, speed: 8 });
  halo(FIRE.x, y + 1.1, FIRE.z, 7, 0xff8a3a, 0.3);
  halo(3.28, heightAt(4.1, 0.4) + 2.35, 0.4, 2.6, 0xffb050, 0.6);
  const f = flame(time, 2.1, 2.7);
  f.position.set(FIRE.x, y + 1.3, FIRE.z);
  f.renderOrder = 5;
  scene.add(f);
  const smokeCloud = mist(time, 2.6, 6, 0x6d7f8c, 0.3, 0.3);
  smokeCloud.position.set(FIRE.x + 0.2, y + 5, FIRE.z);
  smokeCloud.renderOrder = 6;
  scene.add(smokeCloud);
  for (const [x, z, w] of [[-13, -9, 13], [2, -13, 15], [13, -8, 12], [14, 6, 11], [-14, 8, 11]] as const) {
    const m = mist(time, w, w * 0.42, 0x5f8fa6, 0.36);
    m.position.set(x, heightAt(x, z) + 1.1, z);
    m.renderOrder = 4;
    scene.add(m);
  }
  const make = (n: number, colour: number, size: number, spread: () => [number, number, number]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(Array.from({ length: n }, spread).flat(), 3));
    const p = new THREE.Points(g, new THREE.PointsMaterial({ map: soft, color: colour, size, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    scene.add(p);
    return p;
  };
  embers.push(make(34, 0xffa04a, 0.16, () => [FIRE.x + between(r, -0.5, 0.5), y + between(r, 0.6, 5), FIRE.z + between(r, -0.4, 0.4)]));
  make(60, 0x8de8d8, 0.2, () => { const x = between(r, -17, 17), z = between(r, -13, 9); return [x, heightAt(x, z) + between(r, 0.4, 2.6), z]; });
}

buildForest();
const floor = buildGround();
buildRuin();
buildRocks();
buildPlants();
buildCamp();
buildLight();
bakeScenery(scene);

// ---- The Alchemist ---------------------------------------------------------------------
const cross = (x: number, z: number): [number, number] => [RUIN.x + Math.cos(-0.42) * x + Math.sin(-0.42) * z, RUIN.z - Math.sin(-0.42) * x + Math.cos(-0.42) * z];
const blockers: Blocker[] = [
  ...trunks.map((t) => ({ x: t.x, z: t.z, r: 0.95 * t.s })),
  { x: FIRE.x, z: FIRE.z, r: 1.15, low: true }, { x: -4.9, z: -2.1, r: 1.5 }, { x: -8, z: 0.6, r: 0.8 }, { x: -6.95, z: 1.15, r: 0.5 },
  { x: 2.9, z: 5.1, r: 0.55 }, { x: 4.1, z: 0.4, r: 0.2 }, { x: -7.2, z: 2, r: 0.5 }, { x: FIRE.x + 1.15, z: FIRE.z + 0.95, r: 0.4 },
  ...[-0.8, 0, 0.8].map((d) => ({ x: FIRE.x - 0.4 + d, z: FIRE.z + 2.5 - d * 0.14, r: 0.36 })), ...[-0.7, 0, 0.7].map((d) => ({ x: FIRE.x + 2.5, z: FIRE.z - 0.2 + d, r: 0.36 })),
  ...([[-6.6, -8.4, 1.7], [-5, -9.2, 1], [11.6, 1.6, 1.8], [10.4, 3.2, 1], [12.6, 3.6, 1.2], [-13, 4.6, 1.5], [-11.8, 5.9, 0.85], [4.4, 7.4, 0.9], [5.5, 8, 0.6]] as const).map(([x, z, r0]) => ({ x, z, r: r0 })),
  ...([[-2, 0, 0.8], [2, 0, 0.8], [-3.8, 0.1, 0.6], [-4.8, 0.45, 0.6], [-5.9, 0.85, 0.6], [-7, 1.2, 0.6], [-8.1, 1.6, 0.6], [3.8, 0.2, 0.6], [4.7, 0.8, 0.6], [5.6, 1.5, 0.6], [6.5, 2.1, 0.6], [0.7, 1.9, 0.55], [1.8, 2.7, 0.5], [-0.5, 3.1, 0.45], [3, 3.2, 0.5]] as const).map(([x, z, r0]) => { const [wx, wz] = cross(x, z); return { x: wx, z: wz, r: r0 }; }),
];
const START = V(1.5, 0, 3.6);
const hero = createWalkabout(scene, heightAt, blockers, START, soft);
/** Foraging plants: ember-red for bursts, pale green for healing. */
const herbMat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x222222 });
const herbShapes = new Map<string, THREE.BufferGeometry>(), herbGlow = new Map<string, THREE.MeshBasicMaterial>();
const HERB_LIGHT: Record<HerbKind, number> = { ember: 0x7a3310, moss: 0x124a34, bog: 0x122f74, root: 0x5a1a12 };
function herb(kind: HerbKind): THREE.Object3D {
  if (!herbShapes.has(kind)) {
    const parts: THREE.BufferGeometry[] = [], leaf = new THREE.Color(0.1, 0.3, 0.2), tip = new THREE.Color(0.45, 0.8, 0.4), C = (r: number, g: number, b: number) => new THREE.Color(r, g, b);
    const stalk = (x: number, y: number, z: number) => parts.push(part(new THREE.CylinderGeometry(0.025, 0.035, y, 5).translate(x * 0.8, y / 2, z * 0.8), leaf, tip));
    if (kind !== 'root') for (let i = 0; i < 6; i += 1) parts.push(part(new THREE.ConeGeometry(0.1, 0.62, 5).scale(1, 1, 0.35).translate(0, 0.3, 0).rotateX(0.95).rotateY(i * 1.05), leaf, tip));
    if (kind === 'ember') for (const [x, y, z, q] of [[0, 0.78, 0, 0.2], [0.2, 0.56, 0.1, 0.14], [-0.17, 0.6, 0.08, 0.13]] as const) {
      stalk(x, y, z);
      for (let k = 0; k < 5; k += 1) parts.push(part(new THREE.ConeGeometry(q * 0.45, q * 2, 5).translate(0, q, 0).rotateX(0.55).rotateY(k * 1.257).translate(x, y - q * 0.4, z), C(1.6, 0.25, 0.05), C(3, 1.5, 0.3)));
    }
    if (kind === 'moss') for (const [x, y, z, q] of [[0, 0.5, 0, 0.22], [0.24, 0.32, 0.06, 0.15], [-0.2, 0.34, 0.1, 0.16], [0.03, 0.3, 0.24, 0.13]] as const) {
      stalk(x, y, z);
      parts.push(part(new THREE.SphereGeometry(q, 9, 7).translate(x, y, z), C(0.1, 0.5, 0.32), C(0.75, 1.7, 1.15)));
    }
    // Hanging bells.
    if (kind === 'bog') for (const [x, y, z, q] of [[0, 0.95, 0, 0.21], [0.26, 0.7, 0.08, 0.16], [-0.24, 0.62, 0.1, 0.15]] as const) {
      stalk(x, y, z);
      parts.push(part(new THREE.CylinderGeometry(q * 0.35, q, q * 1.7, 7).translate(x, y - q * 0.5, z), C(0.5, 1.1, 3), C(0.12, 0.25, 1)));
      parts.push(part(new THREE.SphereGeometry(q * 0.4, 6, 5).translate(x, y - q * 1.35, z), C(1.5, 2, 3), C(2, 2.6, 3)));
    }
    // A gnarled red-leaved root, half out of the ground.
    if (kind === 'root') {
      for (let k = 0; k < 5; k += 1) parts.push(part(new THREE.ConeGeometry(0.12, 0.62, 6).translate(0, -0.31, 0).rotateX(-1.0).rotateY(k * 1.257 + 0.3).translate(0, 0.42, 0), C(0.5, 0.2, 0.1), C(1.5, 0.75, 0.4)));
      parts.push(part(new THREE.SphereGeometry(0.2, 8, 6).scale(1, 1.25, 1).translate(0, 0.42, 0), C(0.5, 0.22, 0.12), C(1.7, 0.9, 0.5)));
      for (let k = 0; k < 6; k += 1) parts.push(part(new THREE.ConeGeometry(0.12, 0.5, 5).scale(1, 1, 0.3).translate(0, 0.25, 0).rotateX(0.75).rotateY(k * 1.05).translate(0, 0.58, 0), C(0.8, 0.06, 0.06), C(2.4, 0.35, 0.25)));
    }
    herbShapes.set(kind, merge(parts));
    herbGlow.set(kind, new THREE.MeshBasicMaterial({ map: soft, color: HERB_LIGHT[kind], transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  }
  const g = new THREE.Group();
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4).rotateX(-Math.PI / 2).translate(0, 0.12, 0), herbGlow.get(kind)!);
  g.add(new THREE.Mesh(herbShapes.get(kind)!, herbMat), glow);
  return g;
}
/** A lumpy puff with soft edges, for smoke. */
const haze = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const pen = c.getContext('2d')!;
  for (let i = 0; i < 16; i += 1) {
    const a = i * 2.4, q = Math.sqrt(i / 16) * 36, x = 64 + Math.cos(a) * q, y = 64 + Math.sin(a) * q, w = 16 + ((i * 7) % 11), light = 190 + ((i * 37) % 60), g = pen.createRadialGradient(x, y, 0, x, y, w);
    g.addColorStop(0, `rgba(${light},${light},${light},0.6)`);
    g.addColorStop(1, `rgba(${light},${light},${light},0)`);
    pen.fillStyle = g;
    pen.fillRect(0, 0, 128, 128);
  }
  return new THREE.CanvasTexture(c);
})();
const ambush = createAmbush(scene, hero, trunks, soft, haze, herb);
const mixer = createMixer(document.querySelector<HTMLElement>('#mix')!, ambush);

// ---- Camera: the RTS angle the game already uses, closer in -------------------------
const camera = new THREE.PerspectiveCamera(36, 1, 1, 140);
const view = { distance: 20, yaw: 0, tilt: (56 * Math.PI) / 180, focus: V(0, 0.8, -0.6) };
function aim(): void {
  const flat = Math.cos(view.tilt) * view.distance;
  camera.position.set(view.focus.x + Math.sin(view.yaw) * flat, view.focus.y + Math.sin(view.tilt) * view.distance, view.focus.z + Math.cos(view.yaw) * flat);
  camera.lookAt(view.focus);
}
// Render at up to about 1.8 million pixels, and drop further if the machine struggles.
let quality = 1;
function resize(): void {
  const cap = Math.sqrt(1.8e6 / (innerWidth * innerHeight));
  renderer.setPixelRatio(Math.min(devicePixelRatio, cap) * quality);
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', () => { resize(); renderer.render(scene, camera); });
resize();
canvas.addEventListener('wheel', (e) => { e.preventDefault(); view.distance = THREE.MathUtils.clamp(view.distance * (1 + e.deltaY * 0.001), 7, 34); }, { passive: false });
/** The ground under the pointer. */
const ray = new THREE.Raycaster();
function groundAt(e: { clientX: number; clientY: number }): THREE.Vector3 | null {
  ray.setFromCamera(new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2), camera);
  const p = ray.ray.origin.clone();
  for (let i = 0; i < 900; i += 1) {
    p.addScaledVector(ray.ray.direction, 0.07);
    if (p.y <= heightAt(p.x, p.z)) return Math.abs(p.x) < 20 && Math.abs(p.z) < 20 ? p : null;
  }
  return null;
}
// Keys move, the mouse aims. The camera keeps one angle, as in Warcraft 3.
const pointer = { clientX: innerWidth / 2, clientY: innerHeight / 2 };
const held = new Set<string>();
const dead = () => ambush.state.mood === 'dead' && ambush.state.hurt <= 0;
function restart(): void { ambush.restart(START); held.clear(); ambush.input.fire = false; }
const lock = createLock(canvas, pointer, {
  play: () => { wakeSound(); last = performance.now(); },
  pause: () => { held.clear(); ambush.input.fire = false; hero.steer.set(0, 0); },
});
/** Some controller tools also move the mouse and press keys. While the controller is in use, those are ignored. */
let padAt = -1e9;
const padBusy = () => performance.now() - padAt < 700;
canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (padBusy() || lock.paused) return;
  wakeSound();
  if (lock.press(e.button === 0)) return;
  if (!lock.locked) { try { canvas.setPointerCapture(e.pointerId); } catch { /* the mouse is just being captured */ } pointer.clientX = e.clientX; pointer.clientY = e.clientY; }
  if (ambush.state.mixing) { if (e.button === 0) ambush.toggleMix(false); return; }
  const at = groundAt(pointer), herb = ambush.state.picking;
  // A click on the herb beside her picks it; anywhere else throws.
  if (e.button === 0) { if (herb && at && ambush.canGather() && Math.hypot(at.x - herb.x, at.z - herb.z) < 1.7) ambush.gather(); else ambush.input.fire = true; }
  if (e.button === 2) ambush.use('blast');
});
// Pressing the second button while the first is down arrives as a move, not a press.
canvas.addEventListener('pointermove', (e) => {
  if (padBusy() || lock.paused || (lock.locked && e.button > 0 && lock.press(false))) return;
  if (e.button === 2 && e.buttons & 2) ambush.use('blast');
  if (e.button === 0 && !ambush.state.mixing) ambush.input.fire = (e.buttons & 1) === 1;
});
// Stirring: how far the mouse, or a stick, has turned round the glass since the last step.
let turned = 0, bearing: number | null = null;
const wrapAngle = (a: number) => THREE.MathUtils.euclideanModulo(a + Math.PI, Math.PI * 2) - Math.PI;
function turnTo(x: number, y: number, least: number): void {
  if (Math.hypot(x, y) < least) { bearing = null; return; }
  const a = Math.atan2(y, x);
  if (bearing !== null) turned += wrapAngle(a - bearing);
  bearing = a;
}
function stir(dt: number): void {
  const live = ambush.state.brewing !== null;
  ambush.input.stir += ((live ? turned / Math.max(dt, 0.001) : 0) - ambush.input.stir) * (1 - Math.exp(-14 * dt));
  turned = 0;
  if (!live) bearing = null;
}
addEventListener('mousemove', () => { if (ambush.state.brewing && device === 'keys' && !lock.paused) { const c = mixer.centre(); turnTo(pointer.clientX - c.x, pointer.clientY - c.y, 14); } });
addEventListener('mousemove', (e) => { if (!padBusy() && Math.hypot(e.movementX, e.movementY) > 3) { useDevice('keys'); mixer.mouse(); } });
addEventListener('pointerdown', () => { if (!padBusy()) useDevice('keys'); });
addEventListener('pointerup', (e) => { if (e.button === 0) ambush.input.fire = false; });
addEventListener('pointercancel', () => { ambush.input.fire = false; });
addEventListener('keydown', (e) => {
  const k = e.code;
  if (lock.paused || (padBusy() && k !== 'Escape')) return;
  useDevice('keys');
  wakeSound();
  if (!e.repeat) {
    if ((k === 'Escape' && !ambush.state.mixing) || k === 'KeyP') { lock.pause(); return; }
    if (dead()) { if (k === 'KeyR' || k === 'Space') restart(); return; }
    if (k === 'Tab') ambush.toggleMix();
    if (ambush.state.brewing) { const beat = ['KeyW', 'KeyA', 'KeyS', 'KeyD'].indexOf(k); if (beat >= 0) ambush.strike(beat); if (k === 'Escape') ambush.toggleMix(false); return; }
    if (ambush.state.mixing) {
      const way = { KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] }[k];
      if (way) mixer.move(way[0]!, way[1]!);
      if (k === 'Enter' || k === 'KeyE') mixer.select();
      if (k === 'Space') mixer.brew();
      if (k === 'Escape') ambush.toggleMix(false);
      if (/^Digit[1-4]$/.test(k)) mixer.herb(Number(k.slice(-1)) - 1);
      if (k === 'KeyM') toggleMute();
      return;
    }
    if (k === 'Space') ambush.pressDodge();
    if (k === 'KeyF') ambush.use('body');
    if (k === 'KeyQ') ambush.use('escape');
    if (k === 'KeyE') ambush.gather();
    if (k === 'KeyM') toggleMute();
    if (/^(Digit|Numpad)[123]$/.test(k)) ambush.choose(Number(k.slice(-1)) - 1);
  }
  held.add(k);
});
addEventListener('keyup', (e) => { held.delete(e.code); });
addEventListener('blur', () => { held.clear(); ambush.input.fire = false; });
const on = (...keys: string[]) => Number(keys.some((k) => held.has(k)));

// ---- Controller ------------------------------------------------------------------------------
const pad = createPad();
let device: 'keys' | 'pad' = 'keys', chosen = 0, tilted = 0, felt = 0, told = false, leaning = '';
interface Labels { slots: Record<Slot, string>; dodge: string; pick: string; mix: string; brew: string; again: string; keys: string[]; beats: string[]; stir: string }
const LABELS: Record<'keys' | 'xbox' | 'playstation', Labels> = {
  keys: { slots: { attack: 'LMB', blast: 'RMB', escape: 'Q', body: 'F' }, dodge: 'Space', pick: 'LMB', mix: 'Tab', brew: 'Space', again: 'R', keys: ['WASD: move · Shift: sneak', 'Mouse: aim · Space: dodge', 'Click a herb: gather', 'Tab: mix · Esc: pause · M: mute'], beats: ['W', 'A', 'S', 'D'], stir: 'Mouse' },
  xbox: { slots: { attack: 'RT', blast: 'RB', escape: 'LB', body: 'Y' }, dodge: 'A', pick: 'A', mix: 'X', brew: 'X', again: 'A', keys: ['Left stick: move · LT: sneak', 'Right stick: aim · A: dodge', 'A by a herb: gather', 'X: mix · B: close · Menu: pause'], beats: ['A', 'B', 'X', 'Y'], stir: 'Stick' },
  playstation: { slots: { attack: 'R2', blast: 'R1', escape: 'L1', body: '△' }, dodge: '✕', pick: '✕', mix: '□', brew: '□', again: '✕', keys: ['Left stick: move · L2: sneak', 'Right stick: aim · ✕: dodge', '✕ by a herb: gather', '□: mix · ○: close · Options: pause'], beats: ['✕', '○', '□', '△'], stir: 'Stick' },
};
let labels = LABELS.keys;
/** On-screen prompts follow whatever was touched last. */
function useDevice(next: 'keys' | 'pad'): void {
  if (device === next) return;
  device = next;
  showLabels();
  ambush.input.fire = false;
  held.clear();
}
function showLabels(): void {
  document.body.dataset.device = device;
  const l = labels = device === 'pad' ? LABELS[pad.style] : LABELS.keys, set = (q: string, v: string) => { document.querySelector(q)!.textContent = v; };
  for (const n of SLOTS) set(`#${n} b`, l.slots[n]);
  set('#dodge b', l.dodge);
  set('#mixBtn b', l.mix);
  set('#pick b', l.pick);
  set('#over span', `${l.again}: rise again`);
  for (const q of ['#keys', '#gateKeys']) document.querySelector(q)!.replaceChildren(...l.keys.flatMap((t) => [document.createTextNode(t), document.createElement('br')]));
  set('#playFull b', device === 'pad' ? l.dodge : '');
}
showLabels();
/** Stick aim: the direction is hers, the distance snaps to an enemy roughly in line. */
const stickAim = V(0, 0, 1);
function aimPad(p: PadState, turnX: (x: number, y: number) => number, turnZ: (x: number, y: number) => number): void {
  const h = hero.position, pull = Math.hypot(p.aim.x, p.aim.y);
  const foes = ambush.foes.filter((f) => f.live && f.act !== 'dead').map((f) => ({ f, d: Math.hypot(f.x - h.x, f.z - h.z) })).filter((o) => o.d < RULES.burst.range + 0.5);
  let far = 5;
  if (pull > 0.15) {
    stickAim.set(turnX(p.aim.x, p.aim.y), 0, turnZ(p.aim.x, p.aim.y)).normalize();
    far = 2.5 + pull * 6;
    let best = 0.93; // about 21 degrees either side
    for (const { f, d } of foes) {
      const inLine = ((f.x - h.x) * stickAim.x + (f.z - h.z) * stickAim.z) / (d || 1);
      if (inLine > best) { best = inLine; far = d; }
    }
  } else if (foes.length && ambush.state.mood === 'hunted') {
    // Hands off the stick: point at the thick of them, so a burst is never wasted.
    let most = -1, pickX = 0, pickZ = 0;
    for (const { f, d } of foes) {
      const n = foes.filter((o) => Math.hypot(o.f.x - f.x, o.f.z - f.z) < RULES.burst.radius).length - d * 0.12;
      if (n > most) { most = n; pickX = f.x; pickZ = f.z; }
    }
    hero.aim.set(pickX, 0, pickZ);
    return;
  } else if (hero.steer.lengthSq() > 0.02) stickAim.set(hero.steer.x, 0, hero.steer.y).normalize();
  hero.aim.set(h.x + stickAim.x * far, 0, h.z + stickAim.z * far);
}
/** Returns true when the controller is in charge this frame. */
function readPad(): boolean {
  const p = pad.read();
  if (pad.blocked && !told) { told = true; document.querySelector('#keys')!.append('Controller: blocked in this window'); }
  if (!p) { if (device === 'pad') useDevice('keys'); return false; }
  if (p.active) { padAt = performance.now(); useDevice('pad'); wakeSound(); }
  if (device !== 'pad') return false;
  if (p.pressed(BUTTON.start) && !dead()) { lock.pause(); return true; }
  if (dead()) { if (p.pressed(BUTTON.a) || p.pressed(BUTTON.start)) restart(); hero.steer.set(0, 0); return true; }
  const c = Math.cos(view.yaw), n = Math.sin(view.yaw), X = (x: number, y: number) => x * c + y * n, Z = (x: number, y: number) => -x * n + y * c;
  const offers = ambush.state.offers.length;
  if (ambush.state.mixing) {
    hero.steer.set(0, 0);
    ambush.input.fire = false;
    if (ambush.state.brewing) {
      // Either stick stirs; whichever is pushed further.
      const s = Math.hypot(p.aim.x, p.aim.y) > Math.hypot(p.move.x, p.move.y) ? p.aim : p.move;
      turnTo(s.x, s.y, 0.4);
      [BUTTON.a, BUTTON.b, BUTTON.x, BUTTON.y].forEach((b, i) => { if (p.pressed(b)) ambush.strike(i); });
      if (p.pressed(BUTTON.select)) ambush.toggleMix(false);
      leaning = 'open';
      return true;
    }
    const x = Math.abs(p.move.x) > 0.55 ? Math.sign(p.move.x) : 0, y = Math.abs(p.move.y) > 0.55 ? Math.sign(p.move.y) : 0, now = `${x},${y}`;
    if ((x || y) && now !== leaning) mixer.move(x, x ? 0 : y);
    leaning = now;
    if (p.pressed(BUTTON.a)) mixer.select();
    if (p.pressed(BUTTON.x)) mixer.brew();
    if (p.pressed(BUTTON.b)) ambush.toggleMix(false);
    return true;
  }
  leaning = 'open';
  hero.steer.set(X(p.move.x, p.move.y), Z(p.move.x, p.move.y));
  hero.control.sneaking = p.held(BUTTON.lt);
  ambush.input.fire = p.held(BUTTON.rt);
  if (p.pressed(BUTTON.rb)) ambush.use('blast');
  if (p.pressed(BUTTON.lb)) ambush.use('escape');
  if (p.pressed(BUTTON.y)) ambush.use('body');
  if (p.pressed(BUTTON.x)) ambush.toggleMix(true);
  if (offers) { // choosing a talent: d-pad or right stick to move, A to take
    const lean = p.held(BUTTON.right) || p.aim.x > 0.6 ? 1 : p.held(BUTTON.left) || p.aim.x < -0.6 ? -1 : 0;
    if (lean && lean !== tilted) chosen = (chosen + lean + offers) % offers;
    tilted = lean;
    chosen = Math.min(chosen, offers - 1);
    if (p.held(BUTTON.left) || p.held(BUTTON.right)) hero.steer.set(0, 0);
    if (p.pressed(BUTTON.a)) { ambush.choose(chosen); chosen = 0; }
  } else if (p.pressed(BUTTON.a)) { if (ambush.canGather()) ambush.gather(); else ambush.pressDodge(); }
  aimPad(p, X, Z);
  return true;
}
/** On the start and pause screens, A or Start plays on. */
function waitForPad(): void {
  const p = pad.read();
  if (!p || !p.active) return;
  padAt = performance.now();
  useDevice('pad');
  if (p.pressed(BUTTON.a) || p.pressed(BUTTON.start)) lock.resume();
}
function steer(): void {
  if (readPad()) return;
  if (ambush.state.mixing) { hero.steer.set(0, 0); return; }
  const x = on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft'), z = on('KeyS', 'ArrowDown') - on('KeyW', 'ArrowUp');
  const l = Math.hypot(x, z) || 1, c = Math.cos(view.yaw), n = Math.sin(view.yaw);
  hero.steer.set((x * c + z * n) / l, (-x * n + z * c) / l);
  hero.control.sneaking = on('ShiftLeft', 'ShiftRight') === 1;
  const p = groundAt(pointer);
  if (p) hero.aim.copy(p);
}

// ---- HUD ---------------------------------------------------------------------------------
const el = (id: string) => document.getElementById(id)!;
const hud = { eye: el('eye'), hp: el('hp'), hpText: el('hpText'), foes: el('foes'), mix: el('mixBtn'), dodge: el('dodge'), hurt: el('hurt'), over: el('over'), edge: el('edge'), xp: el('xp'), level: el('level'), pick: el('pick'), cards: el('cards') };
let shown: Mood | null = null, offered = '';
const texts = new Map<HTMLElement, string>();
/** Only touch the page when a value really changes. */
const put = (e: HTMLElement, v: string) => { if (texts.get(e) !== v) { texts.set(e, v); e.textContent = v; } };
const edge = new THREE.Vector3();
/** Points to a Scout who is noticing her from outside the picture. */
function drawEdge(): void {
  const f = ambush.scout, watched = f.live && (ambush.state.mood === 'noticed' || (f.aware > 0.12 && ambush.state.mood === 'calm') || f.act === 'horn');
  edge.set(f.x, 1.2, f.z).project(camera);
  const outside = Math.abs(edge.x) > 0.96 || Math.abs(edge.y) > 0.94;
  hud.edge.style.display = watched && outside ? 'block' : 'none';
  if (!watched || !outside) return;
  const k = 1 / Math.max(Math.abs(edge.x) / 0.92, Math.abs(edge.y) / 0.84), x = edge.x * k, y = edge.y * k;
  hud.edge.style.transform = `translate(${((x + 1) / 2) * innerWidth}px, ${((1 - y) / 2) * innerHeight}px) rotate(${Math.atan2(-y * innerHeight, x * innerWidth)}rad)`;
  hud.edge.style.color = f.act === 'horn' ? '#ff4a2c' : '#ffd84a';
}
function drawCards(): void {
  const offers = ambush.state.offers, key = offers.map((t) => t.id).join();
  if (key === offered) return;
  offered = key;
  hud.cards.replaceChildren(...offers.map((t, i) => {
    const b = document.createElement('button'), icon = document.createElement('img'), name = document.createElement('strong'), text = document.createElement('span'), k = document.createElement('b');
    icon.src = `${import.meta.env.BASE_URL}art/${t.icon}`;
    icon.alt = '';
    name.textContent = t.name;
    text.textContent = t.text;
    k.textContent = String(i + 1);
    b.append(k, icon, name, text);
    b.addEventListener('click', () => ambush.choose(i));
    return b;
  }));
}
const pickKey = document.querySelector<HTMLElement>('#pick b')!;
const slotViews = SLOTS.map((n) => ({ n, box: el(n), icon: el(n).querySelector('span')!, count: el(n).querySelector('i')!, shown: '' }));
hud.mix.querySelector('span')!.innerHTML = MORTAR_ICON;
const spot = new THREE.Vector3();
let drawn = 0;
function drawHud(): void {
  drawEdge();
  drawCards();
  const s = ambush.state, before = s.level > 1 ? RULES.levels[s.level - 2]! : 0, next = RULES.levels[s.level - 1] ?? s.xp;
  if (s.mood !== shown) { shown = s.mood; document.body.dataset.mood = s.mood; }
  hud.hp.style.transform = `scaleX(${s.hp / s.maxHp})`;
  put(hud.hpText, `${Math.ceil(s.hp)} / ${s.maxHp}`);
  hud.xp.style.transform = `scaleX(${Math.min(1, (s.xp - before) / Math.max(1, next - before))})`;
  put(hud.level, String(s.level));
  put(hud.foes, s.mood === 'hunted' || s.mood === 'searching' ? String(s.hunters) : '');
  hud.eye.style.setProperty('--open', String(s.mood === 'calm' || s.mood === 'noticed' ? 0.12 + s.attention * 0.88 : s.mood === 'dead' ? 0 : s.hidden > 0 ? 0.12 : 1));
  for (const v of slotViews) {
    const id = s.slots[v.n];
    if (v.shown !== id) { v.shown = id; v.icon.innerHTML = potionIcon(POTIONS[id]); v.box.title = `${POTIONS[id].name}: ${POTIONS[id].text}`; }
    put(v.count, String(s.bag[id]));
    v.box.classList.toggle('empty', s.bag[id] < 1);
    v.box.classList.toggle('nudge', s.hint > 0 && s.nudge === v.n);
    const lasting = id === 'smoke' ? s.hidden / RULES.smoke.hides : id === 'quick' ? s.quick / RULES.quick.lasts : id === 'strong' ? s.strong / RULES.strong.lasts : 0;
    v.box.classList.toggle('live', lasting > 0);
    v.box.style.setProperty('--wait', String(lasting));
  }
  const herbs = HERB_KINDS.reduce((n, h) => n + s.herbs[h], 0), quiet = s.mood === 'calm' || s.mood === 'noticed';
  put(hud.mix.querySelector('i')!, herbs ? String(herbs) : '');
  hud.mix.classList.toggle('ready', herbs >= 2 && quiet);
  hud.mix.classList.toggle('shut', !quiet);
  document.body.dataset.flood = s.flood && s.mood === 'hunted' ? '1' : '0';
  document.body.dataset.mixing = s.mixing ? '1' : '0';
  mixer.draw(drawn, labels.slots, labels.brew, { keys: labels.beats, stir: labels.stir, reduced: calm });
  hud.dodge.style.setProperty('--wait', String(s.dodge / (RULES.dodge.cooldown * s.mods.dodge)));
  hud.hurt.style.opacity = String(Math.max(s.hurt * 0.75, s.hp < 45 && s.mood !== 'dead' ? 0.35 + 0.15 * Math.sin(time.value * 6) : 0));
  if (device === 'pad') [...hud.cards.children].forEach((card, i) => card.classList.toggle('chosen', i === chosen));
  hud.pick.style.display = s.picking && s.mood !== 'dead' && !s.mixing && (ambush.canGather() || device === 'keys') ? 'grid' : 'none';
  if (s.picking) {
    put(pickKey, ambush.canGather() ? labels.pick : 'E');
    spot.set(s.picking.x, heightAt(s.picking.x, s.picking.z) + 1.5, s.picking.z).project(camera);
    hud.pick.style.transform = `translate(${((spot.x + 1) / 2) * innerWidth}px, ${((1 - spot.y) / 2) * innerHeight}px)`;
    hud.pick.style.setProperty('--done', String(s.picking.u));
  }
}
for (const n of ['blast', 'escape', 'body'] as const) el(n).addEventListener('click', () => ambush.use(n));
hud.mix.addEventListener('click', () => ambush.toggleMix());
hud.dodge.addEventListener('click', () => ambush.pressDodge());
hud.over.addEventListener('click', () => { if (dead()) restart(); });

const params = new URLSearchParams(location.search);
if (params.has('d')) view.distance = Number(params.get('d'));
if (params.has('x')) view.focus.set(Number(params.get('x')), 0.8, Number(params.get('z') ?? 0));
const still = params.has('x');
if (params.has('yaw')) hero.facing = Number(params.get('yaw'));
const label = document.querySelector('#fps')!;
// Name the graphics chip, so a slow result can be explained.
const info = renderer.getContext().getExtension('WEBGL_debug_renderer_info');
const raw = String(renderer.getContext().getParameter(info ? info.UNMASKED_RENDERER_WEBGL : renderer.getContext().RENDERER));
const chip = /swiftshader|llvmpipe|basic render|software/i.test(raw) ? 'NO GRAPHICS ACCELERATION' : raw.replace(/^ANGLE \((?:[^,]*, )?/, '').replace(/ ?(\(0x|Direct3D|OpenGL|, ).*$/, '').replace(/\)$/, '');
let slow = 0;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
let frames = 0, since = performance.now(), last = since;
const ahead = V(0, 0, 0);
function tick(dt: number, driven = false): void {
  if (!driven) { steer(); stir(dt); }
  // Hit-stop: the world holds its breath, but presses are still heard.
  const s = ambush.state;
  if (s.freeze > 0) { s.freeze -= dt; return; }
  hero.update(dt);
  ambush.update(dt, camera);
  // Feel in the hands whatever shakes the screen.
  if (device === 'pad' && s.trauma > felt + 0.12) pad.rumble(s.trauma * 0.9, 90 + s.trauma * 160);
  felt = s.trauma;
}
/** Stays on her, leaning towards where she runs and where she aims. */
function follow(dt: number): void {
  const p = hero.position;
  ahead.set(hero.velocity.x * 0.26 + THREE.MathUtils.clamp((hero.aim.x - p.x) * 0.16, -1.9, 1.9), 0, hero.velocity.y * 0.26 + THREE.MathUtils.clamp((hero.aim.z - p.z) * 0.16, -1.6, 1.6));
  lead.lerp(ahead, 1 - Math.exp(-4.5 * dt));
  view.focus.set(p.x + lead.x, 0.8 + p.y * 0.6, p.z + lead.z - 0.4);
}
const lead = V(0, 0, 0);
function draw(now: number): void {
  time.value = now / 1000;
  const dt = THREE.MathUtils.clamp((now - last) / 1000, 0, 0.05); // a resume can stamp `last` just after this frame began
  last = now;
  drawn = dt;
  if (!params.has('hold')) { if (lock.paused) waitForPad(); else tick(dt); }
  if (!still) follow(dt);
  for (const f of flickers) f.light.intensity = f.base * (0.9 + 0.1 * Math.sin(time.value * f.speed) + 0.07 * Math.sin(time.value * f.speed * 2.3 + 1));
  for (const e of embers) {
    const p = e.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i += 1) { p.setY(i, p.getY(i) + 0.012 + (i % 5) * 0.003); p.setX(i, p.getX(i) + Math.sin(time.value * 2 + i) * 0.004); if (p.getY(i) > 5.5) p.setXYZ(i, FIRE.x + Math.sin(i * 7) * 0.4, 0.7, FIRE.z + Math.cos(i * 5) * 0.4); }
    p.needsUpdate = true;
  }
  aim();
  ambush.state.trauma = Math.max(0, ambush.state.trauma - dt * 1.7);
  const jolt = calm ? 0 : ambush.state.trauma ** 2 * 0.75;
  camera.position.x += Math.sin(now * 0.09) * jolt;
  camera.position.y += Math.sin(now * 0.12 + 1) * jolt;
  camera.updateMatrixWorld();
  heroView.value.copy(hero.position).setY(hero.position.y + 0.9).applyMatrix4(camera.matrixWorldInverse);
  drawHud();
  renderer.render(scene, camera);
  frames += 1;
  if (now - since > 1000) {
    const fps = Math.round((frames * 1000) / (now - since));
    label.textContent = `${fps} fps · ${Math.round(quality * 100)}% detail · ${chip}`;
    // Two slow seconds in a row lower the resolution; it never drops below half.
    slow = fps < 50 && !params.has('fixed') && document.visibilityState === 'visible' ? slow + 1 : 0;
    if (slow >= 2 && quality > 0.5) { quality = Math.max(0.5, quality * 0.82); slow = 0; resize(); renderer.render(scene, camera); }
    frames = 0;
    since = now;
  }
  document.body.dataset.frames = String(Number(document.body.dataset.frames ?? 0) + 1);
  requestAnimationFrame(draw);
}
// The scenery never moves, so its shadows are drawn once, when the leaf textures are in.
renderer.shadowMap.autoUpdate = false;
THREE.DefaultLoadingManager.onLoad = () => { bakeGround(renderer, floor, blend, GROUND); renderer.shadowMap.needsUpdate = true;
  // Show the pack once behind the loading screen, so its first appearance never stutters.
  ambush.foes.forEach((f) => { f.body.root.visible = true; f.body.root.position.set(0, -6, 0); });
  aim();
  renderer.render(scene, camera);
  ambush.foes.forEach((f) => { f.body.root.visible = false; });
  since = last = performance.now();
  requestAnimationFrame(draw);
};

// Wait at the start screen: the first click is what lets a browser hand over the screen, mouse and sound.
if (!params.has('hold')) lock.open();

Object.assign(window, { looktest: { lock, hero, view, V, ambush, mixer, tick, sound, renderer, scene, camera, THREE } });

/**
 * Turns many small meshes into few big ones. Draw calls are what the browser
 * pays for most, so scenery is merged per material, and a jointed character
 * becomes one skinned mesh per material.
 */
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Same attributes on every part, with an untextured material's colour painted in. */
function normalise(source: THREE.BufferGeometry, tint: THREE.Color | null): THREE.BufferGeometry {
  const g = source.index ? source.toNonIndexed() : source.clone();
  for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(name)) g.deleteAttribute(name);
  const n = g.getAttribute('position').count;
  if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
  if (!g.getAttribute('color')) g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(n * 3).fill(1), 3));
  if (tint) {
    const c = g.getAttribute('color');
    for (let i = 0; i < n; i += 1) c.setXYZ(i, c.getX(i) * tint.r, c.getY(i) * tint.g, c.getZ(i) * tint.b);
  }
  return g;
}
const join = (parts: THREE.BufferGeometry[]) => {
  const g = mergeGeometries(parts);
  if (!g) throw new Error('look test: parts do not match');
  return mergeVertices(g, 1e-3);
};

/** Merge every plain, unmoving mesh, one neighbourhood at a time. Call once, after building the scene. */
export function bakeScenery(scene: THREE.Scene): void {
  scene.updateMatrixWorld(true);
  const groups = new Map<string, { material: THREE.Material; cast: boolean; receive: boolean; parts: THREE.BufferGeometry[]; meshes: THREE.Mesh[] }>();
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o instanceof THREE.InstancedMesh || Array.isArray(o.material) || o.material instanceof THREE.ShaderMaterial) return;
    if (o.geometry.getAttribute('mixer') || o.userData.live) return;
    const c = o.geometry.boundingSphere ?? (o.geometry.computeBoundingSphere(), o.geometry.boundingSphere!), at = c.center.clone().applyMatrix4(o.matrixWorld);
    const key = `${o.material.uuid}|${o.castShadow}|${o.receiveShadow}|${Math.round(at.x / 36)}|${Math.round(at.z / 36)}`;
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { material: o.material, cast: o.castShadow, receive: o.receiveShadow, parts: [], meshes: [] }));
    group.parts.push(normalise(o.geometry, null).applyMatrix4(o.matrixWorld));
    group.meshes.push(o);
  });
  for (const g of groups.values()) {
    const mesh = new THREE.Mesh(join(g.parts), g.material);
    mesh.castShadow = g.cast;
    mesh.receiveShadow = g.receive;
    g.meshes.forEach((m) => m.removeFromParent());
    scene.add(mesh);
  }
}

/** Collapse a character built from meshes on bones. Untextured parts share `flat`. */
export function bakeCharacter(root: THREE.Object3D, flat: THREE.Material): void {
  root.updateMatrixWorld(true);
  const bones: THREE.Bone[] = [];
  root.traverse((o) => { if (o instanceof THREE.Bone) bones.push(o); });
  const groups = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const old: THREE.Mesh[] = [];
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || Array.isArray(o.material)) return;
    let owner: THREE.Object3D | null = o.parent;
    while (owner && !(owner instanceof THREE.Bone)) owner = owner.parent;
    const bone = Math.max(0, bones.indexOf(owner as THREE.Bone));
    const own = o.material as THREE.MeshLambertMaterial;
    const g = normalise(o.geometry, own.map ? null : own.color).applyMatrix4(o.matrixWorld);
    const n = g.getAttribute('position').count;
    const index = new Uint16Array(n * 4), weight = new Float32Array(n * 4);
    for (let i = 0; i < n; i += 1) { index[i * 4] = bone; weight[i * 4] = 1; }
    g.setAttribute('skinIndex', new THREE.BufferAttribute(index, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4));
    const material = own.map ? own : flat;
    (groups.get(material) ?? groups.set(material, []).get(material)!).push(g);
    old.push(o);
  });
  old.forEach((m) => m.removeFromParent());
  const skeleton = new THREE.Skeleton(bones);
  for (const [material, parts] of groups) {
    const mesh = new THREE.SkinnedMesh(join(parts), material);
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    root.add(mesh);
    mesh.bind(skeleton, new THREE.Matrix4());
  }
}

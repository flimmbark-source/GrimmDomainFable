/** Cheap pooled effects: shards, XP motes and ground warnings, one draw call each. */
import * as THREE from 'three';

interface Bit { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; size: number; live: boolean }

export function createFx(scene: THREE.Scene, heightAt: (x: number, z: number) => number, soft: THREE.Texture) {
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), at = new THREE.Vector3(), size = new THREE.Vector3(), colour = new THREE.Color(), turn = new THREE.Euler();
  const pool = (count: number, g: THREE.BufferGeometry, mat: THREE.Material) => {
    const mesh = new THREE.InstancedMesh(g, mat, count);
    mesh.frustumCulled = false;
    const none = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < count; i += 1) { mesh.setMatrixAt(i, none); mesh.setColorAt(i, colour.set(0xffffff)); }
    scene.add(mesh);
    return mesh;
  };
  const SHARDS = 150, MOTES = 90, WARNS = 12;
  const shardMesh = pool(SHARDS, new THREE.TetrahedronGeometry(0.11), new THREE.MeshBasicMaterial());
  const moteMesh = pool(MOTES, new THREE.OctahedronGeometry(0.1), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.7, 1.9, 1.5) }));
  const warnMesh = pool(WARNS, new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff3a1c, transparent: true, opacity: 0.34, depthWrite: false }));
  warnMesh.renderOrder = 3;
  const make = (n: number): Bit[] => Array.from({ length: n }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 1, size: 1, live: false }));
  const shards = make(SHARDS), motes = make(MOTES);
  let nextShard = 0, nextMote = 0, warns = 0, collected = 0;
  const rings: { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; age: number; radius: number }[] = [];
  const ringShape = new THREE.RingGeometry(0.86, 1, 44).rotateX(-Math.PI / 2);
  const flash = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: soft, transparent: true, opacity: 0, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }));
  scene.add(flash);
  return {
    burst(x: number, y: number, z: number, hex: number, count: number, speed: number): void {
      for (let i = 0; i < count; i += 1) {
        const a = Math.random() * 6.283, v = speed * (0.35 + Math.random() * 0.65), k = nextShard;
        nextShard = (nextShard + 1) % SHARDS;
        Object.assign(shards[k]!, { x, y, z, vx: Math.cos(a) * v, vy: speed * (0.5 + Math.random() * 0.8), vz: Math.sin(a) * v, age: 0, life: 0.35 + Math.random() * 0.35, size: 0.6 + Math.random() * 1.1, live: true });
        shardMesh.setColorAt(k, colour.set(hex));
      }
      shardMesh.instanceColor!.needsUpdate = true;
    },
    ring(x: number, z: number, radius: number, hex: number): void {
      const mesh = new THREE.Mesh(ringShape, new THREE.MeshBasicMaterial({ color: hex, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }));
      mesh.position.set(x, heightAt(x, z) + 0.1, z);
      scene.add(mesh);
      rings.push({ mesh, age: 0, radius });
      flash.position.copy(mesh.position);
      flash.scale.setScalar(radius * 3.4);
      flash.material.color.set(hex);
      flash.material.opacity = 1;
    },
    motes(x: number, y: number, z: number, count: number): void {
      for (let i = 0; i < count; i += 1) {
        const a = Math.random() * 6.283;
        Object.assign(motes[nextMote]!, { x, y, z, vx: Math.cos(a) * 2.6, vy: 3 + Math.random() * 2, vz: Math.sin(a) * 2.6, age: -i * 0.03, life: 9, size: 1, live: true });
        nextMote = (nextMote + 1) % MOTES;
      }
    },
    /** Call once per warning per frame; `u` fills from 0 to 1 as the blow lands. */
    warn(x: number, z: number, radius: number, u: number): void {
      if (warns >= WARNS) return;
      warnMesh.setMatrixAt(warns, m.compose(at.set(x, heightAt(x, z) + 0.12, z), q.identity(), size.setScalar(radius * (0.35 + 0.65 * Math.min(1, u)))));
      warns += 1;
    },
    /** Returns how many motes reached her this frame. */
    update(dt: number, target: THREE.Vector3): number {
      let got = 0;
      shards.forEach((b, i) => {
        if (!b.live) return;
        b.age += dt;
        b.vy -= 14 * dt;
        b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
        if (b.age >= b.life) b.live = false;
        const k = b.live ? b.size * (1 - b.age / b.life) : 0;
        shardMesh.setMatrixAt(i, m.compose(at.set(b.x, b.y, b.z), q.setFromEuler(turn.set(b.age * 13, i, b.age * 9)), size.setScalar(k)));
      });
      motes.forEach((b, i) => {
        if (!b.live) return;
        b.age += dt;
        if (b.age > 0) {
          const dx = target.x - b.x, dy = target.y + 0.9 - b.y, dz = target.z - b.z, d = Math.hypot(dx, dy, dz) || 0.01;
          const pull = Math.max(0, b.age - 0.28) * 90;
          b.vx += (dx / d) * pull * dt; b.vy += (dy / d) * pull * dt - (b.age < 0.4 ? 9 * dt : 0); b.vz += (dz / d) * pull * dt;
          const drag = Math.exp(-3.2 * dt);
          b.vx *= drag; b.vy *= drag; b.vz *= drag;
          b.x += b.vx * dt; b.y = Math.max(heightAt(b.x, b.z) + 0.15, b.y + b.vy * dt); b.z += b.vz * dt;
          if ((d < 0.6 && b.age > 0.3) || b.age > 5) { b.live = false; got += 1; collected += 1; }
        }
        moteMesh.setMatrixAt(i, m.compose(at.set(b.x, b.y, b.z), q.setFromEuler(turn.set(0, b.age * 6, 0)), size.setScalar(b.live && b.age > 0 ? 1 : 0)));
      });
      for (const r of [...rings]) {
        r.age += dt;
        const u = Math.min(1, r.age / 0.38);
        r.mesh.scale.setScalar(r.radius * (0.25 + 0.8 * (1 - (1 - u) ** 3)));
        r.mesh.material.opacity = 1 - u;
        if (u >= 1) { scene.remove(r.mesh); r.mesh.material.dispose(); rings.splice(rings.indexOf(r), 1); }
      }
      flash.material.opacity = Math.max(0, flash.material.opacity - dt * 3.4);
      flash.visible = flash.material.opacity > 0;
      for (let i = warns; i < WARNS; i += 1) warnMesh.setMatrixAt(i, m.makeScale(0, 0, 0));
      warns = 0;
      shardMesh.instanceMatrix.needsUpdate = moteMesh.instanceMatrix.needsUpdate = warnMesh.instanceMatrix.needsUpdate = true;
      return got;
    },
    get collected() { return collected; },
  };
}
export type Fx = ReturnType<typeof createFx>;

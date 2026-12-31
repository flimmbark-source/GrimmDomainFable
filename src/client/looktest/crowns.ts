/**
 * Treetops as pictures. The camera never turns, so each kind of crown is
 * painted once from exactly the angle it is always seen from, and every tree
 * then shows one flat, cut-out picture instead of hundreds of overlapping
 * leaves. Real leaves are only used to cast the shadows, once, while loading.
 */
import * as THREE from 'three';
import { heroView } from './materials.ts';

/** Ways round a tree can stand. The wood is turned to match. */
export const TURNS = 4;
export interface Crown { x: number; y: number; z: number; s: number; turn: number; kind: number; warm: number }
const CELL = 640;

export function createCrowns(kinds: { shape: THREE.BufferGeometry; leaves: THREE.Material }[], time: { value: number }) {
  const spheres = kinds.map((k) => { k.shape.computeBoundingSphere(); return k.shape.boundingSphere!; });
  const target = new THREE.WebGLRenderTarget(CELL * TURNS, CELL * kinds.length, { colorSpace: THREE.SRGBColorSpace, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 2 });
  const right = { value: new THREE.Vector3(1, 0, 0) }, up = { value: new THREE.Vector3(0, 1, 0) };
  const card = new THREE.PlaneGeometry(2, 2);
  const material = new THREE.ShaderMaterial({
    fog: true,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), atlas: { value: target.texture }, right, up, uTime: time, heroView, sheet: { value: new THREE.Vector2(TURNS, kinds.length) } },
    vertexShader: `
      attribute vec3 centre; attribute float reach; attribute vec2 cell; attribute float warm;
      uniform vec3 right, up; uniform vec2 sheet; uniform float uTime;
      varying vec2 vAt; varying vec3 vEye; varying float vWarm;
      #include <fog_pars_vertex>
      void main() {
        float ph = centre.x * 0.7 + centre.z * 0.5, k = (position.y + 1.0) * 0.045;
        vec3 p = centre + right * (position.x * reach + sin(uTime * 1.1 + ph) * k) + up * (position.y * reach + cos(uTime * 0.9 + ph) * k * 0.5);
        vec4 mvPosition = viewMatrix * vec4(p, 1.0);
        vEye = mvPosition.xyz; vWarm = warm;
        vAt = (cell + position.xy * 0.5 + 0.5) / sheet;
        gl_Position = projectionMatrix * mvPosition;
        // Same place on screen, but standing in front of its own branches.
        vec4 fore = projectionMatrix * vec4(mvPosition.xyz * (1.0 - reach * 0.5 / length(mvPosition.xyz)), 1.0);
        gl_Position.z = fore.z / fore.w * gl_Position.w;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform sampler2D atlas; uniform vec3 heroView;
      varying vec2 vAt; varying vec3 vEye; varying float vWarm;
      #include <common>
      #include <fog_pars_fragment>
      void main() {
        vec4 leaf = texture2D(atlas, vAt);
        if (leaf.a < 0.45) discard;
        // Leaves between the camera and her thin out.
        if (length(vEye) < length(heroView) - 1.4) {
          float keep = smoothstep(1.5, 3.4, length(cross(normalize(vEye), heroView)));
          if (keep < fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(0.0671, 0.00584))))) discard;
        }
        gl_FragColor = vec4(leaf.rgb * (1.0 + vec3(1.5, 0.75, 0.25) * vWarm), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  return {
    /** One neighbourhood of treetops in a single draw. */
    batch(list: Crown[]): THREE.Mesh {
      // Nearest the camera first, so what they hide is never shaded.
      const sorted = [...list].sort((a, b) => b.z - a.z), n = sorted.length, g = new THREE.InstancedBufferGeometry();
      g.index = card.index;
      g.setAttribute('position', card.getAttribute('position'));
      const centre = new Float32Array(n * 3), reach = new Float32Array(n), cell = new Float32Array(n * 2), warm = new Float32Array(n), box = new THREE.Box3(), at = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
      let most = 0;
      sorted.forEach((c, i) => {
        const b = spheres[c.kind]!;
        at.copy(b.center).applyAxisAngle(Y, (c.turn / TURNS) * Math.PI * 2).multiplyScalar(c.s).add(new THREE.Vector3(c.x, c.y, c.z));
        at.toArray(centre, i * 3);
        reach[i] = b.radius * c.s;
        most = Math.max(most, reach[i]!);
        cell.set([c.turn, c.kind], i * 2);
        warm[i] = c.warm;
        box.expandByPoint(at);
      });
      g.setAttribute('centre', new THREE.InstancedBufferAttribute(centre, 3));
      g.setAttribute('reach', new THREE.InstancedBufferAttribute(reach, 1));
      g.setAttribute('cell', new THREE.InstancedBufferAttribute(cell, 2));
      g.setAttribute('warm', new THREE.InstancedBufferAttribute(warm, 1));
      g.instanceCount = n;
      g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      g.boundingSphere.radius += most * 1.5;
      const mesh = new THREE.Mesh(g, material);
      mesh.renderOrder = -1; // before everything they hide
      return mesh;
    },
    /** Paint the pictures. `view` is the camera as it always looks; `lights` are copied, without shadows. */
    paint(renderer: THREE.WebGLRenderer, view: THREE.Camera, lights: THREE.Light[]): void {
      const stage = new THREE.Scene(), eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 80), mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(kinds[0]!.shape, kinds[0]!.leaves), back = new THREE.Vector3(0, 0, 1).applyQuaternion(view.quaternion);
      right.value.set(1, 0, 0).applyQuaternion(view.quaternion);
      up.value.set(0, 1, 0).applyQuaternion(view.quaternion);
      for (const l of lights) { const c = l.clone(); c.castShadow = false; stage.add(c); }
      stage.add(mesh);
      const was = renderer.getClearColor(new THREE.Color()), wasAlpha = renderer.getClearAlpha(), auto = renderer.autoClear;
      renderer.setClearColor(0x0f2a22, 0);
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.autoClear = false;
      kinds.forEach((k, row) => {
        const b = spheres[row]!;
        Object.assign(eye, { left: -b.radius, right: b.radius, top: b.radius, bottom: -b.radius });
        eye.updateProjectionMatrix();
        mesh.geometry = k.shape;
        mesh.material = k.leaves;
        for (let turn = 0; turn < TURNS; turn += 1) {
          mesh.rotation.y = (turn / TURNS) * Math.PI * 2;
          eye.quaternion.copy(view.quaternion);
          eye.position.copy(b.center).applyAxisAngle(new THREE.Vector3(0, 1, 0), mesh.rotation.y).addScaledVector(back, 40);
          target.viewport.set(turn * CELL, row * CELL, CELL, CELL);
          target.scissor.set(turn * CELL, row * CELL, CELL, CELL);
          target.scissorTest = true;
          renderer.setRenderTarget(target);
          renderer.render(stage, eye);
        }
      });
      renderer.setRenderTarget(null);
      renderer.autoClear = auto;
      renderer.setClearColor(was, wasAlpha);
    },
  };
}

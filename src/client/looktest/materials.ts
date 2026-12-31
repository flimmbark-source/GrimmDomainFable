/** Painted-surface materials for the look test. Diffuse only, as in classic RTS games. */
import * as THREE from 'three';

const loader = new THREE.TextureLoader();
export function texture(name: string, repeat = true): THREE.Texture {
  const t = loader.load(`${import.meta.env.BASE_URL}art/dark-wood/${name}.webp`);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export const painted = (name: string) => new THREE.MeshLambertMaterial({ map: texture(name), vertexColors: true });

/** Texture projected from three sides, so stone needs no unwrapping. */
export function projected(name: string, metres: number): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ map: texture(name), vertexColors: true });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj; varying vec3 vObjN;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 wp0 = vec4(position, 1.0); vec3 wn0 = normal;
        #ifdef USE_INSTANCING
          wp0 = instanceMatrix * wp0; wn0 = mat3(instanceMatrix) * wn0;
        #endif
        vObj = (modelMatrix * wp0).xyz / ${metres.toFixed(2)}; vObjN = normalize(mat3(modelMatrix) * wn0);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj; varying vec3 vObjN;')
      .replace('#include <map_fragment>', `
        vec3 bw = pow(abs(normalize(vObjN)), vec3(5.0)); bw /= bw.x + bw.y + bw.z;
        diffuseColor.rgb *= texture2D(map, vObj.zy).rgb * bw.x + texture2D(map, vObj.xz).rgb * bw.y + texture2D(map, vObj.xy).rgb * bw.z;`);
  };
  return m;
}

/** Leaf cards: cut out, lit by the round mass they belong to, stirred by wind. */
/** Where the hero is, in camera space, so leaves in front of her thin out. */
export const heroView = { value: new THREE.Vector3(0, 0, -1e4) };
export function foliage(name: string, time: { value: number }, sway: number, glow = 0): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ map: texture(name, false), vertexColors: true, alphaTest: 0.42, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = time;
    s.uniforms.heroView = heroView;
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 heroView;')
      .replace('#include <alphatest_fragment>', `#include <alphatest_fragment>
        vec3 eye = -vViewPosition;
        if (length(eye) < length(heroView) - 1.4) {
          float off = length(cross(normalize(eye), heroView));
          float keep = smoothstep(1.5, 3.4, off);
          if (keep < fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(0.0671, 0.00584))))) discard;
        }`);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float ph = instanceMatrix[3].x * 0.7 + instanceMatrix[3].z * 0.5;
        #else
          float ph = 0.0;
        #endif
        float k = ${sway.toFixed(3)} * smoothstep(0.0, 1.0, position.y);
        transformed.x += sin(uTime * 1.1 + ph + position.y * 0.5 + position.z) * k;
        transformed.z += cos(uTime * 0.9 + ph + position.x) * k * 0.7;`);
    // Keep the mass normal on both faces of a card.
    s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>',
      'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;');
    if (glow) s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', `totalEmissiveRadiance += diffuseColor.rgb * ${glow.toFixed(2)};`);
  };
  return m;
}

/** Forest floor: moss, dirt, fallen leaves and flagstones blended by painted height. */
export function groundBlend(): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ map: texture('moss'), toneMapped: false, fog: false, side: THREE.DoubleSide });
  const grass = texture('grass'), dirt = texture('dirt'), leaves = texture('leaves'), flag = texture('flag');
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { tGrass: { value: grass }, tDirt: { value: dirt }, tLeaves: { value: leaves }, tFlag: { value: flag } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 mixer; varying vec3 vMix; varying vec2 vG;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMix = mixer; vG = position.xz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vMix; varying vec2 vG; uniform sampler2D tGrass, tDirt, tLeaves, tFlag;
      vec3 over(vec3 a, vec3 b, float w) {
        float h = dot(b, vec3(0.33)) - dot(a, vec3(0.33));
        return mix(a, b, smoothstep(0.32, 0.68, w + h * 0.55 * (1.0 - abs(w * 2.0 - 1.0))));
      }`).replace('#include <map_fragment>', `
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        float patchy = 0.5 + 0.5 * sin(vG.x * 0.31 + sin(vG.y * 0.23) * 2.0) * cos(vG.y * 0.27);
        vec3 c = mix(texture2D(tGrass, vG / 5.0).rgb, texture2D(tGrass, rot * vG / 6.7).rgb, smoothstep(0.35, 0.65, patchy)) * 1.05;
        float mossy = 0.5 + 0.5 * sin(vG.x * 0.47 + 2.0 + sin(vG.y * 0.61) * 1.6) * sin(vG.y * 0.41 + 1.0);
        c = over(c, texture2D(map, rot * vG / 5.5).rgb * 0.8, smoothstep(0.55, 0.9, mossy) * 0.85);
        c = over(c, texture2D(tLeaves, rot * vG / 5.5).rgb, vMix.y);
        c = over(c, mix(texture2D(tDirt, vG / 5.0).rgb, texture2D(tDirt, rot * vG / 6.3).rgb, smoothstep(0.4, 0.6, patchy)), vMix.x);
        c = over(c, texture2D(tFlag, vG / 4.2).rgb, vMix.z);
        diffuseColor.rgb *= c;`);
  };
  return m;
}

const BILLBOARD = `
  varying vec2 vUv; uniform vec2 size; 
  void main() { vUv = uv; vec4 c = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    c.xy += (position.xy) * size; gl_Position = projectionMatrix * c; }`;
const NOISE = `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p) { return vn(p) * 0.55 + vn(p * 2.1) * 0.3 + vn(p * 4.3) * 0.15; }`;

/** Painted flame: three flat bands of colour with a licking edge. */
export function flame(time: { value: number }, w: number, h: number): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uTime: time, size: { value: new THREE.Vector2(w, h) } },
    vertexShader: BILLBOARD, fragmentShader: `varying vec2 vUv; uniform float uTime; ${NOISE}
      void main() { vec2 p = vUv * 2.0 - 1.0; float y = vUv.y;
        p.x += (fbm(vec2(p.x * 1.5, y * 2.2 - uTime * 1.6)) - 0.5) * 0.9 * y;
        float body = 0.62 * pow(1.0 - y, 0.6) * smoothstep(-0.06, 0.18, y);
        float tongues = fbm(vec2(p.x * 3.0 + 4.0, y * 2.0 - uTime * 2.3));
        float d = body - abs(p.x) - y * (tongues - 0.25) * 0.75;
        if (d < 0.0) discard;
        vec3 c = mix(vec3(0.95, 0.2, 0.03), vec3(1.0, 0.5, 0.06), smoothstep(0.05, 0.1, d));
        c = mix(c, vec3(1.0, 0.8, 0.28), smoothstep(0.17, 0.23, d));
        c = mix(c, vec3(1.0, 0.97, 0.75), smoothstep(0.32, 0.4, d));
        gl_FragColor = vec4(c * 1.7, smoothstep(0.0, 0.03, d));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
  return new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
}

/** Cloudy noise that repeats, made once: looking it up is far cheaper than working it out for every pixel of mist. */
const cloud = (() => {
  const n = 128, data = new Uint8Array(n * n), hash = (x: number, y: number, k: number) => { const v = Math.sin(((x + k) % k) * 127.1 + ((y + k) % k) * 311.7 + k) * 43758.5453; return v - Math.floor(v); };
  const layer = (x: number, y: number, k: number) => { const u = (x / n) * k, v = (y / n) * k, a = Math.floor(u), b = Math.floor(v), f = u - a, g = v - b, s = f * f * (3 - 2 * f), t = g * g * (3 - 2 * g); return (hash(a, b, k) * (1 - s) + hash(a + 1, b, k) * s) * (1 - t) + (hash(a, b + 1, k) * (1 - s) + hash(a + 1, b + 1, k) * s) * t; };
  for (let y = 0; y < n; y += 1) for (let x = 0; x < n; x += 1) data[y * n + x] = 255 * (layer(x, y, 8) * 0.55 + layer(x, y, 17) * 0.3 + layer(x, y, 34) * 0.15);
  const t = new THREE.DataTexture(data, n, n, THREE.RedFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
})();
/** Soft drifting mist or smoke. */
export function mist(time: { value: number }, w: number, h: number, colour: number, strength: number, rise = 0): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false,
    uniforms: { uTime: time, size: { value: new THREE.Vector2(w, h) }, c: { value: new THREE.Color(colour) }, cloud: { value: cloud } },
    vertexShader: BILLBOARD, fragmentShader: `varying vec2 vUv; uniform float uTime; uniform vec3 c; uniform sampler2D cloud;
      void main() { vec2 p = vUv * 2.0 - 1.0; float edge = smoothstep(1.0, 0.15, length(p));
        if (edge < 0.01) discard;
        float n = texture2D(cloud, (vUv * vec2(3.0, 2.0) + vec2(uTime * 0.05, -uTime * ${rise.toFixed(2)})) / 8.0).r;
        gl_FragColor = vec4(c, edge * smoothstep(0.3, 0.85, n) * ${strength.toFixed(2)});
        #include <colorspace_fragment>
      }` });
  return new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
}

export interface GroundTile { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>; x: number; z: number }
/**
 * The forest floor is blended once, from above, into pictures the game reuses
 * every frame. Every tile gets a small one; the few tiles near the camera
 * borrow a sharp one.
 */
export function createGroundTiles(renderer: THREE.WebGLRenderer, tiles: GroundTile[], metres: number, blend: THREE.Material) {
  const picture = (side: number) => new THREE.WebGLRenderTarget(side, side, { colorSpace: THREE.SRGBColorSpace, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4, depthBuffer: false });
  const above = new THREE.OrthographicCamera(-metres / 2, metres / 2, metres / 2, -metres / 2, 1, 60), stage = new THREE.Scene(), sheet = new THREE.Mesh(new THREE.BufferGeometry(), blend);
  sheet.frustumCulled = false;
  stage.add(sheet);
  const paintTile = (t: GroundTile, target: THREE.WebGLRenderTarget) => {
    above.position.set(t.x, 30, t.z);
    above.lookAt(t.x, 0, t.z);
    sheet.geometry = t.mesh.geometry;
    renderer.setRenderTarget(target);
    renderer.render(stage, above);
    renderer.setRenderTarget(null);
  };
  const rough = tiles.map(() => picture(512)), sharp = Array.from({ length: 6 }, () => ({ target: picture(Math.min(2048, renderer.capabilities.maxTextureSize)), tile: -1 }));
  tiles.forEach((t, i) => { paintTile(t, rough[i]!); t.mesh.material.map = rough[i]!.texture; t.mesh.material.needsUpdate = true; });
  const gap = (t: GroundTile, x: number, z: number) => Math.hypot(Math.max(0, Math.abs(t.x - x) - metres / 2), Math.max(0, Math.abs(t.z - z) - metres / 2));
  /** Sharpen at most one tile a frame: the nearest that needs it. */
  return (x: number, z: number, all = false): void => {
    const wanted = tiles.map((t, i) => ({ i, d: gap(t, x, z) })).filter((o) => o.d < 24).sort((a, b) => a.d - b.d).slice(0, sharp.length);
    for (const { i } of wanted) {
      if (sharp.some((s) => s.tile === i)) continue;
      const free = sharp.find((s) => !wanted.some((w) => w.i === s.tile));
      if (!free) return;
      if (free.tile >= 0) tiles[free.tile]!.mesh.material.map = rough[free.tile]!.texture;
      free.tile = i;
      paintTile(tiles[i]!, free.target);
      tiles[i]!.mesh.material.map = free.target.texture;
      if (!all) return;
    }
  };
}

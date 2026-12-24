import * as THREE from 'three';
import { U } from './shared';

const FRAG = /* glsl */ `
precision highp float; precision highp int; in vec2 vUv; out vec4 outColor; uniform float uZ;
uint mixer(uvec3 q, uint s){ uint h = (q.x * 374761393u) ^ (q.y * 668265263u) ^ (q.z * 2246822519u) ^ (s * 1442695041u); h = (h ^ (h >> 13)) * 1274126177u; h = (h ^ (h >> 15)) * 2246822519u; return h ^ (h >> 16); }
vec3 h3(ivec3 c, int P, uint s){ uvec3 q = uvec3((c % P + P) % P); uint a = mixer(q, s + uint(P)); return vec3(a & 1023u, (a >> 10) & 1023u, (a >> 20) & 1023u) / 1023.0; }
// Gradient noise that repeats every P cells.
float grad(vec3 p, int P, uint s){
  p *= float(P); ivec3 i = ivec3(floor(p)); vec3 f = fract(p), u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); float v[8];
  for (int k = 0; k < 8; k++){ ivec3 o = ivec3(k & 1, (k >> 1) & 1, k >> 2); v[k] = dot(normalize(h3(i + o, P, s) * 2.0 - 1.0 + 1e-3), f - vec3(o)); }
  return mix(mix(mix(v[0], v[1], u.x), mix(v[2], v[3], u.x), u.y), mix(mix(v[4], v[5], u.x), mix(v[6], v[7], u.x), u.y), u.z);
}
float cells(vec3 p, int P, uint s){
  p *= float(P); ivec3 i = ivec3(floor(p)); vec3 f = fract(p); float m = 9.0;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++){ ivec3 o = ivec3(x, y, z); vec3 d = vec3(o) + h3(i + o, P, s) - f; m = min(m, dot(d, d)); }
  return 1.0 - min(1.0, sqrt(m));
}
void main(){
  vec3 p = vec3(vUv, uZ);
  float a = grad(p, 4, 1u) + 0.5 * grad(p, 8, 2u) + 0.25 * grad(p, 16, 3u) + 0.12 * grad(p, 32, 4u);
  float r = 0.0, w = 0.5; for (int k = 0; k < 3; k++){ r += w * (1.0 - 2.6 * abs(grad(p, 8 << k, uint(10 + k)))); w *= 0.55; }
  float b = cells(p, 5, 20u) * 0.56 + cells(p, 10, 21u) * 0.29 + cells(p, 20, 22u) * 0.15;
  outColor = vec4(0.5 + a * 0.62, 0.5 + (r - 0.44) * 0.9, 0.5 + (b - 0.47) * 1.25, 1.0);
}`;

/** Rounded lumps of cloud with some softness, and which way each spot of them slopes, read off the first volume. */
const SLOPE = /* glsl */ `
precision highp float; precision highp sampler3D; in vec2 vUv; out vec4 outColor; uniform float uZ; uniform float uE; uniform sampler3D uSrc;
float v(vec3 p){ vec4 a = textureLod(uSrc, p, 0.0); return a.b * 0.72 + a.r * 0.28; }
void main(){
  vec3 p = vec3(vUv, uZ); float e = uE;
  vec3 g = vec3(v(p + vec3(e, 0, 0)) - v(p - vec3(e, 0, 0)), v(p + vec3(0, e, 0)) - v(p - vec3(0, e, 0)), v(p + vec3(0, 0, e)) - v(p - vec3(0, 0, e))) / (2.0 * e);
  outColor = vec4(v(p), 0.5 + g / 20.0);
}`;

/**
 * The tornado's own noise, made on the graphics card at start-up: twice as fine as the shared one, smooth between steps, and with
 * smaller copies for distance so far-off detail blurs instead of crawling. R soft billows, G fine ridges, B rounded lumps.
 */
export function buildStormNoise(r: THREE.WebGLRenderer, N = 128) {
  const vol = () => {
    const rt = new THREE.WebGL3DRenderTarget(N, N, N, { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearMipmapNearestFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
    rt.texture.wrapS = rt.texture.wrapT = rt.texture.wrapR = THREE.RepeatWrapping;
    return rt;
  };
  const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const cam = new THREE.Camera();
  const fill = (rt: THREE.WebGL3DRenderTarget, fragmentShader: string, src: THREE.Texture | null) => {
    const mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { uZ: { value: 0 }, uE: { value: 1 / N }, uSrc: { value: src } }, vertexShader: 'in vec3 position; out vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader, depthTest: false, depthWrite: false });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    const scene = new THREE.Scene().add(mesh);
    for (let z = 0; z < N; z++) {
      // The smaller copies are made once, after the last slice.
      if (z === N - 1) rt.texture.generateMipmaps = true;
      mat.uniforms.uZ.value = (z + 0.5) / N;
      r.setRenderTarget(rt, z);
      r.render(scene, cam);
    }
    r.setRenderTarget(null);
    rt.texture.generateMipmaps = false;
    mat.dispose();
    return rt.texture;
  };
  U.uStormN.value = fill(vol(), FRAG, null);
  U.uBillow.value = fill(vol(), SLOPE, U.uStormN.value);
  geo.dispose();
}

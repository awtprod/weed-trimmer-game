import * as THREE from 'three';

/** Uniforms shared by every storm-aware shader (sky, funnel, grass, trees, rain). */
/** Small hail lying about: how much of this spot is ice, given a spot in metres and how far a pixel reaches there. */
export const GLSL_HAIL = /* glsl */ `
uniform vec2 uHailG;
float hailOn(vec2 p, float px, float patchy){
  float c = uHailG.x * clamp(patchy, 0.0, 1.3); if (c < 0.004) return 0.0; float s = 26.0 / clamp(uHailG.y, 0.8, 5.0), k = 0.0;
  if (px * s < 0.9) for (int l = 0; l < 2; l++){ vec2 g = (l == 0 ? p : p.yx * 1.31 + 3.7) * s, i = floor(g); vec2 r = fract(sin(vec2(dot(i, vec2(127.1, 311.7)), dot(i, vec2(269.5, 183.3)))) * 43758.5453);
    float q = length(fract(g) - 0.5 - (r - 0.5) * 0.45) / (0.24 + 0.13 * r.y); if (r.x < c) k = max(k, smoothstep(1.0, 0.75, q) * (0.72 + 0.36 * (1.0 - q))); }
  return mix(k, c * 0.42, smoothstep(0.3, 0.9, px * s)); }
`;

export const U = {
  uTime: { value: 0 },
  /** x seconds since the last picture, or 0 when nobody wants to know how far leaves and grass have swayed; y and z the size of the picture. See render/steady.ts. */
  uStep: { value: new THREE.Vector3() },
  /** Counts 0 to 7 from picture to picture where they are gathered, so that speckled patterns turn and even out. Nothing but 0 anywhere else. */
  uTick: { value: 0 },
  /** How many steps finer pictures on things are read than the size they are drawn at asks for, because what ends up on screen is finer. 0 or less. */
  uLod: { value: 0 },
  uNoise3: { value: null as THREE.Texture | null },
  /** The tornado's finer noise, see noise.ts. */
  uStormN: { value: null as THREE.Texture | null },
  /** Lumps of cloud and their slope, see noise.ts. */
  uBillow: { value: null as THREE.Texture | null },
  /** Ground contact point. */
  uTPos: { value: new THREE.Vector3(0, 0, -900) },
  /** Horizontal offset of the funnel top from its base. */
  uTTop: { value: new THREE.Vector2() },
  /** x ground radius, y top radius, z cloud-base height, w visibility 0..1 */
  uTR: { value: new THREE.Vector4(25, 90, 620, 0) },
  /** x rope amplitude, y rope phase, z debris radius, w debris height */
  uTShape: { value: new THREE.Vector4(0, 0, 60, 70) },
  /** x accumulated spin, y profile power, z condensation reaching the ground 0..1, w sub-vortices */
  uTRot: { value: new THREE.Vector4(0, 1.6, 1, 0) },
  /** x how much narrower the cloud is than the wind at the ground, y peak wind m/s, z inflow multiplier (below zero it blows outward) */
  uTV: { value: new THREE.Vector4(1, 60, 1, 0) },
  /** Suction vortices: xy offset from the middle, z radius of strongest wind, w strength 0..1. */
  uSub: { value: Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, 10, 0)) },
  /** Of each small one: xy how far its middle shifts over 270 m of height, zw its own way to wobble. */
  uSlant: { value: Array.from({ length: 6 }, (_, i) => new THREE.Vector4(0, 0, Math.cos(i * 2), Math.sin(i * 2))) },
  /** The parent storm: x wall cloud radius, y base height, z base radius, w tail cloud length */
  uCell: { value: new THREE.Vector4(240, 400, 1000, 620) },
  /** What kind of storm it is, see forms.ts: x smooth tower 0..1, y clear slot 0..1, z screw thread 0..1, w cloud over the rain 0..1. */
  uForm: { value: new THREE.Vector4(0, 1, 0, 1) },
  /** The plates a smooth storm stands on: x height over the lowest, y radius, zw how far the middle is off to the side. See forms.ts. */
  uPlate: { value: Array.from({ length: 7 }, () => new THREE.Vector4()) },
  /** The tower on them: x radius at its foot, y at its waist, z how far up that is, w how deep the grooves are between its ridges. */
  uTower: { value: new THREE.Vector4(400, 400, 600, 30) },
  /** x how far up the highest plate is, y height of one ridge of the tower, z over how many metres the tower sweeps in from that plate. */
  uRise: { value: new THREE.Vector3(200, 100, 200) },
  /** x feeder arm, y rain hook, z hail in the core, w flanking towers, each 0..1. */
  uBands: { value: new THREE.Vector4(0.5, 0.4, 0.3, 0.8) },
  /** Lightning inside the cloud: xz where, y how wide, w how bright. */
  uGlow: { value: new THREE.Vector4(0, 400, 0, 0) },
  /** Second funnel: xy offset of its foot, z radius, w strength. */
  uTwin: { value: new THREE.Vector4(0, 0, 12, 0) },
  /** The layers it comes in, each 0..1: x how far the wall cloud has been let down, y how much dust goes round at the foot, z how solid the funnel is, w how many shreds of cloud go round with it. */
  uLife: { value: new THREE.Vector4(1, 1, 1, 1) },
  /** What it is throwing up right now: the dirt, crops, gravel or water under it. */
  uSoil: { value: new THREE.Color(0.32, 0.22, 0.14) },
  /** 0..1, hollows out the funnel for the finale. */
  uEye: { value: 0 },
  uWind: { value: new THREE.Vector2(3, 1) },
  /** Extra wind for a while: the storm's cold downdraft arriving. */
  uGust: { value: new THREE.Vector2() },
  /** The tornado's own travel, m/s. */
  uTMove: { value: new THREE.Vector2() },
  uFlash: { value: 0 },
  uFlashDir: { value: new THREE.Vector3(0, 0.3, -1) },
  uSunDir: { value: new THREE.Vector3(0.5, 0.25, 0.4).normalize() },
  /** How much of the sun itself gets through the cloud, 0..1. Nearly none under a storm. */
  uSunOut: { value: 0 },
  uSunCol: { value: new THREE.Color(1, 0.9, 0.7) },
  uHorizon: { value: new THREE.Color(0.8, 0.78, 0.55) },
  uZenith: { value: new THREE.Color(0.2, 0.32, 0.4) },
  uCloudDark: { value: new THREE.Color(0.06, 0.09, 0.1) },
  uCloudLight: { value: new THREE.Color(0.42, 0.47, 0.44) },
  uDust: { value: new THREE.Color(0.32, 0.22, 0.14) },
  /** The rain as it looks from outside, and the sun on the rims of the clouds. */
  uCore: { value: new THREE.Color(0.03, 0.06, 0.1) },
  uRim: { value: new THREE.Color(0, 0, 0) },
  /** How strong the patches of sun are on the land beyond the storm, and what its shadow does to colours. */
  uPatch: { value: 0 },
  uShade: { value: new THREE.Vector3(1, 1, 1) },
  uCover: { value: 1 },
  uStormR: { value: 6500 },
  uFog: { value: 0.00022 },
  uRain: { value: 0 },
  /** 0..1: rain wrapped right round the tornado, hiding it. */
  uVeil: { value: 0 },
  uRainDir: { value: new THREE.Vector2(0.4, -0.9) },
  uWet: { value: 0 },
  /** Small hail lying on the ground: x how much, 0..1, y how big, cm. */
  uHailG: { value: new THREE.Vector2(0, 1) },
  /** How hard it rains around the camera, 0..1. */
  uPour: { value: 0 },
  /** The two bands of rain that pass over, see state.ts: x and z of the middle, how far each reaches, how thick it falls. */
  uBand: { value: [new THREE.Vector4(), new THREE.Vector4()] },
  /** How far the clear slot has come over the truck, 0..1. */
  uOpen: { value: 0 },
  /** The way gusts run over the grass. It stays put while the wind turns, or the whole pattern would sweep round with it. */
  uWave: { value: new THREE.Vector2(3, 1) },
  /** Power flashes, see arcs.ts: where each one burns and how strong its light is, and its colour. */
  uArc: { value: Array.from({ length: 3 }, () => new THREE.Vector4()) },
  uArcCol: { value: Array.from({ length: 3 }, () => new THREE.Vector3(0.5, 0.9, 1)) },
  /** How much of their light a metre of air throws back, with the rain and dust in it. */
  uMurk: { value: 0.001 },
  /** How bright a white card lying outside would look, to tell what colour things are from how bright they look. */
  uLit: { value: 0.25 },
  /** How bright the rainbow is, 0..1. */
  uBow: { value: 0 },
  /** The location's colours, crop heights and grass, see places.ts. */
  uPal: { value: Array.from({ length: 23 }, () => new THREE.Vector3(0.2, 0.2, 0.1)) },
  uGrow: { value: [1, 1, 1, 1, 1, 1] },
  uVeg: { value: new THREE.Vector4(1, 0.015, 0, 1) },
};

/** How far a funnel has leaned toward its top at a share t of its height: upright at the ground and again where it enters the cloud. leanAt and snakeAt match leanOf and snakeOf below. */
export const leanAt = (t: number) => t * (0.5 + t * (1.5 - t));
/** How far it snakes sideways there: most in its lower half, easing out well before the cloud so it never enters on an elbow. */
export const snakeAt = (t: number) => 4.3 * t * (1 - t) ** 1.5;
/** It is wider here and narrower there, and what is wide goes up it. unevenOf below is the same. */
const ease = (a: number, b: number, v: number) => { const q = Math.min(1, Math.max(0, (v - a) / (b - a))); return q * q * (3 - 2 * q); };
export const unevenAt = (t: number, turn: number) => 1 + (0.12 * Math.sin(t * 10 - turn * 1.3) + 0.08 * Math.sin(t * 23 - turn * 2.1 + 2)) * ease(0.03, 0.2, t) * (1 - ease(0.6, 0.95, t));
/** A slice of a funnel: its middle and its radius. */
export interface Slice { x: number; z: number; r: number }
/** The big one at a height, as funnelCenter and funnelRadius below have it. */
export function funnelAt(h: number, out: Slice) {
  const p = U.uTPos.value, top = U.uTTop.value, R = U.uTR.value, S = U.uTShape.value, t = Math.min(1, Math.max(0, h / R.z)), k = leanAt(t), w = snakeAt(t) * S.x, q = -9 * t - S.y * 2.3, foot = R.x * U.uTV.value.x;
  out.x = p.x + top.x * k + w * (Math.sin(t * 3.3 + S.y) + 0.17 * Math.cos(q));
  out.z = p.z + top.y * k + w * (Math.cos(t * 2.8 + S.y * 0.83) + 0.17 * Math.sin(q));
  out.r = (foot + (R.y - foot) * t ** U.uTRot.value.y) * unevenAt(t, S.y);
  return out;
}
/** The second one, as twinAt in body.glsl.ts has it. */
export function twinAt(h: number, out: Slice) {
  const p = U.uTPos.value, top = U.uTTop.value, q = U.uTwin.value, k = Math.min(1, Math.max(0, h / U.uTR.value.z)), l = 0.36 * k * k * (3 - 2 * k);
  out.x = p.x + q.x + top.x * l;
  out.z = p.z + q.y + top.y * l;
  out.r = q.z * (0.6 + 2.8 * k ** 1.7);
  return out;
}
/** One of the small ones that go round in it, as vortices in body.glsl.ts has it, up to where it runs into the big one some 170 m up. */
export function vortexAt(i: number, h: number, out: Slice) {
  const q = U.uSub.value[i], s = U.uSlant.value[i], u = h / 270;
  funnelAt(h, out);
  out.x += q.x + s.x * u;
  out.z += q.y + s.y * u;
  out.r = q.z * (0.36 + 0.8 * u) * q.w;
  return out;
}

/** The funnel's centreline and radius, and the wind around it. */
export const GLSL_STORM = /* glsl */ `
uniform float uTime;
uniform vec3 uTPos;
uniform vec2 uTTop;
uniform vec4 uTR;
uniform vec4 uTShape;
uniform vec4 uTRot;
uniform vec4 uTV;
uniform vec4 uLife; // its layers: x how far the wall cloud is down, y dust at the foot, z how solid the funnel is, w shreds round it
uniform vec4 uSub[6];
uniform float uEye;
uniform vec2 uWind; uniform vec2 uWave; uniform vec2 uGust;
uniform vec2 uTMove;
float leanOf(float t){ return t * (0.5 + t * (1.5 - t)); }
float snakeOf(float t){ return 4.3 * t * pow(1.0 - t, 1.5); }
vec2 funnelCenter(float h){
  float t = clamp(h / uTR.z, 0.0, 1.0);
  float k = leanOf(t);
  float w = snakeOf(t) * uTShape.x;
  float q = -9.0 * t - uTShape.y * 2.3;
  return uTPos.xz + uTTop * k + w * (vec2(sin(t * 3.3 + uTShape.y), cos(t * 2.8 + uTShape.y * 0.83)) + 0.17 * vec2(cos(q), sin(q)));
}
float unevenOf(float t){ return 1.0 + (0.12 * sin(t * 10.0 - uTShape.y * 1.3) + 0.08 * sin(t * 23.0 - uTShape.y * 2.1 + 2.0)) * smoothstep(0.03, 0.2, t) * (1.0 - smoothstep(0.6, 0.95, t)); }
float funnelRadius(float h){
  float t = clamp(h / uTR.z, 0.0, 1.0);
  return mix(uTR.x * uTV.x, uTR.y, pow(t, uTRot.y)) * unevenOf(t);
}
// Horizontal wind in m/s at a ground position: ambient plus the vortex, counter-clockwise from above.
vec2 stormWind(vec2 p){
  vec2 d = p - uTPos.xz;
  float r = length(d) + 0.01;
  float rc = uTR.x * 1.4 + 12.0;
  float v = r < rc ? r / rc : pow(rc / r, 0.67);
  vec2 dir = d / r;
  // Same profile as windAt in debris.ts, taken near the ground.
  float s = uTV.y * 0.85;
  vec2 w = (vec2(dir.y, -dir.x) * s - dir * s * 0.15 * uTV.z + uTMove) * v;
  if (uTRot.w > 0.01 && r < rc * 1.6) for (int i = 0; i < 6; i++){
    vec2 q = d - uSub[i].xy; float l = length(q) + 0.01, x = l / uSub[i].z;
    if (x < 5.0) w += vec2(q.y, -q.x) / l * s * 0.42 * uSub[i].w * (x < 1.0 ? x / (0.25 + 0.75 * x) : exp(-(x - 1.0) * 0.5) / x);
  }
  return uWind + uGust + w * uTR.w;
}
// How a plant sways: x from -1 to 1, y how fast that changes. A harder wind shakes it faster, but a rate that follows the wind cannot be multiplied by the time since the
// start: after ten minutes of play the least change of the wind would throw everything about. So there is a slow and a fast shake, and the wind says how much of each.
vec2 shake(float slow, float fast, float at, float sp){
  float k = smoothstep(8.0, 45.0, sp), a = uTime * slow + at, b = uTime * fast + at * 1.7;
  return vec2(mix(sin(a), sin(b), k), mix(cos(a) * slow, cos(b) * fast, k));
}
`;

/** Adds the storm uniforms to a built-in material's shader. */
export function linkStorm(shader: { uniforms: Record<string, THREE.IUniform> }) {
  Object.assign(shader.uniforms, {
    uHailG: U.uHailG, uStep: U.uStep, uTick: U.uTick, uLod: U.uLod,
    uTime: U.uTime, uTPos: U.uTPos, uTTop: U.uTTop, uTR: U.uTR, uTShape: U.uTShape, uTRot: U.uTRot, uTV: U.uTV, uLife: U.uLife, uSub: U.uSub, uEye: U.uEye, uWind: U.uWind, uWave: U.uWave, uGust: U.uGust, uTMove: U.uTMove, uWet: U.uWet, uPal: U.uPal, uGrow: U.uGrow, uVeg: U.uVeg,
  });
}

const NOISE3_FRAG = /* glsl */ `
precision highp float; precision highp int; in vec2 vUv; out vec4 outColor; uniform float uZ;
float h3(ivec3 c, int P, int s){
  ivec3 q = (c % P + P) % P;
  uint h = (uint(q.x) * 374761393u) ^ (uint(q.y) * 668265263u) ^ (uint(q.z) * 873357470u) ^ (uint(s) * 1442695040u);
  h = (h ^ (h >> 13u)) * 1274126177u;
  h = (h ^ (h >> 15u)) * 2246822519u;
  return float(h ^ (h >> 16u)) / 4294967296.0;
}
float val(vec3 p, int P){
  p *= float(P); ivec3 i = ivec3(floor(p)); vec3 f = fract(p), u = f * f * (3.0 - 2.0 * f);
  float c000 = h3(i, P, P), c100 = h3(i + ivec3(1, 0, 0), P, P);
  float c010 = h3(i + ivec3(0, 1, 0), P, P), c110 = h3(i + ivec3(1, 1, 0), P, P);
  float c001 = h3(i + ivec3(0, 0, 1), P, P), c101 = h3(i + ivec3(1, 0, 1), P, P);
  float c011 = h3(i + ivec3(0, 1, 1), P, P), c111 = h3(i + ivec3(1, 1, 1), P, P);
  return mix(mix(mix(c000, c100, u.x), mix(c010, c110, u.x), u.y), mix(mix(c001, c101, u.x), mix(c011, c111, u.x), u.y), u.z);
}
float worley(vec3 p, int P){
  p *= float(P); ivec3 i = ivec3(floor(p)); vec3 f = fract(p); float m = 9.0;
  for (int a = -1; a <= 1; a++) for (int b = -1; b <= 1; b++) for (int c = -1; c <= 1; c++){
    ivec3 o = ivec3(a, b, c);
    vec3 d = vec3(o) + vec3(h3(i + o, P, 11), h3(i + o, P, 23), h3(i + o, P, 37)) - f;
    m = min(m, dot(d, d));
  }
  return 1.0 - min(1.0, sqrt(m));
}
void main(){
  vec3 p = vec3(vUv, uZ);
  float v = val(p, 4) * 0.5 + val(p, 8) * 0.27 + val(p, 16) * 0.15 + val(p, 32) * 0.08;
  float w = worley(p, 4);
  outColor = vec4(clamp(v * 0.62 + w * 0.42, 0.0, 1.0), clamp(worley(p, 12), 0.0, 1.0), 0.0, 1.0);
}`;

/**
 * That noise for whatever lies on the ground, with `k` how often it repeats in a metre. Far off, one point of the picture covers many metres of ground, and picking one spot of
 * grain out of all those would make field edges, road edges and tones crawl as the view moves. So `grainFor` works out once how much ground a point covers, and finer grain than that is left out.
 */
export const GLSL_GRAIN = /* glsl */ `
float grainLod = 0.0;
void grainFor(vec2 p){ grainLod = log2(max(max(length(dFdx(p)), length(dFdy(p))), 1e-4) * 64.0) - 1.0; }
vec4 grainN(vec2 p, float k, float z){ return textureLod(uNoise3, vec3(p * k, z), grainLod + log2(k)); }`;

/** One slice of the noise, the one the road goes by for its puddles, so that whatever drives through them knows as well. */
const HOLLOW = new Uint8Array(64 * 64);
/** The same as `grainN(p, k, 0.75).r` close by. */
export function hollowAt(x: number, z: number) {
  const u = x * 64 - 0.5, v = z * 64 - 0.5, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, t = (p: number, q: number) => HOLLOW[(q & 63) * 64 + (p & 63)];
  return ((t(i, j) * (1 - a) + t(i + 1, j) * a) * (1 - b) + (t(i, j + 1) * (1 - a) + t(i + 1, j + 1) * a) * b) / 255;
}

/** Tiling 64^3 noise baked on the graphics card: R = billowy fbm, G = fine worley. With smaller copies of itself for the ground; the sky reads the full one, `airN` in atmos.glsl.ts. */
export function buildNoise3(r: THREE.WebGLRenderer) {
  const N = 64;
  const rt = new THREE.WebGL3DRenderTarget(N, N, N, {
    type: THREE.UnsignedByteType,
    format: THREE.RGFormat,
    depthBuffer: false,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    generateMipmaps: false,
  });
  rt.texture.wrapS = rt.texture.wrapT = rt.texture.wrapR = THREE.RepeatWrapping;
  const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const cam = new THREE.Camera();
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { uZ: { value: 0 } },
    vertexShader: 'in vec3 position; out vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: NOISE3_FRAG,
    depthTest: false,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  const scene = new THREE.Scene().add(mesh);
  for (let z = 0; z < N; z++) {
    // The smaller copies are made once, after the last slice.
    if (z === N - 1) rt.texture.generateMipmaps = true;
    mat.uniforms.uZ.value = (z + 0.5) / N;
    r.setRenderTarget(rt, z);
    r.render(scene, cam);
    // At 0.75 the card takes the middle between these two.
    if (z === 47 || z === 48) {
      const gl = r.getContext(), px = new Uint8Array(N * N * 4);
      gl.readPixels(0, 0, N, N, gl.RGBA, gl.UNSIGNED_BYTE, px);
      for (let i = 0; i < N * N; i++) HOLLOW[i] += px[i * 4] / 2;
    }
  }
  r.setRenderTarget(null);
  rt.texture.generateMipmaps = false;
  mat.dispose();
  geo.dispose();
  U.uNoise3.value = rt.texture;
}

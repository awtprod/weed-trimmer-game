import * as THREE from 'three';
import { clamp, lerp } from '../core/math';

/** Uniforms shared by every storm-aware shader (sky, funnel, grass, trees, rain). */
export const U = {
  uTime: { value: 0 },
  uNoise3: { value: null as THREE.Data3DTexture | null },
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
  /** The parent storm: x wall cloud radius, y base height, z base radius, w tail cloud length */
  uCell: { value: new THREE.Vector4(240, 400, 1000, 620) },
  /** What kind of storm it is, see forms.ts: x smooth tower 0..1, y clear slot 0..1, z screw thread 0..1, w cloud over the rain 0..1. */
  uForm: { value: new THREE.Vector4(0, 1, 0, 1) },
  /** The tower: x foot radius, y extra radius 600 m up, z plate height, w plate lip. */
  uTower: { value: new THREE.Vector4(400, 400, 150, 40) },
  /** x feeder arm, y rain hook, z hail in the core, w flanking towers, each 0..1. */
  uBands: { value: new THREE.Vector4(0.5, 0.4, 0.3, 0.8) },
  /** x how the tower spreads with height. */
  uCurve: { value: 1 },
  /** Lightning inside the cloud: xz where, y how wide, w how bright. */
  uGlow: { value: new THREE.Vector4(0, 400, 0, 0) },
  /** Second funnel: xy offset of its foot, z radius, w strength. */
  uTwin: { value: new THREE.Vector4(0, 0, 12, 0) },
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
  uCover: { value: 1 },
  uStormR: { value: 6500 },
  uFog: { value: 0.00022 },
  uRain: { value: 0 },
  /** 0..1: rain wrapped right round the tornado, hiding it. */
  uVeil: { value: 0 },
  uRainDir: { value: new THREE.Vector2(0.4, -0.9) },
  uWet: { value: 0 },
  /** The location's colours, crop heights and grass, see places.ts. */
  uPal: { value: Array.from({ length: 23 }, () => new THREE.Vector3(0.2, 0.2, 0.1)) },
  uGrow: { value: [1, 1, 1, 1, 1, 1] },
  uVeg: { value: new THREE.Vector4(1, 0.015, 0, 1) },
};

/** How far a funnel has leaned toward its top at a share t of its height: upright at the ground and again where it enters the cloud. leanAt and snakeAt match leanOf and snakeOf below. */
export const leanAt = (t: number) => t * (0.5 + t * (1.5 - t));
/** How far it snakes sideways there: most in its lower half, easing out well before the cloud so it never enters on an elbow. */
export const snakeAt = (t: number) => 4.3 * t * (1 - t) ** 1.5;

/** The funnel's centreline and radius, and the wind around it. */
export const GLSL_STORM = /* glsl */ `
uniform float uTime;
uniform vec3 uTPos;
uniform vec2 uTTop;
uniform vec4 uTR;
uniform vec4 uTShape;
uniform vec4 uTRot;
uniform vec4 uTV;
uniform vec4 uSub[6];
uniform float uEye;
uniform vec2 uWind; uniform vec2 uGust;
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
float funnelRadius(float h){
  float t = clamp(h / uTR.z, 0.0, 1.0);
  return mix(uTR.x * uTV.x, uTR.y, pow(t, uTRot.y));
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
`;

/** Adds the storm uniforms to a built-in material's shader. */
export function linkStorm(shader: { uniforms: Record<string, THREE.IUniform> }) {
  Object.assign(shader.uniforms, {
    uTime: U.uTime, uTPos: U.uTPos, uTTop: U.uTTop, uTR: U.uTR, uTShape: U.uTShape, uTRot: U.uTRot, uTV: U.uTV, uSub: U.uSub, uEye: U.uEye, uWind: U.uWind, uGust: U.uGust, uTMove: U.uTMove, uWet: U.uWet, uPal: U.uPal, uGrow: U.uGrow, uVeg: U.uVeg,
  });
}

/** Tiling 64^3 noise: R = billowy fbm, G = fine worley. */
export function buildNoise3() {
  const N = 64;
  const data = new Uint8Array(N * N * N * 2);
  const h3 = (x: number, y: number, z: number, s: number) => {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647 - 1274126177) ^ Math.imul(s, 1442695040);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h = Math.imul(h ^ (h >>> 15), 2246822519);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const val = (x: number, y: number, z: number, P: number) => {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const f = (t: number) => t * t * (3 - 2 * t);
    const u = f(x - xi), v = f(y - yi), w = f(z - zi);
    const g = (a: number, b: number, c: number) => h3((xi + a) % P, (yi + b) % P, (zi + c) % P, P);
    return lerp(
      lerp(lerp(g(0, 0, 0), g(1, 0, 0), u), lerp(g(0, 1, 0), g(1, 1, 0), u), v),
      lerp(lerp(g(0, 0, 1), g(1, 0, 1), u), lerp(g(0, 1, 1), g(1, 1, 1), u), v), w);
  };
  const worley = (x: number, y: number, z: number, P: number) => {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    let m = 9;
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (let c = -1; c <= 1; c++) {
          const cx = (xi + a + P) % P, cy = (yi + b + P) % P, cz = (zi + c + P) % P;
          const dx = xi + a + h3(cx, cy, cz, 11) - x;
          const dy = yi + b + h3(cx, cy, cz, 23) - y;
          const dz = zi + c + h3(cx, cy, cz, 37) - z;
          m = Math.min(m, dx * dx + dy * dy + dz * dz);
        }
    return 1 - Math.min(1, Math.sqrt(m));
  };
  let o = 0;
  for (let z = 0; z < N; z++)
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const s = (P: number) => [(x / N) * P, (y / N) * P, (z / N) * P] as const;
        const v = val(...s(4), 4) * 0.5 + val(...s(8), 8) * 0.27 + val(...s(16), 16) * 0.15 + val(...s(32), 32) * 0.08;
        const w = worley(...s(4), 4);
        data[o++] = Math.round(clamp(v * 0.62 + w * 0.42, 0, 1) * 255);
        data[o++] = Math.round(clamp(worley(...s(12), 12), 0, 1) * 255);
      }
  const t = new THREE.Data3DTexture(data, N, N, N);
  t.format = THREE.RGFormat;
  t.type = THREE.UnsignedByteType;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  U.uNoise3.value = t;
}

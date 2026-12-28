import * as THREE from 'three';
import { clamp, noise2 } from '../core/math';
import { TELL_FRAGMENT, TELL_PIECE, TELL_VERTEX } from '../render/steady';
import { linkStorm, U } from '../storm/shared';
import { Flap, flapCode, GIVE, GIVE_NOW, GLSL_GIVE, SWAY } from './sway';
import { GLSL_SURF, Surfaces, TEX_METAL, TEX_ROUGH, TEX_SCALE, Tex } from './textures';
import { HALF } from './roads';
import { rimGeo, tyreGeo } from './shapes';

export type Prim = 'box' | 'cyl' | 'prism' | 'ball' | 'cone' | 'rock' | 'tyre' | 'rim';
export const PRIMS: Prim[] = ['box', 'cyl', 'prism', 'ball', 'cone', 'rock', 'tyre', 'rim'];

function prismGeo() {
  // Gable wedge: 1 wide (x), 1 tall (y), ridge along z.
  const s = new THREE.Shape([new THREE.Vector2(-0.5, -0.5), new THREE.Vector2(0.5, -0.5), new THREE.Vector2(0, 0.5)]);
  const g = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false });
  g.translate(0, 0, -0.5);
  return g;
}
/** A boulder: a rough ball with flat faces, no two the same way up. */
function rockGeo() {
  const g = new THREE.IcosahedronGeometry(0.5, 1), p = g.getAttribute('position'), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); v.multiplyScalar(0.72 + 0.62 * noise2(v.x * 3.7 + 9, v.y * 3.1 + v.z * 4.3 + 5)); p.setXYZ(i, v.x, v.y, v.z); }
  g.computeVertexNormals();
  return g;
}
/** Notes on each side corner of a cylinder or cone how far round it is, so a texture can be wrapped about it instead of being thrown on from the side. */
function wrapped(g: THREE.BufferGeometry, code: number) {
  const n = g.getAttribute('normal'), uv = g.getAttribute('uv'), face = new Float32Array(n.count * 3);
  for (let i = 0; i < n.count; i++) if (Math.abs(n.getY(i)) < 0.95) face[i * 3] = code + uv.getX(i); else face[i * 3 + 1] = n.getY(i);
  g.setAttribute('aFace', new THREE.BufferAttribute(face, 3));
  return g;
}
const CYL = 10, CONE = 20;
export const GEO: Record<Prim, THREE.BufferGeometry> = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: wrapped(new THREE.CylinderGeometry(0.5, 0.5, 1, 14, 1), CYL),
  prism: prismGeo(),
  ball: new THREE.SphereGeometry(0.5, 12, 8),
  cone: wrapped(new THREE.CylinderGeometry(0.02, 0.5, 1, 14, 1), CONE),
  rock: rockGeo(),
  tyre: tyreGeo(),
  rim: rimGeo(),
};
/** Rounder ones for what is big enough to show its corners: silos, bales, tanks, the water tower. */
const ROUND: Partial<Record<Prim, THREE.BufferGeometry>> = {
  cyl: wrapped(new THREE.CylinderGeometry(0.5, 0.5, 1, 36, 1), CYL),
  ball: new THREE.SphereGeometry(0.5, 32, 20),
  cone: wrapped(new THREE.CylinderGeometry(0.02, 0.5, 1, 36, 1), CONE),
};

/** Size of the main picture, so thin things can be kept from falling between its pixels. */
export const WIRE_VIEW = { value: new THREE.Vector2(1280, 720) };

/** Surface material shared by every static and flying piece. UVs are in metres, so any size of part tiles correctly. */
export function partMaterial(tex: Surfaces, low = false) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0 });
  const normFar = low ? '85.0' : '165.0';
  const normFade = low ? '75.0' : '140.0';
  m.onBeforeCompile = (s) => {
    linkStorm(s);
    s.uniforms.uSurf = { value: tex.col };
    s.uniforms.uSurfN = { value: tex.nrm };
    s.uniforms.uView = WIRE_VIEW;
    s.uniforms.uNoise3 = U.uNoise3;
    s.uniforms.uHorizon = U.uHorizon;
    s.uniforms.uCloudDark = U.uCloudDark;
    s.uniforms.uCloudLight = U.uCloudLight;
    s.uniforms.uScaleL = { value: TEX_SCALE };
    s.uniforms.uRoughL = { value: TEX_ROUGH };
    s.uniforms.uMetalL = { value: TEX_METAL };
    s.uniforms.uNightLights = NIGHT;
    Object.assign(s.uniforms, SWAY);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec2 iSurf; attribute vec3 aFace; flat varying float vLayer; flat varying float vEmis; varying vec2 vSuv; flat varying vec3 vPane; varying vec3 vWp; varying float vUpN; uniform float uScaleL[16]; uniform vec2 uView; uniform float uTime;${TELL_VERTEX}${TELL_PIECE}${GLSL_GIVE}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vec3 psc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
// Far off, a strut thinner than a pixel would break into dashes: it is drawn about a pixel wide instead.
{ float px = min(1.7 * distance(instanceMatrix[3].xyz, cameraPosition) / (projectionMatrix[1][1] * uView.y), 0.45); transformed *= mix(vec3(1.0), max(vec3(1.0), px / max(psc, vec3(1e-3))), step(vec3(0.045), psc)); }
vec3 pm = position * psc; vec3 fn = dot(aFace, aFace) > 0.5 ? aFace : normal, an = abs(fn);
vLayer = iSurf.x; vEmis = iSurf.y; vWp = (instanceMatrix * vec4(position, 1.0)).xyz; vUpN = normalize(mat3(instanceMatrix) * (normal / (psc * psc))).y;
vPane = vec3(an.z > 0.5 ? psc.x : psc.z, psc.y, fract(sin(dot(instanceMatrix[3].xyz, vec3(12.9, 4.1, 78.2))) * 43758.5));
int li = int(iSurf.x + 0.5);
if (aFace.x > 5.0 && li < 12) {
  // Whole repeats round anything big, so there is no seam. Sheet steel on a tank or a pipe has its ridges running round it, and on a pointed roof running to the top.
  float n = 1.5708 * (psc.x + psc.z) / uScaleL[li]; if (n > 0.75) n = floor(n + 0.5);
  vec2 w = vec2((aFace.x - (aFace.x > 15.0 ? 20.0 : 10.0)) * n, pm.y / uScaleL[li]); vSuv = (li == 4 && aFace.x < 15.0 ? w.yx : w) + fract(vec2(instanceMatrix[3].x, instanceMatrix[3].z) * 0.37);
} else if (li >= 12) vSuv = an.z > 0.5 ? position.xy * vec2(sign(fn.z), 1.0) + 0.5 : an.x > 0.5 ? vec2(-position.z * sign(fn.x), position.y) + 0.5 : vec2(0.02);
else { vec2 q = an.y > 0.72 ? pm.xz : an.x > an.z ? pm.zy : pm.xy; vSuv = q / uScaleL[li] + fract(vec2(instanceMatrix[3].x, instanceMatrix[3].z) * 0.37); }
if (li == 10) vSuv.y *= 0.4; // the grain of a post is drawn out
vec3 at = vec3(0.0), gone = vec3(0.0);${GIVE_NOW(true)}
if (gone != vec3(0.0)) tell(at, gone); else tellPiece((instanceMatrix * vec4(transformed, 1.0)).xyz);`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
precision highp sampler3D; ${TELL_FRAGMENT} uniform sampler3D uNoise3; uniform float uWet; uniform vec3 uHorizon; uniform vec3 uCloudDark; uniform vec3 uCloudLight;
${GLSL_SURF}
flat varying float vLayer; flat varying float vEmis; varying vec2 vSuv; flat varying vec3 vPane; varying vec3 vWp; varying float vUpN; uniform float uRoughL[16]; uniform float uMetalL[16]; uniform float uNightLights;
vec3 roomLit;
float h1(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// A box-shaped room behind the glass, so windows have depth when you drive past.
vec3 room(vec2 at, vec3 d, float seed, bool shop){
  vec3 R = shop ? vec3(max(vPane.x, 4.0), 3.2, 7.0) : vec3(3.8, 2.6, 4.2);
  vec3 o = vec3(at.x, at.y + (shop ? 0.1 : 0.05), 0.0);
  d.z = max(d.z, 0.05);
  vec2 dq = (step(0.0, d.xy) * 2.0 - 1.0) * max(abs(d.xy), 1e-4);
  vec3 t3 = vec3(((d.x >= 0.0 ? 0.5 : -0.5) * R.x - o.x) / dq.x, ((d.y >= 0.0 ? 0.5 : -0.5) * R.y - o.y) / dq.y, R.z / d.z);
  float t = min(t3.x, min(t3.y, t3.z)); vec3 h = o + d * t;
  vec3 wall = mix(vec3(0.62, 0.55, 0.42), mix(vec3(0.42, 0.5, 0.48), vec3(0.58, 0.40, 0.33), step(0.66, seed)), step(0.33, seed));
  vec3 c;
  if (t == t3.y) c = d.y > 0.0 ? vec3(0.72) + (shop ? 1.2 * step(0.42, fract(h.z * 0.55)) * step(abs(fract(h.x * 0.45) - 0.5), 0.1) : 0.0) : vec3(0.30, 0.21, 0.14) * (0.8 + 0.3 * step(0.5, fract(h.x * 3.0)));
  else {
    vec2 q = t == t3.z ? h.xy : h.zy; float lv = (q.y + R.y * 0.5);
    c = wall * (0.9 + 0.1 * step(0.5, fract(q.x * 2.0)));
    if (shop) {
      // Stock differs by shop: goods on shelves, clothes on rails, framed pieces, or a counter and menu board.
      float kind = floor(seed * 4.0);
      if (kind < 1.0) { vec2 g = vec2(q.x * 7.0, lv * 3.1); vec2 id = floor(g) + seed * 31.0; vec2 f = fract(g);
        if (lv < 2.3) c = f.y > 0.9 ? vec3(0.42, 0.36, 0.28) : f.y < 0.3 + 0.5 * h1(id + 3.0) && abs(f.x - 0.5) < 0.3 + 0.18 * h1(id + 8.0) ? mix(vec3(0.34), vec3(h1(id), h1(id + 5.0), h1(id + 9.0)), 0.4) * (0.3 + 0.9 * h1(id + 2.0)) : vec3(0.09); }
      else if (kind < 2.0) { float x = q.x * 9.0; float id = floor(x) + seed * 17.0; float len = 0.55 + 0.5 * h1(vec2(id, 2.0));
        if (lv < 1.75 && lv > 1.75 - len) c = mix(vec3(0.3), vec3(h1(vec2(id, 1.0)), h1(vec2(id, 5.0)), h1(vec2(id, 7.0))), 0.5) * (0.35 + 0.5 * sin(fract(x) * 3.14)); else if (abs(lv - 1.78) < 0.025) c = vec3(0.12); }
      else if (kind < 3.0) { vec2 g = vec2(q.x / 1.5, (lv - 0.9) / 1.3); vec2 id = floor(g); vec2 f = abs(fract(g) - 0.5); if (id.y == 0.0 && f.x < 0.34 && f.y < 0.36) c = f.x > 0.31 || f.y > 0.32 ? vec3(0.1, 0.07, 0.04) : mix(vec3(0.2, 0.28, 0.3), vec3(0.5, 0.42, 0.3), h1(id + seed)) * (0.7 + 0.6 * f.y); if (lv < 0.8) c = vec3(0.26, 0.17, 0.1); }
      else { if (lv < 1.1) c = vec3(0.3, 0.19, 0.11) * (0.8 + 0.3 * step(0.06, abs(fract(q.x) - 0.5))); else if (lv > 1.8 && lv < 2.7 && abs(fract(q.x / 2.4) - 0.5) < 0.42) c = vec3(0.04) + 0.3 * step(0.6, fract(lv * 8.0)) * step(0.35, h1(floor(vec2(q.x * 12.0, lv * 8.0)))); }
    }
    else { if (lv < 0.12) c = vec3(0.75);
      vec2 g = vec2(q.x - (seed - 0.5) * 1.6, lv - 1.55); if (abs(g.x) < 0.42 && abs(g.y) < 0.3) c = abs(g.x) > 0.36 || abs(g.y) > 0.24 ? vec3(0.16, 0.1, 0.06) : mix(vec3(0.25, 0.36, 0.42), vec3(0.45, 0.42, 0.25), step(g.y, -0.04 + 0.05 * sin(g.x * 9.0)));
      if (lv < 0.85 && abs(q.x + (seed - 0.5)) < 0.95) c = vec3(0.22, 0.17, 0.2) * (lv > 0.45 ? 1.25 : 0.8); }
  }
  // Daylight falls off with distance from the window.
  roomLit = c * mix(1.0, 0.5, clamp(t / R.z, 0.0, 1.0));
  return c * 0.30 * exp(-h.z * 0.42);
}`)
      .replace('#include <map_fragment>', `int li = int(vLayer + 0.5); vec4 sn = sNrm(vSuv, vLayer);
vec3 sc = sCol(vSuv, vLayer); bool glass = (li == 12 || li == 14) && sn.w < (li == 14 && fract(vPane.z * 17.0 + floor(vSuv.x * 3.0) * 0.38) > 0.4 ? 0.84 : 0.5); // see textures.ts for what is stuck on a shop's panes
float grime = 0.0;
if (glass) diffuseColor.rgb = vec3(0.02);
else {
  diffuseColor.rgb *= sc * (li < 12 ? 0.92 : 1.0);
  // Under a grey sky the grooves between the ribs of sheet steel are what shows that it is steel.
  if (li == 4) diffuseColor.rgb *= 0.76 + 0.3 * sn.w;
  // Weather: streaks and patches in world space, so long walls never look tiled.
  float g1 = texture(uNoise3, vWp * 0.045).r, g2 = texture(uNoise3, vec3(vWp.x + vWp.z, vWp.y * 0.12, vWp.x - vWp.z) * 0.19).r;
  grime = clamp((g1 - 0.42) * 1.3 + (g2 - 0.45) * 1.1, -0.3, 0.75);
  diffuseColor.rgb *= 1.0 - (li == 0 ? 0.18 : 0.45) * grime;
  // Poured slabs are scored into squares.
  if (li == 6 && vUpN > 0.8) { vec2 q = abs(fract(vWp.xz / 1.52) - 0.5) * 1.52; vec2 fw = fwidth(vWp.xz) + 1e-4; vec2 g = 1.0 - smoothstep(vec2(0.012), vec2(0.012) + fw, 0.76 - q); diffuseColor.rgb *= 1.0 - 0.5 * max(g.x, g.y) * clamp(0.05 / max(fw.x, fw.y), 0.0, 1.0);
    vec2 id = floor(vWp.xz / 1.52 + 0.5); diffuseColor.rgb *= 0.9 + 0.16 * h1(id); }
}
diffuseColor.rgb *= 1.0 - (glass ? 0.0 : 0.3 * uWet);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = glass ? 0.05 : clamp(uRoughL[li] * (li < 12 ? 0.62 + 0.55 * sn.z : 1.0) - 0.28 * uWet, 0.12, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = uMetalL[li];')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
vec3 inside = vec3(0.0);
{ float pdist = length(vViewPosition);
  if (glass || pdist < ${normFar}) {
    vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition); vec2 st0 = dFdx(vSuv), st1 = dFdy(vSuv);
    vec3 q1p = cross(q1, normal), q0p = cross(normal, q0);
    vec3 T = q1p * st0.x + q0p * st1.x, B = q1p * st0.y + q0p * st1.y; float dt = max(dot(T, T), dot(B, B));
    if (dt > 0.0 && (!glass || min(dot(T, T), dot(B, B)) > 0.0)) {
      if (glass) {
        vec3 v = normalize(-vViewPosition), t1 = normalize(T), b1 = normalize(B); bool shop = li == 14;
        inside = room((vSuv - 0.5) * vPane.xy, vec3(dot(v, t1), dot(v, b1), -dot(v, normal)), vPane.z, shop);
        // Blinds or curtains on some house windows.
        if (!shop) { float k = fract(vPane.z * 7.0); float down = k < 0.45 ? 0.25 + 1.2 * k : 0.12; vec2 w = vSuv;
          if (w.y > 1.0 - down) { float sl = fract(w.y * vPane.y * 18.0); inside = vec3(0.30, 0.29, 0.26) * (0.55 + 0.45 * sl); roomLit = inside * 1.6; }
          else if (k > 0.6 && abs(w.x - 0.5) > 0.3) { inside = mix(vec3(0.30, 0.27, 0.22), vec3(0.2, 0.26, 0.3), step(0.8, k)) * (0.65 + 0.35 * sin(w.x * 90.0)); roomLit = inside * 1.5; } }
      } else { float s1 = inversesqrt(dt) * clamp(1.15 - pdist / ${normFade}, 0.0, 1.0) * (li == 13 || li == 15 ? 0.8 : 1.0);
        vec3 face0 = normal; normal = normalize(T * (sn.x * s1) + B * (sn.y * s1) + normal * sqrt(max(0.0, 1.0 - min(1.0, dot(sn.xy, sn.xy)))));
        // The far side of a rib is out of sight. Lit as if it could be seen, it would shine like a mirror.
        normal = normalize(mix(face0, normal, smoothstep(0.0, 0.3, dot(normal, normalize(vViewPosition))))); }
    }
  } }`)
      .replace('#include <emissivemap_fragment>', `if (glass) { vec3 rv = reflect(-normalize(vViewPosition), normal); float up = (vec4(rv, 0.0) * viewMatrix).y; float fz = 0.09 + 0.91 * pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 4.0);
  float sw = texture(uNoise3, vec3((vec4(rv, 0.0) * viewMatrix).xz * 0.55, 0.4)).r; 
  // Across the way stand trees and roofs, so the sky ends in a ragged line and not at a ruled horizon.
  vec3 rw = (vec4(rv, 0.0) * viewMatrix).xyz; vec2 ra = normalize(rw.xz + 1e-4); float roof = 0.02 + 0.2 * texture(uNoise3, vec3(ra * 0.9, 0.7)).r + 0.07 * texture(uNoise3, vec3(ra * 4.1, 0.2)).r, sees = smoothstep(roof - 0.012, roof + 0.03, up);
  vec3 sky = mix(uHorizon * 0.18, mix(uHorizon, mix(uCloudDark, uCloudLight, smoothstep(0.35, 0.65, sw)), smoothstep(0.02, 0.3, up)), sees); totalEmissiveRadiance += sky * fz * 0.9; inside *= 1.0 - fz; }
if (glass) totalEmissiveRadiance += inside * (1.0 - 0.75 * uNightLights) * 0.8 + (vEmis > 0.0 ? roomLit * vec3(1.0, 0.72, 0.38) * uNightLights * vEmis * 1.6 : vec3(0.0));
else if (vEmis > 0.0 && li != 12 && li != 14) totalEmissiveRadiance += diffuseColor.rgb * mix(0.5, 2.2, uNightLights) * vEmis;`)
      // The sun on a tin roof glints. Without a limit the glint overflows and burns a white hole in the picture.
      .replace('#include <opaque_fragment>', 'outgoingLight = min(outgoingLight, vec3(2.6));\n#include <opaque_fragment>')
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\nif (vGo != vec2(0.0)) gl_FragColor.a = told();');
  };
  m.customProgramCacheKey = () => (low ? 'parts-low' : 'parts');
  return m;
}
/** For their shadows, which give with them. */
export function partDepth() {
  const d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  d.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, SWAY, { uTime: U.uTime });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nuniform float uTime;${GLSL_GIVE}`).replace('#include <begin_vertex>', `#include <begin_vertex>\nvec3 psc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));${GIVE_NOW(false)}`);
  };
  d.customProgramCacheKey = () => 'partD';
  return d;
}
export const NIGHT = { value: 0 };

export interface Part {
  prim: Prim;
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  size: THREE.Vector3;
  color: THREE.Color;
  tex: Tex;
  emis: number;
  /** Wind speed (m/s) it takes to tear this piece off. */
  hold: number;
  /** How it is fixed: along one edge, or not at all but to a hub. Anything else only rattles, this far, metres. */
  flap?: Flap | 'whirl';
  shake?: number;
  /** What it is a part of. */
  of?: Structure;
  mesh?: THREE.InstancedMesh;
  index: number;
  live: boolean;
}

const REGION = 384;
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion(), _t = new THREE.Quaternion(), _v = new THREE.Vector3(), _w = new THREE.Vector3();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

/** Collects parts, then builds one instanced mesh per primitive per map region so off-screen regions are culled. */
export class PartField {
  readonly group = new THREE.Group();
  private pending = new Map<string, Part[]>();
  count = 0;
  /** How many things have been started on. */
  made = 0;
  private readonly depth = partDepth();
  /** Every batch. Only those near enough to draw are hung in the scene, because just walking past the rest costs time in every pass. */
  readonly meshes: THREE.InstancedMesh[] = [];
  /** Middle, radius and reach of each batch. */
  private spots = new Float32Array(0);
  constructor(readonly mat: THREE.Material, private low = false) {}

  add(p: Part) {
    // Wire and small fittings go in batches of their own, which stop being drawn where they could no longer be seen.
    const { x, y, z } = p.size, big = Math.max(x, y, z), mid = x + y + z - big - Math.min(x, y, z), reach = mid < 0.045 ? 260 : big < 1.8 ? 650 : 0;
    const round = !this.low && Math.max(x, z) > 0.9 && p.prim in ROUND ? 1 : 0;
    const k = `${p.prim}|${Math.floor((p.pos.x + HALF) / REGION)}|${Math.floor((p.pos.z + HALF) / REGION)}|${reach}|${round}`;
    const a = this.pending.get(k);
    if (a) a.push(p);
    else this.pending.set(k, [p]);
    this.count++;
    return p;
  }

  build() {
    for (const [k, parts] of this.pending) {
      const [prim, , , reach, round] = k.split('|') as [Prim, ...string[]];
      const geo = (+round ? ROUND[prim]! : GEO[prim]).clone();
      const surf = new Float32Array(parts.length * 2), sway = new Float32Array(parts.length * 4);
      let gives = false;
      const mesh = new THREE.InstancedMesh(geo, this.mat, parts.length);
      const box = new THREE.Box3();
      parts.forEach((p, i) => {
        p.mesh = mesh;
        p.index = i;
        mesh.setMatrixAt(i, _m.compose(p.pos, p.quat, p.size));
        mesh.setColorAt(i, p.color);
        surf[i * 2] = p.tex;
        surf[i * 2 + 1] = p.emis;
        if (p.of && GIVE[p.of.gives]) {
          gives = true;
          sway.set([p.of.id + 1, flapCode(p.flap), p.hold, typeof p.flap === 'object' ? p.flap.far : (p.shake ?? 0)], i * 4);
        }
        box.expandByPoint(p.pos);
      });
      geo.setAttribute('iSway', new THREE.InstancedBufferAttribute(sway, 4));
      if (gives) mesh.customDepthMaterial = this.depth;
      geo.setAttribute('iSurf', new THREE.InstancedBufferAttribute(surf, 2));
      mesh.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      mesh.boundingSphere.radius += 14;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.userData.reach = +reach ? (this.low ? Math.round(+reach * 0.65) : +reach) : 1e9;
      mesh.matrixWorldAutoUpdate = false;
      this.meshes.push(mesh);
    }
    this.spots = new Float32Array(this.meshes.flatMap((m) => { const b = m.boundingSphere!; return [b.center.x, b.center.z, b.radius, m.userData.reach]; }));
    this.pending.clear();
  }

  /** Only what has changed is sent to the card: a batch can be thousands of pieces, and in a storm several change every frame. */
  private put(p: Part, m: THREE.Matrix4) {
    if (!p.mesh) return;
    const a = p.mesh.instanceMatrix;
    p.mesh.setMatrixAt(p.index, m);
    a.addUpdateRange(p.index * 16, 16);
    a.needsUpdate = true;
  }
  hide(p: Part) {
    p.live = false;
    this.put(p, ZERO);
  }
  show(p: Part) {
    p.live = true;
    this.put(p, _m.compose(p.pos, p.quat, p.size));
  }
  /** Turns a door about its hinge, `k` of the way open. */
  swing({ part: p, edge, axis, far }: Leaf, k: number) {
    if (!p.live) return;
    _q.copy(p.quat).multiply(_t.setFromAxisAngle(axis, far * k));
    _v.copy(edge).applyQuaternion(p.quat).add(p.pos).sub(_w.copy(edge).applyQuaternion(_q));
    this.put(p, _m.compose(_v, _q, p.size));
  }
  cull(cam: THREE.Vector3, max: number, frustum?: THREE.Frustum) {
    const near = this.group.children, S = this.spots, { x, z } = cam;
    near.length = 0;
    for (let i = 0, k = 0; i < this.meshes.length; i++, k += 4) {
      const dx = S[k] - x, dz = S[k + 1] - z, reach = Math.min(max, S[k + 3]) + S[k + 2], d2 = dx * dx + dz * dz;
      if (d2 >= reach * reach) continue;
      const o = this.meshes[i];
      const shR = 72 + S[k + 2];
      const shadow = d2 < shR * shR;
      if (!shadow && frustum && !frustum.intersectsSphere(o.boundingSphere!)) continue;
      o.castShadow = shadow && (!this.low || S[k + 3] > 300);
      near.push(o);
    }
  }
}

export interface Collider {
  x: number; z: number; y0: number; y1: number;
  /** Half extents; a circle when hz is 0 (hx is the radius). */
  hx: number; hz: number; c: number; s: number;
  /** Soft things break and slow the truck; hard things stop it. */
  mass: number;
  owner: Structure;
  on: boolean;
}
/** One wing of a door: where its hinge is and which way that points, in the piece's own directions, and how far it opens, radians. */
export interface Leaf { part: Part; edge: THREE.Vector3; axis: THREE.Vector3; far: number }
/** A way in for people. `way` goes from outside to inside, with `y` the height of the floor there. */
export interface Door { s: Structure; leaves: Leaf[]; way: THREE.Vector3[]; open: number; busy: number }
export interface Structure {
  kind: string;
  /** Its number in this place, which way it faces, and which kind of thing in sway.ts it gives to the wind like. */
  id: number;
  rot: number;
  gives: string;
  x: number; z: number; y: number; r: number;
  parts: Part[];
  colliders: Collider[];
  alive: number;
  touched: boolean;
  door?: Door;
  /** The wind that takes its weakest piece, m/s. Looked up again when something has gone. */
  weak?: number;
  /** Built the first time something heavy gets near. */
  panels?: import('./panels').Panel[];
  /** Hook run once when the storm or the truck takes it apart. */
  onBreak?: () => void;
}

/** How a part is turned, lit and held on. */
export interface Fixed { rx?: number; ry?: number; rz?: number; emis?: number; hold?: number; flap?: Flap | 'whirl'; shake?: number }
/** Places parts in a building's own local frame. */
export class Builder {
  readonly st: Structure;
  private q = new THREE.Quaternion();
  private up = new THREE.Vector3(0, 1, 0);
  constructor(readonly field: PartField, kind: string, readonly x: number, public y: number, readonly z: number, readonly rot: number, r: number, gives = kind) {
    this.q.setFromAxisAngle(this.up, rot);
    this.st = { kind, id: field.made++, rot, gives, x, z, y, r, parts: [], colliders: [], alive: 0, touched: false };
  }
  /** Stands on the ground the way it slopes there, on wheels `side` to the left and right at `z0` and at `z1`. Comes before the parts. */
  lie(ground: (x: number, z: number) => number, side: number, z0: number, z1: number) {
    const c = Math.cos(this.rot), s = Math.sin(this.rot), at = (x: number, z: number) => ground(this.x + x * c + z * s, this.z - x * s + z * c);
    const a = at(-side, z0), b = at(side, z0), d = at(-side, z1), e = at(side, z1), ahead = (d + e - a - b) / 2 / (z1 - z0);
    this.st.y = this.y = (a + b) / 2 - z0 * ahead;
    const X = new THREE.Vector3(c, (b - a + e - d) / 4 / side, -s).normalize(), Z = new THREE.Vector3(s, ahead, c), Y = Z.cross(X).clone().normalize();
    this.q.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z.crossVectors(X, Y)));
    return this;
  }
  add(prim: Prim, x: number, y: number, z: number, w: number, h: number, d: number, tex: Tex, color: THREE.ColorRepresentation, o: Fixed = {}) {
    const pos = new THREE.Vector3(x, y, z).applyQuaternion(this.q);
    pos.x += this.x;
    pos.y += this.y;
    pos.z += this.z;
    const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0, 'YXZ')).premultiply(this.q);
    const p = this.field.add({
      prim, pos, quat, size: new THREE.Vector3(w, h, d), color: new THREE.Color(color), tex, emis: o.emis ?? 0, hold: o.hold ?? clamp(62 - y * 2.2, 30, 62), flap: o.flap, shake: o.shake ?? (tex === Tex.Brick || tex === Tex.Concrete ? 0.004 : 0.012), of: this.st, index: 0, live: true,
    });
    this.st.parts.push(p);
    this.st.alive++;
    return p;
  }
  box(x: number, y: number, z: number, w: number, h: number, d: number, tex: Tex, color: THREE.ColorRepresentation, o: Fixed = {}) {
    return this.add('box', x, y, z, w, h, d, tex, color, o);
  }
  /** Makes a door of one piece or two, hung on its outer edge `side` (-1 left, 1 right), with the way in from outside: across, up and out from the middle. Behind it is dark. */
  door(leaves: [part: Part, side: number, far: number, flat?: boolean][], way: [x: number, y: number, z: number][]) {
    this.st.door = {
      s: this.st, open: 0, busy: 0,
      leaves: leaves.map(([part, side, far, flat]) => ({ part, far: far * (flat ? -side : side), edge: new THREE.Vector3((side * part.size.x) / 2, 0, 0), axis: flat ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0) })),
      way: way.map(([x, y, z]) => new THREE.Vector3(x, 0, z).applyQuaternion(this.q).add(new THREE.Vector3(this.x, this.y + y, this.z))),
    };
  }
  collide(x: number, z: number, hx: number, hz: number, y1: number, mass: number) {
    const v = new THREE.Vector3(x, 0, z).applyQuaternion(this.q);
    this.st.colliders.push({ x: v.x + this.x, z: v.z + this.z, y0: this.y - 1, y1: this.y + y1, hx, hz, c: Math.cos(this.rot), s: Math.sin(this.rot), mass, owner: this.st, on: true });
  }
}

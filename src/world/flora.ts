import * as THREE from 'three';
import { clamp, hypot, Rng, smooth, SpatialHash } from '../core/math';
import { GLSL_STORM, linkStorm, U } from '../storm/shared';
import { windAt } from './debris';
import { Land } from './land';
import { GLSL_LAND } from './terrain';
import { shadeByCorner, SUN_R, THIN_SHADOW } from './textures';
import { DITHER, TELL_DOTS, TELL_FRAGMENT, TELL_PIECE, TELL_VERTEX } from '../render/steady';
import { GLSL_BREAK } from './fracture';
import { forSun, inSun, share, type Lit } from './flock';

const _box = new THREE.Box3();
const _bMin = new THREE.Vector3();
const _bMax = new THREE.Vector3();
const _fm = new THREE.Matrix4();
const _fq = new THREE.Quaternion();
const _fUp = new THREE.Vector3(0, 1, 0);
const _fp = new THREE.Vector3();
const _fs = new THREE.Vector3();

interface GrassLayer {
  span: number;
  n: number;
  tileSize: number;
  perTile: number;
  geo: THREE.InstancedBufferGeometry;
  mesh: THREE.Mesh;
  uCam: { value: THREE.Vector2 };
  /** Corners of the tiles in view, nearest first. */
  uTile: { value: Float32Array };
  uPer: { value: number };
}
const _near: { x: number; z: number; d: number }[] = [];

/** Grass, wheat and corn from one instanced clump. The field map decides height, colour and shape. */
export class Grass {
  readonly group = new THREE.Group();
  private layers: GrassLayer[] = [];
  private land: Land;
  /** Fresh holes in the ground close by, where nothing grows: x, z and the square of how wide. */
  readonly holes = { value: Array.from({ length: 4 }, () => new THREE.Vector3()) };

  constructor(land: Land, density: number, private low = false) {
    this.land = land;
    if (density <= 0) return;
    this.layer(land, Math.round(58000 * density), 74, 6, 1);
    this.layer(land, Math.round(56000 * density), 200, 6, 0);
  }

  /** Clumps as crossed pictures of real grass, bent by the wind. `segs` 0 is the far ring: wider clumps with nothing to bend but the top. */
  private layer(land: Land, count: number, span: number, n: number, segs: number) {
    const r = new Rng(9);
    const pos: number[] = [], idx: number[] = [], aux: number[] = [];
    const far = segs === 0, rows = Math.max(1, segs);
    for (let q = 0; q < 2; q++) {
      const a = q * 1.75 + 0.3, ca = Math.cos(a), sa = Math.sin(a), base = pos.length / 3, lean = q ? 0.16 : -0.16;
      for (let k = 0; k <= rows; k++) {
        const t = k / rows;
        for (const x of [-0.5, 0.5]) { pos.push(x * ca + sa * lean * t, t, x * sa - ca * lean * t); aux.push(x + 0.5, q); }
        if (k < rows) idx.push(base + k * 2, base + k * 2 + 1, base + k * 2 + 2, base + k * 2 + 1, base + k * 2 + 3, base + k * 2 + 2);
      }
    }
    const perTile = Math.max(1, Math.round(count / (n * n)));
    const tileSize = span / n;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setAttribute('aT', new THREE.Float32BufferAttribute(aux, 2));
    g.setIndex(idx);
    // The whole ring is one draw. Every tile in view uses the same list of clumps, shuffled by where the tile is.
    const wide = 128, rnd = new Float32Array(wide * Math.ceil(perTile / wide) * 4);
    for (let i = 0; i < perTile * 4; i++) rnd[i] = r.next();
    const luck = new THREE.DataTexture(rnd, wide, rnd.length / wide / 4, THREE.RGBAFormat, THREE.FloatType);
    luck.needsUpdate = true;
    g.instanceCount = 0;
    const uCam = { value: new THREE.Vector2() }, uTile = { value: new Float32Array(n * n * 2) }, uPer = { value: perTile };
    g.addEventListener('dispose', () => luck.dispose());
    const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
    // Both rings are written by the same lines below with other numbers in them, which on its own looks like one and the same shader.
    m.customProgramCacheKey = () => `grass-${span}-${this.low ? 1 : 0}`;
    m.onBeforeCompile = (s) => {
      linkStorm(s);
      s.uniforms.uHeight = { value: land.heightTex };
      s.uniforms.uLand = { value: land.landTex };
      s.uniforms.uCam = uCam;
      if (far) s.uniforms.uMid = this.layers[0].uCam;
      s.uniforms.uTile = uTile;
      s.uniforms.uPer = uPer;
      s.uniforms.uLuck = { value: luck };
      s.uniforms.uBlades = { value: blades };
      if (!far) s.uniforms.uHole = this.holes;
      if (!far && !this.low) shadeByCorner(s);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>\n${GLSL_LAND}\n${GLSL_STORM}\n${TELL_VERTEX}\nuniform highp sampler2D uLuck; ${far ? 'uniform vec2 uMid;' : 'uniform vec3 uHole[4];'} uniform int uPer; uniform vec2 uTile[${n * n}]; attribute vec2 aT; uniform vec2 uCam; uniform vec3 uPal[23]; uniform float uGrow[6]; uniform vec4 uVeg; centroid varying vec3 vCol; varying vec3 vTip; centroid varying vec3 vTop;`)
        .replace('#include <begin_vertex>', `
const float S = ${span.toFixed(1)};
const float T = ${tileSize.toFixed(4)};
vec2 tileO = uTile[gl_InstanceID / uPer]; int gi = gl_InstanceID % uPer; vec4 aRnd = texelFetch(uLuck, ivec2(gi % ${wide}, gi / ${wide}), 0);
vec2 tid = floor(tileO / T + 0.5);
vec4 rnd = fract(aRnd + fract(sin(vec4(dot(tid, vec2(127.1, 311.7)), dot(tid, vec2(269.5, 183.3)), dot(tid, vec2(419.2, 371.9)), dot(tid, vec2(113.5, 271.9)))) * 43758.5453));
vec2 lp = rnd.xy * T;
vec2 wp = tileO + lp;
vec2 hr = heightAt(wp);
vec4 ld = landAt(wp);
int ty = int(ld.r * 255.0 + 0.5);
float d = distance(wp, uCam) / (S * 0.5);
float keep = ty == 3 ? 0.0 : step(d, 0.55 + 0.45 * rnd.w) * smoothstep(0.3, 1.1, hr.y - rnd.z * 1.1) * (1.0 - smoothstep(0.35, 0.6, ld.b)) * (1.0 - step(0.3, ld.g));
if (ty == 2) keep *= step(rnd.w, 0.86);
${far
  // It takes over where the ring close by thins out, a clump here and a clump there, each growing out of the ground.
  ? `float rise = smoothstep(0.0, 0.25, distance(wp, uMid) / ${(this.layers[0].span / 2).toFixed(1)} - 0.4 - 0.35 * rnd.z); keep *= step(0.02, rise);`
  : 'for (int i = 0; i < 4; i++) { vec2 e = wp - uHole[i].xy; if (dot(e, e) < uHole[i].z) keep = 0.0; }'}
float luck = fract(rnd.x * 17.31 + rnd.y * 29.17 + rnd.z * 7.13);
if (ty == 0) keep *= step(luck, uVeg.x);
if (ty == 1) keep *= step(0.42, abs(abs(mod(ld.a > 0.5 ? wp.x : wp.y, 21.0) - 10.5) - 1.0));
if (uVeg.z > 0.01) keep *= step(length(heightAt4(wp).zw), uVeg.w + 0.08);
if (keep < 0.01) { vCol = vTop = vTip = vec3(0.0); gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
float H = 0.34; vec3 c0 = vec3(0.10, 0.125, 0.04), c1 = vec3(0.25, 0.27, 0.10); float wd = 1.0;
float dry = smoothstep(0.35, 0.75, sin(wp.x * 0.021 + 1.3 * sin(wp.y * 0.017)) * sin(wp.y * 0.026 + 1.1 * sin(wp.x * 0.013)) * 0.5 + 0.5 + (rnd.z - 0.5) * 0.3);
if (ty == 0) { H = 0.30 + 0.38 * rnd.z; c0 = uPal[17] * 0.48; c1 = mix(uPal[17], uPal[18], rnd.w * rnd.z * 1.6); }
else if (ty == 1) { H = 0.92 + 0.14 * rnd.z; c0 = vec3(0.23, 0.165, 0.065); c1 = uPal[20] * (0.85 + 0.3 * rnd.w); }
else if (ty == 2) { H = 1.75 + 0.55 * rnd.z; c0 = vec3(0.028, 0.042, 0.014); c1 = mix(uPal[21] * vec3(0.56, 0.70, 0.65), uPal[21], rnd.w * rnd.w); 
  // Planted in rows.
  float rw = ld.a > 0.5 ? wp.x : wp.y; float snap = (floor(rw / 0.95) + 0.5) * 0.95 - rw + (rnd.x - 0.5) * 0.2; if (ld.a > 0.5) { wp.x += snap; lp.x += snap; } else { wp.y += snap; lp.y += snap; } }
else if (ty == 4) { H = 0.13; c0 = vec3(0.25, 0.2, 0.09); c1 = vec3(0.47, 0.40, 0.19); }
else { H = 0.13 + 0.10 * rnd.z + 0.20 * smoothstep(4.0, 8.0, hr.y) + 0.16 * smoothstep(5.5, 8.0, hr.y) * smoothstep(12.0, 9.0, hr.y); c0 = uPal[22] * 0.52; c1 = uPal[22]; }
// Lawns: kept short and even, greener than the verge.
float lawn = ty == 5 ? smoothstep(0.05, 0.1, ld.g) : 0.0;
if (lawn > 0.0) { dry *= 1.0 - 0.8 * lawn; H = mix(H, 0.085 + 0.03 * rnd.z, lawn); c1 = mix(c1, uPal[22] * vec3(0.86, 1.08, 0.8), lawn); }
H *= uGrow[ty];
if (ty == 0 || ty == 5) { c1 = mix(c1, uPal[19], dry * 0.75 * rnd.w); H *= 0.8 + 0.5 * dry; }
if (rnd.w > 1.0 - uVeg.y && ty == 0) { c1 = mix(c1, rnd.x > 0.5 ? vec3(0.75, 0.6, 0.12) : vec3(0.66, 0.62, 0.68), 0.6); H *= 1.25; }
// Which picture: turf, taller grass gone to seed, wheat or corn, two of each.
float pic = ty == 1 ? 4.0 : ty == 2 ? 6.0 : (ty != 4 && lawn < 0.5 && (luck * 0.55 + dry * 0.55 > 0.52 || H > 0.6)) ? 2.0 : 0.0; pic += step(0.5, fract(rnd.w * 7.3));
// Tall stems keep back from the asphalt, or the wind lays them across it.
if (pic > 1.5 && hr.y < 1.5 + rnd.z) pic -= 2.0, H = min(H, 0.2);
wd = (ty == 1 ? 0.95 : ty == 2 ? 1.15 : ty == 4 ? 0.55 : 0.62 + 0.3 * rnd.x) * ${far ? '1.7' : '1.0'};
if (ty != 1 && ty != 2) H *= pic > 1.5 ? 1.75 : 1.45; else H *= 1.08;
float t = position.y, a = ty == 2 ? (ld.a > 0.5 ? 1.27 : -0.3) + (rnd.z - 0.5) * 0.5 : rnd.z * 6.283;
vec3 q = position; q.xz *= wd; q.xz = mat2(cos(a), -sin(a), sin(a), cos(a)) * q.xz;
q.y *= H;
vec2 w = stormWind(wp);
float sp = length(w);
vec2 gs = shake(3.0, 7.5, wp.x * 0.23 + wp.y * 0.19 + rnd.w * 2.0, sp); float gust = gs.x * 0.5 + 0.5;
// Gusts crossing a field show as bands of bent, paler grass running down the prevailing wind. Not the wind of the moment: turn that a little and bands a mile away jump.
vec2 pw = normalize(uWave + 0.01); float gq = dot(wp, pw) * 0.09 - uTime * 2.4 + 1.5 * sin(dot(wp, vec2(-pw.y, pw.x)) * 0.05), gw = sin(gq) * 0.5 + 0.5;
float stiff = 1.0 - exp(-sp * 0.045), bend = stiff * (0.45 + 0.35 * gust + 0.4 * gw), bent = stiff * (0.175 * gs.y - 0.48 * cos(gq)) * uStep.x;
float bt = t * t * bend * H;
q.xz += normalize(w + 0.001) * bt * 1.05;
q.y -= bt * bend * 0.55;
// Shorter toward the edge of what is drawn, so it never appears from nowhere.
q.y *= (1.0 - 0.75 * smoothstep(0.78, 1.0, d))${far ? ' * rise' : ''};
vec3 transformed = vec3(tileO.x + lp.x, hr.x - 0.03 - 0.05 * min(H, 0.5), tileO.y + lp.y) + q;
{ vec2 go = normalize(w + 0.001) * t * t * H * 1.05 * bent; tell(transformed, vec3(go.x, -1.1 * t * t * H * bend * bent, go.y)); }
float br = (0.8 + 0.4 * rnd.w) * rows(ty, ld.a > 0.5 ? wp.x : wp.y, 0.0);
// Further off a clump takes on the colour of the field, so the far ring joins the painted ground without dots.
if (ty == 0 || ty == 5 || ty == 4) { vec3 gr = ty == 0 ? mix(uPal[0], uPal[1], 0.55) : ty == 4 ? mix(uPal[8], uPal[9], 0.4) : mix(uPal[10], uPal[11], 0.6); float fk = 0.75 * smoothstep(18.0, 85.0, distance(wp, cameraPosition.xz)); c0 = mix(c0, gr * 0.9, fk); c1 = mix(c1, gr * 1.15, fk); }
vCol = c0 * br; vTop = mix(c0, c1, 0.70 + 0.32 * gw) * br * (ty == 0 || ty == 5 ? 0.86 : 1.05); if (ty != 5) { vec3 tone = mix(vec3(0.78, 0.86, 0.80), vec3(1.18, 1.07, 0.97), mod(ld.a * 255.0, 128.0) / 120.0); vCol *= tone; vTop *= tone; }
// Short grass is a row of small tufts, not one tuft squashed flat.
float rep = pic > 1.5 ? 1.0 : clamp(floor(wd / (H * 1.25) + 0.5), 1.0, 4.0);
vTip = vec3(aT.x, t, pic + rep * 0.2);`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\n${TELL_FRAGMENT}\ncentroid varying vec3 vCol; centroid varying vec3 vTop; varying vec3 vTip; uniform sampler2D uBlades; uniform float uLod;`)
        .replace('#include <map_fragment>', `float pc = floor(vTip.z), bq = vTip.x * floor(fract(vTip.z) * 5.0 + 0.5); vec2 bu = (vec2(mod(pc, 4.0), 1.0 - floor(pc / 4.0)) + 0.006 + vec2(1.0 - abs(mod(bq, 2.0) - 1.0), vTip.y) * 0.988) / vec2(4.0, 2.0);
// Blades come out of the ground one by one, not along a line.
if (vTip.y < 0.13 * fract(sin(floor(bq * 26.0) * 12.9898) * 43758.5453)) discard;
vec4 bx = texture2D(uBlades, bu, uLod); float bd = length(vViewPosition);
if (bx.a < mix(0.42, 0.16, smoothstep(8.0, 60.0, bd))) discard;
diffuseColor.rgb = mix(vCol, vTop, smoothstep(0.0, 0.65, vTip.y)) * mix(vec3(dot(bx.rgb * bx.rgb, vec3(0.6, 1.1, 0.3))), 2.0 * bx.rgb * bx.rgb, mix(0.85, 0.2, smoothstep(20.0, 80.0, bd)));`)
        .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a = told();')
        .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz); vec3 nonPerturbedNormal = normal; float faceDirection = 1.0;');
    };
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.receiveShadow = !far && !this.low;
    this.group.add(mesh);
    this.layers.push({ span, n, tileSize, perTile, geo: g, mesh, uCam, uTile, uPer });
  }
  /** Share of the clumps to draw, for when the machine cannot keep up. */
  share = 1;
  update(cam: THREE.Vector3, dir: THREE.Vector3, frustum?: THREE.Frustum) {
    const l = hypot(dir.x, dir.z) || 1, dx = dir.x / l, dz = dir.z / l;
    for (let i = 0; i < this.layers.length; i++) {
      const L = this.layers[i], k = i ? 78 : 24, cx = cam.x + dx * k, cz = cam.z + dz * k;
      L.uCam.value.set(cx, cz);
      const S = L.span, T = L.tileSize, R2 = (S * 0.5) * (S * 0.5);
      let seen = 0;
      for (let iz = 0; iz < L.n; iz++) for (let ix = 0; ix < L.n; ix++) {
        const wx = Math.round((cx - (ix + 0.5) * T) / S) * S + ix * T, wz = Math.round((cz - (iz + 0.5) * T) / S) * S + iz * T;
        const qx = wx > cx ? wx - cx : cx > wx + T ? cx - (wx + T) : 0, qz = wz > cz ? wz - cz : cz > wz + T ? cz - (wz + T) : 0;
        if (qx * qx + qz * qz > R2) continue;
        if (frustum) {
          const H = this.land, h0 = H.terrain(wx, wz), h1 = H.terrain(wx + T, wz), h2 = H.terrain(wx, wz + T), h3 = H.terrain(wx + T, wz + T), hc = H.terrain(wx + T * 0.5, wz + T * 0.5);
          _box.set(_bMin.set(wx - 1.5, Math.min(h0, h1, h2, h3, hc) - 1.5, wz - 1.5), _bMax.set(wx + T + 1.5, Math.max(h0, h1, h2, h3, hc) + 3.5, wz + T + 1.5));
          if (!frustum.intersectsBox(_box)) continue;
        }
        const t = (_near[seen] ??= { x: 0, z: 0, d: 0 });
        t.x = wx; t.z = wz; t.d = (wx + T / 2 - cam.x) ** 2 + (wz + T / 2 - cam.z) ** 2;
        // Nearest first, so what stands in front hides what is behind before any work is done on it.
        for (let j = seen++; j > 0 && _near[j].d < _near[j - 1].d; j--) { const q = _near[j]; _near[j] = _near[j - 1]; _near[j - 1] = q; }
      }
      for (let j = 0; j < seen; j++) { L.uTile.value[j * 2] = _near[j].x; L.uTile.value[j * 2 + 1] = _near[j].z; }
      L.uPer.value = Math.ceil(L.perTile * this.share);
      L.geo.instanceCount = seen * L.uPer.value;
      L.mesh.visible = seen > 0;
    }
  }
}

/** Tree meshes and the leaf picture, made by tools/art/trees.mjs, sprays.py and atlas.py. */
interface Lod { v: number; nv: number; i: number; ni: number; big: boolean }
/** `step`: the thin model has every so-manieth spray of leaves. */
interface Model { name: string; h: number; leaf: number; step: number; r: number; trunk: number; lods: Lod[] }
let file: ArrayBuffer | null = null;
let leaves: THREE.Texture | null = null;
/** Which way each leaf on a twig faces, bark, and grass seen from the side. */
let leavesN: THREE.Texture | null = null;
let bark: THREE.Texture | null = null;
let blades: THREE.Texture | null = null;
export async function loadTrees() {
  const get = async <T>(f: () => Promise<T>) => f().catch(f);
  const tex = (n: string) => get(() => new THREE.TextureLoader().loadAsync(`tex/${n}.webp`) as Promise<THREE.Texture>);
  [file, leaves, leavesN, bark, blades] = await Promise.all([
    get(async () => { const r = await fetch('models/trees.bin'); if (!r.ok) throw new Error('trees'); return r.arrayBuffer(); }),
    tex('twigs'), tex('twigs_n'), tex('bark'), tex('blades'),
  ]);
  leaves.colorSpace = THREE.SRGBColorSpace;
  bark.wrapS = bark.wrapT = THREE.RepeatWrapping;
  leaves.anisotropy = bark.anisotropy = blades.anisotropy = 4;
}

/** Models a planted kind can turn into: field tree, cottonwood, cedar, dead tree, bush, pine. */
const OF = [[0, 1, 2], [3, 4], [5], [6], [7, 8], [9, 10, 9, 10, 11]];
const BUSH = OF[4], isBush = (k: number) => k === BUSH[0] || k === BUSH[1];
/** What the light does to each kind of leaf: oak, elm, cottonwood, brush, cedar, pine, and none. */
const TINT: [number, number, number][] = [
  [2.5, 2.0, 1.9], [2.0, 1.8, 1.7], [2.3, 2.0, 2.0], [2.2, 2.0, 2.0], [2.3, 1.9, 1.8], [1.95, 1.62, 1.72], [1, 1, 1],
];
const BARK = (leaf: number): [number, number, number] =>
  leaf < 0 ? [0.25, 0.225, 0.195] : leaf === 5 ? [0.21, 0.135, 0.095] : [0.15, 0.128, 0.105];
/**
 * How light each spray of leaves is beside its neighbours: new growth at the tips, shade by the wood, no two sprays the same, and whole boughs that are paler or darker. Goes into the
 * shade that comes with the model, once, so that drawing it costs nothing and the pictures for far off have it too. Leaves come after the wood, four points to a spray.
 */
function tone(pos: Float32Array, uv: Float32Array, leaf: Float32Array) {
  const n = leaf.length / 2, { sin, floor } = Math;
  let w = 0;
  while (w < n && leaf[w * 2] < 0.5) w++;
  for (let q = w; q + 4 <= n; q += 4) {
    const mid = (a: Float32Array, k: number, e: number) => (a[q * k + e] + a[(q + 1) * k + e] + a[(q + 2) * k + e] + a[(q + 3) * k + e]) / 4, x = mid(pos, 3, 0), y = mid(pos, 3, 1), z = mid(pos, 3, 2);
    const own = (floor(mid(uv, 2, 0) * 4) * 0.382 + floor(mid(uv, 2, 1) * 3) * 0.734) % 1, bough = 1 + 0.24 * sin(x * 1.9 + 1.7 * sin(y * 1.3 + z)) * sin(z * 2.1 + 1.5 * sin(y * 1.7 - x));
    for (let i = q; i < q + 4; i++) leaf[i * 2 + 1] *= (0.78 + 0.34 * clamp(leaf[i * 2] * 2.3 - 1.3, 0, 1)) * (0.86 + 0.28 * own) * bough;
  }
}
const VIEWS = 8;
const CELL = 256;
/** Leaves of a fallen tree that would be under the road or the field are pressed flat on top of it, a hand's breadth deep. */
const PRESSED = `
#ifdef USE_INSTANCING
{ vec3 at = (instanceMatrix * vec4(transformed, 1.0)).xyz; vec2 gh = heightAt(at.xz); float lie = at.y - gh.x - 0.15 * smoothstep(1.4, 0.2, gh.y), c = 0.42;
  if (lie < c) { vec3 up = vec3(instanceMatrix[0].y, instanceMatrix[1].y, instanceMatrix[2].y); transformed += up * ((c * exp(max(lie / c - 1.0, -7.0)) - lie) / dot(up, up)); } }
#endif`;
/** How readily each model gives to the wind: broad crowns and brush most, a stiff cedar less, a dead tree with nothing on it to catch the wind least. */
const LIMP = [1, 0.95, 1.05, 1.1, 1.1, 0.7, 0.4, 1.1, 1.1, 0.95, 0.9, 1];
/**
 * A tree in the wind. Pushed over it stays over, and swings about that at a rate that goes by how tall it is. The trunk keeps its length, so the top comes down as it goes
 * over. The side of the crown that faces the wind is pressed in, the rest streams out behind, and every limb thrashes out of step with the others. The full model, the thin
 * one, its shadow and the picture that stands for it far away all go by these lines, or a tree would jump each time one took over from another. `leanOfTree` is the first part of it again.
 */
const GLSL_BLOWN = /* glsl */ `
// How much of what the wind can do to it, it has done.
float overOf(float sp, float limp){ return limp * (1.0 - exp(-sp * sp * 0.0011)); }
// p: a point from the foot of the tree when there is no wind, metres; tall: how tall the tree is; on: see above; seed: a number of its own. Comes back with how far that has gone, and in go how fast it goes, m/s.
vec3 leant(vec3 p, float tall, float on, float sp, vec2 d, float seed, out vec3 go){
  float q = 6.2832 * clamp(4.5 / tall, 0.27, 1.5), y = clamp(p.y / tall, 0.0, 1.1), k = pow(y, 1.8); vec2 a = shake(q * 0.55, q, seed, sp), b = shake(q * 1.3, q * 2.2, seed * 1.7 + 2.0, sp), e = vec2(-d.y, d.x);
  float s = on * (0.8 + 0.13 * a.x + 0.07 * b.x), v = on * (0.13 * a.y + 0.07 * b.y), side = 0.03 * tall * on * k, down = 0.081 * tall * pow(y, 2.6); vec2 x = d * 0.36 * tall * k;
  go = vec3(x.x * v + e.x * side * b.y, -2.0 * down * s * v, x.y * v + e.y * side * b.y); return vec3(x.x * s + e.x * side * b.x, -down * s * s, x.y * s + e.y * side * b.x);
}
// r: the way from the trunk to a point of the crown.
vec3 streamed(vec3 r, vec3 p, float on, float sp, vec2 d, float seed, out vec3 go){
  vec3 D = vec3(d.x, 0.0, d.y), E = vec3(-d.y, 0.0, d.x); float u = dot(r, D), R = length(r), at = dot(p, vec3(0.8, 0.5, 1.1)) + seed * 3.0, am = on * min(R, 5.0) * 0.085;
  vec2 a = shake(3.2, 7.4, at, sp), b = shake(4.1, 9.3, at * 1.3 + 1.0, sp); vec3 A = vec3(d.x, 0.7, d.y) * am, B = E * am * 0.55;
  go = A * a.y + B * b.y; return D * on * (u < 0.0 ? 0.2 * R - 0.36 * u : 0.2 * R + 0.08 * u) - E * dot(r, E) * 0.26 * on + A * a.x + B * b.x;
}`;
const _wind = new THREE.Vector3();
/** How far the top of a standing tree is over at the moment, metres. */
export function leanOfTree(t: Tree, tall: number, out: THREE.Vector3) {
  windAt(t.x, t.y + 5, t.z, _wind);
  const w = _wind, sp = hypot(w.x, w.z), q = 6.2832 * clamp(4.5 / tall, 0.27, 1.5), k = smooth(8, 45, sp), sway = (slow: number, fast: number, at: number) => { const a = Math.sin(U.uTime.value * slow + at), b = Math.sin(U.uTime.value * fast + at * 1.7); return a + (b - a) * k; }, seed = t.x * 0.7 + t.z * 0.31;
  const over = (LIMP[t.model] * (1 - Math.exp(-sp * sp * 0.0011)) * (0.8 + 0.13 * sway(q * 0.55, q, seed) + 0.07 * sway(q * 1.3, q * 2.2, seed * 1.7 + 2)) * 0.36 * tall) / (sp + 0.01);
  return out.set(w.x * over, 0, w.z * over);
}
/** Heights at which the outline of a tree is known. */
export const RIM = 14;
/** `stub` is how much of a broken one still stands, metres. */
export interface Tree { x: number; y: number; z: number; s: number; rot: number; kind: number; model: number; alive: boolean; stub?: number }
/** `near` is a picture that can bend, `far` a plain one. */
interface Patch { mesh: THREE.InstancedMesh; near: THREE.BufferGeometry; far: THREE.BufferGeometry; card: THREE.InstancedBufferAttribute; at: THREE.Vector3; r: number }
const PATCH = 500;
/** A whole tree, one that has come down, or what is left standing of it. */
type State = 'whole' | 'down' | 'stub';

let pictures: { col: THREE.Texture; nrm: THREE.Texture; cell: number } | null = null;
/** Trees at three levels of detail: full mesh, thin mesh, and pictures of the full mesh from eight sides. Each turns into the next bit by bit. */
export class Forest {
  readonly group = new THREE.Group();
  readonly trees: Tree[] = [];
  readonly mats: THREE.Material[] = [];
  readonly nearGeo: THREE.BufferGeometry[] = [];
  readonly farGeo: THREE.BufferGeometry[] = [];
  /** The full models once more, each point with its way to where it is in the thin one. */
  readonly full: THREE.BufferGeometry[] = [];
  private models: Model[] = [];
  private near: THREE.InstancedMesh[] = [];
  private mid: THREE.InstancedMesh[] = [];
  /** What throws the shadows: the thin mesh, for every tree whose shadow the sun's picture can hold. */
  private shade: THREE.InstancedMesh[] = [];
  private ns: number[] = [];
  private litAt = new THREE.Vector3(1e9, 0, 0);
  private litFrom = new THREE.Vector3();
  /** The pictures, by squares of the map, so that a whole square out of view or too far off is left out at once. */
  private patches: Patch[] = [];
  private at = new THREE.Vector3(1e9, 0, 0);
  private dirty = true;
  private readonly uFar = { value: 1e9 };
  private hash = new SpatialHash<Tree>(48);
  private slot = new Map<Tree, [Patch, number]>();
  private nn: number[] = [];
  private nm: number[] = [];

  /** Distances over which a model hands over to its picture. */
  private band(k: number): [number, number] {
    const b = 105 * this.detail * (isBush(k) ? 0.45 : 1);
    return [b * 0.82, b];
  }

  /** How far off the thin model takes over from the full one. */
  swap(k: number) {
    return 34 * this.detail * (isBush(k) ? 0.6 : 1);
  }

  constructor(private detail: number, private ground: THREE.Texture, private low = false) {
    if (leaves && bark && blades) leaves.anisotropy = bark.anisotropy = blades.anisotropy = low ? 2 : 4;
    const len = new DataView(file!).getUint32(0, true);
    this.models = JSON.parse(new TextDecoder().decode(new Uint8Array(file!, 4, len))).models;
    const base = 4 + len;
    const geo = (l: Lod) => {
      const g = new THREE.BufferGeometry();
      const pos = new Float32Array(l.nv * 3), nor = new Float32Array(l.nv * 3), uv = new Float32Array(l.nv * 2), leaf = new Float32Array(l.nv * 2);
      const d = new DataView(file!, base + l.v, l.nv * 16);
      for (let i = 0; i < l.nv; i++) {
        for (let a = 0; a < 3; a++) {
          pos[i * 3 + a] = d.getInt16(i * 16 + a * 2, true) / 1500;
          nor[i * 3 + a] = d.getInt8(i * 16 + 8 + a) / 127;
        }
        leaf[i * 2] = d.getUint8(i * 16 + 7) / 255;
        leaf[i * 2 + 1] = d.getUint8(i * 16 + 6) / 255;
        uv[i * 2] = d.getUint16(i * 16 + 12, true) / 65535;
        uv[i * 2 + 1] = d.getUint16(i * 16 + 14, true) / 65535;
      }
      tone(pos, uv, leaf);
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      g.setAttribute('aLeaf', new THREE.BufferAttribute(leaf, 2));
      g.setIndex(new THREE.BufferAttribute(l.big ? new Uint32Array(file!, base + l.i, l.ni) : new Uint16Array(file!, base + l.i, l.ni), 1));
      return g;
    };
    for (const m of this.models) {
      this.nearGeo.push(geo(m.lods[0]));
      this.farGeo.push(geo(m.lods[1]));
      this.full.push(this.turning(this.mats.length));
      this.mats.push(this.leafMaterial(m, this.mats.length));
    }
  }

  size(k: number) {
    return this.models[k];
  }
  private rims: Float32Array[] = [];
  /** How far a model reaches to the side at each of `RIM` heights, from its foot to its top, metres. The few leaves that stick out farthest do not count. */
  rim(k: number) {
    if (!this.rims[k]) {
      const p = this.farGeo[k].getAttribute('position').array, at: number[][] = Array.from({ length: RIM }, () => []);
      for (let i = 0; i < p.length; i += 3) at[clamp(Math.floor((p[i + 1] / this.models[k].h) * RIM), 0, RIM - 1)].push(hypot(p[i], p[i + 2]));
      this.rims[k] = Float32Array.from(at, (q) => q.sort((a, b) => a - b)[Math.floor(q.length * 0.85)] ?? 0);
    }
    return this.rims[k];
  }
  /**
   * The full model turns into the thin one on its way out to where that takes over, so there is no moment at which a tree changes. Every fifth spray of leaves (`step`) is in
   * both and grows into its larger self. The others shrink into their middles, and the finest wood, which the thin model has not got, shrinks into its core.
   */
  private turning(k: number) {
    const of = (g: THREE.BufferGeometry) => { const q = (n: string) => g.getAttribute(n).array as Float32Array, l = q('aLeaf'); let wood = 0; while (wood < l.length / 2 && l[wood * 2] < 0.5) wood++; return { p: q('position'), n: q('normal'), uv: q('uv'), l, wood }; };
    const step = this.models[k].step, src = this.nearGeo[k], a = of(src), b = of(this.farGeo[k]), N = a.l.length / 2, to = new Int16Array(N * 4), turn = new Int8Array(N * 4), at = (o: typeof a, i: number) => `${o.p[i * 3]} ${o.p[i * 3 + 1]} ${o.p[i * 3 + 2]} ${o.uv[i * 2]} ${o.uv[i * 2 + 1]}`;
    /** A point that the thin model also has gets how its shade changes, any other one a mark that it goes. 1 is no change, which is also what a mesh without these reads. */
    const goal = (i: number, x: number, y: number, z: number, w: number) => { to[i * 4] = Math.round((x - a.p[i * 3]) * 1500); to[i * 4 + 1] = Math.round((y - a.p[i * 3 + 1]) * 1500); to[i * 4 + 2] = Math.round((z - a.p[i * 3 + 2]) * 1500); to[i * 4 + 3] = w; };
    const stays = new Set<string>();
    for (let i = 0; i < b.wood; i++) stays.add(at(b, i));
    // The points of one ring round a branch are joined to each other and share a height on the bark.
    const up = Int32Array.from({ length: a.wood }, (_, i) => i), root = (i: number) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, ix = src.index!.array, sum = new Float64Array(a.wood * 4);
    for (let i = 0; i < ix.length; i++) { const p = ix[i], q = ix[i % 3 === 2 ? i - 2 : i + 1]; if (p < a.wood && q < a.wood && a.uv[p * 2 + 1] === a.uv[q * 2 + 1]) up[root(p)] = root(q); }
    for (let i = 0; i < a.wood; i++) { const r = root(i) * 4; for (let e = 0; e < 3; e++) sum[r + e] += a.p[i * 3 + e]; sum[r + 3]++; }
    for (let i = 0; i < a.wood; i++) { const r = root(i) * 4, n = sum[r + 3]; if (stays.has(at(a, i))) to[i * 4 + 3] = 1; else goal(i, sum[r] / n, sum[r + 1] / n, sum[r + 2] / n, 1000); }
    for (let i = a.wood; i < N; i++) {
      const c = i - a.wood, q = c >> 2, o = a.wood + q * 4, j = b.wood + (c - q * 4) + (q / step) * 4;
      if (q % step) { const m = [0, 1, 2].map((e) => (a.p[o * 3 + e] + a.p[o * 3 + 3 + e] + a.p[o * 3 + 6 + e] + a.p[o * 3 + 9 + e]) / 4); goal(i, m[0], m[1], m[2], 1000); continue; }
      goal(i, b.p[j * 3], b.p[j * 3 + 1], b.p[j * 3 + 2], 1 + Math.round((b.l[j * 2 + 1] - a.l[i * 2 + 1]) * 250));
      for (let e = 0; e < 3; e++) turn[i * 4 + e] = Math.round((b.n[j * 3 + e] - a.n[i * 3 + e]) * 63.5);
    }
    const g = new THREE.BufferGeometry();
    for (const [n, q] of Object.entries(src.attributes)) g.setAttribute(n, q);
    g.setIndex(src.index);
    g.setAttribute('aTo', new THREE.BufferAttribute(to, 4));
    g.setAttribute('aTurn', new THREE.BufferAttribute(turn, 4, true));
    return g;
  }
  /** What a tree is drawn with once it is down. */
  fallen(k: number) {
    return { mat: this.leafMaterial(this.models[k], k, 'down'), depth: this.depth('down') };
  }
  /** And what stands where it broke. */
  stub(k: number) {
    return { mat: this.leafMaterial(this.models[k], k, 'stub'), depth: this.depth('stub') };
  }

  private leafMaterial(md: Model, k: number, state: State = 'whole') {
    const down = state === 'down', torn = state !== 'whole', turns = state !== 'stub', side = down ? '-1.0' : '1.0';
    const [b0, b1] = this.band(k), swap = this.swap(k);
    const uBand = { value: new THREE.Vector2(b0, b1) };
    // The lists of trees may be three metres out of date.
    const uSwap = { value: new THREE.Vector2(swap * 0.5, swap - 3) };
    const uTall = { value: new THREE.Vector2(md.h, LIMP[k]) };
    const uTint = { value: new THREE.Vector3(...TINT[md.leaf < 0 ? 6 : md.leaf]) };
    const uBarkCol = { value: new THREE.Vector3(...BARK(md.leaf)) };
    const uBarkScale = { value: md.leaf === 5 ? 3.0 : 2.0 };
    const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, map: leaves });
    m.onBeforeCompile = (s) => {
      linkStorm(s);
      s.uniforms.uTwigN = { value: leavesN };
      s.uniforms.uBark = { value: bark };
      s.uniforms.uBand = uBand;
      s.uniforms.uSwap = uSwap;
      s.uniforms.uTall = uTall;
      s.uniforms.uTint = uTint;
      s.uniforms.uBarkCol = uBarkCol;
      s.uniforms.uBarkScale = uBarkScale;
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>\n${GLSL_STORM}\n${state === 'stub' ? '' : GLSL_BLOWN}\n${TELL_VERTEX}\n${down ? TELL_PIECE + GLSL_LAND : ''}\n${torn ? 'attribute vec4 aCut; flat varying vec4 vCut;' : ''}\n${turns ? 'attribute vec4 aTo; attribute vec4 aTurn; uniform vec2 uSwap;' : ''}\nuniform vec2 uBand; uniform vec2 uTall; attribute vec2 aLeaf; centroid varying vec3 vLeaf; varying vec3 vTp; flat varying float vFade;`)
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
vec3 own = position; float shaded = aLeaf.y;
#if defined(USE_INSTANCING) && ${turns ? 1 : 0}
{ float f = smoothstep(uSwap.x, uSwap.y, distance(instanceMatrix[3].xz, cameraPosition.xz)); bool goes = aTo.w > 600.0;
 own += aTo.xyz * ((goes ? f * f : f) / 1500.0); objectNormal += aTurn.xyz * 2.0 * f; if (!goes) shaded += (aTo.w - 1.0) * f / 250.0; }
#endif`)
        .replace('#include <begin_vertex>', `vec3 transformed = own;
{ vec2 ip = vec2(0.0);
#ifdef USE_INSTANCING
 ip = instanceMatrix[3].xz;
 vFade = ${down ? '0.0' : 'smoothstep(uBand.x, uBand.y, distance(ip, cameraPosition.xz))'};
#else
 vFade = 0.0; ip = modelMatrix[3].xz;
#endif
 ${torn ? 'vCut = aCut;' : ''} vLeaf = vec3(aLeaf.x, shaded, fract(ip.x * 0.137 + ip.y * 0.071)); vTp = position;
 mat4 on = modelMatrix;
#ifdef USE_INSTANCING
 on = modelMatrix * instanceMatrix;
#endif
 mat3 M = mat3(on); vec3 go = vec3(0.0);
${state === 'stub' ? '' : ` vec2 w = stormWind(ip); float sp = length(w), hs = length(M[1]), over = overOf(sp, uTall.y), seed = ip.x * 0.7 + ip.y * 0.31; vec2 wd = w / (sp + 0.01); vec3 g1, g2;
 { vec3 p = M * own, gone = streamed(M * vec3(own.x, 0.0, own.z), ${down ? 'own * hs' : 'p'}, over, sp, wd, seed, g1); go = g1;
  ${down ? '' : 'gone += leant(p, uTall.x * hs, over, sp, wd, seed, g2); go += g2;'} transformed += (gone * M) / (hs * hs); }
 // Each spray of leaves flutters about its stem, harder at the tip.
 { vec3 amp = max(0.0, aLeaf.x * 2.5 - 1.5) * min(0.02 + sp * 0.0034, 0.2) * vec3(1.0, 0.6, 1.0), r1 = vec3(7.0, 9.2, 6.1), r2 = vec3(16.0, 21.0, 14.0), at = (own.x * 3.1 + own.z * 2.7 + own.y * 1.3) * vec3(1.0, 1.31, 0.87) + vec3(0.0, 1.0, 1.57), h1 = uTime * r1 + at, h2 = uTime * r2 + at; float k = smoothstep(8.0, 45.0, sp);
 transformed += amp * mix(sin(h1), sin(h2), k); go += M * (amp * mix(cos(h1) * r1, cos(h2) * r2, k)); }`}
 vec3 at = (on * vec4(transformed, 1.0)).xyz; tell(at, go * uStep.x${down ? ' + went(at)' : ''}); }${down ? PRESSED : ''}`);
      if (down) { s.uniforms.uHeight = { value: this.ground }; s.uniforms.uLand = { value: null }; }
      s.fragmentShader = s.fragmentShader
        .replace('#include <shadowmap_pars_fragment>', THIN_SHADOW)
        .replace('#include <common>', '#include <common>\n' + TELL_FRAGMENT + TELL_DOTS + '\nuniform float uLod; uniform vec3 uTint; uniform vec3 uBarkCol; uniform float uBarkScale; centroid varying vec3 vLeaf; varying vec3 vTp; flat varying float vFade; float trans; float ridge = 0.0; uniform sampler2D uTwigN; uniform sampler2D uBark;\n' + (torn ? `flat varying vec4 vCut;\n${GLSL_BREAK}` : '') + DITHER)
        .replace('#include <map_fragment>', `
if (vFade > 0.0 && spk() < vFade) discard;
trans = 0.0;
if (vLeaf.x > 0.5) {
  // The picture has 4 by 3 kinds of twig. At the rim of one the next begins to show, as a hairline all round the card.
  vec4 tx = texture2D(map, vMapUv, uLod); vec2 cu = vMapUv * vec2(4.0, 3.0), rim = (0.5 - abs(fract(cu) - 0.5)) / max(fwidth(cu), vec2(1e-5)); tx.a *= clamp(min(rim.x, rim.y) - 0.5, 0.0, 1.0);
  // Far off, small gaps close up: ask for less of a leaf, or crowns thin out with distance.
  if (tx.a < mix(0.45, ${md.leaf === 5 ? '0.3' : '0.22'}, smoothstep(15.0, 90.0, length(vViewPosition)))) discard;
  float l = dot(tx.rgb, vec3(0.3, 0.55, 0.15));
  diffuseColor.rgb = mix(vec3(l), tx.rgb, 0.72) * uTint * mix(vec3(0.84, 0.94, 0.9), vec3(1.2, 1.08, 0.84), vLeaf.z) * vLeaf.y;
  trans = 0.6 * vLeaf.y;
} else {
  vec3 bk = texture2D(uBark, vec2(vMapUv.x * uBarkScale, vTp.y * 0.55), uLod).rgb;
  diffuseColor.rgb = 2.0 * bk * bk * uBarkCol * vLeaf.y; ridge = bk.g;
${torn ? `  float left = barkLeft(vTp, vCut, ${side}); if (left < 0.0) discard;
  // The bark has peeled further than the wood has torn, and inside there is only wood.
  float an = atan(vTp.z - vCut.y, vTp.x - vCut.x) * 2.55, col = floor(an), pk = bh(col + vCut.w * 5.0), q = left / vCut.z;
  if (q < 3.5 && (!gl_FrontFacing || q < 0.12 + 2.2 * pk * pk * pk - 0.5 * abs(fract(an) - 0.5)))
    diffuseColor.rgb = vec3(0.45, 0.335, 0.2) * (0.72 + 0.5 * bh(floor(an * 9.0))) * (0.7 + 0.5 * bk.g) * (gl_FrontFacing ? 1.0 : 0.6);` : ''}
}`)
        .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a = vFade > 0.0 ? dots(vFade) : told();')
        // Leaves are lit from both sides, with light glowing through from behind.
        .replace('#include <normal_fragment_begin>', `vec3 normal = dot(vNormal, vNormal) > 1e-8 ? normalize(vNormal) : vec3(0.0, 0.0, 1.0);
${this.low ? '' : `if (vLeaf.x > 0.5 && length(vViewPosition) < 70.0) {
  // Each leaf on the card tilts its own way. The card's own axes come from how its picture runs across the screen.
  vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition); vec2 ux = dFdx(vMapUv), uy = dFdy(vMapUv); vec3 T = normalize(px * uy.y - py * ux.y + 1e-7), B = normalize(py * ux.x - px * uy.x + 1e-7);
  float dt = sign(ux.x * uy.y - ux.y * uy.x); vec3 tn = texture2D(uTwigN, vMapUv).rgb * 2.0 - 1.0; normal = normalize(normal + (T * tn.x + B * tn.y) * dt * 0.75 * (1.0 - smoothstep(35.0, 70.0, length(vViewPosition))));
}
// Ridges of bark, told from how its picture changes from dot to dot.
if (vLeaf.x <= 0.5 && length(vViewPosition) < 30.0) { vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition), r1 = cross(py, normal), r2 = cross(normal, px); float det = dot(px, r1); normal = normalize(abs(det) * normal - sign(det) * (clamp(dFdx(ridge), -0.25, 0.25) * r1 + clamp(dFdy(ridge), -0.25, 0.25) * r2) * 0.05 * smoothstep(30.0, 12.0, length(vViewPosition))); }
`}vec3 nonPerturbedNormal = normal; float faceDirection = 1.0;`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
 if (trans > 0.0) { vec3 ld = directionalLights[0].direction; float bk = pow(clamp(dot(normalize(vViewPosition), -ld), 0.0, 1.0), 3.0) + 0.25 * clamp(-dot(normal, ld), 0.0, 1.0);
  reflectedLight.directDiffuse += directionalLights[0].color * diffuseColor.rgb * vec3(1.15, 1.25, 0.6) * bk * trans * 0.45; }
#endif`);
    };
    m.customProgramCacheKey = () => `tree-leaf-${state}-${md.leaf === 5}-${this.low ? 1 : 0}`;
    return m;
  }

  plant(x: number, y: number, z: number, kind: number, s: number, rot: number) {
    const o = OF[kind];
    if (kind === 5) s *= 0.86;
    const t: Tree = { x, y, z, s, rot, kind, model: o[Math.floor(Math.abs(Math.sin(x * 12.9 + z * 78.2) * 43758.5)) % o.length], alive: true };
    this.trees.push(t);
    return t;
  }

  /** Photographs every model from eight sides, so far trees cost two triangles each. */
  private bake(r: THREE.WebGLRenderer) {
    const cell = this.low ? 128 : CELL;
    // The trees are the same everywhere, so once is enough.
    if (pictures && pictures.cell === cell) return pictures;
    if (pictures) { pictures.col.dispose(); pictures.nrm.dispose(); pictures = null; }
    const N = this.models.length;
    const mk = () => {
      const rt = new THREE.WebGLArrayRenderTarget(cell * 4, cell * 2, N, { depthBuffer: true });
      const t = rt.texture;
      t.generateMipmaps = true;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.magFilter = THREE.LinearFilter;
      return rt;
    };
    const col = mk(), nrm = mk();
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, -50, 50);
    const old = r.getClearColor(new THREE.Color()), oa = r.getClearAlpha(), ac = r.autoClear;
    r.autoClear = false;
    const uBarkCol = { value: new THREE.Vector3() };
    const uTint = { value: new THREE.Vector3() };
    const uBg = { value: new THREE.Color() };
    const mkBakeMat = (mode: number) => new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { map: { value: leaves }, uBark: { value: bark }, uBarkCol, uTint },
      vertexShader: 'attribute vec2 aLeaf; varying vec2 vUv; varying vec2 vL; varying vec3 vN; varying vec3 vP; void main(){ vUv = uv; vL = aLeaf; vN = normal; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D map; uniform sampler2D uBark; uniform vec3 uBarkCol; uniform vec3 uTint; varying vec2 vUv; varying vec2 vL; varying vec3 vN; varying vec3 vP; void main(){ vec3 c = texture2D(uBark, vec2(vUv.x * 2.0, vP.y * 0.55)).rgb; c *= 2.0 * c * uBarkCol * vL.y;
 if (vL.x > 0.5) { vec4 t = texture2D(map, vUv); if (t.a < 0.25) discard; float l = dot(t.rgb, vec3(0.3, 0.55, 0.15)); c = mix(vec3(l), t.rgb, 0.72) * uTint * vL.y; }
 gl_FragColor = ${mode ? 'vec4(normalize(vN) * 0.5 + 0.5, 1.0)' : 'vec4(sqrt(c), 1.0)'}; }`,
    });
    const bakeMats = [mkBakeMat(0), mkBakeMat(1)];
    const backGeo = new THREE.PlaneGeometry(200, 200);
    const backMat = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, uniforms: { c: uBg },
      vertexShader: 'void main(){ gl_Position = vec4(sign(position.xy), 0.0, 1.0); }',
      fragmentShader: 'uniform vec3 c; void main(){ gl_FragColor = vec4(c, 0.0); }',
    });
    const back = new THREE.Mesh(backGeo, backMat);
    back.frustumCulled = false;
    back.renderOrder = -1;
    const mesh = new THREE.Mesh(this.nearGeo[0], bakeMats[0]);
    mesh.frustumCulled = false;
    const sc = new THREE.Scene();
    sc.add(back, mesh);
    const bgs = [0x5d6636, 0x667038, 0x67753a, 0x606a40, 0x455634, 0x535f33];
    this.models.forEach((md, k) => {
      uBarkCol.value.set(...BARK(md.leaf));
      uTint.value.set(...TINT[md.leaf < 0 ? 6 : md.leaf]);
      const w = Math.max(md.r * 1.06, 0.1), h = md.h * 1.02;
      cam.left = -w; cam.right = w; cam.bottom = 0; cam.top = h;
      cam.updateProjectionMatrix();
      mesh.geometry = this.nearGeo[k];
      [col, nrm].forEach((rt, mode) => {
        mesh.material = bakeMats[mode];
        rt.texture.generateMipmaps = k === N - 1;
        const bg = bgs[md.leaf] ?? 0x6b655c;
        uBg.value.set(mode ? 0x80c080 : bg).convertLinearToSRGB();
        r.setClearColor(0, 0);
        rt.scissorTest = false;
        rt.viewport.set(0, 0, cell * 4, cell * 2);
        r.setRenderTarget(rt, k);
        r.clear();
        for (let v = 0; v < VIEWS; v++) {
          const a = (v / VIEWS) * Math.PI * 2;
          cam.position.set(Math.sin(a), 0, Math.cos(a));
          cam.lookAt(0, 0, 0);
          rt.viewport.set((v % 4) * cell, Math.floor(v / 4) * cell, cell, cell);
          r.setRenderTarget(rt, k);
          r.render(sc, cam);
        }
      });
    });
    bakeMats[0].dispose();
    bakeMats[1].dispose();
    backMat.dispose();
    backGeo.dispose();
    r.setRenderTarget(null);
    r.setClearColor(old, oa);
    r.autoClear = ac;
    return (pictures = { col: col.texture, nrm: nrm.texture, cell });
  }

  private depth(state: State, k = 0) {
    const down = state === 'down', torn = state !== 'whole';
    const d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide, map: leaves });
    d.onBeforeCompile = (s) => {
      if (down) { s.uniforms.uHeight = { value: this.ground }; s.uniforms.uLand = { value: null }; }
      if (!torn) { linkStorm(s); s.uniforms.uTall = { value: new THREE.Vector2(this.models[k].h, LIMP[k]) }; }
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${down ? GLSL_LAND : ''}\n${torn ? '' : `${GLSL_STORM}\n${GLSL_BLOWN}\nuniform vec2 uTall;`}\nattribute vec2 aLeaf; varying float vLeaf;${torn ? 'attribute vec4 aCut; flat varying vec4 vCut; varying vec3 vTp;' : ''}`).replace('#include <begin_vertex>', `#include <begin_vertex>\nvLeaf = aLeaf.x;${torn ? 'vCut = aCut; vTp = position;' : `
#ifdef USE_INSTANCING
{ mat3 M = mat3(instanceMatrix); vec2 ip = instanceMatrix[3].xz, w = stormWind(ip); float sp = length(w), hs = length(M[1]), on = overOf(sp, uTall.y), seed = ip.x * 0.7 + ip.y * 0.31; vec2 d = w / (sp + 0.01); vec3 p = M * transformed, g;
 transformed += ((leant(p, uTall.x * hs, on, sp, d, seed, g) + streamed(vec3(p.x, 0.0, p.z), p, on, sp, d, seed, g)) * M) / (hs * hs); }
#endif`}${down ? PRESSED : ''}`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vLeaf;${torn ? `flat varying vec4 vCut; varying vec3 vTp;\n${GLSL_BREAK}` : ''}`).replace('#include <map_fragment>', `if (vLeaf > 0.5 && texture2D(map, vMapUv).a < 0.4) discard;${torn ? ` if (vLeaf < 0.5 && barkLeft(vTp, vCut, ${down ? '-1.0' : '1.0'}) < 0.0) discard;` : ''}`);
    };
    d.customProgramCacheKey = () => `treeD-${state}`;
    return d;
  }

  build(r: THREE.WebGLRenderer) {
    const count = this.models.map((_, i) => this.trees.filter((t) => t.model === i).length);
    const inst = (g: THREE.BufferGeometry, m: THREE.Material, n: number) => {
      const q = new THREE.InstancedMesh(g, m, Math.max(1, n));
      q.frustumCulled = false;
      q.count = 0;
      q.receiveShadow = true;
      q.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(q);
      return q;
    };
    this.models.forEach((_, i) => {
      this.near.push(inst(this.full[i], this.mats[i], Math.min(count[i], 140)));
      this.mid.push(inst(this.farGeo[i], this.mats[i], count[i]));
      const q = forSun(this.farGeo[i], Math.max(1, count[i]), () => this.ns[i], leaves, this.depth('whole', i));
      q.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(q);
      this.shade.push(q);
    });
    const tex = this.bake(r);
    const m = new THREE.MeshLambertMaterial();
    m.onBeforeCompile = (s) => {
      linkStorm(s);
      s.uniforms.uCol = { value: tex.col };
      s.uniforms.uNrm = { value: tex.nrm };
      s.uniforms.uFar = this.uFar;
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>\n${GLSL_STORM}\n${GLSL_BLOWN}\n${TELL_VERTEX}\nconst float LIMP[${LIMP.length}] = float[](${LIMP.map((v) => v.toFixed(2)).join(', ')}); attribute vec4 aCard; uniform float uFar; flat varying float vM; varying vec2 vU; flat varying vec3 vSide; flat varying float vRot; flat varying float vTv; flat varying float vFade;`)
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
        .replace('#include <begin_vertex>', `
vec3 ip = instanceMatrix[3].xyz; vec2 to = normalize(cameraPosition.xz - ip.xz);
// The two sides nearest to where it is seen from, and how much of the second. For most of the way round it is all one or all the other.
float an = mod((atan(to.x, to.y) - aCard.y) / 6.2831853 * ${VIEWS}.0, ${VIEWS}.0); vSide = vec3(floor(an), mod(floor(an) + 1.0, ${VIEWS}.0), smoothstep(0.42, 0.58, fract(an)));
vU = vec2(position.x + 0.5, position.y) * 0.992 + 0.004;
bool bush = abs(aCard.x - ${BUSH[0] + 0.5}) < 0.75; float dist = distance(ip.xz, cameraPosition.xz);
{ float e = bush ? ${this.band(OF[4][0])[1].toFixed(2)} : ${this.band(0)[1].toFixed(2)}; float end = bush ? min(uFar, 420.0) : uFar; vFade = smoothstep(e * 0.82, e, dist) * smoothstep(end, end * 0.94, dist); }
if (vFade <= 0.0 || aCard.w <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
vM = aCard.x; vRot = aCard.y; vTv = fract(ip.x * 0.137 + ip.z * 0.071);
vec3 transformed = vec3(to.y * position.x * aCard.z, position.y * aCard.w, -to.x * position.x * aCard.z);
// It leans and sways in step with the model it takes over from.
{ vec2 w = stormWind(ip.xz); float sp = length(w), on = overOf(sp, LIMP[int(aCard.x + 0.5)]), seed = ip.x * 0.7 + ip.z * 0.31; vec2 d = w / (sp + 0.01); vec3 p = transformed, g1, g2;
  transformed += leant(p, aCard.w / 1.02, on, sp, d, seed, g1) + streamed(vec3(p.x, 0.0, p.z), p, on, sp, d, seed, g2); tell(ip + transformed, (g1 + g2) * uStep.x); }`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nprecision highp sampler2DArray; uniform sampler2DArray uCol; uniform sampler2DArray uNrm; flat varying float vM; varying vec2 vU; flat varying vec3 vSide; flat varying float vRot; flat varying float vTv; flat varying float vFade;\n' + DITHER + TELL_FRAGMENT + TELL_DOTS)
        .replace('#include <map_fragment>', `if (spk() >= vFade) discard;
float side = fract(spk() * 7.31 + 0.37) < vSide.z ? vSide.y : vSide.x; vec3 at = vec3((vec2(mod(side, 4.0), floor(side * 0.25)) + vU) * vec2(0.25, 0.5), vM); vec2 gx = dFdx(vU) * vec2(0.25, 0.5), gy = dFdy(vU) * vec2(0.25, 0.5);
vec4 tx = textureGrad(uCol, at, gx, gy); if (tx.a < 0.34) discard;
diffuseColor.rgb = tx.rgb * tx.rgb * (vM == 6.0 ? vec3(1.0) : mix(vec3(0.86, 0.95, 0.9), vec3(1.18, 1.08, 0.86), vTv));`)
        .replace('#include <normal_fragment_begin>', `vec3 on = textureGrad(uNrm, at, gx, gy).xyz * 2.0 - 1.0; float cr = cos(vRot), sr = sin(vRot);
vec3 normal = normalize((viewMatrix * vec4(cr * on.x + sr * on.z, on.y, -sr * on.x + cr * on.z, 0.0)).xyz); vec3 nonPerturbedNormal = normal; float faceDirection = 1.0;`)
        .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a = vFade < 1.0 ? dots(vFade) : vSide.z > 0.0 && vSide.z < 1.0 ? dots(vSide.z) : told();');
    };
    // Every tree has its picture placed once. The shader leaves out those too far off, or so near that the real mesh stands there. Near ones have three rows of points,
    // so that they can bend.
    const [bends, plain] = [3, 1].map((rows) => new THREE.PlaneGeometry(1, 1, 1, rows).translate(0, 0.5, 0)), squares = new Map<string, Tree[]>(), box = new THREE.Box3();
    for (const t of this.trees) {
      const at = `${Math.floor(t.x / PATCH)} ${Math.floor(t.z / PATCH)}`, l = squares.get(at);
      if (l) l.push(t); else squares.set(at, [t]);
      this.hash.add(t.x, t.z, t);
    }
    for (const l of squares.values()) {
      const card = new THREE.InstancedBufferAttribute(new Float32Array(l.length * 4), 4), [near, far] = [bends, plain].map((g) => share(g).setAttribute('aCard', card)), mesh = inst(near, m, l.length), q: Patch = { mesh, near, far, card, at: new THREE.Vector3(), r: 0 };
      box.makeEmpty();
      l.forEach((t, i) => {
        const md = this.models[t.model], r = md.r * t.s, h = md.h * t.s;
        mesh.setMatrixAt(i, _fm.makeTranslation(t.x, t.y, t.z));
        card.setXYZW(i, t.model, t.rot, r * 2.12, h * 1.02);
        this.slot.set(t, [q, i]);
        // It can lean out of its place by two fifths of its height, and its crown a little farther.
        const o = r * 1.3 + h * 0.4;
        box.expandByPoint(_fp.set(t.x - o, t.y, t.z - o)).expandByPoint(_fp.set(t.x + o, t.y + h * 1.1, t.z + o));
      });
      mesh.receiveShadow = false;
      mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
      mesh.count = l.length;
      mesh.frustumCulled = true;
      mesh.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      box.getCenter(q.at);
      q.r = mesh.boundingSphere.radius;
      this.patches.push(q);
    }
  }

  /** Every tree within `r` metres of a spot, and a few beyond. */
  around(x: number, z: number, r: number, f: (t: Tree) => void) {
    this.hash.query(x, z, r, f);
  }
  set(t: Tree, alive: boolean) {
    t.alive = alive;
    this.dirty = true;
    const at = this.slot.get(t);
    if (!at) return;
    const [{ card }, i] = at;
    card.setW(i, alive ? this.models[t.model].h * 1.02 * t.s : 0);
    card.addUpdateRange(i * 4, 4);
    card.needsUpdate = true;
  }

  /** How far off trees are drawn, metres. */
  reach(cam: THREE.Vector3, far: number) {
    this.uFar.value = far;
    for (const { mesh, near, far: plain, at, r } of this.patches) {
      const d = hypot(at.x - cam.x, at.z - cam.z) - r;
      mesh.visible = d < far;
      mesh.geometry = d < 300 ? near : plain;
    }
  }
  update(cam: THREE.Vector3, far: number, lit?: Lit) {
    this.reach(cam, far);
    if (lit && (this.dirty || this.litAt.distanceToSquared(lit.at) >= 9 || !this.litFrom.equals(lit.from))) this.cast(lit);
    if (!this.dirty && this.at.distanceToSquared(cam) < 9) return;
    this.dirty = false;
    this.at.copy(cam);
    const { nn, nm } = this, N = this.models.length;
    for (let i = 0; i < N; i++) nn[i] = nm[i] = 0;
    // The camera may move three metres before this runs again, so both versions stay in for that much longer.
    const reach = this.band(0)[1] + 3;
    this.hash.query(cam.x, cam.z, reach, (t) => {
      if (!t.alive) return;
      const k = t.model, d = hypot(t.x - cam.x, t.z - cam.z);
      if (d > (isBush(k) ? this.band(k)[1] + 3 : reach)) return;
      _fm.compose(_fp.set(t.x, t.y, t.z), _fq.setFromAxisAngle(_fUp, t.rot), _fs.set(t.s, t.s, t.s));
      if (d < this.swap(k) && nn[k] < this.near[k].instanceMatrix.count) this.near[k].setMatrixAt(nn[k]++, _fm);
      else this.mid[k].setMatrixAt(nm[k]++, _fm);
    });
    for (let i = 0; i < N; i++) {
      this.put(this.near[i], nn[i]);
      this.put(this.mid[i], nm[i]);
    }
  }
  /** Which trees throw a shadow: all those of which some part stands in the round patch that the sun's picture holds, see textures.ts. */
  private cast(lit: Lit) {
    this.litAt.copy(lit.at);
    this.litFrom.copy(lit.from);
    const { ns } = this, N = this.models.length;
    for (let i = 0; i < N; i++) ns[i] = 0;
    const rad = (this.low ? SUN_R * 0.72 : SUN_R) / Math.max(0.3, lit.from.y) + 12;
    this.hash.query(lit.at.x, lit.at.z, rad, (t) => {
      const k = t.model, md = this.models[k];
      if (!t.alive || (this.low && isBush(k)) || !inSun(lit, t.x, t.y, t.z, md.r * t.s, md.h * t.s)) return;
      this.shade[k].setMatrixAt(ns[k]++, _fm.compose(_fp.set(t.x, t.y, t.z), _fq.setFromAxisAngle(_fUp, t.rot), _fs.set(t.s, t.s, t.s)));
    });
    for (let i = 0; i < N; i++) this.put(this.shade[i], ns[i]);
  }
  private put(i: THREE.InstancedMesh, n: number) {
    i.count = n;
    i.visible = n > 0;
    if (!n) return;
    i.instanceMatrix.clearUpdateRanges();
    i.instanceMatrix.addUpdateRange(0, n * 16);
    i.instanceMatrix.needsUpdate = true;
  }
}

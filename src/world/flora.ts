import * as THREE from 'three';
import { Rng } from '../core/math';
import { GLSL_STORM, linkStorm } from '../storm/shared';
import { Land } from './land';
import { GLSL_LAND } from './terrain';

const _box = new THREE.Box3();
const _bMin = new THREE.Vector3();
const _bMax = new THREE.Vector3();
const _fm = new THREE.Matrix4();
const _fq = new THREE.Quaternion();
const _fUp = new THREE.Vector3(0, 1, 0);
const _fp = new THREE.Vector3();
const _fs = new THREE.Vector3();
const _fId = new THREE.Quaternion();
const _fOne = new THREE.Vector3(1, 1, 1);

interface GrassLayer {
  span: number;
  n: number;
  tileSize: number;
  fullCount: number;
  geo: THREE.InstancedBufferGeometry;
  uCam: { value: THREE.Vector2 };
  tiles: { mesh: THREE.Mesh; ix: number; iz: number }[];
}

/** Grass, wheat and corn from one instanced clump. The field map decides height, colour and shape. */
export class Grass {
  readonly group = new THREE.Group();
  private layers: GrassLayer[] = [];
  private land: Land;

  constructor(land: Land, density: number) {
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
    const rnd = new Float32Array(perTile * 4);
    for (let i = 0; i < rnd.length; i++) rnd[i] = r.next();
    g.setAttribute('aRnd', new THREE.InstancedBufferAttribute(rnd, 4));
    g.instanceCount = perTile;
    const uCam = { value: new THREE.Vector2() };
    const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
    m.onBeforeCompile = (s) => {
      linkStorm(s);
      s.uniforms.uHeight = { value: land.heightTex };
      s.uniforms.uLand = { value: land.landTex };
      s.uniforms.uCam = uCam;
      s.uniforms.uBlades = { value: blades };
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>\n${GLSL_LAND}\n${GLSL_STORM}\nattribute vec4 aRnd; attribute vec2 aT; uniform vec2 uCam; uniform vec3 uPal[23]; uniform float uGrow[6]; uniform vec4 uVeg; centroid varying vec3 vCol; varying vec3 vTip; centroid varying vec3 vTop;`)
        .replace('#include <begin_vertex>', `
const float S = ${span.toFixed(1)};
const float T = ${tileSize.toFixed(4)};
vec2 tileO = modelMatrix[3].xz;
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
float gust = sin(uTime * (2.2 + sp * 0.12) + wp.x * 0.23 + wp.y * 0.19 + rnd.w * 2.0) * 0.5 + 0.5;
// Gusts crossing a field show as bands of bent, paler grass running downwind.
float gw = sin(dot(wp, normalize(w + 0.01)) * 0.09 - uTime * 2.4 + 1.5 * sin(dot(wp, vec2(-w.y, w.x) / (sp + 0.01)) * 0.05)) * 0.5 + 0.5;
float bend = (1.0 - exp(-sp * 0.045)) * (0.45 + 0.35 * gust + 0.4 * gw);
float bt = t * t * bend * H;
q.xz += normalize(w + 0.001) * bt * 1.05;
q.y -= bt * bend * 0.55;
// Shorter toward the edge of what is drawn, so it never appears from nowhere.
q.y *= 1.0 - 0.75 * smoothstep(0.78, 1.0, d);
vec3 transformed = vec3(lp.x, hr.x - 0.03 - 0.05 * min(H, 0.5), lp.y) + q;
float br = (0.8 + 0.4 * rnd.w);
// Further off a clump takes on the colour of the field, so the far ring joins the painted ground without dots.
if (ty == 0 || ty == 5 || ty == 4) { vec3 gr = ty == 0 ? mix(uPal[0], uPal[1], 0.55) : ty == 4 ? mix(uPal[8], uPal[9], 0.4) : mix(uPal[10], uPal[11], 0.6); float fk = 0.75 * smoothstep(18.0, 85.0, distance(wp, cameraPosition.xz)); c0 = mix(c0, gr * 0.9, fk); c1 = mix(c1, gr * 1.15, fk); }
vCol = c0 * br; vTop = mix(c0, c1, 0.70 + 0.32 * gw) * br * (ty == 0 || ty == 5 ? 0.86 : 1.05); if (ty != 5) { vec3 tone = mix(vec3(0.78, 0.86, 0.80), vec3(1.18, 1.07, 0.97), mod(ld.a * 255.0, 128.0) / 120.0); vCol *= tone; vTop *= tone; }
// Short grass is a row of small tufts, not one tuft squashed flat.
float rep = pic > 1.5 ? 1.0 : clamp(floor(wd / (H * 1.25) + 0.5), 1.0, 4.0);
vTip = vec3(aT.x, t, pic + rep * 0.2);`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\ncentroid varying vec3 vCol; centroid varying vec3 vTop; varying vec3 vTip; uniform sampler2D uBlades;')
        .replace('#include <map_fragment>', `float pc = floor(vTip.z), bq = vTip.x * floor(fract(vTip.z) * 5.0 + 0.5); vec2 bu = (vec2(mod(pc, 4.0), 1.0 - floor(pc / 4.0)) + 0.006 + vec2(1.0 - abs(mod(bq, 2.0) - 1.0), vTip.y) * 0.988) / vec2(4.0, 2.0);
// Blades come out of the ground one by one, not along a line.
if (vTip.y < 0.13 * fract(sin(floor(bq * 26.0) * 12.9898) * 43758.5453)) discard;
vec4 bx = texture2D(uBlades, bu); float bd = length(vViewPosition);
if (bx.a < mix(0.42, 0.16, smoothstep(8.0, 60.0, bd))) discard;
diffuseColor.rgb = mix(vCol, vTop, smoothstep(0.0, 0.65, vTip.y)) * mix(vec3(dot(bx.rgb * bx.rgb, vec3(0.6, 1.1, 0.3))), 2.0 * bx.rgb * bx.rgb, mix(0.5, 0.15, smoothstep(20.0, 80.0, bd)));`)
        .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz); vec3 nonPerturbedNormal = normal; float faceDirection = 1.0;');
    };
    const tiles: GrassLayer['tiles'] = [];
    for (let iz = 0; iz < n; iz++) {
      for (let ix = 0; ix < n; ix++) {
        const mesh = new THREE.Mesh(g, m);
        mesh.frustumCulled = false;
        mesh.receiveShadow = !far;
        this.group.add(mesh);
        tiles.push({ mesh, ix, iz });
      }
    }
    this.layers.push({ span, n, tileSize, fullCount: perTile, geo: g, uCam, tiles });
  }

  /** `small` is for inset cameras, where the outer ring of grass would be invisible. */
  update(cam: THREE.Vector3, dir: THREE.Vector3, frustum?: THREE.Frustum, small = false) {
    const l = Math.hypot(dir.x, dir.z) || 1;
    const dx = dir.x / l, dz = dir.z / l;
    for (let i = 0; i < this.layers.length; i++) {
      const L = this.layers[i];
      if (i > 0 && small) {
        for (const t of L.tiles) t.mesh.visible = false;
        continue;
      }
      L.geo.instanceCount = small ? Math.ceil(L.fullCount * 0.45) : L.fullCount;
      const k = i ? 78 : 24;
      const cx = cam.x + dx * k, cz = cam.z + dz * k;
      L.uCam.value.set(cx, cz);
      const S = L.span, T = L.tileSize, R2 = (S * 0.5) * (S * 0.5);
      for (const t of L.tiles) {
        const ox = (t.ix + 0.5) * T, oz = (t.iz + 0.5) * T;
        const wx = Math.round((cx - ox) / S) * S + t.ix * T;
        const wz = Math.round((cz - oz) / S) * S + t.iz * T;
        const qx = wx > cx ? wx - cx : cx > wx + T ? cx - (wx + T) : 0;
        const qz = wz > cz ? wz - cz : cz > wz + T ? cz - (wz + T) : 0;
        if (qx * qx + qz * qz > R2) {
          t.mesh.visible = false;
          continue;
        }
        if (frustum) {
          const h0 = this.land.terrain(wx, wz);
          const h1 = this.land.terrain(wx + T, wz);
          const h2 = this.land.terrain(wx, wz + T);
          const h3 = this.land.terrain(wx + T, wz + T);
          const hc = this.land.terrain(wx + T * 0.5, wz + T * 0.5);
          const y0 = Math.min(h0, h1, h2, h3, hc) - 1.5;
          const y1 = Math.max(h0, h1, h2, h3, hc) + 3.5;
          _box.set(_bMin.set(wx - 1.5, y0, wz - 1.5), _bMax.set(wx + T + 1.5, y1, wz + T + 1.5));
          if (!frustum.intersectsBox(_box)) {
            t.mesh.visible = false;
            continue;
          }
        }
        t.mesh.visible = true;
        t.mesh.position.set(wx, 0, wz);
      }
    }
  }
}

/** Tree meshes and the leaf picture, made by tools/art/trees.mjs, sprays.py and atlas.py. */
interface Lod { v: number; nv: number; i: number; ni: number; big: boolean }
interface Model { name: string; h: number; leaf: number; r: number; trunk: number; lods: Lod[] }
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
const OF = [[0, 1, 2], [3, 4], [5], [6], [7, 8], [9, 10]];
const BUSH = OF[4], isBush = (k: number) => k === BUSH[0] || k === BUSH[1];
/** What the light does to each kind of leaf: oak, elm, cottonwood, brush, cedar, pine, and none. */
const TINT: [number, number, number][] = [
  [2.5, 2.0, 1.9], [2.0, 1.8, 1.7], [2.3, 2.0, 2.0], [2.2, 2.0, 2.0], [2.3, 1.9, 1.8], [2.6, 2.1, 2.0], [1, 1, 1],
];
const BARK = (leaf: number): [number, number, number] =>
  leaf < 0 ? [0.25, 0.225, 0.195] : leaf === 5 ? [0.21, 0.135, 0.095] : [0.15, 0.128, 0.105];
const VIEWS = 8;
const CELL = 256;
/** Speckled hand-over between the thin mesh and the picture, so trees do not pop as the truck passes. */
const DITHER = 'float spk(){ return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); }';
export interface Tree { x: number; y: number; z: number; s: number; rot: number; kind: number; model: number; alive: boolean }

/** Trees at three levels of detail: full mesh, thin mesh, and pictures of the full mesh from eight sides. */
let pictures: { col: THREE.Texture; nrm: THREE.Texture } | null = null;
export class Forest {
  readonly group = new THREE.Group();
  readonly trees: Tree[] = [];
  readonly mats: THREE.Material[] = [];
  readonly nearGeo: THREE.BufferGeometry[] = [];
  readonly farGeo: THREE.BufferGeometry[] = [];
  private models: Model[] = [];
  private near: THREE.InstancedMesh[] = [];
  private mid: THREE.InstancedMesh[] = [];
  private cards!: THREE.InstancedMesh;
  private aCard!: THREE.InstancedBufferAttribute;
  private at = new THREE.Vector3(1e9, 0, 0);
  private far = 0;
  private dirty = true;

  /** Distances over which a model hands over to its picture. */
  private band(k: number): [number, number] {
    const b = 105 * this.detail * (isBush(k) ? 0.45 : 1);
    return [b * 0.82, b];
  }

  constructor(private detail: number) {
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
      this.mats.push(this.leafMaterial(m, this.mats.length));
    }
  }

  private leafMaterial(md: Model, k: number) {
    const [b0, b1] = this.band(k);
    const uBand = { value: new THREE.Vector2(b0, b1) };
    const uHInv = { value: 0.9 / md.h };
    const uTint = { value: new THREE.Vector3(...TINT[md.leaf < 0 ? 6 : md.leaf]) };
    const uBarkCol = { value: new THREE.Vector3(...BARK(md.leaf)) };
    const uBarkScale = { value: md.leaf === 5 ? 3.0 : 2.0 };
    const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, map: leaves });
    m.onBeforeCompile = (s) => {
      linkStorm(s);
      s.uniforms.uTwigN = { value: leavesN };
      s.uniforms.uBark = { value: bark };
      s.uniforms.uBand = uBand;
      s.uniforms.uHInv = uHInv;
      s.uniforms.uTint = uTint;
      s.uniforms.uBarkCol = uBarkCol;
      s.uniforms.uBarkScale = uBarkScale;
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>\n${GLSL_STORM}\nuniform vec2 uBand; uniform float uHInv; attribute vec2 aLeaf; centroid varying vec3 vLeaf; varying vec3 vTp; flat varying float vFade;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
{ vec2 ip = vec2(0.0);
#ifdef USE_INSTANCING
 ip = instanceMatrix[3].xz;
 vFade = smoothstep(uBand.x, uBand.y, distance(ip, cameraPosition.xz));
#else
 vFade = 0.0;
#endif
 vLeaf = vec3(aLeaf, fract(ip.x * 0.137 + ip.y * 0.071)); vTp = position;
 vec2 w = stormWind(ip); float sp = length(w); float hh = position.y * position.y * uHInv * 0.12;
 float g = 0.55 + 0.45 * sin(uTime * (1.6 + sp * 0.05) + ip.x * 0.7 + position.y * 0.35);
 vec2 dw = normalize(w + 0.001) * (1.0 - exp(-sp * 0.022)) * hh * g * 1.4;
#ifdef USE_INSTANCING
 vec2 ax = normalize(instanceMatrix[0].xz); dw = vec2(dot(dw, ax), dot(dw, vec2(-ax.y, ax.x)));
#endif
 transformed.xz += dw;
 // Each spray of leaves flutters about its stem, harder at the tip.
 float ph = uTime * (6.0 + sp * 0.12) + position.x * 3.1 + position.z * 2.7 + position.y * 1.3;
 transformed += max(0.0, aLeaf.x * 2.5 - 1.5) * vec3(sin(ph), 0.6 * sin(ph * 1.31 + 1.0), cos(ph * 0.87)) * min(0.025 + sp * 0.0022, 0.17); }`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uTint; uniform vec3 uBarkCol; uniform float uBarkScale; centroid varying vec3 vLeaf; varying vec3 vTp; flat varying float vFade; float trans; uniform sampler2D uTwigN; uniform sampler2D uBark;\n' + DITHER)
        .replace('#include <map_fragment>', `
if (vFade > 0.0 && spk() < vFade) discard;
trans = 0.0;
if (vLeaf.x > 0.5) {
  vec4 tx = texture2D(map, vMapUv);
  // Far off, small gaps close up: ask for less of a leaf, or crowns thin out with distance.
  if (tx.a < mix(0.45, 0.22, smoothstep(15.0, 90.0, length(vViewPosition)))) discard;
  float l = dot(tx.rgb, vec3(0.3, 0.55, 0.15));
  diffuseColor.rgb = mix(vec3(l), tx.rgb, 0.72) * uTint * mix(vec3(0.84, 0.94, 0.9), vec3(1.2, 1.08, 0.84), vLeaf.z) * vLeaf.y;
  trans = 0.6 * vLeaf.y;
} else {
  vec3 bk = texture2D(uBark, vec2(vMapUv.x * uBarkScale, vTp.y * 0.55)).rgb;
  diffuseColor.rgb = 2.0 * bk * bk * uBarkCol * vLeaf.y;
}`)
        // Leaves are lit from both sides, with light glowing through from behind.
        .replace('#include <normal_fragment_begin>', `vec3 normal = dot(vNormal, vNormal) > 1e-8 ? normalize(vNormal) : vec3(0.0, 0.0, 1.0);
if (vLeaf.x > 0.5 && length(vViewPosition) < 70.0) {
  // Each leaf on the card tilts its own way. The card's own axes come from how its picture runs across the screen.
  vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition); vec2 ux = dFdx(vMapUv), uy = dFdy(vMapUv); vec3 T = normalize(px * uy.y - py * ux.y + 1e-7), B = normalize(py * ux.x - px * uy.x + 1e-7);
  float dt = sign(ux.x * uy.y - ux.y * uy.x); vec3 tn = texture2D(uTwigN, vMapUv).rgb * 2.0 - 1.0; normal = normalize(normal + (T * tn.x + B * tn.y) * dt * 0.75 * (1.0 - smoothstep(35.0, 70.0, length(vViewPosition))));
}
vec3 nonPerturbedNormal = normal; float faceDirection = 1.0;`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
 if (trans > 0.0) { vec3 ld = directionalLights[0].direction; float bk = pow(clamp(dot(normalize(vViewPosition), -ld), 0.0, 1.0), 3.0) + 0.25 * clamp(-dot(normal, ld), 0.0, 1.0);
  reflectedLight.directDiffuse += directionalLights[0].color * diffuseColor.rgb * vec3(1.15, 1.25, 0.6) * bk * trans * 0.45; }
#endif`);
    };
    m.customProgramCacheKey = () => 'tree-leaf';
    return m;
  }

  plant(x: number, y: number, z: number, kind: number, s: number, rot: number) {
    const o = OF[kind];
    const t: Tree = { x, y, z, s, rot, kind, model: o[Math.floor(Math.abs(Math.sin(x * 12.9 + z * 78.2) * 43758.5)) % o.length], alive: true };
    this.trees.push(t);
    return t;
  }

  /** Photographs every model from eight sides, so far trees cost two triangles each. */
  private bake(r: THREE.WebGLRenderer) {
    // The trees are the same everywhere, so once is enough.
    if (pictures) return pictures;
    const N = this.models.length;
    const mk = () => {
      const rt = new THREE.WebGLArrayRenderTarget(CELL * 4, CELL * 2, N, { depthBuffer: true });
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
        rt.viewport.set(0, 0, CELL * 4, CELL * 2);
        r.setRenderTarget(rt, k);
        r.clear();
        for (let v = 0; v < VIEWS; v++) {
          const a = (v / VIEWS) * Math.PI * 2;
          cam.position.set(Math.sin(a), 0, Math.cos(a));
          cam.lookAt(0, 0, 0);
          rt.viewport.set((v % 4) * CELL, Math.floor(v / 4) * CELL, CELL, CELL);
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
    return (pictures = { col: col.texture, nrm: nrm.texture });
  }

  build(r: THREE.WebGLRenderer) {
    const count = this.models.map((_, i) => this.trees.filter((t) => t.model === i).length);
    const inst = (g: THREE.BufferGeometry, m: THREE.Material, n: number, shadow: boolean) => {
      const q = new THREE.InstancedMesh(g, m, Math.max(1, n));
      q.frustumCulled = false;
      q.count = 0;
      q.castShadow = shadow;
      q.receiveShadow = true;
      q.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(q);
      return q;
    };
    const d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide, map: leaves });
    d.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aLeaf; varying float vLeaf;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLeaf = aLeaf.x;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vLeaf;').replace('#include <map_fragment>', `if (vLeaf > 0.5 && texture2D(map, vMapUv).a < 0.4) discard;`);
    };
    d.customProgramCacheKey = () => 'treeD';
    this.models.forEach((_, i) => {
      this.near.push(inst(this.nearGeo[i], this.mats[i], Math.min(count[i], 140), true));
      this.mid.push(inst(this.farGeo[i], this.mats[i], count[i], false));
      this.near[i].customDepthMaterial = this.mid[i].customDepthMaterial = d;
    });
    const tex = this.bake(r);
    const g = new THREE.PlaneGeometry(1, 1);
    g.translate(0, 0.5, 0);
    this.aCard = new THREE.InstancedBufferAttribute(new Float32Array(this.trees.length * 4), 4);
    this.aCard.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aCard', this.aCard);
    const m = new THREE.MeshLambertMaterial();
    m.onBeforeCompile = (s) => {
      s.uniforms.uCol = { value: tex.col };
      s.uniforms.uNrm = { value: tex.nrm };
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aCard; flat varying float vM; varying vec2 vU; flat varying float vRot; flat varying float vTv; flat varying float vFade;')
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
        .replace('#include <begin_vertex>', `
vec3 ip = instanceMatrix[3].xyz; vec2 to = normalize(cameraPosition.xz - ip.xz);
float an = atan(to.x, to.y) - aCard.y; float v = mod(floor(an / 6.2831853 * ${VIEWS}.0 + 0.5), ${VIEWS}.0);
vU = (vec2(mod(v, 4.0), floor(v / 4.0)) + vec2(position.x + 0.5, position.y) * 0.992 + 0.004) / vec2(4.0, 2.0);
{ float e = abs(aCard.x - ${BUSH[0] + 0.5}) < 0.75 ? ${this.band(OF[4][0])[1].toFixed(2)} : ${this.band(0)[1].toFixed(2)}; vFade = smoothstep(e * 0.82, e, distance(ip.xz, cameraPosition.xz)); }
vM = aCard.x; vRot = aCard.y; vTv = fract(ip.x * 0.137 + ip.z * 0.071);
vec3 transformed = vec3(to.y * position.x * aCard.z, position.y * aCard.w, -to.x * position.x * aCard.z);`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nprecision highp sampler2DArray; uniform sampler2DArray uCol; uniform sampler2DArray uNrm; flat varying float vM; varying vec2 vU; flat varying float vRot; flat varying float vTv; flat varying float vFade;\n' + DITHER)
        .replace('#include <map_fragment>', `vec4 tx = texture(uCol, vec3(vU, vM)); if (tx.a < 0.34 || spk() >= vFade) discard;
diffuseColor.rgb = tx.rgb * tx.rgb * (vM == 6.0 ? vec3(1.0) : mix(vec3(0.86, 0.95, 0.9), vec3(1.18, 1.08, 0.86), vTv));`)
        .replace('#include <normal_fragment_begin>', `vec3 on = texture(uNrm, vec3(vU, vM)).xyz * 2.0 - 1.0; float cr = cos(vRot), sr = sin(vRot);
vec3 normal = normalize((viewMatrix * vec4(cr * on.x + sr * on.z, on.y, -sr * on.x + cr * on.z, 0.0)).xyz); vec3 nonPerturbedNormal = normal; float faceDirection = 1.0;`);
    };
    this.cards = inst(g, m, this.trees.length, false);
    this.cards.receiveShadow = false;
  }

  set(t: Tree, alive: boolean) {
    t.alive = alive;
    this.dirty = true;
  }

  update(cam: THREE.Vector3, far: number) {
    if (!this.dirty && this.at.distanceToSquared(cam) < 9 && far === this.far) return;
    this.dirty = false;
    this.far = far;
    this.at.copy(cam);
    const nn = this.models.map(() => 0), nm = this.models.map(() => 0);
    let nc = 0;
    // The camera may move three metres before this runs again, so both versions stay in for that much longer.
    const A = 34 * this.detail, bands = this.models.map((_, k) => this.band(k));
    for (const t of this.trees) {
      if (!t.alive) continue;
      const d = Math.hypot(t.x - cam.x, t.z - cam.z), bush = t.kind === 4;
      if (d > (bush ? Math.min(far, 420) : far)) continue;
      _fp.set(t.x, t.y, t.z);
      const k = t.model;
      const [b0, b1] = bands[k];
      if (d < b1 + 3) {
        _fm.compose(_fp, _fq.setFromAxisAngle(_fUp, t.rot), _fs.set(t.s, t.s, t.s));
        if (d < (bush ? A * 0.6 : A) && nn[k] < this.near[k].instanceMatrix.count) this.near[k].setMatrixAt(nn[k]++, _fm);
        else this.mid[k].setMatrixAt(nm[k]++, _fm);
      }
      if (d > b0 - 3) {
        const md = this.models[k];
        this.cards.setMatrixAt(nc, _fm.compose(_fp, _fId, _fOne));
        this.aCard.setXYZW(nc++, k, t.rot, md.r * 2.12 * t.s, md.h * 1.02 * t.s);
      }
    }
    const put = (i: THREE.InstancedMesh, n: number) => {
      i.count = n;
      i.visible = n > 0;
      i.instanceMatrix.clearUpdateRanges();
      i.instanceMatrix.addUpdateRange(0, n * 16);
      i.instanceMatrix.needsUpdate = true;
    };
    this.models.forEach((_, i) => {
      put(this.near[i], nn[i]);
      put(this.mid[i], nm[i]);
    });
    put(this.cards, nc);
    this.aCard.clearUpdateRanges();
    this.aCard.addUpdateRange(0, nc * 4);
    this.aCard.needsUpdate = true;
  }
}

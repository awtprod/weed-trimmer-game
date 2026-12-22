import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Rng } from '../core/math';
import { GLSL_STORM, linkStorm } from '../storm/shared';
import { Land } from './land';
import { HALF } from './roads';
import { GLSL_LAND } from './terrain';

/** Grass, wheat and corn from one instanced clump. The field map decides height, colour and shape. */
export class Grass {
  readonly group = new THREE.Group();
  private mats: { uCam: { value: THREE.Vector2 } }[] = [];

  constructor(land: Land, density: number) {
    if (density <= 0) return;
    this.layer(land, Math.round(46000 * density), 74, 6, 1);
    this.layer(land, Math.round(44000 * density), 200, 5, 1.9);
  }

  private layer(land: Land, count: number, span: number, blades: number, wide: number) {
    const r = new Rng(9);
    const pos: number[] = [], idx: number[] = [], aux: number[] = [];
    for (let b = 0; b < blades; b++) {
      const a = r.range(0, 6.28);
      const ox = r.range(-0.17, 0.17) * wide;
      const oz = r.range(-0.17, 0.17) * wide;
      const h = r.range(0.7, 1);
      const lean = r.range(0.05, 0.3);
      const base = pos.length / 3;
      const segs = 3;
      for (let k = 0; k <= segs; k++) {
        const t = k / segs;
        const w = (1 - t * t * 0.92) * 0.021 * wide;
        const l = lean * t * t;
        for (const s of [-1, 1]) {
          pos.push(ox + Math.cos(a) * w * s + Math.sin(a) * l, t * h, oz + Math.sin(a) * w * s - Math.cos(a) * l);
          aux.push(t, b / blades);
        }
        if (k < segs) idx.push(base + k * 2, base + k * 2 + 1, base + k * 2 + 2, base + k * 2 + 1, base + k * 2 + 3, base + k * 2 + 2);
      }
    }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setAttribute('aT', new THREE.Float32BufferAttribute(aux, 2));
    g.setIndex(idx);
    const rnd = new Float32Array(count * 4);
    for (let i = 0; i < rnd.length; i++) rnd[i] = r.next();
    g.setAttribute('aRnd', new THREE.InstancedBufferAttribute(rnd, 4));
    g.instanceCount = count;
    const uCam = { value: new THREE.Vector2() };
    const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
    m.onBeforeCompile = (s) => {
      linkStorm(s);
      s.uniforms.uHeight = { value: land.heightTex };
      s.uniforms.uLand = { value: land.landTex };
      s.uniforms.uCam = uCam;
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>\n${GLSL_LAND}\n${GLSL_STORM}\nattribute vec4 aRnd; attribute vec2 aT; uniform vec2 uCam; varying vec3 vCol; varying float vTip;`)
        .replace('#include <begin_vertex>', `
const float S = ${span.toFixed(1)};
vec2 wp = uCam + mod(aRnd.xy * S - uCam + S * 0.5, S) - S * 0.5;
vec2 hr = heightAt(wp);
vec4 ld = landAt(wp);
int ty = int(ld.r * 255.0 + 0.5);
float d = distance(wp, uCam) / (S * 0.5);
float keep = step(d, 0.55 + 0.45 * aRnd.w) * smoothstep(0.3, 1.1, hr.y - aRnd.z * 1.1) * (1.0 - smoothstep(0.35, 0.6, ld.b)) * (1.0 - step(0.3, ld.g));
float H = 0.34; vec3 c0 = vec3(0.10, 0.125, 0.04), c1 = vec3(0.25, 0.27, 0.10); float wd = 1.0;
if (ty == 0) { H = 0.30 + 0.38 * aRnd.z; c1 = mix(vec3(0.21, 0.27, 0.085), vec3(0.43, 0.37, 0.17), aRnd.w * aRnd.z * 1.6); }
else if (ty == 1) { H = 0.92 + 0.14 * aRnd.z; c0 = vec3(0.23, 0.165, 0.065); c1 = vec3(0.70, 0.52, 0.225) * (0.85 + 0.3 * aRnd.w); wd = 1.25; }
else if (ty == 2) { H = 1.75 + 0.55 * aRnd.z; c0 = vec3(0.05, 0.08, 0.02); c1 = vec3(0.21, 0.30, 0.085); wd = 3.0; keep *= step(aRnd.w, 0.8); }
else if (ty == 3) { H = 0.0; keep = 0.0; }
else if (ty == 4) { H = 0.13; c0 = vec3(0.25, 0.2, 0.09); c1 = vec3(0.47, 0.40, 0.19); }
else { H = 0.13 + 0.10 * aRnd.z + 0.16 * smoothstep(4.0, 8.0, hr.y); }
float a = aRnd.z * 6.283;
vec3 q = position; q.xz *= wd; q.xz = mat2(cos(a), -sin(a), sin(a), cos(a)) * q.xz;
if (ty == 1) q.xz *= 1.0 + 0.9 * smoothstep(0.72, 0.86, aT.x) * (1.0 - smoothstep(0.98, 1.0, aT.x));
q.y *= H;
vec2 w = stormWind(wp);
float sp = length(w);
float gust = sin(uTime * (2.2 + sp * 0.12) + wp.x * 0.23 + wp.y * 0.19 + aRnd.w * 2.0) * 0.5 + 0.5;
float gw = sin(dot(wp, normalize(w + 0.01)) * 0.09 - uTime * 2.4) * 0.5 + 0.5;
float bend = (1.0 - exp(-sp * 0.045)) * (0.45 + 0.35 * gust + 0.4 * gw);
float bt = aT.x * aT.x * bend * H;
q.xz += normalize(w + 0.001) * bt * 1.05;
q.y -= bt * bend * 0.55;
vec3 transformed = vec3(wp.x, hr.x - 0.02, wp.y) + q * keep;
vCol = mix(c0, c1, aT.x * (0.75 + 0.35 * gw)) * (0.8 + 0.4 * aRnd.w); vTip = aT.x;`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vCol; varying float vTip;')
        .replace('#include <map_fragment>', 'diffuseColor.rgb = vCol;')
        .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz); vec3 nonPerturbedNormal = normal; float faceDirection = 1.0;');
    };
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    this.mats.push({ uCam });
    this.group.add(mesh);
  }

  update(cam: THREE.Vector3, dir: THREE.Vector3) {
    // Shift the patch forward so fewer blades sit behind the camera.
    this.mats.forEach((m, i) => {
      const k = i ? 78 : 24;
      const l = Math.hypot(dir.x, dir.z) || 1;
      m.uCam.value.set(cam.x + (dir.x / l) * k, cam.z + (dir.z / l) * k);
    });
  }
}

function leafTexture(kind: number) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const r = new Rng(40 + kind);
  for (let i = 0; i < (kind === 1 ? 520 : 430); i++) {
    const a = r.range(0, 6.28);
    const d = Math.sqrt(r.next()) * 108;
    const x = 128 + Math.cos(a) * d;
    const y = 128 + Math.sin(a) * d * 0.9;
    const l = 60 + (i / 300) * 90 + r.range(-35, 75);
    g.save();
    g.translate(x, y);
    g.rotate(r.range(0, 6.28));
    g.fillStyle = `rgb(${l},${l},${l})`;
    g.beginPath();
    if (kind === 1) g.ellipse(0, 0, 13, 1.8, 0, 0, 6.28);
    else g.ellipse(0, 0, r.range(6, 10), r.range(2.6, 4.4), 0, 0, 6.28);
    g.fill();
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  t.generateMipmaps = true;
  return t;
}

function limb(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number) {
  const L = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r1, r0, L, 6, 1);
  g.translate(0, L / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
  g.translate(a.x, a.y, a.z);
  return g;
}

/** Returns bark and leaves as two geometry groups. */
function treeGeometry(kind: number, detail: number) {
  const r = new Rng(100 + kind * 7);
  const wood: THREE.BufferGeometry[] = [];
  const leaves: THREE.BufferGeometry[] = [];
  const tips: { p: THREE.Vector3; s: number }[] = [];
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const H = [8.5, 13, 6.5, 8][kind];
  const centre = v(0, H * 0.66, 0);
  if (kind === 2) {
    wood.push(limb(v(0, 0, 0), v(0.1, H * 0.92, 0), 0.2, 0.04));
    for (let i = 0; i < 46; i++) {
      const t = i / 46;
      const y = 0.5 + t * (H - 0.6);
      const a = i * 2.4;
      const rr = (1 - t) * 1.65 + 0.15;
      tips.push({ p: v(Math.cos(a) * rr * 0.6, y, Math.sin(a) * rr * 0.6), s: rr * 1.15 + 0.4 });
    }
    centre.y = H * 0.45;
  } else {
    let p = v(0, -0.3, 0);
    const forks = kind === 1 ? 6 : 5;
    const trunkTop = H * (kind === 1 ? 0.5 : 0.34);
    const top = v(r.range(-0.4, 0.4), trunkTop, r.range(-0.4, 0.4));
    wood.push(limb(p, top, 0.34 + H * 0.012, 0.22));
    p = top;
    for (let i = 0; i < forks; i++) {
      const a = (i / forks) * 6.28 + r.range(-0.4, 0.4);
      const out = H * (kind === 1 ? 0.2 : 0.32) * r.range(0.7, 1.15);
      const e = v(p.x + Math.cos(a) * out, trunkTop + (H - trunkTop) * r.range(0.35, 0.8), p.z + Math.sin(a) * out);
      const s = p.clone().lerp(v(0, 0, 0), r.range(0, 0.25));
      wood.push(limb(s, e, 0.16, 0.06));
      for (let k = 0; k < 4; k++) {
        const e2 = e.clone().add(v(r.range(-1, 1), r.range(-0.2, 1), r.range(-1, 1)).multiplyScalar(H * 0.16));
        wood.push(limb(e, e2, 0.055, 0.015));
        if (kind !== 3) for (let q = 0; q < 3; q++) tips.push({ p: e2.clone().add(v(r.range(-1, 1), r.range(-0.6, 0.8), r.range(-1, 1)).multiplyScalar(H * 0.075)), s: H * r.range(0.17, 0.27) });
      }
    }
  }
  const use = detail > 0.9 ? tips : tips.filter((_, i) => i % 3 === 0).map((t) => ({ p: t.p, s: t.s * 1.65 }));
  for (const t of use)
    for (let k = 0; k < (detail > 0.9 ? 2 : 1); k++) {
      const g = new THREE.PlaneGeometry(t.s, t.s);
      g.rotateX(r.range(-0.9, 0.9));
      g.rotateY(r.range(0, 6.28));
      g.translate(t.p.x, t.p.y, t.p.z);
      const n = g.getAttribute('normal') as THREE.BufferAttribute;
      const pp = g.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < 4; i++) {
        const d = v(pp.getX(i), pp.getY(i), pp.getZ(i)).sub(centre).normalize();
        n.setXYZ(i, d.x, d.y * 0.8 + 0.35, d.z);
      }
      leaves.push(g);
    }
  const tag = (g: THREE.BufferGeometry, l: number) => {
    g.setAttribute('aLeaf', new THREE.Float32BufferAttribute(new Array(g.getAttribute('position').count).fill(l), 1));
    return g;
  };
  return mergeGeometries([...(detail > 0.9 ? wood : wood.slice(0, 6)).map((g) => tag(g, 0)), ...leaves.map((g) => tag(g, 1))]);
}

export interface Tree { x: number; y: number; z: number; s: number; rot: number; kind: number; mesh: THREE.InstancedMesh; index: number; alive: boolean }

const REGION = 512;
/** Trees in per-region batches with a near and a far mesh. */
export class Forest {
  readonly group = new THREE.Group();
  readonly trees: Tree[] = [];
  private batches: { mesh: THREE.InstancedMesh; near: THREE.BufferGeometry; far: THREE.BufferGeometry; c: THREE.Vector3; r: number }[] = [];
  readonly mats: THREE.MeshLambertMaterial[] = [];
  readonly nearGeo: THREE.BufferGeometry[] = [];
  private farGeo: THREE.BufferGeometry[] = [];
  private depth: THREE.MeshDepthMaterial[] = [];

  constructor() {
    const tex = [leafTexture(0), leafTexture(0), leafTexture(1), leafTexture(0)];
    const tint = ['vec3(0.125,0.165,0.055)', 'vec3(0.175,0.205,0.075)', 'vec3(0.07,0.105,0.055)', 'vec3(0.2)'];
    for (let k = 0; k < 4; k++) {
      this.nearGeo.push(treeGeometry(k, 1));
      this.farGeo.push(treeGeometry(k, 0.4));
      const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, map: tex[k] });
      const sway = `
{ vec2 ip = vec2(0.0);
#ifdef USE_INSTANCING
 ip = instanceMatrix[3].xz;
#endif
 vec2 w = stormWind(ip); float sp = length(w); float hh = position.y * position.y * 0.011;
 float g = 0.55 + 0.45 * sin(uTime * (1.6 + sp * 0.05) + ip.x * 0.7 + position.y * 0.35);
 vec2 dw = normalize(w + 0.001) * (1.0 - exp(-sp * 0.022)) * hh * g * 1.4;
#ifdef USE_INSTANCING
 vec2 ax = normalize(instanceMatrix[0].xz); dw = vec2(dot(dw, ax), dot(dw, vec2(-ax.y, ax.x)));
#endif
 transformed.xz += dw;
 transformed += aLeaf * sin(uTime * (7.0 + sp * 0.1) + position.x * 5.0 + position.z * 4.0) * min(0.03 + sp * 0.002, 0.16); }`;
      m.onBeforeCompile = (s) => {
        linkStorm(s);
        s.vertexShader = s.vertexShader
          .replace('#include <common>', `#include <common>\n${GLSL_STORM}\nattribute float aLeaf; varying float vLeaf; varying float vTv;`)
          .replace('#include <begin_vertex>', `#include <begin_vertex>\n vLeaf = aLeaf; vTv = 0.5;\n#ifdef USE_INSTANCING\n vTv = fract(instanceMatrix[3].x * 0.137);\n#endif\n${sway}`);
        s.fragmentShader = s.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying float vLeaf; varying float vTv;')
          .replace('#include <map_fragment>', `
if (vLeaf > 0.5) { vec4 tx = texture2D(map, vMapUv); if (tx.a < 0.42) discard; diffuseColor.rgb = ${tint[k]} * (0.18 + tx.r * 1.35) * (0.75 + 0.5 * vTv); }
else diffuseColor.rgb = vec3(0.155, 0.125, 0.095) * (0.75 + 0.3 * sin(vMapUv.x * 60.0));`)
          .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal; float faceDirection = 1.0;');
      };
      m.customProgramCacheKey = () => `tree${k}`;
      this.mats.push(m);
      const d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide, map: tex[k] });
      d.onBeforeCompile = (s) => {
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aLeaf; varying float vLeaf;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLeaf = aLeaf;');
        s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vLeaf;').replace('#include <map_fragment>', 'if (vLeaf > 0.5 && texture2D(map, vMapUv).a < 0.42) discard;');
      };
      this.depth.push(d);
    }
  }

  plant(x: number, y: number, z: number, kind: number, s: number, rot: number) {
    const t = { x, y, z, s, rot, kind, index: 0, alive: true } as Tree;
    this.trees.push(t);
    return t;
  }

  build() {
    const by = new Map<string, Tree[]>();
    for (const t of this.trees) {
      const k = `${t.kind}|${Math.floor((t.x + HALF) / REGION)}|${Math.floor((t.z + HALF) / REGION)}`;
      const a = by.get(k);
      if (a) a.push(t);
      else by.set(k, [t]);
    }
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    for (const list of by.values()) {
      const kind = list[0].kind;
      const mesh = new THREE.InstancedMesh(this.nearGeo[kind], this.mats[kind], list.length);
      const box = new THREE.Box3();
      list.forEach((t, i) => {
        t.mesh = mesh;
        t.index = i;
        mesh.setMatrixAt(i, m.compose(new THREE.Vector3(t.x, t.y, t.z), q.setFromAxisAngle(up, t.rot), new THREE.Vector3(t.s, t.s, t.s)));
        box.expandByPoint(new THREE.Vector3(t.x, t.y, t.z));
      });
      const bs = box.getBoundingSphere(new THREE.Sphere());
      bs.radius += 16;
      mesh.boundingSphere = bs;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.customDepthMaterial = this.depth[kind];
      this.group.add(mesh);
      this.batches.push({ mesh, near: this.nearGeo[kind], far: this.farGeo[kind], c: bs.center, r: bs.radius });
    }
  }

  set(t: Tree, alive: boolean) {
    t.alive = alive;
    const m = new THREE.Matrix4();
    if (alive) m.compose(new THREE.Vector3(t.x, t.y, t.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.rot), new THREE.Vector3(t.s, t.s, t.s));
    else m.makeScale(0, 0, 0);
    t.mesh.setMatrixAt(t.index, m);
    t.mesh.instanceMatrix.needsUpdate = true;
  }

  update(cam: THREE.Vector3, far: number) {
    for (const b of this.batches) {
      const d = Math.hypot(b.c.x - cam.x, b.c.z - cam.z) - b.r;
      b.mesh.visible = d < far;
      b.mesh.geometry = d < 110 ? b.near : b.far;
      b.mesh.castShadow = d < 90;
    }
  }
}

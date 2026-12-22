import * as THREE from 'three';
import { clamp } from '../core/math';
import { TEX_METAL, TEX_ROUGH, TEX_SCALE, Tex } from './textures';
import { HALF } from './roads';

export type Prim = 'box' | 'cyl' | 'prism' | 'ball' | 'cone';
export const PRIMS: Prim[] = ['box', 'cyl', 'prism', 'ball', 'cone'];

function prismGeo() {
  // Gable wedge: 1 wide (x), 1 tall (y), ridge along z.
  const s = new THREE.Shape([new THREE.Vector2(-0.5, -0.5), new THREE.Vector2(0.5, -0.5), new THREE.Vector2(0, 0.5)]);
  const g = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false });
  g.translate(0, 0, -0.5);
  return g;
}
export const GEO: Record<Prim, THREE.BufferGeometry> = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 14, 1),
  prism: prismGeo(),
  ball: new THREE.SphereGeometry(0.5, 12, 8),
  cone: new THREE.CylinderGeometry(0.02, 0.5, 1, 14, 1),
};

/** Surface material shared by every static and flying piece. UVs are in metres, so any size of part tiles correctly. */
export function partMaterial(tex: THREE.Texture) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uSurf = { value: tex };
    s.uniforms.uScaleL = { value: TEX_SCALE };
    s.uniforms.uRoughL = { value: TEX_ROUGH };
    s.uniforms.uMetalL = { value: TEX_METAL };
    s.uniforms.uNightLights = NIGHT;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec2 iSurf; flat varying float vLayer; flat varying float vEmis; varying vec2 vSuv; uniform float uScaleL[16];`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vec3 psc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
vec3 pm = position * psc; vec3 an = abs(normal);
vLayer = iSurf.x; vEmis = iSurf.y;
int li = int(iSurf.x + 0.5);
if (li >= 12) vSuv = an.z > 0.5 ? position.xy * vec2(sign(normal.z), 1.0) + 0.5 : an.x > 0.5 ? vec2(-position.z * sign(normal.x), position.y) + 0.5 : vec2(0.02);
else { vec2 q = an.y > 0.72 ? pm.xz : an.x > an.z ? pm.zy : pm.xy; vSuv = q / uScaleL[li] + fract(vec2(instanceMatrix[3].x, instanceMatrix[3].z) * 0.37); }`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
precision highp sampler2DArray; uniform sampler2DArray uSurf; flat varying float vLayer; flat varying float vEmis; varying vec2 vSuv; uniform float uRoughL[16]; uniform float uMetalL[16]; uniform float uNightLights;`)
      .replace('#include <map_fragment>', `vec4 sf = texture(uSurf, vec3(vSuv, vLayer)); int li = int(vLayer + 0.5);
vec3 sc = sf.rgb * 1.25; bool glass = (li == 12 || li == 14) && sf.a < 0.5;
diffuseColor.rgb = glass ? sc * sc : diffuseColor.rgb * sc;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = glass ? 0.12 : clamp(uRoughL[li] + (0.5 - sf.a) * 0.15, 0.05, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = uMetalL[li];')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{ vec3 dx = dFdx(vViewPosition), dy = dFdy(vViewPosition); float hx = dFdx(sf.a), hy = dFdy(sf.a);
  vec3 r1 = cross(dy, normal), r2 = cross(normal, dx); float det = dot(dx, r1); float fade = clamp(1.0 - length(vViewPosition) / 90.0, 0.0, 1.0);
  if (abs(det) > 1e-9) normal = normalize(abs(det) * normal - sign(det) * (hx * r1 + hy * r2) * 0.022 * fade * -1.0); }`)
      .replace('#include <emissivemap_fragment>', `if (vEmis > 0.0) totalEmissiveRadiance += (li == 12 || li == 14 ? (glass ? vec3(1.0, 0.72, 0.38) * uNightLights : vec3(0.0)) : diffuseColor.rgb * mix(0.5, 2.2, uNightLights)) * vEmis;`);
  };
  return m;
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
  mesh?: THREE.InstancedMesh;
  index: number;
  live: boolean;
}

const REGION = 384;
const _m = new THREE.Matrix4();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

/** Collects parts, then builds one instanced mesh per primitive per map region so off-screen regions are culled. */
export class PartField {
  readonly group = new THREE.Group();
  private pending = new Map<string, Part[]>();
  count = 0;
  constructor(readonly mat: THREE.Material) {}

  add(p: Part) {
    const k = `${p.prim}|${Math.floor((p.pos.x + HALF) / REGION)}|${Math.floor((p.pos.z + HALF) / REGION)}`;
    const a = this.pending.get(k);
    if (a) a.push(p);
    else this.pending.set(k, [p]);
    this.count++;
    return p;
  }

  build() {
    for (const [k, parts] of this.pending) {
      const prim = k.split('|')[0] as Prim;
      const geo = GEO[prim].clone();
      const surf = new Float32Array(parts.length * 2);
      const mesh = new THREE.InstancedMesh(geo, this.mat, parts.length);
      const box = new THREE.Box3();
      parts.forEach((p, i) => {
        p.mesh = mesh;
        p.index = i;
        mesh.setMatrixAt(i, _m.compose(p.pos, p.quat, p.size));
        mesh.setColorAt(i, p.color);
        surf[i * 2] = p.tex;
        surf[i * 2 + 1] = p.emis;
        box.expandByPoint(p.pos);
      });
      geo.setAttribute('iSurf', new THREE.InstancedBufferAttribute(surf, 2));
      mesh.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      mesh.boundingSphere.radius += 14;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
    }
    this.pending.clear();
  }

  hide(p: Part) {
    p.live = false;
    if (!p.mesh) return;
    p.mesh.setMatrixAt(p.index, ZERO);
    p.mesh.instanceMatrix.needsUpdate = true;
  }
  show(p: Part) {
    p.live = true;
    if (!p.mesh) return;
    p.mesh.setMatrixAt(p.index, _m.compose(p.pos, p.quat, p.size));
    p.mesh.instanceMatrix.needsUpdate = true;
  }
  cull(cam: THREE.Vector3, max: number) {
    for (const o of this.group.children as THREE.InstancedMesh[]) {
      const b = o.boundingSphere!;
      o.visible = Math.hypot(b.center.x - cam.x, b.center.z - cam.z) - b.radius < max;
      o.castShadow = Math.hypot(b.center.x - cam.x, b.center.z - cam.z) - b.radius < 150;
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
export interface Structure {
  kind: string;
  x: number; z: number; y: number; r: number;
  parts: Part[];
  colliders: Collider[];
  alive: number;
  touched: boolean;
  /** Built the first time something heavy gets near. */
  panels?: import('./panels').Panel[];
  /** Hook run once when the storm or the truck takes it apart. */
  onBreak?: () => void;
}

/** Places parts in a building's own local frame. */
export class Builder {
  readonly st: Structure;
  private q = new THREE.Quaternion();
  private up = new THREE.Vector3(0, 1, 0);
  constructor(readonly field: PartField, kind: string, readonly x: number, readonly y: number, readonly z: number, readonly rot: number, r: number) {
    this.q.setFromAxisAngle(this.up, rot);
    this.st = { kind, x, z, y, r, parts: [], colliders: [], alive: 0, touched: false };
  }
  add(prim: Prim, x: number, y: number, z: number, w: number, h: number, d: number, tex: Tex, color: THREE.ColorRepresentation, o: { rx?: number; ry?: number; rz?: number; emis?: number; hold?: number } = {}) {
    const pos = new THREE.Vector3(x, y, z).applyQuaternion(this.q);
    pos.x += this.x;
    pos.y += this.y;
    pos.z += this.z;
    const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0, 'YXZ')).premultiply(this.q);
    const p = this.field.add({
      prim, pos, quat, size: new THREE.Vector3(w, h, d), color: new THREE.Color(color), tex, emis: o.emis ?? 0, hold: o.hold ?? clamp(62 - y * 2.2, 30, 62), index: 0, live: true,
    });
    this.st.parts.push(p);
    this.st.alive++;
    return p;
  }
  box(x: number, y: number, z: number, w: number, h: number, d: number, tex: Tex, color: THREE.ColorRepresentation, o = {}) {
    return this.add('box', x, y, z, w, h, d, tex, color, o);
  }
  collide(x: number, z: number, hx: number, hz: number, y1: number, mass: number) {
    const v = new THREE.Vector3(x, 0, z).applyQuaternion(this.q);
    this.st.colliders.push({ x: v.x + this.x, z: v.z + this.z, y0: this.y - 1, y1: this.y + y1, hx, hz, c: Math.cos(this.rot), s: Math.sin(this.rot), mass, owner: this.st, on: true });
  }
}

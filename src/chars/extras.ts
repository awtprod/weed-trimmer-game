import * as THREE from 'three';
import type { AssetName } from '../core/assets';
import { Rig } from './rig';

type Clip = 'film' | 'walk' | 'run' | 'dive';
const CLIPS: Record<Clip, [number, number]> = { film: [0, 4], walk: [4, 12], run: [16, 12], dive: [28, 1] };
const FRAMES = 29;
const W = 1024;
const I = new THREE.Quaternion();
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).normalize();

/** One bystander, drawn many times. Poses are skinned once at load into a texture, so a crowd costs one draw call per person type. */
export class Extras {
  readonly mesh: THREE.InstancedMesh;
  private frame: THREE.InstancedBufferAttribute;

  constructor(name: AssetName, count: number) {
    const rig = new Rig(name);
    const src = rig.meshes[0];
    const g = src.geometry;
    const n = g.getAttribute('position').count;
    const P = 24;
    const total = n + P;
    const rows = Math.ceil(total / W);
    const pos = new Uint16Array(W * rows * FRAMES * 4);
    const nor = new Int8Array(W * rows * FRAMES * 4);

    // Flat copies, because reading packed attributes one value at a time is slow.
    const p = new Float32Array(n * 3), q = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), uv = new Float32Array(total * 2);
    const a = (k: string) => g.getAttribute(k);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < 3; j++) {
        p[i * 3 + j] = a('position').getComponent(i, j);
        q[i * 3 + j] = a('normal').getComponent(i, j);
      }
      for (let j = 0; j < 4; j++) {
        si[i * 4 + j] = a('skinIndex').getComponent(i, j);
        sw[i * 4 + j] = a('skinWeight').getComponent(i, j);
      }
      uv[i * 2] = a('uv').getX(i);
      uv[i * 2 + 1] = a('uv').getY(i);
    }
    const phone = new THREE.BoxGeometry(0.16, 0.08, 0.012);
    const m = new THREE.Matrix4(), t = new THREE.Vector3(), t2 = new THREE.Vector3(), h = new THREE.Vector3(), k = new THREE.Vector3();
    const half = THREE.DataUtils.toHalfFloat;
    const put = (f: number, i: number) => {
      const o = ((f * rows + Math.floor(i / W)) * W + (i % W)) * 4;
      pos[o] = half(t.x);
      pos[o + 1] = half(t.y);
      pos[o + 2] = half(t.z);
      t2.normalize();
      nor[o] = t2.x * 127;
      nor[o + 1] = t2.y * 127;
      nor[o + 2] = t2.z * 127;
    };
    for (let f = 0; f < FRAMES; f++) {
      const film = f < 4;
      const hop = this.pose(rig, f);
      rig.root.updateMatrixWorld(true);
      const bones = src.skeleton.bones.map((b, i) => m.multiplyMatrices(b.matrixWorld, src.skeleton.boneInverses[i]).multiply(src.bindMatrix).elements.slice());
      for (let i = 0; i < n; i++) {
        t.set(0, hop, 0);
        t2.set(0, 0, 0);
        const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2], nx = q[i * 3], ny = q[i * 3 + 1], nz = q[i * 3 + 2];
        for (let j = 0; j < 4; j++) {
          const w = sw[i * 4 + j];
          if (!w) continue;
          const e = bones[si[i * 4 + j]];
          t.x += w * (e[0] * x + e[4] * y + e[8] * z + e[12]);
          t.y += w * (e[1] * x + e[5] * y + e[9] * z + e[13]);
          t.z += w * (e[2] * x + e[6] * y + e[10] * z + e[14]);
          t2.x += w * (e[0] * nx + e[4] * ny + e[8] * nz);
          t2.y += w * (e[1] * nx + e[5] * ny + e[9] * nz);
          t2.z += w * (e[2] * nx + e[6] * ny + e[10] * nz);
        }
        put(f, i);
      }
      // Phone, held between both hands while filming and pocketed otherwise.
      rig.bones.get('middle_01_l')!.getWorldPosition(h);
      rig.bones.get('middle_01_r')!.getWorldPosition(k);
      h.lerp(k, 0.5).add(k.set(0, 0.05, 0.035));
      for (let i = 0; i < P; i++) {
        t.fromBufferAttribute(phone.getAttribute('position'), i).multiplyScalar(film ? 1 : 0).add(h);
        t2.fromBufferAttribute(phone.getAttribute('normal'), i);
        put(f, n + i);
      }
    }
    const tex = (d: Uint16Array | Int8Array, type: THREE.TextureDataType) => {
      const x = new THREE.DataTexture(d as never, W, rows * FRAMES, THREE.RGBAFormat, type);
      if (d instanceof Int8Array) x.internalFormat = 'RGBA8_SNORM';
      x.needsUpdate = true;
      return x;
    };
    const u = { tPos: { value: tex(pos, THREE.HalfFloatType) }, tNor: { value: tex(nor, THREE.ByteType) } };

    const geo = new THREE.BufferGeometry();
    // Rest positions are only here for bounds. The texture has the real ones.
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(total * 3), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(total * 3).fill(0.577), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    const idx = Array.from(g.index!.array as Uint16Array);
    for (const i of Array.from(phone.index!.array)) idx.push(i + n);
    geo.setIndex(idx);
    this.frame = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
    geo.setAttribute('aFrame', this.frame);

    const head = `#include <common>
precision highp sampler2D; uniform sampler2D tPos; uniform sampler2D tNor; attribute vec3 aFrame; varying float vPhone;
ivec2 at(float f){ return ivec2(gl_VertexID % ${W}, int(f) * ${rows} + gl_VertexID / ${W}); }`;
    const move = `vec3 transformed = mix(texelFetch(tPos, at(aFrame.x), 0).xyz, texelFetch(tPos, at(aFrame.y), 0).xyz, aFrame.z); vPhone = step(${n}.0, float(gl_VertexID) + 0.5);`;
    const mat = new THREE.MeshStandardMaterial({ map: (src.material as THREE.MeshStandardMaterial).map, alphaTest: 0.5, roughness: 0.85, side: THREE.DoubleSide, envMapIntensity: 1.7 });
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, u);
      s.vertexShader = s.vertexShader.replace('#include <common>', head).replace('#include <begin_vertex>', move)
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(mix(texelFetch(tNor, at(aFrame.x), 0).xyz, texelFetch(tNor, at(aFrame.y), 0).xyz, aFrame.z));');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vPhone;')
        .replace('#include <map_fragment>', 'if (vPhone > 0.5) diffuseColor = vec4(0.012, 0.013, 0.016, 1.0); else {\n#include <map_fragment>\n}');
    };
    mat.customProgramCacheKey = () => `extras${n}-${rows}`;
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    depth.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, u);
      s.vertexShader = s.vertexShader.replace('#include <common>', head).replace('#include <begin_vertex>', move);
    };
    depth.customProgramCacheKey = () => `extrasd${n}-${rows}`;
    this.mesh = new THREE.InstancedMesh(geo, mat, count);
    this.mesh.customDepthMaterial = depth;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < count; i++) this.mesh.setMatrixAt(i, zero);
  }

  /** Sets the rig up for one stored frame and returns how high the body bounces. */
  private pose(r: Rig, f: number) {
    r.begin();
    const arm = (s: 'l' | 'r', up: THREE.Vector3, lo: THREE.Vector3, body: THREE.Quaternion, bend: number) => {
      r.aim(`upperarm_${s}`, up.applyQuaternion(body), body);
      const h = r.aim(`lowerarm_${s}`, lo.applyQuaternion(body), body);
      r.turn(`hand_${s}`, h);
      r.fingers(s, h, bend);
    };
    const sides = [['l', 1], ['r', -1]] as const;
    if (f < 4) {
      const a = (f / 4) * Math.PI * 2;
      const b = new THREE.Quaternion().setFromAxisAngle(X, 0.04 + Math.sin(a) * 0.015).multiply(new THREE.Quaternion().setFromAxisAngle(Y, Math.sin(a) * 0.05));
      for (let i = 1; i <= 3; i++) r.turn(`spine_0${i}`, new THREE.Quaternion().slerp(b, i / 3));
      for (const [s, g] of sides) {
        arm(s, v3(g * 0.24, -0.8, 0.62), v3(g * -0.44, 0.86 + Math.sin(a + g) * 0.02, 0.5), b, 0.5);
        r.aim(`thigh_${s}`, v3(g * 0.1, -1, 0.03), I);
        r.aim(`calf_${s}`, v3(g * 0.05, -1, -0.04), I);
        r.turn(`foot_${s}`, new THREE.Quaternion().setFromAxisAngle(Y, g * 0.2));
      }
      r.turn('head', b.clone().multiply(new THREE.Quaternion().setFromAxisAngle(X, -0.08)));
      return 0;
    }
    if (f === 28) {
      // Mid-leap, arms out. The body is laid flat by whoever places it.
      const b = new THREE.Quaternion().setFromAxisAngle(X, 0.12);
      for (let i = 1; i <= 3; i++) r.turn(`spine_0${i}`, new THREE.Quaternion().slerp(b, i / 3));
      for (const [s, g] of sides) {
        arm(s, v3(g * 0.35, 0.85, 0.4), v3(g * 0.1, 0.95, 0.3), b, 0.1);
        r.aim(`thigh_${s}`, v3(g * 0.12, -1, g * 0.25), I);
        r.aim(`calf_${s}`, v3(g * 0.05, -0.8, -0.6), I);
        r.turn(`foot_${s}`, new THREE.Quaternion().setFromAxisAngle(X, 0.7));
      }
      r.turn('head', new THREE.Quaternion().setFromAxisAngle(X, -0.5));
      return 0;
    }
    const run = f >= 16;
    const a = ((run ? f - 16 : f - 4) / 12) * Math.PI * 2;
    const lean = run ? 0.2 : 0.04;
    const b = new THREE.Quaternion().setFromAxisAngle(X, lean).multiply(new THREE.Quaternion().setFromAxisAngle(Y, Math.sin(a) * (run ? 0.22 : 0.1)));
    for (let i = 1; i <= 3; i++) r.turn(`spine_0${i}`, new THREE.Quaternion().slerp(b, i / 3));
    let low = 0;
    for (const [s, g] of sides) {
      const ph = a + (g > 0 ? 0 : Math.PI);
      const sw = -Math.sin(ph) * (run ? 0.75 : 0.42);
      const el = run ? 1.75 : 0.45;
      arm(s, v3(g * 0.16, -Math.cos(sw), Math.sin(sw)), v3(g * -0.12, -Math.cos(sw + el), Math.sin(sw + el)), b, run ? 1.0 : 0.45);
      const th = Math.sin(ph) * (run ? 0.85 : 0.45) + (run ? 0.18 : 0.04);
      // The knee folds as the leg comes through.
      const kn = (run ? 0.3 : 0.08) + Math.max(0, Math.cos(ph)) * (run ? 1.55 : 0.75);
      r.aim(`thigh_${s}`, v3(g * 0.04, -Math.cos(th), Math.sin(th)), I);
      r.aim(`calf_${s}`, v3(g * 0.01, -Math.cos(th - kn), Math.sin(th - kn)), I);
      r.turn(`foot_${s}`, new THREE.Quaternion().setFromAxisAngle(X, clamp01(-(th - kn)) * 0.8 - Math.max(0, th) * 0.3));
      low = Math.max(low, 0.46 * Math.cos(th) + 0.42 * Math.cos(th - kn));
    }
    r.turn('head', new THREE.Quaternion().setFromAxisAngle(X, run ? 0.02 : 0));
    // Whichever foot is lowest carries the weight, with a little air at a run.
    return low - 0.88 + (run ? 0.05 * Math.abs(Math.cos(a)) : 0);
  }

  /** `cycle` is in loops, not seconds. */
  play(i: number, clip: Clip, cycle: number) {
    const [at, n] = CLIPS[clip];
    const x = (((cycle % 1) + 1) % 1) * n;
    const a = Math.floor(x) % n;
    this.frame.setXYZ(i, at + a, at + ((a + 1) % n), x - Math.floor(x));
  }
  flush() {
    this.mesh.instanceMatrix.needsUpdate = true;
    this.frame.needsUpdate = true;
  }
}
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

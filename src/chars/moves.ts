import * as THREE from 'three';

/** Motion capture shared by the whole cast. Rotations are in the character's space, so they fit anyone built on the same bones. */
/** `pace` is the speed in metres a second at which a gait's feet stay put. */
export interface Clip { at: number; n: number; secs: number; pace: number }
export let BONES: string[] = [];
const clips = new Map<string, Clip>();
/** How far round the body has got at each frame of a turn on the spot, radians, left positive. */
export let TURNS: Record<string, number[]> = {};
let hip = new Int16Array(0);
let rot = new Int16Array(0);

export function readMoves(b: ArrayBuffer) {
  const n = new DataView(b).getUint32(0, true);
  const h = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))) as { bones: string[]; frames: number; clips: Record<string, [number, number, number, number]>; turns: Record<string, number[]> };
  BONES = h.bones;
  TURNS = h.turns;
  for (const [k, [at, m, secs, pace]] of Object.entries(h.clips)) clips.set(k, { at, n: m, secs, pace });
  const o = 4 + n, p = h.frames * 3 + (h.frames % 2);
  hip = new Int16Array(b, o, h.frames * 3);
  rot = new Int16Array(b, o + p * 2, h.frames * h.bones.length * 4);
}
export const clip = (k: string) => clips.get(k)!;
export const hipAt = (f: number, v: THREE.Vector3) => v.set(hip[f * 3] / 8000, hip[f * 3 + 1] / 8000, hip[f * 3 + 2] / 8000);
export const rotAt = (f: number, bone: number, q: THREE.Quaternion) => {
  const o = (f * BONES.length + bone) * 4;
  return q.set(rot[o] / 32767, rot[o + 1] / 32767, rot[o + 2] / 32767, rot[o + 3] / 32767);
};
/** A bone's rotation part-way through a looping clip. */
const _b = new THREE.Quaternion();
export const sample = (c: Clip, bone: number, secs: number, q: THREE.Quaternion) => {
  const x = ((((secs / c.secs) % 1) + 1) % 1) * c.n, i = Math.floor(x) % c.n;
  return rotAt(c.at + i, bone, q).slerp(rotAt(c.at + ((i + 1) % c.n), bone, _b), x - Math.floor(x));
};

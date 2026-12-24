import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { readMoves } from '../chars/moves';

export const FOLK = 16;
const NAMES = ['hero', 'weed', 'driver', 'sedan', 'sedan2', 'wagon', 'pickup', 'pickup2', 'suv', 'van', 'police', 'tractor', 'semi', 'cow', ...Array.from({ length: FOLK }, (_, i) => `folk${i}`)] as const;
export type AssetName = (typeof NAMES)[number] | `folk${number}`;
const store = new Map<string, THREE.Group>();

/** Fetches every model before the world is built. One retry each, because phones drop requests. */
export async function loadAssets(onProgress: (k: number) => void) {
  const l = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  let n = 0;
  const moves = async () => { const r = await fetch('models/clips.bin'); if (!r.ok) throw new Error('models/clips.bin'); readMoves(await r.arrayBuffer()); };
  await Promise.all([moves().catch(moves), ...NAMES.map(async (name) => {
    const url = `models/${name}.glb`;
    const g = await l.loadAsync(url).catch(() => l.loadAsync(url));
    store.set(name, g.scene);
    onProgress(++n / NAMES.length);
  })]);
}
export function asset(name: AssetName) {
  const g = store.get(name);
  if (!g) throw new Error(`Model ${name} is not loaded`);
  return g;
}

/** A named mesh as plain float geometry in model space, free of the file's packing. */
export function part(name: AssetName, mesh: string) {
  const root = asset(name);
  root.updateMatrixWorld(true);
  const m = root.getObjectByName(mesh) as THREE.Mesh | undefined;
  if (!m) return null;
  const g = new THREE.BufferGeometry();
  for (const [k, a] of Object.entries(m.geometry.attributes)) {
    const n = a.count, s = a.itemSize, f = new Float32Array(n * s);
    for (let i = 0; i < n; i++) for (let j = 0; j < s; j++) f[i * s + j] = a.getComponent(i, j);
    g.setAttribute(k, new THREE.BufferAttribute(f, s));
  }
  if (m.geometry.index) g.setIndex(m.geometry.index.clone());
  g.applyMatrix4(m.matrixWorld);
  return { geo: g, mat: m.material as THREE.MeshStandardMaterial, data: m.userData };
}

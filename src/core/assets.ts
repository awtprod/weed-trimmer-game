import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { readMoves } from '../chars/moves';

export const FOLK = 16;
const CORE_NAMES = ['hero', 'weed', 'driver'] as const;
const ACTOR_NAMES = ['sedan', 'sedan2', 'wagon', 'pickup', 'pickup2', 'suv', 'van', 'police', 'tractor', 'semi', 'cow', ...Array.from({ length: FOLK }, (_, i) => `folk${i}`)] as const;
const NAMES = [...CORE_NAMES, ...ACTOR_NAMES] as const;
export type AssetName = (typeof NAMES)[number] | `folk${number}`;
const store = new Map<string, THREE.Group>();
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const partCache = new Map<string, { geo: THREE.BufferGeometry; mat: THREE.MeshStandardMaterial; data: Record<string, any> } | null>();
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

let corePromise: Promise<void> | null = null;
let actorPromise: Promise<void> | null = null;
export let actorsLoaded = false;

/** `single`: one after the other. A phone that unpacks them all at once can run out of memory and reload the page. */
async function fetchModels(names: readonly string[], onProgress?: (k: number) => void, single = false) {
  let n = 0;
  const get = async (name: string) => {
    if (!store.has(name)) {
      const url = `models/${name}.glb`;
      const g = await loader.loadAsync(url).catch(() => loader.loadAsync(url));
      store.set(name, g.scene);
    }
    onProgress?.(++n / names.length);
  };
  if (single) for (const name of names) await get(name);
  else await Promise.all(names.map(get));
}

/** Fetches the hero truck and cab characters needed for the title screen. */
export function loadCoreAssets(onProgress?: (k: number) => void, single = false) {
  if (!corePromise) corePromise = fetchModels(CORE_NAMES, onProgress, single);
  return corePromise;
}

/** Fetches traffic, cattle, bystanders and motion clips in the background. */
export function loadActorAssets(onProgress?: (k: number) => void, single = false) {
  if (!actorPromise) {
    const moves = async () => { const r = await fetch('models/clips.bin'); if (!r.ok) throw new Error('models/clips.bin'); readMoves(await r.arrayBuffer()); };
    actorPromise = Promise.all([moves().catch(moves), fetchModels(ACTOR_NAMES, onProgress, single)]).then(() => { actorsLoaded = true; });
  }
  return actorPromise;
}

/** Fetches every model before the world is built. One retry each, because phones drop requests. */
export async function loadAssets(onProgress: (k: number) => void) {
  let c = 0, a = 0;
  const total = NAMES.length;
  const report = () => onProgress((c * CORE_NAMES.length + a * ACTOR_NAMES.length) / total);
  await Promise.all([
    loadCoreAssets((k) => { c = k; report(); }),
    loadActorAssets((k) => { a = k; report(); }),
  ]);
}
export function asset(name: AssetName) {
  const g = store.get(name);
  if (!g) throw new Error(`Model ${name} is not loaded`);
  return g;
}

/** A named mesh as plain float geometry in model space, free of the file's packing. */
export function part(name: AssetName, mesh: string) {
  const key = `${name}:${mesh}`;
  let cached = partCache.get(key);
  if (cached === undefined) {
    const root = asset(name);
    root.updateMatrixWorld(true);
    const m = root.getObjectByName(mesh) as THREE.Mesh | undefined;
    if (!m) {
      partCache.set(key, null);
      return null;
    }
    const g = new THREE.BufferGeometry();
    for (const [k, a] of Object.entries(m.geometry.attributes)) {
      const n = a.count, s = a.itemSize;
      if (!(a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute && a.array instanceof Float32Array && !a.normalized) {
        g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(a.array), s));
      } else {
        const f = new Float32Array(n * s);
        for (let i = 0; i < n; i++) for (let j = 0; j < s; j++) f[i * s + j] = a.getComponent(i, j);
        g.setAttribute(k, new THREE.BufferAttribute(f, s));
      }
    }
    if (m.geometry.index) g.setIndex(m.geometry.index.clone());
    g.applyMatrix4(m.matrixWorld);
    cached = { geo: g, mat: m.material as THREE.MeshStandardMaterial, data: m.userData };
    partCache.set(key, cached);
  }
  return cached ? { geo: cached.geo.clone(), mat: cached.mat, data: cached.data } : null;
}

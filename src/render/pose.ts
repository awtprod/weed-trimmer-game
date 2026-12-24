import * as THREE from 'three';

/**
 * Works out where everything in view stands, once a frame. three.js does this before every pass, for hidden things and for the whole county, none of
 * which moves. Anything marked `still` is placed when it is built and never looked at again.
 */
export function pose(o: THREE.Object3D) {
  if (!o.visible || o.userData.still) return;
  if (o.matrixAutoUpdate) o.updateMatrix();
  if (o.matrixWorldAutoUpdate) {
    if (o.parent) o.matrixWorld.multiplyMatrices(o.parent.matrixWorld, o.matrix);
    else o.matrixWorld.copy(o.matrix);
    o.matrixWorldNeedsUpdate = false;
    const s = o as THREE.SkinnedMesh;
    if (s.isSkinnedMesh) s.bindMatrixInverse.copy(s.matrixWorld).invert();
  }
  const c = o.children;
  for (let i = 0; i < c.length; i++) pose(c[i]);
}
/** Puts a finished group in its place for good. */
export function settle(o: THREE.Object3D) {
  o.updateMatrixWorld(true);
  o.userData.still = true;
}

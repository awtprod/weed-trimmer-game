import * as THREE from 'three';

/**
 * Has the graphics driver build every shader, and take in every picture and mesh, before play starts. Left to itself it does so the first time each thing comes into
 * view, which stops the game for up to a tenth of a second just when a car appears or a tree comes down.
 */
export function warm(r: THREE.WebGLRenderer, scenes: { scene: THREE.Scene; cam: THREE.Camera; target: THREE.WebGLRenderTarget }[], casters: THREE.Object3D[], draw: () => void) {
  const undo: (() => void)[] = [];
  for (const { scene } of scenes) scene.traverse((o) => {
    if ((o as THREE.Light).isLight) return;
    const { visible, frustumCulled } = o;
    o.visible = true;
    o.frustumCulled = false;
    undo.push(() => { o.visible = visible; o.frustumCulled = frustumCulled; });
    const m = o as THREE.InstancedMesh, g = m.geometry as THREE.InstancedBufferGeometry | undefined;
    if (m.isInstancedMesh && m.count === 0) { m.count = 1; undo.push(() => (m.count = 0)); }
    else if (g?.isInstancedBufferGeometry && g.instanceCount === 0) { g.instanceCount = 1; undo.push(() => (g.instanceCount = 0)); }
  });
  for (const c of casters) c.traverse((o) => { const { castShadow } = o; if (!castShadow && (o as THREE.Mesh).isMesh) { o.castShadow = true; undo.push(() => (o.castShadow = castShadow)); } });
  const was = r.getRenderTarget();
  for (const { scene, cam, target } of scenes) { r.setRenderTarget(target); r.compile(scene, cam); }
  // That was only what each thing looks like. Its shadow comes of drawing it, and so does what the driver puts off until then. `draw` hides again what is not in use just now.
  for (const { scene, cam, target } of scenes) { r.setRenderTarget(target); r.shadowMap.needsUpdate = true; r.render(scene, cam); }
  r.setRenderTarget(was);
  draw();
  for (const f of undo.reverse()) f();
}

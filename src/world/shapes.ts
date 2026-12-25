import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const lathe = (pts: number[][], n: number) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), n);

/** An implement tyre with ribs running round it, lying on its side: 1 across, 1 wide. */
export function tyreGeo() {
  const half = [[0.3, 0.36], [0.34, 0.47], [0.4, 0.5], [0.455, 0.44], [0.485, 0.31], [0.495, 0.17], [0.472, 0.13], [0.472, 0.1], [0.5, 0.07]];
  const g = lathe([...half.map(([r, y]) => [r, -y]), ...half.reverse()], 26);
  g.deleteAttribute('uv');
  return g;
}

/** A pressed steel wheel, dished on the side that faces up, with its nuts. */
export function rimGeo() {
  const g = [lathe([[0.001, -0.05], [0.43, -0.05], [0.45, -0.4], [0.5, -0.46], [0.5, -0.38], [0.47, -0.3], [0.47, 0.3], [0.5, 0.38], [0.5, 0.46], [0.45, 0.4], [0.43, 0.1], [0.38, 0.06], [0.24, 0.16], [0.2, 0.17], [0.17, 0.2], [0.16, 0.36], [0.13, 0.4], [0.001, 0.4]], 26)];
  for (let i = 0; i < 6; i++) g.push(new THREE.CylinderGeometry(0.022, 0.022, 0.09, 6).translate(0.205 * Math.cos(i * 1.0472), 0.2, 0.205 * Math.sin(i * 1.0472)) as unknown as THREE.LatheGeometry);
  const m = mergeGeometries(g.map((q) => { q.deleteAttribute('uv'); return q; }))!;
  return m;
}

import * as THREE from 'three';

const VERT = /* glsl */ `out vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const tri = new THREE.BufferGeometry();
tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
tri.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));

export type Uni = Record<string, THREE.IUniform>;
/** One shader over the whole picture. */
export class Pass {
  private mesh: THREE.Mesh;
  private scene = new THREE.Scene();
  private cam = new THREE.Camera();
  readonly mat: THREE.ShaderMaterial;
  constructor(frag: string, readonly u: Uni) {
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: frag, uniforms: u, glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    });
    this.mesh = new THREE.Mesh(tri, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = this.mesh.matrixWorldAutoUpdate = false;
    this.scene.matrixWorldAutoUpdate = false;
    this.scene.add(this.mesh);
  }
  /** Has its program built, without waiting for it. */
  ask(r: THREE.WebGLRenderer) { r.compile(this.scene, this.cam); }
  draw(r: THREE.WebGLRenderer, t: THREE.WebGLRenderTarget | null) {
    r.setRenderTarget(t);
    r.render(this.scene, this.cam);
  }
}

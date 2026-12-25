import * as THREE from 'three';
import { U } from '../storm/shared';
import { FX } from './pipeline';

const VERT = /* glsl */ `
attribute vec3 color; uniform vec3 uMid; varying vec3 vN; varying vec3 vE; varying vec3 vC; varying float vZ; varying float vOut;
void main(){
  vec4 w = modelMatrix * vec4(position, 1.0), v = viewMatrix * w;
  vN = mat3(modelMatrix) * normal; vE = cameraPosition - w.xyz; vC = color; vZ = v.z; vOut = dot(normal, position - uMid);
  gl_Position = projectionMatrix * v;
}`;
const FRAG = /* glsl */ `
uniform mat4 projectionMatrix; uniform sampler2D uDepthTex; uniform vec2 uRes; uniform float uFlat; uniform vec3 uPaint; uniform float uKit; uniform float uK;
uniform vec3 uHorizon; uniform vec3 uZenith; uniform vec3 uSunDir; uniform vec3 uSunCol; uniform float uSunOut;
varying vec3 vN; varying vec3 vE; varying vec3 vC; varying float vZ; varying float vOut;
void main(){
  // The outside only. What faces the middle of it is the far side seen from within.
  if (vOut < 0.0) discard;
  float d = texture2D(uDepthTex, gl_FragCoord.xy / uRes).r; if (vZ < (uFlat > 0.5 ? -1.0 / max(d, 1e-5) : -projectionMatrix[3][2] / (d * 2.0 - 1.0 + projectionMatrix[2][2])) - 0.06) discard;
  vec3 n = normalize(vN), e = normalize(vE), c = mix(mix(vec3(0.05), uPaint, step(0.5, vC.r)), vC / max(1.0, max(vC.r, max(vC.g, vC.b))), uKit);
  float edge = pow(1.0 - abs(dot(n, e)), 2.5); vec3 sky = mix(uHorizon, uZenith, 0.5 + 0.5 * n.y);
  c = c * (sky * 0.6 + uSunCol * uSunOut * 0.3 * max(0.0, dot(n, uSunDir))) + sky * (0.06 + 1.1 * edge);
  gl_FragColor = vec4(c, uK * (0.17 + 0.55 * edge) * smoothstep(0.5, 1.8, -vZ));
}`;

/**
 * Stands in for a vehicle that is in the player's way: the same shape as tinted glass, laid over the finished picture along with the rain. Leaving out half the dots of the
 * real one shows what is behind it too, but both then seethe, and glass does not.
 */
export class Ghost {
  readonly group = new THREE.Group();
  private parts: { m: THREE.Mesh; mat: THREE.ShaderMaterial; of: THREE.Mesh | null }[];

  /** `most` is how many parts a vehicle can have, and `any` a shape to have the shader made ready with. */
  constructor(most: number, any: THREE.BufferGeometry) {
    this.group.visible = false;
    this.parts = Array.from({ length: most }, () => {
      const mat = new THREE.ShaderMaterial({
        vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthTest: false, depthWrite: false,
        uniforms: { ...FX, uHorizon: U.uHorizon, uZenith: U.uZenith, uSunDir: U.uSunDir, uSunCol: U.uSunCol, uSunOut: U.uSunOut, uMid: { value: new THREE.Vector3() }, uPaint: { value: new THREE.Color() }, uKit: { value: 0 }, uK: { value: 0 } },
      });
      const m = new THREE.Mesh(any, mat), part = { m, mat, of: null as THREE.Mesh | null };
      m.frustumCulled = false;
      m.matrixAutoUpdate = m.matrixWorldAutoUpdate = false;
      m.renderOrder = -3;
      // The real one has only just been put where it is in this picture.
      m.onBeforeRender = () => { if (part.of) m.matrixWorld.copy(part.of.matrixWorld); };
      this.group.add(m);
      return part;
    });
  }

  /** Takes the shape of something. `paint` is the colour of each part, or null where it is painted corner by corner. */
  take(parts: { mesh: THREE.Mesh; mid: THREE.Vector3; paint: THREE.Color | null }[]) {
    this.parts.forEach((p, i) => {
      const q = parts[i], u = p.mat.uniforms;
      p.of = q?.mesh ?? null;
      if (!q) return;
      u.uMid.value.copy(q.mid);
      u.uKit.value = q.paint ? 0 : 1;
      if (q.paint) u.uPaint.value.copy(q.paint);
    });
  }
  /** How plainly it is seen, 0 to 1. Keeps up with dents and with what has come off. */
  show(k: number) {
    this.group.visible = k > 0.01;
    for (const { m, mat, of } of this.parts) {
      m.visible = !!of?.visible;
      if (of) m.geometry = of.geometry;
      mat.uniforms.uK.value = k;
    }
  }
}

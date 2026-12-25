import * as THREE from 'three';
import { U } from '../storm/shared';
import { TELL_BACK, TELL_FRAGMENT, TELL_VERTEX } from './steady';

const _m = new THREE.Matrix4();

/**
 * Heads, arms and a steering wheel move on a truck that moves itself, and there are too many of them for each to be followed by a box of its own. So this keeps, for each
 * of them, how far any spot on it has gone since the last picture was drawn, over and above what the truck has carried it. Otherwise a face in the cab would be
 * gathered from the wrong places, and would smear whenever the picture is drawn coarse.
 */
export class Limbs {
  readonly tex: THREE.DataTexture;
  private readonly was: THREE.Matrix4[];
  private readonly go: Float32Array;
  private readonly faces: { now: number[]; was: number[]; go: number[] }[] = [];
  private turn = -9;
  constructor(private readonly of: THREE.Object3D[]) {
    this.was = of.map(() => new THREE.Matrix4());
    this.go = new Float32Array(of.length * 12);
    this.tex = new THREE.DataTexture(this.go, of.length * 3, 1, THREE.RGBAFormat, THREE.FloatType);
    this.tex.needsUpdate = true;
  }
  /** A face pulls shapes as well. `now` is how far it is into each of them, and what comes back is how much farther than in the last picture. */
  face(now: number[]): number[] {
    const go = now.map(() => 0);
    this.faces.push({ now, was: now.slice(), go });
    return go;
  }
  /** Once for each picture, with everything in its place. `along` is how the truck has moved, or nothing if that is not known, and `turn` counts the pictures. */
  look(along: THREE.Matrix4 | null, turn: number) {
    const known = !!along && turn === this.turn + 1;
    this.turn = turn;
    for (let i = 0; i < this.of.length; i++) {
      const now = this.of[i].matrixWorld, was = this.was[i], g = this.go, o = i * 12;
      if (known) {
        // Where a spot is now, back to where that was on the limb, to where it was then, and along with the truck. What is left over is its own doing.
        const e = _m.copy(now).invert().premultiply(was).premultiply(along).elements;
        for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) g[o + r * 4 + c] = (r === c ? 1 : 0) - e[c * 4 + r];
      } else g.fill(0, o, o + 12);
      was.copy(now);
    }
    for (const f of this.faces) for (let i = 0; i < f.now.length; i++) {
      f.go[i] = known ? f.now[i] - f.was[i] : 0;
      f.was[i] = f.now[i];
    }
    this.tex.needsUpdate = true;
  }
}

/** For what is on limbs: skin and clothes by their bones, with the shapes a face pulls if there is one, and anything stiff by which limb it is fixed to. */
export function limber<T extends THREE.Material>(m: T, limbs: Limbs, on = -1, face: number[] = []): T {
  const was = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.onBeforeCompile = (s, r) => {
    was.call(m, s, r);
    Object.assign(s.uniforms, { uStep: U.uStep, uLimbs: { value: limbs.tex }, uOn: { value: on }, uFace: { value: face } });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${TELL_VERTEX}\nuniform highp sampler2D uLimbs; uniform float uOn;${face.length ? '\n#ifdef USE_MORPHTARGETS\nuniform float uFace[MORPHTARGETS_COUNT];\n#endif' : ''}
vec3 went(float i, vec4 at){ int j = int(i) * 3; return vec3(dot(texelFetch(uLimbs, ivec2(j, 0), 0), at), dot(texelFetch(uLimbs, ivec2(j + 1, 0), 0), at), dot(texelFetch(uLimbs, ivec2(j + 2, 0), 0), at)); }`)
      .replace('#include <project_vertex>', `#include <project_vertex>
vGo = vec2(0.0); if (uStep.x > 0.0) { ${on < 0
        ? `vec3 far = went(skinIndex.x, boneMatX * skinVertex) * skinWeight.x + went(skinIndex.y, boneMatY * skinVertex) * skinWeight.y + went(skinIndex.z, boneMatZ * skinVertex) * skinWeight.z + went(skinIndex.w, boneMatW * skinVertex) * skinWeight.w;${face.length ? `
#ifdef USE_MORPHTARGETS
vec4 pull = vec4(0.0); for (int i = 0; i < MORPHTARGETS_COUNT; i++) if (uFace[i] != 0.0) pull.xyz += getMorph(gl_VertexID, i, 0).xyz * uFace[i];
far += (boneMatX * pull * skinWeight.x + boneMatY * pull * skinWeight.y + boneMatZ * pull * skinWeight.z + boneMatW * pull * skinWeight.w).xyz;
#endif` : ''}
tell(skinned.xyz, far);`
        : 'vec4 at = modelMatrix * vec4(transformed, 1.0); tell(at.xyz, went(uOn, at));'} }`);
    // What is fading out has more to say than how it moves, and says it after this.
    s.fragmentShader = s.fragmentShader.replace('void main() {', `${s.fragmentShader.includes('uniform vec3 uStep;') ? TELL_BACK : TELL_FRAGMENT}\nvoid main() {`)
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\nif (vGo != vec2(0.0)) gl_FragColor.a = told();');
  };
  m.customProgramCacheKey = () => `limber${on < 0 ? '' : ' stiff'}${face.length ? ' face' : ''} ${key}`;
  return m;
}

import * as THREE from 'three';
import { U } from '../storm/shared';
import { DITHER, TELL_DOTS, TELL_FRAGMENT, TELL_PIECE, TELL_VERTEX } from './steady';

/** Anything rounder than this is thick enough to look after itself, metres. */
export const THIN = 0.05;

/**
 * A rod thinner than a drawn pixel is there in one picture and gone in the next. Rods are marked with `aCore`, the way from the middle of the rod to each point on
 * its skin, and this draws them never much thinner than a pixel. Far off they are let go, or a car a mile away would wear aerials like broomsticks.
 *
 * Wind cups whirl round on theirs. The skin of a ball turns with it but its outline does not, so what whirls is followed by its middle: `whirl` is how far it has
 * gone round, upright, since the last picture.
 */
export function neverThin<T extends THREE.Material>(m: T, whirl?: { value: number }): T {
  const was = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.onBeforeCompile = (s, r) => {
    was.call(m, s, r);
    s.uniforms.uStep = U.uStep;
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec3 aCore; ${whirl ? `uniform float uWhirl; ${TELL_VERTEX}` : 'uniform vec3 uStep;'}`).replace('#include <begin_vertex>', `#include <begin_vertex>
{ float r = length(aCore); if (r > 0.0) transformed += aCore * clamp(-(modelViewMatrix * vec4(position - aCore, 1.0)).z * 1.15 / (projectionMatrix[1][1] * uStep.z * r) - 1.0, 0.0, 2.5); }`);
    if (!whirl) return;
    s.uniforms.uWhirl = whirl;
    s.vertexShader = s.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
{ vec3 a = position - aCore; float c = cos(uWhirl), s = sin(uWhirl); tell((modelMatrix * vec4(a, 1.0)).xyz, mat3(modelMatrix) * vec3(a.x - c * a.x + s * a.z, 0.0, a.z - s * a.x - c * a.z)); }`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${TELL_FRAGMENT}`).replace('#include <dithering_fragment>', '#include <dithering_fragment>\nif (vGo != vec2(0.0)) gl_FragColor.a = told();');
  };
  m.customProgramCacheKey = () => `${whirl ? 'whirl' : 'thin'} ${key}`;
  return m;
}

/** Marks a plain upright cylinder as a rod. */
export function rod<T extends THREE.BufferGeometry>(g: T): T {
  const p = g.getAttribute('position'), a = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { a[i * 3] = p.getX(i); a[i * 3 + 2] = p.getZ(i); }
  g.setAttribute('aCore', new THREE.BufferAttribute(a, 3));
  return g;
}

/** What is on screen is finer than what is drawn, so lettering and paint are read a step finer too. */
export function crisp<T extends THREE.Material>(m: T): T {
  const was = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.onBeforeCompile = (s, r) => {
    was.call(m, s, r);
    s.uniforms.uLod = U.uLod;
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uLod;').replace('#include <map_fragment>', THREE.ShaderChunk.map_fragment.replace('texture2D( map, vMapUv )', 'texture2D( map, vMapUv, uLod * 2.0 )'));
  };
  m.customProgramCacheKey = () => `crisp ${key}`;
  return m;
}

/** Whether things in the way are seen through in the picture being drawn. The mirror shows them whole. */
export const GHOSTS = { value: 1 };
/**
 * For what can get between the camera and whatever the player looks at. `userData.gone.value` says how much of it is left out, from 0 to 1: solid things by speckles,
 * which the pictures of a tenth of a second add up to an even veil, and glass by being clearer.
 */
export function ghostly<T extends THREE.Material>(m: T): T {
  const was = m.onBeforeCompile, key = m.customProgramCacheKey(), gone = { value: 0 };
  m.userData.gone = gone;
  m.onBeforeCompile = (s, r) => {
    was.call(m, s, r);
    Object.assign(s.uniforms, { uGone: gone, uGhosts: GHOSTS, uTick: U.uTick, uStep: U.uStep });
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uGone; uniform float uGhosts; ${m.transparent ? '' : `uniform vec3 uStep; ${DITHER}${TELL_DOTS}`}`)
      .replace('#include <clipping_planes_fragment>', `float gone = uGone * uGhosts;${m.transparent ? '' : ' if (gone > 0.0 && spk() < gone) discard;'}\n#include <clipping_planes_fragment>`)
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>\n${m.transparent ? 'gl_FragColor.a *= 1.0 - gone;' : 'if (gone > 0.0) gl_FragColor.a = dots(1.0 - gone);'}`);
  };
  m.customProgramCacheKey = () => `ghost ${key}`;
  return m;
}

/**
 * A lamp that goes on or off from one picture to the next. In that picture what was gathered of it before is no use, or its glow would hang on for a moment. The value
 * handed back says when: 1 for that picture, 0 for all others.
 */
export function blinks(m: THREE.Material): { value: number } {
  const now = { value: 0 }, was = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.onBeforeCompile = (s, r) => {
    was.call(m, s, r);
    s.uniforms.uStep = U.uStep;
    s.uniforms.uBlink = now;
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uStep; uniform float uBlink;').replace('#include <dithering_fragment>', '#include <dithering_fragment>\nif (uBlink > 0.5 && uStep.x > 1e-5) gl_FragColor.a = 63488.0;');
  };
  m.customProgramCacheKey = () => `blinks ${key}`;
  return now;
}

/** For loose things drawn in one go. Each has an `aGo`, metres a second, so that the steady picture can follow it. */
export function followed<T extends THREE.Material>(m: T): T {
  const was = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.onBeforeCompile = (s, r) => {
    was.call(m, s, r);
    s.uniforms.uStep = U.uStep;
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${TELL_VERTEX}${TELL_PIECE}`).replace('#include <project_vertex>', '#include <project_vertex>\ntellPiece((instanceMatrix * vec4(transformed, 1.0)).xyz);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${TELL_FRAGMENT}`).replace('#include <dithering_fragment>', '#include <dithering_fragment>\nif (vGo != vec2(0.0)) gl_FragColor.a = told();');
  };
  m.customProgramCacheKey = () => `followed ${key}`;
  return m;
}

/** Room for `n` things drawn in one go to say how fast each moves and how it tumbles. */
export function room(g: THREE.BufferGeometry, n: number) {
  return ['aGo', 'aSpin'].map((k) => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute(k, a);
    return a;
  });
}

const _q = new THREE.Quaternion();
/** How fast something moves and turns, both per second, told from where it was the last time it was looked at. */
export class Gait {
  readonly go = new THREE.Vector3();
  readonly spin = new THREE.Vector3();
  private p = new THREE.Vector3(1e9, 0, 0);
  private q = new THREE.Quaternion();
  /** Anything that has jumped has not moved. */
  look(p: THREE.Vector3, q: THREE.Quaternion | null, dt: number) {
    this.go.subVectors(p, this.p);
    this.p.copy(p);
    this.spin.set(0, 0, 0);
    if (dt <= 0 || this.go.lengthSq() > 9) this.go.set(0, 0, 0);
    else {
      this.go.divideScalar(dt);
      if (q) {
        _q.copy(this.q).invert().premultiply(q);
        const s = Math.hypot(_q.x, _q.y, _q.z), a = 2 * Math.atan2(s, Math.abs(_q.w)) * Math.sign(_q.w || 1);
        if (s > 1e-6) this.spin.set(_q.x, _q.y, _q.z).multiplyScalar(a / s / dt);
      }
    }
    if (q) this.q.copy(q);
    return this;
  }
}

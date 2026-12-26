import * as THREE from 'three';

/** Lamps that show in the wet road: where each is, how strong, and what colour. And the truck, which stirs up the puddles it goes through: where, and how much. */
export const LAMPS = 8;
export const SHINE = {
  uLamp: { value: Array.from({ length: LAMPS }, () => new THREE.Vector4()) },
  uLampCol: { value: Array.from({ length: LAMPS }, () => new THREE.Vector3()) },
  uWake: { value: new THREE.Vector4() },
};

export const GLSL_SHINE = /* glsl */ `
uniform vec4 uLamp[${LAMPS}]; uniform vec3 uLampCol[${LAMPS}]; uniform vec4 uWake;
// A light in a wet road is not a spot but a streak that runs toward whoever looks. r: the way a mirror would send the look on, to: the way to the light, w: how wide.
float streak(vec3 r, vec3 to, float w){ vec2 d = normalize(r.xz + 1e-5) - normalize(to.xz + 1e-5); float e = r.y - to.y; return exp(-dot(d, d) / (w * w) - e * e * (e > 0.0 ? 34.0 : 8.0)); }
vec3 shine(vec3 P, vec3 r){ vec3 s = vec3(0.0); for (int i = 0; i < ${LAMPS}; i++){ vec4 L = uLamp[i]; if (L.w < 0.01) continue; vec3 l = L.xyz - P; float q = length(l); s += uLampCol[i] * L.w * streak(r, l / q, 0.022 + 0.05 / (1.0 + q * 0.2)) / (1.0 + q * q * 0.0009); } return s; }
`;

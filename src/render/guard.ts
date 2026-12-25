import * as THREE from 'three';

/**
 * Zero for anything that is not a number, never below zero, never above `top`.
 * A single pixel whose maths fails is spread by the bloom into a white blob, and which ones fail depends on the graphics card.
 * Reads the bits, because compilers may drop an ordinary "is it a number" test, and what min and max do with such a value is not fixed.
 */
export const GLSL_SANE = /* glsl */ `
vec3 sane(vec3 c, float top){ uvec3 e = floatBitsToUint(c) & 0x7f800000u; return clamp(vec3(e.x == 0x7f800000u ? 0.0 : c.x, e.y == 0x7f800000u ? 0.0 : c.y, e.z == 0x7f800000u ? 0.0 : c.z), 0.0, top); }
`;

/**
 * Which pixel of the drawn picture a cell of a coarser one looks at. Whoever needs to know has to work it out in just this way: where a cell looks right between two
 * pixels, one would take it to have seen a wire and the other the sky beside it, and the wire would have holes.
 */
export const GLSL_SPOT = /* glsl */ `
ivec2 spotOf(vec2 cell, vec2 px, vec2 shift, vec2 size){ return clamp(ivec2(floor((cell * px + shift) * size + 0.002)), ivec2(0), ivec2(size) - 1); }
`;

/** Puts limits into every built-in material. Runs before any of them is compiled. */
export function guardMaterials() {
  const C = THREE.ShaderChunk as Record<string, string>;
  if (C.common.includes('vec3 sane(')) return;
  C.common += GLSL_SANE;
  // With multisampling a value is read at the middle of the pixel even where the shape misses it. On a leaf seen edge-on that is a wild guess, so read colour inside the shape.
  for (const k of ['color_pars_vertex', 'color_pars_fragment']) C[k] = C[k].replace('varying vec4 vColor', 'centroid varying vec4 vColor');
  // No surface gives back more light than falls on it. Unlit markers may be brighter, since they are lamps.
  C.alphatest_fragment = `#if defined( LAMBERT ) || defined( STANDARD )
	diffuseColor.rgb = sane( diffuseColor.rgb, 1.0 );
#endif
${C.alphatest_fragment}`;
  C.opaque_fragment = `outgoingLight = sane( outgoingLight, 32.0 );\n${C.opaque_fragment}`;
}

import * as THREE from 'three';
import { CELL, GRID } from '../world/land';
import { HALF } from '../world/roads';
import { U } from './shared';

/** Squares of ground, `TILE` metres wide, for each of which the wind is worked out once a frame. */
export const TILES = 32, TILE = 10;
/** How far the streaks of dust run in a second, and how often their pattern repeats in a metre, along the wind and across it. */
export const RUN = 24, ALONG = 0.04;
const ACROSS = 0.3;

/** What the dust goes by; blown.ts keeps it up to date. uAir: the wind over each square, which way and how hard. uFells: how high the ground is. uGone: how far the wind has carried its gusts. */
export const DUST = {
  uDusty: { value: 0 }, uAir: { value: null as THREE.Texture | null }, uRun: { value: 0 }, uFells: { value: null as THREE.Texture | null }, uGone: { value: new THREE.Vector2() }, uDust: U.uDust, uWet: U.uWet,
};

/** How high the ground is at a spot. */
export const GLSL_FELL = /* glsl */ `uniform highp sampler2D uFells; float fell(vec2 p){ return textureLod(uFells, (clamp((p + ${HALF.toFixed(1)}) / ${CELL.toFixed(4)}, 0.0, ${(GRID - 1.001).toFixed(3)}) + 0.5) / ${GRID.toFixed(1)}, 0.0).r; }`;

/**
 * Dust and spray in thin fast snakes over road and field. It is laid over the ground as the picture shows it, so it lies on road, kerb and ditch alike and round the foot of
 * everything, and it is there before the picture is gathered (steady.ts), or the crest of every bank would cut it off in steps. Needs GLSL_HAZE and uNoise3.
 */
export const GLSL_DUST = /* glsl */ `
uniform float uDusty; uniform highp sampler2D uAir; uniform float uRun; uniform highp sampler2D uFells; uniform vec2 uGone; uniform vec3 uDust; uniform float uWet;
// For a point P of the solid scene, \`far\` metres off along \`dir\`: the colour of the dust there, and how thick it is.
vec4 dusted(vec3 P, vec3 dir, float far){
  vec2 cell = clamp((P.xz + ${HALF.toFixed(1)}) / ${CELL.toFixed(4)}, 0.0, ${(GRID - 1.001).toFixed(3)}), g = textureLod(uFells, (cell + 0.5) / ${GRID.toFixed(1)}, 0.0).rg; float h = max(P.y - g.x - 0.15 * smoothstep(1.4, 0.2, g.y), 0.0); if (h > 1.7) return vec4(0.0);
  // It floats a hand's breadth up, so it slides over the ground as the view moves, and what sticks out of it does not break its pattern.
  float down = max(-dir.y, 0.03); vec2 p = P.xz - dir.xz * clamp((0.28 - h) / down, -5.0, 5.0);
  // Every square has streaks along its own wind, and between the middles of four of them they pass into each other.
  vec2 q = p / ${TILE.toFixed(1)} - 0.5, i = floor(q), f = q - i; f = f * f * (3.0 - 2.0 * f); float n = 0.0, sp = 0.0, ww = 0.0, lod = log2(max(far * 0.0011 / sqrt(down) * ${(ACROSS * 64).toFixed(2)}, 1.0));
  for (int k = 0; k < 4; k++) {
    ivec2 o = ivec2(k & 1, k >> 1), c = ivec2(i) + o; vec4 a = texelFetch(uAir, c & ${TILES - 1}, 0); vec2 r = p - (vec2(c) + 0.5) * ${TILE.toFixed(1)}; float w = (o.x == 1 ? f.x : 1.0 - f.x) * (o.y == 1 ? f.y : 1.0 - f.y), l = dot(r, a.xy), s = dot(r, vec2(-a.y, a.x)), h1 = fract(float(c.x) * 0.618 + float(c.y) * 0.4142), h2 = fract(float(c.x) * 0.7549 + float(c.y) * 0.5698);
    s += 0.5 * sin(l * 0.24 + uTime * 1.9 + h1 * 6.283) + 0.17 * sin(l * 0.71 - uTime * 4.3 + h2 * 6.283);
    n += w * (textureLod(uNoise3, vec3(l * ${ALONG} - uRun + h1, s * ${ACROSS} + h2, h1 * 0.7), lod).r * 0.72 + textureLod(uNoise3, vec3(l * ${ALONG * 3} - uRun * 3.0 + h2, s * ${ACROSS * 2.6} + h1, h2), lod + 1.4).r * 0.28); sp += w * a.z; ww += w * w;
  }
  // Four patterns on top of each other are flatter than one.
  n = 0.5 + (n - 0.5) / sqrt(ww); float k = max(smoothstep(14.0, 42.0, sp), 0.26 * smoothstep(8.5, 14.0, sp) * (1.0 - uWet)); if (k < 0.01) return vec4(0.0); // the wind that feeds the storm already drags dry dirt along
  // Gusts, carried along with the air.
  float gust = smoothstep(0.32, 0.68, textureLod(uNoise3, vec3((P.xz - uGone) * 0.0085, 0.31), 0.0).r), thin = smoothstep(0.52 - 0.1 * gust, 0.80 - 0.12 * gust, n), film = 1.0 - exp(-0.05 / down);
  float a = k * exp(-h * h * 3.4) * smoothstep(165.0, 105.0, far) * smoothstep(1.0, 4.0, far) * clamp((0.25 + 0.75 * gust) * (0.8 * thin + 0.4 * film), 0.0, 0.78);
  vec3 dry = uDust * (0.55 + 0.8 * n) * (0.3 + uCloudLight * 1.5), wet = uCloudLight * 0.72 + uHorizon * 0.22; return vec4(mix(dry, wet, uWet * 0.8) + uFlash * 0.06, a * (1.0 - 0.35 * uWet));
}`;

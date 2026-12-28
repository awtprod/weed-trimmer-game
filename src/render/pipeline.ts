import * as THREE from 'three';
import { U } from '../storm/shared';
import { GLSL_SANE, GLSL_SPOT } from './guard';
import { GLSL_ARC } from '../storm/arcs';
import { ATMOS_FRAG, GLSL_HAZE } from '../storm/atmos.glsl';
import { DUST, GLSL_DUST } from '../storm/dust';
import { GLSL_SHINE, SHINE } from '../storm/shine';
import { Pass } from './pass';
import { GLSL_HEAR, Steady, WIRE } from './steady';

const COMP = /* glsl */ `
precision highp float;
in vec2 vUv; out vec4 outColor;
uniform sampler2D uScene; uniform sampler2D uDepth; uniform sampler2D uAtmos; uniform sampler2D uAo; uniform float uAoOn; uniform vec2 uAoPx; uniform mat4 uViewProj; uniform float uTime; uniform highp sampler3D uNoise3; uniform float uSsr;
uniform vec3 uTPos; uniform vec2 uTTop; uniform vec4 uCell; uniform float uPatch; uniform float uOpen; uniform vec3 uShade;
uniform float uBow; uniform float uPour; uniform float uLit; uniform vec2 uAtmosSize; uniform vec2 uSpot; uniform mat4 uInvViewProj; uniform vec3 uCam; uniform float uFar; uniform float uNear;
${GLSL_HAZE}
${GLSL_SANE}
${GLSL_SPOT}
${GLSL_HEAR}
${GLSL_DUST}
${GLSL_ARC}
${GLSL_SHINE}
vec3 roll(ivec3 v){ uvec3 q = uvec3(v) * 1664525u + 1013904223u; q.x += q.y * q.z; q.y += q.z * q.x; q.z += q.x * q.y; q ^= q >> 16u; q.x += q.y * q.z; q.y += q.z * q.x; q.z += q.x * q.y; return vec3(q) / 4294967295.0; }
// Drops on a wet road, one at a time in every square of a net and each time somewhere else in it: a fleck where it hits, then a ring that widens and is gone. px: how much of a square one pixel covers. Too small to be told apart, they are their average.
float falls(vec2 p, float t, float px){
  if (px > 0.5) return 0.10; vec2 i = floor(p); float u = t + roll(ivec3(i, 9)).x, n = floor(u), k = u - n; vec3 b = roll(ivec3(i, int(n))); float r = length(p - i - 0.22 - 0.56 * b.xy), w = 0.045 + 0.7 * px;
  return mix(smoothstep(w + 0.06, w * 0.4, r) * smoothstep(0.45, 0.05, k) + 0.55 * smoothstep(w, 0.0, abs(r - 0.06 - 0.30 * k)) * (1.0 - k), 0.10, smoothstep(0.12, 0.5, px)); }
float lin(float d){ return uNear * uFar / (uFar - d * (uFar - uNear)); }
float occ(float z){
  float s = 0.0, w = 0.0;
  vec2 t = texture(uAo, vUv).rg; float k = 1.0 / (0.02 + abs(t.g - z) / z * 12.0); s += t.r * k; w += k;
  vec2 o0 = vec2(uAoPx.x, 0.0), o1 = vec2(0.0, uAoPx.y);
  t = texture(uAo, vUv + o0).rg; k = 1.0 / (0.02 + abs(t.g - z) / z * 12.0); s += t.r * k; w += k;
  t = texture(uAo, vUv - o0).rg; k = 1.0 / (0.02 + abs(t.g - z) / z * 12.0); s += t.r * k; w += k;
  t = texture(uAo, vUv + o1).rg; k = 1.0 / (0.02 + abs(t.g - z) / z * 12.0); s += t.r * k; w += k;
  t = texture(uAo, vUv - o1).rg; k = 1.0 / (0.02 + abs(t.g - z) / z * 12.0); s += t.r * k; w += k;
  return s / w;
}
// The sky alone. Points around a spot that a tree or a pole has taken are left out, or everything that stands against the sky would wear a dark rim.
void skyAt(vec2 uv, float k, inout vec4 q, inout float qw){
  vec4 c = texture(uAtmos, uv); if (c.a <= 0.0){ q += c * k; qw += k; return; }
  vec2 g = uv * uAtmosSize - 0.5, b = floor(g), f = g - b;
  for (int i = 0; i < 4; i++){ vec2 o = vec2(float(i & 1), float(i >> 1)); c = texture(uAtmos, (b + o + 0.5) / uAtmosSize); if (c.a > 0.002) continue; float w = k * (mix(1.0 - f.x, f.x, o.x) * mix(1.0 - f.y, f.y, o.y) + 1e-3); q += c * w; qw += w; }
}
// What a level puddle mirrors: the scene where the ray lands on it, otherwise the live sky, tornado included.
vec3 mirror(vec3 P, vec3 rd){
  float st = 0.48, t = 0.0;
  for (int i = 0; i < 12; i++){
    t += st; st *= 1.46; vec4 c = uViewProj * vec4(P + rd * t, 1.0); if (c.w <= 0.0) break; vec2 uv = c.xy / c.w * 0.5 + 0.5;
    if (uv.y > 1.0 || abs(uv.x - 0.5) > 0.5) break;
    float zs = lin(texture(uDepth, uv).r), dz = c.w - zs;
    if (dz > 0.0 && dz < st * 1.4 + 0.35){
      float a = t - st / 1.46, b = t; for (int k = 0; k < 2; k++){ float m = (a + b) * 0.5; vec4 q = uViewProj * vec4(P + rd * m, 1.0); vec2 u = q.xy / q.w * 0.5 + 0.5; if (q.w > lin(texture(uDepth, u).r)) { b = m; uv = u; } else a = m; }
      vec4 h = texture(uScene, uv); if (sways(h.a)) h.a = 1.0; if (h.a > 0.5) return min(h.rgb / max(min(h.a, 1.0), 0.05), vec3(9.0));
    }
  }
  vec4 f = uViewProj * vec4(uCam + rd * 4000.0, 1.0); vec2 uv = f.xy / f.w * 0.5 + 0.5; vec3 hz = haze(rd);
  if (f.w <= 0.0) return hz;
  float in1 = smoothstep(0.0, 0.08, 1.0 - uv.y) * smoothstep(0.0, 0.05, 0.5 - abs(uv.x - 0.5)); uv = clamp(uv, 0.002, 0.998);
  vec4 s1 = texture(uAtmos, uv); return texture(uDepth, uv).r < 1.0 ? hz : mix(hz, s1.rgb, in1);
}
void main(){
  float d = texture(uDepth, vUv).r;
  // Resolved MSAA alpha is coverage, so thin wires and leaf edges blend into the sky behind them.
  vec4 sc = texture(uScene, vUv); float by = abs(sc.a) > 2.5 ? sc.a : 1.0; if (by != 1.0) sc.a = by > 0.0 ? 1.0 : clamp(max(sc.r, max(sc.g, sc.b)) * ${(1 / WIRE).toFixed(1)}, 0.02, 1.0); float cov = clamp(sc.a, 0.0, 1.0); vec3 c = sc.rgb / max(cov, 0.02);
  vec2 px = 1.0 / uAtmosSize;
  float ld = 0.0;
  vec4 at = vec4(0.0);
  if (d < 1.0){
    // Depth-aware upsample so posts and trees keep crisp edges against the funnel.
    vec2 b = floor(vUv * uAtmosSize - 0.5) + 0.5, f = fract(vUv * uAtmosSize - 0.5), size = vec2(textureSize(uDepth, 0));
    ld = lin(d);
    vec4 sum = vec4(0.0); float w = 0.0;
    for (int i = 0; i < 4; i++){
      vec2 o = vec2(float(i & 1), float(i >> 1));
      float sd = lin(texelFetch(uDepth, spotOf(b + o, px, vec2(0.0), size), 0).r);
      float bw = mix(1.0 - f.x, f.x, o.x) * mix(1.0 - f.y, f.y, o.y);
      float k = (bw + 1e-3) / (1e-3 + abs(sd - ld) / ld);
      sum += texture(uAtmos, (b + o) * px) * k; w += k;
    }
    // Something thin may lie between all four, and what they have is the sky behind it. Close by there is only clear air in front of it.
    float k = 0.04 * smoothstep(900.0, 60.0, ld); sum.a += k; w += k;
    at = sum / w;
  }
  vec3 sky = at.rgb;
  if (cov < 0.995 || d >= 1.0){
    // 5-tap cross filter hides the ray-march dither in open sky while keeping foreground silhouettes clean.
    vec4 q = vec4(0.0); float qw = 0.0; vec2 s = vUv + uSpot;
    if (d >= 1.0) skyAt(s, 2.56, q, qw);
    vec3 mid = q.rgb / max(qw, 1e-4);
    skyAt(s + vec2(px.x, 0.0), 1.28, q, qw); skyAt(s - vec2(px.x, 0.0), 1.28, q, qw); skyAt(s + vec2(0.0, px.y), 1.28, q, qw); skyAt(s - vec2(0.0, px.y), 1.28, q, qw);
    // A chink between leaves too small for the sky to have been drawn there at all. The nearest there is will do, however far off: a storm is much darker than clear air.
    if (qw < 0.1 && d >= 1.0){
      #ifdef LOW
      for (int i = 0; i < 8 && qw < 1.5; i++){ float a = float(i) * 2.4 + 0.4; skyAt(s + vec2(cos(a), sin(a)) * px * 2.5 * exp2(float(i / 2)), 1.0, q, qw); }
      #else
      for (int i = 0; i < 20 && qw < 1.5; i++){ float a = float(i) * 2.4 + 0.4; skyAt(s + vec2(cos(a), sin(a)) * px * 2.5 * exp2(float(i / 4)), 1.0, q, qw); }
      #endif
      if (qw < 0.1){ vec4 p = uInvViewProj * vec4(vUv * 2.0 - 1.0, 1.0, 1.0); q = vec4(haze(normalize(p.xyz / p.w - uCam)), 0.0); qw = 1.0; }
    }
    if (qw > 0.0){
      // The funnel has real edges and grooves to keep, so there it gets a narrow filter and a little sharpening instead.
      vec3 wide = q.rgb / qw; float solid = clamp(q.a / qw * -1000.0, 0.0, 1.0);
      // Behind the edge of a wire or a pole there is nothing sharper to go by. What was drawn at that very spot is the air in front of it, which is black close by.
      vec3 sharpSrc = (d >= 1.0 && qw > 7.0) ? mid : wide;
      sky = mix(wide, max(sharpSrc + (sharpSrc - wide) * 0.5, 0.0), solid * 0.85);
    }
  }
  if (d < 1.0){
    float seen = max(at.a, 0.0);
    vec4 p = uInvViewProj * vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
    vec3 v = p.xyz / p.w - uCam;
    float t = length(v);
    vec3 rd = v / t;
    if (uAoOn > 0.5 && t < 160.0){ float a = occ(ld); float lum = dot(c, vec3(0.3, 0.6, 0.1)); a = mix(a, 1.0, smoothstep(0.8, 2.0, lum)); c *= mix(vec3(a), sqrt(vec3(a)), clamp(c * 1.6, 0.0, 1.0)); }
    // The storm's shadow lies on the land under it and under the rain: darker, cooler, with less colour. Beyond it the sun comes through in patches that wander over the fields.
    {
      vec2 q = uCam.xz + v.xz, o = q - uTPos.xz - uTTop; float r = length(o), al = dot(o, normalize(uRainDir)) / (r + 60.0), dark = max(1.0 - smoothstep(0.55, 1.0, r / (uCell.z * mix(0.18, 1.6, smoothstep(-0.75, 0.35, al)))), smoothstep(0.1, 0.45, al)) * (1.0 - 0.9 * uOpen * smoothstep(560.0, 180.0, t)); // in the clear slot the sun is on the road
      c = mix(c, mix(vec3(dot(c, vec3(0.3, 0.6, 0.1))), c, 0.86) * uShade, dark);
      if (uPatch > 0.01 && t > 30.0){
        float open = (1.0 - dark) * smoothstep(30.0, 110.0, t), n = textureLod(uNoise3, vec3((q - uTime * vec2(7.0, 3.0)) * 0.00125, 0.23), 0.0).r;
        if (open > 0.0){ vec3 g = normalize(normalize(cross(dFdx(v), dFdy(v)) + 1e-9) * 0.7 + vec3(0.0, 1.0, 0.0)); c *= 1.0 + uSunCol * uPatch * open * smoothstep(0.50, 0.60, n) * (0.55 + 0.6 * max(0.0, dot(g, normalize(uSunDir + vec3(0.0, 0.25, 0.0))))); }
      }
    }
    float wet = clamp(sc.a - 1.0, 0.0, 1.0);
    if (wet > 0.02 && uSsr > 0.5 && t < 140.0){
      vec3 P = uCam + v; vec2 rp = P.xz * 1.1, wk = P.xz - uWake.xy; float k = uRain * (1.0 - smoothstep(5.0, 45.0, t)) + 1.8 * uWake.w * exp(-dot(wk, wk) / 40.0);
      vec3 nn = normalize(vec3((textureLod(uNoise3, vec3(rp, uTime * 0.9), 0.0).r - 0.5) * 0.10 * k + (textureLod(uNoise3, vec3(P.xz * 0.9, 0.3), 0.0).g - 0.5) * 0.05 * (1.0 - wet), 1.0, (textureLod(uNoise3, vec3(rp + 0.37, uTime * 0.9), 0.0).r - 0.5) * 0.10 * k));
      vec3 rr = reflect(rd, nn); rr.y = abs(rr.y) + 0.01;
      float F = 0.03 + 0.97 * pow(1.0 - clamp(-dot(rd, nn), 0.0, 1.0), 5.0);
      c = mix(c, mirror(P + vec3(0.0, 0.04, 0.0), normalize(rr)), clamp(F * wet * 1.15, 0.0, 0.92));
      // So do lamps, and lightning: in a wet road they are streaks.
      { vec3 r = normalize(rr); vec3 s = shine(P, r); if (uFlash > 0.02) s += vec3(0.62, 0.70, 0.95) * uFlash * 1.5 * streak(r, vec3(uFlashDir.x, max(r.y, 0.05), uFlashDir.z), 0.05) * smoothstep(0.55, 0.25, r.y); c += s * wet * (0.10 + 0.9 * F); }
      // A power flash stands on its head in it.
      if (arcs()) for (int i = 0; i < 3; i++){ vec3 l = uArc[i].xyz - P; float q = length(l); c += uArcCol[i] * uArc[i].w * 0.0022 * wet * (0.25 + F) * pow(max(0.0, dot(normalize(rr), l / q)), 160.0) * smoothstep(420.0, 120.0, q); }
    }
    // In heavy rain the road dances. Each drop throws up a little crown, and further off they run together into a pale skin.
    #ifndef LOW
    if (wet > 0.02 && uPour > 0.3){
      vec2 P = uCam.xz + v.xz; float px = max(length(dFdx(P)), length(dFdy(P)));
      float hit = min(1.0, falls(P * 6.3, uTime * 6.0, px * 6.3) + falls(mat2(0.79, 0.61, -0.61, 0.79) * P * 9.1, uTime * 7.3 + 0.4, px * 9.1));
      c = mix(c, uHorizon * 0.62 + uCloudLight * 0.35, wet * smoothstep(0.3, 1.0, uPour) * mix(0.8 * hit, 0.15, smoothstep(6.0, 26.0, t)) * smoothstep(1.0, 4.0, t));
    }
    #endif
    #ifdef LOW
    if (uDusty > 0.5 && t < 95.0){ vec4 q = dusted(uCam + v, rd, t); c = mix(c, q.rgb, q.a); }
    #else
    if (uDusty > 0.5 && t < 165.0){ vec4 q = dusted(uCam + v, rd, t); c = mix(c, q.rgb, q.a); }
    #endif
    // By the light of a power flash. What colour a thing is follows from how bright it looks in the light there is.
    if (arcs()){ vec3 n = normalize(cross(dFdx(v), dFdy(v)) + 1e-9); c += min(c / uLit, vec3(0.8)) * arcLight(uCam + v, dot(n, rd) > 0.0 ? -n : n, 0.35); }
    float fog = 1.0 - exp(-pow(t * uFog * (1.0 + uRain * 1.4), 1.25));
    c = mix(c, haze(vec3(rd.x, 0.02, rd.z)), clamp(fog, 0.0, 1.0));
    c = c * seen + at.rgb;
  }
  c = mix(sky, c, cov);
  // A rainbow stands opposite the sun, 42 degrees round, wherever there is rain beyond.
  if (uBow > 0.01 && (d >= 1.0 || ld > 220.0)){
    vec4 p = uInvViewProj * vec4(vUv * 2.0 - 1.0, 0.5, 1.0); vec3 rd = normalize(p.xyz / p.w - uCam); float a = degrees(acos(clamp(-dot(rd, uSunDir), -1.0, 1.0)));
    vec3 k = vec3(0.0); float x = (a - 40.4) / 2.2, y = (53.6 - a) / 3.2;
    if (x > -0.6 && x < 1.6) k = max(1.0 - abs(vec3(0.84, 0.52, 0.18) - x) * vec3(3.0, 3.2, 3.4), 0.0) + vec3(0.25, 0.0, 0.2) * max(1.0 - abs(x - 0.02) * 6.0, 0.0);
    if (y > -0.6 && y < 1.6) k += max(1.0 - abs(vec3(0.84, 0.52, 0.18) - y) * vec3(3.0, 3.2, 3.4), 0.0) * 0.3;
    k += 0.05 * smoothstep(41.0, 30.0, a);
    float w = uBow * smoothstep(-0.03, 0.05, rd.y) * smoothstep(0.75, 0.35, rd.y) * (d >= 1.0 ? 1.0 : smoothstep(220.0, 900.0, ld));
    // Light alone would hardly show against a bright sky, so what is not in the colour is taken away a little.
    c = c * (1.0 - 0.3 * w * (max(k.r, max(k.g, k.b)) - k)) + k * mix(uSunCol, vec3(1.0), 0.35) * 0.2 * w;
  }
  if (arcs()){ vec4 p = uInvViewProj * vec4(vUv * 2.0 - 1.0, 0.5, 1.0); c += arcGlow(uCam, normalize(p.xyz / p.w - uCam), d >= 1.0 ? 5000.0 : ld); }
  outColor = vec4(sane(c, 32.0), by);
}`;

/** Contact shading: how much of the sky each point can see, from the depth image. */
const AO = /* glsl */ `
precision highp float; in vec2 vUv; out vec4 outColor;
uniform sampler2D uDepth; uniform mat4 uInvProj; uniform vec2 uPx; uniform float uScale; uniform float uFar; uniform float uNear; uniform int uN; uniform float uTurn;
vec3 pos(vec2 uv){ float d = texture(uDepth, uv).r; vec4 p = uInvProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
void main(){
  vec3 p = pos(vUv); float z = -p.z;
  if (z > 160.0){ outColor = vec4(1.0, z, 0.0, 1.0); return; }
  // Normal from the nearer neighbour on each axis, so silhouettes stay clean.
  vec3 r = pos(vUv + vec2(uPx.x, 0.0)) - p, l = p - pos(vUv - vec2(uPx.x, 0.0)), u = pos(vUv + vec2(0.0, uPx.y)) - p, d = p - pos(vUv - vec2(0.0, uPx.y));
  vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
  ivec2 c = ivec2(gl_FragCoord.xy) & 1; float j = fract(float((c.x * 2 + (c.x ^ c.y)) & 3) * 0.25 + 0.125 + uTurn);
  float R = mix(1.1, 3.2, smoothstep(8.0, 60.0, z)), rs = min(R * uScale / z, 0.16), o = 0.0;
  for (int i = 0; i < uN; i++){
    float k = (float(i) + j) / float(uN), a = (float(i) * 2.39996 + j * 6.2831853); float q = max(rs * k * k, uPx.y * 1.5);
    vec3 v = pos(vUv + vec2(cos(a) * uPx.x / uPx.y, sin(a)) * q) - p; float vv = dot(v, v);
    o += max(0.0, dot(v, n) - 0.012 * z * 0.12 - 0.015) / (sqrt(vv) + 0.02) * clamp(1.0 - vv / (R * R), 0.0, 1.0);
  }
  float ao = clamp(1.0 - o * 2.3 / float(uN), 0.0, 1.0);
  outColor = vec4(mix(ao, 1.0, smoothstep(90.0, 160.0, z)), z, 0.0, 1.0);
}`;

/** Blends this frame's noisy sky with where the same patch of sky was last frame. */
const HIST = /* glsl */ `
precision highp float; in vec2 vUv; out vec4 outColor; uniform sampler2D uNew; uniform sampler2D uOld; uniform sampler2D uDepth; uniform mat4 uInvViewProj; uniform mat4 uPrev; uniform vec3 uCam; uniform vec2 uPx; uniform vec2 uShift; uniform float uKeep; uniform float uNear; uniform float uFar;
${GLSL_SANE}
${GLSL_SPOT}
float lin(float d){ return uNear * uFar / (uFar - d * (uFar - uNear)); }
// The sky as it was at a spot, and nothing of the trees beside it.
vec4 was(vec2 u){
  vec4 o = texture(uOld, u); if (o.a <= 0.0) return vec4(o.rgb, 1.0);
  vec2 size = vec2(textureSize(uOld, 0)), g = u * size - 0.5, b = floor(g), f = g - b; vec4 s = vec4(0.0);
  for (int i = 0; i < 4; i++){ vec2 o = vec2(float(i & 1), float(i >> 1)); vec4 c = texture(uOld, (b + o + 0.5) / size); if (c.a <= 0.0) s += vec4(c.rgb, 1.0) * mix(1.0 - f.x, f.x, o.x) * mix(1.0 - f.y, f.y, o.y); }
  return s.a > 0.05 ? vec4(s.rgb / s.a, 1.0) : vec4(0.0);
}
void main(){
  // The new picture is coarser than this one and looks at a different spot in each of its pixels every frame, so over a few frames all the detail arrives.
  vec2 size = vec2(textureSize(uDepth, 0)); float d0 = texelFetch(uDepth, spotOf(gl_FragCoord.xy, 1.0 / vec2(textureSize(uOld, 0)), vec2(0.0), size), 0).r, z0 = lin(d0); bool sky = d0 >= 1.0; vec2 g = (vUv - uShift) / uPx - 0.5, b = floor(g + 0.5), f = g - b;
  vec3 m1 = vec3(0.0), m2 = vec3(0.0), n = vec3(0.0); float w = 0.0, wn = 0.0, a = 0.0;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++){
    vec2 o = vec2(x, y), u = (b + o + 0.5) * uPx; float ds = texelFetch(uDepth, spotOf(b + o + 0.5, uPx, uShift, size), 0).r; if ((ds >= 1.0) != sky) continue;
    vec4 c = texture(uNew, u); c.rgb = sane(c.rgb, 32.0); vec2 e = o - f;
    // No sky is ever quite black. A graphics card that has too much to do at once now and then hands back a block of points it never worked out, and that would be a black box in the clouds.
    if (sky && c.r + c.g + c.b <= 0.0) continue; float k = exp(-dot(e, e) * 2.2); if (!sky) k /= 0.06 + abs(lin(ds) - z0) / z0; m1 += c.rgb; m2 += c.rgb * c.rgb; w += 1.0; n += c.rgb * k; a += c.a * k; wn += k;
  }
  // An aerial or a twig can slip between all of those. What they saw is behind it, and in front of it, if it is close, there is only clear air.
  if (!sky){ float air = 0.02 + 0.3 * smoothstep(900.0, 60.0, z0); a += air; wn += air; }
  n /= max(wn, 1e-6); a /= max(wn, 1e-6); if (!sky){ outColor = vec4(n, max(a, 0.004)); return; }
  vec4 p = uInvViewProj * vec4(vUv * 2.0 - 1.0, 1.0, 1.0); vec4 q = uPrev * vec4(uCam + normalize(p.xyz / p.w - uCam) * 6000.0, 1.0);
  vec2 u = q.xy / q.w * 0.5 + 0.5; vec3 c = n; vec4 o = q.w > 0.0 && u.x > 0.0 && u.y > 0.0 && u.x < 1.0 && u.y < 1.0 ? was(u) : vec4(0.0);
  // A gap under a tree that no ray came through this time keeps what it had. If it had nothing, it says it does not know, as if something stood there.
  if (w < 0.5){ outColor = o.a > 0.0 ? vec4(sane(o.rgb, 32.0), 0.0) : vec4(0.0, 0.0, 0.0, 0.004); return; }
  m1 /= w; vec3 sd = sqrt(max(m2 / w - m1 * m1, 0.0)) * 1.6 + 0.004;
  if (o.a > 0.0){ float near = exp(-dot(f, f) * 2.0); c = mix(n, clamp(o.rgb, m1 - sd, m1 + sd), 1.0 - (1.0 - uKeep * (1.0 - 0.36 * a)) * (0.55 + 0.45 * near)); }
  // Below zero marks open sky; how far below, how much of it is funnel.
  outColor = vec4(sane(c, 32.0), -0.001 * a);
}`;

/** How far off things are, for the effects. Along an edge the steady picture has a mix of near and far, which is a distance where there is nothing, so everything near would wear a rim without rain. Here it is one or the other. */
const CLEAR = /* glsl */ `
precision highp float; in vec2 vUv; out vec4 outColor; uniform sampler2D uTex; uniform vec2 uPx;
void main(){
  float c = texture(uTex, vUv).r, hi = c, lo = c;
  for (int i = 0; i < 4; i++){ float s = texture(uTex, vUv + uPx * (vec2(float(i & 1), float(i >> 1)) * 4.0 - 2.0)).r; hi = max(hi, s); lo = min(lo, s); }
  outColor = vec4(hi - lo < 0.1 * hi ? c : 2.0 * c > hi + lo ? hi : lo);
}`;

const COPY = /* glsl */ `precision highp float; in vec2 vUv; out vec4 outColor; uniform sampler2D uTex; void main(){ outColor = texture(uTex, vUv); }`;
/** `uFirst`: 0 only makes it smaller; 1 keeps what glows; 2 makes the steady picture smaller, along with its note of how much of it glows; 3 goes by that note. */
const DOWN = /* glsl */ `
precision highp float; in vec2 vUv; out vec4 outColor; uniform sampler2D uTex; uniform vec2 uPx; uniform int uFirst; uniform sampler2D uFx; uniform float uFxOn;
${GLSL_SANE}
float top(vec3 c){ return max(c.r, max(c.g, c.b)); }
// Taken before anything is averaged, or a small lamp would be lost in the dark around it.
vec3 glow(vec3 c){ c = sane(c, 12.0); return c * smoothstep(0.9, 2.2, top(c)); }
void main(){
  vec4 s = vec4(0.0);
  for (int i = 0; i < 4; i++){
    vec4 c = texture(uTex, vUv + uPx * (vec2(float(i & 1), float(i >> 1)) * 1.4 - 0.7));
    if (uFirst == 1) c.rgb = glow(c.rgb); else if (uFirst == 3) c.rgb *= 0.68 * c.a / max(top(c.rgb), 1e-3);
    s += c * 0.25;
  }
  if (uFxOn > 0.5){ vec4 f = texture(uFx, vUv); s.rgb = s.rgb * (1.0 - f.a) + glow(f.rgb); }
  outColor = uFirst == 2 ? s : vec4(s.rgb, 1.0);
}`;
const UP = /* glsl */ `
precision highp float; in vec2 vUv; out vec4 outColor; uniform sampler2D uTex; uniform sampler2D uAdd; uniform vec2 uPx;
void main(){
  vec2 d = uPx * 0.5;
  vec3 s = texture(uTex, vUv + vec2(-d.x, -d.y)).rgb
         + texture(uTex, vUv + vec2( d.x, -d.y)).rgb
         + texture(uTex, vUv + vec2(-d.x,  d.y)).rgb
         + texture(uTex, vUv + vec2( d.x,  d.y)).rgb;
  outColor = vec4(s * 0.25 + texture(uAdd, vUv).rgb, 1.0);
}`;

/** From light to what the screen shows. `GRADES` are the values it goes by, `gradeBy` sets them. */
export const TONE = /* glsl */ `
uniform float uExposure; uniform float uSat; uniform vec3 uTint; uniform vec3 uCool; uniform vec3 uWarm;
const float GAIN = 2.95;
// What is dark goes toward one colour and what is bright toward the other, so that shade looks cool beside light.
vec3 grade(vec3 c){ c *= uExposure; float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); return mix(vec3(l), c, uSat) * uTint * mix(uCool, uWarm, smoothstep(0.02, 0.40, l)); }
// AgX, after Troy Sobotka's transform with Benjamin Wrensch's fit: bright and strong colours fade toward white the way film does, instead of clipping to neon.
vec3 agx(vec3 v){
  v = mat3(0.842479062253094, 0.0423282422610123, 0.0423756549057051, 0.0784335999999992, 0.878468636469772, 0.0784336, 0.0792237451477643, 0.0791661274605434, 0.879142973793104) * v;
  v = clamp((log2(max(v, 1e-6)) + 12.47393) / 16.5, 0.0, 1.0); vec3 x2 = v * v, x4 = x2 * x2;
  v = 15.5 * x4 * x2 - 40.14 * x4 * v + 31.96 * x4 - 6.868 * x2 * v + 0.4298 * x2 + 0.1191 * v - 0.00232;
  float l = dot(v, vec3(0.2126, 0.7152, 0.0722)); v = pow(max(v, 0.0), vec3(1.66)); l = dot(v, vec3(0.2126, 0.7152, 0.0722)); v = l + 1.22 * (v - l);
  return clamp(mat3(1.19687900512017, -0.0528968517574562, -0.0529716355144438, -0.0980208811401368, 1.15190312990417, -0.0980434501171241, -0.0990297440797205, -0.0989611768448433, 1.15107367264116) * v, 0.0, 1.0);
}`;

const FINAL = /* glsl */ `
precision highp float; in vec2 vUv; out vec4 outColor;
uniform sampler2D uTex; uniform sampler2D uBloom; uniform float uBloomAmt; uniform float uTime2;
uniform float uLens; uniform float uShake; uniform float uNight; uniform float uAspect; uniform float uMirror;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec2 h22(vec2 p){ return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
${TONE}
uniform float uTone; uniform float uSharp; uniform float uFxaa; uniform float uGrain; uniform sampler2D uFx; uniform float uFxOn; uniform float uFlat; uniform sampler2D uSoft; uniform sampler2D uClear;
// Movement and focus both need to know how far off each point is.
uniform sampler2D uDepth; uniform mat4 uInvViewProj; uniform mat4 uPrevViewProj; uniform mat4 uOwn[2]; uniform vec3 uOwnSize[2]; uniform float uShutter; uniform float uAperture; uniform vec2 uFocusAt; uniform float uFar; uniform float uNear;
// How far off a point is. The steady picture keeps one over the distance, a plain one the depth as the card had it.
float zAt(vec2 uv){ float s = texture(uDepth, uv).r; return uFlat > 0.5 ? 1.0 / max(s, 1.0 / uFar) : uNear * uFar / (uFar - s * (uFar - uNear)); }
float luma(vec3 x){ return dot(x / (1.0 + x), vec3(0.299, 0.587, 0.114)); }
// The truck and what it tows move with the camera, so they stay sharp while the road streaks past.
bool own(vec2 uv, float z, out vec4 w){
  float d = (uFar - uNear * uFar / z) / (uFar - uNear); w = uInvViewProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); w /= w.w;
  for (int i = 0; i < 2; i++){ vec3 q = abs((uOwn[i] * w).xyz) - uOwnSize[i]; if (max(q.x, max(q.y, q.z)) < 0.0) return true; }
  return false;
}
float smear = 0.0;
vec3 streak(vec2 uv){
  vec3 c = texture(uTex, uv).rgb; float z0 = zAt(uv); vec4 w; if (own(uv, z0, w)) return c;
  vec4 p = uPrevViewProj * w; if (p.w <= 0.0) return c;
  vec2 v = (uv - (p.xy / p.w * 0.5 + 0.5)) * uShutter; float l = length(v); if (l < 0.0009) return c; v *= min(1.0, 0.045 / l); smear = l;
  float n = 1.0, j = h(gl_FragCoord.xy + fract(uTime2) * 61.0) - 0.5;
  for (int i = 0; i < 5; i++){
    vec2 u = uv + v * ((float(i) + 0.5 + j) / 5.0 - 0.5);
    if (u.x < 0.0 || u.y < 0.0 || u.x > 1.0 || u.y > 1.0) continue;
    float zd = zAt(u);
    if (abs(zd - z0) > z0 * 0.25) continue;
    c += min(texture(uTex, u).rgb, vec3(14.0)); n += 1.0;
  }
  return c / n;
}
// Photo mode's lens: points off the plane of focus spread into discs.
vec3 bokeh(vec2 uv){
  float f = min(zAt(uFocusAt), 900.0), z = zAt(uv), big = 0.022 * uAperture;
  #define COC(z) (min(abs(1.0 / f - 1.0 / z) * f, 1.0) * big)
  float c0 = COC(z), n = 1.0; vec3 c = texture(uTex, uv).rgb; float j = h(gl_FragCoord.xy) * 6.283;
  for (int i = 1; i < 90; i++){
    float r = sqrt(float(i) / 90.0) * big, a = float(i) * 2.39996 + j; vec2 u = uv + vec2(cos(a) / uAspect, sin(a)) * r;
    float zz = zAt(u), k = COC(zz); if (zz > z) k = min(k, c0 * 1.6);
    float w = smoothstep(r * 0.82, r * 1.02 + 1e-5, k); c += min(texture(uTex, u).rgb, vec3(14.0)) * w; n += w;
  }
  return c / n;
}
// Raindrops sitting and sliding on the lens.
vec3 drops(vec2 uv, float t){
  vec2 off = vec2(0.0); float m = 0.0;
  for (int L = 0; L < 2; L++){
    float sc = L == 0 ? 9.0 : 17.0;
    vec2 g = uv * vec2(uAspect, 1.0) * sc;
    float col = floor(g.x);
    float slide = h(vec2(col, float(L))) > 0.72 ? t * (0.6 + h(vec2(col, 3.0))) : 0.0;
    g.y += slide + h(vec2(col, 5.0 + float(L))); // no two columns in step
    vec2 id = floor(g); vec2 f = fract(g) - 0.5;
    vec2 r = h22(id + float(L) * 17.0);
    float life = fract(r.x * 7.0 + t * (0.05 + r.y * 0.1));
    float on = step(r.y, 0.3) * smoothstep(0.0, 0.05, life) * smoothstep(1.0, 0.6, life);
    float rad = 0.05 + r.x * r.x * 0.16;
    vec2 d = f - (h22(id + 3.0 + float(L) * 17.0) - 0.5) * (1.0 - 2.0 * rad);
    float k = smoothstep(rad, rad * 0.3, length(d)) * on;
    if (k > m) { off = d * 3.0 / sc / vec2(uAspect, 1.0); m = k; }
  }
  return vec3(off, m);
}
// Rain, dust and the water on the windshield are drawn smaller than the picture. Along an edge each point takes only from those that had the same thing before them,
// or whatever is near would wear a rim without rain, and drops would spill onto it.
vec4 before(vec2 uv){
  vec4 s = texture(uFx, uv); if (s == vec4(0.0)) return s;
  vec2 size = vec2(textureSize(uFx, 0)), g = uv * size - 0.5, b = floor(g), f = g - b; float z = texture(uDepth, uv).r; vec4 a;
  ivec2 hi = ivec2(size) - 1, at = ivec2(b);
  for (int i = 0; i < 4; i++) a[i] = texelFetch(uClear, clamp(at + ivec2(i & 1, i >> 1), ivec2(0), hi), 0).r;
  a = abs(a - z) / max(a, vec4(z)); if (max(max(a.x, a.y), max(a.z, a.w)) < 0.04) return s;
  vec4 k = (vec4((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y) + 1e-3) / (0.03 + 4.0 * a * a); s = vec4(0.0);
  for (int i = 0; i < 4; i++) s += texelFetch(uFx, clamp(at + ivec2(i & 1, i >> 1), ivec2(0), hi), 0) * k[i];
  return s / dot(k, vec4(1.0));
}
void main(){
  vec2 uv = vUv; if (uMirror > 0.5) uv.x = 1.0 - uv.x; vec2 c = uv - 0.5;
  float drop = 0.0; vec2 bend = vec2(0.0);
  if (uLens > 0.01){ vec3 d = drops(uv, uTime2); bend = d.xy; drop = d.z * min(uLens * 2.2, 0.8); }
  vec3 col;
  float ca = 0.0004 + uShake * 0.004;
  vec2 dir = c * dot(c, c);
  if (uAperture > 0.001) col = bokeh(uv);
  else if (uShutter > 0.001) col = streak(uv);
  else col = vec3(texture(uTex, uv + dir * ca * 6.0).r, texture(uTex, uv).g, texture(uTex, uv - dir * ca * 6.0).b);
  // There is nothing to sharpen in what streaks past.
  if (uAperture < 0.001 && smear < 0.004 && (uSharp > 0.0 || uFxaa > 0.5)){
    // Reuses the 4 cardinal taps for both fast edge AA (when MSAA is off) and fine texture sharpening on flat regions.
    vec2 px = 1.0 / vec2(textureSize(uTex, 0));
    vec3 a = texture(uTex, uv + vec2(px.x, 0.0)).rgb, b = texture(uTex, uv - vec2(px.x, 0.0)).rgb, d = texture(uTex, uv + vec2(0.0, px.y)).rgb, e = texture(uTex, uv - vec2(0.0, px.y)).rgb, m = texture(uTex, uv).rgb;
    float edgeBlend = 0.0;
    if (uFxaa > 0.5 && uShutter <= 0.001){
      float lm = luma(m), la = luma(a), lb = luma(b), ld = luma(d), le = luma(e);
      float lMin = min(lm, min(min(la, lb), min(ld, le))), lMax = max(lm, max(max(la, lb), max(ld, le)));
      float contrast = lMax - lMin;
      if (contrast > max(0.055, lMax * 0.14)){
        float sub = clamp(abs((la + lb + ld + le) * 0.25 - lm) / contrast, 0.0, 1.0);
        edgeBlend = smoothstep(0.0, 1.0, sub);
        edgeBlend = edgeBlend * edgeBlend * 0.65;
        float gx = abs(la - lb), gy = abs(ld - le);
        vec3 crossCol = gy >= gx ? (abs(ld - lm) > abs(le - lm) ? d : e) : (abs(la - lm) > abs(lb - lm) ? a : b);
        col = mix(col, crossCol, edgeBlend * 0.55);
      }
    }
    if (uSharp > 0.0){
      col = max(col + clamp(m - (a + b + d + e) * 0.25, -0.12 * m, 0.12 * m) * uSharp * (1.0 - edgeBlend), 0.0);
    }
  }
  if (uFxOn > 0.5){ vec4 f = before(uv); col = col * (1.0 - f.a) + f.rgb; }
  // A drop on the lens is far too close to be in focus, so what shows through it is upside down and soft. Sharp, it looked as if the truck itself were bent.
  if (drop > 0.0) col = mix(col, min(texture(uSoft, clamp(uv - bend, 0.004, 0.996)).rgb, vec3(14.0)), drop);
  if (uBloomAmt > 0.001) col += texture(uBloom, uv).rgb * uBloomAmt;
  col = grade(col * (1.0 + drop * 0.18));
  if (uTone > 0.5){ col = agx(col * GAIN); }
  else { col = aces(col);
  col = pow(col, vec3(1.0 / 2.2));
  col = mix(col, col * col * (3.0 - 2.0 * col), 0.28); }
  col *= 1.0 - 0.40 * pow(length(c * vec2(1.0, 0.86)) * 1.25, 3.2);
  col += (h(gl_FragCoord.xy + fract(uTime2 * 7.13) * 911.0) - 0.5) * (0.014 + uNight * 0.012) * uGrain;
  outColor = vec4(col, 1.0);
}`;

const _sz = new THREE.Vector2();

export interface Look { exposure: number; saturation: number; tint: [number, number, number]; /** What the dark and the bright parts of the picture are multiplied by. */ cool: [number, number, number]; warm: [number, number, number]; night: number; bloom: number }
export const GRADES = () => ({ uExposure: { value: 1 }, uSat: { value: 1 }, uTint: { value: new THREE.Vector3(1, 1, 1) }, uCool: { value: new THREE.Vector3(1, 1, 1) }, uWarm: { value: new THREE.Vector3(1, 1, 1) } });
export const gradeBy = (u: Pass['u'], l: Look) => {
  u.uExposure.value = l.exposure;
  u.uSat.value = l.saturation;
  u.uTint.value.set(...l.tint);
  u.uCool.value.set(...l.cool);
  u.uWarm.value.set(...l.warm);
};
export interface ViewOpts { direct?: boolean; /** Gathers the picture over several frames, see steady.ts. */ steady?: boolean; ao?: number; ssr?: boolean; samples: number; skySteps: number; funnelSteps: number; atmosScale: number; /** The storm is drawn at this share of its size each frame, each way, and filled in over several. */ rays?: number; bloomLevels: number; low?: boolean }

const haze = () => ({
  uSunDir: U.uSunDir, uSunCol: U.uSunCol, uSunOut: U.uSunOut, uCore: U.uCore, uHorizon: U.uHorizon, uZenith: U.uZenith, uCloudDark: U.uCloudDark, uCloudLight: U.uCloudLight,
  uFlash: U.uFlash, uFlashDir: U.uFlashDir, uCover: U.uCover, uStormR: U.uStormR, uFog: U.uFog, uRain: U.uRain, uVeil: U.uVeil, uRainDir: U.uRainDir,
});

/** Depth is shared with the soft-particle materials drawn after the atmosphere. */
export const FX = { uDepthTex: { value: null as THREE.Texture | null }, /** A small copy of the picture, for looking through water. */ uBack: { value: null as THREE.Texture | null }, /** The depth texture holds one over the distance. */ uFlat: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) } };

/** One camera's full chain: opaque scene, volumetric sky and funnel at reduced size, fog, effects, bloom. */
export class View {
  scene!: THREE.WebGLRenderTarget;
  private atmos?: THREE.WebGLRenderTarget;
  comp!: THREE.WebGLRenderTarget;
  private mips: THREE.WebGLRenderTarget[] = [];
  private ups: THREE.WebGLRenderTarget[] = [];
  private inv = new THREE.Matrix4();
  private pos = new THREE.Vector3();
  /** The storm with a single funnel, with small ones going round in it, and with a second beside it: see body.glsl.ts. */
  private one: Pass;
  private ring: Pass;
  private twin: Pass;
  private get pAtmos() { return U.uTwin.value.w > 0.01 ? this.twin : U.uTRot.value.w > 0.01 ? this.ring : this.one; }
  private pComp: Pass;
  private pAo: Pass;
  private pHist = new Pass(HIST, { uNew: { value: null }, uOld: { value: null }, uDepth: { value: null }, uInvViewProj: { value: this.inv }, uPrev: { value: new THREE.Matrix4() }, uCam: { value: this.pos }, uPx: { value: new THREE.Vector2() }, uShift: { value: new THREE.Vector2() }, uKeep: { value: 0.88 }, uNear: { value: 1 }, uFar: { value: 1 } });
  private hist: THREE.WebGLRenderTarget[] = [];
  private aoT?: THREE.WebGLRenderTarget;
  private vp = new THREE.Matrix4();
  private before = new THREE.Matrix4();
  private pDown = new Pass(DOWN, { uTex: { value: null }, uPx: { value: new THREE.Vector2() }, uFirst: { value: 0 }, uFx: { value: null }, uFxOn: { value: 0 } });
  private pUp = new Pass(UP, { uTex: { value: null }, uAdd: { value: null }, uPx: { value: new THREE.Vector2() } });
  readonly pFinal: Pass;
  private pBack?: Pass;
  private pCopy?: Pass;
  private back?: THREE.WebGLRenderTarget;
  readonly steady?: Steady;
  /** Rain, dust and what is on the windshield, laid over the steady picture: none of it stays put long enough to be gathered. */
  private over?: THREE.WebGLRenderTarget;
  private clear?: THREE.WebGLRenderTarget;
  private pClear?: Pass;
  /** The view as it is really drawn, a shade off to one side. */
  private vpJ = new THREE.Matrix4();
  private invJ = new THREE.Matrix4();
  /** Seconds since the last picture. */
  step = 0;
  /** Share of the steps to take through the clouds. Three quarters of them look the same to within a hair, which a slow machine can use. */
  care = 1;
  /** Set when something in the effects scene needs `FX.uBack`. */
  wantBack = false;
  private frame = 0;
  w = 0;
  h = 0;

  constructor(private r: THREE.WebGLRenderer, public opts: ViewOpts) {
    if (opts.steady) this.steady = new Steady();
    this.one = new Pass(ATMOS_FRAG, {
      ...haze(), uTime: U.uTime, uNoise3: U.uNoise3, uStormN: U.uStormN, uBillow: U.uBillow, uTPos: U.uTPos, uTTop: U.uTTop, uTR: U.uTR, uTShape: U.uTShape, uTRot: U.uTRot, uTV: U.uTV, uSub: U.uSub, uSlant: U.uSlant, uEye: U.uEye, uWind: U.uWind, uTMove: U.uTMove, uDust: U.uDust, uCell: U.uCell, uForm: U.uForm, uTower: U.uTower, uBands: U.uBands, uPlate: U.uPlate, uRise: U.uRise, uGlow: U.uGlow, uTwin: U.uTwin, uRim: U.uRim, uArc: U.uArc, uArcCol: U.uArcCol, uMurk: U.uMurk, uLife: U.uLife, uSoil: U.uSoil, uBand: U.uBand,
      uDepth: { value: null }, uInvViewProj: { value: this.inv }, uCam: { value: this.pos }, uFrame: { value: 0 }, uSkySteps: { value: 16 }, uFunnelSteps: { value: 40 }, uShift: { value: new THREE.Vector2() }, uPx: { value: new THREE.Vector2() },
    });
    this.ring = new Pass(`#define RING\n${ATMOS_FRAG}`, this.one.u);
    this.twin = new Pass(`#define RING\n#define TWIN\n${ATMOS_FRAG}`, this.one.u);
    this.pComp = new Pass((opts.low ? '#define LOW\n' : '') + COMP, {
      ...haze(), uScene: { value: null }, uDepth: { value: null }, uAtmos: { value: null }, uAtmosSize: { value: new THREE.Vector2() },
      uInvViewProj: { value: this.invJ }, uCam: { value: this.pos }, uFar: { value: 1 }, uNear: { value: 1 }, uSpot: { value: new THREE.Vector2() },
    });
    Object.assign(this.pComp.u, DUST, SHINE, { uTPos: U.uTPos, uTTop: U.uTTop, uCell: U.uCell, uPatch: U.uPatch, uOpen: U.uOpen, uShade: U.uShade, uAo: { value: null }, uAoOn: { value: 0 }, uAoPx: { value: new THREE.Vector2() }, uViewProj: { value: this.vpJ }, uTime: U.uTime, uBow: U.uBow, uPour: U.uPour, uLit: U.uLit, uArc: U.uArc, uArcCol: U.uArcCol, uMurk: U.uMurk, uNoise3: U.uNoise3, uSsr: { value: 0 } });
    this.pAo = new Pass(AO, { uDepth: { value: null }, uInvProj: { value: new THREE.Matrix4() }, uPx: { value: new THREE.Vector2() }, uScale: { value: 1 }, uFar: { value: 1 }, uNear: { value: 1 }, uN: { value: 8 }, uTurn: { value: 0 } });
    this.pFinal = new Pass(FINAL, {
      uTex: { value: null }, uBloom: { value: null }, uBloomAmt: { value: 0.5 }, uTime2: { value: 0 }, ...GRADES(), uLens: { value: 0 },
      uShake: { value: 0 }, uNight: { value: 0 }, uAspect: { value: 1.7 }, uMirror: { value: 0 }, uTone: { value: 1 }, uSharp: { value: 0 }, uFxaa: { value: 0 }, uGrain: { value: 1 }, uFx: { value: null }, uFxOn: { value: 0 }, uFlat: { value: 0 }, uSoft: { value: null }, uClear: { value: null },
      uDepth: { value: null }, uInvViewProj: { value: this.inv }, uPrevViewProj: { value: this.before }, uOwn: { value: [new THREE.Matrix4(), new THREE.Matrix4()] }, uOwnSize: { value: [new THREE.Vector3(), new THREE.Vector3()] }, uShutter: { value: 0 }, uAperture: { value: 0 }, uFocusAt: { value: new THREE.Vector2(0.5, 0.45) }, uFar: { value: 1 }, uNear: { value: 1 },
    });
  }

  /** `W` by `H` is the size on screen, for a view that gathers a finer picture than it draws. `sky` is the width the storm goes by, if that is not to shrink with the rest. */
  resize(w: number, h: number, W = w, H = h, sky = w) {
    w = Math.max(16, Math.round(w));
    h = Math.max(16, Math.round(h));
    this.steady?.resize(this.r, Math.max(16, Math.round(W)), Math.max(16, Math.round(H)));
    const air = Math.ceil(Math.max(w, sky) * this.opts.atmosScale);
    if (w === this.w && h === this.h && (this.opts.direct || air === this.hist[0].width)) return;
    // The sky is built up over many frames. Carried over, a change of size does not show in it.
    const past = this.hist.splice(1, 1)[0], prev = this.r.getRenderTarget();
    this.dispose();
    this.w = w;
    this.h = h;
    if (this.opts.direct) {
      this.scene = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.opts.samples, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
      this.comp = this.scene;
      return;
    }
    const depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    this.scene = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.opts.samples, depthTexture });
    const lin = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter } as const;
    const full = { w: air, h: Math.ceil((air * h) / w) }, rays = this.opts.rays ?? 0.62;
    this.atmos = new THREE.WebGLRenderTarget(Math.ceil(full.w * rays), Math.ceil(full.h * rays), { ...lin, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.hist = [0, 1].map(() => new THREE.WebGLRenderTarget(full.w, full.h, lin));
    if (past) {
      this.pCopy ??= new Pass(COPY, { uTex: { value: null } });
      this.pCopy.u.uTex.value = past.texture;
      this.pCopy.draw(this.r, this.hist[1]);
      this.r.setRenderTarget(prev);
      past.dispose();
    }
    this.comp = new THREE.WebGLRenderTarget(w, h, lin);
    if (this.steady) {
      this.over = new THREE.WebGLRenderTarget(w, h, lin);
      this.clear = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, format: THREE.RedFormat, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    }
    if (this.opts.ao) {
      this.aoT = new THREE.WebGLRenderTarget(Math.ceil(w / 2), Math.ceil(h / 2), { type: THREE.HalfFloatType, format: THREE.RGFormat, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    }
    for (let i = 0; i < this.opts.bloomLevels; i++) {
      const s = 2 << i;
      this.mips.push(new THREE.WebGLRenderTarget(Math.max(2, Math.ceil(w / s)), Math.max(2, Math.ceil(h / s)), lin));
      this.ups.push(new THREE.WebGLRenderTarget(Math.max(2, Math.ceil(w / s)), Math.max(2, Math.ceil(h / s)), lin));
    }
  }

  dispose() {
    if (!this.w) return;
    this.scene.depthTexture?.dispose();
    this.scene.dispose();
    if (this.comp !== this.scene) this.comp.dispose();
    this.atmos?.dispose();
    this.atmos = undefined;
    this.back?.dispose();
    this.back = undefined;
    this.over?.dispose();
    this.over = undefined;
    this.clear?.dispose();
    this.clear = undefined;
    this.aoT?.dispose();
    this.aoT = undefined;
    for (const t of this.hist) t.dispose();
    this.hist = [];
    for (const t of [...this.mips, ...this.ups]) t.dispose();
    this.mips = [];
    this.ups = [];
    this.w = this.h = 0;
  }

  /** Asks for the big programs. Each takes a second or more to build, but if nobody waits for them that happens on the side. */
  ask() {
    const t = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }), was = this.r.getRenderTarget();
    this.r.setRenderTarget(t); // what is drawn to the screen itself takes a different one
    for (const p of [this.one, this.ring, this.twin, this.pComp]) p.ask(this.r);
    this.r.setRenderTarget(was);
    this.r.getContext().flush();
    t.dispose();
  }
  /** Draws with each of them once, so that nothing is left to do during play. */
  prime() {
    if (this.atmos) for (const p of [this.one, this.ring, this.twin]) p.draw(this.r, this.atmos);
    if (this.hist.length >= 2) {
      this.pCopy ??= new Pass(COPY, { uTex: { value: null } });
      this.pCopy.u.uTex.value = this.hist[1].texture;
      this.pCopy.draw(this.r, this.hist[0]);
    }
  }
  /** Draws the storm, as set for the last picture. */
  get air() { return this.w && !this.opts.direct ? this.pAtmos : null; }
  /** What the effects scene is drawn into. */
  get front() { return this.over ?? this.comp; }

  /** Renders into `comp` in linear HDR, and from there into the steady picture if there is one. */
  render(scene: THREE.Scene, fx: THREE.Scene | null, cam: THREE.PerspectiveCamera) {
    const r = this.r, st = this.steady, P = cam.projectionMatrix.elements, p8 = P[8], p9 = P[9];
    r.autoClear = false;
    r.setRenderTarget(this.scene);
    r.clear(true, true, false);
    if (st) {
      st.next(this.w);
      P[8] += (2 * st.spot.x) / this.w;
      P[9] += (2 * st.spot.y) / this.h;
      cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    }
    // Never quite nothing, even when time stands still: nothing at all is for the mirrors and the shadows, where things need not say how they move.
    U.uStep.value.set(st ? Math.max(this.step, 1e-6) : 0, this.w, this.h);
    U.uTick.value = st ? this.frame % 8 : 0;
    // Finer textures for a finer picture, but only so far: reading them is slow.
    U.uLod.value = st ? 0.6 * Math.log2(this.w / st.w) - 0.05 : 0;
    r.render(scene, cam);
    U.uStep.value.x = 0;
    if (this.opts.direct) return;
    this.vpJ.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.invJ.copy(this.vpJ).invert();
    this.pAo.u.uInvProj.value.copy(cam.projectionMatrixInverse);
    if (st) {
      // Only the solid scene is drawn off to one side. The sky has its own way of filling in, and the effects are not gathered.
      P[8] = p8;
      P[9] = p9;
      cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    }
    const atmos = this.atmos!;
    this.inv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).invert();
    this.pos.setFromMatrixPosition(cam.matrixWorld);
    const a = this.pAtmos.u;
    a.uDepth.value = this.scene.depthTexture;
    a.uFrame.value = this.frame++;
    const care = this.care * (1 - 0.32 * U.uVeil.value); // behind heavy rain nobody can tell a fine lump of cloud from a coarse one
    a.uSkySteps.value = Math.round(this.opts.skySteps * care);
    a.uFunnelSteps.value = Math.round(this.opts.funnelSteps * care) + (U.uTwin.value.w > 0.02 ? 10 : 0); // a thin second funnel is easily missed with few
    // Eight spots spread evenly over a pixel, in turn.
    const J = this.frame % 8 + 1, van = (n: number, b: number) => { let f = 1, v = 0; for (; n; n = Math.floor(n / b)) v += (f /= b) * (n % b); return v - 0.5; };
    (a.uShift.value as THREE.Vector2).set(van(J, 2) / atmos.width, van(J, 3) / atmos.height);
    (a.uPx.value as THREE.Vector2).set(1 / atmos.width, 1 / atmos.height);
    this.pAtmos.draw(r, atmos);
    const hs = this.pHist.u;
    hs.uNew.value = atmos.texture;
    hs.uOld.value = this.hist[1].texture;
    hs.uDepth.value = this.scene.depthTexture;
    hs.uNear.value = cam.near;
    hs.uFar.value = cam.far;
    hs.uPrev.value.copy(this.vp);
    hs.uPx.value.set(1 / atmos.width, 1 / atmos.height);
    (hs.uShift.value as THREE.Vector2).copy(a.uShift.value as THREE.Vector2);
    this.pHist.draw(r, this.hist[0]);
    this.hist.reverse();
    const c = this.pComp.u;
    this.before.copy(this.vp);
    this.vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    Object.assign(this.pFinal.u.uFar, { value: cam.far });
    Object.assign(this.pFinal.u.uNear, { value: cam.near });
    c.uAoOn.value = this.opts.ao ? 1 : 0;
    c.uSsr.value = this.opts.ssr ? 1 : 0;
    if (this.opts.ao && this.aoT) {
      const o = this.pAo.u;
      o.uDepth.value = this.scene.depthTexture;
      o.uTurn.value = st ? (this.frame % 8) * 0.03125 : 0;
      o.uPx.value.set(1 / this.aoT.width, 1 / this.aoT.height);
      o.uScale.value = cam.projectionMatrix.elements[5] * 0.5;
      o.uN.value = this.opts.ao;
      this.pAo.draw(r, this.aoT);
      c.uAo.value = this.aoT.texture;
      c.uAoPx.value.copy(o.uPx.value);
    }
    c.uScene.value = this.scene.texture;
    c.uDepth.value = this.scene.depthTexture;
    c.uAtmos.value = this.hist[1].texture;
    c.uAtmosSize.value.set(this.hist[0].width, this.hist[0].height);
    c.uFar.value = cam.far;
    c.uNear.value = cam.near;
    if (st) (c.uSpot.value as THREE.Vector2).set(st.spot.x / this.w, st.spot.y / this.h);
    this.pComp.draw(r, this.comp);
    if (st) st.draw(r, this.comp, this.scene.depthTexture!, this.invJ, this.before, this.pos, cam.near, cam.far);
    const pic = st ? st.color : this.comp.texture;
    // The steady picture is big, and slow to read here and there. So it is read once into a small copy, and both the glass and the glow go by that.
    const small = !!st && this.mips.length > 0;
    if (small || (fx && this.wantBack)) {
      const w = Math.ceil(this.w / 3), h = Math.ceil(this.h / 3);
      this.pBack ??= new Pass(DOWN, { uTex: { value: null }, uPx: { value: new THREE.Vector2() }, uFirst: { value: 2 }, uFx: { value: null }, uFxOn: { value: 0 } });
      this.back ??= new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
      if (this.back.width !== w || this.back.height !== h) this.back.setSize(w, h);
      this.pBack.u.uTex.value = pic;
      this.pBack.u.uFirst.value = st ? 2 : 0;
      this.pBack.u.uPx.value.set(1 / this.w, 1 / this.h);
      this.pBack.draw(r, this.back);
      FX.uBack.value = this.back.texture;
    }
    if (fx) {
      if (st) {
        this.pClear ??= new Pass(CLEAR, { uTex: { value: null }, uPx: { value: new THREE.Vector2() } });
        this.pClear.u.uTex.value = st.depth;
        this.pClear.u.uPx.value.set(1 / st.w, 1 / st.h);
        this.pClear.draw(r, this.clear!);
      }
      FX.uDepthTex.value = st ? this.clear!.texture : this.scene.depthTexture;
      FX.uFlat.value = st ? 1 : 0;
      FX.uRes.value.set(this.w, this.h);
      r.setRenderTarget(this.front);
      if (this.over) r.clear(true, false, false);
      r.render(fx, cam);
    }
    if (this.mips.length) {
      for (let i = 0; i < this.mips.length; i++) {
        const u = this.pDown.u, src = i ? this.mips[i - 1] : null;
        u.uTex.value = src ? src.texture : small ? this.back!.texture : pic;
        u.uPx.value.set(1 / (src ? src.width : this.w), 1 / (src ? src.height : this.h));
        u.uFirst.value = i ? 0 : small ? 3 : 1;
        u.uFx.value = this.over?.texture ?? null;
        u.uFxOn.value = i === 0 && this.over && fx ? 1 : 0;
        this.pDown.draw(r, this.mips[i]);
      }
      for (let i = this.mips.length - 2; i >= 0; i--) {
        const from = i === this.mips.length - 2 ? this.mips[i + 1] : this.ups[i + 1];
        this.pUp.u.uTex.value = from.texture;
        this.pUp.u.uAdd.value = this.mips[i].texture;
        this.pUp.u.uPx.value.set(1 / from.width, 1 / from.height);
        this.pUp.draw(r, this.ups[i]);
      }
    }
  }

  /** Tone-maps `comp` into a rectangle of the canvas (CSS pixels, origin top-left) or a target. */
  present(look: Look, rect: { x: number; y: number; w: number; h: number } | null, target: THREE.WebGLRenderTarget | null = null) {
    const r = this.r;
    const u = this.pFinal.u;
    const st = this.steady;
    u.uTex.value = st ? st.color : this.comp.texture;
    u.uDepth.value = st ? st.depth : this.scene.depthTexture;
    u.uFlat.value = st ? 1 : 0;
    u.uFx.value = this.over?.texture ?? null;
    u.uFxOn.value = this.over ? 1 : 0;
    u.uSoft.value = this.back?.texture ?? u.uTex.value;
    u.uClear.value = this.clear?.texture ?? null;
    u.uBloom.value = this.ups[0]?.texture ?? this.comp.texture;
    u.uBloomAmt.value = this.ups.length > 1 ? look.bloom : 0;
    u.uTime2.value = U.uTime.value % 100;
    gradeBy(u, look);
    u.uNight.value = look.night;
    u.uAspect.value = this.w / this.h;
    u.uFxaa.value = this.opts.samples === 0 && !this.opts.direct && !st ? 1 : 0;
    r.setRenderTarget(target);
    if (rect) {
      // Asking the page for the canvas height here made the browser lay the whole page out again, twice a frame.
      const H = r.getSize(_sz).y;
      r.setViewport(rect.x, H - rect.y - rect.h, rect.w, rect.h);
      r.setScissor(rect.x, H - rect.y - rect.h, rect.w, rect.h);
      r.setScissorTest(true);
    }
    this.pFinal.draw(r, target);
    if (rect) {
      r.setScissorTest(false);
      const s = r.getSize(_sz);
      r.setViewport(0, 0, s.x, s.y);
    }
  }
}

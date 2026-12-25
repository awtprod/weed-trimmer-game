import { GLSL_SPOT } from '../render/guard';
import { GLSL_BODY } from './body.glsl';
import { GLSL_STORM } from './shared';

/** Horizon haze colour in a direction. Used both by the sky and by distance fog so they always match. */
export const GLSL_HAZE = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform float uSunOut;
uniform vec3 uHorizon;
uniform vec3 uZenith;
uniform vec3 uCloudDark;
uniform vec3 uCloudLight;
uniform float uFlash;
uniform vec3 uFlashDir;
uniform float uCover;
uniform float uStormR;
uniform float uFog;
uniform float uRain;
uniform float uVeil;
uniform vec2 uRainDir;
vec3 haze(vec3 rd){
  float up = clamp(rd.y, 0.0, 1.0);
  float s = max(0.0, dot(normalize(rd.xz + 1e-4), normalize(uSunDir.xz)));
  // The open side of the sky is brighter, but the cloud hides the sun: a wide pale band, never a glowing spot.
  vec3 c = uHorizon * (0.6 + (0.22 + 0.33 * uSunOut) * s * s);
  c = mix(c, uZenith, pow(up, 0.42));
  c += uSunCol * 0.35 * uSunOut * pow(max(0.0, dot(rd, uSunDir)), 24.0);
  float core = smoothstep(0.25, 0.95, dot(normalize(rd.xz + 1e-4), uRainDir)) * uRain;
  c = mix(c, uCloudDark * 1.7 + uHorizon * 0.13, core * 0.68);
  c += vec3(0.55, 0.62, 0.8) * uFlash * (0.05 + 0.22 * max(0.0, dot(rd, uFlashDir)));
  return c;
}
`;

export const ATMOS_FRAG = /* glsl */ `
precision highp float;
precision highp sampler3D;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uDepth;
uniform sampler3D uNoise3;
vec4 airN(vec3 p){ return textureLod(uNoise3, p, 0.0); }
uniform mat4 uInvViewProj;
uniform vec3 uCam;
uniform float uFrame;
uniform vec3 uDust;
uniform float uSkySteps;
uniform float uFunnelSteps;
uniform vec2 uShift; // where in its pixel this frame looks
uniform vec2 uPx;
uniform vec4 uGlow; // lightning inside the cloud: x z where, w how bright, y how wide
uniform vec4 uTwin; // second funnel: xy offset of its foot from the first one's, z radius, w strength
uniform sampler3D uStormN;
vec3 gDirt; // the dust, greyed by the cloud's shade
float gPix; // width of a pixel one metre away
vec3 gHue; vec3 gDark; // the cloud's dark shade with half its blue taken out, or a funnel in shadow looks violet beside a yellow sky
${GLSL_STORM}
${GLSL_HAZE}
${GLSL_SPOT}
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }

vec3 worldAt(vec2 uv, float d){
  vec4 p = uInvViewProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}

// The supercell, built from parts and marched as a distance field: a flat rain-free base stacked in spiral ledges, barrel sides curling up at
// its rim, a rotating wall cloud hanging from the middle with the funnel under it, and a tail cloud reaching out of the rain. Metres above ground.
uniform vec4 uCell; // x wall cloud radius, y height of the base, z radius of the base, w tail length
uniform vec4 uForm; // x smooth tower, y clear slot, z screw thread, w cloud over the rain
uniform vec4 uTower; // x foot radius, y extra radius 600 m up, z plate height, w plate lip
uniform vec4 uBands; // x feeder arm, y rain hook, z hail, w flanking towers
uniform float uCurve;
const float LEDGE = 185.0;
float smin(float a, float b, float k){ float h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }
vec2 turn(vec2 d, float a){ float c = cos(a), s = sin(a); return vec2(c * d.x - s * d.y, s * d.x + c * d.y); }

/** How far a spot belongs to the rainy half of the storm: al metres toward the rain, r metres out. */
float rainSide(float al, float r, float n){ return smoothstep(-0.12, 0.42, al / (r + 60.0) + (n - 0.5) * 0.55) * smoothstep(0.35, 0.95, r / uCell.z); }

float smax(float a, float b, float k){ return -smin(-a, -b, k); }
/**
 * The clear slot. Dry air coming down behind the storm wraps round the back of the wall cloud, counter-clockwise like everything else, and eats a
 * bright curved notch out of the base: wide at the rear, narrow at the tip. Distance to it, negative inside.
 */
float slot(vec2 d, float r, float n){
  if (uForm.y < 0.02) return 1e3;
  vec2 e = normalize(uRainDir);
  float a = atan(e.y * d.x - e.x * d.y, dot(d, e)); if (a < -0.6) a += 6.2831853; // turned from the rain, counter-clockwise seen from above
  float u = (a - 1.15) / 3.0, w = clamp(u, 0.0, 1.0), rs = mix(uCell.z * 1.02, uCell.x * 1.12 + 105.0, pow(w, 0.55));
  float hw = mix(330.0, 62.0, pow(w, 0.7)) * (0.35 + 0.65 * uForm.y) * smoothstep(1.18, 0.86, u) * smoothstep(-0.28, 0.06, u) - 40.0 * (1.0 - uForm.y);
  return (abs(r - rs) - hw + (n - 0.5) * 150.0) * 0.75;
}
/** Radius of the smooth tower at a height, before its plates. */
float towerR(float yy, float n){
  float h = clamp(yy / 600.0, 0.0, 2.8);
  return uTower.x + uTower.y * (pow(min(h, 1.0), uCurve) - 0.12 * smoothstep(1.0, 1.7, h) * step(uCurve, 0.9)) + 420.0 * smoothstep(1.7, 2.8, h) + (n - 0.5) * 60.0;
}
/**
 * The smooth kind of updraft: round plates stacked up, each wider than the one under it, or one plate wound up it like a screw.
 * s is its distance; lip is above zero on a plate's rounded rim and below it on the flat underside.
 */
float tower(vec2 d, float yy, vec2 q, float n, out float lip){
  float nb = airN(vec3(q * 0.0011 + 0.37, yy * 0.0016)).r, wl = uTower.w * mix(0.12, 1.35, smoothstep(0.36, 0.66, nb)); // ledges come and go round the tower, none runs unbroken
  d -= turn(normalize(uRainDir), -1.37) * max(yy, 0.0) * 0.34; // leaning downwind, away from you
  float r = length(d), L = uTower.z, ph = floor(uForm.z + 0.5) * atan(q.y, q.x) * 0.15915494 + 0.35 + (n - 0.5) * min(1.5, 90.0 / L) + 0.22 * sin(yy / L * 1.3 + 1.0); // whole turns only, or it shows a seam
  float lev = yy / L + ph, i = floor(lev), f = lev - i, own = (fract(sin(i * 12.99) * 437.5) - 0.5) * (1.0 - min(1.0, uForm.z * 1.5));
  float own1 = (fract(sin((i + 1.0) * 12.99) * 437.5) - 0.5) * (1.0 - min(1.0, uForm.z * 1.5)), b = sqrt(max(0.0, 1.0 - pow(abs(2.0 * f - 1.0), 3.0))) - 1.0;
  float y0 = mix(yy, (i + 0.5 - ph) * L, 0.9), R0 = towerR(y0, n) + wl * (0.6 * b + own), R1 = towerR(y0 + L * 0.9, n) + wl * (own1 - 0.35);
  // Either this plate's rim, or the bottom of the next one sticking out over it.
  float rim = r - R0, under = max(r - R1, (1.0 - f) * L), s = min(rim, under);
  lip = (rim < under ? 0.55 + 0.5 * b + 0.35 * (f - 0.4) : -0.62) * min(1.0, wl / uTower.w);
  float ring = 7.0 * sin(r * 0.06 + atan(q.y, q.x)) + (n - 0.5) * 30.0;
  float bot = -yy + ring + 0.04 * r; if (bot > s) lip = -0.35 + 0.02 * ring;
  return smax(s * 0.88, bot, 0.3 * L);
}

${GLSL_BODY}
// The rest of the storm: the cloud over the rain, joined to the rotating base and reaching out for miles. Too big to march, so its underside is
// found as a bumpy ceiling: guess the height, see how low the cloud hangs there, guess again.
float ceil1(vec2 q, vec2 d, out float n, out float b){
  n = airN(vec3(q * 0.00036, 0.27 + uTime * 0.002)).r; b = airN(vec3(q * 0.0013, 0.61 - uTime * 0.006)).r;
  return uCell.y + max(0.0, length(d) - uCell.x * 0.8) * 0.05 + (n - 0.5) * 230.0 + (b - 0.52) * 120.0;
}
vec4 deck(vec3 ro, vec3 rd, out float tD){
  tD = 1e9; if (rd.y < 0.012) return vec4(0.0);
  vec2 c = uTPos.xz + uTTop, e = normalize(uRainDir), w = vec2(uTime * 7.0, uTime * 3.0), q, d; float n, b, y0 = ro.y - uTPos.y, B = uCell.y + 60.0, t = 0.0;
  for (int i = 0; i < 3; i++){ t = max(0.0, B - y0) / rd.y; q = ro.xz + rd.xz * t; d = q - c; B = mix(B, ceil1(q + w, d, n, b), 0.8); }
  t = max(0.0, B - y0) / rd.y; q = ro.xz + rd.xz * t; d = q - c; float r = length(d), al = dot(d, e);
  float cov = uForm.w * rainSide(al, r, n) * (1.0 - smoothstep(4300.0, 6800.0, r + (n - 0.5) * 2600.0)); if (cov < 0.01) return vec4(0.0);
  tD = t; q += w; vec2 l = -normalize(uSunDir.xz) * 90.0; float n2, b2, lod = log2(max(1.0, t * gPix * 0.0052 * 128.0));
  // Rounded undersides: each lump is bright on the side facing the open sky and dark in the folds between.
  float h1 = textureLod(uStormN, vec3(q * 0.00088, 0.3 - uTime * 0.006), lod - 2.5).b, h2 = textureLod(uStormN, vec3(q * 0.0027 + 0.4, 0.7 - uTime * 0.014), lod - 0.95).b, h3 = textureLod(uStormN, vec3((q - l * 1.1) * 0.00088, 0.3 - uTime * 0.006), lod - 2.5).b;
  float h4 = textureLod(uStormN, vec3(q * 0.0081 + 0.2, 0.2 - uTime * 0.03), lod + 0.7).b, h5 = textureLod(uStormN, vec3(q * 0.0235 + 0.7, 0.9 - uTime * 0.05), lod + 2.2).b;
  float s = (ceil1(q + l, d + l, n2, b2) - B) / 90.0, soft = exp(-t * 0.00022), lit = clamp(0.36 + ((h4 - 0.5) * 0.42 + (h5 - 0.5) * 0.30) * (0.35 + 0.65 * soft) + s * 0.30 * soft + (h1 - h3) * 1.15 + (h2 - 0.5) * 0.34 * soft + (b - 0.5) * 0.45, 0.0, 1.0);
  float far = smoothstep(uCell.z, uCell.z * 4.5, r);
  vec3 col = mix(uCloudDark * 0.62, uCloudLight * 0.8, lit * (0.42 + 0.3 * far)); col *= 0.8 + 0.4 * smoothstep(0.3, 0.7, h1);
  // Blackest over the heart of the rain.
  col *= 1.0 - 0.34 * smoothstep(0.2, 0.9, al / (r + 1.0)) * smoothstep(uCell.z * 0.7, uCell.z * 1.8, r) * (1.0 - 0.6 * far);
  if (uFlash > 0.001) col += vec3(0.7, 0.78, 1.05) * uFlash * 0.22 * (0.3 + lit) * exp(-pow(length(q - w - (ro.xz + uFlashDir.xz * 1300.0)) / 1500.0, 2.0));
  if (uGlow.w > 0.001){ vec2 g = (q - w - uGlow.xz) / (uGlow.y * 1.5); col += vec3(0.72, 0.76, 1.15) * uGlow.w * exp(-dot(g, g)) * (0.2 + 0.8 * lit); }
  return vec4(mix(col, haze(vec3(rd.x, 0.04, rd.z)), 1.0 - exp(-pow(t * 0.00023, 1.45))), smoothstep(0.0, 0.55, cov));
}
/** The rain core: a leaning column of rain under that deck, a mile and a half wide. xyz its colour, w how much it hides. */
vec4 rainCore(vec3 ro, vec3 rd, float tD){
  vec2 e = normalize(uRainDir), c = uTPos.xz + uTTop + e * (uCell.z * 1.5 + 560.0), o = ro.xz - c; float R = uCell.z * 0.95 + 480.0;
  float a = dot(rd.xz, rd.xz), b = dot(o, rd.xz), q = b * b - a * (dot(o, o) - R * R); if (q < 0.0) return vec4(0.0);
  q = sqrt(q); float t0 = max(0.0, (-b - q) / a), t1 = min((-b + q) / a, tD); if (rd.y > 0.0) t1 = min(t1, (1600.0 + uTPos.y - ro.y) / rd.y); if (t1 <= t0) return vec4(0.0);
  float tau = 0.0, st = 0.0, ice = 0.0; vec2 hc = c - e * R * 0.5;
  for (int i = 0; i < 4; i++){
    float t = mix(t0, t1, (float(i) + 0.5) * 0.25); vec3 p = ro + rd * t; float y = p.y - uTPos.y; vec2 g = p.xz + vec2(0.24, -0.1) * y; // it slants with the wind as it falls
    float r = length(p.xz - c) / R, m = airN(vec3(g * 0.00085 + uTime * 0.003, 0.4)).r, f = textureLod(uStormN, vec3(g * 0.0072, y * 0.0009 + uTime * 0.085), max(0.0, log2(t * gPix * 0.0072 * 128.0))).r;
    float dn = smoothstep(1.0, 0.35, r + (m - 0.5) * 0.9) * (0.22 + 1.9 * smoothstep(0.38, 0.62, m)) * (0.4 + 1.2 * f) * smoothstep(1600.0, 800.0, y);
    tau += dn * exp(-t * 0.00006); st += f * exp(-float(i) * 0.6);
    ice += smoothstep(0.5, 0.1, length(p.xz - hc) / R + (m - 0.5) * 0.5) * (0.4 + 1.2 * f);
  }
  float A = 1.0 - exp(-tau * (t1 - t0) * 0.25 * 0.00165 * uRain); st *= 0.42;
  vec3 col = uCloudDark * 0.95 + uCloudLight * 0.13 + uHorizon * 0.05; col *= 0.45 + 0.95 * st;
  // Hail falls close to the updraft and shows up as a pale shaft in the dark.
  col += (uCloudLight * 0.34 + uHorizon * 0.10) * min(1.0, ice * 0.4) * uBands.z;
  // Paler near the ground, where light comes in under the cloud and the splash hangs.
  col = mix(col, uCloudLight * 0.42 + uHorizon * 0.16, 0.5 * smoothstep(0.13, 0.0, rd.y));
  if (uFlash > 0.001) col += vec3(0.6, 0.68, 0.95) * uFlash * 0.12;
  return vec4(mix(col, haze(vec3(rd.x, 0.03, rd.z)), 1.0 - exp(-t0 * 0.00017)), A);
}

/** The flanking line: younger towers in a row behind the storm, each shorter than the last, standing in the light. */
vec4 flank(vec3 ro, vec3 rd){
  if (uBands.w < 0.02 || rd.y < 0.01) return vec4(0.0);
  vec2 e = normalize(uRainDir), eb = turn(e, -2.75), w = uTPos.xz + uTTop + turn(e, -1.45) * 1900.0 + eb * uCell.z * 0.5 - ro.xz; float k = rd.x * eb.y - eb.x * rd.z; if (abs(k) < 1e-4) return vec4(0.0);
  float t = (w.x * eb.y - eb.x * w.y) / k, u = (rd.z * w.x - rd.x * w.y) / k; if (t < 300.0 || t > 9000.0 || u < 0.0 || u > 3900.0) return vec4(0.0);
  float y = ro.y + rd.y * t - uTPos.y, i = floor(u / 650.0), f = -9.0, side = sign(dot(uSunDir.xz, eb)); vec2 nb = vec2(0.0);
  // Each tower is a few rounded heads, one on another, run together with its neighbours.
  for (float k = -1.0; k <= 1.0; k++){
    float j = i + k; if (j < 0.0) continue; float hs = fract(sin(j * 7.31 + 2.0) * 43.7), hq = fract(sin(j * 3.17 + 5.0) * 91.3), H = mix(1500.0, 330.0, min(1.0, (j + 0.5) / 6.0)) * (0.75 + 0.5 * hs), cx = (j + 0.5 + (hq - 0.5) * 0.5) * 650.0;
    for (float m = 0.0; m < 3.0; m++){
      float w = mix(430.0, 210.0, m * 0.5) * (0.8 + 0.4 * hq) * mix(1.0, 0.7, min(1.0, j / 5.0)); vec2 e = vec2(u - cx - (hs - 0.5) * 260.0 * m, y - uCell.y - H * (0.16 + 0.32 * m)) / vec2(w * 1.35, max(w, H * 0.34));
      float g = 1.0 - dot(e, e), q = clamp(0.5 + (g - f) * 1.4, 0.0, 1.0); f = mix(f, g, q) + 0.18 * q * (1.0 - q); nb = mix(nb, e, q);
    }
  }
  if (f < -1.1) return vec4(0.0);
  float lod = log2(max(1.0, t * gPix * 0.0011 * 128.0)); vec3 q = vec3(u * 0.00105, y * 0.00115 - uTime * 0.003, 0.37), o = vec3(0.028 * side, 0.036, 0.0);
  float b1 = textureLod(uStormN, q, lod).b, b2 = textureLod(uStormN, q * 2.7 + 0.2, lod + 1.0).b, b3 = textureLod(uStormN, q * 7.3 + 0.6, lod + 2.2).b, bx = textureLod(uStormN, q + o, lod).b, by = textureLod(uStormN, (q + o * 0.45) * 2.7 + 0.2, lod + 1.0).b;
  f += (b1 - 0.5) * 1.0 + (b2 - 0.5) * 0.55 + (b3 - 0.5) * 0.26;
  float top = uCell.y + 1300.0, a = smoothstep(0.0, 0.2, f) * smoothstep(uCell.y - 60.0, uCell.y + 170.0, y + (b2 - 0.5) * 160.0) * smoothstep(3900.0, 3000.0, u) * smoothstep(0.0, 520.0, u + (b1 - 0.5) * 420.0);
  float lit = clamp(0.30 + 0.30 * side * nb.x + 0.22 * nb.y + (b1 - bx) * 0.95 + (b2 - by) * 0.55 + (b3 - 0.5) * 0.2 + 0.28 * smoothstep(uCell.y, top, y), 0.0, 1.0);
  vec3 col = mix(uCloudDark * 0.9 + uZenith * 0.12, uCloudLight * 0.85 + uHorizon * 0.22, lit);
  return vec4(mix(col, haze(vec3(rd.x, 0.05, rd.z)), 1.0 - exp(-t * 0.00021)), a * uBands.w * smoothstep(700.0, 2200.0, t)); // standing right under one it would be a flat sheet with a hard edge
}
/** Where a ray meets the clear slot at the height of the base, 0..1. */
float slotAt(vec3 ro, vec3 rd){
  if (rd.y < 0.02 || uForm.y < 0.02) return 0.0; float t = (uCell.y + 130.0 + uTPos.y - ro.y) / rd.y; vec2 d = ro.xz + rd.xz * t - uTPos.xz - uTTop; float r = length(d);
  return r > uCell.z * 2.2 ? 0.0 : smoothstep(30.0, -70.0, slot(d, r, airN(vec3(turn(d, uTime * 0.058) * 0.00071, 0.6)).r));
}

/** Where the tower goes into the anvil: its middle, leaning downwind like the smooth ones do, and its radius there. */
vec3 crown(){ return vec3(uTPos.xz + uTTop + turn(normalize(uRainDir), -1.37) * 370.0 * uForm.x, mix(uCell.z * 0.92, uTower.x + uTower.y * 0.9 + 60.0, uForm.x)); }
const float TOP = 2300.0, SPREAD = 620.0;
/**
 * How far off the anvil is along a ray. It is a flat ceiling a mile and a half up that comes down round the tower like the mouth of a trumpet, so from
 * miles away the two are one cloud. bell is how much of what is met there is still tower, 0..1.
 */
float anvilAt(vec3 ro, vec3 rd, out float bell){
  bell = 0.0; if (rd.y < 0.03) return 1e9;
  vec3 k = crown(); vec2 o = ro.xz - k.xy; float y0 = ro.y - uTPos.y, dip = 860.0 * (1.0 - uEye), a = (TOP - dip - y0) / rd.y, b = (TOP - y0) / rd.y, m = clamp(-dot(o, rd.xz) / dot(rd.xz, rd.xz), a, b);
  if (dip < 1.0 || length(o + rd.xz * m) > k.z + SPREAD * 4.0) return b;
  float was = a; m = b;
  for (int i = 0; i < 11; i++){
    float t = i < 8 ? mix(a, b, float(i + 1) * 0.125) : 0.5 * (was + m); if (i < 8 && m < b) continue;
    vec2 d = o + rd.xz * t; float r = length(d) + 130.0 * sin(d.x * 0.0023 + 1.3) * sin(d.y * 0.0019 + 0.7), g = exp(-max(0.0, r - k.z) / SPREAD);
    if (y0 + rd.y * t > TOP - dip * g) { m = t; bell = g; } else if (i >= 8 || m == b) was = t;
  }
  return m;
}
// The anvil itself: smooth streaks near the storm, hanging mammatus pouches further out, open sky past its edge.
vec4 anvil(vec3 ro, vec3 rd, float t, float bell){
  if (rd.y < 0.03) return vec4(0.0);
  vec2 q = ro.xz + rd.xz * t, c = uTPos.xz + uTTop, d = q - c; float r = length(d);
  vec2 g = q + vec2(uTime * 38.0, uTime * 13.0);
  float n = airN(vec3(g * 0.00013, 0.35)).r, cov = 1.0 - smoothstep(uStormR * 0.75, uStormR * 1.2, r + (n - 0.5) * 2600.0);
  if (cov < 0.01) return vec4(0.0);
  vec2 sh = normalize(uSunDir.xz);
  float a0 = airN(vec3(g * 0.00055, 0.8)).r, m0 = airN(vec3(g * 0.00042, 0.11)).g, m1 = airN(vec3((g + sh * 150.0) * 0.00042, 0.11)).g;
  float a1 = airN(vec3(turn(g, 0.5) * vec2(0.0002, 0.0011), 0.5)).r, pouch = smoothstep(0.47, 0.66, n + 0.02), lit = clamp(0.5 + (m1 - m0) * 1.25 * pouch + (a0 - 0.5) * 0.55 + (a1 - 0.5) * 0.7, 0.0, 1.0);
  vec3 col = mix(uCloudDark * 1.2 + uCloudLight * 0.2, uCloudLight * 0.92, lit) + uHorizon * 0.12 * lit * smoothstep(0.2, 1.0, r / uStormR);
  col *= 1.0 - 0.16 * pouch * (1.0 - m0);
  col += vec3(0.7, 0.78, 1.05) * uFlash * 0.25 * (0.3 + max(0.0, dot(rd, uFlashDir)));
  float hz = 1.0 - exp(-pow(t * 0.00012, 1.7)); vec3 hc = haze(rd);
  if (bell > 0.01){
    // On the trumpet it is lit as the tower is, from the side, and as far off in the haze.
    vec3 k = crown(); vec2 o = q - k.xy, sunH = sh; float w = smoothstep(0.02, 0.75, bell), b1 = textureLod(uStormN, vec3(q * 0.0009, 0.4 + uTime * 0.002), 0.0).b - 0.5, b2 = textureLod(uStormN, vec3((q + sh * 60.0) * 0.0009, 0.4 + uTime * 0.002), 0.0).b - 0.5;
    vec3 n1 = normalize(vec3(o.x, -length(o) * SPREAD / (860.0 * bell), o.y)); gEdge = 0.85; gLip = clamp((b1 - b2) * 5.0, -0.8, 0.8);
    col = mix(col, stormLight(n1, 0.82 + 0.35 * b1, 0.85, 0.0, sunH), w); hz = mix(hz, 1.0 - exp(-pow(t * 0.00026, 1.5)), w); hc = mix(hc, haze(vec3(rd.x, 0.015, rd.z)), w);
  }
  return vec4(mix(col, hc, hz), cov);
}
/**
 * What stands over the rain, between that deck and the anvil. Under it only the deck shows; from miles away it is a great soft bank of cloud beside the
 * tower. Too wide to march, so it is as thick as the ray's way through it.
 */
vec4 shoulder(vec3 ro, vec3 rd, float tA){
  if (uForm.w < 0.02 || rd.y < 0.012) return vec4(0.0);
  vec2 e = normalize(uRainDir), f = vec2(-e.y, e.x), size = vec2(uCell.z * 0.9 + 1500.0, uCell.z * 0.8 + 700.0), o = ro.xz - uTPos.xz - uTTop - e * (uCell.z * 0.8 + 900.0);
  vec2 p0 = vec2(dot(o, e), dot(o, f)) / size, v = vec2(dot(rd.xz, e), dot(rd.xz, f)) / size; float a = dot(v, v), b = dot(p0, v), q = b * b - a * (dot(p0, p0) - 1.0); if (q < 0.0) return vec4(0.0);
  q = sqrt(q); float y0 = ro.y - uTPos.y, t0 = max((-b - q) / a, (uCell.y + 40.0 - y0) / rd.y), t1 = min((-b + q) / a, tA), near = smoothstep(1300.0, 2700.0, t0); if (t1 <= t0 || near <= 0.0) return vec4(0.0);
  vec3 p = ro + rd * t0; float y = (p.y - uTPos.y - uCell.y) / (TOP - uCell.y), n = airN(vec3(p.xz * 0.00042, p.y * 0.0005 + uTime * 0.002)).r, m = textureLod(uStormN, vec3(p.xz * 0.0008, p.y * 0.001 - uTime * 0.003), log2(max(1.0, t0 * gPix * 0.0008 * 128.0))).b;
  float al = (1.0 - exp(-(t1 - t0) * 0.0021 * uForm.w * (0.35 + 1.3 * n))) * near * smoothstep(0.0, 0.10, y + (n - 0.5) * 0.12);
  vec2 g = normalize(vec2(dot(p.xz - ro.xz + o, e), dot(p.xz - ro.xz + o, f)) / size); float side = dot(e * g.x + f * g.y, normalize(uSunDir.xz));
  vec3 col = mix(uCloudDark * 0.8, uCloudLight * 0.8 + uHorizon * 0.12, clamp(0.26 + 0.26 * y + 0.20 * side + (m - 0.5) * 0.9 + (n - 0.5) * 0.35, 0.0, 1.0));
  if (uFlash > 0.001) col += vec3(0.7, 0.78, 1.05) * uFlash * 0.2 * max(0.0, dot(rd, uFlashDir));
  return vec4(mix(col, haze(vec3(rd.x, 0.03, rd.z)), 1.0 - exp(-pow(t0 * 0.00023, 1.45))), al);
}

float lodAt(float t, float f){ return max(0.0, log2(t * gPix * f * 128.0)); }
vec2 unwind(vec2 d, float a){ float c = cos(a), s = sin(a); return vec2(c * d.x - s * d.y, s * d.x + c * d.y); }
/** Dust thrown up around the foot: x how thick, y how lit. */
vec2 skirt(float h, vec2 d, float r, float baseLod, vec3 l, vec2 sunH){
  float dr = uTShape.z * (0.72 + 0.55 * smoothstep(0.0, 1.0, h / uTShape.w));
  if (r > dr * 1.9 || h > uTShape.w * 1.5) return vec2(0.0);
  float a1 = uTRot.x * 0.42 + h * 0.012;
  float c1 = cos(a1), s1 = sin(a1);
  vec2 d1 = vec2(c1 * d.x - s1 * d.y, s1 * d.x + c1 * d.y);
  vec3 a = vec3(d1 * 0.0085, h * 0.0062 - uTime * 0.10);
  vec3 b = vec3(unwind(d, uTRot.x * 0.66 + h * 0.018) * 0.03, h * 0.019 - uTime * 0.21);
  float lod1 = max(0.0, baseLod - 6.878321), lod2 = max(0.0, baseLod - 5.058894);
  float n = textureLod(uStormN, a, lod1).r - 0.5, m = textureLod(uStormN, b, lod2).b - 0.5, low = smoothstep(30.0, 0.0, h);
  // Puffs and gravel boiling through the big billows, near enough to see.
  if (lod2 < 1.5) m += (1.0 - lod2 / 1.5) * 0.62 * (textureLod(uStormN, vec3(unwind(d, uTRot.x * 0.8 + h * 0.02) * 0.095, h * 0.06 - uTime * 0.42), lod2 + 1.66).b - 0.5);
  // It runs in along spiral arms and goes up in sheets.
  float arm = sin(atan(d.y, d.x) * 2.0 - log(r + 8.0) * 4.2 + uTRot.x * 0.9);
  float e = r / dr - 0.18 * low - (1.35 * n + 0.75 * m) * (1.0 - 0.45 * low) - 0.2 * arm * (1.0 - smoothstep(0.0, 0.7, h / uTShape.w));
  if (uTRot.w > 0.01 && h < 60.0){ float g = 0.0; for (int i = 0; i < 6; i++){ vec4 q = uSub[i]; if (q.w < 0.02) continue; vec2 v = d - q.xy; g = max(g, q.w * exp(-dot(v, v) / (q.z * q.z * (0.5 + h * 0.02)))); } e -= 0.55 * g * smoothstep(60.0, 15.0, h); }
  float up = h / uTShape.w - 1.1 * n - 0.5 * m;
  float den = (1.0 - smoothstep(0.45, 0.95, e)) * (1.0 - smoothstep(0.35, 1.0, up));
  if (den < 0.02) return vec2(0.0);
  vec2 lx = l.xz * 13.0;
  vec2 lq = vec2(c1 * lx.x - s1 * lx.y, s1 * lx.x + c1 * lx.y) * 0.0085;
  float n2 = textureLod(uStormN, a + vec3(lq, l.y * 13.0 * 0.0062), lod1).r - 0.5;
  return vec2(den, clamp(0.42 + (n - n2) * 3.2 + m * 0.9 + 0.25 * dot(d / r, sunH), 0.0, 1.0));
}

/**
 * Everything the storm is made of, front to back along one ray: cloud, funnels, and the dust at their feet. rgb its light, a what still shows through.
 * quick is how much of what was seen is funnel or dust, which moves too fast to average over many frames.
 */
vec4 storm(vec3 ro, vec3 rd, float maxT, bool sky, float j, float tA, inout vec4 lid, float tD, out float quick){
  quick = 0.0; if (uTR.w < 0.01 && !sky) return vec4(0.0, 0.0, 0.0, 1.0);
  float H = uTR.z, a = dot(rd.xz, rd.xz), t0 = 1e9, t1 = -1.0, tc = 1e9, Rc = 1.0; vec2 c = uTPos.xz + uTTop;
  // Where the ray is anywhere near a funnel or its dust,
  { vec2 o = ro.xz - uTPos.xz - uTTop * 0.5; float R = max(max(uTR.y * 1.5, uTShape.z * 1.6) + uTShape.x + (uTwin.w > 0.01 ? length(uTwin.xy) : 0.0), uTR.x * 1.9 + 70.0) + length(uTTop) * 0.5, b = dot(o, rd.xz), q = b * b - a * (dot(o, o) - R * R);
    if (q > 0.0 && uTR.w > 0.01){ q = sqrt(q); float u0 = max(0.0, (-b - q) / a), u1 = min(maxT, (-b + q) / a); if (rd.y > 0.0) u1 = min(u1, (uTPos.y + H - ro.y) / rd.y); if (u1 > u0){ t0 = u0; t1 = u1; } } }
  // and where it is among the clouds.
  if (sky && rd.y > 0.006){
    vec2 o = ro.xz - c; float R = max(uCell.z * mix(1.45, 1.0, uForm.x), max(uCell.x + uCell.w + 60.0, max(uBands.x > 0.02 ? uCell.x * 0.5 + 1560.0 : 0.0, uForm.x > 0.01 ? uTower.x + uTower.y + 620.0 : 0.0))), b = dot(o, rd.xz), q = b * b - a * (dot(o, o) - R * R);
    if (q > 0.0){ q = sqrt(q); float u0 = max(max(0.0, (uTPos.y + H - 175.0 - ro.y) / rd.y), (-b - q) / a), u1 = min((uTPos.y + mix(1750.0, 2150.0, uForm.x) - ro.y) / rd.y, (-b + q) / a); u1 = min(u1, tA); if (u1 > u0){ tc = u0; t0 = min(t0, u0); t1 = max(t1, u1); Rc = R; } }
  }
  if (t1 <= t0) return vec4(0.0, 0.0, 0.0, 1.0);
  float T = 1.0, t = t0, n = uSkySteps + uFunnelSteps, q = 68.0 / n; vec3 L = vec3(0.0), hz = haze(vec3(rd.x, 0.015, rd.z)), l1 = normalize(vec3(uSunDir.x, 0.3, uSunDir.z)), G = vec3(0.0, 1.0, 0.0), at = vec3(1e9);
  vec2 sunH = normalize(uSunDir.xz), flashH = normalize(uFlashDir.xz + 1e-5); bool first = true; float ao = 1.0, sun = 1.0;
  // How far a ray may go on the level distance to a funnel alone: it leans, snakes and flares, so a climbing ray meets it sooner.
  float sure = 0.85 / (1.0 + abs(rd.y) * (length(uTTop) * 1.25 + uTShape.x * 4.0 + uTR.y * 1.6) / H);
  for (float i = 0.0; i < n; i++){
    if (t > tD && lid.a > 0.0){ L += T * lid.a * lid.rgb; T *= 1.0 - lid.a; lid.a = 0.0; } // the deck hangs in front of the rest
    if (t > t1 || T < 0.015) break;
    vec3 p = ro + rd * t; float h = p.y - uTPos.y, D = body(p, max(rd.y, 0.0)), wf = gFun, safe = gSafe, edge = gEdge, lip = gLip, R = gRf, vor = gVor, wall = gWall;
    float mn = mix(2.6 + t * 0.0075, 0.7 + t * 0.0035 + R * 0.02 * (1.0 - vor), wf) * q * (1.0 + 1.5 * i / n);
    float reach = mix(46.0 * (1.0 - 0.6 * uForm.x), R * 0.22 + 4.0, wf); // how far lumps may stand out from the smooth shape
    vec2 od = p.xz - uTPos.xz - uTTop * leanOf(clamp(h / H, 0.0, 1.0)); float dist = length(od) + 0.001, gapD = uTR.w > 0.01 ? max(dist - uTShape.z * 1.75, (h - uTShape.w * 1.4) * 0.7) : 1e4;
    if (min(D - reach, gapD) > mn){
      float go = h < H - 175.0 ? (D - reach) * sure : min(D - reach, max(safe - reach * 1.2, (D - reach) * 0.42)); if (h < H - 175.0 && tc < 1e8 && t < tc) go = min(go, max(tc - t, mn));
      t += max(mn, min(go, gapD * 0.7)) * (first ? 0.7 + 0.4 * j : 1.0); first = false; continue;
    }
    first = false;
    float s = 1e3, stp = max(mn, min(D - reach, 40.0) * 0.6), den = 0.0; vec3 g = vec3(0.0);
    if (D < reach){
      s = skin(p, t, D, g);
      float w = mix(5.0 + t * 0.005 + 16.0 * edge * (1.0 - uForm.x), 1.6 + R * 0.10, wf) + t * gPix * 1.5;
      den = smoothstep(w * 0.5, -w, s) * mix(0.13, 0.62 / (1.0 + R * 0.026), wf);
      // Funnels that have not fully condensed fade out in rags above the ground. Toward the edge of what is drawn, cloud thins into the deck.
      if (wf > 0.5 && uTRot.z < 0.98) den *= mix(max(vor, smoothstep(-0.02, 0.22, h / H - (1.0 - uTRot.z) * 0.62 + (D - s) / (R + 10.0) * 0.25)), 1.0, smoothstep(0.6, 0.9, h / H));
      den *= mix(smoothstep(1.0, 0.72, length(p.xz - c) / Rc), 1.0, wf) * mix(1.0, uTR.w, wf);
      // From inside, the wall is a thick bank of cloud rather than a skin.
      if (uEye > 0.01){ den *= mix(1.0, 0.30, uEye); }
      stp = s > 0.0 ? clamp(s * 0.55, mn, max(mn, 30.0)) : mn * (0.8 + 0.4 * j);
    }
    vec2 db = gapD < mn * 2.0 ? skirt(h, od, dist, log2(max(t * gPix * 128.0, 1e-6)), l1, sunH) : vec2(0.0); float dD = db.x * 0.032 * uTR.w * (uEye > 0.01 ? mix(1.0, 0.8 * smoothstep(0.5, 0.95, dist / max(R, 24.0)), uEye) : 1.0); if (db.x > 0.0) stp = min(stp, max(mn, uTShape.z * 0.19 * q));
    // Close to the lens the air stays clear enough to see the truck, or being inside it is just a brown screen.
    { float near = smoothstep(9.0, 70.0, t); near *= near; den *= near; dD *= near; }
    float sum = den + dD;
    if (sum > 0.0003){
      vec3 col = vec3(0.0);
      if (den > 0.0003){
        // The smooth shape's slope, how shut in the spot is, and whether something stands between it and the light. Once does for a stretch of cloud.
        if (distance(p, at) > 40.0 + t * 0.05){
          at = p; float e = mix(9.0, 3.0 + R * 0.05, wf); vec3 b = vec3(0.0), m = vec3(0.0);
          // One loop rather than five calls: the shape is long, and every call written out is a copy of it in the program.
          for (int k = 0; k < 5; k++){
            if (k == 3){ G = (b - D) / e; m = normalize(G + 1e-5); }
            float v = body(p + (k == 0 ? vec3(e, 0, 0) : k == 1 ? vec3(0, e, 0) : k == 2 ? vec3(0, 0, e) : k == 3 ? m * 62.0 : vec3(sunH.x, 0.05, sunH.y) * 130.0), 0.0);
            if (k == 0) b.x = v; else if (k == 1) b.y = v; else if (k == 2) b.z = v; else if (k == 3) ao = clamp(0.30 + 0.72 * (v - D) / 62.0, 0.0, 1.0); else sun = 0.25 + 0.75 * smoothstep(-20.0, 75.0, v - max(D, 0.0) * 0.5);
          }
        }
        gEdge = edge; gLip = lip; vec3 m = normalize(G + g + 1e-5); col = stormLight(m, mix(mix(ao, max(ao, 0.75), vor), 0.45 + 0.5 * clamp(h / (H + 200.0), 0.0, 1.0), uEye), mix(sun * (1.0 - 0.72 * wall), 0.7, max(vor, uEye)), clamp((s - D) * -mix(0.008, 0.16 / (4.0 + R * 0.12), wf), -0.4, 0.5), sunH);
        if (uEye > 0.01) col *= mix(1.0, clamp(1.0 - (s - D) * 0.045, 0.45, 1.9) * (1.0 + 0.7 * smoothstep(H * 0.7, H + 100.0, h)), uEye);
        // Dust is drawn up into the lowest part of a funnel and stains it.
        col = mix(col, gDirt * (0.35 + 0.65 * clamp(0.5 + 0.5 * dot(m.xz, sunH), 0.0, 1.0)), wf * 0.55 * smoothstep(uTShape.w * 1.5, 0.0, h));
        if (uFlash > 0.001) col += vec3(0.72, 0.79, 1.08) * uFlash * mix(exp(-pow(length(p.xz - (ro.xz + uFlashDir.xz * 1300.0)) / 900.0, 2.0)) * (0.12 + 0.5 * max(0.0, dot(m.xz, flashH) * 0.5 + 0.5)), 0.05 + 0.10 * max(0.0, dot(m.xz, flashH)), wf);
        if (uGlow.w > 0.001){
          // Lightning inside shines through the high, thin parts. The low, thick middle stays dark.
          vec2 e = (p.xz - uGlow.xz) / uGlow.y; float low = 1.0 - smoothstep(-60.0, 420.0, h - uCell.y); col += vec3(0.62, 0.68, 1.0) * uGlow.w * exp(-dot(e, e)) * (0.05 + 0.5 * (1.0 - low) + 0.35 * edge) * (1.0 - wf);
        }
      }
      col = mix(col, gDirt * mix(0.3, 1.0, db.y * db.y), dD / sum);
      col = mix(col, hz, mix(1.0 - exp(-pow(t * 0.00026, 1.5)), (1.0 - exp(-t * uFog * 0.5)) * 0.6, wf));
      float al = 1.0 - exp(-sum * stp); L += T * al * col; quick += T * al * max(wf, dD / sum); T *= 1.0 - al;
    }
    t += stp;
  }
  // A ray skimming along just under the base can run out of steps before it gets there. It is cloud all the same, not a hole.
  if (sky && t < t1 && T > 0.02 && rd.y > 0.006 && uEye < 0.01){
    float tb = (uCell.y + 40.0 + uTPos.y - ro.y) / rd.y; if (tb < t1){
      vec2 e = ro.xz + rd.xz * tb - c; float m = airN(vec3(turn(e, uTime * 0.04) * 0.0016, 0.3)).r, k = length(e) / uCell.z;
      float al = smoothstep(1.15, 0.85, k + (m - 0.5) * 0.4) * (1.0 - smoothstep(0.2, 0.8, uForm.x)) * smoothstep(-20.0, 60.0, slot(e, length(e), m)); gEdge = smoothstep(0.35, 1.25, k); gLip = 0.0;
      L += T * al * mix(stormLight(normalize(vec3((m - 0.5) * 2.0, -1.0, 0.2)), 0.8, 0.7, 0.0, sunH), hz, 1.0 - exp(-pow(tb * 0.00026, 1.5))); T *= 1.0 - al;
    }
  }
  return vec4(L, T);
}

/** Rain curtains swinging around behind the wall cloud: x how thick, y how bright the streak. */
float curtain(vec3 ro, vec3 rd, float R, float spin, bool far, float maxT){
  vec2 c = uTPos.xz + uTTop * 0.6, o = ro.xz - c; float a = dot(rd.xz, rd.xz), b = dot(o, rd.xz), q = b * b - a * (dot(o, o) - R * R); if (q < 0.0) return 0.0;
  float t = (-b + (far ? 1.0 : -1.0) * sqrt(q)) / a; if (t < 0.0 || t > maxT) return 0.0;
  vec3 p = ro + rd * t; float y = (p.y - uTPos.y) / uCell.y; if (y > 1.05) return 0.0;
  vec2 d = (p.xz - c) / R; float th = atan(d.y, d.x) - y * 0.35, hook = smoothstep(-0.55, 0.75, dot(d, uRainDir)); hook = max(hook, uBands.y * smoothstep(-0.35, 0.7, dot(d, turn(uRainDir, -1.35))));
  // Whole turns, so the seam behind the storm stays closed.
  float w = th * 0.15915494, m = airN(vec3(w * 2.0 + uTime * spin, 0.21, uTime * 0.012)).r, s = airN(vec3(w * 14.0 + uTime * spin * 7.0, y * 0.9 + uTime * 0.55, 0.63)).r;
  // Seen from inside the ring its pattern is squeezed into a hard line, so there it goes by direction alone.
  float in1 = far ? smoothstep(1.35, 0.95, length(o) / R) : 0.0, near = far ? mix(1.0, smoothstep(0.1, 1.3, t / R), in1) : 1.0;
  return mix(smoothstep(0.42, 0.68, m + (hook - 0.55) * 0.5), 0.8 * smoothstep(-0.1, 0.95, dot(normalize(rd.xz), uRainDir)), in1) * near * (0.35 + 1.1 * s) * smoothstep(1.05, 0.7, y) * exp(-t * uFog * 0.6) * smoothstep(0.0, 0.55, sqrt(q / a) / R); // thin out toward the sides, or the ring shows a hard edge
}

void main(){
  vec2 at = vUv + uShift; float depth = texelFetch(uDepth, spotOf(gl_FragCoord.xy, uPx, uShift, vec2(textureSize(uDepth, 0))), 0).r;
  vec3 far = worldAt(at, 1.0);
  vec3 rd = normalize(far - uCam);
  float j = ign(gl_FragCoord.xy + 5.588 * mod(uFrame, 8.0));
  float maxT = 30000.0;
  phase(52.0, gP1, gQ1); phase(25.0, gP2, gQ2); phase(11.0, gP3, gQ3);
  gPix = length(dFdy(rd));
  gDirt = mix(vec3(dot(uDust, vec3(0.3, 0.6, 0.1))), uDust, 0.72) * vec3(0.60, 0.63, 0.50);
  gDark = mix(vec3(dot(uCloudDark, vec3(0.3, 0.6, 0.1))), uCloudDark, 0.25) * vec3(0.95, 1.03, 0.95);
  // Everything in the air is lit by this sky, so it takes on the sky's hue: plain grey under a green sky looks purple.
  { vec3 a = uHorizon * 0.5 + uCloudLight * 0.5; gHue = mix(vec3(1.0), a / max(dot(a, vec3(0.3, 0.6, 0.1)), 0.01), 0.42); gDirt *= gHue; }
  bool sky = depth >= 1.0;
  if (!sky) maxT = length(worldAt(at, depth) - uCam);
  float bell = 0.0, tA = 1e9, tD = 1e9, quick; vec4 dk = vec4(0.0), lid = vec4(0.0); vec2 mid = uTPos.xz + uTTop; bool out1 = length(uCam.xz - mid) > uCell.z;
  if (sky){
    tA = anvilAt(uCam, rd, bell);
    // Standing under the outer deck, it hides what is above and beyond it.
    if (out1){ dk = deck(uCam, rd, tD); lid = vec4(dk.rgb, dk.a * smoothstep(1.0, 1.45, length(uCam.xz + rd.xz * tD - mid) / uCell.z)); }
  }
  float over = lid.a; vec4 f = storm(uCam, rd, maxT, sky, j, tA, lid, tD, quick); vec3 L = f.rgb; float T = f.a, solid = quick, fore = 0.0;
  over -= lid.a; dk.a = max(0.0, dk.a - over) / max(1.0 - over, 0.001); // what of the deck has not been seen yet
  // From beyond the rain, it falls between here and the tower.
  vec4 rc = vec4(0.0);
  if (sky && out1 && uRain > 0.01 && uEye < 0.99){
    rc = rainCore(uCam, rd, tD); fore = rc.a * smoothstep(300.0, 1800.0, length(uCam.xz - mid) - length(uCam.xz - mid - normalize(uRainDir) * (uCell.z * 1.5 + 560.0)));
    L = mix(L, rc.rgb, fore); T *= 1.0 - fore;
  }
  // A veil of rain passes in front of it now and then.
  if (uRain > 0.01 && uEye < 0.01){ float v = curtain(uCam, rd, uCell.x * 1.5, 0.035, false, maxT) * uRain * (0.12 + 0.5 * uBands.y * uBands.y); vec3 rc = haze(vec3(rd.x, 0.05, rd.z)) * 0.8 + uCloudLight * 0.12; L = mix(L, rc, v); T *= 1.0 - v; }
  // Wrapped in rain: sheets of it, thicker with distance, until the funnel is a darker patch that comes and goes.
  if (uVeil > 0.01){
    float az = atan(rd.x, rd.z), n = airN(vec3(az * 2.2 + uTime * 0.03, rd.y * 0.5 + uTime * 0.05, uTime * 0.05)).r, st = airN(vec3(az * 13.0 + rd.y * 2.0, rd.y * 0.8 + uTime * 0.8, 0.4)).r;
    float v = uVeil * (1.0 - exp(-min(maxT, 900.0) / 75.0)) * clamp(0.70 + 0.55 * (n - 0.35), 0.0, 0.97) * smoothstep(0.95, 0.35, rd.y);
    vec3 rc = haze(vec3(rd.x, 0.05, rd.z)) * (0.62 + 0.3 * st); L = mix(L, rc, v); T *= 1.0 - v; solid = max(solid, v);
  }
  if (sky){
    if (T > 0.02){
      vec3 bg = haze(rd);
      {
        if (!out1) dk = deck(uCam, rd, tD);
        vec4 an = anvil(uCam, rd, tA, bell); bg = mix(bg, an.rgb, an.a); { vec4 fk = flank(uCam, rd); bg = mix(bg, fk.rgb, fk.a); fk = shoulder(uCam, rd, tA); bg = mix(bg, fk.rgb, fk.a); }
        // Clear air behind the notch.
        bg = mix(bg, haze(vec3(rd.x, 0.12, rd.z)) * 1.12 + uHorizon * 0.12, 0.62 * slotAt(uCam, rd));
        bg = mix(bg, dk.rgb, dk.a);
        if (uRain > 0.01){
          if (uEye < 0.99){ if (!out1) rc = rainCore(uCam, rd, tD); bg = mix(bg, rc.rgb, max(0.0, rc.a - fore) * (1.0 - uEye)); }
          // Thinner curtains nearer in, swinging round the back of the wall cloud.
          if (uEye < 0.01){ float v = clamp(curtain(uCam, rd, uCell.x * 1.25, 0.05, true, 1e9) * 0.75 + curtain(uCam, rd, uCell.x * 2.1, 0.03, true, 1e9) * 0.6, 0.0, 0.92) * min(1.0, uRain * (0.6 + 0.9 * uBands.y)); bg = mix(bg, uCloudDark * 1.7 + uHorizon * 0.13 + uZenith * 0.1, v); }
        }
      }
      if (uGlow.w > 0.001){ vec2 q = normalize(uGlow.xz - uCam.xz); bg += vec3(0.6, 0.66, 1.0) * uGlow.w * 0.22 * pow(max(0.0, dot(normalize(rd.xz), q)), 14.0) * smoothstep(0.7, 0.0, rd.y); }
      L += T * bg;
    }
    // For open sky the last channel tells the frame blend how much of this pixel is funnel, which moves too fast to average for long.
    T = solid;
  }
  outColor = vec4(L, T);
}
`;

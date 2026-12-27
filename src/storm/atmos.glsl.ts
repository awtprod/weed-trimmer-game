import { GLSL_SPOT } from '../render/guard';
import { GLSL_ARC } from './arcs';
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
uniform vec3 uCore;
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
  float core = smoothstep(0.25, 0.95, dot(normalize(rd.xz + 1e-4), uRainDir)) * min(1.0, uRain * 1.5);
  c = mix(c, uCore * 0.95 + uHorizon * 0.07, core * 0.72) * (1.0 - 0.32 * uVeil);
  c = mix(c, dot(c, vec3(0.3, 0.6, 0.1)) * vec3(0.88, 0.99, 1.14), uVeil * 0.62); // under heavy rain it is darker and cooler all round, whatever the hour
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
uniform vec3 uSoil;
uniform float uSkySteps;
uniform float uFunnelSteps;
uniform vec2 uShift; // where in its pixel this frame looks
uniform vec2 uPx;
uniform vec4 uGlow; // lightning inside the cloud: x z where, w how bright, y how wide
uniform vec3 uRim; // the sun, where it catches the rim of a cloud
uniform vec4 uBand[2]; // rain passing over: x z its middle, z how far it reaches, w how thick it falls
uniform vec4 uTwin; // second funnel: xy offset of its foot from the first one's, z radius, w strength
uniform sampler3D uStormN;
// Lumps with fine ridges torn through them. Both come with the same look-up.
float wisp(vec4 n){ return dot(n.bg, vec2(0.70, 0.62)) - 0.16; }
vec3 gDirt; // the dust, greyed by the cloud's shade
float gPix; // width of a pixel one metre away
float gBack; // what the funnel stands in front of: 0 open sky, 1 the dark of the rain
vec3 gHue; vec3 gDark; // the cloud's dark shade with half its blue taken out, or a funnel in shadow looks violet beside a yellow sky
${GLSL_STORM}
${GLSL_HAZE}
${GLSL_SPOT}
${GLSL_ARC}
/** Under the edge of the cloud, low down, one sees out to where the sun shines: the brightest strip in the picture. Not on the rain side. */
vec3 strip(vec3 rd){ vec2 h = normalize(rd.xz + 1e-4); float s = max(0.0, dot(h, normalize(uSunDir.xz))); return uHorizon * (0.34 + 0.46 * s) * exp(-max(rd.y, 0.0) * 13.0) * (1.0 - 0.9 * smoothstep(-0.2, 0.7, dot(h, normalize(uRainDir))) * min(1.0, uRain * 1.5)); }
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }

vec3 worldAt(vec2 uv, float d){
  vec4 p = uInvViewProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}

// The supercell, built from parts and marched as a distance field: a flat rain-free base stacked in spiral ledges, barrel sides curling up at
// its rim, a rotating wall cloud hanging from the middle with the funnel under it, and a tail cloud reaching out of the rain. Metres above ground.
uniform vec4 uCell; // x wall cloud radius, y height of the base, z radius of the base, w tail length
uniform vec4 uForm; // x smooth tower, y clear slot, z screw thread, w cloud over the rain
uniform vec4 uPlate[7]; // the plates a smooth storm stands on: x height over the lowest, y radius, zw how far the middle is off to the side
uniform vec4 uTower; // the tower on them: x radius at its foot, y at its waist, z how far up that is, w depth of its grooves
uniform vec3 uRise; // x how far up the highest plate is, y height of one ridge, z over how many metres the tower sweeps in from that plate
uniform vec4 uBands; // x feeder arm, y rain hook, z hail, w flanking towers
const float LEDGE = 185.0;
float smin(float a, float b, float k){ float h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }
vec2 turn(vec2 d, float a){ float c = cos(a), s = sin(a); return vec2(c * d.x - s * d.y, s * d.x + c * d.y); }
// The same for every ray and every step along it, so worked out once, in still(): which way the rain lies, the feeder arm runs and the tower leans, and how far the base (which has no end of turns) and the wall cloud have turned by now.
vec2 gE, gArm, gLean, gT40, gT85; float gEa, gA40, gRim;
vec2 spun(vec2 d, vec2 k){ return vec2(k.x * d.x - k.y * d.y, k.y * d.x + k.x * d.y); }

/** How far a spot belongs to the rainy half of the storm: al metres toward the rain, r metres out. */
float rainSide(float al, float r, float n){ return smoothstep(-0.12, 0.42, al / (r + 60.0) + (n - 0.5) * 0.55) * smoothstep(0.35, 0.95, r / uCell.z); }

float smax(float a, float b, float k){ return -smin(-a, -b, k); }
/**
 * The clear slot. Dry air coming down behind the storm wraps round the wall cloud, counter-clockwise like everything else, and eats the cloud base away right up to it: a bright gap,
 * wide open at the rear, that narrows to a hook on the near side. Distance to it, negative inside. Its edge is ragged at every size, and the pieces go round with the storm.
 * dir is the direction of d, as an angle.
 */
float slot(vec2 d, float r, float n, float dir){
  if (uForm.y < 0.02) return 1e3;
  float a = gEa - dir + 0.7; a -= 6.2831853 * floor(a * 0.15915494) + 0.7; // turned from the rain, counter-clockwise seen from above
  float u = (a - 1.35) / 3.6, in1 = uCell.x * 1.10 + 36.0;
  float w = mix(uCell.z * 1.6, 290.0, smoothstep(0.20, 0.50, u)) * pow(clamp(1.0 - u, 0.0, 1.0), 0.75) * (0.3 + 0.7 * uForm.y) - 70.0 * smoothstep(0.82, 1.0, u);
  float s = smax(max(in1 - r, (r - in1 - w) * 0.62), r * sin(clamp(1.35 - a, -1.0, 1.5)) * 0.9, 90.0) + (n - 0.5) * 120.0;
  if (abs(s) < 170.0){ vec2 q = spun(d, gT40); s += (airN(vec3(q * 0.0023, 0.15)).r - 0.5) * 120.0 + (airN(vec3(q * 0.0071, 0.55)).r - 0.5) * 44.0; }
  return s;
}
/** Radius of the smooth tower h metres over the lowest plate: it sweeps in from the brim of the highest one to its waist, then out again toward the anvil. */
float towerR(float h){ float over = max(0.0, h - uTower.z * 0.9); return uTower.y + (uTower.x - uTower.y) * exp(-max(0.0, h - uRise.x) / uRise.z) + over * 0.2 + over * over * 0.00055; }
/**
 * The smooth kind of updraft, lifted in layers through strong turning winds: a few broad plates, each sticking out from over the one below and none quite centred on it, and on them
 * a tower ridged in rings or like a screw. yy is metres over the lowest plate, dir the direction of d, q where that spot was before the storm turned. lip is above zero on a bright rim and below it in the crease under one.
 */
float tower(vec2 d, float r0, float yy, vec2 q, float dir, float n, out float lip){
  vec2 wd = gLean; float s = 1e4, far = 260.0, h = yy - dot(d, wd) * 0.03, nb = airN(vec3(q * 0.0011 + 0.37, yy * 0.0016)).r; lip = 0.0; // they all tip up a little on the far side
  // Their rims are torn. Toward the rain they reach out, lose their shape and run on as the cloud over it.
  float wet = uForm.w * smoothstep(0.0, 0.85, dot(d, gE) / (r0 + 1.0)), grow = 1.0 + 0.16 * (n - 0.5) + 0.42 * wet, torn = (nb - 0.5) * (260.0 + 240.0 * wet);
  for (int k = 0; k < 7; k++){
    vec4 P = uPlate[k]; float a = P.x - h + (n - 0.5) * 36.0 + (nb - 0.5) * 60.0; if (a > s) continue; // too high up to matter. Left early, the loop would trip up the open driver for older cards on Linux
    float b = (length(d - P.zw) - P.y * grow - torn + 1.1 * max(0.0, h - P.x)) * 0.72, v = smax(a, b, 24.0); // thin at the rim, like a saucer
    if (v < s){ s = v; float up1 = k < 6 && uPlate[k + 1].x > P.x + 1.0 ? uPlate[k + 1].x : P.x + 90.0; lip = a > b ? mix(-0.85, 0.12, smoothstep(0.0, 150.0, far)) : 0.62 - 1.45 * smoothstep(0.4, 1.05, (h - P.x) / (up1 - P.x)); }
    far = b;
  }
  if (uRise.x - h > s) return s * 0.9; // the tower is out of reach
  vec2 o = d - wd * max(yy, 0.0) * 0.2; float r = length(o), L = uRise.y, wl = uTower.w * mix(0.35, 1.15, smoothstep(0.36, 0.66, nb)); // ridges come and go round the tower, none runs unbroken
  // Whole turns only, or it shows a seam. No two ridges are the same height.
  float f = fract(yy / L + floor(uForm.z + 0.5) * (dir + gA40) * 0.15915494 + 0.35 + (n - 0.5) * 1.5 + 0.24 * sin(yy / L * 1.7 + 1.0) + 0.11 * sin(yy / L * 4.1)), b = -pow(0.5 + 0.5 * cos(6.2831853 * f), 1.6);
  float v = smax(r - towerR(yy) - wl * b - (n - 0.5) * 90.0 - (nb - 0.5) * 60.0, uRise.x - h, 24.0);
  if (v < s){ s = v; lip = (0.5 + 0.95 * b + 0.3 * (f - 0.4)) * min(1.0, wl / uTower.w); }
  return s * 0.9;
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
  vec2 c = uTPos.xz + uTTop, e = gE, w = vec2(uTime * 7.0, uTime * 3.0), q, d; float n, b, y0 = ro.y - uTPos.y, B = uCell.y + 60.0, t = 0.0;
  // Nothing hangs on the clear side. If both the lowest and the highest place it could be at lie well over there, so does all between.
  { vec2 a = ro.xz + rd.xz * (max(0.0, uCell.y - 190.0 - y0) / rd.y) - c, z = ro.xz + rd.xz * ((uCell.y + 660.0 - y0) / rd.y) - c; if (dot(a, e) < -0.42 * (length(a) + 60.0) && dot(z, e) < -0.42 * (length(z) + 60.0)) return vec4(0.0); }
  for (int i = 0; i < 3; i++){ t = max(0.0, B - y0) / rd.y; q = ro.xz + rd.xz * t; d = q - c; B = mix(B, ceil1(q + w, d, n, b), 0.8); }
  t = max(0.0, B - y0) / rd.y; q = ro.xz + rd.xz * t; d = q - c; float r = length(d), al = dot(d, e);
  float cov = uForm.w * rainSide(al, r, n) * (1.0 - smoothstep(4300.0, 6800.0, r + (n - 0.5) * 2600.0)); if (cov < 0.01) return vec4(0.0);
  tD = t; q += w; vec2 l = -normalize(uSunDir.xz) * 90.0; float n2, b2, lod = log2(max(1.0, t * gPix * 0.0052 * 128.0));
  // Rounded undersides: each lump is bright on the side facing the open sky and dark in the folds between.
  float h1 = textureLod(uStormN, vec3(q * 0.00088, 0.3 - uTime * 0.006), lod - 2.5).b, h2 = wisp(textureLod(uStormN, vec3(q * 0.0027 + 0.4, 0.7 - uTime * 0.014), lod - 0.95)), h3 = textureLod(uStormN, vec3((q - l * 1.1) * 0.00088, 0.3 - uTime * 0.006), lod - 2.5).b;
  float h4 = wisp(textureLod(uStormN, vec3(q * 0.0081 + 0.2, 0.2 - uTime * 0.03), lod + 0.7)), h5 = wisp(textureLod(uStormN, vec3(q * 0.0235 + 0.7, 0.9 - uTime * 0.05), lod + 2.2));
  float s = (ceil1(q + l, d + l, n2, b2) - B) / 90.0, soft = exp(-t * 0.00022), lit = clamp(0.36 + ((h4 - 0.5) * 0.42 + (h5 - 0.5) * 0.30) * (0.35 + 0.65 * soft) + s * 0.30 * soft + (h1 - h3) * 1.15 + (h2 - 0.5) * 0.34 * soft + (b - 0.5) * 0.45, 0.0, 1.0);
  float far = smoothstep(uCell.z, uCell.z * 4.5, r);
  vec3 col = mix(uCloudDark * 0.62, uCloudLight * 0.8, lit * (0.42 + 0.3 * far)); col *= 0.8 + 0.4 * smoothstep(0.3, 0.7, h1);
  // Blackest over the heart of the rain.
  col *= 1.0 - 0.34 * smoothstep(0.2, 0.9, al / (r + 1.0)) * smoothstep(uCell.z * 0.7, uCell.z * 1.8, r) * (1.0 - 0.6 * far);
  if (uFlash > 0.001) col += vec3(0.7, 0.78, 1.05) * uFlash * 0.22 * (0.3 + lit) * exp(-pow(length(q - w - (ro.xz + uFlashDir.xz * 1300.0)) / 1500.0, 2.0));
  if (uGlow.w > 0.001){ vec2 g = (q - w - uGlow.xz) / (uGlow.y * 1.5); col += vec3(0.72, 0.76, 1.15) * uGlow.w * exp(-dot(g, g)) * (0.2 + 0.8 * lit); }
  return vec4(mix(col, haze(vec3(rd.x, 0.04, rd.z)), 1.0 - exp(-pow(t * 0.00023, 1.45))), smoothstep(0.0, 0.55, cov));
}
/** Where the rain core comes down and how big it is: xy its middle, zw its half axes. e is the way it lies from the storm. */
vec4 coreAt(vec2 e){ vec2 S = mix(vec2(900.0, 1300.0), vec2(1800.0, 2300.0), min(1.0, uRain * 1.4)); return vec4(uTPos.xz + uTTop + e * (uCell.x * 1.2 + 90.0 - 210.0 * uBands.y + S.x) + vec2(e.y, -e.x) * 820.0, S); }
/** Roughly how much of that dark stands behind the funnel along this ray, without looking anything up: 0 open sky, 1 solid rain. */
float behind(vec3 ro, vec3 rd){
  vec2 e = normalize(uRainDir), g = vec2(e.y, -e.x); vec4 C = coreAt(e); vec2 o = ro.xz - C.xy, p0 = vec2(dot(o, e), dot(o, g)) / C.zw, v = vec2(dot(rd.xz, e), dot(rd.xz, g)) / C.zw;
  float a = dot(v, v), b = dot(p0, v), q = b * b - a * (dot(p0, p0) - 1.0), k = 0.0;
  if (q > 0.0){ q = sqrt(q); k = 1.0 - exp(-max(0.0, (-b + q) / a - max((-b - q) / a, length(uTPos.xz - ro.xz))) * 0.0016 * uRain); }
  return max(k, 0.8 * smoothstep(0.35, 0.95, dot(normalize(rd.xz + 1e-4), e)) * min(1.0, uRain * 1.5));
}
/**
 * The rain core: it comes down right beside the base, dark and solid to the ground, a mile across and longer than that, and thins out into single shafts toward the clear air.
 * xyz its colour, w how much it hides of what lies tE metres off; tC how far off it begins. shade is 1 where dark cloud stands behind it and not the sky.
 */
vec4 rainCore(vec3 ro, vec3 rd, float tE, float j, float shade, out float tC){
  tC = 1e9; vec2 e = normalize(uRainDir), g = vec2(e.y, -e.x); vec4 C = coreAt(e); vec2 S = C.zw, c = C.xy, o = ro.xz - c, p0 = vec2(dot(o, e), dot(o, g)) / S, v = vec2(dot(rd.xz, e), dot(rd.xz, g)) / S;
  // From under the base it goes up into the cloud with no gap between. From outside it ends inside the deck, or its shafts would stand in the sky above that.
  float under = smoothstep(1.6, 0.95, length(ro.xz - uTPos.xz - uTTop) / uCell.z), top = mix(mix(1450.0, uCell.y + 480.0, min(1.0, uForm.w * 1.4)), 3400.0, under);
  float a = dot(v, v), b = dot(p0, v), q = b * b - a * (dot(p0, p0) - 1.0); if (q < 0.0) return vec4(0.0);
  float pen = q / a; q = sqrt(q); float t0 = max(0.0, (-b - q) / a), t1 = min((-b + q) / a, tE); if (rd.y > 0.0) t1 = min(t1, (top + uTPos.y - ro.y) / rd.y); if (t1 <= t0) return vec4(0.0);
  tC = t0;
  // Shafts stand side by side, thick ones and thin ones, and lean the way the wind blows them. They go by where the ray passes the middle: that keeps their place in the land, and looked
  // up at every step of the way through they would blur into one flat wall.
  vec2 sd = normalize(vec2(rd.z, -rd.x) + 1e-5); float yf = ro.y + rd.y * min(t0 + 240.0, t1) - uTPos.y, u = dot(o, sd) + dot(vec2(0.26, -0.10), sd) * yf;
  float s1 = airN(vec3(u * 0.00042, yf * 0.00010 + 0.3, uTime * 0.0030)).r, s2 = airN(vec3(u * 0.0015, yf * 0.00022 + uTime * 0.004, 0.62)).r, s3 = textureLod(uStormN, vec3(u * 0.0062, yf * 0.00050 + uTime * 0.012, 0.35), max(0.0, log2((t0 + 240.0) * gPix * 0.0062 * 128.0))).r;
  float shaft = smoothstep(0.30, 0.70, s1 * 0.40 + s2 * 0.36 + s3 * 0.24), side = smoothstep(0.0, 0.62, pen + (shaft - 0.5) * 0.5 + (s3 - 0.5) * 0.4); // toward its sides there are only single shafts left, with light between them
  float tau = 0.0, sw = 1e-4, ice = 0.0, dt = (t1 - t0) / 5.0; vec2 hc = c - e * (S.x - 520.0);
  for (float i = 0.0; i < 5.0; i++){
    float t = t0 + (i + j) * dt; vec3 p = ro + rd * t; float y = p.y - uTPos.y; vec2 w = p.xz + vec2(0.20, -0.08) * y;
    float m = airN(vec3(w * 0.00085 + uTime * 0.002, 0.4)).r, k = airN(vec3(w * 0.0031 - uTime * 0.004, 0.7)).r;
    float in1 = (1.0 - length(vec2(dot(p.xz - c, e), dot(p.xz - c, g)) / S)) * S.x + (m - 0.5) * 560.0 + (k - 0.5) * 300.0;
    float dn = smoothstep(-40.0, 460.0, in1) * (0.45 + 1.2 * smoothstep(0.36, 0.64, k)) * smoothstep(top, mix(top, uCell.y, 0.7) - 60.0, y);
    float hid = exp(-tau); sw += dn * hid; tau += dn * dt * 0.0040 * uRain * mix(0.22, 1.75, shaft) * side;
    ice += dn * hid * smoothstep(620.0, 120.0, length(p.xz - hc) + (m - 0.5) * 560.0);
  }
  float A = 1.0 - exp(-tau);
  // Light gets into its near edge from the clear sky, but not where it hangs in the shade of the base. Further in it is slate and nothing shows through, blackest where most comes down.
  vec3 col = mix(mix(uHorizon * 0.30 + uCloudLight * 0.28, uCore * 1.15 + uHorizon * 0.05, max(under, shade) * 0.9), uCore * 0.92 + uHorizon * 0.012, 1.0 - exp(-tau * 0.95)) * (0.66 + 0.30 * s1 + 0.24 * s2 + 0.26 * s3) * mix(1.12, 0.80, shaft);
  col += (uCloudLight * 0.30 + uHorizon * 0.08) * min(1.0, ice / sw) * uBands.z; // hail falls close to the updraft and shows up as a pale shaft in the dark
  col = mix(col, uCloudLight * 0.40 + uHorizon * 0.12, 0.42 * smoothstep(0.09, 0.0, rd.y)); // paler near the ground, where the splash hangs
  if (uFlash > 0.001) col += vec3(0.6, 0.68, 0.95) * uFlash * 0.12;
  return vec4(mix(col, haze(vec3(rd.x, 0.03, rd.z)), 1.0 - exp(-t0 * 0.00011)), A);
}

/**
 * A band of rain on its way over, seen from outside: a round curtain that hangs from the base to the ground. Under it there is no shape to be seen, only rain, and that is drawn round the camera.
 * xyz its colour, w how much it hides of what lies tE metres off; tB how far off it begins.
 */
vec4 band(vec4 B, vec3 ro, vec3 rd, float tE, out float tB){
  tB = 1e9; vec2 o = ro.xz - B.xy; float off = length(o) / max(B.z, 1.0); if (B.w < 0.01 || B.z < 1.0 || off < 0.72) return vec4(0.0);
  float a = dot(rd.xz, rd.xz), b = dot(o, rd.xz), q = b * b - a * (dot(o, o) - B.z * B.z); if (q < 0.0) return vec4(0.0);
  q = sqrt(q); float t0 = max(0.0, (-b - q) / a), t1 = min((-b + q) / a, tE); if (rd.y > 0.0) t1 = min(t1, (uCell.y + 150.0 + uTPos.y - ro.y) / rd.y); if (t1 <= t0) return vec4(0.0);
  tB = t0; vec3 p = ro + rd * mix(t0, t1, 0.3); float y = p.y - uTPos.y; vec2 w = p.xz + vec2(0.20, -0.08) * y, g = normalize(rd.zx * vec2(1.0, -1.0) + 1e-4); float u = dot(p.xz - B.xy, g) / B.z; // across it, -1 to 1
  float far = max(0.0, log2(t0 * gPix * 0.013 * 128.0)), m = airN(vec3(w * 0.0014, 0.4 + uTime * 0.01)).r, k = airN(vec3(u * B.z * 0.0052 + 3.0, y * 0.0006 + uTime * 0.02, 0.7)).r, f = textureLod(uStormN, vec3(u * B.z * 0.021, y * 0.0016 + uTime * 0.05, 0.3), far).r;
  float tau = (t1 - t0) * 0.0052 * B.w * smoothstep(1.02, 0.18, abs(u) + (m - 0.5) * 0.7 + (k - 0.5) * 0.35) * (0.45 + 1.1 * smoothstep(0.32, 0.66, mix(k, m, 0.45))) * (0.6 + 0.8 * f), hi = clamp((ro.y + rd.y * t0 - uTPos.y) / uCell.y, 0.0, 1.2);
  // Up where it leaves the cloud no light gets to it, and it comes out of the base in wisps. Cut off there, its near side would end in an arch.
  float A = (1.0 - exp(-tau)) * smoothstep(0.75, 1.2, off) * smoothstep(1.10 + (k - 0.5) * 0.5, 0.52 + (k - 0.5) * 0.5, hi);
  vec3 col = mix(uHorizon * 0.32 + uCloudLight * 0.30, uCore * 0.90 + uHorizon * 0.05, max(1.0 - exp(-tau * 0.8), 0.85 * smoothstep(0.05, 0.85, hi))) * (0.62 + 0.45 * f + 0.25 * k); col = mix(col, uCloudLight * 0.42 + uHorizon * 0.14, 0.30 * smoothstep(0.06, 0.0, rd.y)); if (uFlash > 0.001) col += vec3(0.6, 0.68, 0.95) * uFlash * 0.12;
  return vec4(mix(col, haze(vec3(rd.x, 0.03, rd.z)), 1.0 - exp(-t0 * 0.00014)), A);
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
  float b1 = textureLod(uStormN, q, lod).b, b2 = textureLod(uStormN, q * 2.7 + 0.2, lod + 1.0).b, b3 = wisp(textureLod(uStormN, q * 7.3 + 0.6, lod + 2.2)), bx = textureLod(uStormN, q + o, lod).b, by = textureLod(uStormN, (q + o * 0.45) * 2.7 + 0.2, lod + 1.0).b;
  f += (b1 - 0.5) * 1.0 + (b2 - 0.5) * 0.55 + (b3 - 0.5) * 0.26;
  float top = uCell.y + 1300.0, a = smoothstep(0.0, 0.2, f) * smoothstep(uCell.y - 60.0, uCell.y + 170.0, y + (b2 - 0.5) * 160.0) * smoothstep(3900.0, 3000.0, u) * smoothstep(0.0, 520.0, u + (b1 - 0.5) * 420.0);
  float lit = clamp(0.30 + 0.30 * side * nb.x + 0.22 * nb.y + (b1 - bx) * 0.95 + (b2 - by) * 0.55 + (b3 - 0.5) * 0.2 + 0.28 * smoothstep(uCell.y, top, y), 0.0, 1.0);
  vec3 col = mix(uCloudDark * 0.75 + uZenith * 0.14 + uHorizon * 0.10, uCloudLight * 0.70 + uHorizon * 0.42, lit) + uRim * 0.22 * lit * lit * lit;
  return vec4(mix(col, haze(vec3(rd.x, 0.05, rd.z)), 1.0 - exp(-t * 0.00021)), a * uBands.w * smoothstep(700.0, 2200.0, t)); // standing right under one it would be a flat sheet with a hard edge
}
/** The clear air behind the storm, where the dry downdraft comes round: the brightest part of the sky, and what shows through the slot. 0..1. */
float clearing(vec3 ro, vec3 rd){
  vec2 to = uTPos.xz + uTTop + turn(normalize(uRainDir), -2.25) * uCell.z * 0.95 - ro.xz;
  return uForm.y * smoothstep(0.70, 0.985, dot(normalize(rd.xz + 1e-4), normalize(to))) * smoothstep(0.62, 0.20, rd.y);
}

/** Where the tower goes into the anvil: its middle, leaning downwind like the smooth ones do, and its radius there. */
vec3 crown(){ float h = 1440.0 - uCell.y; return vec3(uTPos.xz + uTTop + gLean * 0.2 * h * uForm.x, mix(uCell.z * 0.92, towerR(h) - 30.0, uForm.x)); }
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
  float far = 1.0 - smoothstep(0.0, 0.4, bell), a1 = mix(0.5, airN(vec3(turn(g, 0.5) * vec2(0.0002, 0.0011), 0.5)).r, far), pouch = smoothstep(0.47, 0.66, n + 0.02) * far, lit = clamp(0.5 + (m1 - m0) * 1.25 * pouch + (a0 - 0.5) * 0.55 + (a1 - 0.5) * 0.7, 0.0, 1.0);
  vec3 col = mix(uCloudDark * 1.2 + uCloudLight * 0.2, uCloudLight * 0.92, lit) + uHorizon * 0.12 * lit * smoothstep(0.2, 1.0, r / uStormR);
  col *= 1.0 - 0.16 * pouch * (1.0 - m0);
  col += vec3(0.7, 0.78, 1.05) * uFlash * 0.25 * (0.3 + max(0.0, dot(rd, uFlashDir)));
  float hz = 1.0 - exp(-pow(t * 0.00012, 1.7)); vec3 hc = haze(rd) + strip(rd);
  if (bell > 0.01){
    // On the trumpet it is lit as the tower is, from the side, and as far off in the haze.
    vec3 k = crown(); vec2 o = q - k.xy, sunH = sh; float w = smoothstep(0.02, 0.6, bell); vec3 q3 = vec3(q.x, ro.y + rd.y * t, q.y) * 0.001; vec3 qo = vec3(sh.x, 0.4, sh.y) * 0.05; float b1 = textureLod(uStormN, q3, 0.0).b + 0.55 * textureLod(uStormN, q3 * 2.7 + 0.3, 0.0).b - 0.775, b2 = textureLod(uStormN, q3 + qo, 0.0).b + 0.55 * textureLod(uStormN, (q3 + qo * 0.5) * 2.7 + 0.3, 0.0).b - 0.775;
    vec3 n1 = normalize(vec3(o.x, -length(o) * SPREAD / (860.0 * bell), o.y)); gEdge = 0.85; gLip = clamp((b1 - b2) * 3.0, -0.6, 0.6);
    col = mix(col, stormLight(n1, 0.84 + 0.20 * b1, 0.85, 0.0, sunH), w); hz = mix(hz, 1.0 - exp(-pow(t * 0.00026, 1.5)), w); hc = mix(hc, haze(vec3(rd.x, 0.015, rd.z)), w);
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
  vec3 p = ro + rd * t0; float y = (p.y - uTPos.y - uCell.y) / (TOP - uCell.y), n = airN(vec3(p.xz * 0.00042, p.y * 0.0005 + uTime * 0.002)).r, m = wisp(textureLod(uStormN, vec3(p.xz * 0.0008, p.y * 0.001 - uTime * 0.003), log2(max(1.0, t0 * gPix * 0.0008 * 128.0))));
  float al = (1.0 - exp(-(t1 - t0) * 0.0021 * uForm.w * (0.35 + 1.3 * n))) * near * smoothstep(0.0, 0.10, y + (n - 0.5) * 0.12);
  vec2 g = normalize(vec2(dot(p.xz - ro.xz + o, e), dot(p.xz - ro.xz + o, f)) / size); float side = dot(e * g.x + f * g.y, normalize(uSunDir.xz));
  vec3 col = mix(uCloudDark * 0.8, uCloudLight * 0.8 + uHorizon * 0.12, clamp(0.26 + 0.26 * y + 0.20 * side + (m - 0.5) * 0.9 + (n - 0.5) * 0.35, 0.0, 1.0));
  if (uFlash > 0.001) col += vec3(0.7, 0.78, 1.05) * uFlash * 0.2 * max(0.0, dot(rd, uFlashDir));
  return vec4(mix(col, haze(vec3(rd.x, 0.03, rd.z)), 1.0 - exp(-pow(t0 * 0.00023, 1.45))), al);
}

float lodAt(float t, float f){ return max(0.0, log2(t * gPix * f * 128.0)); }
vec2 unwind(vec2 d, float a){ float c = cos(a), s = sin(a); return vec2(c * d.x - s * d.y, s * d.x + c * d.y); }
/** Dust thrown up around a foot, size wide and high: x how thick, y how lit. */
vec2 skirt(float h, vec2 d, float r, float baseLod, vec3 l, vec2 sunH, vec2 size){
  float dr = size.x * (0.72 + 0.55 * smoothstep(0.0, 1.0, h / size.y));
  if (r > dr * 1.9 || h > size.y * 1.5) return vec2(0.0);
  float a1 = uTRot.x * 0.42 + h * 0.012;
  float c1 = cos(a1), s1 = sin(a1);
  vec2 d1 = vec2(c1 * d.x - s1 * d.y, s1 * d.x + c1 * d.y);
  vec3 a = vec3(d1 * 0.0085, h * 0.0062 - uTime * 0.10);
  vec3 b = vec3(unwind(d, uTRot.x * 0.66 + h * 0.018) * 0.03, h * 0.019 - uTime * 0.21);
  float lod1 = max(0.0, baseLod - 6.878321), lod2 = max(0.0, baseLod - 5.058894);
  float n = textureLod(uStormN, a, lod1).r - 0.5, m = textureLod(uStormN, b, lod2).b - 0.5, low = smoothstep(30.0, 0.0, h);
  // Puffs and gravel boiling through the big billows, near enough to see.
  if (lod2 < 1.5) m += (1.0 - lod2 / 1.5) * 0.62 * (wisp(textureLod(uStormN, vec3(unwind(d, uTRot.x * 0.8 + h * 0.02) * 0.095, h * 0.06 - uTime * 0.42), lod2 + 1.66)) - 0.5);
  // It runs in along spiral arms and goes up in sheets.
  float arm = sin(atan(d.y, d.x) * 2.0 - log(r + 8.0) * 4.2 + uTRot.x * 0.9);
  float e = r / dr - 0.18 * low - (1.35 * n + 0.75 * m) * (1.0 - 0.45 * low) - 0.2 * arm * (1.0 - smoothstep(0.0, 0.7, h / size.y));
#ifdef RING
  // The small ones each kick up their own. Where they are strong there is little of it between them, and least in the middle.
  if (uTRot.w > 0.01 && h < 60.0 && size.x == uTShape.z){ float g = 0.0, w = smoothstep(0.55, 0.95, uTRot.w); for (int i = 0; i < 6; i++){ vec4 q = uSub[i]; if (q.w < 0.02) continue; vec2 v = d - q.xy; g = max(g, q.w * exp(-dot(v, v) / (q.z * q.z * (0.5 + h * 0.02 + 0.7 * w)))); } e += w * (0.4 + 0.5 * smoothstep(0.7, 0.1, r / dr)) - (0.55 + 0.45 * w) * g * smoothstep(60.0, 15.0, h); }
#endif
  float up = h / size.y - 1.1 * n - 0.5 * m;
  float den = (1.0 - smoothstep(0.45, 0.95, e)) * (1.0 - smoothstep(0.35, 1.0, up));
  if (den < 0.02) return vec2(0.0);
  vec2 lx = l.xz * 13.0;
  vec2 lq = vec2(c1 * lx.x - s1 * lx.y, s1 * lx.x + c1 * lx.y) * 0.0085;
  float n2 = textureLod(uStormN, a + vec3(lq, l.y * 13.0 * 0.0062), lod1).r - 0.5;
  return vec2(den, clamp(0.40 + (n - n2) * 4.2 + m * 1.35 + 0.25 * dot(d / r, sunH), 0.0, 1.0));
}

/**
 * How far a ray may go for every metre that the funnel is away on the level, between k0 and k1 of its height. The ray goes its way while the funnel, leaning, goes off another, and it
 * snakes and flares besides. A ray that climbs the way the funnel leans gains on it slowly: taken for the worst there is, it would creep along and run out of steps, and the funnel would
 * end in a blunt knob under a bright sky.
 */
float stride(vec2 along, vec2 drift, float flare, float k0, float k1){
  float a = 0.5 + 3.0 * k0 * (1.0 - k0), b = 0.5 + 3.0 * k1 * (1.0 - k1), hi = (k0 - 0.5) * (k1 - 0.5) < 0.0 ? 1.25 : max(a, b);
  return 0.85 / max(max(length(along - drift * min(a, b)), length(along - drift * hi)) + flare, 0.45);
}
/**
 * Everything the storm is made of, front to back along one ray: cloud, funnels, and the dust at their feet. rgb its light, a what still shows through.
 * quick is how much of what was seen is funnel or dust, which moves too fast to average over many frames.
 */
float gHit; // how far off that is, roughly
vec4 storm(vec3 ro, vec3 rd, float maxT, bool sky, float j, float tA, inout vec4 lid, float tD, out float quick){
  quick = 0.0; gHit = 1e9; if (uTR.w < 0.01 && !sky) return vec4(0.0, 0.0, 0.0, 1.0);
  float H = uTR.z, a = dot(rd.xz, rd.xz), t0 = 1e9, t1 = -1.0, tc = 1e9, Rc = 1.0; vec2 c = uTPos.xz + uTTop;
  // Where the ray is anywhere near a funnel or its dust,
  { vec2 o = ro.xz - uTPos.xz - uTTop * 0.5; float R = max(max(uTR.y * 1.5, uTShape.z * 1.6) + uTShape.x + (uTwin.w > 0.01 ? length(uTwin.xy) : 0.0), uTR.x * 1.9 + 70.0) + length(uTTop) * 0.5, b = dot(o, rd.xz), q = b * b - a * (dot(o, o) - R * R);
    if (q > 0.0 && uTR.w > 0.01){ q = sqrt(q); float u0 = max(0.0, (-b - q) / a), u1 = min(maxT, (-b + q) / a); if (rd.y > 0.0) u1 = min(u1, (uTPos.y + H - ro.y) / rd.y); if (u1 > u0){ t0 = u0; t1 = u1; } } }
  // and where it is among the clouds.
  if (sky && rd.y > 0.006){
    vec2 o = ro.xz - c; float R = max(uCell.z * mix(1.45, 1.0, uForm.x), max(uCell.x + uCell.w + 60.0, max(uBands.x > 0.02 ? uCell.x * 0.5 + 1560.0 : 0.0, uForm.x > 0.01 ? max(uTower.x * (1.12 + 0.42 * uForm.w) + 190.0, towerR(1000.0) + 260.0) : 0.0))), b = dot(o, rd.xz), q = b * b - a * (dot(o, o) - R * R);
    if (q > 0.0){ q = sqrt(q); float u0 = max(max(0.0, (uTPos.y + H - 175.0 - ro.y) / rd.y), (-b - q) / a), u1 = min((uTPos.y + 1460.0 - ro.y) / rd.y, (-b + q) / a); u1 = min(u1, tA); if (u1 > u0){ tc = u0; t0 = min(t0, u0); t1 = max(t1, u1); Rc = R; } }
  }
  if (t1 <= t0) return vec4(0.0, 0.0, 0.0, 1.0);
  float T = 1.0, t = t0, n = uSkySteps + uFunnelSteps, q = 68.0 / n; vec3 L = vec3(0.0), hz = haze(vec3(rd.x, 0.015, rd.z)), l1 = normalize(vec3(uSunDir.x, 0.3, uSunDir.z)), G = vec3(0.0, 1.0, 0.0), at = vec3(1e9);
  vec2 sunH = normalize(uSunDir.xz), flashH = normalize(uFlashDir.xz + 1e-5); bool first = true, met = false; float ao = 1.0, sun = 1.0, was = 0.0;
  vec3 p = ro, g = vec3(0.0), b = g, m = g; vec2 db = vec2(0.0); float h = 0.0, D = 0.0, wf = 0.0, edge = 0.0, lip = 0.0, R = 0.0, vor = 0.0, own = 0.0, wall = 0.0, saw = 0.0, s = 0.0, stp = 0.0, den = 0.0, dD = 0.0, sum = 0.0, e = 1.0, i = 0.0; int look = 0; // 0 on its way, 1 to 5 looking round for the light
  vec2 drift = uTTop * rd.y / H; float flare = abs(rd.y) * (uTShape.x * 4.0 + uTR.y * 1.6) / H; bool plain = uTRot.w < 0.01 && uEye < 0.01;
  // The same for any funnel, however it leans. The small ones and the second lean ways of their own.
  float sure = 0.85 / (1.0 + abs(rd.y) * (length(uTTop) * 1.25 + uTShape.x * 4.0 + uTR.y * 1.6) / H);
  // Every time round asks for the shape of the storm exactly once, be it on the way or to find the light where the ray has arrived. Rays side by side are worked out in step:
  // whenever one of them stopped to look round, all the others would stand and wait.
  for (int turns = 0; turns < 260; turns++){
    vec3 w = at;
    if (look == 0){
      if (t > tD && lid.a > 0.0){ L += T * lid.a * lid.rgb; T *= 1.0 - lid.a; lid.a = 0.0; if (T < 0.6) gHit = min(gHit, tD); } // the deck hangs in front of the rest
      if (t > t1 || T < 0.015 || i >= n) break;
      w = p = ro + rd * t;
    } else w += look == 1 ? vec3(e, 0, 0) : look == 2 ? vec3(0, e, 0) : look == 3 ? vec3(0, 0, e) : look == 4 ? m * 62.0 : vec3(sunH.x, 0.05, sunH.y) * 130.0;
    float v = body(w, look == 0 ? max(rd.y, 0.0) : 0.0);
    if (look == 0){
      D = v; h = p.y - uTPos.y; wf = gFun; edge = gEdge * (1.0 - gFun); lip = gLip; R = gRf; vor = gVor; own = gOwn; wall = gWall; float safe = gSafe;
      float mn = mix(2.6 + t * 0.0075, 0.7 + t * 0.0035 + R * 0.02 * (1.0 - vor), wf) * q * (1.0 + 1.5 * i / n); i++;
      float fringe = (8.0 + 0.24 * min(R, 100.0)) * uLife.w, reach = mix(46.0 * (1.0 - 0.6 * uForm.x) * (1.0 + 0.5 * gRag), R * 0.22 + 4.0 + fringe, wf); // how far lumps may stand out from the smooth shape
      vec2 od = p.xz - uTPos.xz - uTTop * leanOf(clamp(h / H, 0.0, 1.0)); float dist = length(od) + 0.001, gapD = uTR.w > 0.01 && (rd.y < 0.0 || h < uTShape.w * 1.5) ? max(dist - uTShape.z * 1.75, (h - uTShape.w * 1.4) * 0.7) : 1e4; // a ray that is over the dust and climbing never meets it again
#ifdef TWIN
      bool two = false; vec2 S = uTShape.zw;
      if (uTwin.w > 0.4){ vec2 o2 = p.xz - uTPos.xz - uTwin.xy, S2 = vec2(uTwin.z * 2.5 + 6.0, 24.0); float r2 = length(o2) + 0.001, gap2 = max(r2 - S2.x * 1.75, (h - S2.y * 1.4) * 0.7); if (gap2 < gapD){ two = true; gapD = gap2; od = o2; dist = r2; S = S2; } } // and that round the second one
#endif
      if (min(D - reach, gapD) > mn){
        float off = D - reach, far = plain && off > mn ? stride(rd.xz, drift, flare, clamp(h / H, 0.0, 1.0), clamp((h + off * 1.89 * rd.y) / H, 0.0, 1.0)) : h < H - 175.0 ? sure : 1.0;
        float go = h < H - 175.0 ? off * far : min(off * far, max(safe - reach * 1.2, off * 0.42)); if (h < H - 175.0 && tc < 1e8 && t < tc) go = min(go, max(tc - t, mn));
#ifdef TWIN
        if (gTwo < 1e3) go = min(go, max((gTwo - R * 0.3) * sure, mn)); // thin, and leaning: easily stepped over
#endif
        was = max(mn, min(go, gapD * 0.7)) * (first ? 0.7 + 0.4 * j : 1.0); t += was; first = false; continue;
      }
      first = false;
      s = 1e3; stp = max(mn, min(D - reach, 40.0) * 0.6); den = 0.0; g = vec3(0.0);
      if (D < reach){
        s = skin(p, t, D, g);
        // It has stepped through the skin of the cloud: back to where that is. Shaded wherever the step happened to end, it would show rings like the grain of wood.
        if (!met && T > 0.9){ float back = min(-s * 0.9, was * 0.85); if (back > 1.0 && wf < 0.6){ met = true; was = 0.0; t -= back; continue; } met = met || s < 0.0; }
        float w = mix(5.0 + t * 0.005 + 16.0 * edge * (1.0 - uForm.x), 1.6 + R * 0.10, wf) + t * gPix * 1.5;
        den = smoothstep(w * 0.5, -w, s) * mix(0.13, 0.62 / (1.0 + R * 0.026), wf);
        // Funnels that have not fully condensed fade out in rags above the ground. Toward the edge of what is drawn, cloud thins into the deck.
        if (wf > 0.5 && uTRot.z < 0.98) den *= mix(max(own, smoothstep(-0.02, 0.22, h / H - (1.0 - uTRot.z) * 0.62 + (D - s) / (R + 10.0) * 0.25)), 1.0, smoothstep(0.6, 0.9, h / H));
        den *= mix(smoothstep(1.0, 0.72, length(p.xz - c) / Rc), 1.0, wf) * mix(1.0, uLife.z, wf);
        if (uLife.w > 0.01 && wf > 0.35 && s > -1.5 && uEye < 0.01 && h < H * 0.96){ // what is torn off it
          float low = uTRot.z > 0.98 ? 1.0 : max(own, smoothstep(-0.05, 0.12, h / H - (1.0 - uTRot.z) * 0.62));
          den += shred(max(s, 0.0), h, t, fringe) * 0.30 * wf * uLife.z * low * min(1.0, uLife.w * 1.6) * smoothstep(0.96, 0.8, h / H);
        }
        den *= 1.0 - smoothstep(1180.0, 1450.0, h) * (1.0 - wf); // up there it goes over into the anvil
        // From inside, the wall is a thick bank of cloud rather than a skin.
        if (uEye > 0.01){ den *= mix(1.0, 0.30, uEye); }
        stp = s > 0.0 ? clamp(s * 0.55, mn, max(mn, mix(30.0, 4.0 + t * 0.006 + 0.3 * s, step(0.35, wf)))) : mn * (0.8 + 0.4 * j);
      }
#ifndef TWIN
      vec2 S = uTShape.zw;
#endif
      db = gapD < mn * 2.0 ? skirt(h, od, dist, log2(max(t * gPix * 128.0, 1e-6)), l1, sunH, S) : vec2(0.0);
#ifdef TWIN
      if (two) db.x *= smoothstep(0.4, 0.95, uTwin.w);
#endif
      dD = db.x * 0.046 * uLife.y * (uEye > 0.01 ? mix(1.0, 0.8 * smoothstep(0.5, 0.95, dist / max(R, 24.0)), uEye) : 1.0); if (db.x > 0.0) stp = min(stp, max(mn, uTShape.z * 0.19 * q));
      // Close to the lens the air stays clear enough to see the truck, or being inside it is just a brown screen.
      { float near = smoothstep(9.0, 70.0, t); near *= near; den *= near; dD *= near; }
      sum = den + dD; if (sum <= 0.0003){ t += stp; was = stp; continue; }
      // The smooth shape's slope, how shut in the spot is, and whether something stands between it and the light. Once does for a stretch of cloud,
      // but not for the next funnel behind the one just brushed past: lit the way that one's edge is, it would show as a bright line along it.
      if (den > 0.0003 && (distance(p, at) > 40.0 + t * 0.05 || (gWho != saw && T > 0.15))){ at = p; saw = gWho; e = mix(9.0, 3.0 + R * 0.05, wf); look = 1; continue; }
    } else {
      if (look == 1) b.x = v; else if (look == 2) b.y = v; else if (look == 3){ b.z = v; G = (b - D) / e; m = normalize(G + 1e-5); }
      else if (look == 4) ao = clamp(0.30 + 0.72 * (v - D) / 62.0, 0.0, 1.0); else sun = 0.25 + 0.75 * smoothstep(-20.0, 75.0, v - max(D, 0.0) * 0.5);
      if (++look < 6) continue;
      look = 0;
    }
    vec3 col = vec3(0.0);
    if (den > 0.0003){
      gEdge = edge; gLip = lip; m = normalize(G + g + 1e-5); float fw = wf * smoothstep(1.0, 0.76, h / H); // where it runs into the cloud it is lit as cloud is
      gDim = (1.0 - edge) * (1.0 - fw) * (1.0 - uEye);
      col = stormLight(m, mix(mix(ao, max(ao, 0.75), vor), 0.45 + 0.5 * clamp(h / (H + 200.0), 0.0, 1.0), uEye), mix(sun * (1.0 - 0.72 * wall), 0.7, max(vor, uEye)), clamp((s - D) * -mix(0.011, 0.62 / (4.0 + R * 0.12), fw), -0.5, 0.6), sunH);
      if (uEye > 0.01) col *= mix(1.0, clamp(1.0 - (s - D) * 0.045, 0.45, 1.9) * (1.0 + 0.7 * smoothstep(H * 0.7, H + 100.0, h)), uEye);
      // It is dark against the open sky and pale against the rain, as they are in pictures: the eye goes by what is beside it, and in between it would get lost in both.
      col *= mix(1.0, mix(0.56, 1.42, gBack), fw * (1.0 - uEye));
      // Dust is drawn up into the lowest part of a funnel and stains it.
      col = mix(col, gDirt * (0.35 + 0.65 * clamp(0.5 + 0.5 * dot(m.xz, sunH), 0.0, 1.0)), wf * 0.55 * smoothstep(uTShape.w * 1.5, 0.0, h));
      if (uFlash > 0.001) col += vec3(0.72, 0.79, 1.08) * uFlash * mix(exp(-pow(length(p.xz - (ro.xz + uFlashDir.xz * 1300.0)) / 900.0, 2.0)) * (0.12 + 0.5 * max(0.0, dot(m.xz, flashH) * 0.5 + 0.5)), 0.05 + 0.10 * max(0.0, dot(m.xz, flashH)), wf);
      if (uGlow.w > 0.001){
        // Lightning inside shines through the high, thin parts. The low, thick middle stays dark.
        vec2 e = (p.xz - uGlow.xz) / uGlow.y; float low = 1.0 - smoothstep(-60.0, 420.0, h - uCell.y); col += vec3(0.62, 0.68, 1.0) * uGlow.w * exp(-dot(e, e)) * (0.05 + 0.5 * (1.0 - low) + 0.35 * edge) * (1.0 - wf);
      }
    }
    col = mix(col, gDirt * mix(0.3, 1.0, db.y * db.y), dD / sum);
    // Power flashes light the funnel, the dust and the base from below.
    if (arcs()) col += mix(vec3(0.8), gDirt * 2.2, dD / sum) * min(arcLight(p, normalize(G + g + 1e-5), 0.45) * 4.0, vec3(1.6));
    col = mix(col, hz, mix(1.0 - exp(-pow(t * 0.00026, 1.5)), (1.0 - exp(-t * uFog * 0.5)) * 0.6, wf));
    float al = 1.0 - exp(-sum * stp); L += T * al * col; quick += T * al * max(wf, dD / sum); T *= 1.0 - al; if (T < 0.6) gHit = min(gHit, t);
    t += stp; was = stp;
  }
  // A ray skimming along just under the base can run out of steps before it gets there. It is cloud all the same, not a hole.
  if (sky && t < t1 && T > 0.02 && rd.y > 0.006 && uEye < 0.01){
    float tb = (uCell.y + 40.0 + uTPos.y - ro.y) / rd.y; if (tb < t1){
      vec2 e = ro.xz + rd.xz * tb - c; float m = airN(vec3(turn(e, uTime * 0.04) * 0.0016, 0.3)).r, k = length(e) / uCell.z;
      float al = smoothstep(1.15, 0.85, k + (m - 0.5) * 0.4) * (1.0 - smoothstep(0.2, 0.8, uForm.x)) * smoothstep(-20.0, 60.0, slot(e, length(e), m, atan(e.y, e.x))); gEdge = smoothstep(0.35, 1.25, k); gLip = 0.0; gDim = 1.0 - gEdge;
      L += T * al * mix(stormLight(normalize(vec3((m - 0.5) * 2.0, -1.0, 0.2)), 0.8, 0.7, 0.0, sunH), hz, 1.0 - exp(-pow(tb * 0.00026, 1.5))); T *= 1.0 - al; if (T < 0.6) gHit = min(gHit, tb);
    }
  }
  return vec4(L, T);
}

/** Rain curtains swinging around behind the wall cloud: x how thick, y how bright the streak. */
float curtain(vec3 ro, vec3 rd, float R, float spin, bool far, float maxT){
  vec2 c = uTPos.xz + uTTop * 0.6, o = ro.xz - c; float a = dot(rd.xz, rd.xz), b = dot(o, rd.xz), q = b * b - a * (dot(o, o) - R * R); if (q < 0.0) return 0.0;
  float t = (-b + (far ? 1.0 : -1.0) * sqrt(q)) / a; if (t < 0.0 || t > maxT) return 0.0;
  vec3 p = ro + rd * t; float y = (p.y - uTPos.y) / uCell.y; if (y > 1.3) return 0.0;
  vec2 d = (p.xz - c) / R; float th = atan(d.y, d.x) - y * 0.35, hook = smoothstep(-0.55, 0.75, dot(d, uRainDir)); hook = max(hook, uBands.y * smoothstep(-0.35, 0.7, dot(d, turn(uRainDir, -1.35))));
  // Whole turns, so the seam behind the storm stays closed.
  float w = th * 0.15915494, m = airN(vec3(w * 2.0 + uTime * spin, 0.21, uTime * 0.012)).r, s = airN(vec3(w * 14.0 + uTime * spin * 7.0, y * 0.9 + uTime * 0.55, 0.63)).r;
  // Seen from inside the ring its pattern is squeezed into a hard line, so there it goes by direction alone.
  float in1 = far ? smoothstep(1.35, 0.95, length(o) / R) : 0.0, near = far ? mix(1.0, smoothstep(0.1, 1.3, t / R), in1) : 1.0;
  return mix(smoothstep(0.42, 0.68, m + (hook - 0.55) * 0.5), 0.8 * smoothstep(-0.1, 0.95, dot(normalize(rd.xz), uRainDir)), in1) * near * (0.12 + 1.30 * smoothstep(0.30, 0.68, s)) * smoothstep(1.3, 1.0, y) * exp(-t * uFog * 0.6) * smoothstep(0.02, 0.85, q / (a * R * R)); // thin out toward the sides: there the ring's pattern is squeezed into upright lines
}

void still(){
  gE = normalize(uRainDir); gEa = atan(gE.y, gE.x); gArm = turn(gE, 0.95); gLean = turn(gE, -1.37); gRim = turnRate(uCell.z);
  gA40 = mod(uTime * 0.040, 6.2831853); gT40 = vec2(cos(gA40), sin(gA40)); gT85 = vec2(cos(uTime * 0.085), sin(uTime * 0.085));
}
void main(){
  still();
  vec2 at = vUv + uShift; float depth = texelFetch(uDepth, spotOf(gl_FragCoord.xy, uPx, uShift, vec2(textureSize(uDepth, 0))), 0).r;
  vec3 far = worldAt(at, 1.0);
  vec3 rd = normalize(far - uCam);
  float j = ign(gl_FragCoord.xy + 5.588 * mod(uFrame, 8.0));
  float maxT = 30000.0;
  phase(52.0, gP1, gQ1); phase(25.0, gP2, gQ2); phase(11.0, gP3, gQ3);
  gPix = length(dFdy(rd));
  gDirt = mix(vec3(dot(uSoil, vec3(0.3, 0.6, 0.1))), uSoil, 0.66) * vec3(0.61, 0.58, 0.56);
  // One funnel, one tone: pale only where all of it stands before the rain, so it is asked at its side away from the rain. It drifts a little from one side to the other.
  // Told for every pixel, the edge of the rain would show as a seam down the funnel.
  { vec2 e = normalize(uRainDir), m = normalize(uTPos.xz + uTTop * 0.35 - e * (uTR.y * 0.7 + 12.0) - uCam.xz + 1e-3); gBack = clamp(smoothstep(0.34, 0.86, behind(uCam, vec3(m.x, 0.0, m.y))) + 0.30 * dot(normalize(rd.xz + 1e-4) - m, e), 0.0, 1.0); }
  gDark = dot(uCloudDark, vec3(0.3, 0.6, 0.1)) * mix(vec3(1.0), uZenith / max(dot(uZenith, vec3(0.3, 0.6, 0.1)), 0.01), 0.6); // what is in shade is lit by the sky overhead, and that is blue
  // Everything in the air is lit by this sky, so it takes on the sky's hue: plain grey under a green sky looks purple.
  { vec3 a = uHorizon * 0.5 + uCloudLight * 0.5; gHue = mix(vec3(1.0), a / max(dot(a, vec3(0.3, 0.6, 0.1)), 0.01), 0.10); gDirt *= gHue; }
  bool sky = depth >= 1.0;
  if (!sky) maxT = length(worldAt(at, depth) - uCam);
  float bell = 0.0, tA = 1e9, tD = 1e9, quick; vec4 dk = vec4(0.0), lid = vec4(0.0); vec2 mid = uTPos.xz + uTTop; bool out1 = length(uCam.xz - mid) > uCell.z;
  if (sky){
    tA = anvilAt(uCam, rd, bell);
    // Standing under the outer deck, it hides what is above and beyond it.
    if (out1){ dk = deck(uCam, rd, tD); lid = vec4(dk.rgb, dk.a * smoothstep(1.0, 1.45, length(uCam.xz + rd.xz * tD - mid) / uCell.z)); }
  }
  float tC = 1e9, over = lid.a; vec4 f = storm(uCam, rd, maxT, sky, j, tA, lid, tD, quick); vec3 L = f.rgb; float T = f.a, solid = quick; vec4 wet = vec4(0.0);
  over -= lid.a; dk.a = max(0.0, dk.a - over) / max(1.0 - over, 0.001); // what of the deck has not been seen yet
  // The rain hides what lies behind it or in it, be that cloud, far country or open sky.
  if (uRain > 0.01 && uEye < 0.99 && (sky || maxT > 300.0)){
    if (!sky || T < 0.6){ vec4 rc = rainCore(uCam, rd, sky ? gHit : maxT, sky ? j : 0.5, sky ? 1.0 : 0.0, tC); rc.a *= 1.0 - uEye; L = mix(L, rc.rgb, rc.a); T *= 1.0 - rc.a; }
    // It stands behind the torn rim of the cloud too. Left out there, open sky would shine through and draw a pale line round the base.
    if (sky && T > 0.02){ wet = rainCore(uCam, rd, 1e5, j, 0.0, tC); wet.a *= 1.0 - uEye; }
  }
  // Bands of it on their way over the road, in front of the storm or behind it.
  if (uEye < 0.01) for (int i = 0; i < 2; i++){ float tB; vec4 rb = band(uBand[i], uCam, rd, maxT, tB); if (rb.a > 0.003){ if (sky && tB > gHit){ tC = min(tC, tB); wet = vec4(mix(wet.rgb, rb.rgb, rb.a / max(rb.a + wet.a * (1.0 - rb.a), 0.001)), rb.a + wet.a * (1.0 - rb.a)); } else {
    // Where it is thin it lets through what is behind it. Pale rain before dark cloud would draw an outline.
    vec3 was = L / max(1.0 - T, 0.02); rb.rgb = mix(rb.rgb, min(rb.rgb, was * 1.10 + 0.004), (1.0 - T) * smoothstep(0.95, 0.35, rb.a)); L = mix(L, rb.rgb, rb.a); T *= 1.0 - rb.a; } } }
  // A veil of rain passes in front of it now and then.
  if (uRain > 0.01 && uEye < 0.01){ float v = curtain(uCam, rd, uCell.x * 1.5, 0.035, false, maxT) * uRain * (0.12 + 0.5 * uBands.y * uBands.y); vec3 rc = haze(vec3(rd.x, 0.05, rd.z)) * mix(0.62, 0.30, smoothstep(0.02, 0.45, rd.y)) + uCloudLight * 0.16; L = mix(L, rc, v); T *= 1.0 - v; } // in the shade of the base, the more the higher up
  // Wrapped in rain: sheets of it, thicker with distance, until the funnel is a darker patch that comes and goes.
  if (uVeil > 0.01){
    float az = atan(rd.x, rd.z) * 0.15915494, n = airN(vec3(az * 14.0 + uTime * 0.03, rd.y * 0.5 + uTime * 0.05, uTime * 0.05)).r, st = airN(vec3(az * 82.0 + rd.y * 2.0, rd.y * 0.8 + uTime * 0.8, 0.4)).r;
    float v = uVeil * (1.0 - exp(-min(maxT, 900.0) / 75.0)) * clamp(0.70 + 0.55 * (n - 0.35), 0.0, 0.97) * smoothstep(0.95, 0.35, rd.y);
    vec3 rc = haze(vec3(rd.x, 0.05, rd.z)) * (0.62 + 0.3 * st); L = mix(L, rc, v); T *= 1.0 - v; solid = max(solid, v);
  }
  if (sky){
    if (T > 0.02){
      vec3 bg = haze(rd) + strip(rd);
      {
        if (!out1) dk = deck(uCam, rd, tD);
        vec4 an = anvil(uCam, rd, tA, bell); bg = mix(bg, an.rgb, an.a);
        {
          // Layers of cloud one behind the other out there, laid out as flat sheets are, with the light coming in under them: bright and warm along the horizon, grey and broken higher up.
          float k = clearing(uCam, rd); if (k > 0.01){
            vec2 q = normalize(rd.xz) * (0.9 / (max(rd.y, 0.0) + 0.05)) + uTime * 0.006; float m = airN(vec3(q * 0.11, 0.35)).r * 0.58 + airN(vec3(q * 0.37, 0.7)).r * 0.28 + airN(vec3(q * 1.27, 0.2)).r * 0.14;
            float shut = smoothstep(0.40, 0.62, m + rd.y * 0.75 - 0.05); vec3 open = haze(vec3(rd.x, 0.03, rd.z)) * 1.22 + uHorizon * 0.16 * smoothstep(0.24, 0.0, rd.y) + strip(rd), grey = mix(uZenith * 0.75 + uCloudLight * 0.35, uHorizon * 0.62, smoothstep(0.16, 0.0, rd.y) * 0.5);
            bg = mix(bg, mix(open, grey * (0.82 + 0.5 * m), shut * 0.9), 0.9 * k);
          }
        }
        { vec4 fk = flank(uCam, rd); bg = mix(bg, fk.rgb, fk.a); fk = shoulder(uCam, rd, tA); bg = mix(bg, fk.rgb, fk.a); }
        // The deck hides the rain beyond it, and the rain hides the deck beyond that.
        float fore = smoothstep(0.75, 1.35, tD / max(tC, 1.0)); bg = mix(bg, wet.rgb, wet.a * (1.0 - fore));
        bg = mix(bg, dk.rgb, dk.a);
        if (uRain > 0.01){
          // Thinner curtains nearer in, swinging round the back of the wall cloud.
          if (uEye < 0.01){ float v = clamp(curtain(uCam, rd, uCell.x * 1.25, 0.05, true, 1e9) * 0.75 + curtain(uCam, rd, uCell.x * 2.1, 0.03, true, 1e9) * 0.6, 0.0, 0.92) * min(1.0, uRain * (0.35 + 2.1 * uBands.y)); bg = mix(bg, uCore * 1.05 + uHorizon * 0.06, v); }
        }
        bg = mix(bg, wet.rgb, wet.a * fore);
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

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
uniform mat4 uInvViewProj;
uniform vec3 uCam;
uniform float uFrame;
uniform vec3 uDust;
uniform float uSkySteps;
uniform float uFunnelSteps;
uniform vec4 uGlow; // lightning inside the cloud: x z where, w how bright, y how wide
uniform vec4 uTwin; // second funnel: xy offset of its foot from the first one's, z radius, w strength
uniform sampler3D uStormN;
vec4 gWind; // xy: the two winding phases, z: first one's share, w: 1 / length(vec2(z, 1 - z))
vec3 gDirt; // the dust, greyed by the cloud's shade
float gPix; // width of a pixel one metre away
vec3 gHue; vec3 gDark; // the cloud's dark shade with half its blue taken out, or a funnel in shadow looks violet beside a yellow sky
float gCol; // how much of the last cloud sample was the funnel's collar
${GLSL_STORM}
${GLSL_HAZE}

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
  d -= turn(normalize(uRainDir), -1.37) * max(yy, 0.0) * 0.34; // leaning downwind, away from you
  float r = length(d), L = uTower.z, ph = floor(uForm.z + 0.5) * atan(q.y, q.x) * 0.15915494 + 0.35 + (n - 0.5) * 36.0 / L; // whole turns only, or it shows a seam
  float lev = yy / L + ph, i = floor(lev), f = lev - i, own = (fract(sin(i * 12.99) * 437.5) - 0.5) * (1.0 - min(1.0, uForm.z * 1.5));
  float own1 = (fract(sin((i + 1.0) * 12.99) * 437.5) - 0.5) * (1.0 - min(1.0, uForm.z * 1.5)), b = sqrt(max(0.0, 1.0 - pow(abs(2.0 * f - 1.0), 3.0))) - 1.0;
  float y0 = mix(yy, (i + 0.5 - ph) * L, 0.9), R0 = towerR(y0, n) + uTower.w * (0.6 * b + own), R1 = towerR(y0 + L * 0.9, n) + uTower.w * (own1 - 0.35);
  // Either this plate's rim, or the bottom of the next one sticking out over it.
  float rim = r - R0, under = max(r - R1, (1.0 - f) * L), s = min(rim, under);
  lip = rim < under ? 0.55 + 0.5 * b + 0.35 * (f - 0.4) : -0.62;
  float ring = 7.0 * sin(r * 0.06 + atan(q.y, q.x)) + (n - 0.5) * 30.0;
  float bot = -yy + ring + 0.04 * r; if (bot > s) lip = -0.35 + 0.02 * ring;
  return smax(s * 0.88, bot, 0.3 * L);
}

/** Signed distance to the cloud surface, negative inside. safe is how far a ray climbing at up may go; form is x wall cloud, y ledge lip, z distance out. */
float cell(vec3 p, vec2 c, float up, bool fine, out float safe, out vec3 form, out float s0){
  float y = p.y - uTPos.y, H = uTR.z;
  vec2 d = p.xz - c; float r = length(d), k = r / uCell.z;
  // Rigid rotation for each part, so hours of play never wind the noise into threads.
  vec2 qb = turn(d, uTime * 0.058);
  float n = texture(uNoise3, vec3(qb * 0.00071, y * 0.0009 + 0.2 + uTime * 0.0045)).r;
  float x = r / LEDGE - atan(qb.y, qb.x) * 0.15915494 + (n - 0.5) * 2.4, f = fract(x);
  float out1 = max(0.0, r - uCell.x * 0.8);
  // On the rain side the base does not end: it runs on as the deck the rain falls from (see deck()).
  vec2 e = normalize(uRainDir); float al = dot(d, e), ws = rainSide(al, r, n);
  float edge = smoothstep(0.72, 1.28, k + (n - 0.5) * 0.3) * (1.0 - ws);
  float rise = 34.0 * smoothstep(0.0, 260.0, out1);
  float B = uCell.y + out1 * mix(0.12, 0.05, ws) + rise * (smoothstep(0.5, 0.95, f) - f) + (n - 0.55) * 95.0 + edge * edge * 1500.0;
  float sB = B - y, sH = sB, lip = 0.0;
  // The other kind of base, and the notch cut into either.
  if (uForm.x > 0.01){ float sP = tower(d, y - uCell.y, qb, n, lip); sB = uForm.x > 0.99 ? sP : mix(sB, sP, uForm.x); sH = mix(sH, sP * (up + 0.3), uForm.x); }
  float cut = slot(d, r, n); sB = smax(sB, -cut, 70.0);
  // Wall cloud: a lowered, lopsided drum with a torn underside.
  vec2 qw = qb; float nw = 0.5; float sW;
  if (r > uCell.x * 1.45 + 265.0 && uEye <= 0.01) {
    sW = r - (uCell.x * 1.45 + 205.0);
  } else {
    qw = turn(d, uTime * 0.24);
    nw = texture(uNoise3, vec3(qw * 0.0021, y * 0.0024 + 0.6 - uTime * 0.014)).r;
    float hy = clamp((y - H) / (uCell.y - H), 0.0, 1.4), th = atan(qw.y, qw.x);
    float RW = uCell.x * (0.9 + 0.09 * sin(th + 0.6) + (nw - 0.5) * 0.75) + 70.0 * hy * hy * hy + 11.0 * sin(y * 0.105 + th + nw * 5.0);
    float bot = H - 74.0 + (nw - 0.55) * 100.0 + 66.0 * min(r / uCell.x, 1.4);
    sW = max(r - RW, bot - y);
  }
  // Tail cloud: a ragged low arm fed from the rain side.
  float u = clamp((al - uCell.x * 0.6) / uCell.w, 0.0, 1.0);
  float sd = dot(d, vec2(-e.y, e.x)) + 210.0 * u * u, thick = mix(105.0, 46.0, u);
  float tailBox = max(uCell.x * 0.4 - al, al - uCell.x * 0.6 - uCell.w);
  float tailD = (length(vec2(sd / mix(1.9, 3.2, u), y - mix(H + 60.0, H + 105.0, u))) - thick) * 0.8;
  float tailMin = max(tailD - 26.0, tailBox);
  float sT = tailMin;
  if (tailMin < 65.0) {
    float nt = texture(uNoise3, vec3((p.xz + e * uTime * 34.0) * 0.0043, y * 0.006 + uTime * 0.02)).r;
    sT = max(tailD + (nt - 0.5) * 52.0, tailBox);
  }
  // The feeder arm: a long low band running in from the warm side, smooth and flat, curving into the base.
  if (uBands.x > 0.02){
    vec2 ea = turn(e, 0.95); float aa = dot(d, ea), ub = clamp((aa - uCell.x * 0.5) / 1500.0, 0.0, 1.0), ac = dot(d, vec2(-ea.y, ea.x)) - 330.0 * ub * ub;
    float ta = mix(74.0, 26.0, ub) * uBands.x, bd = (length(vec2(ac / mix(2.6, 3.6, ub), y - (uCell.y - 6.0 + 60.0 * ub))) - ta) * 0.62;
    bd = max(bd, max(uCell.x * 0.5 - aa, aa - uCell.x * 0.5 - 1500.0)); if (bd < 60.0) bd += (n - 0.5) * 60.0; sT = min(sT, bd); tailMin = min(tailMin, bd - 30.0);
  }
  // The funnel grows out of the wall cloud through a collar that flares upward and round into it, hidden inside the funnel at its lower end.
  float sC = 1e3, col = 0.0;
  if (y > H - 190.0 && y < uCell.y && r < uTR.y * 2.6 + 260.0 && uEye < 0.99){
    float v = clamp((y - H + 190.0) / 230.0, 0.0, 1.0), Rf = funnelRadius(min(y, H));
    sC = length(p.xz - funnelCenter(min(y, H))) - Rf * mix(0.72, 1.04, smoothstep(0.0, 0.5, v)) - (24.0 + 60.0 * min(1.0, uTR.y / 90.0)) * v * v * v + (nw - 0.5) * 34.0 * v;
    sC = max(sC * 0.8, H - 185.0 - y) + uEye * 400.0;
    col = smoothstep(70.0, 0.0, sC) * smoothstep(1.05, 0.45, v);
  }
  float s = smin(smin(smin(sB, sW, 60.0), sC, 74.0), sT, 30.0);
  s0 = s;
  if (fine && s < 55.0){
    float m = smoothstep(1.3, 0.7, r / uCell.x);
    vec2 qf = m >= 0.5 ? qw : qb;
    float e2 = texture(uNoise3, vec3(qf * 0.0063, y * 0.0085 - uTime * 0.055)).r, calm = 1.0 - 0.72 * col;
    calm *= 1.0 - 0.74 * uForm.x * (1.0 - 0.45 * m); s += (e2 - 0.5) * mix(62.0, 96.0, m) * calm;
    // Rounded heads on the billows, then the crinkles on those.
    if (abs(s) < 48.0){
      s -= (texture(uStormN, vec3(qf * 0.0098, y * 0.0125 - uTime * 0.085)).b - 0.5) * mix(46.0, 62.0, m) * calm;
      if (abs(s) < 26.0) s -= (texture(uStormN, vec3(qf * 0.031, y * 0.036 - uTime * 0.22)).b - 0.5) * mix(17.0, 22.0, m) * calm;
    }
  }
  // Under the finale the middle opens onto the sky.
  if (uEye > 0.01) {
    float eye = 70.0 + 0.16 * y - r + (nw - 0.5) * 60.0;
    s0 = mix(s0, max(s0, eye), uEye);
    s = mix(s, max(s, eye), uEye);
  }
  safe = min(max(sH, uForm.x > 0.99 ? sB * (up + 0.3) : -1e3) / (up + 0.3), min(min(max(sW, 0.0), max(sC, 0.0) + 4.0), max(sT, 0.0) + 8.0) / 1.05);
  form = vec3(smoothstep(20.0, -20.0, sW - max(sB, 0.0) * 0.2), rise / 34.0 * (smoothstep(0.35, 0.62, f) * smoothstep(1.0, 0.8, f) - 0.75 * smoothstep(0.86, 1.0, f) - 0.75 * smoothstep(0.16, 0.0, f)), k * (1.0 - 0.72 * ws)); gCol = col;
  // A plate's lip is pale and the crease under it dark. The tower gets lighter with height, out from under itself, and so do the sides of the notch.
  form.y = mix(form.y, lip * 1.25, uForm.x); form.z = mix(form.z, 0.30 + clamp((y - uCell.y) / 620.0, 0.0, 1.0) * 0.95, uForm.x); form.z = max(form.z, 0.95 * smoothstep(90.0, 0.0, cut));
  return s;
}

/** The shade where funnel and wall cloud meet, used by both so neither shows where it ends. */
vec3 wallShade(float lit){ return mix(1.0, 0.66, smoothstep(110.0, 230.0, uTR.y)) * mix(gDark * 0.62, uCloudLight * 0.62, clamp(lit * 0.52 + 0.03, 0.0, 1.0)) + uHorizon * 0.012 * lit * step(uTR.y, 230.0); } // times gHue

vec4 clouds(vec3 ro, vec3 rd, float j){
  if (rd.y < 0.006) return vec4(0.0, 0.0, 0.0, 1.0);
  vec2 c = uTPos.xz + uTTop; float Rc = 0.0;
  float t0 = max(0.0, (uTPos.y + uTR.z - 185.0 - ro.y) / rd.y), t1 = (uTPos.y + mix(1750.0, 2150.0, uForm.x) - ro.y) / rd.y;
  // Nothing outside the storm's own cylinder.
  { vec2 o = ro.xz - c; float R = max(uCell.z * mix(1.45, 1.0, uForm.x), max(uCell.x + uCell.w + 60.0, max(uBands.x > 0.02 ? uCell.x * 0.5 + 1560.0 : 0.0, uForm.x > 0.01 ? uTower.x + uTower.y + 620.0 : 0.0))), a = dot(rd.xz, rd.xz), b = dot(o, rd.xz), q = b * b - a * (dot(o, o) - R * R);
    if (q < 0.0) return vec4(0.0, 0.0, 0.0, 1.0); q = sqrt(q); t0 = max(t0, (-b - q) / a); t1 = min(t1, (-b + q) / a); Rc = R; }
  if (t1 <= t0) return vec4(0.0, 0.0, 0.0, 1.0);
  float T = 1.0, t = t0; vec3 L = vec3(0.0), hz = haze(vec3(rd.x, 0.02, rd.z));
  // Low light reaching in under the storm from the open side.
  vec3 l1 = normalize(vec3(uSunDir.x, -0.32, uSunDir.z));
  bool hit = false;
  for (float i = 0.0; i < uSkySteps * (1.0 + 0.8 * uForm.x); i++){
    if (t > t1 || T < 0.02) break;
    vec3 p = ro + rd * t; float safe, sf2, s0, s0Unused; vec3 fm, f2;
    float s = cell(p, c, rd.y, true, safe, fm, s0), mn = (9.0 + t * 0.011) * (1.0 - 0.42 * uForm.x), collar = gCol;
    if (s > 0.0){ t += max(mn, min(safe * 0.8, 520.0)) * (hit ? 1.0 : 0.75 + 0.35 * j); continue; }
    hit = true;
    // Toward the edge of that cylinder it thins away into the deck, or the edge shows as a straight line down the sky.
    float dn = smoothstep(0.0, 34.0, -s) * smoothstep(1.0, 0.72, length(p.xz - c) / Rc), st = mn * (0.75 + 0.5 * j);
    float nl = clamp((cell(p + l1 * 42.0, c, rd.y, false, sf2, f2, s0Unused) - s0) / 42.0, -1.0, 1.0);
    float y = p.y - uTPos.y, rim = smoothstep(0.35, 1.25, fm.z), lit = nl * 0.5 + 0.5; lit *= lit;
    vec3 col = mix(uCloudDark * 0.6, uCloudLight * 0.9, clamp(lit * (0.22 + 0.85 * rim) + 0.03, 0.0, 1.0));
    col += uHorizon * (0.015 + 0.22 * rim) * lit;
    // Creases go dark and billows catch the light.
    col *= clamp(1.0 - (s - s0) * 0.021, 0.45, 1.6);
    col *= 1.0 + fm.y * 0.5 * (1.0 - fm.x);
    // Darkest up under the base, where the wall cloud meets it.
    col *= mix(1.0, 0.55 + 0.5 * lit, fm.x) * mix(1.0, 0.72, smoothstep(0.6, 0.0, fm.z) * (1.0 - fm.x));
    col = mix(col, wallShade(lit) * gHue, 0.75 * collar);
    if (uFlash > 0.001) {
      float fl = uFlash * exp(-pow(length(p.xz - (ro.xz + uFlashDir.xz * 1300.0)) / 900.0, 2.0));
      col += vec3(0.75, 0.8, 1.1) * fl * (0.12 + 0.6 * lit);
    }
    if (uGlow.w > 0.001) {
      vec2 q = (p.xz - uGlow.xz) / uGlow.y;
      // It shines through the high, thin parts first. The low, thick middle stays dark, so the cloud over the funnel never washes out into sky.
      float over = length(p.xz - uTPos.xz - uTTop), low = 1.0 - smoothstep(-60.0, 420.0, y - uCell.y);
      col += vec3(0.62, 0.68, 1.0) * uGlow.w * exp(-dot(q, q)) * (0.04 + 0.95 * lit * lit + 0.45 * (1.0 - low)) * (1.0 - 0.72 * low * (1.0 - smoothstep(uCell.x * 0.9, uCell.x * 2.6 + 160.0, over)));
    }
    col = mix(col, hz, 1.0 - exp(-pow(t * 0.00026, 1.5)));
    float a = 1.0 - exp(-dn * st * 0.045);
    L += T * a * col; T *= 1.0 - a; t += st;
  }
  // A ray skimming along just under the base can run out of steps before it gets there. It is cloud all the same, not a hole.
  if (t < t1 && T > 0.02){
    float tb = (uCell.y + 40.0 + uTPos.y - ro.y) / rd.y, B = 0.0; if (tb < t1){
      vec2 q = ro.xz + rd.xz * tb, d = q - c; float n = texture(uNoise3, vec3(turn(d, uTime * 0.058) * 0.0016, 0.3)).r, k = length(d) / uCell.z;
      float a = smoothstep(1.15, 0.85, k + (n - 0.5) * 0.4) * (1.0 - smoothstep(0.2, 0.8, uForm.x)) * smoothstep(-20.0, 60.0, slot(d, length(d), n)); vec3 col = mix(uCloudDark * 0.6, uCloudLight * 0.62, clamp(0.08 + 0.75 * (n - 0.32) + 0.12 * k, 0.0, 1.0));
      L += T * a * mix(col, hz, 1.0 - exp(-pow(tb * 0.00026, 1.5))); T *= 1.0 - a;
    }
  }
  return vec4(L, T);
}

// The rest of the storm: the cloud over the rain, joined to the rotating base and reaching out for miles. Too big to march, so its underside is
// found as a bumpy ceiling: guess the height, see how low the cloud hangs there, guess again.
float ceil1(vec2 q, vec2 d, out float n, out float b){
  n = texture(uNoise3, vec3(q * 0.00036, 0.27 + uTime * 0.002)).r; b = texture(uNoise3, vec3(q * 0.0013, 0.61 - uTime * 0.006)).r;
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
  q = sqrt(q); float t0 = max(0.0, (-b - q) / a), t1 = min((-b + q) / a, tD); if (t1 <= t0) return vec4(0.0);
  float tau = 0.0, st = 0.0, ice = 0.0; vec2 hc = c - e * R * 0.5;
  for (int i = 0; i < 4; i++){
    float t = mix(t0, t1, (float(i) + 0.5) * 0.25); vec3 p = ro + rd * t; float y = p.y - uTPos.y; vec2 g = p.xz + vec2(0.24, -0.1) * y; // it slants with the wind as it falls
    float r = length(p.xz - c) / R, m = texture(uNoise3, vec3(g * 0.00085 + uTime * 0.003, 0.4)).r, f = textureLod(uStormN, vec3(g * 0.0072, y * 0.0009 + uTime * 0.085), max(0.0, log2(t * gPix * 0.0072 * 128.0))).r;
    float dn = smoothstep(1.0, 0.35, r + (m - 0.5) * 0.9) * (0.22 + 1.9 * smoothstep(0.38, 0.62, m)) * (0.4 + 1.2 * f);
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
  return r > uCell.z * 2.2 ? 0.0 : smoothstep(30.0, -70.0, slot(d, r, texture(uNoise3, vec3(turn(d, uTime * 0.058) * 0.00071, 0.6)).r));
}

// The anvil, a mile and a half up: smooth streaks near the storm, hanging mammatus pouches further out, open sky past its edge.
vec4 anvil(vec3 ro, vec3 rd){
  if (rd.y < 0.03) return vec4(0.0);
  float t = 2300.0 / rd.y; vec2 q = ro.xz + rd.xz * t, c = uTPos.xz + uTTop, d = q - c; float r = length(d);
  vec2 g = q + vec2(uTime * 38.0, uTime * 13.0);
  float n = texture(uNoise3, vec3(g * 0.00013, 0.35)).r, cov = 1.0 - smoothstep(uStormR * 0.75, uStormR * 1.2, r + (n - 0.5) * 2600.0);
  if (cov < 0.01) return vec4(0.0);
  vec2 sh = normalize(uSunDir.xz);
  float a0 = texture(uNoise3, vec3(g * 0.00055, 0.8)).r, m0 = texture(uNoise3, vec3(g * 0.00042, 0.11)).g, m1 = texture(uNoise3, vec3((g + sh * 150.0) * 0.00042, 0.11)).g;
  float a1 = texture(uNoise3, vec3(turn(g, 0.5) * vec2(0.0002, 0.0011), 0.5)).r, pouch = smoothstep(0.47, 0.66, n + 0.02), lit = clamp(0.5 + (m1 - m0) * 1.25 * pouch + (a0 - 0.5) * 0.55 + (a1 - 0.5) * 0.7, 0.0, 1.0);
  vec3 col = mix(uCloudDark * 1.2 + uCloudLight * 0.2, uCloudLight * 0.92, lit) + uHorizon * 0.12 * lit * smoothstep(0.2, 1.0, r / uStormR);
  col *= 1.0 - 0.16 * pouch * (1.0 - m0);
  col += vec3(0.7, 0.78, 1.05) * uFlash * 0.25 * (0.3 + max(0.0, dot(rd, uFlashDir)));
  return vec4(mix(col, haze(rd), 1.0 - exp(-pow(t * 0.00012, 1.7))), cov);
}

// The funnel's skin. Height above and below a plain cone is read from noise that turns with the wind, so the ray can find the real surface,
// stop on it, and light every bulge and groove from the side the light is on. Everything here turns counter-clockwise seen from above, like its parent.
float lodAt(float t, float f){ return max(0.0, log2(t * gPix * f * 128.0)); }
vec2 unwind(vec2 d, float a){ float c = cos(a), s = sin(a); return vec2(c * d.x - s * d.y, s * d.x + c * d.y); }
float gSub; // how far inside a suction vortex
vec2 skinCoarse(vec2 d, float h, float R, float sc, float ph, float lodA, float lodB, out vec2 q){
  // The narrow parts spin faster than the wide ones, but only for a few turns before starting over, or the pattern winds itself into a screw thread.
  // Air goes round and up, so its streaks climb the way it turns: rising to the right on the near side. Wound the other way it reads as clockwise.
  q = unwind(d, uTRot.x * 0.3 + ph * 34.0 / (R + 34.0) + h * 0.017);
  float a = textureLod(uStormN, vec3(q * sc, h * sc * 0.5 - uTime * 0.07), lodA).r;
  float b = textureLod(uStormN, vec3(q * sc * 2.7, h * sc * 1.7 - uTime * 0.16) + 0.37, lodB).b;
  return vec2(a, b) - 0.5;
}
float skinFine(vec2 q, float h, float lodF1, float lodF2){
  // Close to, shreds a few metres across show up on top.
  float near = max(0.0, 1.0 - lodF1), x = near > 0.0 ? near * 0.34 * (textureLod(uStormN, vec3(q * 0.105, h * 0.044 - uTime * 0.5) + 0.8, lodF1 + 1.8).b - 0.5) : 0.0;
  // Small rolls of cloud, broken up by thin grooves that run around with the wind.
  return x + textureLod(uStormN, vec3(q * 0.030, h * 0.014 - uTime * 0.2) + 0.1, lodF1).b * 0.62
       + textureLod(uStormN, vec3(q * 0.045, h * 0.010 - uTime * 0.17) + 0.6, lodF2).g * 0.38 - 0.5;
}
/** Distance to the skin using precomputed funnelCenter/funnelRadius, skipping fine groove fetches when well outside the surface. */
float skinCore(vec2 pxz, float h, vec2 c, vec2 d, float r, float R, float baseLod, float softMargin, bool fine, out vec3 k){
  float sc = 1.0 / (R * 2.2 + 50.0);
  float lsc = baseLod + log2(sc);
  float lodA = max(0.0, lsc), lodB = max(0.0, lsc + 1.432959);
  vec2 q1 = vec2(0.0), q2 = vec2(0.0);
  vec2 kxy = vec2(0.0);
  if (gWind.z > 0.02) kxy += gWind.z * skinCoarse(d, h, R, sc, gWind.x, lodA, lodB, q1);
  if (gWind.z < 0.98) kxy += (1.0 - gWind.z) * skinCoarse(d, h, R, sc, gWind.y, lodA, lodB, q2);
  kxy *= gWind.w;
  float foot = smoothstep(80.0, 0.0, h);
  float s = r - R * (1.0 + 0.34 * kxy.x + (0.13 + 0.35 * foot) * kxy.y);
  float kz = 0.0;
  float fineAmp = min(R * 0.12, 6.0);
  bool nearSub = uTRot.w > 0.01 && h < 240.0 && r < uTR.x * 1.9 + 34.0 + softMargin;
  bool wantFine = fine && (s < fineAmp * 0.72 + softMargin || nearSub);
  if (wantFine){
    float lodF1 = max(0.0, baseLod - 5.058894), lodF2 = max(0.0, baseLod - 4.473931);
    if (gWind.z > 0.02) kz += gWind.z * skinFine(q1, h, lodF1, lodF2);
    if (gWind.z < 0.98) kz += (1.0 - gWind.z) * skinFine(q2, h, lodF1, lodF2);
    kz *= gWind.w;
    s -= fineAmp * kz;
  }
  k = vec3(kxy, kz);
  // Suction vortices, where windAt has them: narrow at the ground, wider and leaning back into the parent higher up.
  gSub = 0.0;
  if (uTRot.w > 0.01 && h < 240.0 && r < uTR.x * 1.9 + 34.0 + softMargin){
    float u = h / 240.0, hf = 1.0 - smoothstep(0.5, 1.0, u), sd = 1e3; vec2 dl = unwind(d, u * 0.7) / (1.0 - 0.35 * u * u);
    for (int i = 0; i < 6; i++){
      vec4 q = uSub[i]; if (q.w < 0.02) continue;
      vec2 e = dl - q.xy; e += vec2(sin(h * 0.045 - uTime * 3.0 + float(i) * 2.0), cos(h * 0.038 - uTime * 2.6 + float(i))) * (1.0 + 6.0 * u);
      sd = min(sd, length(e) - q.z * (0.2 + 0.75 * u) * q.w * (0.4 + 0.6 * hf) * (1.0 + 0.5 * k.y + 0.4 * k.z));
    }
    gSub = smoothstep(5.0, -1.0, sd) * hf; s = smin(s, sd, 8.0);
  }
  return s;
}
/** Coarse skin probe at an arbitrary offset position (used for directional lighting normal). */
float skinProbe(vec3 p, float baseLod){
  float h = p.y - uTPos.y;
  vec2 c = funnelCenter(h), d = p.xz - c;
  float r = length(d) + 0.001, R = funnelRadius(h);
  vec3 k;
  return skinCore(p.xz, h, c, d, r, R, baseLod, 0.0, false, k);
}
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

vec4 tornado(vec3 ro, vec3 rd, float maxT, float j){
  if (uTR.w < 0.01) return vec4(0.0, 0.0, 0.0, 1.0);
  float H = uTR.z;
  float Rb = max(uTR.y * 2.1, uTShape.z * 1.5) + uTShape.x;
  // Bounding capsule in xz: covers the base and the leaning top.
  vec2 mid = uTPos.xz + uTTop * 0.5;
  float RB = Rb + length(uTTop) * 0.5;
  vec2 o = ro.xz - mid;
  float a = dot(rd.xz, rd.xz), b = dot(o, rd.xz), disc = b * b - a * (dot(o, o) - RB * RB);
  if (disc < 0.0) return vec4(0.0, 0.0, 0.0, 1.0);
  float sq = sqrt(disc), t0 = max(0.0, (-b - sq) / a), t1 = min(maxT, (-b + sq) / a);
  if (rd.y > 0.0) t1 = min(t1, (uTPos.y + H - ro.y) / rd.y);
  if (t1 <= t0) return vec4(0.0, 0.0, 0.0, 1.0);
  float T = 1.0, n = uFunnelSteps, t = t0, q = 48.0 / n, nl = 0.0, probeT = -1e9; vec3 L = vec3(0.0), hz = haze(vec3(rd.x, 0.0, rd.z));
  vec3 l1 = normalize(vec3(uSunDir.x, 0.3, uSunDir.z)); vec2 sunH = normalize(uSunDir.xz);
  vec2 flashH = normalize(uFlashDir.xz + 1e-5);
  bool first = true, seen = false;
  // How far a ray may safely go on the level distance alone: the funnel leans, snakes and flares, so a climbing ray meets it sooner.
  float sure = 0.85 / (1.0 + abs(rd.y) * (length(uTTop) * 1.15 + uTShape.x * 4.0 + uTR.y * 1.6) / H);
  for (float i = 0.0; i < n; i++){
    if (t > t1 || T < 0.015) break;
    vec3 p = ro + rd * t;
    float h = p.y - uTPos.y, th = clamp(h / H, 0.0, 1.0), R0 = funnelRadius(h); vec2 c0 = funnelCenter(h), o0 = p.xz - c0; float dist = length(o0) + 0.001;
    float mn = (0.7 + t * 0.0035 + R0 * 0.02) * q * (1.0 + 2.0 * i / n);
    // Clear air: how far to the cone at its fattest, and to the dust.
    float gapF = dist - R0 * 1.36 - 4.0, gapD = max(dist - uTShape.z * 1.75, (h - uTShape.w * 1.4) * 0.7);
    if (uTRot.w > 0.01) if (h < 250.0) gapF = min(gapF, dist - uTR.x * 1.9 - 30.0);
    if (min(gapF, gapD) > mn * 2.0){
      float shut = -(dot(rd.xz - rd.y * (funnelCenter(h + 1.0) - c0), o0 / dist) - rd.y * (funnelRadius(h + 1.0) - R0));
      float go = max(sure, shut > 0.25 ? min(0.75 / shut, 3.0) : 1.2);
      t += max(mn, min(gapF * go, gapD * 0.7)) * (first ? 0.7 + 0.4 * j : 1.0); first = false; continue;
    }
    first = false;
    float baseLod = log2(max(t * gPix * 128.0, 1e-6));
    float s = 1e3, cond = 0.0, r = dist, R = R0, stp = max(mn, min(R0 * 0.4 + 6.0, uTShape.z * 0.19) * q); vec2 nrm = o0 / dist; vec3 k = vec3(0.0);
    if (gapF < mn * 2.0){
      float softMax = 2.2 + R * 0.19 + t * gPix * 1.5;
      s = skinCore(p.xz, h, c0, o0, dist, R0, baseLod, softMax, true, k);
      // Sharp lower down, dissolving into rags of ordinary cloud where it meets the wall cloud.
      float top = smoothstep(0.58, 0.98, th + k.x * 0.22), soft = mix(2.2 + R * (0.14 + 0.16 * top), 3.0, gSub) + t * gPix * 1.5;
      cond = smoothstep(soft, -soft * 1.4, s + R * 0.1 * top) * (1.0 - 0.3 * top);
      // Funnels that have not fully condensed fade out in rags above the ground.
      cond *= max(gSub, smoothstep(0.0, 0.14 + 0.16 * (1.0 - uTRot.z), th - (1.0 - uTRot.z) * 0.75 + 0.16 * uTRot.z + (k.y + 0.6 * k.x) * 0.45 * (1.0 - uTRot.z)));
      cond *= mix(pow(1.0 - smoothstep(0.58, 0.95, th + 0.34 * k.x + 0.2 * k.y), 1.0 + R * 0.017), 1.0, uEye) - 0.8 * smoothstep(0.96, 1.0, th) * uEye;
      // The eye: clear air in the middle with the wall turning around it.
      if (uEye > 0.01) cond *= mix(1.0, smoothstep(0.42, 0.80, r / max(R, 24.0) + k.y * 0.4), uEye);
      if (s > 0.0){
        float shut = -(dot(rd.xz - rd.y * (funnelCenter(h + 1.0) - c0), nrm) - rd.y * (funnelRadius(h + 1.0) - R0));
        float go = max(sure, shut > 0.25 ? min(0.75 / shut, 3.0) : 1.2);
        stp = min(max(stp, s * sure), max(mn, s * go));
      } else if (cond > 0.02) stp = mn * 1.1;
      // From inside, the wall is a thick bank of cloud rather than a skin: soft, and never stepped over in one go, or it shows contour lines.
      if (uEye > 0.01 && r < R){ cond *= mix(1.0, 0.09, uEye); stp = mix(stp, max(mn, max(R * 0.028, (0.3 * R - r) * 0.6)), uEye); }
    }
    vec2 db = gapD < mn * 2.0 ? skirt(h, o0, dist, baseLod, l1, sunH) : vec2(0.0);
    float dF = cond * cond * (0.75 / (1.0 + mix(R, 12.0, gSub) * 0.028)) * uTR.w, dD = db.x * 0.032 * uTR.w * (uEye > 0.01 ? mix(1.0, smoothstep(0.42, 0.8, r / max(R, 24.0)), uEye) : 1.0), dens;
    // Close to the lens the air stays clear enough to see the truck, or being inside it is just a brown screen.
    { float near = smoothstep(9.0, 70.0, t); near *= near; dF *= near; dD *= near; dens = dF + dD; }
    if (dens > 0.0004){
      vec3 cc = vec3(0.0);
      if (dF > 0.0004){
        // Which way does the skin face here? One more look a little nearer the light tells.
        if (uEye < 0.99 && (!seen || (s > -4.0 && T > 0.15 && t - probeT > 2.0 + R * 0.05))){ seen = true; probeT = t; float e = 2.5 + R * 0.075; float sc = s + min(R * 0.22, 9.0) * k.z; nl = clamp((skinProbe(p + l1 * e, baseLod) - sc) / e, -1.0, 1.0); }
        // Cloud passes light around inside itself, so a funnel shades smoothly from its bright side to its dark one, with only a hint of relief.
        float face = dot(nrm, sunH), lit = clamp(0.4 + 0.34 * face + 0.2 * nl, 0.0, 1.0);
        // Seen from inside there is no skin to face the light, so the lumps themselves carry it, brighter toward the open top.
        if (uEye > 0.01) lit = mix(lit, clamp(0.32 + 0.45 * th + 2.0 * k.x + 1.7 * k.y - 0.3 * face, 0.0, 1.0), uEye);
        // The same grey as the cloud it hangs from, a little lighter low down where the open sky reaches it.
        cc = mix(gDark * 0.62, uCloudLight * 0.52 + uHorizon * 0.05, lit) * mix(0.92, 0.58, smoothstep(0.25, 0.95, th)) * mix(1.0, 0.58, smoothstep(45.0, 170.0, R));
        float even = 1.0 - 0.5 * smoothstep(50.0, 170.0, R); cc *= clamp(1.0 + (0.36 * k.x + 0.26 * k.y + 0.22 * k.z) * even, 0.65, 1.3); // the widest show hardly any relief
        // Going up it takes on the shade of the wall cloud it grows out of.
        cc = mix(cc, wallShade(lit * lit * 1.25) * clamp(1.0 + (0.42 * k.x + 0.32 * k.y + 0.2 * k.z) * even, 0.65, 1.35), smoothstep(0.30, 0.74, th) * (1.0 - uEye));
        // Thin edges let the bright sky behind them through.
        cc += uHorizon * 0.07 * smoothstep(-R * 0.16, 1.0, s) * (1.0 - smoothstep(0.2, 0.66, th));
        cc = mix(cc, gDirt / gHue * (0.35 + 0.6 * lit) * (1.0 + 0.6 * k.y + 0.4 * k.z), (1.0 - smoothstep(0.0, 0.34, th + k.x * 0.25)) * 0.6);
      }
      cc *= gHue; vec3 dc = gDirt * mix(0.3, 1.0, db.y * db.y);
      vec3 col = mix(cc, dc, dD / dens);
      if (uFlash > 0.001) col += vec3(0.7, 0.78, 1.05) * uFlash * (0.25 + 0.75 * max(0.0, dot(nrm, flashH))) * 0.16 * (1.0 - 0.7 * smoothstep(0.4, 0.85, th));
      float al = 1.0 - exp(-dens * stp);
      col = mix(col, hz, (1.0 - exp(-t * uFog * 0.5)) * 0.6);
      L += T * al * col;
      T *= 1.0 - al;
    }
    t += stp;
  }
  return vec4(L, T);
}

// The second, smaller funnel. A plain tapered tube with its own dust, close enough to the parent to lean into it.
vec4 twin(vec3 ro, vec3 rd, float maxT, float j, out float at){
  at = 1e9; if (uTwin.w < 0.01) return vec4(0.0, 0.0, 0.0, 1.0);
  float H = uTR.z, r0 = uTwin.z; vec2 foot = uTPos.xz + uTwin.xy, top = uTPos.xz + uTTop + uTwin.xy * 0.55, mid = (foot + top) * 0.5;
  float R = length(top - foot) * 0.5 + r0 * 6.5 + 26.0; vec2 o = ro.xz - mid;
  float a = dot(rd.xz, rd.xz), b = dot(o, rd.xz), q = b * b - a * (dot(o, o) - R * R); if (q < 0.0) return vec4(0.0, 0.0, 0.0, 1.0);
  q = sqrt(q); float t0 = max(0.0, (-b - q) / a), t1 = min(maxT, (-b + q) / a); if (rd.y > 0.0) t1 = min(t1, (uTPos.y + H - ro.y) / rd.y);
  if (t1 <= t0) return vec4(0.0, 0.0, 0.0, 1.0);
  at = max(0.0, -b / a); float T = 1.0, t = t0; vec3 L = vec3(0.0), hz = haze(vec3(rd.x, 0.0, rd.z)); vec2 sunH = normalize(uSunDir.xz); float mn = max(1.2, r0 * 0.2 + t0 * 0.0035); t += mn * j;
  for (float i = 0.0; i < uFunnelSteps * 0.6; i++){
    if (t > t1 || T < 0.02) break;
    vec3 p = ro + rd * t; float h = p.y - uTPos.y, k = clamp(h / H, 0.0, 1.0), wv = sin(k * 3.1416);
    vec2 c = mix(foot, top, k * k * (3.0 - 2.0 * k)) + wv * r0 * 1.8 * vec2(cos(-k * 7.0 - uTime * 1.5), sin(-k * 6.0 - uTime * 1.2)), d = p.xz - c;
    float r = length(d), rr = r0 * (0.75 + 2.6 * pow(k, 1.6)), stp = max(mn, (min(r - rr * 1.3, max(r - r0 * 3.6, h - 46.0))) * 0.6);
    if (r > rr * 1.65 && (h > 62.0 || r > r0 * 5.2)){ t += stp; continue; }
    vec2 s = turn(d, uTime * 3.1 + h * 0.03);
    vec3 np = vec3(s * 0.4 / (rr + 8.0), h * 0.006 - uTime * 0.3); float nf = 0.4 / (rr + 8.0);
    float n = textureLod(uStormN, np, lodAt(t, nf)).r * 0.6 + textureLod(uStormN, np * 2.9 + 0.3, lodAt(t, nf * 2.9)).b * 0.4;
    float reach = smoothstep(0.0, 0.2, k - (1.0 - uTwin.w) * 0.9 + 0.12 * uTwin.w);
    float cn = (1.0 - smoothstep(0.82, 1.04, r / rr + (n - 0.5) * 1.1)) * reach * (1.0 - smoothstep(0.88, 1.0, k));
    float db = (1.0 - smoothstep(0.3, 1.0, r / (r0 * 3.2) + (n - 0.5) * 1.3)) * (1.0 - smoothstep(0.2, 1.0, h / 40.0 + (n - 0.5) * 0.8)) * uTwin.w;
    float den = cn * 0.26 + db * 0.05;
    if (den > 0.0005){
      float lam = r > 0.01 ? dot(d / r, sunH) * 0.5 + 0.5 : 0.5; vec3 cc = mix(uCloudDark * 0.7, uCloudLight * 0.6 + uHorizon * 0.08, lam * 0.5 + 0.1) * (0.62 + 0.76 * n);
      vec3 col = mix(cc, gDirt * (0.35 + 0.8 * lam) * (0.5 + n), db * 0.05 / den); col = mix(col, hz, (1.0 - exp(-t * uFog * 0.8)) * 0.8);
      float al = 1.0 - exp(-den * stp); L += T * al * col; T *= 1.0 - al;
    }
    t += stp;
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
  float w = th * 0.15915494, m = texture(uNoise3, vec3(w * 2.0 + uTime * spin, 0.21, uTime * 0.012)).r, s = texture(uNoise3, vec3(w * 14.0 + uTime * spin * 7.0, y * 0.9 + uTime * 0.55, 0.63)).r;
  // Seen from inside the ring its pattern is squeezed into a hard line, so there it goes by direction alone.
  float in1 = far ? smoothstep(1.35, 0.95, length(o) / R) : 0.0, near = far ? mix(1.0, smoothstep(0.1, 1.3, t / R), in1) : 1.0;
  return mix(smoothstep(0.42, 0.68, m + (hook - 0.55) * 0.5), 0.8 * smoothstep(-0.1, 0.95, dot(normalize(rd.xz), uRainDir)), in1) * near * (0.35 + 1.1 * s) * smoothstep(1.05, 0.7, y) * exp(-t * uFog * 0.6) * smoothstep(0.0, 0.55, sqrt(q / a) / R); // thin out toward the sides, or the ring shows a hard edge
}

void main(){
  float depth = texture(uDepth, vUv).r;
  vec3 far = worldAt(vUv, 1.0);
  vec3 rd = normalize(far - uCam);
  float j = ign(gl_FragCoord.xy + 5.588 * mod(uFrame, 8.0));
  float maxT = 30000.0;
  { float a = fract(uTRot.x / 9.0), b = fract(a + 0.5), z = 1.0 - abs(2.0 * a - 1.0); gWind = vec4(a * 9.0 - 4.5, b * 9.0 - 4.5, z, inversesqrt(z * z + (1.0 - z) * (1.0 - z))); }
  gPix = length(dFdy(rd));
  gDirt = mix(vec3(dot(uDust, vec3(0.3, 0.6, 0.1))), uDust, 0.72) * vec3(0.60, 0.63, 0.50);
  gDark = mix(vec3(dot(uCloudDark, vec3(0.3, 0.6, 0.1))), uCloudDark, 0.25) * vec3(0.95, 1.03, 0.95);
  // Everything in the air is lit by this sky, so it takes on the sky's hue: plain grey under a green sky looks purple.
  { vec3 a = uHorizon * 0.5 + uCloudLight * 0.5; gHue = mix(vec3(1.0), a / max(dot(a, vec3(0.3, 0.6, 0.1)), 0.01), 0.42); gDirt *= gHue; }
  bool sky = depth >= 1.0;
  if (!sky) maxT = length(worldAt(vUv, depth) - uCam);
  vec4 f = tornado(uCam, rd, maxT, j);
  { float at; vec4 g = twin(uCam, rd, maxT, j, at); if (g.a < 0.999) f = at < length(uTPos.xz - uCam.xz) ? vec4(g.rgb + g.a * f.rgb, f.a * g.a) : vec4(f.rgb + f.a * g.rgb, f.a * g.a); }
  vec3 L = f.rgb;
  float T = f.a, solid = 1.0 - f.a;
  // A veil of rain passes in front of it now and then.
  if (uRain > 0.01 && uEye < 0.01){ float v = curtain(uCam, rd, uCell.x * 1.5, 0.035, false, maxT) * uRain * (0.12 + 0.5 * uBands.y * uBands.y); vec3 rc = haze(vec3(rd.x, 0.05, rd.z)) * 0.8 + uCloudLight * 0.12; L = mix(L, rc, v); T *= 1.0 - v; }
  // Wrapped in rain: sheets of it, thicker with distance, until the funnel is a darker patch that comes and goes.
  if (uVeil > 0.01){
    float az = atan(rd.x, rd.z), n = texture(uNoise3, vec3(az * 2.2 + uTime * 0.03, rd.y * 0.5 + uTime * 0.05, uTime * 0.05)).r, st = texture(uNoise3, vec3(az * 13.0 + rd.y * 2.0, rd.y * 0.8 + uTime * 0.8, 0.4)).r;
    float v = uVeil * (1.0 - exp(-min(maxT, 900.0) / 75.0)) * clamp(0.70 + 0.55 * (n - 0.35), 0.0, 0.97) * smoothstep(0.95, 0.35, rd.y);
    vec3 rc = haze(vec3(rd.x, 0.05, rd.z)) * (0.62 + 0.3 * st); L = mix(L, rc, v); T *= 1.0 - v; solid = max(solid, v);
  }
  if (sky){
    if (T > 0.02){
      vec4 cl = clouds(uCam, rd, j);
      vec3 bg = haze(rd);
      if (cl.a > 0.02){
        float tD; vec4 an = anvil(uCam, rd), dk = deck(uCam, rd, tD); bg = mix(bg, an.rgb, an.a); { vec4 fk = flank(uCam, rd); bg = mix(bg, fk.rgb, fk.a); }
        // Clear air behind the notch.
        bg = mix(bg, haze(vec3(rd.x, 0.12, rd.z)) * 1.12 + uHorizon * 0.12, 0.62 * slotAt(uCam, rd));
        bg = mix(bg, dk.rgb, dk.a);
        if (uRain > 0.01){
          if (uEye < 0.99){ vec4 rc = rainCore(uCam, rd, tD); bg = mix(bg, rc.rgb, rc.a * (1.0 - uEye)); }
          // Thinner curtains nearer in, swinging round the back of the wall cloud.
          if (uEye < 0.01){ float v = clamp(curtain(uCam, rd, uCell.x * 1.25, 0.05, true, 1e9) * 0.75 + curtain(uCam, rd, uCell.x * 2.1, 0.03, true, 1e9) * 0.6, 0.0, 0.92) * min(1.0, uRain * (0.6 + 0.9 * uBands.y)); bg = mix(bg, uCloudDark * 1.7 + uHorizon * 0.13 + uZenith * 0.1, v); }
        }
      }
      if (uGlow.w > 0.001){ vec2 q = normalize(uGlow.xz - uCam.xz); bg += vec3(0.6, 0.66, 1.0) * uGlow.w * 0.22 * pow(max(0.0, dot(normalize(rd.xz), q)), 14.0) * smoothstep(0.7, 0.0, rd.y); }
      L += T * (cl.rgb + cl.a * bg);
    }
    // For open sky the last channel tells the frame blend how much of this pixel is funnel, which moves too fast to average for long.
    T = solid;
  }
  outColor = vec4(L, T);
}
`;

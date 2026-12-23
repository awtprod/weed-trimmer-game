import { GLSL_STORM } from './shared';

/** Horizon haze colour in a direction. Used both by the sky and by distance fog so they always match. */
export const GLSL_HAZE = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSunCol;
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
uniform vec2 uRainDir;
vec3 haze(vec3 rd){
  float up = clamp(rd.y, 0.0, 1.0);
  float s = max(0.0, dot(normalize(rd.xz + 1e-4), normalize(uSunDir.xz)));
  vec3 c = uHorizon * (0.62 + 0.55 * s * s);
  c = mix(c, uZenith, pow(up, 0.42));
  c += uSunCol * 0.35 * pow(max(0.0, dot(rd, uSunDir)), 24.0);
  float core = smoothstep(0.25, 0.95, dot(normalize(rd.xz + 1e-4), uRainDir)) * uRain;
  c = mix(c, uCloudDark * 1.6 + uHorizon * 0.10, core * 0.85);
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
// Which of two half-overlapping copies of the winding noise this pixel looks at, see main().
float gPhase;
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
const float LEDGE = 185.0;
float smin(float a, float b, float k){ float h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }
vec2 turn(vec2 d, float a){ float c = cos(a), s = sin(a); return vec2(c * d.x - s * d.y, s * d.x + c * d.y); }

/** Signed distance to the cloud surface, negative inside. safe is how far a ray climbing at up may go; form is x wall cloud, y ledge lip, z distance out. */
float cell(vec3 p, vec2 c, float up, bool fine, out float safe, out vec3 form){
  float y = p.y - uTPos.y, H = uTR.z;
  vec2 d = p.xz - c; float r = length(d), k = r / uCell.z;
  // Rigid rotation for each part, so hours of play never wind the noise into threads.
  vec2 qb = turn(d, uTime * 0.058);
  float n = texture(uNoise3, vec3(qb * 0.00071, y * 0.0009 + 0.2 + uTime * 0.0045)).r;
  float x = r / LEDGE + atan(qb.y, qb.x) * 0.15915494 + (n - 0.5) * 2.4, f = fract(x);
  float out1 = max(0.0, r - uCell.x * 0.8);
  float edge = smoothstep(0.72, 1.28, k + (n - 0.5) * 0.3);
  float rise = 34.0 * smoothstep(0.0, 260.0, out1);
  float B = uCell.y + out1 * 0.12 + rise * (smoothstep(0.5, 0.95, f) - f) + (n - 0.55) * 95.0 + edge * edge * 1500.0;
  float sB = B - y;
  // Wall cloud: a lowered, lopsided drum with a torn underside.
  vec2 qw = turn(d, uTime * 0.24);
  float nw = texture(uNoise3, vec3(qw * 0.0021, y * 0.0024 + 0.6 - uTime * 0.014)).r;
  float hy = clamp((y - H) / (uCell.y - H), 0.0, 1.4), th = atan(qw.y, qw.x);
  float RW = uCell.x * (0.9 + 0.09 * sin(th + 0.6) + (nw - 0.5) * 0.75) + 70.0 * hy * hy * hy + 11.0 * sin(y * 0.105 + th + nw * 5.0);
  float bot = H - 74.0 + (nw - 0.55) * 100.0 + 66.0 * min(r / uCell.x, 1.4);
  float sW = max(r - RW, bot - y);
  // Tail cloud: a ragged low arm fed from the rain side.
  vec2 e = normalize(uRainDir); float al = dot(d, e), u = clamp((al - uCell.x * 0.6) / uCell.w, 0.0, 1.0);
  float sd = dot(d, vec2(-e.y, e.x)) + 210.0 * u * u, thick = mix(105.0, 46.0, u);
  float nt = texture(uNoise3, vec3((p.xz + e * uTime * 34.0) * 0.0043, y * 0.006 + uTime * 0.02)).r;
  float sT = max((length(vec2(sd / mix(1.9, 3.2, u), y - mix(H + 60.0, H + 105.0, u))) - thick) * 0.8 + (nt - 0.5) * 52.0, max(uCell.x * 0.4 - al, al - uCell.x * 0.6 - uCell.w));
  float s = smin(smin(sB, sW, 60.0), sT, 30.0);
  if (fine){
    float m = smoothstep(1.3, 0.7, r / uCell.x), e2 = texture(uNoise3, vec3(mix(qb, qw, step(0.5, m)) * 0.0063, y * 0.0085 - uTime * 0.055)).r;
    s += (e2 - 0.5) * mix(62.0, 96.0, m);
    if (abs(s) < 45.0) s += (texture(uNoise3, vec3(mix(qb, qw, step(0.5, m)) * 0.019, y * 0.024 - uTime * 0.17)).r - 0.5) * mix(34.0, 52.0, m);
  }
  // Under the finale the middle opens onto the sky.
  if (uEye > 0.01) s = mix(s, max(s, 70.0 + 0.16 * y - r + (nw - 0.5) * 60.0), uEye);
  safe = min(sB / (up + 0.3), min(max(sW, 0.0), max(sT, 0.0) + 8.0) / 1.05);
  form = vec3(smoothstep(20.0, -20.0, sW - max(sB, 0.0) * 0.2), rise / 34.0 * (smoothstep(0.35, 0.62, f) * smoothstep(1.0, 0.8, f) - 0.75 * smoothstep(0.86, 1.0, f) - 0.75 * smoothstep(0.16, 0.0, f)), k);
  return s;
}

vec4 clouds(vec3 ro, vec3 rd, float j){
  if (rd.y < 0.006) return vec4(0.0, 0.0, 0.0, 1.0);
  vec2 c = uTPos.xz + uTTop;
  float t0 = max(0.0, (uTPos.y + uTR.z - 130.0 - ro.y) / rd.y), t1 = (uTPos.y + 1750.0 - ro.y) / rd.y;
  // Nothing outside the storm's own cylinder.
  { vec2 o = ro.xz - c; float R = max(uCell.z * 1.45, uCell.x + uCell.w + 60.0), a = dot(rd.xz, rd.xz), b = dot(o, rd.xz), q = b * b - a * (dot(o, o) - R * R);
    if (q < 0.0) return vec4(0.0, 0.0, 0.0, 1.0); q = sqrt(q); t0 = max(t0, (-b - q) / a); t1 = min(t1, (-b + q) / a); }
  if (t1 <= t0) return vec4(0.0, 0.0, 0.0, 1.0);
  float T = 1.0, t = t0; vec3 L = vec3(0.0), hz = haze(vec3(rd.x, 0.02, rd.z));
  // Low light reaching in under the storm from the open side.
  vec3 l1 = normalize(vec3(uSunDir.x, -0.32, uSunDir.z));
  bool hit = false;
  for (float i = 0.0; i < uSkySteps; i++){
    if (t > t1 || T < 0.02) break;
    vec3 p = ro + rd * t; float safe, sf2; vec3 fm, f2;
    float s = cell(p, c, rd.y, true, safe, fm), mn = 9.0 + t * 0.011;
    if (s > 0.0){ t += max(mn, min(safe * 0.8, 520.0)) * (hit ? 1.0 : 0.75 + 0.35 * j); continue; }
    hit = true;
    float dn = smoothstep(0.0, 34.0, -s), st = mn * (0.75 + 0.5 * j);
    float s0 = cell(p, c, rd.y, false, sf2, f2), nl = clamp((cell(p + l1 * 42.0, c, rd.y, false, sf2, f2) - s0) / 42.0 + 0.0, -1.0, 1.0);
    float y = p.y - uTPos.y, rim = smoothstep(0.35, 1.25, fm.z), lit = nl * 0.5 + 0.5; lit *= lit;
    vec3 col = mix(uCloudDark * 0.6, uCloudLight * 0.9, clamp(lit * (0.22 + 0.85 * rim) + 0.03, 0.0, 1.0));
    col += uHorizon * (0.015 + 0.22 * rim) * lit;
    // Creases go dark and billows catch the light.
    col *= clamp(1.0 - (s - s0) * 0.021, 0.45, 1.6);
    col *= 1.0 + fm.y * 0.5 * (1.0 - fm.x);
    // Darkest up under the base, where the wall cloud meets it.
    col *= mix(1.0, 0.55 + 0.5 * lit, fm.x) * mix(1.0, 0.72, smoothstep(0.6, 0.0, fm.z) * (1.0 - fm.x));
    float fl = uFlash * exp(-pow(length(p.xz - (ro.xz + uFlashDir.xz * 1300.0)) / 900.0, 2.0));
    col += vec3(0.75, 0.8, 1.1) * fl * (0.12 + 0.6 * lit);
    { vec2 q = (p.xz - uGlow.xz) / uGlow.y; col += vec3(0.72, 0.76, 1.15) * uGlow.w * exp(-dot(q, q)) * (0.25 + 1.1 * lit + 0.5 * smoothstep(0.0, 500.0, y - uCell.y)); }
    col = mix(col, hz, 1.0 - exp(-pow(t * 0.00026, 1.5)));
    float a = 1.0 - exp(-dn * st * 0.045);
    L += T * a * col; T *= 1.0 - a; t += st;
  }
  return vec4(L, T);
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
  float pouch = smoothstep(0.42, 0.62, n + 0.06), lit = clamp(0.42 + (m1 - m0) * 2.6 * pouch + (a0 - 0.5) * 0.9, 0.0, 1.0);
  vec3 col = mix(uCloudDark * 1.35, uCloudLight * 1.05, lit) + uHorizon * 0.16 * lit * smoothstep(0.2, 1.0, r / uStormR);
  col *= 1.0 - 0.3 * pouch * (1.0 - m0);
  col += vec3(0.7, 0.78, 1.05) * uFlash * 0.25 * (0.3 + max(0.0, dot(rd, uFlashDir)));
  return vec4(mix(col, haze(rd), 1.0 - exp(-pow(t * 0.00012, 1.7))), cov);
}

// Density of the condensation funnel and of the debris cloud, plus the local normal for shading.
vec3 gFine;
vec2 funnel(vec3 p, out float rel, out vec2 nrm, out float detail){
  float h = p.y - uTPos.y;
  vec2 c = funnelCenter(h);
  vec2 d = p.xz - c;
  float r = length(d) + 0.001;
  nrm = d / r;
  float R = funnelRadius(h);
  // The narrow parts spin faster than the wide ones, but only for a few turns before starting over, or the pattern winds itself into a screw thread.
  float tw = uTRot.x * 0.62 + gPhase * 26.0 / (R + 26.0) + h * 0.012;
  float ca = cos(tw), sa = sin(tw);
  vec2 q = mat2(ca, -sa, sa, ca) * d;
  float sc = 1.0 / (R * 2.4 + 60.0);
  vec3 np = vec3(q * sc, h * sc * 0.42 - uTime * 0.16 + gPhase * 0.11);
  // Thin streaks wrapped around the wall, looked up only where they will be seen.
  gFine = vec3(q * 0.021, h * 0.0052 - uTime * 0.19);
  float n = texture(uNoise3, np).r;
  float n2 = texture(uNoise3, np * 3.1 + 0.37).r;
  // Ribs of cloud wound around the wall like a barber pole, climbing as it turns.
  float rib = sin(atan(q.y, q.x) * 2.0 + h * 0.058 + n * 6.0) * 0.5 + 0.5;
  detail = n * 0.57 + n2 * 0.33 + rib * rib * 0.13;
  float wob = (detail - 0.52) * R * 1.05;
  rel = (r + wob) / R;
  float cond = 1.0 - smoothstep(0.80, 1.06, rel);
  // Funnels that have not fully condensed fade out above the ground.
  cond *= smoothstep(0.0, 0.16, h / uTR.z - (1.0 - uTRot.z) * 0.75 + 0.16 * uTRot.z);
  cond *= 1.0 - 0.8 * smoothstep(0.96, 1.0, h / uTR.z);
  // Suction vortices orbiting inside the wedge.
  if (uTRot.w > 0.01){
    for (int k = 0; k < 4; k++){
      float a = uTRot.x * 0.62 + float(k) * 1.5708 + sin(uTRot.x * 0.21 + float(k) * 2.4) * 0.6 + sin(h * 0.02 + float(k)) * 0.25 + h * 0.006;
      vec2 o = c + vec2(cos(a), sin(a)) * uTR.x * (0.8 + 0.3 * sin(uTRot.x * 0.17 + float(k) * 1.9));
      float rr = (9.0 + h * 0.07) * (1.0 + 0.45 * sin(uTRot.x * 0.29 + float(k) * 2.1));
      cond = max(cond, (1.0 - smoothstep(0.7, 1.15, (length(p.xz - o) + wob * 0.12) / rr)) * uTRot.w * (1.0 - smoothstep(120.0, 240.0, h)));
    }
  }
  float dr = uTShape.z * (0.72 + 0.55 * smoothstep(0.0, 1.0, h / uTShape.w));
  float dn = texture(uNoise3, vec3(q * 0.0075, h * 0.0062 - uTime * 0.11)).r;
  float dn2 = texture(uNoise3, vec3(q * 0.026, h * 0.02 - uTime * 0.2)).r;
  // Dust runs in along spiral arms and is thrown up in sheets.
  float arm = sin(atan(d.y, d.x) * 2.0 - log(r + 8.0) * 4.2 - uTRot.x * 0.9);
  float deb = (1.0 - smoothstep(0.35, 1.0, r / dr + (dn - 0.5) * 1.25 + (dn2 - 0.5) * 0.4 - 0.2 * arm * (1.0 - smoothstep(0.0, 0.7, h / uTShape.w))));
  deb *= 1.0 - smoothstep(0.25, 1.0, h / uTShape.w + (dn - 0.5) * 0.9);
  // The eye: clear air in the middle with the wall turning around it.
  float wall = mix(1.0, smoothstep(0.42, 0.80, r / max(R, 24.0) + (detail - 0.5) * 0.35), uEye);
  return vec2(cond, deb) * uTR.w * wall;
}

vec4 tornado(vec3 ro, vec3 rd, float maxT, float j){
  if (uTR.w < 0.01) return vec4(0.0, 0.0, 0.0, 1.0);
  float H = uTR.z;
  float Rb = max(uTR.y * 2.1, uTShape.z * 1.5) + uTShape.x;
  // Bounding capsule in xz: covers the base and the leaning top.
  vec2 mid = uTPos.xz + uTTop * 0.5;
  float R = Rb + length(uTTop) * 0.5;
  vec2 o = ro.xz - mid;
  float a = dot(rd.xz, rd.xz);
  float b = dot(o, rd.xz);
  float c = dot(o, o) - R * R;
  float disc = b * b - a * c;
  if (disc < 0.0) return vec4(0.0, 0.0, 0.0, 1.0);
  float s = sqrt(disc);
  float t0 = max(0.0, (-b - s) / a);
  float t1 = min(maxT, (-b + s) / a);
  if (rd.y > 0.0) t1 = min(t1, (uTPos.y + H - ro.y) / rd.y);
  if (t1 <= t0) return vec4(0.0, 0.0, 0.0, 1.0);
  float T = 1.0;
  vec3 L = vec3(0.0);
  float n = uFunnelSteps;
  float minStep = clamp((t1 - t0) / n * 0.55, 1.2, (4.0 + t0 * 0.012 + uTR.x * 0.09) * 48.0 / n);
  float t = t0 + minStep * j;
  vec2 sunH = normalize(uSunDir.xz);
  for (float i = 0.0; i < n; i++){
    if (t > t1 || T < 0.015) break;
    vec3 p = ro + rd * t;
    float rel; vec2 nrm; float det;
    vec2 d = funnel(p, rel, nrm, det);
    float h = p.y - uTPos.y;
    float dist = length(p.xz - funnelCenter(h));
    float gap = min(dist - funnelRadius(h) * 1.35, dist - uTShape.z * 1.4 + max(0.0, h - uTShape.w) * 10.0);
    float stp = max(minStep, gap * 0.6);
    float dens = d.x * 0.23 + d.y * 0.03;
    if (dens > 0.0004){
      float th = clamp(h / H, 0.0, 1.0);
      float fine = texture(uNoise3, gFine).r * 0.6 + texture(uNoise3, gFine * 2.7 + 0.2).r * 0.4;
      det = clamp(det + (fine - 0.5) * 1.05, 0.0, 1.0);
      float lam = dot(nrm, sunH) * 0.5 + 0.5;
      float edge = smoothstep(0.45, 1.0, rel);
      vec3 cc = mix(uCloudDark * 0.75, uCloudLight * 0.95 + uHorizon * 0.16, lam * lam * lam * 0.9 + 0.05);
      cc *= (0.2 + 2.5 * pow(det, 2.4)) * mix(0.62, 1.08, smoothstep(0.15, 0.85, lam));
      cc += uHorizon * 0.10 * edge * (1.0 - th);
      cc = mix(cc, uCloudDark * 0.9 + uCloudLight * 0.12, smoothstep(0.5, 0.95, th) * 0.85);
      vec3 dc = uDust * (0.30 + 0.85 * lam * lam) * (0.35 + 1.1 * det);
      cc = mix(cc, mix(cc, uDust * 1.3, 0.6), (1.0 - smoothstep(0.0, 0.24, th + (det - 0.5) * 0.18)) * 0.58);
      vec3 col = mix(cc, dc, d.y * 0.03 / max(dens, 1e-5));
      col += vec3(0.7, 0.78, 1.05) * uFlash * (0.25 + 0.75 * max(0.0, dot(nrm, normalize(uFlashDir.xz)))) * 0.16;
      float al = 1.0 - exp(-dens * stp);
      vec3 hz = haze(vec3(rd.x, 0.0, rd.z));
      col = mix(col, hz, (1.0 - exp(-t * uFog * 0.8)) * 0.8);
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
  at = max(0.0, -b / a); float T = 1.0, t = t0; vec3 L = vec3(0.0); vec2 sunH = normalize(uSunDir.xz); float mn = max(1.5, r0 * 0.4 + t0 * 0.004); t += mn * j;
  for (float i = 0.0; i < uFunnelSteps * 0.6; i++){
    if (t > t1 || T < 0.02) break;
    vec3 p = ro + rd * t; float h = p.y - uTPos.y, k = clamp(h / H, 0.0, 1.0), wv = sin(k * 3.1416);
    vec2 c = mix(foot, top, k * k * (3.0 - 2.0 * k)) + wv * r0 * 1.8 * vec2(sin(k * 7.0 - uTime * 1.5), cos(k * 6.0 - uTime * 1.2)), d = p.xz - c;
    float r = length(d), rr = r0 * (0.75 + 2.6 * pow(k, 1.6)), stp = max(mn, (min(r - rr * 1.3, max(r - r0 * 3.6, h - 46.0))) * 0.6);
    vec2 s = turn(d, uTime * 3.1 + h * 0.03);
    float n = texture(uNoise3, vec3(s * 0.55 / (rr + 8.0), h * 0.008 - uTime * 0.3)).r;
    float reach = smoothstep(0.0, 0.2, k - (1.0 - uTwin.w) * 0.9 + 0.12 * uTwin.w);
    float cn = (1.0 - smoothstep(0.75, 1.1, r / rr + (n - 0.5) * 0.7)) * reach * (1.0 - smoothstep(0.88, 1.0, k));
    float db = (1.0 - smoothstep(0.3, 1.0, r / (r0 * 3.2) + (n - 0.5) * 1.3)) * (1.0 - smoothstep(0.2, 1.0, h / 40.0 + (n - 0.5) * 0.8)) * uTwin.w;
    float den = cn * 0.17 + db * 0.05;
    if (den > 0.0005){
      float lam = r > 0.01 ? dot(d / r, sunH) * 0.5 + 0.5 : 0.5; vec3 cc = mix(uCloudDark * 0.75, uCloudLight * 0.95 + uHorizon * 0.16, lam * lam * 0.9 + 0.05) * (0.3 + 2.4 * n * n);
      vec3 col = mix(cc, uDust * (0.35 + 0.8 * lam) * (0.5 + n), db * 0.05 / den); col = mix(col, haze(vec3(rd.x, 0.0, rd.z)), (1.0 - exp(-t * uFog * 0.8)) * 0.8);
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
  vec2 d = (p.xz - c) / R; float th = atan(d.y, d.x) - y * 0.35, hook = smoothstep(-0.55, 0.75, dot(d, uRainDir));
  // Whole turns, so the seam behind the storm stays closed.
  float w = th * 0.15915494, m = texture(uNoise3, vec3(w * 2.0 + uTime * spin, 0.21, uTime * 0.012)).r, s = texture(uNoise3, vec3(w * 14.0 + uTime * spin * 7.0, y * 0.9 + uTime * 0.55, 0.63)).r;
  return smoothstep(0.42, 0.68, m + (hook - 0.55) * 0.5) * (0.35 + 1.1 * s) * smoothstep(1.05, 0.7, y) * exp(-t * uFog * 0.6) * smoothstep(0.0, 0.55, sqrt(q / a) / R); // thin out toward the sides, or the ring shows a hard edge
}

void main(){
  float depth = texture(uDepth, vUv).r;
  vec3 far = worldAt(vUv, 1.0);
  vec3 rd = normalize(far - uCam);
  float j = ign(gl_FragCoord.xy + 5.588 * mod(uFrame, 8.0));
  float maxT = 30000.0;
  // Two copies of the winding pattern, half a cycle apart, each fading out before it winds too tight. Pixels flip between them and the frame blend mixes the two.
  { float a = fract(uTRot.x / 15.0), b = fract(a + 0.5), wa = 1.0 - abs(2.0 * a - 1.0); gPhase = (fract(j + 0.37) < wa ? a : b) * 15.0 - 7.5; }
  vec4 c = vec4(0.0, 0.0, 0.0, 1.0);
  bool sky = depth >= 1.0;
  if (!sky) maxT = length(worldAt(vUv, depth) - uCam);
  vec4 f = tornado(uCam, rd, maxT, j);
  { float at; vec4 g = twin(uCam, rd, maxT, j, at); if (g.a < 0.999) f = at < length(uTPos.xz - uCam.xz) ? vec4(g.rgb + g.a * f.rgb, f.a * g.a) : vec4(f.rgb + f.a * g.rgb, f.a * g.a); }
  vec3 L = f.rgb;
  float T = f.a, solid = 1.0 - f.a;
  // A veil of rain passes in front of it now and then.
  if (uRain > 0.01 && uEye < 0.01){ float v = curtain(uCam, rd, uCell.x * 1.5, 0.035, false, maxT) * uRain * 0.2; vec3 rc = haze(vec3(rd.x, 0.05, rd.z)) * 0.8 + uCloudLight * 0.12; L = mix(L, rc, v); T *= 1.0 - v; }
  if (sky){
    vec4 cl = T > 0.02 ? clouds(uCam, rd, j) : vec4(0.0);
    vec3 bg = haze(rd);
    { vec4 an = anvil(uCam, rd); bg = mix(bg, an.rgb, an.a); }
    // Rain shafts under the deck.
    float az = atan(rd.x, rd.z), lean = rd.y * 0.35;
    float shaft = texture(uNoise3, vec3((az + lean) * 1.7 + uTime * 0.006, 0.31, uTime * 0.012)).r * 0.6 + texture(uNoise3, vec3((az + lean) * 6.0, rd.y * 0.6 + uTime * 0.16, 0.7)).r * 0.5;
    float core = smoothstep(0.15, 0.8, dot(normalize(rd.xz), uRainDir) + (shaft - 0.55) * 0.55) * uRain;
    bg = mix(bg, uCloudDark * 1.5 + uHorizon * 0.10 + uZenith * 0.12, clamp(core * (0.55 + shaft * 0.7), 0.0, 0.95) * smoothstep(0.62, 0.12, rd.y));
    if (uRain > 0.01 && uEye < 0.01){ float v = clamp(curtain(uCam, rd, uCell.x * 1.25, 0.05, true, 1e9) * 0.75 + curtain(uCam, rd, uCell.x * 2.1, 0.03, true, 1e9) * 0.6, 0.0, 0.92) * uRain; bg = mix(bg, uCloudDark * 1.7 + uHorizon * 0.13 + uZenith * 0.1, v); }
    { vec2 q = normalize(uGlow.xz - uCam.xz); bg += vec3(0.6, 0.66, 1.0) * uGlow.w * 0.22 * pow(max(0.0, dot(normalize(rd.xz), q)), 14.0) * smoothstep(0.7, 0.0, rd.y); }
    L += T * (cl.rgb + cl.a * bg);
    // For open sky the last channel tells the frame blend how much of this pixel is funnel, which moves too fast to average for long.
    T = solid;
  }
  outColor = vec4(L, T);
}
`;

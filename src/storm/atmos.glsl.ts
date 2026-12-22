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
${GLSL_STORM}
${GLSL_HAZE}

float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }

vec3 worldAt(vec2 uv, float d){
  vec4 p = uInvViewProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}

const float BASE = 720.0;

// Cloud deck density. Noise turns around the mesocyclone, which is what makes the storm read as rotating.
float deck(vec3 p, vec2 c, out float lower){
  vec2 d = p.xz - c;
  float r = length(d);
  float swirl = 2.6 * exp(-r / 1500.0) + 0.5;
  float a = swirl * (uTime * 0.045) + 900.0 / (r + 500.0);
  float ca = cos(a), sa = sin(a);
  vec2 q = mat2(ca, -sa, sa, ca) * d;
  float n = texture(uNoise3, vec3(q * 0.00042, p.y * 0.0006 + 0.2)).r;
  float n2 = texture(uNoise3, vec3(q * 0.0019, p.y * 0.0021 - uTime * 0.004)).r;
  float bands = sin(r * 0.0105 - atan(q.y, q.x) * 2.0 + n * 7.0) * 0.5 + 0.5;
  lower = exp(-r * r / 640000.0);
  float wall = exp(-r * r / 150000.0);
  float base = BASE - lower * 150.0 - wall * 130.0 * clamp(uCover, 0.0, 1.0) + (n - 0.55) * 760.0 + (n2 - 0.5) * 230.0 - bands * 70.0 * (0.25 + lower);
  float edge = 1.0 - smoothstep(uStormR * 0.62, uStormR, r + (n - 0.5) * 2600.0);
  float cover = smoothstep(0.0, 0.25, uCover - (1.0 - n) * 0.95 * (1.0 - uCover));
  float dn = smoothstep(0.0, 130.0, p.y - base) * edge * cover;
  // Fine torn edges, only looked up where the cloud is thin enough to show them.
  if (dn > 0.01 && dn < 0.97){ float e = texture(uNoise3, vec3(q * 0.0062, p.y * 0.0075 - uTime * 0.012)).r * 0.65 + texture(uNoise3, vec3(q * 0.017, p.y * 0.019 - uTime * 0.02)).r * 0.35; dn = clamp(dn - (1.0 - dn) * (e - 0.36) * 1.9, 0.0, 1.0); }
  return dn;
}

vec4 clouds(vec3 ro, vec3 rd, float j){
  if (rd.y < 0.006) return vec4(0.0, 0.0, 0.0, 1.0);
  float t0 = (250.0 - ro.y) / rd.y;
  float t1 = (1080.0 - ro.y) / rd.y;
  t0 = max(t0, 0.0);
  t1 = min(t1, 16000.0);
  if (t1 <= t0) return vec4(0.0, 0.0, 0.0, 1.0);
  vec2 c = uTPos.xz + uTTop;
  float n = uSkySteps;
  float dt = (t1 - t0) / n;
  float T = 1.0;
  vec3 L = vec3(0.0);
  vec2 sunH = normalize(uSunDir.xz);
  for (float i = 0.0; i < n; i++){
    float t = t0 + (i + j) * dt;
    vec3 p = ro + rd * t;
    float low;
    float d = deck(p, c, low);
    if (d > 0.01){
      float x;
      float toSun = deck(p + vec3(sunH.x * 190.0, -70.0, sunH.y * 190.0), c, x);
      float lit = clamp(d - toSun, -0.45, 1.0) * 1.15 + 0.46;
      // Light leaks in under the edge of the storm, so the rim glows and the middle is dark.
      float rim = smoothstep(uStormR * 0.12, uStormR * 0.95, length(p.xz - c));
      float up = smoothstep(420.0, 900.0, p.y);
      vec3 col = mix(uCloudDark * 0.8, uCloudLight, clamp(lit * lit * (0.55 + 1.5 * rim), 0.0, 1.0));
      col += uHorizon * 0.42 * rim * rim * clamp(lit, 0.0, 1.0);
      col *= (1.0 - low * 0.45) * (0.72 + 0.5 * up);
      float fl = uFlash * exp(-pow(length(p.xz - (ro.xz + uFlashDir.xz * 2600.0)) / 1700.0, 2.0));
      col += vec3(0.75, 0.8, 1.1) * fl * 0.55 * (0.15 + lit);
      float a = 1.0 - exp(-d * dt * 0.013);
      vec3 hz = haze(vec3(rd.x, 0.0, rd.z));
      col = mix(col, hz, 1.0 - exp(-pow(t * 0.00012, 1.6)));
      L += T * a * col;
      T *= 1.0 - a;
      if (T < 0.02) break;
    }
  }
  return vec4(L, T);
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
  float ang = uTRot.x * (0.55 + 22.0 / (R + 22.0));
  float tw = ang + h * 0.010;
  float ca = cos(tw), sa = sin(tw);
  vec2 q = mat2(ca, -sa, sa, ca) * d;
  float sc = 1.0 / (R * 2.4 + 60.0);
  vec3 np = vec3(q * sc, h * sc * 0.42 - uTime * 0.09);
  // Thin streaks wrapped around the wall, looked up only where they will be seen.
  gFine = vec3(q * 0.021, h * 0.0052 - uTime * 0.13);
  float n = texture(uNoise3, np).r;
  float n2 = texture(uNoise3, np * 3.1 + 0.37).r;
  detail = n * 0.65 + n2 * 0.35;
  float wob = (detail - 0.52) * R * 1.05;
  rel = (r + wob) / R;
  float cond = 1.0 - smoothstep(0.80, 1.06, rel);
  // Funnels that have not fully condensed fade out above the ground.
  cond *= smoothstep(0.0, 0.16, h / uTR.z - (1.0 - uTRot.z) * 0.75 + 0.16 * uTRot.z);
  // Suction vortices orbiting inside the wedge.
  if (uTRot.w > 0.01){
    for (int k = 0; k < 4; k++){
      float a = uTRot.x * 0.33 + float(k) * 1.5708 + sin(h * 0.02 + float(k)) * 0.25;
      vec2 o = c + vec2(cos(a), sin(a)) * uTR.x * 0.95;
      float rr = 9.0 + h * 0.07;
      cond = max(cond, (1.0 - smoothstep(0.7, 1.15, (length(p.xz - o) + wob * 0.12) / rr)) * uTRot.w * (1.0 - smoothstep(120.0, 240.0, h)));
    }
  }
  float dr = uTShape.z * (0.72 + 0.55 * smoothstep(0.0, 1.0, h / uTShape.w));
  float dn = texture(uNoise3, vec3(q * 0.0075, h * 0.0062 - uTime * 0.11)).r;
  float dn2 = texture(uNoise3, vec3(q * 0.026, h * 0.02 - uTime * 0.2)).r;
  float deb = (1.0 - smoothstep(0.35, 1.0, r / dr + (dn - 0.5) * 1.25 + (dn2 - 0.5) * 0.4));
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
  float minStep = max((t1 - t0) / n * 0.55, 1.2);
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
    float dens = d.x * 0.10 + d.y * 0.050;
    if (dens > 0.0004){
      float th = clamp(h / H, 0.0, 1.0);
      float fine = texture(uNoise3, gFine).r * 0.6 + texture(uNoise3, gFine * 2.7 + 0.2).r * 0.4;
      det = clamp(det + (fine - 0.5) * 0.75, 0.0, 1.0);
      float lam = dot(nrm, sunH) * 0.5 + 0.5;
      float edge = smoothstep(0.45, 1.0, rel);
      vec3 cc = mix(uCloudDark * 0.75, uCloudLight * 0.95 + uHorizon * 0.16, lam * lam * lam * 0.9 + 0.05);
      cc *= 0.30 + 2.5 * pow(det, 2.6);
      cc += uHorizon * 0.10 * edge * (1.0 - th);
      cc = mix(cc, uCloudDark * 0.9 + uCloudLight * 0.12, smoothstep(0.55, 1.0, th) * 0.7);
      vec3 dc = uDust * (0.30 + 0.85 * lam * lam) * (0.35 + 1.1 * det);
      cc = mix(cc, mix(cc, uDust * 1.3, 0.6), (1.0 - smoothstep(0.0, 0.45, th)) * 0.6);
      vec3 col = mix(cc, dc, d.y * 0.050 / max(dens, 1e-5));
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

void main(){
  float depth = texture(uDepth, vUv).r;
  vec3 far = worldAt(vUv, 1.0);
  vec3 rd = normalize(far - uCam);
  float j = ign(gl_FragCoord.xy + 5.588 * mod(uFrame, 8.0));
  float maxT = 30000.0;
  vec4 c = vec4(0.0, 0.0, 0.0, 1.0);
  bool sky = depth >= 1.0;
  if (!sky) maxT = length(worldAt(vUv, depth) - uCam);
  vec4 f = tornado(uCam, rd, maxT, j);
  vec3 L = f.rgb;
  float T = f.a;
  if (sky){
    vec4 cl = T > 0.02 ? clouds(uCam, rd, j) : vec4(0.0);
    vec3 bg = haze(rd);
    // Faint high streaks in the clear air.
    if (rd.y > 0.02){
      vec2 hp = rd.xz / (rd.y + 0.08);
      float ci = texture(uNoise3, vec3(hp * vec2(0.05, 0.13) + uTime * 0.0006, 0.6)).r;
      bg += uHorizon * 0.22 * smoothstep(0.5, 0.8, ci) * smoothstep(0.02, 0.2, rd.y);
    }
    // Rain shafts under the deck.
    float az = atan(rd.x, rd.z);
    float shaft = texture(uNoise3, vec3(az * 1.7, 0.31, uTime * 0.004)).r * texture(uNoise3, vec3(az * 7.0, rd.y * 0.35, 0.7)).r;
    float core = smoothstep(0.1, 0.9, dot(normalize(rd.xz), uRainDir)) * uRain;
    bg = mix(bg, uCloudDark * 1.3 + uHorizon * 0.07, clamp(core * (0.45 + shaft * 1.4), 0.0, 0.94) * smoothstep(0.5, 0.0, rd.y));
    L += T * (cl.rgb + cl.a * bg);
    T = 0.0;
  }
  outColor = vec4(L, T);
}
`;

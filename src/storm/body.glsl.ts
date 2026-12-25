/**
 * The storm as one body. Cloud base, wall cloud, tail cloud and every funnel are a single distance field, run together where they meet, marched in one
 * go, lit by one light and turned by one wind, so there is no place where a tornado ends and its parent begins.
 *
 * Nothing in it scrolls straight through a surface: lumps moved through a level cloud base would swell and shrink where they are, like breathing.
 * Texture is carried along the surface instead, by the air: round and inward under the base, round and upward on a funnel, faster toward the middle.
 * It is carried for a while from where it was, then handed over to a fresh piece doing the same (two at a time, out of step), so it never winds up.
 */
export const GLSL_BODY = /* glsl */ `
uniform sampler3D uBillow; // x rounded lumps of cloud, yzw their slope
vec4 gP1, gP2, gP3; // for big, middling and small lumps: the two ages, seconds, and the two shares
vec2 gQ1, gQ2, gQ3; // which piece of texture each is on
void phase(float P, out vec4 h, out vec2 q){
  float a = fract(uTime / P), b = fract(a + 0.5), z = clamp((0.5 - abs(2.0 * a - 1.0)) * 1.8 + 0.5, 0.0, 1.0), k = inversesqrt(z * z + (1.0 - z) * (1.0 - z));
  h = vec4((a - 0.5) * P, (b - 0.5) * P, z * k, (1.0 - z) * k); q = fract(vec2(floor(uTime / P), floor(uTime / P + 0.5) + 0.37) * 0.618034);
}
/** How fast the air goes round, rad/s: tight in the funnel, some 40 m/s round the wall cloud, slow at the rim. */
float turnRate(float r){ return 1.3 / (1.0 + pow(r / 58.0, 1.35)); }

vec4 gT1, gT2, gT3; // the same three, as cosine and sine of how far the wind has turned each age, for this spot
vec4 wound(vec4 ph, float om, float a){ vec2 b = om * ph.xy + a; return vec4(cos(b.x), sin(b.x), cos(b.y), sin(b.y)); }
/** One size of lump, carried by the wind. Takes the surface down where cloud bulges and turns its slope g to match. */
void lumps(inout float s, inout vec3 g, vec2 d, float r, float y, vec4 ph, vec4 cs, vec2 id, float in1, float up, vec2 f, float amp, float lod){
  if (amp < 0.05) return;
  for (int i = 0; i < 2; i++){
    float tau = i == 0 ? ph.x : ph.y, w = i == 0 ? ph.z : ph.w; if (w < 0.07) continue;
    vec2 t = i == 0 ? cs.xy : cs.zw, e = d * (1.0 + in1 * tau / (r + 160.0)); e = vec2(t.x * e.x - t.y * e.y, t.y * e.x + t.x * e.y);
    vec4 b = textureLod(uBillow, vec3(e * f.x, (y - up * tau) * f.y + (i == 0 ? id.x : id.y)), lod); vec3 q = (b.yzw - 0.5) * 20.0 * amp * w;
    s -= amp * w * (b.x - 0.5); g -= vec3(vec2(t.x * q.x + t.y * q.y, t.x * q.y - t.y * q.x) * f.x, q.z * f.y).xzy;
  }
}

float gFun; // how much of this spot is funnel, 0..1
float gEdge; // toward the bright rim of the base, 0..1
float gLip; // above zero on a ledge, below it in the crease under one
float gSafe; // how far a ray may go from here without meeting anything
float gRf; // funnel radius at this height
vec2 gOff; // from its middle at this height
float gWall; // on the wall of the clear slot, 0..1: it looks out through a gap, not at the open sky
float gVor; // how much of it is suction vortex
float gRag; // how torn the cloud is here, 0..1: at the foot of the wall cloud and along the clear slot

/** Suction vortices, where windAt has them: narrow at the ground, wider and leaning back into the parent higher up. */
float vortices(vec2 d, float h){
  float u = h / 240.0, hf = 1.0 - smoothstep(0.5, 1.0, u), sd = 1e3; vec2 dl = turn(d, u * 0.7) / (1.0 - 0.35 * u * u);
  for (int i = 0; i < 6; i++){
    vec4 q = uSub[i]; if (q.w < 0.02) continue;
    vec2 e = dl - q.xy; e += vec2(sin(h * 0.045 - uTime * 3.0 + float(i) * 2.0), cos(h * 0.038 - uTime * 2.6 + float(i))) * (1.0 + 6.0 * u);
    sd = min(sd, length(e) - q.z * (0.2 + 0.75 * u) * q.w * (0.4 + 0.6 * hf));
  }
  return sd + 40.0 * (1.0 - hf);
}
/** The second funnel's middle and radius. */
vec3 twinAt(float h){
  float k = clamp(h / uTR.z, 0.0, 1.0), wv = sin(k * 3.1416);
  vec2 c = mix(uTPos.xz + uTwin.xy, uTPos.xz + uTTop + uTwin.xy * 0.55, k * k * (3.0 - 2.0 * k)) + wv * uTwin.z * 1.8 * vec2(cos(-k * 7.0 - uTime * 0.6), sin(-k * 6.0 - uTime * 0.5));
  return vec3(c, uTwin.z * (0.6 + 2.8 * pow(k, 1.7)) * smoothstep(-0.02, 0.3, k - (1.0 - uTwin.w)));
}

/** In the finale the middle is clear air, open to the sky, with the wall turning round it. */
float hollow(float s, vec2 d, float r, float y){
  if (uEye < 0.01) return s;
  float over = max(0.0, y - uTR.z), n = airN(vec3(turn(d, uTime * 0.12) * 0.0026, y * 0.0021)).r;
  return smax(s, mix(-400.0, (max(gRf * 0.62, 26.0) + 0.42 * over) * (0.72 + 0.6 * n) - r, uEye), 40.0);
}
/** Distance to the smooth shape, before its lumps, negative inside. up is how steeply the ray climbs. */
float body(vec3 p, float up){
  float y = p.y - uTPos.y, H = uTR.z, s = 1e4; vec2 c = uTPos.xz + uTTop, d = p.xz - c; float r = length(d);
  gEdge = 0.0; gLip = 0.0; gWall = 0.0; gFun = 1.0; gSafe = 1e4; gVor = 0.0; gRag = 0.0;
  // Every funnel, as a tube that goes on opening above the base.
  float th = clamp(y / H, 0.0, 1.0), over = max(0.0, y - H); vec2 df = p.xz - (y < H ? funnelCenter(y) : c); float rf = length(df); gOff = df;
  float lowest = (1.0 - uTRot.z) * 0.72; gRf = funnelRadius(y);
  float Rf = gRf * mix(smoothstep(-0.03, 0.34, th - lowest + 0.36 * uTRot.z * uTRot.z), 1.0, 0.8 * min(1.0, uTRot.w)), sF = smax((rf - Rf - over * 1.0) * 0.88, y - uCell.y - 60.0, 80.0), tw = 1e4;
  if (uTRot.w > 0.01 && y < 240.0 && rf < uTR.x * 1.9 + 70.0) { float v = vortices(df, y); gVor = smoothstep(14.0, 0.0, v - max(sF, 0.0) * 0.1); sF = smin(sF, v, 9.0); }
  if (uTwin.w > 0.01){ vec3 q = twinAt(y); tw = (length(p.xz - q.xy) - q.z - over * 1.2) * 0.85 + (q.z < 0.6 ? 6.0 : 0.0); sF = smin(sF, tw, 14.0); }
  float melt = 46.0 + 0.62 * min(uTR.y, 190.0); // over how many metres it runs into the cloud above

  if (y < H - 175.0 - melt) return hollow(sF, df, rf, y);

  // Each part turns as a whole, so hours of play never wind it into threads.
  vec2 qb = spun(d, gT40), e = gE; float al = dot(d, e), k = r / uCell.z, dir = atan(d.y, d.x);
  float n = airN(vec3(qb * 0.00071, y * 0.0007 + 0.2)).r, ws = rainSide(al, r, n);
  float x = r / LEDGE - (dir + gA40) * 0.15915494 + (n - 0.5) * 2.4, f = fract(x), out1 = max(0.0, r - uCell.x * 0.85);
  // The base: a wide shallow bowl in spiral ledges that sinks toward the middle. Its rim curls up, except on the rain side, where it runs on as the deck.
  float edge = smoothstep(0.72, 1.28, k + (n - 0.5) * 0.3) * (1.0 - ws), rise = 30.0 * smoothstep(0.0, 260.0, out1);
  float B = uCell.y + out1 * mix(0.12, 0.05, ws) + rise * smoothstep(420.0, 120.0, y - uCell.y) * (smoothstep(0.5, 0.95, f) - f) + (n - 0.55) * 85.0 + edge * edge * 1500.0, sB = B - y, sH = sB, lip = 0.0;
  if (uForm.x > 0.01){ float sP = tower(d, r, y - uCell.y, qb, dir, n, lip); sB = uForm.x > 0.99 ? sP : mix(sB, sP, uForm.x); sH = mix(sH, sP * (up + 0.3), uForm.x); }
  // Higher up it is a tower with sides all round, drawing in toward its waist before it opens into the anvil.
  float hh = y - uCell.y;
  if (uForm.x < 0.99 && hh > 220.0){ float sO = (r - uCell.z * mix(1.2, 0.86, smoothstep(350.0, 1150.0, hh)) - (n - 0.5) * 300.0) * 0.8 - 1400.0 * (1.0 - smoothstep(220.0, 620.0, hh)); if (sO + 104.0 > sB - 170.0) sB = mix(smax(sB, sO - (airN(vec3(qb * 0.0015 + 0.4, y * 0.0013)).r - 0.5) * 208.0, 170.0), sB, uForm.x); }
  // The wall cloud: a lowered, lopsided block, lowest on the side its moist air comes from, wider at the top than at the foot.
  vec2 qw = spun(d, gT85); float RW = uCell.x, sW;
  if (r > RW * 1.5 + 330.0) sW = r - (RW * 1.5 + 230.0);
  else {
    float nw = airN(vec3(qw * 0.0017, 0.6 + y * 0.0006)).r, hy = clamp((y - H + 40.0) / (uCell.y - H + 40.0), 0.0, 1.5);
    float R = RW * (0.92 + 0.10 * (qw.y * 0.8253356 + qw.x * 0.5646425) / (r + 0.01) + (nw - 0.5) * 0.62) + 74.0 * hy * hy, foot = H - 30.0 + (nw - 0.5) * 78.0 + 34.0 * min(r / RW, 1.4) - 0.09 * clamp(al, -RW, RW);
    sW = smax(smax((r - R) * 0.9, foot - y, 58.0), y - uCell.y - 70.0, 60.0); // it ends inside the base. Going on up, it would come out of a slender tower
  }
  // The slot goes some way up into the base. Above that the tower hangs over. There is none of it among the rain, and far from any cloud it does not matter.
  float by = max(smoothstep(170.0, 60.0, sB), smoothstep(80.0, 20.0, sW)), cut = hh > 640.0 || (al > 0.75 * r && r > 600.0) || by <= 0.0 ? 1e3 : smax(slot(d, r, n, dir), hh - 330.0 - 260.0 * (n - 0.5), 110.0); sB = smax(sB, -cut, 36.0);
  // Tail cloud: a ragged low arm fed from the rain side. It narrows to nothing at both ends, so it is never cut off square. Far from it, how far at least is good enough.
  float before = uCell.x * 0.3 - al, sd = dot(d, vec2(-e.y, e.x)), sT;
  if (before > 170.0) sT = before * 0.75;
  else if (abs(sd) > 1150.0) sT = (abs(sd) - 210.0) * 0.234 - 90.0;
  else {
    float u = clamp(-before / (uCell.w + uCell.x * 0.3), 0.0, 1.0), ta = 104.0 * (1.0 - 0.6 * uForm.x) * sqrt(u * 4.0 / (1.0 + u * 3.0)) * pow(1.0 - u, 0.6); sd += 210.0 * u * u;
    sT = (length(vec3(sd / mix(1.9, 3.2, u), y - mix(H + 72.0, H + 118.0, u), max(max(before, al - uCell.x * 0.6 - uCell.w), 0.0))) - ta + (n - 0.5) * 50.0 * u) * 0.75;
  }
  // The feeder arm: a long low band running in from the warm side, smooth and flat, curving into the base.
  if (uBands.x > 0.02){
    float aa = dot(d, gArm) - uCell.x * 0.2, ac = dot(d, vec2(-gArm.y, gArm.x));
    if (aa < -260.0) sT = min(sT, aa * -0.6);
    else if (abs(ac) > 1700.0) sT = min(sT, (abs(ac) - 330.0) * 0.1666 - 62.0);
    else {
      float ub = clamp(aa / 1800.0, 0.0, 1.0), tb = 80.0 * uBands.x * smoothstep(0.0, 0.16, ub) * pow(1.0 - ub, 0.7); ac -= 330.0 * ub * ub;
      sT = min(sT, (length(vec3(ac / mix(2.6, 3.6, ub), y - (uCell.y - 6.0 + 60.0 * ub), max(max(-aa, aa - 1800.0), 0.0))) - tb) * 0.6 + (n - 0.5) * 26.0 * ub);
    }
  }
  sT += 120.0 * smoothstep(0.3, 0.9, uForm.x); // smooth storms have neither
  float sC = smin(smin(sB, sW, 96.0), sT, 54.0);
  gFun = clamp(0.5 + 0.5 * (sC - sF) / melt, 0.0, 1.0); gFun = gFun * gFun * (3.0 - 2.0 * gFun);
  s = smin(sC, sF, melt);
  gSafe = max(sH, uForm.x > 0.99 ? sB * (up + 0.3) : -1e3) / (up + 0.3); gSafe = min(gSafe, min(sW, sT) / 1.05); 
  gLip = mix(rise / 30.0 * smoothstep(240.0, 90.0, hh) * (smoothstep(0.35, 0.62, f) * smoothstep(1.0, 0.8, f) - 0.75 * smoothstep(0.86, 1.0, f) - 0.75 * smoothstep(0.16, 0.0, f)), lip * 1.25, uForm.x) * smoothstep(-30.0, 50.0, min(sW, sF) - sB);
  gEdge = smoothstep(0.35, 1.25, k * (1.0 - 0.72 * ws)); gEdge = mix(gEdge, 0.08 + 0.5 * smoothstep(0.35, 1.05, r / uTower.x) + 0.42 * clamp(hh / 620.0, 0.0, 1.0), uForm.x) * (1.0 - 0.5 * uForm.x * uForm.w * smoothstep(-0.1, 0.9, al / (r + 1.0))); gEdge = max(gEdge, 0.7 * smoothstep(64.0, 0.0, cut) * (1.0 - gFun)); gWall = 0.5 * by * smoothstep(110.0, 10.0, cut);
  gRag = max(clamp(0.5 + 0.5 * (sB - sW) / 60.0, 0.0, 1.0), smoothstep(90.0, 10.0, cut)) * (1.0 - 0.6 * uForm.x);
  return hollow(s, df, rf, y);
}

/** The lumps on it, at every size the eye can make out from here. big is how far the smooth shape is, g its slope and what comes out. */
float skin(vec3 p, float t, float big, inout vec3 g){
  float y = p.y - uTPos.y, H = uTR.z, wf = gFun, R = gRf; vec2 d = gOff; float r = length(d) + 0.01, om = mix(turnRate(r), gRim, smoothstep(uCell.y + 60.0, uCell.y + 360.0, y)), s = big, px = t * gPix * 128.0;
  float up = 17.0 * wf, in1 = 13.0 * (1.0 - wf), cl = 1.0 - wf, sm = uForm.x * max(smoothstep(uCell.x * 0.9, uCell.x * 1.5, r), smoothstep(uCell.y - 70.0, uCell.y + 30.0, y)), rough = 1.0 - sm * (0.62 - 0.34 * smoothstep(0.1, 0.7, gLip));
  // On a funnel the streaks climb the way it turns, rising to the right on the near side.
  float cy = p.y - uTPos.y; gT3 = wound(gP3, om, cy * 0.0105 * wf);
  // Cloud: broad billows, heads on those, crinkles on those again.
  if (cl > 0.03){
    cl *= rough; gT1 = wound(gP1, om, 0.0);
    lumps(s, g, d, r, y, gP1, gT1, gQ1, in1, up, vec2(0.00125, 0.0013), 74.0 * cl, log2(max(1.0, px * 0.00125)));
    if (s < 24.0){ gT2 = wound(gP2, om, 0.0); lumps(s, g, d, r, y, gP2, gT2, gQ2, in1, up, vec2(0.0036, 0.0041), 29.0 * cl * (0.8 + 0.9 * gRag), log2(max(1.0, px * 0.0036))); }
    if (s < 10.0) lumps(s, g, d, r, y, gP3, gT3, gQ3, in1, up, vec2(0.0115, 0.013), 11.5 * cl * (0.75 + 1.1 * gRag), log2(max(1.0, px * 0.0115)));
    if (s < 4.0 && t < 900.0) lumps(s, g, d, r, y, gP3, gT3, gQ3.yx, in1, up, vec2(0.036, 0.040), 4.8 * cl * (0.8 + gRag) * smoothstep(900.0, 450.0, t), log2(max(1.0, px * 0.036)));
  }
  // Funnel: the same lumps, drawn out along the way the air runs, as many round a thin one as round a fat one.
  if (wf > 0.03){
    float sc = 1.0 / (R * 2.3 + 34.0), a = min(R, 60.0 + 0.4 * R) * wf;
    lumps(s, g, d, r, y, gP3, gT3, gQ3, 0.0, up, vec2(sc * 0.85, sc * 0.62), a * 0.36, log2(max(1.0, px * sc)) + 1.3);
    if (s < a * 0.12 + 2.0) lumps(s, g, d, r, y, gP3, gT3, gQ3.yx, 0.0, up, vec2(sc * 2.4, sc * 1.5), a * 0.085, log2(max(1.0, px * sc * 2.4)) + 0.9);
    if (s < a * 0.06 + 1.5) lumps(s, g, d, r, y, gP3, gT3, gQ3, 0.0, up, vec2(0.034, 0.021), min(a * 0.07, 2.6), log2(max(1.0, px * 0.034)));
  }
  return s;
}

/** The one light on all of it. n which way the surface faces, ao how open the spot is, sun how freely the bright side of the sky reaches it. */
vec3 stormLight(vec3 n, float ao, float sun, float deep, vec2 sunH){
  // Under a storm nearly all light comes in level, from the clear sky at the horizon. What faces sideways gets it, what faces the ground does not.
  float side = dot(n.xz, sunH), level = 1.0 - n.y * n.y, lit = 0.10 + 0.27 * level + 0.52 * max(0.0, side * 0.72 + 0.28) * sun + 0.14 * max(0.0, n.y);
  lit = clamp(lit * ao * sqrt(ao) * 1.08 * (0.44 + 0.97 * gEdge) * (1.0 + 0.32 * gLip) * clamp(1.0 - deep, 0.4, 1.4), 0.0, 1.0);
  return mix(gDark * 0.42, (uCloudLight * 0.98 + uHorizon * 0.10) * gHue, lit) + uHorizon * gHue * 0.05 * lit * gEdge;
}
`;

import * as THREE from 'three';
import { GLSL_SANE } from './guard';
import { Pass } from './pass';

/**
 * Leaves and grass sway by themselves, so each says how many pixels it has moved since the last picture. They are solid, so the last channel, which is there for
 * what can be seen through, is free to carry it, in numbers from 4 up: above the 0 to 2 that everything else uses. Each number is the next one a 16-bit float can
 * hold, which leaves room for 119 steps each way. Anything faster than 16 pixels a picture is not followed at all, and says so with the largest number there is.
 * A wire in front of them says 3, and moves with the ground. One that swings says how, but below zero: it hides only a part of each pixel, and since the last channel then no longer
 * says how much, that is read from how dark it is (`WIRE`). A lamp that has just gone on or off says so with 63488, and then all that was gathered on it and right beside it is dropped.
 */
export const TELL_VERTEX = /* glsl */ `
uniform vec3 uStep; varying vec2 vGo;
void tell(vec3 at, vec3 moved){
  if (uStep.x <= 0.0){ vGo = vec2(0.0); return; }
  vec3 a = (viewMatrix * vec4(at, 1.0)).xyz, d = (viewMatrix * vec4(moved, 0.0)).xyz; float z = max(-a.z, 0.2);
  vGo = vec2(projectionMatrix[0][0], projectionMatrix[1][1]) * (d.xy + a.xy * d.z / z) / z * uStep.yz * 0.5;
}`;
export const TELL_BACK = /* glsl */ `
varying vec2 vGo;
float told(){ if (uStep.x <= 0.0) return 1.0; vec2 g = abs(vGo); if (max(g.x, g.y) > 16.0) return 65504.0; ivec2 i = ivec2(sign(vGo) * sqrt(g / 16.0) * 59.0 + 59.5); return unpackHalf2x16(uint(0x4400 + i.x * 119 + i.y)).x; }`;
export const TELL_FRAGMENT = `\nuniform vec3 uStep;${TELL_BACK}`;
/**
 * Trees go over from model to picture by dots, more and more of one and fewer of the other. A dot says how far that has got, so that it is blended with those beside it
 * instead of being followed as if it were a leaf. That takes 32 numbers more, above all of those.
 */
export const TELL_DOTS = /* glsl */ `
float dots(float f){ return uStep.x <= 0.0 ? 1.0 : unpackHalf2x16(uint(0x7b70 + int(min(1.0, 5.0 * f * (1.0 - f)) * 31.0 + 0.5))).x; }`;
/** An even spread of speckles that changes with every picture: whatever is left out by them is seen through. */
export const DITHER = 'uniform float uTick; float spk(){ return fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * uTick, vec2(0.06711056, 0.00583715)))); }';
/** How bright a wire is. */
export const WIRE = 0.008;
export const GLSL_HEAR = /* glsl */ `
bool sways(float a){ return a > 3.5; }
bool swings(float a){ return a < -2.5; }
bool thin(float a){ return a > 2.5 && a < 3.5; }
bool lost(float a){ return a > 62000.0; }
bool blinked(float a){ return a > 62000.0 && a < 65000.0; }
float dotted(float a){ return a > 60000.0 && a < 62000.0 ? (a - 60928.0) / 992.0 : -1.0; }
vec2 swayed(float a){ if (a > 60000.0) return vec2(0.0); int c = int(packHalf2x16(vec2(a, 0.0)) & 0xffffu) - 0x4400; vec2 i = vec2(c / 119, c % 119) / 59.0 - 1.0; return sign(i) * i * i * 16.0; }`;

/** For glass and anything else to be seen through. It keeps its share for the sky, which is drawn later, and leaves alone what the leaves and grass behind it have said. */
export function through<M extends THREE.Material>(m: M): M {
  m.transparent = true;
  m.blending = THREE.CustomBlending;
  m.blendSrc = THREE.SrcAlphaFactor;
  m.blendDst = THREE.OneMinusSrcAlphaFactor;
  m.blendEquationAlpha = THREE.MaxEquation;
  m.blendSrcAlpha = m.blendDstAlpha = THREE.OneFactor;
  return m;
}

/** For loose pieces drawn in one go: `aGo` is how fast each one flies, `aSpin` how it tumbles, both per second. */
export const TELL_PIECE = /* glsl */ `
attribute vec3 aGo; attribute vec3 aSpin;
vec3 went(vec3 at){ vec3 r = at - instanceMatrix[3].xyz; float w = length(aSpin), t = w * uStep.x, c = 1.0 - cos(t); vec3 k = aSpin / max(w, 1e-6); return aGo * uStep.x + (r - k * dot(k, r)) * c + cross(k, r) * sin(t); }
void tellPiece(vec3 at){ if (aGo == vec3(0.0) && aSpin == vec3(0.0)) vGo = vec2(0.0); else tell(at, went(at)); }`;

/** Something that moves by itself: the box it fills, from the box's middle, where that is now and where it was when the last picture was drawn. */
export interface Mover { now: THREE.Matrix4; was: THREE.Matrix4; half: THREE.Vector3 }
const MOST = 12;
/** Pictures that count towards the one on screen when nothing moves. */
const SPOTS = 16;

const RESOLVE = /* glsl */ `
precision highp float; in vec2 vUv; layout(location = 0) out vec4 outColor; layout(location = 1) out vec4 outZ;
uniform sampler2D uTex; uniform sampler2D uDepth; uniform sampler2D uOld; uniform sampler2D uOldZ;
uniform vec2 uIn; uniform vec2 uOut; uniform vec2 uJ; uniform mat4 uInvJ; uniform mat4 uPrev; uniform float uNear; uniform float uFar; uniform float uKeep; uniform float uCalm;
uniform int uMoveN; uniform mat4 uMoveBox[${MOST}]; uniform mat4 uMovePrev[${MOST}];
${GLSL_SANE}
${GLSL_HEAR}
// Brightness and colour apart, with lamps and glints held down, or one bright sample would outvote all the others.
vec3 enc(vec3 c){ c *= 2.6; c /= 1.0 + max(c.r, max(c.g, c.b)); return vec3(dot(c, vec3(0.25, 0.5, 0.25)), 0.5 * (c.r - c.b), dot(c, vec3(-0.25, 0.5, -0.25))); }
// What glows is added up apart from that, in the last channel and as real light, or small lamps would lose the shine round them.
float shine(vec3 c){ float t = max(c.r, max(c.g, c.b)); return min(t, 12.0) * smoothstep(0.9, 2.2, t); }
vec3 dec(vec3 y){ float t = y.x - y.z; vec3 c = max(vec3(t + y.y, y.x + y.z, t - y.y), 0.0); return c / (max(1.0 - max(c.r, max(c.g, c.b)), 0.004) * 2.6); }
// The last picture between its own pixels, by a filter that keeps it sharp however often it is moved.
vec4 past(vec2 uv){
  vec2 p = uv * uOut, c = floor(p - 0.5) + 0.5, f = p - c, f2 = f * f, f3 = f2 * f;
  vec2 w0 = f2 - 0.5 * (f3 + f), w1 = 1.5 * f3 - 2.5 * f2 + 1.0, w3 = 0.5 * (f3 - f2), w2 = 1.0 - w0 - w1 - w3, w12 = w1 + w2;
  vec2 a = (c - 1.0) / uOut, b = (c + w2 / w12) / uOut, d = (c + 2.0) / uOut; vec4 m = texture(uOld, b);
  float k0 = w12.x * w12.y, k1 = w12.x * w0.y, k2 = w0.x * w12.y, k3 = w3.x * w12.y, k4 = w12.x * w3.y;
  vec3 s = m.rgb * k0 + texture(uOld, vec2(b.x, a.y)).rgb * k1 + texture(uOld, vec2(a.x, b.y)).rgb * k2 + texture(uOld, vec2(d.x, b.y)).rgb * k3 + texture(uOld, vec2(b.x, d.y)).rgb * k4;
  return vec4(max(s / (k0 + k1 + k2 + k3 + k4), 0.0), m.a);
}
float inv(float d){ return (uFar - d * (uFar - uNear)) / (uNear * uFar); }
const ivec2 RING[12] = ivec2[12](ivec2(-2, -2), ivec2(-1, -2), ivec2(0, -2), ivec2(1, -2), ivec2(2, -2), ivec2(-2, 0), ivec2(2, 0), ivec2(-2, 2), ivec2(-1, 2), ivec2(0, 2), ivec2(1, 2), ivec2(2, 2));
void main(){
  vec2 q = vUv * uIn - uJ; ivec2 c = ivec2(floor(q)), hi = ivec2(uIn) - 1; vec2 d = q - vec2(c) - 0.5;
  // An edge moves with whatever is in front, so go by the nearest thing around.
  ivec2 at = c; float z0 = texelFetch(uDepth, clamp(c, ivec2(0), hi), 0).r, z = z0, zf = z0;
  for (int i = 0; i < 4; i++){ ivec2 o = c + ivec2((i & 1) * 2 - 1, (i >> 1) * 2 - 1); float s = texelFetch(uDepth, clamp(o, ivec2(0), hi), 0).r; if (s < z){ z = s; at = o; } zf = max(zf, s); }
  // Open sky comes smooth already, and what is in it moves by itself, so a long memory would only blur it: a little of the last picture is enough.
  if (z >= 1.0){
    vec2 e = q / uIn; vec4 w = uInvJ * vec4(e * 2.0 - 1.0, 1.0, 1.0), p = uPrev * (w / w.w); vec2 u = p.xy / p.w * 0.5 + 0.5; bool ok = uKeep > 0.5 && p.w > 0.0 && all(lessThan(abs(u - 0.5), vec2(0.5)));
    // Unless there was a leaf here a moment ago and there still are some close by: then this is only a gap between them.
    if (ok && texture(uOldZ, u).r > 2.0 / uFar){ ok = false; for (int i = 0; i < 12; i++){ ivec2 o = c + RING[i]; float s = texelFetch(uDepth, clamp(o, ivec2(0), hi), 0).r; if (s < z){ z = s; at = o; } } }
    if (z >= 1.0){ vec3 c1 = texture(uTex, e).rgb; outColor = vec4(sane(ok ? mix(c1, texture(uOld, u).rgb, 0.6 * uCalm) : c1, 32.0), shine(c1)); outZ = vec4(1.0 / uFar, ok ? 3.0 : 1.0, 0.0, 1.0); return; }
  }
  // A wire in front of leaves takes along only what it covers, and leaves no mark on what it has passed. Otherwise there would be a strip of smeared leaves all along it.
  float by = texelFetch(uTex, clamp(at, ivec2(0), hi), 0).a; if (thin(by) || (swings(by) && z0 < 1.0)){ at = c; z = z0; by = texelFetch(uTex, clamp(c, ivec2(0), hi), 0).a; } if (swings(by)) by = -by;
  vec2 now = (vec2(at) + 0.5) / uIn; vec4 w = uInvJ * vec4(vec3(now, z) * 2.0 - 1.0, 1.0); w /= w.w; vec4 p = uPrev * w;
  for (int i = 0; i < uMoveN; i++){ vec4 b = uMoveBox[i] * w; vec3 a = abs(b.xyz); if (max(a.x, max(a.y, a.z)) < 1.0){ p = uMovePrev[i] * b; break; } }
  vec2 go = now + (uJ + (sways(by) ? swayed(by) : vec2(0.0))) / uIn - (p.xy / p.w * 0.5 + 0.5), u = vUv - go; float far = length(go * uOut), slips = thin(by) ? smoothstep(0.5, 2.0, far) : 0.0;
  vec4 h = past(u); vec2 was = texture(uOldZ, u).rg; float oz = was.r, n = uKeep < 0.5 || lost(by) || p.w <= 0.0 || any(greaterThan(abs(u - 0.5), vec2(0.5))) ? 0.0 : was.g, most = 1.4 / p.w + 0.002;
  // Something stood in front of this until now, and what it left here is no use: it is nowhere near any more, or it covered all of this spot.
  // A wire or a twig is still close by, with something farther off right beside it.
  if (oz > most){
    float q = z; for (int i = 0; i < 12; i++) q = min(q, texelFetch(uDepth, clamp(c + RING[i], ivec2(0), hi), 0).r);
    vec2 e = 2.0 / uOut; if (inv(q) * 1.4 + 0.002 < oz || min(min(texture(uOldZ, u + e).r, texture(uOldZ, u - e).r), min(texture(uOldZ, u + vec2(e.x, -e.y)).r, texture(uOldZ, u + vec2(-e.x, e.y)).r)) > most) n = 0.0;
  }
  // With nothing to go on a sample counts for its whole neighbourhood; with a past to fit into, only for the spot where it was taken. What rushes past is seen softly anyway.
  float R = uOut.x / uIn.x, b = 2.3 * mix(1.0, R * R, clamp(n * 0.2, 0.0, 1.0) * (1.0 - max(dotted(by), 0.0)) * (1.0 - smoothstep(2.0, 8.0, far))), ws = 0.0, sh = 0.0; vec3 m1 = vec3(0.0), m2 = vec3(0.0), s = vec3(0.0); bool fresh = false;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++){
    ivec2 o = ivec2(x, y); vec4 t = texelFetch(uTex, clamp(c + o, ivec2(0), hi), 0); vec3 a = t.rgb, e = enc(a); if (blinked(t.a)) fresh = true; vec2 g = vec2(o) - d; float k = exp(-dot(g, g) * b); s += e * k; sh += shine(a) * k; ws += k; m1 += e; m2 += e * e;
  }
  // Between the last few dots of a tree there is nothing of it for a way round.
  float seen = 9.0; if (dotted(by) >= 0.0){ for (int i = 0; i < 12; i++){ vec3 e = enc(texelFetch(uTex, clamp(c + RING[i], ivec2(0), hi), 0).rgb); m1 += e; m2 += e * e; } seen = 21.0; }
  s /= max(ws, 1e-6); sh /= max(ws, 1e-6); float f = ws * b * 0.3183; m1 /= seen;
  // What has no place among the neighbours any more is out of date.
  vec3 sd = sqrt(max(m2 / seen - m1 * m1, 0.0)) * mix(1.6, 1.1, smoothstep(0.0, 3.0, far)) + 0.003, o = enc(h.rgb) - m1; float out1 = max(abs(o.x) / sd.x, max(abs(o.y) / sd.y, abs(o.z) / sd.z));
  if (out1 > 1.0){ o /= out1; n *= mix(1.0, 0.35, clamp((out1 - 1.0) * 0.5, 0.0, 1.0)); }
  n = fresh ? 0.0 : (1.0 - slips) * min(n, mix(${SPOTS}.0, 9.0, smoothstep(0.0, 4.0, far))); float k = f / (n + f);
  outColor = vec4(sane(dec(mix(o + m1, s, k)), 32.0), mix(h.a, sh, k));
  outZ = vec4(mix(clamp(oz, inv(zf), inv(z)), inv(z0), max(k, 0.08)), (n + f) * (1.0 - slips), 0.0, 1.0);
}`;

const CARRY = /* glsl */ `precision highp float; in vec2 vUv; layout(location = 0) out vec4 outColor; layout(location = 1) out vec4 outZ; uniform sampler2D uTex; uniform sampler2D uZ; void main(){ outColor = texture(uTex, vUv); outZ = texture(uZ, vUv); }`;

const _m = new THREE.Matrix4();
const _w = new THREE.Matrix4();
const van = (n: number, b: number) => { let f = 1, v = 0; for (; n; n = Math.floor(n / b)) v += (f /= b) * (n % b); return v - 0.5; };

/**
 * Builds the picture up over several frames. Each frame looks at a slightly different spot inside every pixel, and the samples are gathered where the thing they
 * belong to is now. So edges and wires stand still, and the picture on screen can be finer than the one that is drawn.
 */
export class Steady {
  readonly moving: Mover[] = [];
  /** This frame's spot, in pixels of the drawn picture. */
  readonly spot = new THREE.Vector2();
  private sets: THREE.WebGLRenderTarget[] = [];
  private past = false;
  private turn = 0;
  private readonly pass: Pass;
  constructor() {
    const m = () => Array.from({ length: MOST }, () => new THREE.Matrix4());
    this.pass = new Pass(RESOLVE, {
      uTex: { value: null }, uDepth: { value: null }, uOld: { value: null }, uOldZ: { value: null }, uIn: { value: new THREE.Vector2() }, uOut: { value: new THREE.Vector2() }, uJ: { value: this.spot },
      uInvJ: { value: new THREE.Matrix4() }, uPrev: { value: new THREE.Matrix4() }, uNear: { value: 1 }, uFar: { value: 1 }, uKeep: { value: 0 }, uCalm: { value: 1 }, uMoveN: { value: 0 }, uMoveBox: { value: m() }, uMovePrev: { value: m() },
    });
  }
  /** The picture, and in its last channel how much of the light there glows. */
  get color() { return this.sets[0].textures[0]; }
  /** One over the distance along the view, as steady as the picture, and next to nothing for open sky. Beside it, how many pictures it rests on. */
  get depth() { return this.sets[0].textures[1]; }
  get w() { return this.sets[0]?.width ?? 0; }
  get h() { return this.sets[0]?.height ?? 0; }

  resize(r: THREE.WebGLRenderer, w: number, h: number) {
    if (w === this.w && h === this.h) return;
    const old = this.sets;
    this.sets = [0, 1].map(() => {
      const t = new THREE.WebGLRenderTarget(w, h, { count: 2, type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
      t.textures[1].format = THREE.RGFormat;
      return t;
    });
    // What has been gathered goes along, or every change of size would be a moment of rough edges.
    if (this.past) {
      const c = (this.carry ??= new Pass(CARRY, { uTex: { value: null }, uZ: { value: null } })), on = r.getRenderTarget();
      c.u.uTex.value = old[0].textures[0];
      c.u.uZ.value = old[0].textures[1];
      c.draw(r, this.sets[0]);
      r.setRenderTarget(on);
    }
    for (const t of old) t.dispose();
  }
  private carry?: Pass;
  private readonly known = new WeakMap<THREE.Object3D, Mover & { at: number }>();
  private at = 0;
  /** Starts a new list of things to follow, once a frame. */
  begin() {
    this.moving.length = 0;
    this.at++;
  }
  /** How many pictures have been drawn. */
  get count() { return this.at; }
  /**
   * Follows something that moves by itself: all that is within `half` of the point `mid`, in its own space. A part that turns on something else comes before it. Hands back how it has
   * moved since the last picture, for as long as nothing else is asked for, or null if it was not in that one.
   */
  follow(o: THREE.Object3D, mid: THREE.Vector3, half: THREE.Vector3): THREE.Matrix4 | null {
    let k = this.known.get(o);
    if (!k) this.known.set(o, (k = { now: new THREE.Matrix4(), was: new THREE.Matrix4(), half, at: -9 }));
    k.was.copy(k.now);
    k.now.copy(o.matrixWorld).multiply(_m.makeTranslation(mid.x, mid.y, mid.z));
    const seen = k.at === this.at - 1;
    if (!seen) k.was.copy(k.now);
    k.at = this.at;
    this.moving.push(k);
    return seen ? _w.copy(k.was).invert().premultiply(k.now) : null;
  }
  /**
   * From 1, for light that holds still, to 0 when it has just jumped, as it does under lightning. Then open sky forgets the last picture. All that stands before it takes to the new light at once,
   * and with the sky behind still on its way there would be a pale line round every tree.
   */
  calm = 1;
  /** The view has jumped, so the last picture is of no use. */
  cut() { this.past = false; }

  /** Moves on to the next spot, for a picture w by h. */
  next(w: number) {
    const n = Math.min(32, Math.max(8, Math.round(8 * (this.w / w) ** 2)));
    this.turn = (this.turn % n) + 1;
    this.spot.set(van(this.turn, 2), van(this.turn, 3));
  }

  /**
   * `inv` leads from this picture to the world, `prev` from there to the last one, and `eye` is where the camera is. The graphics card works out where things are only to a part in ten
   * million, which a mile from the middle of the map is a fraction of a millimetre. That shows on a hand half a metre away, so on the card everything is measured from the eye.
   */
  draw(r: THREE.WebGLRenderer, from: THREE.WebGLRenderTarget, depth: THREE.Texture, inv: THREE.Matrix4, prev: THREE.Matrix4, eye: THREE.Vector3, near: number, far: number) {
    const u = this.pass.u, [a, b] = this.sets;
    _w.makeTranslation(eye.x, eye.y, eye.z);
    u.uTex.value = from.texture;
    u.uDepth.value = depth;
    u.uOld.value = a.textures[0];
    u.uOldZ.value = a.textures[1];
    u.uIn.value.set(from.width, from.height);
    u.uOut.value.set(b.width, b.height);
    (u.uInvJ.value as THREE.Matrix4).makeTranslation(-eye.x, -eye.y, -eye.z).multiply(inv);
    (u.uPrev.value as THREE.Matrix4).multiplyMatrices(prev, _w);
    u.uNear.value = near;
    u.uFar.value = far;
    u.uKeep.value = this.past ? 1 : 0;
    u.uCalm.value = this.calm;
    const n = Math.min(MOST, this.moving.length);
    u.uMoveN.value = n;
    for (let i = 0; i < n; i++) {
      const { now, was, half } = this.moving[i];
      // Scaled so that inside the box is anything from -1 to 1.
      (u.uMoveBox.value[i] as THREE.Matrix4).copy(now).scale(half).invert().multiply(_w);
      (u.uMovePrev.value[i] as THREE.Matrix4).multiplyMatrices(prev, was).scale(half);
    }
    this.pass.draw(r, b);
    this.sets.reverse();
    this.past = true;
  }
}

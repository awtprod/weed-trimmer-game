import * as THREE from 'three';

/** Surface layers baked on the GPU at load: rgb is an albedo multiplier, a is height (used for bump and roughness). */
export enum Tex {
  Plain, Clapboard, Shingle, Brick, Corrugated, BarnWood, Concrete, Rust, Hay, Bark, Hide, Stucco, Window, Door, Storefront, GarageDoor,
}
export const TEX_COUNT = 16;
/** Metres covered by one repeat for tiling layers. */
export const TEX_SCALE = [2, 2.4, 2.4, 2, 2, 2.4, 3, 2.5, 1.2, 1.5, 1.6, 2.2, 1, 1, 1, 1];
export const TEX_ROUGH = [0.55, 0.7, 0.95, 0.92, 0.42, 0.9, 0.9, 0.8, 1, 1, 0.9, 0.95, 0.1, 0.5, 0.08, 0.5];
export const TEX_METAL = [0, 0, 0, 0, 0.55, 0, 0, 0.4, 0, 0, 0, 0, 0.1, 0, 0.1, 0.1];

const FRAG = /* glsl */ `
precision highp float; in vec2 vUv; out vec4 o; uniform float uL;
float h1(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p, float P){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  #define H(a,b) h1(mod(i + vec2(a,b), P) + 0.13)
  return mix(mix(H(0.,0.),H(1.,0.),f.x), mix(H(0.,1.),H(1.,1.),f.x), f.y); }
float fb(vec2 u, float P){ float s=0.,a=.5; for(int i=0;i<6;i++){ s+=a*vn(u*P,P); P*=2.; a*=.5; } return s; }
void main(){
  vec2 u = vUv; vec3 c = vec3(1.0); float h = 0.5; int L = int(uL + 0.5);
  float dirt = fb(u, 4.0), fine = fb(u + 0.37, 32.0);
  float streak = fb(vec2(u.x, u.y * 0.125 + 0.3), 16.0);
  if (L == 0) { c = vec3(0.90 + 0.12 * dirt); h = 0.6 + 0.04 * fine; }
  else if (L == 1) { // clapboard
    float r = fract(u.y * 16.0); float id = floor(u.y * 16.0);
    float lip = smoothstep(0.0, 0.1, r); c = vec3(mix(0.42, 1.0, lip) * (0.88 + 0.12 * h1(vec2(id, 3.0))) * (0.86 + 0.2 * streak)); h = lip * (1.0 - r * 0.45); }
  else if (L == 2) { // shingles
    float row = floor(u.y * 14.0); vec2 g = vec2(u.x * 10.0 + mod(row, 2.0) * 0.5, u.y * 14.0); vec2 f = fract(g); vec2 id = vec2(mod(floor(g.x), 10.0), row);
    float t = h1(id + 7.0); float gap = smoothstep(0.0, 0.06, f.x) * smoothstep(1.0, 0.94, f.x) * smoothstep(0.0, 0.14, f.y);
    c = vec3((0.62 + 0.42 * t) * (0.75 + 0.4 * fine) * mix(0.35, 1.0, gap)); h = gap * (0.9 - 0.5 * f.y) ; }
  else if (L == 3) { // brick
    float row = floor(u.y * 26.0); vec2 g = vec2(u.x * 9.0 + mod(row, 2.0) * 0.5, u.y * 26.0); vec2 f = fract(g); vec2 id = vec2(mod(floor(g.x), 9.0), row);
    float m = smoothstep(0.0, 0.05, f.x) * smoothstep(1.0, 0.95, f.x) * smoothstep(0.0, 0.14, f.y) * smoothstep(1.0, 0.88, f.y);
    float t = h1(id); c = mix(vec3(0.82, 0.80, 0.76), vec3(0.72 + 0.4 * t, 0.70 + 0.3 * t, 0.68 + 0.26 * t) * (0.8 + 0.35 * fine), m); c *= 0.82 + 0.25 * dirt; h = m * (0.8 + 0.2 * fine); }
  else if (L == 4) { // corrugated steel
    float w = sin(u.x * 6.28318 * 14.0) * 0.5 + 0.5; float seam = smoothstep(0.0, 0.012, abs(fract(u.y * 1.0 + 0.5) - 0.5));
    c = vec3(0.66 + 0.4 * w) * (0.8 + 0.25 * streak) * mix(0.55, 1.0, seam); float rust = smoothstep(0.60, 0.78, dirt * 0.6 + streak * 0.5); c = mix(c, vec3(0.62, 0.38, 0.24) * (0.6 + fine * 0.6), rust * 0.6); h = w; }
  else if (L == 5) { // barn planks
    float id = floor(u.x * 10.0); float f = fract(u.x * 10.0); float gap = smoothstep(0.0, 0.05, f) * smoothstep(1.0, 0.95, f);
    float grain = fb(vec2(u.x * 1.0, u.y * 0.0625 + h1(vec2(id, 1.0))), 32.0); c = vec3((0.62 + 0.3 * h1(vec2(id, 9.0)) + 0.5 * (grain - 0.4)) * mix(0.2, 1.0, gap)); c = mix(c, vec3(0.75, 0.73, 0.70) * (0.5 + grain * 0.6), smoothstep(0.5, 0.75, streak) * 0.45); h = gap * (0.6 + 0.4 * grain); }
  else if (L == 6) { float cr = smoothstep(0.012, 0.0, abs(fb(u, 3.0) - 0.5)); c = vec3(0.78 + 0.3 * (dirt - 0.4) + 0.2 * (fine - 0.5)) * (1.0 - cr * 0.35); h = 0.6 + 0.2 * fine - cr * 0.4; }
  else if (L == 7) { float r = smoothstep(0.3, 0.7, dirt); c = mix(vec3(0.95, 0.9, 0.85), vec3(0.55, 0.31, 0.18), r) * (0.7 + 0.5 * fine); h = 0.6 - 0.3 * r + 0.2 * fine; }
  else if (L == 8) { float s = fb(vec2(u.x * 0.25, u.y), 64.0), s2 = fb(vec2(u.x, u.y * 0.2) + 0.2, 48.0); c = vec3(0.45 + 0.85 * s * s2 * 2.0); h = s; }
  else if (L == 9) { float r = abs(fb(vec2(u.x, u.y * 0.25), 12.0) - 0.48) * 6.0; c = vec3(0.45 + 0.6 * clamp(r, 0.0, 1.0)) * (0.8 + 0.3 * fine); h = clamp(r, 0.0, 1.0); }
  else if (L == 10) { float s = smoothstep(0.49, 0.53, fb(u, 3.0)); c = mix(vec3(0.08, 0.07, 0.07), vec3(0.95, 0.93, 0.89), s) * (0.85 + 0.25 * fine); h = 0.5 + 0.3 * fine; }
  else if (L == 11) { c = vec3(0.85 + 0.22 * (dirt - 0.4)) * (0.88 + 0.2 * fine); h = fine; }
  else if (L == 12) { // window: sashes, blinds, sky reflection baked as a soft gradient
    vec2 e = min(u, 1.0 - u); float fr = step(0.075, min(e.x, e.y)); float mul = step(0.022, abs(u.y - 0.52)); float mv = step(0.012, abs(u.x - 0.5));
    float g = fr * mul * mv; float blind = step(0.55 + 0.0 * dirt, u.y) * (0.65 + 0.35 * step(0.35, fract(u.y * 30.0)));
    vec3 gl = mix(vec3(0.07, 0.10, 0.12), vec3(0.30, 0.36, 0.38), u.y * u.y) + 0.25 * blind * vec3(0.9, 0.85, 0.75); gl += 0.10 * smoothstep(0.03, 0.0, abs(u.x - u.y * 0.6 - 0.2)); c = mix(vec3(0.93), gl, g); h = mix(1.0, 0.2, g); }
  else if (L == 13) { vec2 q = abs(u - vec2(0.5, 0.5)); vec2 p = fract(u * vec2(2.0, 3.0)); vec2 e = min(p, 1.0 - p); float pan = smoothstep(0.10, 0.16, min(e.x, e.y * 1.4)); c = vec3(mix(0.95, 0.80, pan)) * (0.9 + 0.12 * streak); if (length((u - vec2(0.88, 0.47)) * vec2(1.0, 2.1)) < 0.035) c = vec3(1.4, 1.15, 0.5); h = 1.0 - pan * 0.4; }
  else if (L == 14) { vec2 g = vec2(u.x * 3.0, u.y); vec2 f = fract(g); float fr = step(0.03, min(f.x, 1.0 - f.x)) * step(0.05, u.y) * step(u.y, 0.96) * step(0.012, abs(u.y - 0.74));
    vec3 gl = mix(vec3(0.05, 0.06, 0.07), vec3(0.24, 0.30, 0.33), u.y); float shelf = step(0.5, fract(u.y * 5.0)) * step(u.y, 0.6); gl += shelf * 0.12 * vec3(h1(floor(vec2(u.x * 26.0, u.y * 5.0))), h1(floor(vec2(u.x * 26.0, u.y * 5.0)) + 3.0), h1(floor(vec2(u.x * 26.0, u.y * 5.0)) + 9.0)); c = mix(vec3(0.35), gl, fr); h = mix(1.0, 0.2, fr); }
  else { float r = fract(u.y * 5.0); float l = smoothstep(0.0, 0.05, r) * smoothstep(1.0, 0.95, r); vec2 p = fract(u * vec2(4.0, 5.0)); vec2 e = min(p, 1.0 - p); float pan = smoothstep(0.08, 0.13, min(e.x, e.y)); c = vec3(mix(0.45, 1.0, l) * mix(1.0, 0.9, pan) * (0.88 + 0.15 * streak)); h = l * (1.0 - 0.3 * pan); }
  o = vec4(clamp(c * 0.8, 0.0, 1.0), clamp(h, 0.0, 1.0));
}`;

export function bakeSurfaces(r: THREE.WebGLRenderer) {
  const rt = new THREE.WebGLArrayRenderTarget(512, 512, TEX_COUNT, { depthBuffer: false });
  const t = rt.texture;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = Math.min(8, r.capabilities.getMaxAnisotropy());
  const m = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms: { uL: { value: 0 } }, fragmentShader: FRAG, depthTest: false,
    vertexShader: 'out vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  });
  const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m);
  q.frustumCulled = false;
  const s = new THREE.Scene();
  s.add(q);
  const c = new THREE.Camera();
  for (let i = 0; i < TEX_COUNT; i++) {
    m.uniforms.uL.value = i;
    r.setRenderTarget(rt, i);
    r.render(s, c);
  }
  r.setRenderTarget(null);
  m.dispose();
  return t;
}

import * as THREE from 'three';

/**
 * The soft edge of a shadow is five look-ups in a pattern that differs from dot to dot. Here the pattern also turns from picture to picture, so that those that are
 * gathered come out smooth. How far it has turned rides along in the shadow's radius, which every shader is given, in steps too small to matter: see moods.ts.
 */
THREE.ShaderChunk.shadowmap_pars_fragment = THREE.ShaderChunk.shadowmap_pars_fragment.replace('float phi = interleavedGradientNoise( gl_FragCoord.xy )', 'float phi = interleavedGradientNoise( gl_FragCoord.xy + 5.588238 * floor( fract( shadowRadius * 64.0 ) * 16.0 + 0.5 ) )');

/**
 * The sun's shadow picture covers a square 124 metres across that travels along with the truck. Shadows fade out towards the rim of the circle inside it, or a line would
 * run over the land where they all begin.
 */
export const SUN_R = 62;
const RIM = '( 1.0 - smoothstep( 0.6, 1.0, dot( rim, rim ) ) )';
THREE.ShaderChunk.shadowmap_pars_fragment = THREE.ShaderChunk.shadowmap_pars_fragment.replaceAll('return mix( 1.0, shadow, shadowIntensity );', `vec2 rim = shadowCoord.xy * 2.0 - 1.0; return mix( 1.0, shadow, shadowIntensity * ${RIM} );`);

/** Surface layers. Photo surfaces come from files (tools/art/surfaces.py), the rest are drawn on the GPU at load. */
/** Shadows on grass and leaves: one softened look-up in a random spot instead of five. Nobody can see the difference on something that thin, and there is a lot of it. */
export const THIN_SHADOW = THREE.ShaderChunk.shadowmap_pars_fragment.replace(/shadow = \(\s*texture\([\s\S]*?\) \* 0\.2;/, 'shadow = texture( shadowMap, vec3( shadowCoord.xy + ( vec2( phi / PI2, fract( phi * 7.31 ) ) - 0.5 ) * 1.6 * radius, shadowCoord.z ) );');

/**
 * Small plants: the sun's shadow is looked up at each corner of a leaf instead of at each dot of the picture. They stand several deep in front of each other, so
 * most of those dots are never seen, and a blade is smaller than the blur at a shadow's edge anyway.
 */
export function shadeByCorner(s: { vertexShader: string; fragmentShader: string }) {
  s.vertexShader = s.vertexShader
    .replace('#include <shadowmap_pars_vertex>', `#include <shadowmap_pars_vertex>
varying float vShade;
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
uniform sampler2DShadow directionalShadowMap[ NUM_DIR_LIGHT_SHADOWS ];
#endif`)
    .replace('#include <shadowmap_vertex>', `#include <shadowmap_vertex>
vShade = 1.0;
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
{ vec3 c = vDirectionalShadowCoord[ 0 ].xyz / vDirectionalShadowCoord[ 0 ].w; float b = directionalLightShadows[ 0 ].shadowBias;
#ifdef USE_REVERSED_DEPTH_BUFFER
  c.z -= b;
#else
  c.z += b;
#endif
  if (c.x >= 0.0 && c.x <= 1.0 && c.y >= 0.0 && c.y <= 1.0 && c.z <= 1.0) {
    vec2 rim = c.xy * 2.0 - 1.0, e = 0.7 * directionalLightShadows[ 0 ].shadowRadius / directionalLightShadows[ 0 ].shadowMapSize;
    vShade = mix(1.0, 0.5 * (textureLod(directionalShadowMap[ 0 ], vec3(c.xy + e, c.z), 0.0) + textureLod(directionalShadowMap[ 0 ], vec3(c.xy - e, c.z), 0.0)), directionalLightShadows[ 0 ].shadowIntensity * ${RIM});
  } }
#endif`);
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float vShade;')
    .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace(/getShadow\( directionalShadowMap\[ i \][^;]*?vDirectionalShadowCoord\[ i \] \)/, 'vShade'));
}

export enum Tex {
  Plain, Clapboard, Shingle, Brick, Corrugated, BarnWood, Concrete, Rust, Hay, Bark, Hide, Stucco, Window, Door, Storefront, GarageDoor,
  Grass, Weeds, Dirt, Gravel, Asphalt, Soil,
}
export const TEX_COUNT = 22;
/** Which layers are photographs, and the file each one uses. */
const PHOTO: Partial<Record<Tex, string>> = {
  [Tex.Clapboard]: 'clapboard', [Tex.Shingle]: 'shingle', [Tex.Brick]: 'brick', [Tex.Corrugated]: 'steel', [Tex.BarnWood]: 'barn', [Tex.Concrete]: 'concrete',
  [Tex.Rust]: 'rust', [Tex.Hay]: 'hay', [Tex.Bark]: 'bark', [Tex.Stucco]: 'stucco', [Tex.Grass]: 'grass', [Tex.Weeds]: 'weeds', [Tex.Dirt]: 'dirt',
  [Tex.Gravel]: 'gravel', [Tex.Asphalt]: 'asphalt', [Tex.Soil]: 'soil',
};
/** Metres covered by one repeat for tiling layers. */
export const TEX_SCALE = [2, 1.44, 2, 1.12, 1.9, 1.45, 2.8, 2.2, 1.3, 1.2, 1.6, 2.2, 1, 1, 1, 1];
export const TEX_ROUGH = [0.55, 0.62, 0.95, 0.92, 0.45, 0.85, 0.92, 0.75, 1, 1, 0.9, 0.95, 0.1, 0.5, 0.08, 0.5];
export const TEX_METAL = [0, 0, 0, 0, 0.35, 0, 0, 0.3, 0, 0, 0, 0, 0.1, 0, 0.1, 0.1];

export interface Surfaces { col: THREE.Texture; nrm: THREE.Texture }
const images = new Map<string, ImageBitmap>();
/** Downloads the photo surfaces. */
export async function loadSurfaces(onEach: () => void) {
  const l = new THREE.ImageBitmapLoader();
  await Promise.all(Object.values(PHOTO).flatMap((n) => [n, `${n}_n`]).map(async (n) => {
    const url = `tex/${n}.webp`;
    images.set(n, await l.loadAsync(url).catch(() => l.loadAsync(url)));
    onEach();
  }));
}
export const SURFACE_FILES = Object.keys(PHOTO).length * 2;

/** Colour is a multiplier around 1. The second array holds normal xy, roughness and height. */
export const GLSL_SURF = /* glsl */ `
precision highp sampler2DArray; uniform sampler2DArray uSurf; uniform sampler2DArray uSurfN; uniform float uLod;
vec3 sCol(vec2 uv, float L){ vec3 e = texture(uSurf, vec3(uv, L), uLod).rgb; return 2.0 * e * e; }
vec4 sNrm(vec2 uv, float L){ vec4 n = texture(uSurfN, vec3(uv, L)); return vec4(n.xy * 2.0 - 1.0, n.zw); }
vec3 sColG(vec2 uv, float L, vec2 dx, vec2 dy){ vec3 e = textureGrad(uSurf, vec3(uv, L), dx * exp2(uLod), dy * exp2(uLod)).rgb; return 2.0 * e * e; }
vec4 sNrmG(vec2 uv, float L, vec2 dx, vec2 dy){ vec4 n = textureGrad(uSurfN, vec3(uv, L), dx, dy); return vec4(n.xy * 2.0 - 1.0, n.zw); }
`;

const FRAG = /* glsl */ `
precision highp float; in vec2 vUv; out vec4 o; uniform float uL; uniform int uMode; uniform sampler2D uImg;
float h1(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p, float P){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  #define H(a,b) h1(mod(i + vec2(a,b), P) + 0.13)
  return mix(mix(H(0.,0.),H(1.,0.),f.x), mix(H(0.,1.),H(1.,1.),f.x), f.y); }
float fb(vec2 u, float P){ float s=0.,a=.5; for(int i=0;i<6;i++){ s+=a*vn(u*P,P); P*=2.; a*=.5; } return s; }
vec4 surf(vec2 u){
  u = fract(u); vec3 c = vec3(1.0); float h = 0.5; int L = int(uL + 0.5);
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
  return vec4(clamp(c, 0.0, 2.0), clamp(h, 0.0, 1.0));
}
void main(){
  if (uMode == 0) { o = vec4(sqrt(surf(vUv).rgb * 0.5), 1.0); return; }
  if (uMode == 1) { float e = 1.0 / 512.0; vec4 s = surf(vUv);
    vec2 g = vec2(surf(vUv - vec2(e, 0.0)).a - surf(vUv + vec2(e, 0.0)).a, surf(vUv - vec2(0.0, e)).a - surf(vUv + vec2(0.0, e)).a) * 1.1;
    vec3 n = normalize(vec3(g, 1.0)); o = vec4(n.xy * 0.5 + 0.5, 0.5, s.a); return; }
  if (uMode == 2) { o = vec4(texture(uImg, vec2(vUv.x, 1.0 - vUv.y)).rgb, 1.0); return; }
  float y = clamp((1.0 - vUv.y) * 0.25, 0.0006, 0.2494); 
  o = vec4(texture(uImg, vec2(vUv.x, y)).r, texture(uImg, vec2(vUv.x, y + 0.25)).r, texture(uImg, vec2(vUv.x, y + 0.5)).r, texture(uImg, vec2(vUv.x, y + 0.75)).r);
}`;

export function bakeSurfaces(r: THREE.WebGLRenderer, size: number): Surfaces {
  const target = (n: number) => {
    const rt = new THREE.WebGLArrayRenderTarget(n, n, TEX_COUNT, { depthBuffer: false });
    const t = rt.texture;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = Math.min(8, r.capabilities.getMaxAnisotropy());
    return rt;
  };
  const col = target(size), nrm = target(Math.min(size, 512));
  const m = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms: { uL: { value: 0 }, uMode: { value: 0 }, uImg: { value: null } }, fragmentShader: FRAG, depthTest: false,
    vertexShader: 'out vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  });
  const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m);
  q.frustumCulled = false;
  const s = new THREE.Scene();
  s.add(q);
  const c = new THREE.Camera();
  const pass = (rt: THREE.WebGLArrayRenderTarget, i: number, mode: number, img?: string) => {
    let t: THREE.Texture | null = null;
    if (img) {
      t = new THREE.Texture(images.get(img)!);
      t.flipY = false;
      t.generateMipmaps = false;
      t.minFilter = THREE.LinearFilter;
      t.needsUpdate = true;
    }
    m.uniforms.uL.value = i;
    m.uniforms.uMode.value = mode;
    m.uniforms.uImg.value = t;
    // Mipmaps are built once, on the last layer.
    rt.texture.generateMipmaps = i === TEX_COUNT - 1;
    r.setRenderTarget(rt, i);
    r.render(s, c);
    t?.dispose();
  };
  for (let i = 0; i < TEX_COUNT; i++) {
    const f = PHOTO[i as Tex];
    pass(col, i, f ? 2 : 0, f);
    pass(nrm, i, f ? 3 : 1, f && `${f}_n`);
  }
  r.setRenderTarget(null);
  m.dispose();
  for (const b of images.values()) b.close();
  images.clear();
  return { col: col.texture, nrm: nrm.texture };
}

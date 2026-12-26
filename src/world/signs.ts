import * as THREE from 'three';
import { Rng } from '../core/math';
import { TELL_FRAGMENT, TELL_VERTEX } from '../render/steady';
import { U } from '../storm/shared';
import { partDepth, type Structure } from './parts';
import { GIVE, GIVE_NOW, GLSL_GIVE, SWAY } from './sway';

/** `on` is what it is fixed to. */
export interface Sign { id: number; x: number; y: number; z: number; w: number; h: number; rot: number; alive: boolean; on?: Structure }
interface Cell { u: number; v: number; w: number; h: number }

const FONT = '"Overpass Variable", "Overpass", sans-serif';
const S = 2048;

/** Painted things give with what they are fixed to, as its parts do. */
function swings(s: THREE.WebGLProgramParametersWithUniforms) {
  Object.assign(s.uniforms, SWAY, { uLod: U.uLod, uStep: U.uStep, uTime: U.uTime });
  s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nuniform float uTime;${TELL_VERTEX}${GLSL_GIVE}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>\nvGo = vec2(0.0); vec3 psc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)), at = vec3(0.0), gone = vec3(0.0);${GIVE_NOW(true)}\nif (gone != vec3(0.0)) tell(at, gone);`);
  s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uLod;${TELL_FRAGMENT}`).replace('#include <dithering_fragment>', '#include <dithering_fragment>\nif (vGo != vec2(0.0)) gl_FragColor.a = told();');
}

/** Every readable sign in the world, painted into one atlas and drawn in one call. */
export class Signs {
  mesh!: THREE.InstancedMesh;
  readonly list: Sign[] = [];
  private cells: Cell[] = [];
  private cellOf: number[] = [];
  private cache = new Map<string, number>();
  private canvas = document.createElement('canvas');
  private g: CanvasRenderingContext2D;
  private cx = 0;
  private cy = 0;
  private row = 0;

  constructor() {
    this.canvas.width = this.canvas.height = S;
    this.g = this.canvas.getContext('2d')!;
    this.g.fillStyle = '#777';
    this.g.fillRect(0, 0, S, S);
  }

  private cell(key: string, w: number, h: number, paint: (g: CanvasRenderingContext2D, w: number, h: number) => void) {
    const have = this.cache.get(key);
    if (have !== undefined) return have;
    if (this.cx + w > S) {
      this.cx = 0;
      this.cy += this.row + 2;
      this.row = 0;
    }
    if (this.cy + h > S) throw new Error('Sign atlas is full');
    const g = this.g;
    g.save();
    g.translate(this.cx, this.cy);
    g.beginPath();
    g.rect(0, 0, w, h);
    g.clip();
    paint(g, w, h);
    g.restore();
    this.cells.push({ u: this.cx / S, v: 1 - (this.cy + h) / S, w: w / S, h: h / S });
    this.cx += w + 2;
    this.row = Math.max(this.row, h);
    this.cache.set(key, this.cells.length - 1);
    return this.cells.length - 1;
  }

  private put(cell: number, x: number, y: number, z: number, w: number, h: number, rot: number) {
    const s: Sign = { id: this.list.length, x, y, z, w, h, rot, alive: true };
    this.list.push(s);
    this.cellOf.push(cell);
    return s;
  }

  static fit(g: CanvasRenderingContext2D, t: string, max: number, size: number, weight = 700) {
    do {
      g.font = `${weight} ${size}px ${FONT}`;
      size -= 2;
    } while (g.measureText(t).width > max && size > 8);
  }

  highway(x: number, y: number, z: number, rot: number, lines: string[], bg = '#00664b', fg = '#f4f4ee', scale = 1) {
    const c = this.cell(`hw|${bg}|${lines.join('|')}`, 256, 60 + lines.length * 42, (g, w, h) => {
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
      g.strokeStyle = fg;
      g.lineWidth = 5;
      g.beginPath();
      g.roundRect(8, 8, w - 16, h - 16, 14);
      g.stroke();
      g.fillStyle = fg;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      lines.forEach((l, i) => {
        Signs.fit(g, l, w - 44, 36);
        g.fillText(l, w / 2, h / 2 + (i - (lines.length - 1) / 2) * 42 + 3);
      });
    });
    const w = 2.6 * scale;
    return this.put(c, x, y, z, w, (w * (60 + lines.length * 42)) / 256, rot);
  }

  speed(x: number, y: number, z: number, rot: number, n: string, top = 'SPEED LIMIT') {
    const c = this.cell(`sp|${top}|${n}`, 96, 124, (g, w, h) => {
      g.fillStyle = '#f2f1ea';
      g.fillRect(0, 0, w, h);
      g.strokeStyle = '#161616';
      g.lineWidth = 4;
      g.beginPath();
      g.roundRect(5, 5, w - 10, h - 10, 8);
      g.stroke();
      g.fillStyle = '#161616';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      top.split(' ').forEach((t, i) => {
        Signs.fit(g, t, 74, 22);
        g.fillText(t, w / 2, 26 + i * 21);
      });
      Signs.fit(g, n, 74, 58, 800);
      g.fillText(n, w / 2, 90);
    });
    return this.put(c, x, y, z, 0.75, 0.97, rot);
  }

  diamond(x: number, y: number, z: number, rot: number, lines: string[]) {
    const c = this.cell(`di|${lines.join('|')}`, 128, 128, (g) => {
      g.fillStyle = '#f0b51c';
      g.fillRect(0, 0, 128, 128);
      g.strokeStyle = '#1b1a14';
      g.lineWidth = 4;
      g.strokeRect(7, 7, 114, 114);
      g.fillStyle = '#1b1a14';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      lines.forEach((l, i) => {
        Signs.fit(g, l, 104, 34, 800);
        g.fillText(l, 64, 66 + (i - (lines.length - 1) / 2) * 32);
      });
    });
    return this.put(c, x, y, z, 1.1, 1.1, rot);
  }

  billboard(x: number, y: number, z: number, rot: number, b: { bg: string; fg: string; accent: string; big: string; small: string }) {
    const c = this.cell(`bb|${b.big}`, 512, 224, (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, w, h);
      gr.addColorStop(0, b.bg);
      gr.addColorStop(1, b.accent);
      g.fillStyle = gr;
      g.fillRect(0, 0, w, h);
      g.fillStyle = b.fg;
      g.textBaseline = 'middle';
      const words = b.big.split('\n');
      words.forEach((l, i) => {
        Signs.fit(g, l, w - 50, words.length > 1 ? 66 : 84, 900);
        g.fillText(l, 25, (words.length > 1 ? 56 : 80) + i * 64);
      });
      Signs.fit(g, b.small, w - 50, 30, 600);
      g.fillText(b.small, 25, h - 32);
      const r = new Rng(b.big.length * 31);
      for (let i = 0; i < 60; i++) {
        g.fillStyle = `rgba(40,30,20,${r.range(0.02, 0.09)})`;
        g.fillRect(r.range(0, w), 0, r.range(1, 5), h);
      }
    });
    return this.put(c, x, y, z, 11, 4.8, rot);
  }

  shop(x: number, y: number, z: number, rot: number, name: string, bg: string, fg: string, w: number) {
    const c = this.cell(`sh|${name}`, 384, 60, (g, cw, h) => {
      g.fillStyle = bg;
      g.fillRect(0, 0, cw, h);
      g.fillStyle = fg;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      Signs.fit(g, name, cw - 36, 44, 800);
      g.fillText(name, cw / 2, h / 2 + 4);
    });
    return this.put(c, x, y, z, w, (w * 60) / 384, rot);
  }

  /** The town's name painted round its water tower `on`: a band that follows the ball at `at`, `a` wide and `h` high (half sizes), three times about. */
  belt(name: string, on: Structure, at: THREE.Vector3, a: number, h: number) {
    const cv = document.createElement('canvas'), g = cv.getContext('2d')!, W = (cv.width = 2048), H = (cv.height = 128);
    g.fillStyle = '#e8ece4';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#9c2f26';
    for (const y of [0, H - 9]) g.fillRect(0, y, W, 9);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (let i = 0; i < 3; i++) {
      Signs.fit(g, name, W / 3 - 130, 92, 900);
      g.fillText(name, ((i + 0.5) * W) / 3, H / 2 + 5);
      g.beginPath();
      g.arc((i * W) / 3, H / 2, 15, 0, 7);
      if (!i) g.arc(W, H / 2, 15, 0, 7);
      g.fill();
    }
    const tex = new THREE.CanvasTexture(cv), mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55 }), wide = (2 * Math.PI * a * H) / W / h / 2;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    mat.onBeforeCompile = (s) => {
      swings(s);
      s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', 'diffuseColor *= texture2D(map, vMapUv, uLod);');
    };
    const geo = new THREE.SphereGeometry(1, 64, 6, 0, Math.PI * 2, Math.PI / 2 - wide, wide * 2), m = new THREE.InstancedMesh(geo, mat, 1);
    geo.setAttribute('iSway', new THREE.InstancedBufferAttribute(new Float32Array([on.id + 1, 0, 1, 0]), 4));
    m.setMatrixAt(0, new THREE.Matrix4().compose(at, new THREE.Quaternion(), new THREE.Vector3(a + 0.03, h + 0.03, a + 0.03)));
    m.receiveShadow = true;
    return m;
  }

  tex!: THREE.Texture;
  build() {
    const tex = (this.tex = new THREE.CanvasTexture(this.canvas));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const geo = new THREE.BoxGeometry(1, 1, 0.05);
    const rect = new Float32Array(this.list.length * 4);
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55 });
    mat.onBeforeCompile = (s) => {
      swings(s);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aRect; varying float vFace; varying vec3 vBack;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = aRect.xy + uv * aRect.zw; vFace = normal.z; { vec2 z = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz)); vBack = vec3((uv - 0.5) * z, z.x); }');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>
varying float vFace; varying vec3 vBack;
/** What a sign is behind: bare metal, and on a billboard weathered boards side by side, no two of one grey, with dark gaps between them and rain stains running down. */
vec3 behind(){
  if (vBack.z < 5.0) return vec3(0.32, 0.33, 0.33);
  vec2 q = vec2(vBack.x / 1.22, vBack.y / 2.4 + 9.0), i = floor(q), e = (0.5 - abs(q - i - 0.5)) * vec2(1.22, 2.4); float n = fract(sin(dot(i, vec2(12.9898, 78.233))) * 43758.5453), px = fwidth(vBack.x) + fwidth(vBack.y) + 1e-4;
  float run = fract(sin(floor(vBack.x * 9.0) * 41.7) * 917.3) * smoothstep(-2.2, 2.0, vBack.y) * exp(-px * 14.0);
  return mix(vec3(0.150, 0.141, 0.128), vec3(0.235, 0.226, 0.212), n) * (1.0 - 0.28 * run) * (1.0 - 0.7 * smoothstep(0.022 + px, 0.0, min(e.x, e.y)) * min(1.0, 0.03 / px));
}`)
        .replace('#include <map_fragment>', 'if (vFace > 0.5) diffuseColor *= texture2D(map, vMapUv, uLod * 2.0); else diffuseColor.rgb = behind();')
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * 0.06;');
    };
    this.mesh = new THREE.InstancedMesh(geo, mat, this.list.length);
    this.list.forEach((s, i) => {
      const c = this.cells[this.cellOf[i]];
      rect.set([c.u, c.v, c.w, c.h], i * 4);
      this.set(s, true);
    });
    geo.setAttribute('aRect', new THREE.InstancedBufferAttribute(rect, 4));
    // On posts they swing with them. A big one billows as well, and one on a wall rattles on its bolts.
    const sway = new Float32Array(this.list.length * 4);
    for (const { id, on, w } of this.list) if (on && GIVE[on.gives]) sway.set([on.id + 1, 1, 42, w > 5 && on.kind === 'billboard' ? 0.04 : 0.018], id * 4);
    geo.setAttribute('iSway', new THREE.InstancedBufferAttribute(sway, 4));
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.customDepthMaterial = partDepth();
  }

  set(s: Sign, alive: boolean) {
    s.alive = alive;
    const m = new THREE.Matrix4();
    if (alive) m.compose(new THREE.Vector3(s.x, s.y, s.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.rot), new THREE.Vector3(s.w, s.h, 1));
    else m.makeScale(0, 0, 0);
    this.mesh.setMatrixAt(s.id, m);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

export const BILLBOARDS = [
  { bg: '#7b1f1a', accent: '#c0452b', fg: '#ffe9b8', big: "Earl's Beef", small: 'It was fine this morning' },
  { bg: '#0f3f5c', accent: '#2d7d9a', fg: '#ffffff', big: 'Dented?\nCall Gary Hail', small: 'Attorney at claw hammer. 555-0142' },
  { bg: '#1f3d2b', accent: '#5c8a3a', fg: '#f7f3d6', big: "World's Largest\nWeed Trimmer", small: '4 miles. Bring ear protection' },
  { bg: '#e0a21a', accent: '#f2cf5b', fg: '#2a1c08', big: 'Big Dale Shelters', small: 'All of our reviews are from survivors' },
  { bg: '#2b2140', accent: '#7a3b6b', fg: '#ffdca8', big: 'FIREWORKS', small: 'Next to the propane, behind the hay' },
  { bg: '#23323b', accent: '#60727a', fg: '#f5f5ee', big: 'Bad transmission?', small: "Clutch Cargo Auto. We'll get you going forward" },
  { bg: '#f1ece0', accent: '#d7cbb0', fg: '#7b1f1a', big: 'You are going\nthe right way', small: 'if you are backing up' },
  { bg: '#0d5a49', accent: '#0d5a49', fg: '#ffffff', big: 'An overpass is\nnot a shelter', small: 'It is a wind tunnel. Keep driving' },
  { bg: '#38566b', accent: '#a9bcc0', fg: '#fff8e2', big: 'Visit Mulch', small: 'Spread out. Settle down' },
];
export const SHOPS = [
  ['Mulch Hardware', '#2f4a3b', '#f3ecd5'], ['The Rake Diner', '#8f2c24', '#ffeec9'], ['Bank of Mulch', '#d8cfb8', '#2b2a26'], ['Hedge Fund Landscaping', '#3b5d33', '#f6f1dc'],
  ['Shear Delight Hair', '#5a3a63', '#ffe6f2'], ['Sod and Stuff', '#6e5a2a', '#fff4d0'], ['Dirt Cheap Records', '#2a2a2c', '#f2b632'], ['Leaf Me Alone Books', '#28434f', '#f1ead6'],
  ['Turf Wars Paintball', '#4a5a20', '#ffffff'], ['Mulch Municipal Court', '#c9c2b0', '#3a3a38'], ['Edge Lord Lawn Care', '#1f1f22', '#e8493a'], ['Pull Cord Saloon', '#59331d', '#ffdf9c'],
  ['Clippings: The Mulch Daily', '#e7e0ce', '#23231f'], ['Two Stroke Gym', '#a33b22', '#fff2dc'], ['Spool and Line Fabrics', '#3f5f78', '#fff7e6'], ['Compost Office', '#27406b', '#ffffff'],
  ['Mower Better Blues Bar', '#1d2c4d', '#f0c75a'], ['Lawn Order Legal', '#4d4a42', '#f4efe0'], ['Weed It and Reap Seed', '#6b7a2c', '#fff9dc'], ['The Hot Air Cafe', '#b4532a', '#fff1d6'],
  ['Wind Chime Emporium', '#4f7f86', '#fdf7e4'], ['Gone With It Antiques', '#6a3b2e', '#f7dfb0'], ['Trim and Proper Barber', '#23423f', '#f5ead0'], ['Dew Point Laundry', '#cfd9d6', '#26444d'],
  ['Hail No Auto Glass', '#7d1f22', '#ffffff'], ['Funnel Cake Bakery', '#d9a9a0', '#4a2320'], ['Mulch Ado Theater', '#35203f', '#f3cf6b'], ['Sirens Beauty Supply', '#8c4668', '#fff0f4'],
  ['Storm Door and Window', '#d4ccb6', '#3c3326'], ['Grass Roots Realty', '#2d5a37', '#fbf6df'], ['Cold Front Ice Cream', '#a9cdd6', '#1f3f55'], ['Rake and Bake Pizza', '#93281d', '#ffe9b8'],
  ['Dull Blade Sharpening', '#17181c', '#7fd0d8'], ['The Leaning Tire', '#3a3d3f', '#f2efe6'], ['Clover Field Pharmacy', '#e4e1d3', '#2f6b3c'], ['Shed Happens Storage', '#59636b', '#ffffff'],
] as const;

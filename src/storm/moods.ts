import * as THREE from 'three';
import { U } from './shared';
import type { Look } from '../render/pipeline';
import { NIGHT } from '../world/parts';
import { SUN_R } from '../world/textures';
import { damp } from '../core/math';

export interface Mood {
  horizon: string; zenith: string; dark: string; light: string; /** What the rain looks like from outside. */ core: string; dust: string;
  sun: [number, number, number]; sunCol: string; sunPow: number;
  /** How much of the sun gets through the cloud, 0..1. */
  sunOut: number;
  hemiSky: string; hemiGround: string; hemiPow: number;
  cover: number; stormR: number; fog: number; rain: number; wet: number; wind: [number, number];
  /** How much sun catches the rims of the clouds, and how much of it lies in patches on the land beyond the storm. */
  rim: number; patch: number;
  /** What the storm's shadow does to the colours on the ground. */
  shade: [number, number, number];
  look: Look;
}
const lin = (h: string) => new THREE.Color(h);
/** A mood as plain numbers, so that one can go over into another. */
const numbers = (m: Mood) => ({
  horizon: lin(m.horizon).toArray() as number[], zenith: lin(m.zenith).toArray() as number[], dark: lin(m.dark).toArray() as number[], light: lin(m.light).toArray() as number[], dust: lin(m.dust).toArray() as number[], core: lin(m.core).toArray() as number[],
  sunCol: lin(m.sunCol).toArray() as number[], hemiSky: lin(m.hemiSky).toArray() as number[], hemiGround: lin(m.hemiGround).toArray() as number[], sun: new THREE.Vector3(...m.sun).normalize().toArray() as number[],
  shade: [...m.shade] as number[], tint: [...m.look.tint] as number[], cool: [...m.look.cool] as number[], warm: [...m.look.warm] as number[],
  much: [m.sunPow, m.sunOut, m.hemiPow, m.cover, m.stormR, m.fog, m.rain, m.rim, m.patch, m.look.exposure, m.look.saturation, m.look.night, m.look.bloom],
});
type Numbers = ReturnType<typeof numbers>;

/**
 * Lighting presets. Colours are picked as screen colours and converted to linear by three.
 * The rule for all of them: the storm and everything in its shade is cool, and warmth is kept for where the sun gets through: a band along the horizon, a few rims of cloud, far fields.
 */
export const MOODS = {
  /** Late-afternoon plains light sneaking in under a dark base. */
  supercell: {
    horizon: '#dcd1b6', zenith: '#566b7d', dark: '#222b37', light: '#8896a3', core: '#3a434b', dust: '#85674c', sun: [0.75, 0.2, 0.45], sunCol: '#ffe0ab', sunPow: 1.0, sunOut: 0,
    hemiSky: '#98a4ae', hemiGround: '#605a4c', hemiPow: 0.92, cover: 1, stormR: 5200, fog: 0.00021, rain: 0.85, wet: 0.25, wind: [5, 2], rim: 0.55, patch: 1.5, shade: [0.80, 0.855, 0.91],
    look: { exposure: 1.03, saturation: 1.04, tint: [1, 1, 1], cool: [0.95, 0.99, 1.055], warm: [1.04, 1, 0.95], night: 0, bloom: 0.45 },
  },
  /** The sick green sky that means hail. The green is in the core, not on everything. */
  green: {
    horizon: '#cdd2c0', zenith: '#48626b', dark: '#17211f', light: '#6f8280', core: '#3b4845', dust: '#6d5640', sun: [-0.6, 0.24, 0.5], sunCol: '#fbf0cc', sunPow: 1.0, sunOut: 0,
    hemiSky: '#99a7a7', hemiGround: '#585648', hemiPow: 1.04, cover: 1, stormR: 5600, fog: 0.00028, rain: 1, wet: 0.8, wind: [8, -3], rim: 0.3, patch: 0.7, shade: [0.78, 0.88, 0.93],
    look: { exposure: 1.1, saturation: 0.96, tint: [1, 1, 1], cool: [0.93, 1.0, 1.05], warm: [1.03, 1, 0.96], night: 0, bloom: 0.45 },
  },
  /** Low sun, long shadows, orange dust under a blue storm. */
  golden: {
    horizon: '#f7ba6c', zenith: '#607a97', dark: '#292d3b', light: '#8b8a95', core: '#3d4653', dust: '#9c6c49', sun: [0.85, 0.12, -0.35], sunCol: '#ffb45c', sunPow: 1.7, sunOut: 0.42,
    hemiSky: '#99a1ad', hemiGround: '#6b5b4a', hemiPow: 1.06, cover: 0.95, stormR: 4600, fog: 0.00019, rain: 0.5, wet: 0.1, wind: [4, 4], rim: 1.2, patch: 2.1, shade: [0.77, 0.855, 0.885],
    look: { exposure: 1.02, saturation: 1.04, tint: [1, 1, 1], cool: [0.92, 1.0, 1.04], warm: [1.06, 1, 0.9], night: 0, bloom: 0.55 },
  },
  /** Flat steel daylight for the convoy. */
  steel: {
    horizon: '#d6dcda', zenith: '#5e7281', dark: '#252e38', light: '#8e9aa6', core: '#36414b', dust: '#7d6a55', sun: [0.3, 0.4, 0.7], sunCol: '#f6f0e0', sunPow: 1.1, sunOut: 0,
    hemiSky: '#a2adb5', hemiGround: '#645f51', hemiPow: 0.96, cover: 1, stormR: 5600, fog: 0.00025, rain: 0.8, wet: 0.55, wind: [7, 1], rim: 0.3, patch: 0.6, shade: [0.82, 0.875, 0.93],
    look: { exposure: 1.03, saturation: 1.0, tint: [1, 1, 1], cool: [0.955, 0.99, 1.05], warm: [1.03, 1, 0.965], night: 0, bloom: 0.4 },
  },
  /** After sunset: a red band under a dark lid. */
  dusk: {
    horizon: '#e09b5e', zenith: '#2e4059', dark: '#161c26', light: '#56616e', core: '#262e3a', dust: '#5d4a3e', sun: [0.8, 0.16, 0.4], sunCol: '#ffb373', sunPow: 0.62, sunOut: 0.14,
    hemiSky: '#78848f', hemiGround: '#48413b', hemiPow: 0.92, cover: 1, stormR: 5000, fog: 0.00023, rain: 0.6, wet: 0.35, wind: [6, 2], rim: 1.0, patch: 0.9, shade: [0.81, 0.89, 0.915],
    look: { exposure: 1.22, saturation: 1.02, tint: [1, 1, 1], cool: [0.92, 1.0, 1.045], warm: [1.06, 1.0, 0.91], night: 0.35, bloom: 0.6 },
  },
  /** Before breakfast: cold and pale, with fog in the low places. */
  dawn: {
    horizon: '#f4cda6', zenith: '#8198b2', dark: '#36424f', light: '#a0abb8', core: '#4c5a68', dust: '#8a7560', sun: [-0.7, 0.18, 0.5], sunCol: '#ffd9ab', sunPow: 0.85, sunOut: 0,
    hemiSky: '#b0bac5', hemiGround: '#6a645b', hemiPow: 1.0, cover: 1, stormR: 5400, fog: 0.0006, rain: 0.3, wet: 0.6, wind: [3, 2], rim: 0.8, patch: 1.0, shade: [0.83, 0.88, 0.94],
    look: { exposure: 1.05, saturation: 1.02, tint: [1, 1, 1], cool: [0.95, 0.99, 1.06], warm: [1.05, 1, 0.94], night: 0, bloom: 0.5 },
  },
  /** Half the county is in the air. It lies along the ground; the storm stands dark above it. */
  dust: {
    horizon: '#cfa874', zenith: '#7d7770', dark: '#33302f', light: '#94887b', core: '#4b443f', dust: '#9a6a3c', sun: [0.5, 0.3, 0.6], sunCol: '#f6ca8e', sunPow: 0.8, sunOut: 0,
    hemiSky: '#ab9e8d', hemiGround: '#7a6044', hemiPow: 0.96, cover: 1, stormR: 5200, fog: 0.0005, rain: 0.1, wet: 0, wind: [14, 5], rim: 0.5, patch: 0.5, shade: [0.82, 0.88, 0.95],
    look: { exposure: 1.02, saturation: 1.0, tint: [1, 1, 1], cool: [0.94, 0.98, 1.07], warm: [1.05, 1, 0.93], night: 0, bloom: 0.4 },
  },
  night: {
    horizon: '#2b3d52', zenith: '#0e1720', dark: '#080c12', light: '#202c38', core: '#0d161f', dust: '#2b231c', sun: [0.4, 0.5, -0.5], sunCol: '#8fb0d8', sunPow: 0.4, sunOut: 0,
    hemiSky: '#35485c', hemiGround: '#1d1d1e', hemiPow: 0.95, cover: 1, stormR: 9000, fog: 0.0004, rain: 0.9, wet: 1, wind: [9, 3], rim: 0, patch: 0, shade: [0.92, 0.95, 1.0],
    look: { exposure: 1.95, saturation: 0.92, tint: [0.97, 1, 1.04], cool: [0.98, 1, 1.03], warm: [1.03, 1, 0.96], night: 1, bloom: 0.9 },
  },
} satisfies Record<string, Mood>;
export type MoodId = keyof typeof MOODS;

const _x = new THREE.Vector3(), _y = new THREE.Vector3();
const lum = (c: THREE.Color) => c.r * 0.3 + c.g * 0.6 + c.b * 0.1;
export class Lighting {
  readonly hemi = new THREE.HemisphereLight();
  readonly sun = new THREE.DirectionalLight();
  readonly bolt = new THREE.DirectionalLight('#c9d8ff', 0);
  mood: Mood = MOODS.supercell;
  id: MoodId = 'supercell';
  private base = 1;
  /** 0..1: rain and murk closing in for a while, on top of the mood. */
  veil = 0;
  /** How far the clear slot has come over, 0..1. */
  open = 0;
  /** The look of the picture right now, and how much of the sun gets past the cloud that covers it while one mood goes over into the next, 0..1. */
  readonly look: Look = { ...MOODS.supercell.look } as Look;
  sunny = 1;
  private next: MoodId = 'supercell';
  private was = numbers(MOODS.supercell as Mood);
  private at = this.was;
  private to = this.was;
  private left = 0;
  private secs = 0;
  private sunPow = 1;
  private stormR = 5200;
  private fog = 0;
  private rain = 0;
  /** What the kind of storm does to the sky: its share of the usual rain, the least there is, how far the anvil reaches, and how hazy it is: clear under a dry one, thick under a wet one. */
  private readonly has = { rain: 1, wet: 0, anvil: 1, air: 1 };
  private readonly will = { ...this.has };
  get form() { return this.has; }
  set form(v: { rain: number; wet: number; anvil: number }) { this.lean(v, true); }
  /** The storm is of another kind from now on. It gets there about as fast as the cloud itself changes. */
  lean(v: Partial<{ rain: number; wet: number; anvil: number; air: number }>, now = false) {
    Object.assign(this.will, v);
    if (now) Object.assign(this.has, v);
  }
  /** The local dirt against the red dirt at home. It is what the dust is made of. */
  readonly soil = new THREE.Color(1, 1, 1);
  /** Where the main light comes from, which is not where the sun is when cloud is in the way. */
  readonly from = new THREE.Vector3(0, 1, 0);

  constructor(scene: THREE.Scene, shadow: number) {
    scene.add(this.hemi, this.sun, this.sun.target, this.bolt, this.bolt.target);
    if (shadow > 0) {
      this.sun.castShadow = true;
      this.sun.shadow.mapSize.set(shadow, shadow);
      const c = this.sun.shadow.camera;
      c.left = c.bottom = -SUN_R;
      c.right = c.top = SUN_R;
      c.near = 1;
      c.far = 420;
      this.sun.shadow.normalBias = 0.05;
      this.sun.shadow.bias = -0.0004;
      // The radius carries the turn of the pattern in its last few bits, see textures.ts.
      let soft = 1;
      Object.defineProperty(this.sun.shadow, 'radius', { get: () => soft + U.uTick.value / 1024, set: (v: number) => { soft = Math.round(v * 64) / 64; } });
    }
  }

  /**
   * Sets the light. With `secs` it goes over into it bit by bit. What has nothing in between, the side the shadows fall to and what shines in the paint, changes
   * halfway, when cloud has shut the sun off.
   */
  set(id: MoodId, secs = 0) {
    this.next = id;
    this.was = this.at;
    this.to = numbers(MOODS[id]);
    this.left = this.secs = secs;
    if (secs) return;
    this.swap();
    this.mix(1);
    U.uWet.value = this.mood.wet;
    U.uWind.value.set(...this.mood.wind);
    U.uWave.value.copy(U.uWind.value);
    this.sunny = 1;
  }
  private swap() {
    const m = (this.mood = MOODS[(this.id = this.next)] as Mood);
    // Under solid cloud the light comes from the whole sky, mostly overhead: soft-edged shadows under things, not long ones beside them.
    this.from.set(m.sun[0], 0, m.sun[2]).normalize().multiplyScalar(0.55).setY(1.35 - m.sunOut * 2.6).normalize();
    this.sun.shadow.radius = 7 - m.sunOut * 10;
  }
  /** `k` of the way from the last one to the next. */
  private mix(k: number) {
    const a = this.was, b = this.to, n = Object.fromEntries((Object.keys(b) as (keyof Numbers)[]).map((q) => [q, b[q].map((v, i) => a[q][i] + (v - a[q][i]) * k)])) as Numbers;
    this.at = n;
    const [sunPow, sunOut, hemiPow, cover, stormR, fog, rain, rim, patch, exposure, saturation, night, bloom] = n.much;
    U.uHorizon.value.fromArray(n.horizon);
    U.uZenith.value.fromArray(n.zenith);
    U.uCloudDark.value.fromArray(n.dark);
    U.uCloudLight.value.fromArray(n.light);
    U.uDust.value.fromArray(n.dust).multiply(this.soil);
    U.uSunDir.value.fromArray(n.sun).normalize();
    U.uSunCol.value.fromArray(n.sunCol);
    U.uSunOut.value = sunOut;
    U.uCore.value.fromArray(n.core);
    U.uRim.value.fromArray(n.sunCol).multiplyScalar(rim);
    U.uPatch.value = patch;
    U.uCover.value = cover;
    this.sun.color.fromArray(n.sunCol);
    this.hemi.color.fromArray(n.hemiSky);
    this.hemi.groundColor.fromArray(n.hemiGround);
    this.base = hemiPow * 1.22;
    this.sunPow = sunPow;
    this.stormR = stormR;
    this.fog = fog;
    this.rain = rain;
    NIGHT.value = night;
    Object.assign(this.look, { exposure, saturation, night, bloom, tint: n.tint, cool: n.cool, warm: n.warm });
  }

  update(focus: THREE.Vector3, dt = 0) {
    if (this.left > 0) {
      const k = 1 - (this.left = Math.max(0, this.left - dt)) / this.secs;
      if (k >= 0.5 && this.id !== this.next) this.swap();
      this.mix(k * k * (3 - 2 * k));
      this.sunny = Math.min(1, Math.abs(2 * k - 1) * 1.4);
    }
    for (const q of ['rain', 'wet', 'anvil', 'air'] as const) this.has[q] = damp(this.has[q], this.will[q], 0.06, dt);
    // The shadow picture moves in steps of exactly one of its own pixels, across and up as the light sees it, so shadow edges stand still as the truck moves.
    const t = this.sun.target.position, z = this.from, x = _x.set(z.z, 0, -z.x).normalize(), y = _y.crossVectors(z, x), px = (2 * SUN_R) / this.sun.shadow.mapSize.x;
    const a = Math.round(focus.dot(x) / px) * px, b = Math.round(focus.dot(y) / px) * px, c = Math.round(focus.dot(z) / 4) * 4;
    t.set(0, 0, 0).addScaledVector(x, a).addScaledVector(y, b).addScaledVector(z, c);
    this.sun.position.copy(t).addScaledVector(z, 200);
    this.bolt.target.position.copy(focus);
    this.bolt.position.copy(focus).addScaledVector(U.uFlashDir.value, 300);
    this.bolt.position.y += 160;
    U.uVeil.value = this.veil;
    const f0 = this.has, rain = Math.min(1, Math.max(this.rain * f0.rain, f0.wet));
    U.uFog.value = this.fog * f0.air * (1 + this.veil * 2) * (1 - 0.4 * this.open);
    U.uStormR.value = this.stormR * f0.anvil;
    U.uRain.value = rain + (1 - rain) * this.veil;
    const f = U.uFlash.value, pour = U.uPour.value, open = (U.uOpen.value = this.open);
    this.bolt.intensity = f * 2.1;
    // Under a band of rain it is darker and cooler. In the clear slot the sun gets through to the road.
    this.hemi.intensity = this.base * (1 - 0.15 * pour) * (1 + 0.06 * open) + f * 0.77;
    this.sun.intensity = this.sunPow * this.sunny * (1 - 0.7 * pour) * (1 + 1.5 * open);
    U.uShade.value.fromArray(this.at.shade).multiply(_x.set(1 - 0.07 * pour, 1 - 0.03 * pour, 1 + 0.03 * pour));
    U.uLit.value = (lum(this.hemi.color) * this.base * 0.8 + lum(this.sun.color) * this.sun.intensity * 0.6) / Math.PI;
  }
}

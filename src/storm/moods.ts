import * as THREE from 'three';
import { U } from './shared';
import type { Look } from '../render/pipeline';
import { NIGHT } from '../world/parts';
import { SUN_R } from '../world/textures';

export interface Mood {
  horizon: string; zenith: string; dark: string; light: string; dust: string;
  sun: [number, number, number]; sunCol: string; sunPow: number;
  /** How much of the sun gets through the cloud, 0..1. */
  sunOut: number;
  hemiSky: string; hemiGround: string; hemiPow: number;
  cover: number; stormR: number; fog: number; rain: number; wet: number; wind: [number, number];
  look: Look;
}
const lin = (h: string) => new THREE.Color(h);

/** Lighting presets. Colours are picked as screen colours and converted to linear by three. */
export const MOODS = {
  /** Late-afternoon plains light sneaking in under a dark base. */
  supercell: {
    horizon: '#c9c193', zenith: '#5d7a80', dark: '#28343a', light: '#8a9a94', dust: '#85674c', sun: [0.75, 0.2, 0.45], sunCol: '#f3e6cb', sunPow: 1.05, sunOut: 0,
    hemiSky: '#93a6a4', hemiGround: '#6a5b41', hemiPow: 0.98, cover: 1, stormR: 5200, fog: 0.00021, rain: 0.85, wet: 0.25, wind: [5, 2],
    look: { exposure: 1.02, saturation: 1.08, tint: [1, 1, 0.98], night: 0, bloom: 0.45 },
  },
  /** The sick green sky that means hail. */
  green: {
    horizon: '#a8ad98', zenith: '#4c6a6c', dark: '#1b2526', light: '#66776f', dust: '#6d5640', sun: [-0.6, 0.24, 0.5], sunCol: '#f3efd0', sunPow: 1.0, sunOut: 0,
    hemiSky: '#96a6a4', hemiGround: '#5a5440', hemiPow: 1.1, cover: 1, stormR: 5600, fog: 0.0003, rain: 1, wet: 0.8, wind: [8, -3],
    look: { exposure: 1.1, saturation: 0.9, tint: [1.01, 1.0, 0.97], night: 0, bloom: 0.45 },
  },
  /** Low sun, long shadows, orange dust. */
  golden: {
    horizon: '#f0b063', zenith: '#6d7d95', dark: '#3a3338', light: '#b68d74', dust: '#9c6c49', sun: [0.85, 0.12, -0.35], sunCol: '#ffb868', sunPow: 1.5, sunOut: 0.35,
    hemiSky: '#a598a0', hemiGround: '#7a5a3b', hemiPow: 1.25, cover: 0.95, stormR: 4600, fog: 0.00019, rain: 0.5, wet: 0.1, wind: [4, 4],
    look: { exposure: 1, saturation: 1.1, tint: [1.03, 1, 0.94], night: 0, bloom: 0.6 },
  },
  /** Flat steel daylight for the convoy. */
  steel: {
    horizon: '#c3cbc8', zenith: '#66797f', dark: '#333d42', light: '#98a5a6', dust: '#7d6a55', sun: [0.3, 0.4, 0.7], sunCol: '#f2f3ea', sunPow: 1.1, sunOut: 0,
    hemiSky: '#a6b6b8', hemiGround: '#6d6450', hemiPow: 1.0, cover: 1, stormR: 5600, fog: 0.00026, rain: 0.8, wet: 0.55, wind: [7, 1],
    look: { exposure: 1.02, saturation: 0.98, tint: [0.99, 1, 1.02], night: 0, bloom: 0.4 },
  },
  /** After sunset: a red band under a dark lid. */
  dusk: {
    horizon: '#c98f5e', zenith: '#2f4058', dark: '#1a2028', light: '#5f6a74', dust: '#5d4a3e', sun: [0.8, 0.16, 0.4], sunCol: '#e8c09a', sunPow: 0.62, sunOut: 0.12,
    hemiSky: '#6f8298', hemiGround: '#4a4038', hemiPow: 0.92, cover: 1, stormR: 5000, fog: 0.00023, rain: 0.6, wet: 0.35, wind: [6, 2],
    look: { exposure: 1.2, saturation: 1.05, tint: [1.01, 1, 1.01], night: 0.35, bloom: 0.65 },
  },
  /** Before breakfast: cold, pale and foggy. */
  dawn: {
    horizon: '#ecc3a0', zenith: '#8fa6bd', dark: '#4b5764', light: '#b9bcc0', dust: '#8a7560', sun: [-0.7, 0.18, 0.5], sunCol: '#f8e2cc', sunPow: 0.85, sunOut: 0,
    hemiSky: '#b4c2d0', hemiGround: '#6f665a', hemiPow: 1.04, cover: 1, stormR: 5400, fog: 0.00085, rain: 0.3, wet: 0.6, wind: [3, 2],
    look: { exposure: 1.05, saturation: 0.98, tint: [1.01, 1, 1.0], night: 0, bloom: 0.55 },
  },
  /** Half the county is in the air. */
  dust: {
    horizon: '#b98a57', zenith: '#86694a', dark: '#4a3524', light: '#a98a66', dust: '#9a6a3c', sun: [0.5, 0.3, 0.6], sunCol: '#f0c794', sunPow: 0.8, sunOut: 0,
    hemiSky: '#b59a78', hemiGround: '#7a5c3c', hemiPow: 1.0, cover: 1, stormR: 5200, fog: 0.00062, rain: 0.1, wet: 0, wind: [14, 5],
    look: { exposure: 1.0, saturation: 1.0, tint: [1.03, 1, 0.94], night: 0, bloom: 0.4 },
  },
  night: {
    horizon: '#26364a', zenith: '#0c141d', dark: '#070b10', light: '#1c2831', dust: '#2b231c', sun: [0.4, 0.5, -0.5], sunCol: '#8fb0d8', sunPow: 0.4, sunOut: 0,
    hemiSky: '#33475c', hemiGround: '#1c1c1e', hemiPow: 0.95, cover: 1, stormR: 9000, fog: 0.0004, rain: 0.9, wet: 1, wind: [9, 3],
    look: { exposure: 1.6, saturation: 0.95, tint: [0.95, 1, 1.08], night: 1, bloom: 0.9 },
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
  private base = 1;
  /** 0..1: rain and murk closing in for a while, on top of the mood. */
  veil = 0;
  /** What the kind of storm does to the sky: its share of the usual rain, the least there is, and how far the anvil reaches. */
  form = { rain: 1, wet: 0, anvil: 1 };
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

  set(id: MoodId) {
    const m = (this.mood = MOODS[id]);
    U.uHorizon.value.copy(lin(m.horizon));
    U.uZenith.value.copy(lin(m.zenith));
    U.uCloudDark.value.copy(lin(m.dark));
    U.uCloudLight.value.copy(lin(m.light));
    U.uDust.value.copy(lin(m.dust)).multiply(this.soil);
    U.uSunDir.value.set(...(m.sun as [number, number, number])).normalize();
    U.uSunCol.value.copy(lin(m.sunCol));
    U.uSunOut.value = m.sunOut;
    // Under solid cloud the light comes from the whole sky, mostly overhead: soft-edged shadows under things, not long ones beside them.
    this.from.set(m.sun[0], 0, m.sun[2]).normalize().multiplyScalar(0.55).setY(1.35 - m.sunOut * 2.6).normalize();
    this.sun.shadow.radius = 7 - m.sunOut * 10;
    U.uCover.value = m.cover;
    U.uStormR.value = m.stormR;
    U.uFog.value = m.fog;
    U.uRain.value = m.rain;
    U.uWet.value = m.wet;
    U.uWind.value.set(...(m.wind as [number, number]));
    this.sun.color.copy(lin(m.sunCol));
    this.sun.intensity = m.sunPow;
    this.hemi.color.copy(lin(m.hemiSky));
    this.hemi.groundColor.copy(lin(m.hemiGround));
    this.base = m.hemiPow * 1.22;
    NIGHT.value = m.look.night;
  }

  update(focus: THREE.Vector3) {
    // The shadow picture moves in steps of exactly one of its own pixels, across and up as the light sees it, so shadow edges stand still as the truck moves.
    const t = this.sun.target.position, z = this.from, x = _x.set(z.z, 0, -z.x).normalize(), y = _y.crossVectors(z, x), px = (2 * SUN_R) / this.sun.shadow.mapSize.x;
    const a = Math.round(focus.dot(x) / px) * px, b = Math.round(focus.dot(y) / px) * px, c = Math.round(focus.dot(z) / 4) * 4;
    t.set(0, 0, 0).addScaledVector(x, a).addScaledVector(y, b).addScaledVector(z, c);
    this.sun.position.copy(t).addScaledVector(z, 200);
    this.bolt.target.position.copy(focus);
    this.bolt.position.copy(focus).addScaledVector(U.uFlashDir.value, 300);
    this.bolt.position.y += 160;
    U.uVeil.value = this.veil;
    U.uFog.value = this.mood.fog * (1 + this.veil * 2);
    const f0 = this.form, rain = Math.min(1, Math.max(this.mood.rain * f0.rain, f0.wet));
    U.uStormR.value = this.mood.stormR * f0.anvil;
    U.uRain.value = rain + (1 - rain) * this.veil;
    const f = U.uFlash.value;
    this.bolt.intensity = f * 2.1;
    this.hemi.intensity = this.base + f * 0.77;
    U.uLit.value = (lum(this.hemi.color) * this.base * 0.8 + lum(this.sun.color) * this.sun.intensity * 0.6) / Math.PI;
  }
}

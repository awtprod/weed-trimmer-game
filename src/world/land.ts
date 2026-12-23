import * as THREE from 'three';
import { clamp, fbm2, hash2, lerp, noise2, sat, smooth } from '../core/math';
import { HALF, RoadNet, WORLD } from './roads';

/** Terrain heights on a 4 m grid plus a land-use map. Everything that touches the ground asks this class. */
export const GRID = 1536;
export const CELL = WORLD / GRID;
export const enum Field { Pasture, Wheat, Corn, Plowed, Cut, Yard }

const MAP = 1024;

export class Land {
  readonly h = new Float32Array(GRID * GRID);
  /** Metres to the nearest road edge, capped at 60. */
  private readonly roadDist = new Float32Array(GRID * GRID);
  private readonly packed = new Uint16Array(GRID * GRID * 4);
  readonly roads: RoadNet;
  /** R height, G distance to the nearest road edge, B/A terrain slopes (-dh/dx, -dh/dz). */
  readonly heightTex: THREE.DataTexture;
  /** R field type, G gravel/road mask, B wetness, A row direction. */
  readonly landTex: THREE.DataTexture;
  private readonly landData = new Uint8Array(MAP * MAP * 4);

  constructor() {
    this.roads = new RoadNet(Land.raw);
    this.buildHeights();
    this.pack();
    this.heightTex = new THREE.DataTexture(this.packed, GRID, GRID, THREE.RGBAFormat, THREE.HalfFloatType);
    this.heightTex.minFilter = this.heightTex.magFilter = THREE.LinearFilter;
    this.heightTex.needsUpdate = true;
    this.buildLand();
    this.landTex = new THREE.DataTexture(this.landData, MAP, MAP, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.landTex.minFilter = this.landTex.magFilter = THREE.NearestFilter;
    this.landTex.needsUpdate = true;
  }

  static raw(x: number, z: number) {
    const f = 1 / 900;
    let y = (fbm2(x * f + 11, z * f + 5, 4) - 0.5) * 58;
    y += (fbm2(x / 160 + 90, z / 160 + 40, 3) - 0.5) * 4.5;
    const town = 1 - smooth(330, 720, Math.hypot(x, z));
    return lerp(y, 2, town);
  }

  private buildHeights() {
    const near = this.roads;
    for (let j = 0; j < GRID; j++)
      for (let i = 0; i < GRID; i++) this.h[j * GRID + i] = Land.raw(i * CELL - HALF, j * CELL - HALF);
    // River channel.
    for (const r of near.river)
      this.stamp(r.x, r.z, 46, (d, y) => {
        const bank = smooth(r.w * 0.55, r.w * 2.6, d);
        return Math.min(y, lerp(this.riverY(r.x, r.z) - 2.2, y, bank));
      });
    // Flatten a corridor under each road, with shallow bar ditches either side.
    const dist = new Float32Array(GRID * GRID).fill(1e9);
    const ry = new Float32Array(GRID * GRID);
    const ditch = new Float32Array(GRID * GRID);
    for (const road of near.roads)
      for (const s of road.samples) {
        if (s.bridge) continue;
        const R = 44;
        const i0 = Math.max(0, Math.floor((s.x - R + HALF) / CELL));
        const i1 = Math.min(GRID - 1, Math.ceil((s.x + R + HALF) / CELL));
        const j0 = Math.max(0, Math.floor((s.z - R + HALF) / CELL));
        const j1 = Math.min(GRID - 1, Math.ceil((s.z + R + HALF) / CELL));
        for (let j = j0; j <= j1; j++)
          for (let i = i0; i <= i1; i++) {
            const dx = i * CELL - HALF - s.x;
            const dz = j * CELL - HALF - s.z;
            const d = Math.max(0, Math.hypot(dx, dz) - road.half);
            const k = j * GRID + i;
            if (d < dist[k]) {
              dist[k] = d;
              const al = clamp(dx * s.tx + dz * s.tz, -2, 2);
              const nx = road.samples[Math.min(road.samples.length - 1, s.i + 1)];
              ry[k] = s.y + ((nx.y - s.y) / 4) * al;
              ditch[k] = road.kind === 'street' ? 0 : road.kind === 'dirt' ? 0.35 : 0.8;
            }
          }
      }
    for (let k = 0; k < dist.length; k++) {
      const d = dist[k];
      this.roadDist[k] = Math.min(60, d);
      if (d > 40) continue;
      const w = 1 - smooth(9, 38, d);
      let y = lerp(this.h[k], ry[k], w);
      y -= ditch[k] * smooth(4.5, 8, d) * (1 - smooth(9, 15, d));
      this.h[k] = y;
    }
  }

  private pack() {
    const toHalf = THREE.DataUtils.toHalfFloat;
    const inv2C = 1 / (2 * CELL);
    const h = this.h;
    const rd = this.roadDist;
    const out = this.packed;
    for (let j = 0; j < GRID; j++) {
      const jm = j > 0 ? j - 1 : 0;
      const jp = j < GRID - 1 ? j + 1 : GRID - 1;
      const row = j * GRID;
      const rowM = jm * GRID;
      const rowP = jp * GRID;
      for (let i = 0; i < GRID; i++) {
        const im = i > 0 ? i - 1 : 0;
        const ip = i < GRID - 1 ? i + 1 : GRID - 1;
        const k = row + i;
        const o = k * 4;
        out[o] = toHalf(h[k]);
        out[o + 1] = toHalf(rd[k]);
        out[o + 2] = toHalf((h[row + im] - h[row + ip]) * inv2C);
        out[o + 3] = toHalf((h[rowM + i] - h[rowP + i]) * inv2C);
      }
    }
  }

  riverY(x: number, z: number) {
    return Land.raw(x, z) - 3.6;
  }

  private stamp(x: number, z: number, R: number, f: (d: number, y: number) => number) {
    for (let j = Math.max(0, Math.floor((z - R + HALF) / CELL)); j <= Math.min(GRID - 1, (z + R + HALF) / CELL); j++)
      for (let i = Math.max(0, Math.floor((x - R + HALF) / CELL)); i <= Math.min(GRID - 1, (x + R + HALF) / CELL); i++) {
        const d = Math.hypot(i * CELL - HALF - x, j * CELL - HALF - z);
        if (d < R) this.h[j * GRID + i] = f(d, this.h[j * GRID + i]);
      }
  }

  /** Uploads terrain edits made by `flatten`. */
  commit() {
    this.pack();
    this.heightTex.needsUpdate = true;
  }

  /** Levels a pad so buildings sit flat. Call `commit` afterwards. */
  flatten(x: number, z: number, r: number) {
    const y = this.terrain(x, z);
    this.stamp(x, z, r * 1.7, (d, h) => lerp(y, h, smooth(r, r * 1.7, d)));
    return y;
  }

  terrain(x: number, z: number) {
    const fx = clamp((x + HALF) / CELL, 0, GRID - 1.001);
    const fz = clamp((z + HALF) / CELL, 0, GRID - 1.001);
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const u = fx - i;
    const v = fz - j;
    const k = j * GRID + i;
    const h = this.h;
    return (h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + GRID] * (1 - u) + h[k + GRID + 1] * u) * v;
  }

  /** Drivable surface height, including road decks and bridges. */
  ground(x: number, z: number) {
    const t = this.terrain(x, z);
    const r = this.roads.nearest(x, z, 12);
    if (!r) return t;
    const e = r.road.half + 0.9;
    if (r.dist > e + 1.6) return t;
    const deck = r.y + 0.1;
    if (r.bridge) return r.dist < e ? deck : t;
    return lerp(deck, t, smooth(e, e + 1.6, r.dist));
  }

  normal(x: number, z: number, out: THREE.Vector3) {
    const e = 1.2;
    return out.set(this.ground(x - e, z) - this.ground(x + e, z), 2 * e, this.ground(x, z - e) - this.ground(x, z + e)).normalize();
  }

  /** Field layout: warped rectangles that follow the section lines. */
  static fieldAt(x: number, z: number): { type: Field; dir: number; id: number } {
    const wx = x + (noise2(x / 420, z / 420 + 50) - 0.5) * 60;
    const wz = z + (noise2(x / 420 + 80, z / 420) - 0.5) * 60;
    const cx = Math.floor(wx / 330);
    const cz = Math.floor(wz / 240 + (cx & 1) * 0.5);
    const h = hash2(cx * 3 + 7, cz * 5 + 1);
    const type = h < 0.36 ? Field.Pasture : h < 0.64 ? Field.Wheat : h < 0.75 ? Field.Corn : h < 0.87 ? Field.Plowed : Field.Cut;
    return { type, dir: hash2(cx, cz + 77) > 0.5 ? 1 : 0, id: h };
  }

  private buildLand() {
    const px = WORLD / MAP;
    for (let j = 0; j < MAP; j++)
      for (let i = 0; i < MAP; i++) {
        const x = (i + 0.5) * px - HALF;
        const z = (j + 0.5) * px - HALF;
        const f = Land.fieldAt(x, z);
        const k = (j * MAP + i) * 4;
        let type = f.type;
        const town = Math.max(Math.abs(x), Math.abs(z)) < 300;
        if (town) type = Field.Yard;
        const rv = this.roads.riverAt(x, z, 70);
        if (rv.dist < rv.w + 34) type = Field.Pasture;
        this.landData[k] = type;
        this.landData[k + 2] = Math.round(sat(1 - (rv.dist - rv.w) / 26) * 255);
        this.landData[k + 3] = f.dir * 255;
      }
    // Mown verge beside every road.
    for (const r of this.roads.roads) for (const s of r.samples) this.paint(s.x, s.z, r.half + 8, Field.Yard);
  }

  paint(x: number, z: number, r: number, type: Field, gravel = 0) {
    const px = WORLD / MAP;
    const R = r / px;
    const ci = (x + HALF) / px - 0.5;
    const cj = (z + HALF) / px - 0.5;
    for (let j = Math.max(0, Math.floor(cj - R)); j <= Math.min(MAP - 1, cj + R); j++)
      for (let i = Math.max(0, Math.floor(ci - R)); i <= Math.min(MAP - 1, ci + R); i++) {
        if ((i - ci) ** 2 + (j - cj) ** 2 > R * R) continue;
        const k = (j * MAP + i) * 4;
        this.landData[k] = type;
        this.landData[k + 1] = Math.max(this.landData[k + 1], gravel * 255);
      }
    if (this.landTex) this.landTex.needsUpdate = true;
  }

  field(x: number, z: number): Field {
    const px = WORLD / MAP;
    const i = clamp(Math.floor((x + HALF) / px), 0, MAP - 1);
    const j = clamp(Math.floor((z + HALF) / px), 0, MAP - 1);
    return this.landData[(j * MAP + i) * 4] as Field;
  }
}

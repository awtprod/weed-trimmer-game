import * as THREE from 'three';
import { clamp, hash2, hypot, lerp, noise2, sat, smooth } from '../core/math';
import { Place } from './places';
import { HALF, RoadNet, WORLD } from './roads';

/** Terrain heights on a 4 m grid plus a land-use map. Everything that touches the ground asks this class. */
export const GRID = 1536;
export const CELL = WORLD / GRID;
export const enum Field { Pasture, Wheat, Corn, Plowed, Cut, Yard }

const MAP = 1024;

// IEEE-754 float32 -> float16 LUT (Jeroen van der Zijp)
const _f32 = new Float32Array(1);
const _u32 = new Uint32Array(_f32.buffer);
const _base = new Uint16Array(512);
const _shift = new Uint8Array(512);
for (let i = 0; i < 256; i++) {
  const e = i - 127;
  if (e < -24) {
    _base[i] = 0x0000; _base[i | 0x100] = 0x8000;
    _shift[i] = _shift[i | 0x100] = 24;
  } else if (e < -14) {
    _base[i] = 0x0400 >> (-e - 14); _base[i | 0x100] = (0x0400 >> (-e - 14)) | 0x8000;
    _shift[i] = _shift[i | 0x100] = -e - 1;
  } else if (e <= 15) {
    _base[i] = (e + 15) << 10; _base[i | 0x100] = ((e + 15) << 10) | 0x8000;
    _shift[i] = _shift[i | 0x100] = 13;
  } else if (e < 128) {
    _base[i] = 0x7c00; _base[i | 0x100] = 0xfc00;
    _shift[i] = _shift[i | 0x100] = 24;
  } else {
    _base[i] = 0x7c00; _base[i | 0x100] = 0xfc00;
    _shift[i] = _shift[i | 0x100] = 13;
  }
}

function toHalf(v: number): number {
  _f32[0] = v;
  const x = _u32[0];
  const idx = (x >>> 23) & 0x1ff;
  return _base[idx] + ((x & 0x007fffff) >>> _shift[idx]);
}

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

  constructor(readonly place: Place) {
    this.roads = new RoadNet((x, z) => this.raw(x, z), place);
    this.buildHeights();
    this.heightTex = new THREE.DataTexture(this.packed, GRID, GRID, THREE.RGBAFormat, THREE.HalfFloatType);
    this.heightTex.minFilter = this.heightTex.magFilter = THREE.LinearFilter;
    this.buildLand();
    this.landTex = new THREE.DataTexture(this.landData, MAP, MAP, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.landTex.minFilter = this.landTex.magFilter = THREE.NearestFilter;
    this.landTex.needsUpdate = true;
  }

  /** The lie of the land before roads and bluffs. Level where the town is. */
  raw(x: number, z: number) {
    const r2 = x * x + z * z;
    if (r2 >= 518400) return this.place.base(x, z);
    return lerp(this.place.base(x, z), 2, 1 - smooth(330, 720, Math.sqrt(r2)));
  }

  private buildHeights() {
    const near = this.roads;
    const h = this.h;
    const base = this.place.base;
    for (let j = 0; j < GRID; j++) {
      const z = j * CELL - HALF;
      const z2 = z * z;
      const row = j * GRID;
      for (let i = 0; i < GRID; i++) {
        const x = i * CELL - HALF;
        const r2 = x * x + z2;
        if (r2 >= 518400) {
          h[row + i] = base(x, z);
        } else {
          const t = clamp((Math.sqrt(r2) - 330) / 390, 0, 1);
          const s = t * t * (3 - 2 * t);
          h[row + i] = 2 + (base(x, z) - 2) * s;
        }
      }
    }
    this.raise();
    // River channel.
    for (const r of near.river) {
      const ry0 = this.riverY(r.x, r.z) - 2.2;
      const w0 = r.w * 0.55;
      const wSpan = r.w * 2.05;
      this.stamp(r.x, r.z, 46, (d, y) => {
        const t = clamp((d - w0) / wSpan, 0, 1);
        const bank = t * t * (3 - 2 * t);
        const v = ry0 + (y - ry0) * bank;
        return v < y ? v : y;
      });
    }
    // Flatten a corridor under each road, with shallow bar ditches either side.
    const dist = new Float32Array(GRID * GRID).fill(1e9);
    const ry = new Float32Array(GRID * GRID);
    const ditch = new Float32Array(GRID * GRID);
    const invCell = 1 / CELL;
    const R = 44;
    for (const road of near.roads) {
      const half = road.half;
      const dVal = road.kind === 'street' ? 0 : road.kind === 'dirt' ? 0.35 : 0.8;
      const samples = road.samples;
      const last = samples.length - 1;
      for (let si = 0; si <= last; si++) {
        const s = samples[si];
        if (s.bridge) continue;
        const nxY = (samples[si < last ? si + 1 : last].y - s.y) * 0.25;
        const sx = s.x, sz = s.z, sy = s.y, stx = s.tx, stz = s.tz;
        const i0 = Math.max(0, Math.floor((sx - R + HALF) * invCell));
        const i1 = Math.min(GRID - 1, Math.ceil((sx + R + HALF) * invCell));
        const j0 = Math.max(0, Math.floor((sz - R + HALF) * invCell));
        const j1 = Math.min(GRID - 1, Math.ceil((sz + R + HALF) * invCell));
        for (let j = j0; j <= j1; j++) {
          const dz = j * CELL - HALF - sz;
          const dz2 = dz * dz;
          const row = j * GRID;
          for (let i = i0; i <= i1; i++) {
            const k = row + i;
            const cur = dist[k];
            if (cur === 0) continue;
            const dx = i * CELL - HALF - sx;
            const r2 = dx * dx + dz2;
            const lim = cur + half;
            if (r2 >= lim * lim) continue;
            const rawD = Math.sqrt(r2);
            const d = rawD > half ? rawD - half : 0;
            if (d < cur) {
              dist[k] = d;
              const al = clamp(dx * stx + dz * stz, -2, 2);
              ry[k] = sy + nxY * al;
              ditch[k] = dVal;
            }
          }
        }
      }
    }
    const roadDist = this.roadDist;
    for (let j = 0; j < GRID; j++) {
      const gz = Math.abs(j * CELL - HALF);
      const row = j * GRID;
      for (let i = 0; i < GRID; i++) {
        const k = row + i;
        const d = dist[k];
        roadDist[k] = d < 60 ? d : 60;
        if (d > 40) continue;
        const t = clamp((d - 9) / 29, 0, 1);
        const w = 1 - t * t * (3 - 2 * t);
        let y = h[k] + (ry[k] - h[k]) * w;
        const dv = ditch[k];
        if (dv > 0 && d > 4.5 && d < 15) {
          const gx = Math.abs(i * CELL - HALF);
          const m = gx > gz ? gx : gz;
          if (m > 236) {
            y -= dv * smooth(236, 285, m) * smooth(4.5, 8, d) * (1 - smooth(9, 15, d));
          }
        }
        h[k] = y;
      }
    }
  }

  /** Bluffs, dunes and terraces, standing back from every road and from the creek. */
  private raise() {
    const { relief } = this.place;
    if (!relief) return;
    // How far off the nearest road or creek is, spread out over a coarse grid.
    const S = 4, N = GRID / S, C = CELL * S, d = new Float32Array(N * N).fill(1e6);
    const invC = 1 / C;
    const dot = (x: number, z: number, r: number) => {
      const i = Math.round((x + HALF) * invC), j = Math.round((z + HALF) * invC);
      if (i >= 0 && j >= 0 && i < N && j < N) {
        const k = j * N + i;
        if (r < d[k]) d[k] = r;
      }
    };
    for (const r of this.roads.roads) for (const s of r.samples) dot(s.x, s.z, 0);
    for (const r of this.roads.river) dot(r.x, r.z, 20);
    const diag = 1.414 * C;
    for (let j = 0; j < N; j++) {
      const row = j * N;
      const up = row - N;
      for (let i = 0; i < N; i++) {
        const k = row + i;
        let v = d[k];
        if (i > 0 && d[k - 1] + C < v) v = d[k - 1] + C;
        if (j > 0) {
          if (d[up + i] + C < v) v = d[up + i] + C;
          if (i > 0 && d[up + i - 1] + diag < v) v = d[up + i - 1] + diag;
          if (i + 1 < N && d[up + i + 1] + diag < v) v = d[up + i + 1] + diag;
        }
        d[k] = v;
      }
    }
    for (let j = N - 1; j >= 0; j--) {
      const row = j * N;
      const dn = row + N;
      for (let i = N - 1; i >= 0; i--) {
        const k = row + i;
        let v = d[k];
        if (i + 1 < N && d[k + 1] + C < v) v = d[k + 1] + C;
        if (j + 1 < N) {
          if (d[dn + i] + C < v) v = d[dn + i] + C;
          if (i + 1 < N && d[dn + i + 1] + diag < v) v = d[dn + i + 1] + diag;
          if (i > 0 && d[dn + i - 1] + diag < v) v = d[dn + i - 1] + diag;
        }
        d[k] = v;
      }
    }
    const h = this.h;
    const invS = 1 / S;
    const maxU = N - 1.001;
    for (let j = 0; j < GRID; j++) {
      const z = j * CELL - HALF;
      const z2 = z * z;
      const v = j * invS < maxU ? j * invS : maxU;
      const b = v | 0;
      const fv = v - b;
      const qRow = b * N;
      const row = j * GRID;
      for (let i = 0; i < GRID; i++) {
        const x = i * CELL - HALF;
        const r2 = x * x + z2;
        if (r2 <= 313600) continue; // 560^2
        const u = i * invS < maxU ? i * invS : maxU;
        const a = u | 0;
        const q = qRow + a;
        const d00 = d[q], d10 = d[q + 1], d01 = d[q + N], d11 = d[q + N + 1];
        if (d00 <= 42 && d10 <= 42 && d01 <= 42 && d11 <= 42) continue;
        const fu = u - a;
        const near = (d00 + (d10 - d00) * fu) * (1 - fv) + (d01 + (d11 - d01) * fu) * fv;
        if (near <= 42) continue;
        const kn = smooth(42, 150, near);
        const kr = r2 >= 810000 ? 1 : smooth(560, 900, Math.sqrt(r2));
        const k = kn * kr;
        if (k > 0.001) h[row + i] += k * relief(x, z, h[row + i]);
      }
    }
  }

  private pack() {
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
    return this.raw(x, z) - 3.6;
  }

  private stamp(x: number, z: number, R: number, f: (d: number, y: number) => number) {
    const invCell = 1 / CELL;
    const R2 = R * R;
    const j0 = Math.max(0, Math.floor((z - R + HALF) * invCell));
    const j1 = Math.min(GRID - 1, Math.floor((z + R + HALF) * invCell));
    const i0 = Math.max(0, Math.floor((x - R + HALF) * invCell));
    const i1 = Math.min(GRID - 1, Math.floor((x + R + HALF) * invCell));
    const h = this.h;
    for (let j = j0; j <= j1; j++) {
      const dz = j * CELL - HALF - z;
      const dz2 = dz * dz;
      const row = j * GRID;
      for (let i = i0; i <= i1; i++) {
        const dx = i * CELL - HALF - x;
        const r2 = dx * dx + dz2;
        if (r2 < R2) h[row + i] = f(Math.sqrt(r2), h[row + i]);
      }
    }
  }

  /** Uploads terrain edits made by `flatten`. */
  commit() {
    this.pack();
    this.heightTex.needsUpdate = true;
  }

  /** Levels a pad so buildings sit flat. Call `commit` afterwards. */
  flatten(x: number, z: number, r: number, y = this.terrain(x, z)) {
    this.stamp(x, z, r * 1.7, (d, h) => lerp(y, h, smooth(r, r * 1.7, d)));
    return y;
  }

  /** Farm ponds: where they are and how high the water stands. */
  readonly ponds: { x: number; z: number; r: number; y: number }[] = [];
  /** Digs a pond with a low bank round it. */
  pond(x: number, z: number, r: number) {
    let low = 1e9;
    for (let a = 0; a < 6.28; a += 0.4) low = Math.min(low, this.terrain(x + Math.cos(a) * r * 1.25, z + Math.sin(a) * r * 1.25));
    const y = low - 0.35;
    this.stamp(x, z, r * 2, (d, h) => (d < r ? y - 1.6 * (1 - (d / r) ** 2) - 0.02 : lerp(Math.max(y + 0.55, h - (h - y) * 0.5), h, smooth(r * 1.15, r * 2, d)) * smooth(r, r * 1.2, d) + y * (1 - smooth(r, r * 1.2, d))));
    this.ponds.push({ x, z, r, y });
    this.soak(x, z, r + 5);
  }
  private soak(x: number, z: number, r: number) {
    const px = WORLD / MAP, R = r / px, ci = (x + HALF) / px - 0.5, cj = (z + HALF) / px - 0.5;
    for (let j = Math.max(0, Math.floor(cj - R)); j <= Math.min(MAP - 1, cj + R); j++) for (let i = Math.max(0, Math.floor(ci - R)); i <= Math.min(MAP - 1, ci + R); i++)
      if ((i - ci) ** 2 + (j - cj) ** 2 < R * R) { const k = (j * MAP + i) * 4; this.landData[k] = Field.Pasture; this.landData[k + 2] = 255; }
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
  fieldAt(x: number, z: number): { type: Field; dir: number; id: number } {
    const { fields: F, size: [sx, sz], pivots } = this.place;
    if (pivots) {
      // Round irrigated fields inside square sections, with whatever grows on its own in the corners.
      const cx = Math.floor(x / sx), cz = Math.floor(z / sz), h = hash2(cx * 3 + 7, cz * 5 + 1), r = hypot(x - (cx + 0.5) * sx, z - (cz + 0.5) * sz);
      if (h < 0.55) return r < sx * 0.485 ? { type: h < 0.2 ? Field.Corn : h < 0.42 ? Field.Wheat : h < 0.48 ? Field.Plowed : Field.Cut, dir: h > 0.3 ? 1 : 0, id: h } : { type: Field.Pasture, dir: 0, id: h };
    }
    const wx = x + (noise2(x / 420, z / 420 + 50) - 0.5) * 60;
    const wz = z + (noise2(x / 420 + 80, z / 420) - 0.5) * 60;
    const cx = Math.floor(wx / sx);
    const cz = Math.floor(wz / sz + (cx & 1) * 0.5);
    const h = hash2(cx * 3 + 7, cz * 5 + 1);
    const type = h < F[0] ? Field.Pasture : h < F[0] + F[1] ? Field.Wheat : h < F[0] + F[1] + F[2] ? Field.Corn : h < F[0] + F[1] + F[2] + F[3] ? Field.Plowed : Field.Cut;
    return { type, dir: hash2(cx, cz + 77) > 0.5 ? 1 : 0, id: h };
  }

  private buildLand() {
    const px = WORLD / MAP;
    const invPx = 1 / px;
    const data = this.landData;
    const { fields: F, size: [sx, sz], pivots } = this.place;
    const invSx = 1 / sx, invSz = 1 / sz, inv420 = 1 / 420;
    const f0 = F[0], f1 = f0 + F[1], f2 = f1 + F[2], f3 = f2 + F[3];
    const pivR2 = (sx * 0.485) * (sx * 0.485);

    for (let j = 0; j < MAP; j++) {
      const z = (j + 0.5) * px - HALF;
      const az = Math.abs(z);
      const z420 = z * inv420;
      const row = j * MAP;
      for (let i = 0; i < MAP; i++) {
        const x = (i + 0.5) * px - HALF;
        let type: Field = Field.Pasture;
        let dir = 0, tone = 60;
        let hitPivot = false;
        if (pivots) {
          const pcx = Math.floor(x * invSx), pcz = Math.floor(z * invSz);
          const ph = hash2(pcx * 3 + 7, pcz * 5 + 1);
          if (ph < 0.55) {
            hitPivot = true;
            const dx = x - (pcx + 0.5) * sx, dz = z - (pcz + 0.5) * sz;
            if (dx * dx + dz * dz < pivR2) {
              type = ph < 0.2 ? Field.Corn : ph < 0.42 ? Field.Wheat : ph < 0.48 ? Field.Plowed : Field.Cut;
              dir = ph > 0.3 ? 1 : 0;
              tone = (ph * 4391) % 120;
            } else {
              type = Field.Pasture;
            }
          }
        }
        if (!hitPivot) {
          const x420 = x * inv420;
          const wx = x + (noise2(x420, z420 + 50) - 0.5) * 60;
          const wz = z + (noise2(x420 + 80, z420) - 0.5) * 60;
          const cx = Math.floor(wx * invSx);
          const cz = Math.floor(wz * invSz + (cx & 1) * 0.5);
          const fh = hash2(cx * 3 + 7, cz * 5 + 1);
          type = fh < f0 ? Field.Pasture : fh < f1 ? Field.Wheat : fh < f2 ? Field.Corn : fh < f3 ? Field.Plowed : Field.Cut;
          dir = hash2(cx, cz + 77) > 0.5 ? 1 : 0;
          tone = hash2(cx + 31, cz * 3 + 5) * 120;
        }
        if (az < 300 && Math.abs(x) < 300) type = Field.Yard;
        const k = (row + i) * 4;
        data[k] = type;
        if (type === Field.Yard) data[k + 1] = 30;
        // Which way the rows run, and a shade of this field's own.
        data[k + 3] = dir * 128 + tone;
      }
    }
    // Stamp river corridor directly from river samples instead of 1M spatial queries.
    const rvBest = new Float32Array(MAP * MAP).fill(1e9);
    for (const v of this.roads.river) {
      const reach = v.w + 34;
      const reach2 = reach * reach;
      const R = reach * invPx;
      const ci = (v.x + HALF) * invPx - 0.5;
      const cj = (v.z + HALF) * invPx - 0.5;
      const j0 = Math.max(0, Math.floor(cj - R));
      const j1 = Math.min(MAP - 1, Math.ceil(cj + R));
      const i0 = Math.max(0, Math.floor(ci - R));
      const i1 = Math.min(MAP - 1, Math.ceil(ci + R));
      for (let j = j0; j <= j1; j++) {
        const dz = (j + 0.5) * px - HALF - v.z;
        const dz2 = dz * dz;
        const row = j * MAP;
        for (let i = i0; i <= i1; i++) {
          const dx = (i + 0.5) * px - HALF - v.x;
          const r2 = dx * dx + dz2;
          if (r2 >= reach2) continue;
          const idx = row + i;
          const d = Math.sqrt(r2);
          if (d < rvBest[idx]) {
            rvBest[idx] = d;
            const k = idx * 4;
            data[k] = Field.Pasture;
            data[k + 1] = 0;
            data[k + 2] = Math.round(sat(1 - (d - v.w) / 26) * 255);
          }
        }
      }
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

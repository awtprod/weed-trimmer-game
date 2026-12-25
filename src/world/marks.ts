import { hypot, Rng } from '../core/math';
import { Builder, PartField, Structure } from './parts';
import { Tex } from './textures';

const WHITE = '#dfe2df', STEEL = '#9ea3a1';

/** A wind turbine, parked in the gale with its blades feathered. 78 m to the hub. */
export function turbine(f: PartField, x: number, y: number, z: number, rot: number, turn: number): Structure {
  const b = new Builder(f, 'turbine', x, y, z, rot, 6), H = 78, n = 6;
  b.add('cyl', 0, 0.2, 0, 9, 1, 9, Tex.Concrete, '#a8a498', { hold: 400 });
  for (let i = 0; i < n; i++) {
    const w = 4.3 - (i + 0.5) * 0.3;
    b.add('cyl', 0, ((i + 0.5) / n) * H, 0, w, H / n + 0.05, w, Tex.Plain, WHITE, { hold: 84 - i * 2 });
  }
  b.box(0, H + 1.6, 0.8, 3.4, 3.5, 9.5, Tex.Plain, WHITE, { hold: 68 });
  b.add('ball', 0, H + 1.6, 6.2, 3.2, 3.2, 3.6, Tex.Plain, '#cfd3d1', { hold: 66, flap: 'whirl' });
  for (let k = 0; k < 3; k++) {
    const a = turn + (k * Math.PI * 2) / 3, s = Math.sin(a), c = Math.cos(a);
    for (const [at, len, w, t] of [[6.5, 11, 2.5, 0.7], [18, 13, 2.1, 0.45], [31, 14, 1.3, 0.25]]) b.box(-s * at, H + 1.6 + c * at, 6.4, w * 0.45, len, t + 0.5, Tex.Plain, WHITE, { rz: a, hold: 58, flap: 'whirl' });
  }
  b.box(0, 1.6, 2.2, 1, 2.2, 0.1, Tex.Door, '#8b9290', { hold: 90 });
  b.collide(0, 0, 2.2, 0, 12, 1e6);
  return b.st;
}

/** A pumpjack, nodding or not. */
export function pumpjack(f: PartField, x: number, y: number, z: number, rot: number, nod: number, paint: string): Structure {
  const b = new Builder(f, 'pumpjack', x, y, z, rot, 5), o = { hold: 62 };
  b.box(0, 0.15, 0, 2.6, 0.35, 9, Tex.Concrete, '#a39d8f', { hold: 300 });
  for (const s of [-1, 1]) for (const q of [-1, 1]) b.box(s * 0.62, 2.55, q * 0.75, 0.2, 5, 0.2, Tex.Rust, paint, { rz: s * 0.17, rx: q * 0.27, hold: 64 });
  b.box(0, 2.3, 0, 1.4, 0.12, 0.9, Tex.Rust, paint, o);
  // The beam rocks on the post: horse head over the well, weights at the other end.
  const c = Math.cos(nod), s = Math.sin(nod), at = (q: number, up = 0): [number, number] => [5.1 + up * c - q * s, q * c + up * s];
  const beam = (q: number, l: number, w: number, h: number, up = 0, col = paint) => { const [yy, zz] = at(q, up); b.box(0, yy, zz, w, h, l, Tex.Rust, col, { rx: nod, hold: 56 }); };
  beam(-0.2, 7.8, 0.34, 0.55);
  beam(4.0, 0.9, 0.42, 2.0, -0.3);
  beam(4.35, 0.5, 0.42, 1.3, -0.5);
  { const [yy, zz] = at(4.55, -1.2); b.box(0, yy / 2, zz, 0.05, yy, 0.05, Tex.Plain, '#3b3d3c', { hold: 50 }); b.add('cyl', 0, 0.8, zz, 0.45, 1.6, 0.45, Tex.Rust, '#6b4a34', { hold: 90 }); }
  for (const e of [-1, 1]) {
    const [yy, zz] = at(-3.6);
    b.box(e * 0.72, (yy + 1.7) / 2, (zz - 3.1) / 2, 0.12, hypot(yy - 1.7, zz + 3.1), 0.12, Tex.Rust, paint, { rx: Math.atan2(zz + 3.1, yy - 1.7) * 0.5, hold: 54 });
    b.box(e * 0.78, 1.8, -2.9, 0.26, 2.7, 1.05, Tex.Rust, '#3a3c3b', { rx: nod * 3, hold: 58 });
  }
  b.box(0, 1, -2.9, 1.1, 1.7, 1.3, Tex.Rust, '#5d625f', { hold: 66 });
  b.box(0, 0.8, -4.1, 0.9, 0.9, 0.9, Tex.Plain, '#8b2f22', { hold: 60 });
  b.collide(0, 0, 1.1, 4.2, 4, 1e6);
  return b.st;
}
/** The tanks the oil goes into. */
export function battery(f: PartField, x: number, y: number, z: number, rot: number): Structure {
  const b = new Builder(f, 'battery', x, y, z, rot, 7);
  for (let i = 0; i < 3; i++) {
    b.add('cyl', -4.4 + i * 4.4, 2.6, 0, 3.7, 5.2, 3.7, Tex.Corrugated, i === 1 ? '#b7a98c' : '#c5bba2', { hold: 60 });
    b.add('cone', -4.4 + i * 4.4, 5.5, 0, 3.8, 0.7, 3.8, Tex.Corrugated, '#a89d84', { hold: 50 });
  }
  b.box(0, 5.4, 2, 10.4, 0.1, 0.8, Tex.Corrugated, STEEL, { hold: 48 });
  b.box(0, 6.3, 2.38, 10.4, 0.06, 0.06, Tex.Plain, '#d6b13a', { hold: 44 });
  for (const s of [-1, 1]) b.box(s * 5.1, 5.85, 2.38, 0.06, 0.95, 0.06, Tex.Plain, '#d6b13a', { hold: 44 });
  // Stairs up to it, with a rail on both sides.
  const up = 5.35, lean = 0.52, run = up * Math.tan(lean), slope = up / Math.cos(lean), n = 20;
  for (const s of [-1, 1]) {
    b.box(5.2 + run / 2, up / 2, 2 + s * 0.36, 0.2, slope, 0.05, Tex.Plain, STEEL, { rz: lean, hold: 50 });
    b.box(5.2 + run / 2, up / 2 + 0.95, 2 + s * 0.36, 0.05, slope, 0.05, Tex.Plain, '#d6b13a', { rz: lean, hold: 44 });
    for (const t of [0.04, 0.35, 0.66, 0.97]) b.box(5.2 + run * (1 - t), up * t + 0.48, 2 + s * 0.36, 0.05, 0.95, 0.05, Tex.Plain, '#d6b13a', { hold: 44 });
  }
  for (let i = 1; i <= n; i++) b.box(5.2 + run * (1 - i / (n + 1)), (up * i) / (n + 1), 2, 0.24, 0.035, 0.7, Tex.Plain, '#8e9490', { hold: 46 });
  b.box(0, 0.3, 3.6, 13, 0.6, 0.4, Tex.Stucco, '#8d7a5c', { hold: 200 });
  b.collide(0, 0, 6.4, 1.9, 5, 1e6);
  return b.st;
}
/** A round steel stock tank. Stands beside a windmill. */
export function stockTank(f: PartField, x: number, y: number, z: number): Structure {
  const b = new Builder(f, 'stocktank', x, y, z, 0, 4);
  b.add('cyl', 0, 0.35, 0, 7.4, 0.75, 7.4, Tex.Corrugated, '#a9aeab', { hold: 56 });
  b.add('cyl', 0, 0.68, 0, 7.1, 0.1, 7.1, Tex.Window, '#3f5a62', { hold: 58 });
  b.add('cyl', 0, 0.02, 0, 12, 0.08, 12, Tex.Stucco, '#8b7656', { hold: 400 });
  b.collide(0, 0, 3.7, 0, 0.8, 900);
  return b.st;
}
/** One span of a centre-pivot sprinkler: pipe, truss and the wheeled tower at its far end. */
export function pivotSpan(f: PartField, x: number, y: number, z: number, rot: number, len: number, y1: number, first: boolean): Structure {
  const b = new Builder(f, 'pivot', x, y, z, rot, len * 0.6), H = 3.9, sl = Math.atan2(y1 - y, len), pipe = { hold: 44, rx: -sl }, mid = (y1 - y) / 2;
  b.box(0, H + mid + 0.25, len / 2, 0.18, 0.18, len, Tex.Plain, '#c9cdca', pipe);
  for (const s of [-1, 1]) b.box(s * 0.55, H + mid - 0.75, len / 2, 0.06, 0.06, len * 0.82, Tex.Plain, STEEL, pipe);
  for (let i = 1; i < 7; i++) for (const s of [-1, 1]) b.box(s * 0.28, H + (y1 - y) * (i / 7) - 0.25, (len * i) / 7, 0.05, 1.15, 0.05, Tex.Plain, STEEL, { rz: s * 0.5, hold: 42 });
  for (let i = 1; i < 9; i++) b.box(0, H + (y1 - y) * (i / 9) - 1.1, (len * i) / 9, 0.03, 2.4, 0.03, Tex.Plain, '#2f3231', { hold: 38, shake: 0.14 });
  const tower = (zz: number, yy: number) => {
    for (const s of [-1, 1]) {
      b.box(s * 1.15, yy + H / 2, zz, 0.12, H + 0.4, 0.12, Tex.Plain, STEEL, { rz: s * 0.5, hold: 46 });
      b.add('cyl', s * 2.05, yy + 0.62, zz, 1.25, 0.34, 1.25, Tex.Plain, '#1c1d1c', { rx: Math.PI / 2, hold: 50 });
    }
    b.box(0, yy + 0.75, zz, 4.1, 0.12, 0.12, Tex.Plain, STEEL, { hold: 46 });
  };
  tower(len, y1 - y);
  if (first) { b.add('cyl', 0, 2, 0, 0.5, 4.3, 0.5, Tex.Plain, STEEL, { hold: 70 }); b.box(0, 0.1, 0, 3, 0.3, 3, Tex.Concrete, '#a8a498', { hold: 300 }); b.box(0.8, 1.4, 0.6, 0.6, 1, 0.4, Tex.Plain, '#3e5a4a', { hold: 60 }); }
  b.collide(0, len, 2.1, 0.7, 4, 700);
  return b.st;
}
/** Four metres of dry-laid limestone wall. */
export function stoneWall(f: PartField, r: Rng, x: number, y: number, z: number, rot: number, rise: number): Structure {
  const b = new Builder(f, 'stonewall', x, y, z, rot, 3), tones = ['#b5aa8f', '#a69b80', '#c2b89d', '#968c74', '#aba28a'], tilt = -Math.atan2(rise, 4);
  for (let row = 0; row < 3; row++) {
    let at = -2 - (row % 2) * 0.35;
    while (at < 1.95) {
      const l = r.range(0.5, 1.05), h = 0.36;
      b.box(r.range(-0.05, 0.05), row * 0.33 + 0.14 + ((at + l / 2) / 4) * rise, at + l / 2, 0.62 - row * 0.07 + r.range(-0.05, 0.05), h, l - 0.03, Tex.Concrete, r.pick(tones), { ry: r.range(-0.05, 0.05), rx: tilt, hold: 70 - row * 6 });
      at += l;
    }
  }
  b.collide(0, 0, 0.35, 2, 1.1, 2600);
  return b.st;
}
/** Round cotton modules in their yellow or pink wrap, left at the end of the rows. */
export function cotton(f: PartField, r: Rng, x: number, y: (x: number, z: number) => number, z: number, rot: number): Structure {
  const b = new Builder(f, 'cotton', x, y(x, z), z, rot, 8), c = r.pick(['#e8c33a', '#e79bb4', '#e8c33a']);
  for (let i = 0; i < r.int(3, 6); i++) {
    const q = i * 2.7;
    b.add('cyl', 0, 1.15, q - 6, 2.35, 2.4, 2.35, Tex.Plain, c, { rx: Math.PI / 2, hold: 50 });
    for (const s of [-1, 1]) b.add('cyl', 0, 1.15, q - 6 + s * 1.21, 2.1, 0.04, 2.1, Tex.Stucco, '#e9e6dc', { rx: Math.PI / 2, hold: 50 });
  }
  b.collide(0, 0, 1.2, 7.5, 2.3, 3000);
  return b.st;
}

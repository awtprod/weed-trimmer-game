import { hypot, Rng } from '../core/math';
import { Builder, PartField, Structure } from './parts';
import { Tex } from './textures';

const TRIM = '#e8e4d8';
const HOUSE = ['#e9e3d2', '#c9d3cf', '#d8c9a8', '#a9b7b5', '#e6d9c0', '#b9a58a', '#8fa3a6', '#d9b7a0', '#cfd6c0', '#f0ece0'];
const ROOF = ['#4b4540', '#5b4a3f', '#3e4347', '#6a5548', '#51504a'];
const BRICK = ['#a8705a', '#8f5d4d', '#b58a6c', '#86594b', '#c2a283', '#a57a64'];
/** What shows when a door stands open. */
const DARK = '#0b0a09';
const AWN = ['#8b2f2a', '#2f5d50', '#28486b', '#b98a2b', '#59385c'];

function win(b: Builder, x: number, y: number, z: number, w: number, h: number, ax: 'x' | 'z', lit: boolean) {
  const e = { emis: lit ? 1 : 0, hold: 34 };
  const t = 0.1;
  if (ax === 'z') {
    b.box(x, y, z, w, h, 0.07, Tex.Window, '#ffffff', e);
    b.box(x, y - h / 2 - 0.05, z, w + 0.24, t, 0.2, Tex.Plain, TRIM);
    b.box(x, y + h / 2 + 0.06, z, w + 0.24, 0.13, 0.15, Tex.Plain, TRIM);
  } else {
    b.box(x, y, z, 0.07, h, w, Tex.Window, '#ffffff', e);
    b.box(x, y - h / 2 - 0.05, z, 0.2, t, w + 0.24, Tex.Plain, TRIM);
    b.box(x, y + h / 2 + 0.06, z, 0.15, 0.13, w + 0.24, Tex.Plain, TRIM);
  }
}

/** What gathers round any house: gutters and downspouts, vents, a dish, the power meter and a hose. `w`, `d` its size, `h` the height of its eaves, `y0` of its floor, `along` when the ridge runs its long way. */
function dress(b: Builder, r: Rng, w: number, d: number, h: number, y0: number, along: boolean) {
  const over = 0.42, G = '#d8d8d0', S = '#8f948f';
  for (const s of [-1, 1]) {
    if (along) b.box(0, h - 0.02, s * (d / 2 + over + 0.14), w + 1, 0.11, 0.12, Tex.Plain, G, { hold: 29, shake: 0.03 });
    else b.box(s * (w / 2 + over), h - 0.12, 0, 0.12, 0.11, d + 0.9, Tex.Plain, G, { hold: 29, shake: 0.03 });
    for (const q of [-1, 1]) {
      const x = along ? q * (w / 2 - 0.12) : s * (w / 2 + 0.15), z = along ? s * (d / 2 + 0.15) : q * (d / 2 - 0.12);
      b.box(x, (y0 + h) / 2, z, 0.08, h - y0 - 0.1, 0.08, Tex.Plain, G, { hold: 31 });
      b.box(along ? x : x + s * 0.2, y0 + 0.04, along ? z + s * 0.2 : z, along ? 0.08 : 0.4, 0.07, along ? 0.4 : 0.08, Tex.Plain, G, { hold: 31 });
    }
  }
  const m = r.chance(0.5) ? 1 : -1;
  b.box(m * (w / 2 + 0.17), y0 + 1.45, -d * 0.4, 0.13, 0.5, 0.32, Tex.Plain, S, { hold: 42 });
  b.add('cyl', m * (w / 2 + 0.25), y0 + 1.55, -d * 0.4, 0.2, 0.13, 0.2, Tex.Plain, '#c9d2d0', { rz: Math.PI / 2, hold: 42 });
  b.add('cyl', m * (w / 2 + 0.15), (y0 + 1.7 + h) / 2, -d * 0.4, 0.05, h - y0 - 1.4, 0.05, Tex.Plain, S, { hold: 42 });
  // Coiled hose on its tap, and basement or crawl-space vents low in the wall.
  if (r.chance(0.6)) for (let i = 0; i < 2; i++) b.add('cyl', -m * (w / 2 + 0.2), y0 + 0.55, d * 0.36, 0.5 - i * 0.14, 0.09 + i * 0.05, 0.5 - i * 0.14, Tex.Plain, i ? '#1f3a26' : '#3c6b43', { rz: Math.PI / 2, hold: 25 });
  if (r.chance(0.55)) {
    const x = m * w * 0.33, z = along ? -d / 2 - 0.5 : -d * 0.42, y = h + (along ? 0.2 : 0.5);
    b.add('cyl', x, y + 0.2, z, 0.05, 0.6, 0.05, Tex.Plain, S, { hold: 27 });
    b.add('cyl', x, y + 0.55, z, 0.62, 0.05, 0.62, Tex.Plain, '#b9bdb9', { rx: 1.0, ry: 0.5, hold: 25, shake: 0.05 });
    b.box(x, y + 0.72, z + 0.3, 0.05, 0.05, 0.4, Tex.Plain, S, { rx: -0.5, hold: 25 });
  }
}

/** Shutters either side of a window. */
function shutters(b: Builder, x: number, y: number, z: number, w: number, h: number, ax: 'x' | 'z', col: string) {
  for (const s of [-1, 1]) {
    if (ax === 'z') b.box(x + s * (w / 2 + 0.3), y, z, 0.38, h + 0.1, 0.06, Tex.BarnWood, col, { hold: 27, flap: { free: s > 0 ? '+x' : '-x', to: z > 0 ? '+z' : '-z', far: 0.9 } });
    else b.box(x, y, z + s * (w / 2 + 0.3), 0.06, h + 0.1, 0.38, Tex.BarnWood, col, { hold: 27, flap: { free: s > 0 ? '+z' : '-z', to: x > 0 ? '+x' : '-x', far: 0.9 } });
  }
}

/** Wall split into panels, so the storm can peel it one sheet at a time. */
function wall(b: Builder, x0: number, z0: number, x1: number, z1: number, y0: number, h: number, tex: Tex, col: string, panel = 2.6) {
  const L = hypot(x1 - x0, z1 - z0);
  const n = Math.max(1, Math.round(L / panel));
  const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const x = x0 + (x1 - x0) * t;
    const z = z0 + (z1 - z0) * t;
    if (alongX) b.box(x, y0 + h / 2, z, L / n, h, 0.18, tex, col);
    else b.box(x, y0 + h / 2, z, 0.18, h, L / n, tex, col);
  }
}

function gable(b: Builder, x: number, y: number, z: number, w: number, d: number, rise: number, roof: string, wallTex: Tex, wallCol: string, tex = Tex.Shingle, over = 0.45) {
  const a = Math.atan2(rise, w / 2);
  const L = hypot(w / 2, rise) + over;
  const n = Math.max(2, Math.round(d / 2.6));
  for (const s of [-1, 1])
    for (let i = 0; i < n; i++)
      b.box(x + s * (w / 4 + (over * Math.cos(a)) / 2), y + rise / 2 - (over * Math.sin(a)) / 2 + 0.08, z - (d + over * 2) / 2 + ((i + 0.5) / n) * (d + over * 2), L, 0.12, (d + over * 2) / n, tex, roof, { rz: -s * a, hold: 36, flap: { free: s > 0 ? '+x' : '-x', to: '+y', far: 0.06 } });
  b.add('prism', x, y + rise / 2, z, w - 0.05, rise, d, wallTex, wallCol, { hold: 44 });
  b.box(x, y + rise + 0.1, z, 0.3, 0.1, d + over * 2, Tex.Plain, roof, { hold: 34 });
}

export function farmhouse(f: PartField, r: Rng, x: number, y: number, z: number, rot: number): Structure {
  const b = new Builder(f, 'house', x, y, z, rot, 11);
  const col = r.pick(HOUSE);
  const roof = r.pick(ROOF);
  const two = r.chance(0.55);
  const w = r.range(8.5, 11);
  const d = r.range(7.5, 9.5);
  const h = two ? 5.7 : 3;
  const shut = r.chance(0.65) ? r.pick(['#2f4a44', '#3b3f46', '#6b2f2a', '#2d4258', '#4c5638']) : null;
  b.box(0, 0.2, 0, w + 0.3, 0.7, d + 0.3, Tex.Concrete, '#9b968c', { hold: 200 });
  for (let k = 0; k < (two ? 2 : 1); k++) {
    const y0 = 0.5 + k * 2.85;
    wall(b, -w / 2, -d / 2, w / 2, -d / 2, y0, 2.85, Tex.Clapboard, col);
    wall(b, -w / 2, d / 2, w / 2, d / 2, y0, 2.85, Tex.Clapboard, col);
    wall(b, -w / 2, -d / 2, -w / 2, d / 2, y0, 2.85, Tex.Clapboard, col);
    wall(b, w / 2, -d / 2, w / 2, d / 2, y0, 2.85, Tex.Clapboard, col);
    for (const s of [-1, 1]) {
      for (const wx of [-w * 0.32, w * 0.32]) {
        win(b, wx, y0 + 1.6, s * (d / 2 + 0.11), 1.1, 1.5, 'z', r.chance(0.6));
        if (shut) shutters(b, wx, y0 + 1.6, s * (d / 2 + 0.13), 1.1, 1.5, 'z', shut);
      }
      for (const wz of [-d * 0.25, d * 0.25]) win(b, s * (w / 2 + 0.11), y0 + 1.6, wz, 1.05, 1.5, 'x', r.chance(0.5));
    }
    if (k) win(b, 0, y0 + 1.6, d / 2 + 0.11, 1.1, 1.5, 'z', true);
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(sx * w / 2, 0.5 + h / 2, sz * d / 2, 0.26, h, 0.26, Tex.Plain, TRIM);
  const rise = r.range(2.2, 3.1);
  gable(b, 0, 0.5 + h, 0, w, d, rise, roof, Tex.Clapboard, col);
  dress(b, r, w, d, 0.5 + h, 0.5, false);
  // Boards along the slopes of each gable end, a vent up in the peak, and a pipe or two through the roof.
  const ga = Math.atan2(rise, w / 2), gl = hypot(w / 2, rise) + 0.45;
  for (const s of [-1, 1]) {
    for (const q of [-1, 1]) b.box(q * (w / 4 + 0.2), 0.5 + h + rise / 2 - 0.1, s * (d / 2 + 0.44), gl, 0.2, 0.05, Tex.Plain, TRIM, { rz: -q * ga, hold: 31 });
    b.box(0, 0.5 + h + rise * 0.55, s * (d / 2 + 0.03), 0.6, 0.8, 0.08, Tex.GarageDoor, '#d9d5c8', { hold: 40 });
  }
  b.add('cyl', -w * 0.18, 0.5 + h + rise * 0.72, d * 0.2, 0.11, 0.7, 0.11, Tex.Plain, '#55595a', { hold: 33 });
  b.add('cyl', w * 0.12, 0.5 + h + rise * 0.8, d * 0.05, 0.3, 0.45, 0.3, Tex.Corrugated, '#a9aca8', { hold: 30 });
  // Porch
  b.box(0, 0.35, d / 2 + 1.2, w * 0.8, 0.25, 2.3, Tex.BarnWood, '#9a8a76', { hold: 60 });
  b.box(0, 3.25, d / 2 + 1.25, w * 0.86, 0.12, 2.7, Tex.Shingle, roof, { rx: 0.13, hold: 32, flap: { free: '+z', to: '+y', far: 0.09 } });
  for (let i = 0; i < 4; i++) b.box(-w * 0.37 + (i * w * 0.74) / 3, 1.74, d / 2 + 2.2, 0.15, 2.68, 0.15, Tex.Plain, TRIM);
  b.box(0, 3.0, d / 2 + 2.2, w * 0.8, 0.22, 0.14, Tex.Plain, TRIM, { hold: 34 });
  for (const s of [-1, 1]) {
    b.box(s * w * 0.37, 3.11, d / 2 + 1.15, 0.12, 0.2, 2.2, Tex.Plain, TRIM, { rx: 0.13, hold: 34 });
    for (const ry of [1.32, 0.62]) b.box(s * w * 0.247, ry, d / 2 + 2.2, w * 0.247, 0.07, 0.09, Tex.Plain, TRIM);
    for (let i = 0; i < 9; i++) b.box(s * (w * 0.135 + ((i + 0.5) / 9) * w * 0.225), 0.97, d / 2 + 2.2, 0.045, 0.66, 0.045, Tex.Plain, TRIM, { hold: 30 });
    b.box(s * w * 0.37, 0.8, d / 2 + 2.2, 0.21, 0.7, 0.21, Tex.Plain, TRIM);
    b.box(s * w * 0.37, 0.12, d / 2 + 1.2, 0.05, 0.3, 2.1, Tex.BarnWood, '#6f6353', { hold: 60 });
  }
  // Something to sit on, a light by the door and a mat.
  if (r.chance(0.7)) { b.box(-w * 0.26, 0.86, d / 2 + 0.62, 1.3, 0.07, 0.5, Tex.BarnWood, '#7d5a3a', { hold: 24 }); b.box(-w * 0.26, 1.18, d / 2 + 0.36, 1.3, 0.5, 0.06, Tex.BarnWood, '#7d5a3a', { hold: 24 }); for (const s of [-1, 1]) b.box(-w * 0.26 + s * 0.6, 0.72, d / 2 + 0.6, 0.06, 0.55, 0.5, Tex.BarnWood, '#6b4c31', { hold: 24 }); }
  b.box(0.72, 2.25, d / 2 + 0.2, 0.14, 0.26, 0.16, Tex.Plain, '#ffe2ab', { hold: 32, emis: 0.9 });
  b.box(0, 0.49, d / 2 + 0.7, 0.9, 0.03, 0.5, Tex.Plain, '#4d3f33', { hold: 20 });
  b.box(0, 1.6, d / 2 + 0.115, 1.24, 2.36, 0.07, Tex.Plain, TRIM, { hold: 41 });
  b.box(0, 1.6, d / 2 + 0.13, 0.98, 2.18, 0.05, Tex.Plain, DARK, { hold: 40 });
  b.door([[b.box(0, 1.6, d / 2 + 0.18, 1, 2.2, 0.06, Tex.Door, r.pick(AWN), { hold: 40 }), -1, 1.75]], [[0, 0, d / 2 + 4.1], [0, 0.475, d / 2 + 2.15], [0, 0.475, d / 2 + 0.75], [0, 0.5, d / 2 - 0.7]]);
  b.box(0, 0.12, d / 2 + 2.6, 1.6, 0.3, 0.6, Tex.Concrete, '#aaa69c', { hold: 200 });
  b.box(0, 0.0, d / 2 + 3.05, 1.6, 0.18, 0.5, Tex.Concrete, '#a29e94', { hold: 200 });
  b.box(w * 0.28, 0.5 + h + 1.9, -d * 0.2, 0.75, 2.4, 0.75, Tex.Brick, '#96523f', { hold: 48 });
  b.box(w * 0.28, 0.5 + h + 3.15, -d * 0.2, 0.92, 0.14, 0.92, Tex.Concrete, '#8f8a80', { hold: 44 });
  b.add('cyl', w * 0.28, 0.5 + h + 3.4, -d * 0.2, 0.28, 0.4, 0.28, Tex.Brick, '#b0684c', { hold: 38 });
  b.box(-w / 2 - 0.6, 0.55, -d * 0.2, 0.9, 0.9, 0.9, Tex.Corrugated, '#c8cac6');
  b.collide(0, 0, w / 2, d / 2, h + 3, 1e6);
  return b.st;
}

export function ranch(f: PartField, r: Rng, x: number, y: number, z: number, rot: number): Structure {
  const b = new Builder(f, 'house', x, y, z, rot, 12);
  const col = r.pick(HOUSE);
  const roof = r.pick(ROOF);
  const brick = r.chance(0.45);
  const tex = brick ? Tex.Brick : Tex.Clapboard;
  const c = brick ? r.pick(BRICK) : col;
  const w = r.range(12, 15);
  const d = r.range(7, 8.5);
  b.box(0, 0.1, 0, w + 0.4, 0.4, d + 0.4, Tex.Concrete, '#a09b90', { hold: 200 });
  wall(b, -w / 2, -d / 2, w / 2, -d / 2, 0.2, 2.8, tex, c);
  wall(b, -w / 2, d / 2, w / 2, d / 2, 0.2, 2.8, tex, c);
  wall(b, -w / 2, -d / 2, -w / 2, d / 2, 0.2, 2.8, tex, c);
  wall(b, w / 2, -d / 2, w / 2, d / 2, 0.2, 2.8, tex, c);
  // Ridge runs along the long side, so the gable is built turned a quarter turn.
  const rise = r.range(1.5, 2.1);
  const a = Math.atan2(rise, d / 2);
  const n = Math.round(w / 2.6);
  for (const s of [-1, 1])
    for (let i = 0; i < n; i++)
      b.box(-(w + 1) / 2 + ((i + 0.5) / n) * (w + 1), 3 + rise / 2, s * (d / 4 + 0.2), (w + 1) / n, 0.12, hypot(d / 2, rise) + 0.5, Tex.Shingle, roof, { rx: s * a, hold: 36, flap: { free: s > 0 ? '+z' : '-z', to: '+y', far: 0.065 } });
  b.add('prism', 0, 3 + rise / 2, 0, d - 0.05, rise, w, Tex.Clapboard, col, { ry: Math.PI / 2, hold: 46 });
  dress(b, r, w, d, 3, 0.2, true);
  b.box(0, 3 + rise + 0.08, 0, w + 1, 0.1, 0.32, Tex.Plain, roof, { hold: 34 });
  for (const q of [-0.2, 0.1, 0.27]) b.box(w * q, 3 + rise * 0.62, -d * 0.2, 0.32, 0.22, 0.3, Tex.Plain, '#5b5e5f', { hold: 30 });
  b.box(-w * 0.32, 1.32, d / 2 + 0.1, 4.5, 2.5, 0.09, Tex.Plain, TRIM, { hold: 44 });
  b.box(w * 0.05, 1.32, d / 2 + 0.1, 1.24, 2.36, 0.08, Tex.Plain, TRIM, { hold: 41 });
  b.box(w * 0.05 + 0.85, 1.9, d / 2 + 0.2, 0.14, 0.26, 0.16, Tex.Plain, '#ffe2ab', { hold: 32, emis: 0.9 });
  b.box(w * 0.05, 0.16, d / 2 + 0.8, 1.7, 0.2, 1.3, Tex.Concrete, '#b3aea3', { hold: 200 });
  // A hoop over the garage on some.
  if (r.chance(0.35)) { b.box(-w * 0.32, 3.35, d / 2 + 0.75, 1.3, 0.9, 0.05, Tex.Plain, '#e9ebea', { hold: 28 }); b.box(-w * 0.32, 3.05, d / 2 + 1.0, 0.46, 0.03, 0.46, Tex.Plain, '#d2541f', { hold: 28 }); }
  b.box(-w * 0.32, 1.3, d / 2 + 0.12, 4.2, 2.3, 0.09, Tex.GarageDoor, '#efece2', { hold: 43 });
  b.box(w * 0.05, 1.3, d / 2 + 0.12, 0.98, 2.13, 0.06, Tex.Plain, DARK, { hold: 40 });
  b.door([[b.box(w * 0.05, 1.3, d / 2 + 0.17, 1, 2.15, 0.06, Tex.Door, r.pick(AWN), { hold: 40 }), -1, 1.75]], [[w * 0.05, 0, d / 2 + 2.4], [w * 0.05, 0.26, d / 2 + 0.95], [w * 0.05, 0.28, d / 2 - 0.7]]);
  win(b, w * 0.2, 1.75, d / 2 + 0.11, 1.8, 1.4, 'z', r.chance(0.6));
  win(b, w * 0.38, 1.75, d / 2 + 0.11, 1.1, 1.3, 'z', r.chance(0.6));
  for (const q of [-0.35, -0.1, 0.18, 0.38]) win(b, w * q, 1.75, -d / 2 - 0.11, 1.1, 1.2, 'z', r.chance(0.5));
  for (const s of [-1, 1]) win(b, s * (w / 2 + 0.11), 1.75, 0, 1.2, 1.3, 'x', r.chance(0.5));
  b.box(-w * 0.32, 0.06, d / 2 + 3.4, 4.6, 0.12, 6.4, Tex.Concrete, '#b3aea3', { hold: 300 });
  b.box(w * 0.3, 0.5, -d / 2 - 0.7, 0.9, 0.9, 0.9, Tex.Corrugated, '#c8cac6');
  b.collide(0, 0, w / 2, d / 2, 5, 1e6);
  return b.st;
}

/** The one with a raised middle: a tall narrow hall for the hay with a low shed along each side. */
function hallBarn(b: Builder, w: number, d: number, col: string, roof: string) {
  const h = 6.6, a = 2.7, low = 2.7, up = 4.5, rise = 2.6, n = Math.round(d / 2.6), sl = Math.atan2(up - low, a), sw = hypot(a, up - low) + 0.35, X = w / 2 + a;
  for (const s of [-1, 1]) {
    wall(b, (s * w) / 2, -d / 2, (s * w) / 2, d / 2, up - 0.4, h - up + 0.4, Tex.BarnWood, col, 2.6);
    wall(b, s * X, -d / 2, s * X, d / 2, 0, low, Tex.BarnWood, col, 2.6);
    for (let i = 0; i < n; i++) b.box(s * (w / 2 + a / 2 + 0.12), (low + up) / 2 + 0.06, -(d + 0.7) / 2 + ((i + 0.5) / n) * (d + 0.7), sw, 0.12, (d + 0.7) / n, Tex.Corrugated, roof, { rz: -s * sl, hold: 32, flap: { free: s > 0 ? '+x' : '-x', to: '+y', far: 0.09 } });
    const z = (s * d) / 2;
    wall(b, -w / 2, z, -1.9, z, 0, h, Tex.BarnWood, col, 2.3);
    wall(b, 1.9, z, w / 2, z, 0, h, Tex.BarnWood, col, 2.3);
    b.box(0, 3.9 + (h - 3.9) / 2, z, 3.8, h - 3.9, 0.18, Tex.BarnWood, col, { hold: 38 });
    // The ends of the sheds, sawn off in steps below their roofs.
    for (const q of [-1, 1]) {
      for (let i = 0; i < 3; i++) { const t = low + (up - low) * ((i + 0.35) / 3); b.box(q * (X - (a * (i + 0.5)) / 3), t / 2, z, a / 3, t, 0.14, Tex.BarnWood, col, { hold: 37 }); }
      b.box(q * (w / 2 + a / 2 + 0.1), (low + up) / 2 - 0.08, s * (d / 2 + 0.1), sw, 0.2, 0.07, Tex.Plain, TRIM, { rz: -q * sl, hold: 32 });
      b.box(q * 0.95, 1.95, s * (d / 2 + 0.12), 1.86, 3.8, 0.12, Tex.BarnWood, col, { hold: 33, shake: 0.03 });
      for (const k of [-1, 1]) b.box(q * 0.95, 1.95, s * (d / 2 + 0.2), 0.15, 4.2, 0.06, Tex.Plain, TRIM, { rz: 0.44 * k, hold: 33 });
    }
    b.box(0, h + 0.5, s * (d / 2 + 0.14), 1.5, 1.7, 0.1, Tex.BarnWood, '#3a2620', { hold: 36 });
    b.box(0, h + rise - 0.1, s * (d / 2 + 0.7), 0.16, 0.2, 1.5, Tex.BarnWood, '#4a3a30', { hold: 34 });
  }
  gable(b, 0, h, 0, w, d, rise, roof, Tex.BarnWood, col, Tex.Corrugated);
  b.collide(0, 0, X, d / 2, 8.6, 1e6);
  return b.st;
}

/** `hall`: with a raised middle instead of the broken roof. */
export function barn(f: PartField, r: Rng, x: number, y: number, z: number, rot: number, hall = false): Structure {
  const b = new Builder(f, 'barn', x, y, z, rot, 15);
  const red = r.chance(0.7);
  const col = red ? r.pick(['#9a3328', '#8a2f27', '#a53c2c']) : r.pick(['#d9d6cc', '#8b8478']);
  const w = r.range(11, 14);
  const d = r.range(16, 21);
  if (hall) return hallBarn(b, w * 0.6, d, col, red ? '#b9bcb8' : '#7f3a30');
  const h = 4.4;
  wall(b, -w / 2, -d / 2, -w / 2, d / 2, 0, h, Tex.BarnWood, col, 2.3);
  wall(b, w / 2, -d / 2, w / 2, d / 2, 0, h, Tex.BarnWood, col, 2.3);
  for (const s of [-1, 1]) {
    wall(b, -w / 2, (s * d) / 2, -2.2, (s * d) / 2, 0, h, Tex.BarnWood, col, 2.3);
    wall(b, 2.2, (s * d) / 2, w / 2, (s * d) / 2, 0, h, Tex.BarnWood, col, 2.3);
    for (const q of [-1.1, 1.1]) {
      b.box(q, 2, s * (d / 2 + 0.12), 2.1, 3.9, 0.12, Tex.BarnWood, col, { hold: 33, shake: 0.03 });
      b.box(q, 2, s * (d / 2 + 0.2), 0.16, 4.5, 0.06, Tex.Plain, TRIM, { rz: 0.46, hold: 33 });
      b.box(q, 2, s * (d / 2 + 0.2), 0.16, 4.5, 0.06, Tex.Plain, TRIM, { rz: -0.46, hold: 33 });
      b.box(q, 3.9, s * (d / 2 + 0.2), 2.1, 0.16, 0.06, Tex.Plain, TRIM, { hold: 33 });
    }
    b.box(0, h + 2.2, s * (d / 2 + 0.14), 1.8, 1.8, 0.1, Tex.BarnWood, '#3a2620', { hold: 36 });
  }
  // Gambrel roof: steep lower slabs, shallow upper slabs.
  const n = Math.round(d / 2.4);
  const lw = w * 0.2;
  const lh = 2.7;
  const uw = w / 2 - lw;
  const uh = 1.7;
  for (const s of [-1, 1])
    for (let i = 0; i < n; i++) {
      const zz = -(d + 0.8) / 2 + ((i + 0.5) / n) * (d + 0.8);
      b.box(s * (w / 2 - lw / 2 + 0.12), h + lh / 2, zz, 0.12, hypot(lw, lh) + 0.5, (d + 0.8) / n, Tex.Corrugated, red ? '#b9bcb8' : '#7f3a30', { rz: s * Math.atan2(lw, lh), hold: 34, flap: { free: '-y', to: s > 0 ? '+x' : '-x', far: 0.09 } });
      b.box(s * (uw / 2), h + lh + uh / 2, zz, hypot(uw, uh) + 0.1, 0.12, (d + 0.8) / n, Tex.Corrugated, red ? '#c4c7c2' : '#8a4034', { rz: -s * Math.atan2(uh, uw), hold: 31, flap: { free: s > 0 ? '+x' : '-x', to: '+y', far: 0.09 } });
    }
  // The ends under it: upright boards sawn off in steps below the steep slope, and painted boards along the roof line to hide the steps.
  const ls = hypot(lw, lh), us = hypot(uw, uh), cut = 6;
  for (const s of [-1, 1]) {
    const z = s * (d / 2 - 0.05), trim = s * (d / 2 + 0.08);
    b.box(0, h + lh / 2, z, uw * 2, lh, 0.14, Tex.BarnWood, col, { hold: 40 });
    b.add('prism', 0, h + lh + uh / 2, z, uw * 2, uh, 0.14, Tex.BarnWood, col, { hold: 38 });
    for (const q of [-1, 1]) {
      for (let i = 1; i < cut; i++) b.box(q * (w / 2 - ((i + 0.5) / cut) * lw), h + (i / cut) * lh * 0.5, z, lw / cut, (i / cut) * lh, 0.14, Tex.BarnWood, col, { hold: 37 });
      b.box(q * (w / 2 - lw / 2 - (lh / ls) * 0.125), h + lh / 2 - (lw / ls) * 0.125, trim, 0.39, ls + 0.15, 0.07, Tex.Plain, TRIM, { rz: q * Math.atan2(lw, lh), hold: 33 });
      b.box(q * (uw / 2 - (uh / us) * 0.1), h + lh + uh / 2 - (uw / us) * 0.1, trim, us + 0.05, 0.22, 0.07, Tex.Plain, TRIM, { rz: -q * Math.atan2(uh, uw), hold: 32 });
    }
  }
  b.box(0, h + lh + uh + 0.6, 0, 1.5, 1.2, 1.5, Tex.BarnWood, TRIM, { hold: 32, shake: 0.03 });
  b.add('cone', 0, h + lh + uh + 1.7, 0, 2.1, 1, 2.1, Tex.Corrugated, '#8d9490', { hold: 30, shake: 0.03 });
  b.collide(0, 0, w / 2, d / 2, 9, 1e6);
  return b.st;
}

export function silo(f: PartField, r: Rng, x: number, y: number, z: number): Structure {
  const b = new Builder(f, 'silo', x, y, z, r.range(0, 6), 5);
  const R = r.range(3.6, 5.4);
  const n = r.int(3, 5);
  for (let i = 0; i < n; i++) {
    b.add('cyl', 0, 1.2 + i * 2.4, 0, R, 2.4, R, Tex.Corrugated, '#c2c6c2', { hold: 58 - i * 4 });
    b.add('cyl', 0, 2.35 + i * 2.4, 0, R + 0.12, 0.1, R + 0.12, Tex.Plain, '#8b8f8b', { hold: 60 - i * 4 });
  }
  b.add('cone', 0, n * 2.4 + 0.8, 0, R + 0.3, 1.6, R + 0.3, Tex.Corrugated, '#aeb4b1', { hold: 36, shake: 0.05 });
  b.box(R / 2 + 0.12, n * 1.2, 0, 0.1, n * 2.4, 0.5, Tex.Plain, '#6d716e');
  b.collide(0, 0, R / 2, 0, n * 2.4, 1e6);
  return b.st;
}

/** The tall round one beside a barn: concrete staves held by hoops under a tin dome, or blue steel with a white band, and a chute up its side. */
export function stave(f: PartField, x: number, y: number, z: number, rot: number, H: number, blue: boolean): Structure {
  const b = new Builder(f, 'silo', x, y, z, rot, 4), D = blue ? 6.2 : 5.2, n = 6, h = H / n;
  for (let i = 0; i < n; i++) {
    b.add('cyl', 0, (i + 0.5) * h, 0, D, h, D, blue ? Tex.Plain : Tex.Concrete, blue ? (i === n - 1 ? '#d9dcd8' : '#1f3f63') : '#c9c4b5', { hold: 74 - i * 5 });
    b.add('cyl', 0, (i + 0.5) * h, 0, D + 0.08, 0.09, D + 0.08, Tex.Plain, blue ? '#2c5580' : '#7c776b', { hold: 74 - i * 5 });
  }
  b.add('ball', 0, H - 0.05, 0, D * 1.01, D * (blue ? 0.34 : 0.72), D * 1.01, Tex.Corrugated, blue ? '#d9dcd8' : '#b4b9b6', { hold: 37, shake: 0.03 });
  b.box(D / 2 + 0.3, H / 2 - 0.3, 0, 0.72, H - 0.8, 0.8, blue ? Tex.Plain : Tex.Corrugated, blue ? '#d9dcd8' : '#a4a9a5', { hold: 44 });
  b.collide(0, 0, D / 2, 0, H, 1e6);
  return b.st;
}

/** A grain leg: a bucket lift in a lattice tower, with spouts running from its head to the roofs of the bins, `to`, places in the world. The tallest thing for miles. */
export function leg(f: PartField, x: number, y: number, z: number, rot: number, to: { x: number; y: number; z: number }[]): Structure {
  const b = new Builder(f, 'leg', x, y, z, rot, 4), top = Math.max(...to.map((q) => q.y)) - y, reach = Math.max(...to.map((q) => hypot(q.x - x, q.z - z))), H = top + Math.max(6, reach * 0.62) + 2, n = 6, h = H / n, w = 0.85, G = '#a9afab', c = Math.cos(rot), s = Math.sin(rot);
  for (let i = 0; i < n; i++) {
    const o = { hold: 74 - i * 3 }, m = (i + 0.5) * h;
    for (const p of [-1, 1]) for (const q of [-1, 1]) b.box(p * w, m, q * w, 0.1, h + 0.02, 0.1, Tex.Plain, G, o);
    for (const q of [-1, 1]) { const t = Math.atan2(2 * w, h) * (i % 2 ? q : -q), l = hypot(2 * w, h); b.box(0, m, q * w, 0.06, l, 0.06, Tex.Plain, G, { ...o, rz: t }); b.box(q * w, m, 0, 0.06, l, 0.06, Tex.Plain, G, { ...o, rx: t }); b.box(q * 0.3, m, 0, 0.3, h + 0.02, 0.42, Tex.Corrugated, '#c3c8c4', o); }
    b.box(0, (i + 1) * h - 0.05, 0, 2 * w + 0.1, 0.08, 2 * w + 0.1, Tex.Plain, '#8d938f', o);
  }
  b.box(0, H + 0.75, 0, 1.6, 1.5, 0.9, Tex.Corrugated, '#c3c8c4', { hold: 48 });
  b.add('prism', 0, H + 1.8, 0, 1.6, 0.6, 0.9, Tex.Corrugated, '#b2b7b3', { hold: 46 });
  b.box(0, 0.6, 0, 1.5, 1.2, 1.1, Tex.Corrugated, '#8f9591', { hold: 60 });
  for (const q of to) {
    const dx = q.x - x, dz = q.z - z, ex = dx * c - dz * s, ez = dx * s + dz * c, ey = q.y - y, y0 = H + 0.3, l = Math.hypot(ex, ey - y0, ez);
    b.add('cyl', ex / 2, (y0 + ey) / 2, ez / 2, 0.3, l, 0.3, Tex.Corrugated, '#b9beba', { rx: Math.acos((y0 - ey) / l), ry: Math.atan2(-ex, -ez), hold: 42, shake: 0.03 });
  }
  b.collide(0, 0, w + 0.1, w + 0.1, H, 6e4);
  return b.st;
}

export function shed(f: PartField, r: Rng, x: number, y: number, z: number, rot: number): Structure {
  const b = new Builder(f, 'shed', x, y, z, rot, 6);
  const w = r.range(5, 8);
  const d = r.range(5, 9);
  const c = r.pick(['#8c9a96', '#b3a78f', '#7a8a78', '#a59a8c']);
  // One roof falling towards the door, so the back wall stands taller and the sides are filled up to the slope.
  const lean = 0.08, rise = Math.tan(lean) * d, low = 2.95, under = low + rise / 2 + 0.01, fill = rise + 0.12;
  wall(b, -w / 2, -d / 2, w / 2, -d / 2, 0, low + rise, Tex.Corrugated, c);
  for (const s of [-1, 1]) {
    wall(b, (s * w) / 2, -d / 2, (s * w) / 2, d / 2, 0, low, Tex.Corrugated, c);
    b.box((s * w) / 2, under - fill / 2, 0, 0.2, fill, d + 0.16, Tex.Corrugated, c, { rx: lean, hold: 33 });
    b.box(s * w * 0.425, low / 2, d / 2, w * 0.15, low, 0.18, Tex.Corrugated, c);
  }
  b.box(0, 1.5, d / 2, w * 0.7, 2.9, 0.12, Tex.GarageDoor, '#d8d5cb', { hold: 32, shake: 0.04 });
  b.box(0, under + 0.06, 0, w + 0.7, 0.12, d + 0.7, Tex.Corrugated, '#a5aaa6', { rx: lean, hold: 30, flap: { free: '+z', to: '+y', far: 0.05 } });
  b.collide(0, 0, w / 2, d / 2, 3.4, 1e6);
  return b.st;
}

/** Storm cellar: a concrete hatch in the yard with two steel doors lying on its slope, and steps down behind them. The low end faces z. */
export function cellar(f: PartField, r: Rng, x: number, y: number, z: number, rot: number, big = false): Structure {
  const b = new Builder(f, 'cellar', x, y, z, rot, 3, ''), W = big ? 3 : 2, L = 2.7, lean = 0.37, c = Math.cos(lean), s = Math.sin(lean), steel = r.pick(['#5d6b5f', '#7a4a3a', '#6d7275', '#46586a']), at = (off: number, z0 = 0) => [0.66 - z0 * Math.tan(lean) + off * c, z0 + off * s] as const;
  for (const q of [-1, 1]) { const [h, d] = at(-0.45); b.box(q * (W / 2 + 0.14), h, d, 0.28, 1, L + 0.2, Tex.Concrete, '#b2ada2', { rx: lean, hold: 400 }); }
  b.box(0, 0.6, -L / 2 - 0.02, W + 0.56, 1.32, 0.28, Tex.Concrete, '#aaa59a', { hold: 400 });
  b.box(0, 0.04, L / 2 + 0.24, W + 0.56, 0.2, 0.4, Tex.Concrete, '#a5a096', { hold: 400 });
  const [h0, d0] = at(-0.09), [h1, d1] = at(0);
  b.box(0, h0, d0, W, 0.04, L, Tex.Plain, DARK, { rx: lean, hold: 400 });
  b.door([-1, 1].map((q) => [b.box((q * W) / 4, h1, d1, W / 2 - 0.02, 0.06, L, Tex.Corrugated, steel, { rx: lean, hold: 62, shake: 0.02 }), q, 1.95, true]), [[0, 0, L / 2 + 1.7], [0, 0.1, L / 2 + 0.1], [0, -2, -L / 2 + 0.1]]);
  // Its vent, behind.
  b.add('cyl', W * 0.3, 0.75, -L / 2 - 0.7, 0.11, 1.5, 0.11, Tex.Plain, '#8b918c', { hold: 70 });
  b.add('cone', W * 0.3, 1.56, -L / 2 - 0.7, 0.32, 0.16, 0.32, Tex.Corrugated, '#9aa09b', { hold: 60 });
  b.collide(0, -0.1, W / 2 + 0.28, L / 2 + 0.2, 1.1, 1e5);
  return b.st;
}

export function mobileHome(f: PartField, r: Rng, x: number, y: number, z: number, rot: number): Structure {
  const b = new Builder(f, 'trailer', x, y, z, rot, 8);
  const c = r.pick(['#e4ded0', '#c7d6d4', '#e2cfae', '#d5dcc6']);
  const s = r.pick(['#4f7e7a', '#9b5438', '#667a45', '#5b6d8c']);
  b.box(0, 0.35, 0, 14, 0.6, 3.6, Tex.Corrugated, '#8d8a82', { hold: 46 });
  wall(b, -7, -1.9, 7, -1.9, 0.6, 2.5, Tex.Corrugated, c, 3.4);
  wall(b, -7, 1.9, 7, 1.9, 0.6, 2.5, Tex.Corrugated, c, 3.4);
  wall(b, -7, -1.9, -7, 1.9, 0.6, 2.5, Tex.Corrugated, c, 4);
  wall(b, 7, -1.9, 7, 1.9, 0.6, 2.5, Tex.Corrugated, c, 4);
  for (const q of [-1, 1]) b.box(0, 1.15, q * 2, 14.05, 0.3, 0.05, Tex.Plain, s, { hold: 30, shake: 0.025 });
  for (let i = 0; i < 4; i++) b.box(-5.4 + i * 3.6, 3.2, 0, 3.6, 0.14, 4.2, Tex.Corrugated, '#cfd2cc', { hold: 36, flap: { free: i % 2 ? '+z' : '-z', to: '+y', far: 0.09 } });
  for (const q of [-5, -2, 4.6]) win(b, q, 2.05, 2.01, 1.2, 0.95, 'z', r.chance(0.7));
  // At the back a bedroom, the bathroom and the kitchen.
  for (const [q, w, y0] of [[-4.6, 1.2, 2.05], [-0.6, 0.6, 2.25], [3.4, 1.2, 2.05]]) win(b, q, y0, -2.01, w, w > 1 ? 0.95 : 0.55, 'z', q > 0);
  b.box(1.2, 1.7, 2, 0.95, 2.05, 0.08, Tex.Door, s, { hold: 30, flap: { free: '+x', to: '+z', far: 0.5 } });
  b.box(1.2, 0.35, 2.9, 1.7, 0.5, 1.5, Tex.BarnWood, '#8f7d68', { hold: 32 });
  // Gas bottle on its blocks at the end, piped in through the wall.
  b.add('cyl', -7.72, 0.86, 0.4, 0.75, 1.3, 0.75, Tex.Plain, '#e6e6e0', { rx: Math.PI / 2, hold: 42 });
  for (const q of [-1, 1]) {
    b.add('ball', -7.72, 0.86, 0.4 + q * 0.65, 0.75, 0.75, 0.5, Tex.Plain, '#e6e6e0', { hold: 42 });
    b.box(-7.72, 0.26, 0.4 + q * 0.42, 0.62, 0.52, 0.2, Tex.Concrete, '#a7a297', { hold: 90 });
  }
  b.add('cyl', -7.72, 1.28, 0.4, 0.16, 0.16, 0.16, Tex.Plain, '#7d8280', { hold: 40 });
  b.box(-7.4, 1.32, 0.4, 0.64, 0.04, 0.04, Tex.Plain, '#8b6a45', { hold: 40 });
  if (r.chance(0.6)) {
    // Porch flamingo
    b.box(3.4, 0.5, 3.6, 0.04, 0.9, 0.04, Tex.Plain, '#444444', { hold: 24 });
    b.add('ball', 3.4, 1, 3.6, 0.3, 0.26, 0.55, Tex.Plain, '#f2789a', { hold: 24 });
  }
  b.collide(0, 0, 7, 1.9, 3.3, 1e6);
  return b.st;
}

export function windmill(f: PartField, x: number, y: number, z: number, rot: number): Structure {
  const b = new Builder(f, 'windmill', x, y, z, rot, 3);
  const H = 9.5;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) b.box(sx * 0.65, H / 2, sz * 0.65, 0.1, H + 0.1, 0.1, Tex.Rust, '#9a9d98', { rz: sx * 0.1, rx: -sz * 0.1, hold: 46 });
  for (let i = 1; i < 5; i++) {
    const w = 2.5 * (1 - i * 0.19);
    b.box(0, i * 1.9, w / 2, w, 0.07, 0.07, Tex.Rust, '#9a9d98', { hold: 46 });
    b.box(0, i * 1.9, -w / 2, w, 0.07, 0.07, Tex.Rust, '#9a9d98', { hold: 46 });
  }
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    b.box(Math.cos(a) * 1.1, H + 0.4 + Math.sin(a) * 1.1, 0.5, 1.25, 0.34, 0.04, Tex.Corrugated, '#c9ccc7', { rz: a, rx: 0.3, hold: 28, flap: 'whirl' });
  }
  b.box(0, H + 0.4, -1, 0.04, 0.9, 1.6, Tex.Corrugated, '#a83a2c', { hold: 27, flap: { free: '-z', to: '+x', far: 0.16 } });
  b.add('cyl', 2.6, 0.4, 0, 2.6, 0.8, 2.6, Tex.Corrugated, '#a3a8a4', { hold: 50 });
  b.add('cyl', 2.6, 0.76, 0, 2.46, 0.1, 2.46, Tex.Plain, '#26322f', { hold: 50 });
  b.collide(0, 0, 0.9, 0, H, 900);
  return b.st;
}

export function shop(f: PartField, r: Rng, x: number, y: number, z: number, rot: number, w: number, d: number): Structure {
  const b = new Builder(f, 'shop', x, y, z, rot, hypot(w, d) / 2 + 1);
  const col = r.pick(BRICK);
  const floors = r.chance(0.55) ? 2 : 1;
  const h = floors * 3.9 + 0.9;
  b.box(0, 0.1, 0, w - 0.3, 0.2, d - 0.3, Tex.Concrete, '#8d877b', { hold: 400 });
  wall(b, -w / 2, -d / 2, w / 2, -d / 2, 0, h, Tex.Brick, col, 3.4);
  wall(b, -w / 2, -d / 2, -w / 2, d / 2, 0, h, Tex.Brick, col, 3.6);
  wall(b, w / 2, -d / 2, w / 2, d / 2, 0, h, Tex.Brick, col, 3.6);
  // Front: glazing below, brick with tall windows above, cornice on top.
  const bays = Math.max(2, Math.round(w / 3.2));
  const door = r.int(0, bays - 1);
  for (let i = 0; i < bays; i++) {
    const cx = -w / 2 + ((i + 0.5) / bays) * w;
    const bw = w / bays;
    if (i === door) {
      b.box(cx, 1.35, d / 2 - 0.41, 1.2, 2.58, 0.05, Tex.Plain, DARK, { hold: 44 });
      b.door([[b.box(cx, 1.35, d / 2 - 0.35, 1.2, 2.6, 0.06, Tex.Door, r.pick(AWN), { hold: 44 }), i < bays / 2 ? -1 : 1, 1.7]], [[cx, 0.217, d / 2 + 1.5], [cx, 0.217, d / 2 + 0.25], [cx, 0.21, d / 2 - 1.3]]);
      b.box(cx, 3, d / 2 - 0.3, bw - 0.4, 0.7, 0.1, Tex.Window, '#ffffff', { hold: 40, emis: 0.7 });
      // The doorway stands back from the street: a pane either side of the door, brick returns, a ceiling and a step.
      const side = (bw - 1.2) / 2;
      for (const s of [-1, 1]) {
        b.box(cx + s * (0.6 + side / 2), 1.75, d / 2 - 0.35, side, 1.9, 0.08, Tex.Window, '#ffffff', { hold: 38, emis: 0.7 });
        b.box(cx + s * (0.6 + side / 2), 0.4, d / 2 - 0.34, side, 0.8, 0.12, Tex.BarnWood, '#4b3a32');
        b.box(cx + s * 0.64, 1.35, d / 2 - 0.32, 0.09, 2.62, 0.14, Tex.BarnWood, '#4b3a32', { hold: 43 });
        b.box(cx + s * (bw / 2 - 0.08), 1.75, d / 2 - 0.24, 0.16, 3.5, 0.34, Tex.Brick, col);
      }
      b.box(cx, 2.68, d / 2 - 0.31, bw - 0.3, 0.1, 0.16, Tex.BarnWood, '#4b3a32', { hold: 41 });
      b.box(cx, 3.42, d / 2 - 0.22, bw - 0.1, 0.1, 0.42, Tex.Plain, '#cfc8b5', { hold: 42 });
      b.box(cx, 0.1, d / 2 - 0.12, bw - 0.36, 0.24, 0.5, Tex.Concrete, '#a29d92', { hold: 200 });
    } else {
      b.box(cx, 0.35, d / 2, bw - 0.35, 0.7, 0.24, Tex.BarnWood, '#4b3a32');
      b.box(cx, 2, d / 2, bw - 0.35, 2.6, 0.12, Tex.Storefront, '#ffffff', { hold: 38, emis: r.chance(0.7) ? 0.8 : 0 });
    }
    b.box(-w / 2 + (i / bays) * w + (i === 0 ? 0.18 : 0), 1.75, d / 2 + 0.02, 0.36, 3.5, 0.34, Tex.Brick, col);
    if (floors === 2) win(b, cx, 5.7, d / 2 + 0.16, 1.15, 2.1, 'z', r.chance(0.4));
  }
  b.box(w / 2 - 0.18, 1.75, d / 2 + 0.02, 0.36, 3.5, 0.34, Tex.Brick, col);
  wall(b, -w / 2, d / 2, w / 2, d / 2, 3.4, h - 3.4, Tex.Brick, col, 3.4);
  b.box(0, 3.55, d / 2 + 0.16, w, 0.4, 0.26, Tex.Plain, r.pick(['#d9d2bf', '#4a4640', '#7b2f29', '#2c4f49']));
  b.box(0, h, d / 2 + 0.18, w + 0.2, 0.42, 0.6, Tex.Concrete, '#c3b69c');
  b.box(0, h - 0.5, d / 2 + 0.12, w, 0.14, 0.3, Tex.Concrete, '#b6a98f');
  for (let i = 0; i < Math.round(w / 0.8); i++) b.box(-w / 2 + 0.4 + i * 0.8, h - 0.32, d / 2 + 0.2, 0.22, 0.24, 0.3, Tex.Concrete, '#c3b69c');
  const aw = r.pick(AWN);
  if (r.chance(0.75)) {
    const n = Math.round(w / 1.1);
    for (let i = 0; i < n; i++) b.box(-w / 2 + ((i + 0.5) / n) * w, 3.05, d / 2 + 0.85, w / n, 0.06, 1.7, Tex.Plain, i % 2 ? '#e9e2d0' : aw, { rx: 0.34, hold: 28, flap: { free: '+z', to: '+y', far: 0.42, cloth: true } });
  }
  for (let i = 0; i < 4; i++) b.box(0, h - 0.7, -d / 2 + ((i + 0.5) / 4) * d, w - 0.3, 0.2, d / 4, Tex.Concrete, '#6d6a64', { hold: 40 });
  b.box(w * 0.2, h + 0.2, -d * 0.15, 1.9, 1.3, 1.6, Tex.Corrugated, '#a7aaa5', { hold: 36, shake: 0.025 });
  b.add('cyl', -w * 0.25, h + 0.3, -d * 0.25, 0.4, 1.6, 0.4, Tex.Rust, '#aaaaaa', { hold: 34, shake: 0.03 });
  b.collide(0, 0, w / 2, d / 2, h, 1e6);
  return b.st;
}

export function gasStation(f: PartField, x: number, y: number, z: number, rot: number): Structure {
  const b = new Builder(f, 'gas', x, y, z, rot, 17);
  b.box(0, 0.05, 2, 34, 0.1, 26, Tex.Concrete, '#96938b', { hold: 400 });
  // Shop
  wall(b, -8, -10, 8, -10, 0, 4, Tex.Stucco, '#e5dcc7', 3.2);
  wall(b, -8, -10, -8, -3, 0, 4, Tex.Stucco, '#e5dcc7', 3.4);
  wall(b, 8, -10, 8, -3, 0, 4, Tex.Stucco, '#e5dcc7', 3.4);
  for (let i = 0; i < 5; i++) if (i !== 2) b.box(-6.4 + i * 3.2, 1.5, -3, 3, 2.8, 0.12, Tex.Storefront, '#ffffff', { emis: 1, hold: 38 });
  b.box(0, 1.35, -3.06, 1.96, 2.58, 0.05, Tex.Plain, DARK, { hold: 40 });
  b.door([-1, 1].map((s) => [b.box(s * 0.5, 1.35, -3, 0.99, 2.6, 0.06, Tex.Window, '#ffffff', { emis: 1, hold: 38 }), s, 1.6]), [[0, 0.1, -0.9], [0, 0.1, -2.5], [0, 0.1, -4.4]]);
  wall(b, -8, -3, 8, -3, 3, 1, Tex.Plain, '#b3372b', 4);
  b.box(0, 4, -6.5, 16.6, 0.2, 7.6, Tex.Concrete, '#77746d', { hold: 40 });
  b.box(-5.6, 0.95, -2.2, 1.7, 1.8, 0.9, Tex.Plain, '#dfe6e8', { emis: 0.4 });
  // Canopy
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add('cyl', sx * 6, 2.6, 5 + sz * 2.5, 0.42, 5.2, 0.42, Tex.Plain, '#e9e6de', { hold: 58 });
  for (let i = 0; i < 4; i++) {
    b.box(-6.75 + i * 4.5, 5.4, 5, 4.5, 0.5, 9.6, Tex.Corrugated, '#e9e6de', { hold: 41, shake: 0.03 });
    for (const s of [-1, 1]) b.box(-6.75 + i * 4.5, 5.45, 5 + s * 4.85, 4.5, 0.85, 0.12, Tex.Plain, i % 2 ? '#e0a92e' : '#b3372b', { hold: 32, emis: 0.35, flap: { free: '-y', to: s > 0 ? '+z' : '-z', far: 0.4 } });
    b.box(-6.75 + i * 4.5, 5.12, 5, 1.5, 0.06, 0.6, Tex.Plain, '#fff6df', { hold: 33, emis: 2 });
  }
  for (const s of [-1, 1]) b.box(s * 9.06, 5.45, 5, 0.12, 0.85, 9.82, Tex.Plain, s > 0 ? '#e0a92e' : '#b3372b', { hold: 32, emis: 0.35, flap: { free: '-y', to: s > 0 ? '+x' : '-x', far: 0.4 } });
  for (const px of [-6, 0, 6]) {
    b.box(px, 0.2, 5, 1.3, 0.3, 4, Tex.Concrete, '#d2cdbf', { hold: 90 });
    for (const s of [-1, 1]) {
      const p = b.box(px, 1.25, 5 + s, 0.75, 1.9, 0.55, Tex.Plain, '#b3372b', { hold: 48 });
      p.hold = 48;
      b.box(px, 1.75, 5 + s * 1.29, 0.5, 0.5, 0.04, Tex.Plain, '#cfe3d6', { emis: 0.8, hold: 48 });
      b.collide(px, 5 + s, 0.45, 0.35, 2, 300);
    }
  }
  b.box(13, 1.2, -8, 2.2, 2.2, 1.3, Tex.Plain, '#f4f7f8', { hold: 40 });
  b.collide(0, -6.5, 8, 3.6, 4, 1e6);
  return b.st;
}

export function church(f: PartField, x: number, y: number, z: number, rot: number): Structure {
  const b = new Builder(f, 'church', x, y, z, rot, 15);
  const c = '#f1eee4';
  const w = 9.5;
  const d = 19;
  b.box(0, 0.2, 0, w + 0.5, 0.7, d + 0.5, Tex.Brick, '#8f5443', { hold: 200 });
  wall(b, -w / 2, -d / 2, -w / 2, d / 2, 0.5, 5, Tex.Clapboard, c);
  wall(b, w / 2, -d / 2, w / 2, d / 2, 0.5, 5, Tex.Clapboard, c);
  wall(b, -w / 2, -d / 2, w / 2, -d / 2, 0.5, 5, Tex.Clapboard, c);
  wall(b, -w / 2, d / 2, w / 2, d / 2, 0.5, 5, Tex.Clapboard, c);
  for (let i = 0; i < 5; i++) for (const s of [-1, 1]) win(b, s * (w / 2 + 0.11), 3, -d / 2 + 2 + i * 3.7, 1.1, 2.9, 'x', true);
  gable(b, 0, 5.5, 0, w, d, 4.2, '#4a4d50', Tex.Clapboard, c);
  for (let i = 0; i < 3; i++) b.box(0, 1.9 + i * 3.4, d / 2 + 1.4, 3.4 - i * 0.12, 3.4, 3.4 - i * 0.12, Tex.Clapboard, c, { hold: 52 - i * 5 });
  b.box(0, 1.7, d / 2 + 3.13, 1.68, 2.58, 0.05, Tex.Plain, DARK);
  b.door([-1, 1].map((s) => [b.box(s * 0.425, 1.7, d / 2 + 3.18, 0.85, 2.6, 0.07, Tex.Door, '#7b2f29'), s, 1.7]), [[0, 0, d / 2 + 5.4], [0, 0.3, d / 2 + 3.7], [0, 0.42, d / 2 + 2]]);
  b.box(0, 0.12, d / 2 + 3.9, 2.4, 0.36, 1.4, Tex.Concrete, '#a8a49a', { hold: 200 });
  b.box(0, 11, d / 2 + 1.4, 2.6, 1.7, 2.6, Tex.Plain, '#5d605f', { hold: 36 });
  b.add('cone', 0, 14.6, d / 2 + 1.4, 3.1, 5.8, 3.1, Tex.Shingle, '#4a4d50', { hold: 33 });
  b.box(0, 18.1, d / 2 + 1.4, 0.12, 1.5, 0.12, Tex.Plain, '#e2c25e', { hold: 30 });
  b.box(0, 18.3, d / 2 + 1.4, 0.8, 0.12, 0.12, Tex.Plain, '#e2c25e', { hold: 30 });
  b.collide(0, 0.8, w / 2, d / 2 + 1.6, 9, 1e6);
  return b.st;
}

export function elevator(f: PartField, x: number, y: number, z: number, rot: number): Structure {
  const b = new Builder(f, 'elevator', x, y, z, rot, 26);
  for (let i = 0; i < 6; i++)
    for (let k = 0; k < 2; k++)
      for (let j = 0; j < 4; j++)
        b.add('cyl', -17.5 + i * 7, 3.6 + j * 7.2, k ? 3.4 : -3.4, 7.2, 7.2, 7.2, Tex.Concrete, '#d4cfc2', { hold: 78 - j * 6 });
  for (let i = 0; i < 6; i++) b.box(-17.5 + i * 7, 31, 0, 7, 4.4, 6, Tex.Corrugated, '#c6c3b8', { hold: 46 });
  b.box(0, 33.4, 0, 42.6, 0.4, 6.8, Tex.Corrugated, '#8f938f', { hold: 44 });
  b.box(24, 19, 0, 6, 38, 7, Tex.Concrete, '#cbc6b8', { hold: 74 });
  b.box(24, 40, 0, 7, 4, 8, Tex.Corrugated, '#b9b6ab', { hold: 44 });
  b.box(-7, 3, 11, 13, 6, 7, Tex.Corrugated, '#a9b0ab', { hold: 42 });
  b.box(-7, 6.3, 11, 14, 0.3, 8, Tex.Corrugated, '#8f938f', { hold: 36 });
  b.collide(1.5, 0, 25.5, 7.2, 40, 1e6);
  b.collide(-7, 11, 6.5, 3.5, 6, 1e6);
  return b.st;
}

export function waterTower(f: PartField, x: number, y: number, z: number): Structure {
  const b = new Builder(f, 'tower', x, y, z, 0.35, 7);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    b.add('cyl', Math.cos(a) * 5, 12, Math.sin(a) * 5, 0.55, 24.4, 0.55, Tex.Plain, '#b9d1cf', { hold: 74, rz: Math.cos(a) * 0.05, rx: -Math.sin(a) * 0.05 });
    b.box(Math.cos(a + 0.52) * 4.7, 12, Math.sin(a + 0.52) * 4.7, 5.2, 0.16, 0.16, Tex.Plain, '#b9d1cf', { ry: -(a + 0.52) + Math.PI / 2, hold: 70 });
  }
  b.add('cyl', 0, 12, 0, 1.3, 24, 1.3, Tex.Plain, '#b9d1cf', { hold: 80 });
  b.add('ball', 0, 29, 0, 14, 11.5, 14, Tex.Plain, '#cfe3e0', { hold: 66 });
  b.add('cyl', 0, 27, 0, 14.6, 0.3, 14.6, Tex.Plain, '#9db8b5', { hold: 60 });
  b.add('cone', 0, 35.3, 0, 3.4, 2, 3.4, Tex.Plain, '#b3372b', { hold: 50, emis: 0.15 });
  b.collide(0, 0, 5.4, 0, 30, 1e6);
  return b.st;
}

export function pole(f: PartField, x: number, y: number, z: number, rot: number, transformer: boolean): Structure {
  const b = new Builder(f, 'pole', x, y, z, rot, 1.4);
  b.add('cyl', 0, 4.6, 0, 0.32, 9.6, 0.32, Tex.Bark, '#8a7560', { hold: 53 });
  b.box(0, 8.6, 0, 2.6, 0.16, 0.16, Tex.BarnWood, '#8a7560', { hold: 44 });
  for (const q of [-1.15, 0.4, 1.15]) b.add('cyl', q, 8.8, 0, 0.1, 0.24, 0.1, Tex.Plain, '#5a8f86', { hold: 40 });
  if (transformer) b.add('cyl', 0.42, 7.4, 0, 0.6, 1.1, 0.6, Tex.Plain, '#9fa6a3', { hold: 42 });
  b.collide(0, 0, 0.22, 0, 9, 700);
  return b.st;
}

export function hayBale(f: PartField, x: number, y: number, z: number, rot: number): Structure {
  const b = new Builder(f, 'bale', x, y, z, rot, 1.2);
  b.add('cyl', 0, 0.8, 0, 1.65, 1.5, 1.65, Tex.Hay, '#d6b264', { rz: Math.PI / 2, hold: 33 });
  b.collide(0, 0, 0.85, 0, 1.6, 420);
  return b.st;
}

export function mailbox(f: PartField, r: Rng, x: number, y: number, z: number, rot: number): Structure {
  const b = new Builder(f, 'mailbox', x, y, z, rot, 0.6);
  b.box(0, 0.55, 0, 0.1, 1.2, 0.1, Tex.BarnWood, '#8a7a66', { hold: 34 });
  const tin = r.pick(['#2d2f30', '#c8ccc9', '#7b2f29', '#2c4f6b']);
  b.box(0, 1.16, 0, 0.24, 0.17, 0.52, Tex.Plain, tin, { hold: 30 });
  b.add('cyl', 0, 1.245, 0, 0.24, 0.52, 0.24, Tex.Plain, tin, { rx: Math.PI / 2, hold: 30 });
  b.box(0.14, 1.32, 0.1, 0.03, 0.22, 0.05, Tex.Plain, '#d0342c', { hold: 30 });
  b.collide(0, 0, 0.2, 0, 1.3, 25);
  return b.st;
}

export function propane(f: PartField, x: number, y: number, z: number, rot: number): Structure {
  const b = new Builder(f, 'propane', x, y, z, rot, 2);
  b.add('cyl', 0, 1, 0, 1.1, 2.8, 1.1, Tex.Plain, '#eceae2', { rz: Math.PI / 2, hold: 44 });
  for (const s of [-1, 1]) {
    b.add('ball', s * 1.4, 1, 0, 0.7, 1.1, 1.1, Tex.Plain, '#eceae2', { hold: 44 });
    b.box(s * 0.9, 0.25, 0, 0.2, 0.6, 1, Tex.Concrete, '#a7a297', { hold: 90 });
  }
  b.add('cyl', 0, 1.65, 0, 0.3, 0.25, 0.3, Tex.Plain, '#8c8f8a', { hold: 40 });
  b.collide(0, 0, 1.8, 0.6, 1.7, 1400);
  return b.st;
}

/** One length of rail or parapet, `len` long and tilted by `dip` with the road. */
export function guardrail(f: PartField, x: number, y: number, z: number, rot: number, bridge: boolean, len = 4.1, dip = 0): Structure {
  const b = new Builder(f, 'rail', x, y, z, rot, 2.2);
  if (bridge) {
    b.box(0, 0.5, 0, 0.35, 1, len, Tex.Concrete, '#b9b4a7', { rx: dip, hold: 95 });
    b.box(0, 1.15, 0, 0.12, 0.12, len, Tex.Plain, '#8d918d', { rx: dip, hold: 80 });
    b.box(0, 1.05, 0, 0.1, 0.2, 0.1, Tex.Plain, '#8d918d', { hold: 80 });
    b.collide(0, 0, 0.18, 2.05, 1.2, 1e6);
  } else {
    b.box(0, 0.4, 1.6, 0.14, 0.95, 0.14, Tex.BarnWood, '#7f6f5c', { hold: 70 });
    // Pressed steel: two rolls along the rail with a valley between.
    b.box(0.08, 0.68, 0, 0.03, 0.3, len, Tex.Plain, '#aeb3af', { rx: dip, hold: 60 });
    for (const q of [-1, 1]) b.add('cyl', 0.1, 0.68 + q * 0.085, 0, 0.09, len, 0.13, Tex.Plain, '#bfc4c0', { rx: Math.PI / 2 + dip, hold: 60 });
    b.collide(0, 0, 0.12, 2.05, 0.9, 1500);
  }
  return b.st;
}

export function fence(f: PartField, x: number, y: number, z: number, rot: number, wood: boolean): Structure {
  const b = new Builder(f, 'fence', x, y, z, rot, 2.2);
  if (wood) {
    b.box(0, 0.6, 2, 0.13, 1.3, 0.13, Tex.BarnWood, '#e6e1d4', { hold: 36 });
    for (const h of [0.45, 0.8, 1.12]) b.box(0, h, 0, 0.05, 0.14, 4, Tex.BarnWood, '#e6e1d4', { hold: 33 });
  } else {
    b.box(0, 0.55, 2, 0.1, 1.25, 0.1, Tex.Bark, '#8c7c69', { hold: 38 });
    for (const h of [0.42, 0.72, 1.02]) b.box(0, h, 0, 0.016, 0.016, 4, Tex.Rust, '#8f8a83', { hold: 34, shake: 0.02 });
  }
  b.collide(0, 0, 0.1, 2, 1.1, 30);
  return b.st;
}

export function cone(f: PartField, x: number, y: number, z: number): Structure {
  const b = new Builder(f, 'cone', x, y, z, 0, 0.4);
  b.box(0, 0.03, 0, 0.42, 0.06, 0.42, Tex.Plain, '#e8641b', { hold: 22 });
  b.add('cone', 0, 0.38, 0, 0.32, 0.7, 0.32, Tex.Plain, '#ee6a1c', { hold: 22 });
  b.add('cyl', 0, 0.42, 0, 0.2, 0.12, 0.2, Tex.Plain, '#f4f2ea', { hold: 22 });
  b.collide(0, 0, 0.22, 0, 0.7, 6);
  return b.st;
}

export function streetLight(f: PartField, x: number, y: number, z: number, rot: number): Structure {
  const b = new Builder(f, 'light', x, y, z, rot, 1.5);
  b.add('cyl', 0, 2.9, 0, 0.16, 5.8, 0.16, Tex.Plain, '#3e4a47', { hold: 48 });
  b.box(0, 5.7, 0.7, 0.09, 0.09, 1.5, Tex.Plain, '#3e4a47', { hold: 44 });
  b.box(0, 5.62, 1.4, 0.28, 0.14, 0.6, Tex.Plain, '#ffe9bd', { hold: 40, emis: 1.6 });
  b.collide(0, 0, 0.16, 0, 5, 260);
  return b.st;
}

export function bench(f: PartField, x: number, y: number, z: number, rot: number): Structure {
  const b = new Builder(f, 'bench', x, y, z, rot, 1);
  b.box(0, 0.45, 0, 1.6, 0.06, 0.45, Tex.BarnWood, '#8a5a38', { hold: 30 });
  b.box(0, 0.8, -0.22, 1.6, 0.4, 0.05, Tex.BarnWood, '#8a5a38', { hold: 30 });
  for (const s of [-1, 1]) b.box(s * 0.65, 0.22, 0, 0.07, 0.45, 0.42, Tex.Plain, '#2c2f2e', { hold: 34 });
  b.collide(0, 0, 0.8, 0.25, 0.9, 60);
  return b.st;
}

export function parkedDumpster(f: PartField, x: number, y: number, z: number, rot: number): Structure {
  const b = new Builder(f, 'dumpster', x, y, z, rot, 1.6);
  b.box(0, 0.75, 0, 2, 1.2, 1.3, Tex.Corrugated, '#2f6a4c', { hold: 40 });
  b.box(0, 1.4, 0, 2.05, 0.08, 1.35, Tex.Plain, '#24322c', { rx: 0.06, hold: 32, flap: { free: '+z', to: '+y', far: 0.7 } });
  b.collide(0, 0, 1, 0.65, 1.4, 500);
  return b.st;
}

/** Raised brick bed for a street tree. The tree itself is planted by the caller. */
export function planter(f: PartField, x: number, y: number, z: number, rot: number): Structure {
  const b = new Builder(f, 'bench', x, y, z, rot, 1.2, '');
  for (const s of [-1, 1]) {
    b.box(s * 0.72, 0.2, 0, 0.16, 0.5, 1.6, Tex.Brick, '#96503a', { hold: 90 });
    b.box(0, 0.2, s * 0.72, 1.3, 0.5, 0.16, Tex.Brick, '#96503a', { hold: 90 });
  }
  b.box(0, 0.28, 0, 1.3, 0.12, 1.3, Tex.Soil, '#4a3226', { hold: 200 });
  b.collide(0, 0, 0.8, 0.8, 0.5, 160);
  return b.st;
}
export function hydrant(f: PartField, x: number, y: number, z: number): Structure {
  const b = new Builder(f, 'bench', x, y, z, 0, 0.6, '');
  b.add('cyl', 0, 0.05, 0, 0.34, 0.1, 0.34, Tex.Plain, '#8f2118', { hold: 80 });
  b.add('cyl', 0, 0.36, 0, 0.2, 0.6, 0.2, Tex.Plain, '#b3291d', { hold: 80 });
  b.add('ball', 0, 0.68, 0, 0.25, 0.2, 0.25, Tex.Plain, '#d8d4c8', { hold: 80 });
  b.add('cyl', 0, 0.48, 0, 0.13, 0.42, 0.13, Tex.Plain, '#d8d4c8', { rz: Math.PI / 2, hold: 80 });
  b.collide(0, 0, 0.14, 0.14, 0.8, 180);
  return b.st;
}
export function meter(f: PartField, x: number, y: number, z: number, rot: number): Structure {
  const b = new Builder(f, 'bench', x, y, z, rot, 0.4, 'meter');
  b.add('cyl', 0, 0.55, 0, 0.06, 1.1, 0.06, Tex.Plain, '#6f7572', { hold: 55 });
  b.box(0, 1.2, 0, 0.17, 0.28, 0.13, Tex.Plain, '#3c4442', { hold: 50 });
  b.add('cyl', 0, 1.34, 0, 0.17, 0.15, 0.17, Tex.Plain, '#aab0ac', { rx: Math.PI / 2, hold: 50 });
  b.box(0, 1.36, 0, 0.11, 0.05, 0.156, Tex.Plain, '#20282a', { hold: 50 });
  b.collide(0, 0, 0.06, 0.06, 1.3, 25);
  return b.st;
}
export function newsBoxes(f: PartField, r: Rng, x: number, y: number, z: number, rot: number): Structure {
  const b = new Builder(f, 'bench', x, y, z, rot, 1, 'board');
  const n = r.int(1, 3);
  for (let i = 0; i < n; i++) {
    const cx = (i - (n - 1) / 2) * 0.56, c = r.pick(['#1f4f86', '#a52a22', '#d6a01c', '#2c6a4a']);
    b.box(cx, 0.75, 0, 0.48, 0.7, 0.42, Tex.Plain, c, { hold: 26 });
    b.box(cx, 0.88, 0.215, 0.36, 0.3, 0.01, Tex.Plain, '#d9d6cc', { hold: 26 });
    b.box(cx, 0.2, 0, 0.3, 0.42, 0.3, Tex.Plain, '#25292a', { hold: 28 });
  }
  b.collide(0, 0, n * 0.27, 0.22, 1.1, 40);
  return b.st;
}
/** Folding pavement board. */
export function aBoard(f: PartField, r: Rng, x: number, y: number, z: number, rot: number): Structure {
  const b = new Builder(f, 'bench', x, y, z, rot, 0.6, 'board');
  for (const s of [-1, 1]) {
    b.box(0, 0.5, s * 0.17, 0.62, 1, 0.03, Tex.Plain, '#5b3d26', { rx: -s * 0.24, hold: 16 });
    b.box(0, 0.53, s * 0.19, 0.52, 0.82, 0.02, Tex.Plain, r.pick(['#20302a', '#27282c', '#7b2a22']), { rx: -s * 0.24, hold: 16 });
  }
  b.collide(0, 0, 0.3, 0.25, 1, 12);
  return b.st;
}

import { hypot, Rng } from '../core/math';
import { Builder, PartField, Structure } from './parts';
import { Tex } from './textures';

const GALV = '#a9aeab', RUBBER = '#1d1e1d';
type Y = (x: number, z: number) => number;

/** Eight metres of barbed wire on two posts, following the ground. */
export function wire(f: PartField, x: number, y: number, z: number, rot: number, len: number, rise: number, old: boolean): Structure {
  const b = new Builder(f, 'fence', x, y, z, rot, len * 0.55), rx = -Math.atan2(rise, len);
  b.box(0, 0.55 + rise / 2, len / 2, 0.1, 1.3, 0.1, Tex.Bark, old ? '#6f675b' : '#8c7c69', { hold: 38, rz: old ? 0.13 : 0 });
  b.box(0, 0.55, 0, 0.05, 1.2, 0.05, Tex.Rust, '#5b6a58', { hold: 38 });
  for (const h of [0.42, 0.74, 1.04]) b.box(0, h, 0, 0.016, 0.016, hypot(len, rise), Tex.Rust, '#8f8a83', { rx, hold: 34, shake: 0.03 });
  b.collide(0, 0, 0.1, len / 2, 1.1, 30);
  return b.st;
}

/** A tubular steel gate between two heavy posts, facing z. `open` swings it back, radians. */
export function gate(f: PartField, x: number, y: number, z: number, rot: number, open: number, paint: string): Structure {
  const b = new Builder(f, 'gate', x, y, z, rot, 3), W = 4.6, c = Math.cos(open), s = Math.sin(open), o = { ry: -open, hold: 38 };
  for (const q of [-1, 1]) b.add('cyl', q * (W / 2 + 0.2), 0.75, 0, 0.24, 1.75, 0.24, Tex.Bark, '#7d6d5b', { hold: 60 });
  const bar = (at: number, h: number, w: number, t: number) => b.box(-W / 2 + c * at, h, s * at, w, t, 0.045, Tex.Plain, paint, o);
  for (const h of [0.3, 0.52, 0.76, 1.02, 1.3]) bar(W / 2, h, W - 0.1, 0.045);
  for (const q of [0.08, W / 2, W - 0.08]) bar(q, 0.8, 0.05, 1.05);
  b.collide(-W / 2 + (c * W) / 2, (s * W) / 2, Math.abs(c) * W * 0.5 + 0.05, Math.abs(s) * W * 0.5 + 0.08, 1.35, 90);
  return b.st;
}

/** Where a pipe carries the ditch under a drive: the mouth, its collar and a few stones. */
export function culvert(f: PartField, r: Rng, x: number, y: number, z: number, rot: number, half: number): Structure {
  const b = new Builder(f, 'culvert', x, y, z, rot, half + 1);
  for (const q of [-1, 1]) {
    b.add('cyl', q * (half + 0.15), 0.12, 0, 0.72, 0.9, 0.72, Tex.Corrugated, '#8f9591', { rz: Math.PI / 2, hold: 300 });
    b.add('cyl', q * (half + 0.61), 0.12, 0, 0.6, 0.02, 0.6, Tex.Plain, '#0c0c0b', { rz: Math.PI / 2, hold: 300 });
    for (let i = 0; i < 6; i++) b.add('rock', q * (half + r.range(-0.1, 0.9)), r.range(-0.1, 0.35), r.range(-1.2, 1.2), r.range(0.25, 0.55), r.range(0.2, 0.4), r.range(0.25, 0.55), Tex.Concrete, r.pick(['#a39c8b', '#8d8779', '#b3ab98']), { ry: r.range(0, 6), hold: 300 });
  }
  return b.st;
}

/** The thin white post with a reflector that marks the edge of a highway. */
export function marker(f: PartField, x: number, y: number, z: number, rot: number, amber: boolean): Structure {
  const b = new Builder(f, 'marker', x, y, z, rot, 0.4);
  b.box(0, 0.5, 0, 0.09, 1.1, 0.03, Tex.Plain, '#d9dcd8', { hold: 40 });
  b.box(0, 0.95, 0, 0.075, 0.12, 0.05, Tex.Plain, amber ? '#ffab2e' : '#f4f6f2', { hold: 40, emis: 0.35 });
  b.collide(0, 0, 0.08, 0, 1, 6);
  return b.st;
}

/** Tyre standing on edge, turning about x, on a steel wheel with its dish to the outside. */
const tyre = (b: Builder, x: number, y: number, z: number, d: number, w: number, rim: string) => {
  b.add('tyre', x, y + d / 2, z, d, w, d, Tex.Plain, RUBBER, { rz: Math.PI / 2, hold: 60 });
  b.add('rim', x, y + d / 2, z, d * 0.63, w * 0.86, d * 0.63, Tex.Plain, rim, { rz: x > 0 ? -Math.PI / 2 : Math.PI / 2, hold: 60 });
};

/**
 * Where a tractor stopped work: what it was pulling, or what stands about one that is parked for good. The tractor itself is one of the vehicles, so that it can be
 * dented, shoved and picked up like any other; `park` says what it looks like.
 */
export function tractor(f: PartField, r: Rng, x: number, ground: (x: number, z: number) => number, z: number, rot: number, pull: 'none' | 'disc' | 'baler' | 'planter', park: (paint: string, rim: string, dead: boolean) => void): Structure {
  const b = new Builder(f, 'implement', x, 0, z, rot, pull === 'none' ? 3 : 6).lie(ground, ...(pull === 'none' ? [2, 0.8, -1.4] : pull === 'disc' ? [1.7, -2.2, -4.85] : pull === 'baler' ? [1.15, -2.2, -4.6] : [2.4, -2.2, -5]) as [number, number, number]), dead = pull === 'none' && r.chance(0.5);
  const [c, rim] = dead ? ['#7c4a33', '#5d4a3c'] : r.pick([['#2f6b34', '#d9b52a'], ['#a5281f', '#cfd0c9'], ['#2c4f86', '#d8d8d2'], ['#2f6b34', '#d9b52a']]), FRAME = '#33373a', FLAT = Math.PI / 2;
  park(c, rim, dead);
  if (pull === 'none') {
    if (dead) {
      // A wheel that came off it long ago, and the blocks somebody meant to stand it on.
      b.add('tyre', 2.1, 0.17, 0.7, 1.05, 0.34, 1.05, Tex.Plain, '#2b2a27', { rx: 0.06, rz: 0.05, hold: 60 });
      b.add('rim', 2.1, 0.17, 0.7, 0.66, 0.29, 0.66, Tex.Rust, rim, { rx: 0.06, rz: 0.05, hold: 60 });
      for (let i = 0; i < 3; i++) b.box(-2.0 + i * 0.12, 0.1 + i * 0.19, -1.5, 0.95, 0.18, 0.24, Tex.BarnWood, '#8a7a66', { ry: i * 0.5 - 0.3, hold: 40 });
    } else {
      b.add('cyl', 2.2, 0.44, 0.4, 0.58, 0.88, 0.58, Tex.Plain, '#2d4a7a', { hold: 42 });
      for (const h of [0.3, 0.6, 0.87]) b.add('cyl', 2.2, h, 0.4, 0.605, 0.035, 0.605, Tex.Plain, '#27406b', { hold: 42 });
      b.box(1.75, 0.2, 1.0, 0.34, 0.4, 0.17, Tex.Plain, '#b3291d', { ry: 0.4, hold: 34 });
      b.box(1.75, 0.43, 1.0, 0.2, 0.05, 0.05, Tex.Plain, '#b3291d', { ry: 0.4, hold: 34 });
    }
    b.collide(2.15, 0.6, 0.35, 0.4, 0.8, 60);
  } else if (pull === 'disc') {
    // Four gangs in a shallow X, front ones throwing the soil out and back ones throwing it in again.
    b.box(0, 0.62, -3.2, 0.13, 0.13, 2.1, Tex.Rust, c, { rx: 0.09, hold: 60 });
    for (const s of [-1, 1]) {
      b.box(s * 0.42, 0.74, -3.35, 0.09, 0.09, 1.75, Tex.Rust, c, { ry: -s * 0.42, hold: 60 });
      b.box(s * 0.95, 0.86, -4.8, 0.13, 0.13, 2.7, Tex.Rust, c, { hold: 60 });
      tyre(b, s * 0.55, 0.16, -4.85, 0.74, 0.24, rim);
      b.box(s * 0.34, 0.7, -4.78, 0.07, 0.42, 0.16, Tex.Rust, FRAME, { rx: 0.4, hold: 60 });
    }
    for (const q of [-4.1, -5.5]) b.box(0, 0.86, q, 3.6, 0.13, 0.13, Tex.Rust, c, { hold: 60 });
    b.add('cyl', 0, 0.53, -4.85, 0.07, 1.0, 0.07, Tex.Rust, FRAME, { rz: FLAT, hold: 60 });
    b.add('cyl', 0, 1.04, -4.45, 0.09, 0.95, 0.09, Tex.Plain, '#2a2d2f', { rx: FLAT, hold: 60 });
    b.add('cyl', 0, 1.04, -5.1, 0.045, 0.5, 0.045, Tex.Plain, '#c4c8c8', { rx: FLAT, hold: 60 });
    for (const [q, t] of [[-4.0, 1], [-5.65, -1]]) for (const s of [-1, 1]) {
      const a = s * t * 0.27, ca = Math.cos(a), sa = Math.sin(a), at = (l: number) => [s * 1.65 + ca * l, q - sa * l] as const;
      b.box(s * 1.65, 0.79, q, 3.1, 0.11, 0.11, Tex.Rust, c, { ry: a, hold: 60 });
      b.add('cyl', s * 1.65, 0.3, q, 0.06, 3.0, 0.06, Tex.Rust, FRAME, { ry: a, rz: FLAT, hold: 60 });
      for (const l of [-1, 0.35, 1.25]) { const [px, pz] = at(l); b.box(px, 0.54, pz, 0.05, 0.5, 0.12, Tex.Rust, FRAME, { ry: a, hold: 60 }); }
      for (let i = -4; i <= 4; i++) { const [px, pz] = at(i * 0.34); b.add('cyl', px, 0.3, pz, 0.62, 0.025, 0.62, Tex.Rust, '#8d8983', { ry: a, rz: FLAT, hold: 60 }); }
    }
    b.collide(0, -4.8, 3.1, 1.2, 1, 1800);
  } else if (pull === 'baler') {
    b.box(0, 0.62, -2.95, 0.14, 0.14, 1.5, Tex.Rust, FRAME, { hold: 60 });
    b.add('cyl', 0, 1.45, -4.7, 1.75, 1.5, 1.75, Tex.Hay, '#c9a65c', { rz: FLAT, hold: 52 });
    for (const s of [-1, 1]) {
      b.add('cyl', s * 0.82, 1.45, -4.7, 1.95, 0.08, 1.95, Tex.Plain, c, { rz: FLAT, hold: 52 });
      b.box(s * 0.82, 1.35, -3.8, 0.08, 1.5, 1.3, Tex.Plain, c, { hold: 52 });
      b.add('cyl', s * 0.88, 1.45, -4.7, 0.5, 0.06, 0.5, Tex.Plain, '#26292a', { rz: FLAT, hold: 52 });
      // The chain guard, a stripe, and a lamp at the back.
      b.box(s * 0.88, 1.35, -3.75, 0.05, 0.9, 0.8, Tex.Plain, '#26292a', { hold: 52 });
      b.box(s * 0.87, 2.02, -3.8, 0.02, 0.09, 1.2, Tex.Plain, rim, { hold: 52 });
      b.box(s * 0.82, 1.85, -5.66, 0.14, 0.1, 0.05, Tex.Plain, '#c0281d', { emis: 0.3, hold: 52 });
      tyre(b, s * 1.15, 0, -4.6, 1.0, 0.34, rim);
    }
    for (let i = 0; i < 7; i++) { const a = -0.5 + i * 0.62; b.add('cyl', 0, 1.45 + Math.sin(a) * 0.94, -4.7 + Math.cos(a) * 0.94, 0.16, 1.62, 0.16, Tex.Rust, '#3a3d3e', { rz: FLAT, hold: 50 }); }
    b.box(0, 1.95, -3.7, 1.56, 0.06, 1.0, Tex.Plain, c, { rx: 0.18, hold: 50 });
    // The pickup, with its tines.
    b.add('cyl', 0, 0.34, -3.3, 0.36, 1.5, 0.36, Tex.Rust, '#3a3d3e', { rz: FLAT, hold: 52 });
    for (let i = -6; i <= 6; i++) for (const a of [0.4, 2.5, 4.6]) b.box(i * 0.115, 0.34 + Math.sin(a) * 0.23, -3.3 + Math.cos(a) * 0.23, 0.012, 0.14, 0.012, Tex.Plain, '#a9adad', { rx: FLAT - a, hold: 52 });
    b.collide(0, -4.4, 1.3, 1.4, 2.4, 2400);
  } else {
    b.box(0, 0.7, -3.25, 0.14, 0.14, 2.3, Tex.Rust, c, { rx: 0.1, hold: 60 });
    b.box(0, 0.85, -4.4, 7.4, 0.18, 0.18, Tex.Rust, c, { hold: 60 });
    for (const s of [-1, 1]) {
      b.box(s * 0.72, 0.78, -3.62, 0.1, 0.1, 2.1, Tex.Rust, c, { ry: -s * 0.72, hold: 60 });
      tyre(b, s * 1.23, 0, -4.0, 0.78, 0.24, rim);
      b.box(s * 1.23, 0.66, -4.18, 0.08, 0.5, 0.1, Tex.Rust, FRAME, { rx: 0.5, hold: 60 });
      // Row markers, folded up.
      b.box(s * 3.12, 1.62, -4.34, 0.07, 1.75, 0.07, Tex.Rust, c, { rz: s * 0.62, hold: 46 });
      b.add('cyl', s * 2.58, 2.34, -4.3, 0.4, 0.025, 0.4, Tex.Rust, '#9a9c98', { rx: FLAT, hold: 44 });
    }
    for (let i = -4; i <= 4; i++) {
      const at = i * 0.82;
      for (const h of [0.6, 0.8]) b.box(at, h - 0.03, -4.72, 0.2, 0.04, 0.55, Tex.Rust, FRAME, { rx: -0.1, hold: 54 });
      b.box(at, 0.6, -5.1, 0.12, 0.46, 0.56, Tex.Rust, c, { hold: 54 });
      b.add('cyl', at, 0.18, -4.98, 0.38, 0.03, 0.38, Tex.Rust, '#9a9c98', { rz: FLAT, hold: 54 });
      for (const s of [-1, 1]) {
        b.add('tyre', at + s * 0.12, 0.2, -5.16, 0.4, 0.1, 0.4, Tex.Plain, RUBBER, { rz: FLAT, hold: 54 });
        b.add('cyl', at + s * 0.12, 0.2, -5.16, 0.25, 0.08, 0.25, Tex.Plain, rim, { rz: FLAT, hold: 54 });
      }
      b.box(at, 0.3, -5.54, 0.05, 0.05, 0.56, Tex.Rust, FRAME, { rx: -0.52, hold: 54 });
      b.add('cyl', at, 0.15, -5.76, 0.1, 0.18, 0.1, Tex.Rust, FRAME, { rz: FLAT, hold: 54 });
      b.add('tyre', at, 0.15, -5.76, 0.3, 0.16, 0.3, Tex.Plain, RUBBER, { rz: FLAT, hold: 54 });
      b.box(at, 1.12, -5.1, 0.42, 0.56, 0.46, Tex.Plain, rim, { hold: 40 });
      b.box(at, 0.85, -5.1, 0.24, 0.1, 0.28, Tex.Plain, '#26292b', { hold: 44 });
      b.box(at, 1.42, -5.1, 0.45, 0.05, 0.49, Tex.Plain, '#26292b', { hold: 36 });
    }
    b.collide(0, -4.9, 3.7, 0.9, 1.6, 1600);
  }
  return b.st;
}

/** A trailer for cattle, for hay, or for nurse tanks. */
export function trailer(f: PartField, r: Rng, x: number, ground: (x: number, z: number) => number, z: number, rot: number, kind: 'stock' | 'hay' | 'tank'): Structure {
  const L = kind === 'tank' ? 3.4 : 7, b = new Builder(f, 'wagon', x, 0, z, rot, 5).lie(ground, 0.98, kind === 'stock' ? L / 2 + 1.7 : L * 0.36, kind === 'stock' ? 0 : -L * 0.36);
  for (const s of [-1, 1]) for (const q of kind === 'stock' ? [-0.5, 0.5] : [-L * 0.36, L * 0.36]) tyre(b, s * 0.98, 0, q, 0.76, 0.26, '#cfd1cc');
  b.box(0, 0.72, 0, 2.2, 0.16, L, kind === 'hay' ? Tex.BarnWood : Tex.Rust, kind === 'hay' ? '#8b7a64' : '#55595a', { hold: 60 });
  b.box(0, 0.6, L / 2 + 0.9, 0.12, 0.12, 1.8, Tex.Rust, '#3e4243', { hold: 60 });
  if (kind === 'stock') {
    const c = r.pick(['#c9cdca', '#8f2f27', '#3b4a5a', '#d9dad5']);
    for (const s of [-1, 1]) { b.box(s * 1.08, 1.25, 0, 0.06, 0.95, L, Tex.Corrugated, c, { hold: 48 }); for (const h of [1.95, 2.3]) b.box(s * 1.08, h, 0, 0.06, 0.16, L, Tex.Plain, c, { hold: 48 }); for (const q of [-1, -0.33, 0.33, 1]) b.box(s * 1.08, 1.75, (q * L) / 2 * 0.98, 0.07, 1.9, 0.07, Tex.Plain, c, { hold: 48 }); }
    for (const q of [-1, 1]) b.box(0, 1.5, (q * L) / 2, 2.2, 1.5, 0.06, Tex.Corrugated, c, { hold: 48 });
    b.box(0, 2.62, 0, 2.25, 0.07, L + 0.1, Tex.Corrugated, c, { hold: 42, shake: 0.03 });
  } else if (kind === 'hay') {
    for (let i = 0; i < 4; i++) for (const s of [-1, 1]) if (r.chance(0.88)) b.add('cyl', s * 0.72, 1.55, -L / 2 + 0.9 + i * 1.72, 1.42, 1.6, 1.42, Tex.Hay, '#d0ad62', { rx: Math.PI / 2, hold: 33 });
    if (r.chance(0.5)) for (let i = 0; i < 3; i++) b.add('cyl', 0, 2.72, -L / 2 + 1.7 + i * 1.72, 1.42, 1.6, 1.42, Tex.Hay, '#c9a65c', { rx: Math.PI / 2, hold: 30 });
  } else {
    b.add('cyl', 0, 1.5, 0, 1.35, 3.0, 1.35, Tex.Plain, '#eceae2', { rx: Math.PI / 2, hold: 48 });
    for (const s of [-1, 1]) b.add('ball', 0, 1.5, s * 1.5, 1.35, 1.35, 0.8, Tex.Plain, '#eceae2', { hold: 48 });
    b.box(0.69, 1.5, 0, 0.02, 0.3, 1.4, Tex.Plain, '#3c7d45', { hold: 48 });
  }
  b.collide(0, 0, 1.2, L / 2, 2.4, kind === 'hay' ? 4200 : 2200);
  return b.st;
}

/** Big square bales, stacked and going grey on top. */
export function stack(f: PartField, r: Rng, x: number, y: number, z: number, rot: number): Structure {
  const b = new Builder(f, 'stack', x, y, z, rot, 7), n = r.int(4, 7), h = r.int(2, 4);
  for (let i = 0; i < n; i++) for (let k = 0; k < h - (i === 0 || i === n - 1 ? 1 : 0); k++) for (const s of [-1, 1])
    b.box(s * 1.22 + r.range(-0.06, 0.06), 0.62 + k * 1.2, (i - (n - 1) / 2) * 1.26, 2.38, 1.18, 1.22, Tex.Hay, k === h - 1 ? '#b7a57a' : r.pick(['#cfae66', '#c7a55e', '#d6b872']), { ry: r.range(-0.03, 0.03), hold: 44 - k * 4 });
  b.collide(0, 0, 2.4, n * 0.63, h * 1.2, 9000);
  return b.st;
}

/** A ring of steel tube round a half-eaten bale. */
export function feeder(f: PartField, x: number, y: number, z: number, rot: number): Structure {
  const b = new Builder(f, 'feeder', x, y, z, rot, 1.6);
  for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283, c = Math.cos(a), s = Math.sin(a); for (const h of [0.25, 0.7, 1.2]) b.box(c * 1.2, h, s * 1.2, 0.05, 0.05, 0.66, Tex.Plain, '#8a2f27', { ry: -a, hold: 40 }); b.box(c * 1.2, 0.7, s * 1.2, 0.05, 1, 0.05, Tex.Plain, '#8a2f27', { ry: -a, hold: 40 }); }
  b.add('cyl', 0, 0.5, 0, 1.5, 1, 1.7, Tex.Hay, '#b89a58', { hold: 33 });
  b.collide(0, 0, 1.25, 0, 1.2, 380);
  return b.st;
}

/** A box on legs at the edge of the trees. */
export function blind(f: PartField, x: number, y: number, z: number, rot: number): Structure {
  const b = new Builder(f, 'blind', x, y, z, rot, 2);
  for (const s of [-1, 1]) for (const q of [-1, 1]) b.box(s * 0.85, 1.7, q * 0.85, 0.12, 3.7, 0.12, Tex.BarnWood, '#75685a', { rz: s * 0.08, rx: -q * 0.08, hold: 44 });
  b.box(0, 3.5, 0, 1.7, 0.1, 1.7, Tex.BarnWood, '#75685a', { hold: 42 });
  for (const s of [-1, 1]) { b.box(s * 0.8, 3.95, 0, 0.06, 0.85, 1.6, Tex.BarnWood, '#5d6147', { hold: 38 }); b.box(0, 3.95, s * 0.8, 1.6, 0.85, 0.06, Tex.BarnWood, '#5d6147', { hold: 38 }); for (const q of [-1, 1]) b.box(s * 0.78, 4.6, q * 0.78, 0.08, 0.6, 0.08, Tex.BarnWood, '#75685a', { hold: 38 }); }
  b.box(0, 4.95, 0, 2.05, 0.07, 2.05, Tex.Corrugated, '#6b6f63', { rz: 0.09, hold: 34, flap: { free: '+x', to: '+y', far: 0.16 } });
  for (const s of [-1, 1]) b.box(s * 0.24, 1.7, 1.25, 0.06, 3.8, 0.09, Tex.BarnWood, '#75685a', { rx: -0.16, hold: 42 });
  for (let i = -4; i <= 4; i++) b.box(0, 1.7 + i * 0.4 * Math.cos(0.16), 1.25 - i * 0.4 * Math.sin(0.16), 0.46, 0.05, 0.05, Tex.BarnWood, '#857767', { hold: 40 });
  b.collide(0, 0, 1, 0, 3.4, 260);
  return b.st;
}

/** A lattice mast on guy wires, with its red lamp. */
export function mast(f: PartField, x: number, y: number, z: number, rot: number): Structure {
  const b = new Builder(f, 'mast', x, y, z, rot, 4), H = 62, n = 12, w = 0.55;
  b.box(0, 0.2, 0, 2.2, 0.5, 2.2, Tex.Concrete, '#a8a498', { hold: 400 });
  for (let i = 0; i < n; i++) {
    const h = H / n, y0 = i * h + h / 2, c = i % 2 ? '#e7e6e1' : '#b5402f', o = { hold: 78 - i * 2 };
    for (const [px, pz] of [[0, w], [-w * 0.87, -w / 2], [w * 0.87, -w / 2]]) b.box(px, y0, pz, 0.1, h + 0.02, 0.1, Tex.Plain, c, o);
    for (const s of [-1, 1]) { b.box(0, y0, -w / 2, 0.05, hypot(h, w * 1.7), 0.05, Tex.Plain, c, { ...o, rz: s * Math.atan2(w * 1.7, h) }); b.box(s * w * 0.43, y0, w * 0.25, 0.05, hypot(h, w * 1.7), 0.05, Tex.Plain, c, { ...o, ry: s * 1.05, rz: Math.atan2(w * 1.7, h) }); }
  }
  for (const h of [47, 55]) for (let k = 0; k < 3; k++) { const a = k * 2.094 + 0.5; b.box(Math.sin(a) * 1.1, h, Math.cos(a) * 1.1, 0.34, 2.2, 0.16, Tex.Plain, '#e2e3df', { ry: a, hold: 56 }); b.box(Math.sin(a) * 0.7, h, Math.cos(a) * 0.7, 0.08, 0.08, 0.9, Tex.Plain, GALV, { ry: a, hold: 56 }); }
  b.add('cyl', 0.9, 38, 0, 1.3, 0.5, 1.3, Tex.Plain, '#e2e3df', { rz: Math.PI / 2, hold: 54 });
  b.add('ball', 0, H + 0.4, 0, 0.5, 0.7, 0.5, Tex.Plain, '#ff2a1c', { hold: 50, emis: 1 });
  b.box(4, 1.3, 3, 2.6, 2.6, 3.4, Tex.Stucco, '#b9b3a2', { hold: 62 }); b.box(4, 2.68, 3, 2.9, 0.14, 3.7, Tex.Concrete, '#8c8a82', { hold: 62 });
  for (const s of [-1, 1]) { b.box(1.5 + s * 5.5, 1.1, 1.5, 0.04, 2.1, 11, Tex.Corrugated, '#8f9693', { hold: 46 }); b.box(1.5, 1.1, 1.5 + s * 5.5, 11, 2.1, 0.04, Tex.Corrugated, '#8f9693', { hold: 46 }); }
  b.collide(1.5, 1.5, 5.5, 5.5, 2.2, 1e5);
  return b.st;
}

/** How far out and how high a pylon carries its wires, metres. */
export const ARMS: [number, number][] = [[-5.6, 21], [5.6, 21], [-6.6, 26], [6.6, 26], [-4.4, 31], [4.4, 31], [0, 36.4]];
/** A steel lattice tower for the big power line. */
export function pylon(f: PartField, x: number, y: number, z: number, rot: number): Structure {
  const b = new Builder(f, 'pylon', x, y, z, rot, 5), at = (h: number) => (h < 18 ? 3.3 - h * 0.125 : 1.05 - (h - 18) * 0.03), H = [0, 5, 9.5, 13.5, 17, 20.5, 25.5, 30.5, 34];
  for (let i = 0; i < H.length - 1; i++) {
    const a = H[i], c = H[i + 1], ra = at(a), rc = at(c), l = c - a, o = { hold: 92 - i * 3 }, m = (a + c) / 2, w = ra + rc, d = hypot(w, l), t = Math.atan2(w, l);
    for (const s of [-1, 1]) for (const q of [-1, 1]) b.box((s * w) / 2, m, (q * w) / 2, 0.17, l + 0.08, 0.17, Tex.Plain, GALV, { ...o, rz: s * Math.atan2(ra - rc, l), rx: -q * Math.atan2(ra - rc, l) });
    for (const s of [-1, 1]) for (const q of [-1, 1]) { b.box(0, m, (s * w) / 2, 0.08, d, 0.08, Tex.Plain, GALV, { ...o, rz: q * t }); b.box((s * w) / 2, m, 0, 0.08, d, 0.08, Tex.Plain, GALV, { ...o, rx: q * t }); }
  }
  for (const [ax, ay] of ARMS.slice(0, 6)) {
    const l = Math.abs(ax), s = Math.sign(ax);
    b.box(ax / 2, ay + 1.5, 0, l, 0.12, 0.3, Tex.Plain, GALV, { hold: 62 });
    b.box(ax / 2, ay + 2.2, 0, hypot(l, 1.4), 0.08, 0.1, Tex.Plain, GALV, { rz: -s * Math.atan2(1.4, l), hold: 62 });
    b.add('cyl', ax * 0.98, ay + 0.75, 0, 0.17, 1.5, 0.17, Tex.Plain, '#6f8b85', { hold: 58 });
  }
  b.add('cone', 0, 35.3, 0, 1.6, 2.6, 1.6, Tex.Plain, GALV, { hold: 60 });
  for (const s of [-1, 1]) for (const q of [-1, 1]) { b.box(s * 3.3, 0.1, q * 3.3, 0.9, 0.7, 0.9, Tex.Concrete, '#a8a498', { hold: 500 }); }
  b.collide(0, 0, 3.5, 3.5, 16, 1e6);
  return b.st;
}

/** What is left of somebody's homestead: a frame that leans, half a roof, a chimney still standing. */
export function ruin(f: PartField, r: Rng, x: number, y: number, z: number, rot: number): Structure {
  const b = new Builder(f, 'ruin', x, y, z, rot, 8), W = 7, D = 10, H = 3.4, lean = r.range(0.1, 0.2), grey = () => r.pick(['#8c857a', '#7d766c', '#958d80', '#6f695f']);
  const at = (h: number) => Math.sin(lean) * h;
  for (const s of [-1, 1]) for (let i = 0; i <= 5; i++) {
    b.box((s * W) / 2 + at(H / 2), H / 2, -D / 2 + i * 2, 0.16, H, 0.16, Tex.BarnWood, grey(), { rz: -lean, hold: 46 });
    if (i < 5) for (let k = 0; k < 9; k++) if (r.chance(s > 0 ? 0.62 : 0.85) && !(s > 0 && i === 2 && k < 6)) b.box((s * W) / 2 + s * 0.1 + at(0.2 + k * 0.37), 0.2 + k * 0.37, -D / 2 + 1 + i * 2, 0.04, 0.32, 2, Tex.BarnWood, grey(), { rz: -lean + r.range(-0.02, 0.02), rx: r.chance(0.12) ? r.range(-0.25, 0.25) : 0, hold: 34 });
  }
  for (const q of [-1, 1]) for (let k = 0; k < 13; k++) { const w = k < 9 ? W : W * (1 - (k - 8) / 5.2); if (r.chance(0.72)) b.box(at(0.2 + k * 0.37), 0.2 + k * 0.37, (q * D) / 2, w * (r.chance(0.3) ? 0.6 : 1), 0.32, 0.04, Tex.BarnWood, grey(), { rz: r.range(-0.03, 0.03), hold: 34 }); }
  const pitch = 0.52, S = (W / 2 + 0.4) / Math.cos(pitch);
  for (let i = 0; i <= 5; i++) for (const s of [-1, 1]) if (r.chance(0.85)) b.box((s * W) / 4 + at(H + 1), H + 1, -D / 2 + i * 2, S, 0.12, 0.1, Tex.BarnWood, grey(), { rz: -s * pitch, hold: 38 });
  for (let i = 0; i < 5; i++) for (const s of [-1, 1]) for (let k = 0; k < 4; k++) if (r.chance(s > 0 ? 0.42 : 0.86)) b.box(s * (0.55 + k * 0.96) + at(H + 1.9), H + 1.98 - k * 0.55, -D / 2 + 1 + i * 2, 1.02, 0.04, 2.02, Tex.Corrugated, r.pick(['#8a6a52', '#9a7257', '#8f8a80']), { rz: -s * pitch + r.range(-0.03, 0.03), hold: 31, flap: { free: s > 0 ? '+x' : '-x', to: '+y', far: 0.4 } });
  for (let i = 0; i < 9; i++) b.box(r.range(-6, 6), 0.1, r.range(-7, 7), 0.25, 0.05, r.range(1, 3), Tex.BarnWood, grey(), { ry: r.range(0, 3), hold: 32 });
  b.box(-W / 2 - 0.5, 2.7, 1, 0.9, 5.5, 1.2, Tex.Brick, '#a2705a', { hold: 58 });
  b.collide(0, 0, W / 2 + 0.3, D / 2, 4, 5000);
  return b.st;
}

/** Boulders lying where the ground let go of them. */
export function boulders(f: PartField, r: Rng, x: number, y: Y, z: number, big: number, tones: string[]): Structure {
  const b = new Builder(f, 'boulder', x, y(x, z), z, 0, 4), n = r.int(3, 9);
  for (let i = 0; i < n; i++) {
    const s = big * (i ? 0.15 + 0.6 * r.next() ** 2 : r.range(0.7, 1)), a = r.range(0, 6.28), d = i ? r.range(0.7, 3.6) * Math.max(0.5, big) : 0, px = Math.cos(a) * d, pz = Math.sin(a) * d;
    b.add('rock', px, y(x + px, z + pz) - b.y + s * 0.2, pz, s * r.range(0.9, 1.5), s * r.range(0.6, 0.95), s * r.range(0.9, 1.4), Tex.Concrete, r.pick(tones), { ry: r.range(0, 6), rz: r.range(-0.25, 0.25), hold: 400 });
    if (!i && s > 0.7) b.collide(0, 0, s * 0.55, 0, s * 0.6, 3000 * s * s * s);
  }
  return b.st;
}

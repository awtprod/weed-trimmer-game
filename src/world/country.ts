import { Rng } from '../core/math';
import { Builder, PartField, Structure } from './parts';
import { Tex } from './textures';

const GALV = '#a9aeab', RUBBER = '#1d1e1d';
type Y = (x: number, z: number) => number;

/** Eight metres of barbed wire on two posts, following the ground. */
export function wire(f: PartField, x: number, y: number, z: number, rot: number, len: number, rise: number, old: boolean): Structure {
  const b = new Builder(f, 'fence', x, y, z, rot, len * 0.55), rx = -Math.atan2(rise, len);
  b.box(0, 0.55 + rise / 2, len / 2, 0.1, 1.3, 0.1, Tex.Bark, old ? '#6f675b' : '#8c7c69', { hold: 38, rz: old ? 0.13 : 0 });
  b.box(0, 0.55, 0, 0.05, 1.2, 0.05, Tex.Rust, '#5b6a58', { hold: 38 });
  for (const h of [0.42, 0.74, 1.04]) b.box(0, h, 0, 0.016, 0.016, Math.hypot(len, rise), Tex.Rust, '#8f8a83', { rx, hold: 34 });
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

/** Tyre standing on edge, turning about x, with a paler rim. */
const tyre = (b: Builder, x: number, y: number, z: number, d: number, w: number, rim: string, dy = 0) => {
  b.add('cyl', x, y + d / 2 + dy, z, d, w, d, Tex.Plain, RUBBER, { rz: Math.PI / 2, hold: 60 });
  b.add('cyl', x, y + d / 2 + dy, z, d * 0.55, w + 0.03, d * 0.55, Tex.Plain, rim, { rz: Math.PI / 2, hold: 60 });
};

/** A farm tractor, new or left to rust, with whatever it was pulling. */
export function tractor(f: PartField, r: Rng, x: number, y: number, z: number, rot: number, pull: 'none' | 'disc' | 'baler' | 'planter'): Structure {
  const b = new Builder(f, 'tractor', x, y, z, rot, pull === 'none' ? 3 : 6), dead = pull === 'none' && r.chance(0.5);
  const [c, rim] = dead ? ['#7c4a33', '#5d4a3c'] : r.pick([['#2f6b34', '#d9b52a'], ['#a5281f', '#cfd0c9'], ['#2c4f86', '#d8d8d2'], ['#2f6b34', '#d9b52a']]), t = dead ? Tex.Rust : Tex.Plain;
  for (const s of [-1, 1]) { tyre(b, s * 0.98, 0, -0.9, 1.85, 0.52, rim); tyre(b, s * 0.82, 0, 1.75, 1.15, 0.34, rim); }
  b.box(0, 1.0, 0.7, 0.6, 0.6, 3.1, Tex.Rust, '#33363a', { hold: 60 });
  b.box(0, 1.5, 1.35, 0.78, 0.72, 1.9, t, c, { hold: 54 });
  b.box(0, 1.45, 2.33, 0.62, 0.62, 0.06, Tex.Plain, '#1b1c1c', { hold: 54 });
  b.add('cyl', 0.24, 2.3, 1.55, 0.09, 1.1, 0.09, Tex.Rust, '#4a4642', { hold: 44 });
  for (const s of [-1, 1]) b.box(s * 0.98, 1.98, -0.9, 0.6, 0.08, 1.5, t, c, { hold: 46 });
  if (!dead) {
    b.box(0, 2.1, -0.55, 1.35, 1.25, 1.35, Tex.Plain, '#1c2527', { hold: 48 });
    for (const s of [-1, 1]) for (const q of [-1, 1]) b.box(s * 0.68, 2.1, -0.55 + q * 0.68, 0.07, 1.3, 0.07, Tex.Plain, '#222423', { hold: 48 });
  } else b.box(0, 1.65, -0.65, 0.5, 0.5, 0.5, Tex.Rust, '#2b2b2a', { hold: 44 });
  b.box(0, dead ? 2.65 : 2.8, -0.55, 1.6, 0.1, 1.6, t, c, { hold: 44 });
  b.collide(0, 0.4, 1.25, 2.1, 2.8, 5200);
  if (pull === 'disc') {
    b.box(0, 0.75, -4.6, 0.14, 0.14, 4.4, Tex.Rust, '#a5281f', { hold: 60 });
    for (const q of [-3.9, -5.6]) { b.box(0, 0.75, q, 6.2, 0.16, 0.16, Tex.Rust, '#a5281f', { hold: 60 }); for (let i = -7; i <= 7; i++) b.add('cyl', i * 0.42, 0.3, q, 0.62, 0.03, 0.62, Tex.Rust, '#8d8983', { rz: Math.PI / 2, ry: q < -5 ? 0.25 : -0.25, hold: 60 }); }
    b.collide(0, -4.8, 3.1, 1.2, 1, 1800);
  } else if (pull === 'baler') {
    b.box(0, 0.8, -2.6, 0.14, 0.14, 1.8, Tex.Rust, '#44474a', { hold: 60 });
    b.add('cyl', 0, 1.45, -4.7, 1.75, 1.5, 1.75, Tex.Hay, '#c9a65c', { rz: Math.PI / 2, hold: 52 });
    for (const s of [-1, 1]) { b.add('cyl', s * 0.82, 1.45, -4.7, 1.95, 0.08, 1.95, Tex.Plain, c, { rz: Math.PI / 2, hold: 52 }); b.box(s * 0.82, 1.35, -3.8, 0.08, 1.5, 1.3, Tex.Plain, c, { hold: 52 }); b.add('cyl', s * 0.88, 1.45, -4.7, 0.5, 0.06, 0.5, Tex.Plain, '#26292a', { rz: Math.PI / 2, hold: 52 }); }
    for (let i = 0; i < 7; i++) { const a = -0.5 + i * 0.62; b.add('cyl', 0, 1.45 + Math.sin(a) * 0.94, -4.7 + Math.cos(a) * 0.94, 0.16, 1.62, 0.16, Tex.Rust, '#3a3d3e', { rz: Math.PI / 2, hold: 50 }); }
    b.box(0, 0.62, -3.3, 1.9, 0.3, 0.5, Tex.Rust, '#3a3d3e', { hold: 52 });
    for (const s of [-1, 1]) tyre(b, s * 1.15, 0, -4.6, 1.0, 0.34, rim);
    b.collide(0, -4.4, 1.3, 1.4, 2.4, 2400);
  } else if (pull === 'planter') {
    b.box(0, 0.8, -3, 0.14, 0.14, 2.6, Tex.Rust, c, { hold: 60 });
    b.box(0, 0.85, -4.4, 7.4, 0.2, 0.2, Tex.Rust, c, { hold: 60 });
    for (let i = -4; i <= 4; i++) { b.box(i * 0.82, 1.35, -4.6, 0.42, 0.6, 0.46, Tex.Plain, i % 2 ? c : rim, { hold: 40 }); b.box(i * 0.82, 0.6, -4.6, 0.12, 0.9, 0.3, Tex.Rust, '#3c3f41', { hold: 54 }); }
    b.collide(0, -4.5, 3.7, 0.6, 1.6, 1600);
  }
  return b.st;
}

/** A trailer for cattle, for hay, or for nurse tanks. */
export function trailer(f: PartField, r: Rng, x: number, y: number, z: number, rot: number, kind: 'stock' | 'hay' | 'tank'): Structure {
  const b = new Builder(f, 'wagon', x, y, z, rot, 5), L = kind === 'tank' ? 3.4 : 7;
  for (const s of [-1, 1]) for (const q of kind === 'stock' ? [-0.5, 0.5] : [-L * 0.36, L * 0.36]) tyre(b, s * 0.98, 0, q, 0.76, 0.26, '#cfd1cc');
  b.box(0, 0.72, 0, 2.2, 0.16, L, kind === 'hay' ? Tex.BarnWood : Tex.Rust, kind === 'hay' ? '#8b7a64' : '#55595a', { hold: 60 });
  b.box(0, 0.6, L / 2 + 0.9, 0.12, 0.12, 1.8, Tex.Rust, '#3e4243', { hold: 60 });
  if (kind === 'stock') {
    const c = r.pick(['#c9cdca', '#8f2f27', '#3b4a5a', '#d9dad5']);
    for (const s of [-1, 1]) { b.box(s * 1.08, 1.25, 0, 0.06, 0.95, L, Tex.Corrugated, c, { hold: 48 }); for (const h of [1.95, 2.3]) b.box(s * 1.08, h, 0, 0.06, 0.16, L, Tex.Plain, c, { hold: 48 }); for (const q of [-1, -0.33, 0.33, 1]) b.box(s * 1.08, 1.75, (q * L) / 2 * 0.98, 0.07, 1.9, 0.07, Tex.Plain, c, { hold: 48 }); }
    for (const q of [-1, 1]) b.box(0, 1.5, (q * L) / 2, 2.2, 1.5, 0.06, Tex.Corrugated, c, { hold: 48 });
    b.box(0, 2.62, 0, 2.25, 0.07, L + 0.1, Tex.Corrugated, c, { hold: 42 });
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
  b.box(0, 4.95, 0, 2.05, 0.07, 2.05, Tex.Corrugated, '#6b6f63', { rz: 0.09, hold: 34 });
  b.box(0, 1.7, 1.25, 0.5, 3.8, 0.06, Tex.BarnWood, '#75685a', { rx: 0.2, hold: 42 });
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
    for (const s of [-1, 1]) { b.box(0, y0, -w / 2, 0.05, Math.hypot(h, w * 1.7), 0.05, Tex.Plain, c, { ...o, rz: s * Math.atan2(w * 1.7, h) }); b.box(s * w * 0.43, y0, w * 0.25, 0.05, Math.hypot(h, w * 1.7), 0.05, Tex.Plain, c, { ...o, ry: s * 1.05, rz: Math.atan2(w * 1.7, h) }); }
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
    const a = H[i], c = H[i + 1], ra = at(a), rc = at(c), l = c - a, o = { hold: 92 - i * 3 }, m = (a + c) / 2, w = ra + rc, d = Math.hypot(w, l), t = Math.atan2(w, l);
    for (const s of [-1, 1]) for (const q of [-1, 1]) b.box((s * w) / 2, m, (q * w) / 2, 0.17, l + 0.08, 0.17, Tex.Plain, GALV, { ...o, rz: s * Math.atan2(ra - rc, l), rx: -q * Math.atan2(ra - rc, l) });
    for (const s of [-1, 1]) for (const q of [-1, 1]) { b.box(0, m, (s * w) / 2, 0.08, d, 0.08, Tex.Plain, GALV, { ...o, rz: q * t }); b.box((s * w) / 2, m, 0, 0.08, d, 0.08, Tex.Plain, GALV, { ...o, rx: q * t }); }
  }
  for (const [ax, ay] of ARMS.slice(0, 6)) {
    const l = Math.abs(ax), s = Math.sign(ax);
    b.box(ax / 2, ay + 1.5, 0, l, 0.12, 0.3, Tex.Plain, GALV, { hold: 62 });
    b.box(ax / 2, ay + 2.2, 0, Math.hypot(l, 1.4), 0.08, 0.1, Tex.Plain, GALV, { rz: -s * Math.atan2(1.4, l), hold: 62 });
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
  for (let i = 0; i < 5; i++) for (const s of [-1, 1]) for (let k = 0; k < 4; k++) if (r.chance(s > 0 ? 0.42 : 0.86)) b.box(s * (0.55 + k * 0.96) + at(H + 1.9), H + 1.98 - k * 0.55, -D / 2 + 1 + i * 2, 1.02, 0.04, 2.02, Tex.Corrugated, r.pick(['#8a6a52', '#9a7257', '#8f8a80']), { rz: -s * pitch + r.range(-0.03, 0.03), hold: 31 });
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

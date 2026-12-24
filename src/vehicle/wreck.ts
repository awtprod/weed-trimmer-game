import * as THREE from 'three';
import { clamp } from '../core/math';
import { windAt } from '../world/debris';

/** One blow, in the truck's own space. n points into the truck. wide and high say how much of the truck met the thing it hit. */
export interface Blow { at: THREE.Vector3; n: THREE.Vector3; speed: number; wide: number; high: number }

/** Outer faces of the truck, and how far each direction can fold before it reaches the crew. */
const MIN = [-1.24, -0.6, -2.96], MAX = [1.24, 1.62, 2.92], GIVE = [0.24, 0.3, 0.62];

interface Bit { box: THREE.Box3; mid: THREE.Vector3; size: THREE.Vector3; tough: number; strain: number; gone: boolean; hang: Hang | null; free: boolean }
interface Hang { /** The end that has come loose. */ tip: THREE.Vector3; pivot: THREE.Vector3; axis: THREE.Vector3; angle: number; q: THREE.Quaternion }
interface Skin {
  mesh: THREE.Mesh; rest: Float32Array; norm: Float32Array; flat: Float32Array | null; give: Float32Array;
  hurt: Float32Array; bit: Uint16Array | null; bits: Bit[]; decal: boolean; gone: boolean;
  /** Bent since it was last drawn. */
  moved: boolean;
}
export interface Mark { hurt: number; off: THREE.Vector3 }
interface Spot extends Mark { o: THREE.Object3D | null; rest: THREE.Vector3 }
interface Scrap { g: THREE.Group; mesh: THREE.Mesh; shadow: boolean; half: THREE.Vector3; thin: THREE.Vector3; v: THREE.Vector3; w: THREE.Vector3; still: number }

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _spot = new Float32Array(3);
let _now = new Float32Array(0);
let _most = new Float32Array(0);
const UP = new THREE.Vector3(0, 1, 0);
const wave = (x: number, y: number, z: number) => Math.sin(x * 7.3 + y * 4.1 + 1.7) * 0.5 + Math.sin(z * 6.1 - y * 8.3 + x * 3.7) * 0.5;
/** Already bent metal bends less, and never past its limit. */
const bend = (d: number, by: number, max: number) => clamp(d + by * (1 - 0.7 * Math.min(1, Math.abs(d) / max)), -max, max);
const ease = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Which welded piece each corner belongs to. Seams in the model repeat corners, so they are matched by place. */
function pieces(g: THREE.BufferGeometry) {
  const p = g.getAttribute('position'), id = new Map<string, number>(), at = new Int32Array(p.count), up: number[] = [];
  const find = (a: number) => {
    while (up[a] !== a) a = up[a] = up[up[a]];
    return a;
  };
  for (let i = 0; i < p.count; i++) {
    const k = `${Math.round(p.getX(i) * 2000)},${Math.round(p.getY(i) * 2000)},${Math.round(p.getZ(i) * 2000)}`;
    let n = id.get(k);
    if (n === undefined) {
      id.set(k, (n = up.length));
      up.push(n);
    }
    at[i] = n;
  }
  const x = g.index!;
  for (let i = 0; i < x.count; i += 3) {
    up[find(at[x.getX(i + 1)])] = find(at[x.getX(i)]);
    up[find(at[x.getX(i + 2)])] = find(at[x.getX(i)]);
  }
  const short = new Map<number, number>(), out = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const r = find(at[i]);
    if (!short.has(r)) short.set(r, short.size);
    out[i] = short.get(r)!;
  }
  return { of: out, n: short.size };
}

/** Splits every edge longer than `max`, so big flat sheets have something to fold along. Shared edges split alike, so nothing gapes. */
function refine(g: THREE.BufferGeometry, max: number) {
  const names = Object.keys(g.attributes), size = names.map((k) => g.getAttribute(k).itemSize);
  const data = names.map((k) => Array.from(g.getAttribute(k).array as Float32Array));
  const pos = data[names.indexOf('position')];
  let ix = Array.from(g.index!.array);
  const long = (a: number, b: number) => (pos[a * 3] - pos[b * 3]) ** 2 + (pos[a * 3 + 1] - pos[b * 3 + 1]) ** 2 + (pos[a * 3 + 2] - pos[b * 3 + 2]) ** 2 > max * max;
  for (let pass = 0; pass < 6; pass++) {
    const half = new Map<number, number>(), out: number[] = [];
    let cut = false;
    const mid = (a: number, b: number) => {
      const k = Math.min(a, b) * 4194304 + Math.max(a, b);
      let m = half.get(k);
      if (m === undefined) {
        m = pos.length / 3;
        data.forEach((d, q) => {
          for (let j = 0; j < size[q]; j++) d.push((d[a * size[q] + j] + d[b * size[q] + j]) / 2);
        });
        half.set(k, m);
      }
      return m;
    };
    for (let i = 0; i < ix.length; i += 3) {
      const t = [ix[i], ix[i + 1], ix[i + 2]], s = t.map((a, j) => long(a, t[(j + 1) % 3])), n = s.filter(Boolean).length;
      if (!n) {
        out.push(...t);
        continue;
      }
      cut = true;
      // Turn the triangle so the cut edges come first.
      const r = n === 1 ? s.indexOf(true) : n === 2 ? (s.indexOf(false) + 1) % 3 : 0;
      const [a, b, c] = [t[r], t[(r + 1) % 3], t[(r + 2) % 3]], ab = mid(a, b);
      if (n === 1) out.push(a, ab, c, ab, b, c);
      else {
        const bc = mid(b, c);
        if (n === 2) out.push(a, ab, c, ab, bc, c, ab, b, bc);
        else {
          const ca = mid(c, a);
          out.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
        }
      }
    }
    ix = out;
    if (!cut) break;
  }
  const r = new THREE.BufferGeometry();
  names.forEach((k, q) => r.setAttribute(k, new THREE.BufferAttribute(new Float32Array(data[q]), size[q])));
  r.setIndex(new THREE.BufferAttribute(new Uint32Array(ix), 1));
  return r;
}

/** Area-weighted facing of every corner. */
export function facing(p: Float32Array, ix: ArrayLike<number>, out: Float32Array) {
  out.fill(0);
  for (let i = 0; i < ix.length; i += 3) {
    const a = ix[i] * 3, b = ix[i + 1] * 3, c = ix[i + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    out[a] += x;
    out[a + 1] += y;
    out[a + 2] += z;
    out[b] += x;
    out[b + 1] += y;
    out[b + 2] += z;
    out[c] += x;
    out[c + 1] += y;
    out[c + 2] += z;
  }
  for (let i = 0; i < out.length; i += 3) {
    const l = Math.sqrt(out[i] * out[i] + out[i + 1] * out[i + 1] + out[i + 2] * out[i + 2]) || 1;
    out[i] /= l;
    out[i + 1] /= l;
    out[i + 2] /= l;
  }
  return out;
}

/** Turns smooth shading by however much the bent metal under it turned. `norm` and `flat` are the shading and facing before the crash. */
export function reshade(p: Float32Array, ix: ArrayLike<number>, norm: Float32Array, flat: Float32Array, to: THREE.BufferAttribute) {
  if (_now.length < p.length) _now = new Float32Array(p.length);
  const now = facing(p, ix, _now.subarray(0, p.length)), n = to.array as Float32Array;
  for (let i = 0; i < n.length; i += 3) {
    const x = norm[i] + now[i] - flat[i], y = norm[i + 1] + now[i + 1] - flat[i + 1], z = norm[i + 2] + now[i + 2] - flat[i + 2], l = Math.sqrt(x * x + y * y + z * z);
    if (l < 0.05) continue;
    n[i] = x / l;
    n[i + 1] = y / l;
    n[i + 2] = z / l;
  }
  to.needsUpdate = true;
}

/**
 * Crash damage. Every blow shortens the side it lands on, the way a crumple zone does: metal nearest the hit moves most, the sheets behind it
 * buckle outward, paint scrapes off and glass shatters. Welded-on pieces hang by one end and then tear off and lie in the road.
 */
export class Wreck {
  private skins: Skin[] = [];
  private spots: Spot[] = [];
  private scraps: Scrap[] = [];
  private dirty = false;
  /** Pieces about to tear off, once the new shape is worked out. */
  private tearing: { s: Skin; b: Bit; blow: Blow; vel: THREE.Vector3 }[] = [];
  /** Called with the place of each piece that tears off. */
  onTear: (at: THREE.Vector3, size: number) => void = () => {};

  constructor(private body: THREE.Object3D, private scene: THREE.Object3D) {}

  /** Lets a mesh bend with the body. fine splits its big sheets; tears lets its separate pieces come off. */
  add(mesh: THREE.Mesh, o: { fine?: number; tears?: boolean; decal?: boolean; plain?: boolean } = {}) {
    let g = mesh.geometry;
    mesh.updateMatrix();
    g = g.clone().applyMatrix4(mesh.matrix);
    mesh.position.set(0, 0, 0);
    mesh.quaternion.identity();
    if (!g.index) g.setIndex(Array.from({ length: g.getAttribute('position').count }, (_, i) => i));
    let n = 0;
    if (o.tears) {
      const q = pieces(g);
      g.setAttribute('bit', new THREE.BufferAttribute(q.of, 1));
      n = q.n;
    }
    if (o.fine) g = refine(g, o.fine);
    const pos = g.getAttribute('position').array as Float32Array, count = pos.length / 3;
    const s: Skin = {
      mesh, rest: pos.slice(), norm: (g.getAttribute('normal').array as Float32Array).slice(), flat: o.plain ? null : facing(pos, g.index!.array, new Float32Array(pos.length)),
      give: new Float32Array(pos.length), hurt: new Float32Array(count), bit: null, bits: [], decal: !!o.decal, gone: false, moved: false,
    };
    if (o.tears) {
      s.bit = Uint16Array.from(g.getAttribute('bit').array);
      g.deleteAttribute('bit');
      for (let i = 0; i < n; i++) s.bits.push({ box: new THREE.Box3(), mid: new THREE.Vector3(), size: new THREE.Vector3(), tough: 0, strain: 0, gone: false, hang: null, free: false });
      for (let i = 0; i < count; i++) s.bits[s.bit[i]].box.expandByPoint(_a.fromArray(pos, i * 3));
      s.bits.forEach((b, i) => {
        b.box.getCenter(b.mid);
        b.box.getSize(b.size);
        const d = [b.size.x, b.size.y, b.size.z].sort((x, y) => y - x);
        // The cage and other long frames stay bolted on; tiny bits only leave with the piece they sit on.
        b.free = d[0] > 0.28 && d[0] < 3 && d[0] * d[1] > 0.05;
        b.tough = 0.2 + 0.4 * Math.abs(Math.sin(i * 12.9898 + 4.1) * 43.7 % 1);
      });
    }
    g.setAttribute('aHurt', new THREE.BufferAttribute(new Float32Array(count), 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 4.5);
    mesh.geometry = g;
    this.skins.push(s);
  }

  /** Moves something bolted to the body along with it, and tells how badly that spot was hit. */
  track(o: THREE.Object3D | null, at = o!.position): Mark {
    const s: Spot = { o, rest: at.clone(), off: new THREE.Vector3(), hurt: 0 };
    this.spots.push(s);
    return s;
  }

  hit(b: Blow, vel: THREE.Vector3) {
    const nx = b.n.x, ny = b.n.y, nz = b.n.z, cx = b.at.x, cy = b.at.y, cz = b.at.z;
    const c = [cx, cy, cz];
    // About a third of a metre at 30 mph and half a metre at 45: a heavy truck with steel bumpers, meeting something solid.
    const D = Math.min(0.55, 0.024 * b.speed + 0.0002 * b.speed * b.speed);
    const deep = Math.abs(nz) > 0.7, L = deep ? 0.5 + D * 2.8 : 0.32 + D * 1.5;
    const near = (nx > 0 ? nx * MIN[0] : nx * MAX[0]) + (ny > 0 ? ny * MIN[1] : ny * MAX[1]) + (nz > 0 ? nz * MIN[2] : nz * MAX[2]);
    const tilt = Math.sin(cx * 9 + cz * 5 + b.speed) * 0.22;
    const invL = 1 / L, w0 = b.wide * 0.55, w1 = b.wide * 1.5, h0 = b.high, h1 = b.high + 0.7;
    const anx = 1 - Math.abs(nx), any = 1 - Math.abs(ny), anz = 1 - Math.abs(nz);
    // Returns how hard this blow works a spot, and adds what it does to `d`.
    const work = (x: number, y: number, z: number, d: Float32Array, i: number) => {
      const s = x * nx + y * ny + z * nz - near;
      if (s > L) return 0;
      const rx = x - cx, ry = y - cy, rz = z - cz, along = rx * nx + ry * ny + rz * nz;
      const sx = rx - along * nx, sz = rz - along * nz, side = Math.sqrt(sx * sx + sz * sz);
      if (side >= w1 || y >= h1) return 0;
      const w = (1 - ease(w0, w1, side)) * (1 - ease(h0, h1, y));
      if (w < 0.005) return 0;
      const t = clamp(s * invL, 0, 1), u = 1 - t;
      const k = w * u * Math.sqrt(Math.sqrt(u)), r = wave(x, y, z), push = D * k * (0.86 + 0.18 * r + tilt * clamp(rx - rz, -1, 1));
      // Sheets behind the hit fold like a concertina, out and up.
      const fold = w * 4 * t * u * D * (0.1 + 0.17 * Math.sin(s * 9 + r * 1.1));
      const ox = (x / 1.1) * anx, oy = clamp((y - 0.35) / 0.7, -0.5, 1) * any, oz = (z / 2.6) * anz;
      d[i] = bend(d[i], nx * push + ox * fold, GIVE[0]);
      d[i + 1] = bend(d[i + 1], ny * push + oy * fold * 1.25 - (y < 0.2 ? push * 0.12 : 0), GIVE[1]);
      d[i + 2] = bend(d[i + 2], nz * push + oz * fold, GIVE[2]);
      return k;
    };
    const hurtAdd = Math.min(0.75, D * 1.7);
    const tore: { s: Skin; b: Bit }[] = [];
    for (const s of this.skins) {
      if (s.gone) continue;
      const p = s.rest, nb = s.bits.length;
      let most: Float32Array | null = null;
      if (nb) {
        if (_most.length < nb) _most = new Float32Array(nb);
        most = _most.subarray(0, nb);
        most.fill(0);
      }
      for (let i = 0, v = 0; i < p.length; i += 3, v++) {
        const k = work(p[i], p[i + 1], p[i + 2], s.give, i);
        if (!k) continue;
        s.moved = true;
        s.hurt[v] = Math.min(1, s.hurt[v] + hurtAdd * Math.min(1, k * 1.3) * (1 - 0.6 * s.hurt[v]));
        if (most) {
          const bi = s.bit![v];
          if (k > most[bi]) most[bi] = k;
        }
      }
      if (most) {
        for (let i = 0; i < nb; i++) {
          const q = s.bits[i], mk = most[i];
          if (q.gone || !mk) continue;
          q.strain += mk * D;
          if (!q.free) continue;
          if (q.strain > q.tough) tore.push({ s, b: q });
          else if (q.strain > q.tough * 0.5 && !q.hang) this.sag(s, q, c);
        }
      }
    }
    const spotScale = Math.min(1, D * 2.6);
    for (const q of this.spots) {
      _spot[0] = q.off.x;
      _spot[1] = q.off.y;
      _spot[2] = q.off.z;
      q.hurt = Math.min(1, q.hurt + work(q.rest.x, q.rest.y, q.rest.z, _spot, 0) * spotScale);
      q.off.set(_spot[0], _spot[1], _spot[2]);
    }
    // The most strained few go; the rest are left for next time.
    tore.sort((x, y) => y.b.strain / y.b.tough - x.b.strain / x.b.tough);
    const own = vel.clone();
    for (const q of tore.slice(0, 1 + Math.round(b.speed / 5))) this.tearing.push({ s: q.s, b: q.b, blow: b, vel: own });
    this.dirty = true;
  }

  /** One end lets go and the piece droops from the other. */
  private sag(s: Skin, b: Bit, c: number[]) {
    const z = b.size.z > b.size.x;
    if (Math.max(b.size.x, b.size.z) < 0.5 || b.size.y > 0.7) return;
    const far = z ? (c[2] > b.mid.z ? b.box.min.z : b.box.max.z) : c[0] > b.mid.x ? b.box.min.x : b.box.max.x;
    const pivot = z ? new THREE.Vector3(b.mid.x, b.mid.y, far) : new THREE.Vector3(far, b.mid.y, b.mid.z);
    const axis = z ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
    // Turn so the loose end goes down, and stop short of the road.
    const reach = z ? b.size.z : b.size.x, loose = z ? b.mid.z - far : b.mid.x - far;
    const angle = Math.asin(clamp(Math.min(0.2, 0.09 + reach * 0.05), 0, 0.3)) * (z ? Math.sign(loose) : -Math.sign(loose));
    const h: Hang = { tip: pivot.clone().addScaledVector(z ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0), Math.sign(loose) * reach), pivot, axis, angle, q: new THREE.Quaternion().setFromAxisAngle(axis, angle) };
    for (const q of this.on(s, b)) q.hang ??= h;
  }

  /** A piece and everything mounted on it. */
  private on(s: Skin, b: Bit) {
    const box = b.box.clone().expandByScalar(0.13);
    return s.bits.filter((q) => q === b || (!q.gone && !q.free && box.containsPoint(q.mid)));
  }

  private tear(s: Skin, b: Bit, blow: Blow, vel: THREE.Vector3) {
    const all = this.on(s, b), mine = Uint8Array.from(s.bits, (q) => +all.includes(q));
    const g = s.mesh.geometry, x = g.index!.array, keep: number[] = [], to = new Map<number, number>();
    for (let i = 0; i < x.length; i += 3) if (mine[s.bit![x[i]]]) for (let j = 0; j < 3; j++) {
      if (!to.has(x[i + j])) to.set(x[i + j], to.size);
      keep.push(to.get(x[i + j])!);
    }
    const f = new THREE.BufferGeometry();
    for (const [k, a] of Object.entries(g.attributes)) {
      const z = a.itemSize, d = new Float32Array(to.size * z);
      for (const [from, i] of to) for (let j = 0; j < z; j++) d[i * z + j] = (a.array as Float32Array)[from * z + j];
      f.setAttribute(k, new THREE.BufferAttribute(d, z));
    }
    f.setIndex(keep);
    f.computeBoundingBox();
    const mid = f.boundingBox!.getCenter(new THREE.Vector3()), half = f.boundingBox!.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    const m = new THREE.Mesh(f, s.mesh.material);
    m.position.copy(mid).negate();
    m.castShadow = m.receiveShadow = true;
    const o = new THREE.Group().add(m);
    o.position.copy(mid).applyMatrix4(this.body.matrixWorld);
    this.body.getWorldQuaternion(o.quaternion);
    this.scene.add(o);
    // Thrown back off the wall and out to its own side, carrying some of the truck's speed.
    const v = _a.copy(mid).setY(0).normalize().multiplyScalar(1.5 + blow.speed * 0.12).addScaledVector(blow.n, blow.speed * 0.1).transformDirection(this.body.matrixWorld).multiplyScalar(1.6 + blow.speed * 0.14);
    v.addScaledVector(vel, 0.45);
    v.y = 1.6 + Math.random() * 1.8 + blow.speed * 0.06;
    const small = Math.min(half.x, half.y, half.z);
    this.scraps.push({
      g: o, mesh: m, shadow: true, half, thin: new THREE.Vector3(+(half.x === small), +(half.y === small), +(half.z === small)), v: v.clone(),
      w: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(4 + blow.speed * 0.3), still: 0,
    });
    if (this.scraps.length > 26) this.drop(this.scraps.shift()!);
    for (const q of all) q.gone = true;
    // What is left behind shrinks to nothing.
    const at = g.getAttribute('position') as THREE.BufferAttribute;
    for (const from of to.keys()) s.bits[s.bit![from]].mid.toArray(at.array, from * 3);
    at.needsUpdate = true;
    // What was bolted to it and already strained goes too, rather than standing there on its own.
    for (const q of s.bits) if (q.free && !q.gone && q.strain > q.tough * 0.4 && q.box.intersectsBox(b.box) && this.scraps.length < 24 && q.size.lengthSq() < b.size.lengthSq()) this.tear(s, q, blow, vel);
    // Lettering goes with the plate it was painted on.
    const box = b.box.clone().expandByScalar(0.07);
    for (const d of this.skins) if (d.decal && !d.gone && box.containsPoint(_b.fromArray(d.rest).add(_c.fromArray(d.rest, d.rest.length - 3)).multiplyScalar(0.5))) d.mesh.visible = !(d.gone = true);
    this.onTear(o.position, half.length() * 2);
  }

  private drop(s: Scrap) {
    this.scene.remove(s.g);
    s.mesh.geometry.dispose();
  }

  /** Writes the bent shape. */
  private build() {
    for (const s of this.skins) {
      if (!s.moved) continue;
      s.moved = false;
      const { rest, give, bit, bits } = s;
      const g = s.mesh.geometry, at = g.getAttribute('position') as THREE.BufferAttribute, p = at.array as Float32Array;
      for (let i = 0, v = 0; i < p.length; i += 3, v++) {
        const b = bit ? bits[bit[v]] : null;
        if (b?.gone) {
          p[i] = b.mid.x;
          p[i + 1] = b.mid.y;
          p[i + 2] = b.mid.z;
          continue;
        }
        const px = rest[i] + give[i], py = rest[i + 1] + give[i + 1], pz = rest[i + 2] + give[i + 2];
        if (b?.hang) {
          const piv = b.hang.pivot;
          _a.set(px - piv.x, py - piv.y, pz - piv.z).applyQuaternion(b.hang.q);
          p[i] = _a.x + piv.x;
          p[i + 1] = _a.y + piv.y;
          p[i + 2] = _a.z + piv.z;
        } else {
          p[i] = px;
          p[i + 1] = py;
          p[i + 2] = pz;
        }
      }
      at.needsUpdate = true;
      const h = g.getAttribute('aHurt') as THREE.BufferAttribute;
      (h.array as Float32Array).set(s.hurt);
      h.needsUpdate = true;
      if (!s.flat) continue;
      reshade(p, g.index!.array, s.norm, s.flat, g.getAttribute('normal') as THREE.BufferAttribute);
    }
    for (const q of this.spots) q.o?.position.copy(q.rest).add(q.off);
    this.dirty = false;
  }

  /** The lowest loose end hanging off the truck, in its own space: what scrapes along the road. */
  get trailing(): THREE.Vector3 | null {
    let low: THREE.Vector3 | null = null;
    for (const s of this.skins) for (const b of s.bits) if (b.hang && !b.gone && b.free && b.mid.y < 0.35 && (!low || b.hang.tip.y < low.y)) low = b.hang.tip;
    return low;
  }

  repair() {
    for (const s of this.scraps) this.drop(s);
    this.scraps = [];
    this.tearing = [];
    for (const s of this.skins) {
      s.give.fill(0);
      s.hurt.fill(0);
      if (s.gone) s.mesh.visible = true;
      s.gone = false;
      s.moved = true;
      for (const b of s.bits) {
        b.gone = false;
        b.hang = null;
        b.strain = 0;
      }
    }
    for (const q of this.spots) {
      q.off.set(0, 0, 0);
      q.hurt = 0;
    }
    this.build();
  }

  /** Loose pieces tumble, slide, settle flat, and go for a ride if the tornado comes by. */
  update(dt: number, ground: (x: number, z: number) => number) {
    // Bending takes this frame; pieces come away over the next few, so a big crash never stalls the picture.
    if (this.dirty) this.build();
    else for (let n = 0; n < 2 && this.tearing.length; ) {
      const q = this.tearing.shift()!;
      if (q.b.gone) continue;
      this.tear(q.s, q.b, q.blow, q.vel);
      n++;
    }
    const eye = this.body.parent?.position;
    for (const s of this.scraps) {
      const p = s.g.position;
      if (eye) {
        const dx = p.x - eye.x, dz = p.z - eye.z, dSq = dx * dx + dz * dz;
        const vis = dSq < 340 * 340;
        if (s.g.visible !== vis) s.g.visible = vis;
        const sh = dSq < 75 * 75;
        if (s.shadow !== sh) s.mesh.castShadow = s.shadow = sh;
      }
      const y0 = ground(p.x, p.z);
      windAt(p.x, p.y + 0.3, p.z, _c).sub(s.v);
      const pull = _c.length();
      if (s.still > 1 && pull < 32) continue;
      s.v.addScaledVector(_c, Math.min(0.4, pull * 0.006 * dt));
      s.v.y -= 9.81 * dt;
      p.addScaledVector(s.v, dt);
      const w = s.w.length();
      if (w > 1e-4) s.g.quaternion.premultiply(_q.setFromAxisAngle(_b.copy(s.w).divideScalar(w), w * dt)).normalize();
      // How tall it stands in the way it is lying now.
      const q = s.g.quaternion;
      const tall = s.half.x * Math.abs(_a.set(1, 0, 0).applyQuaternion(q).y) + s.half.y * Math.abs(_a.set(0, 1, 0).applyQuaternion(q).y) + s.half.z * Math.abs(_a.set(0, 0, 1).applyQuaternion(q).y);
      if (p.y < y0 + tall) {
        p.y = y0 + tall;
        if (s.v.y < 0) s.v.y *= -0.24;
        const rub = Math.exp(-3.2 * dt);
        s.v.x *= rub;
        s.v.z *= rub;
        s.w.multiplyScalar(Math.exp(-4 * dt));
        // Falls over onto its flat side.
        _a.copy(s.thin).applyQuaternion(s.g.quaternion);
        if (_a.y < 0) _a.negate();
        s.w.addScaledVector(_b.crossVectors(_a, UP), 16 * dt);
        s.still = s.v.lengthSq() < 0.2 && s.w.lengthSq() < 0.1 ? s.still + dt : 0;
      } else s.still = 0;
    }
  }
}

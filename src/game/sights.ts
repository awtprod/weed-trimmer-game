import * as THREE from 'three';
import { clamp, hypot, smooth } from '../core/math';
import { neverThin } from '../render/fine';
import { Mesher } from '../vehicle/mesher';
import { windAt } from '../world/debris';
import type { Game } from './game';

const _q = new THREE.Quaternion(), _w = new THREE.Vector3(), _n = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);

/** A backyard trampoline, lying flat: hoop, blue pad, black mat and four legs, one of which has had enough. */
function trampoline() {
  const m = new Mesher();
  m.torus(0, 0, 0, 2, 0.034, '#aab0ae', [Math.PI / 2, 0, 0]).cyl(0, 0.005, 0, 1.66, 0.014, '#15171a', [0, 0, 0], 1.66, 40);
  m.lathe([[1.62, 0.028], [2.05, 0.028], [2.07, 0], [2.05, -0.028], [1.62, -0.028], [1.62, 0.028]], '#1f5fae', new THREE.Matrix4(), 40);
  for (let i = 0; i < 4; i++) {
    const a = i * (Math.PI / 2) + 0.4, k = i === 2 ? 0.45 : 0, at = (b: number, y: number, r = 2): [number, number, number] => [Math.cos(a + b) * r, y, Math.sin(a + b) * r];
    m.tube([at(-0.3, -0.03), at(-0.3, -0.8 + k, 2 - k), at(-0.24, -0.86 + k, 2 - k), at(0.24, -0.86 + k * 0.3, 2 - k), at(0.3, -0.8 + k * 0.3, 2), at(0.3, -0.03)], 0.026, '#8f9694', 6, 0.05);
  }
  return m.build();
}
/** Earl's hat: a brim rolled up at the sides, a crown with a crease down the middle, and a dark band. */
function hat() {
  const N = 40, felt = new THREE.Color('#a9824e'), band = new THREE.Color('#33210f'), p: number[] = [], c: number[] = [], at: number[] = [];
  const rings: [r: number, y: number, dark: boolean][] = [[0.215, 0, false], [0.185, 0, false], [0.15, 0, false], [0.112, 0.002, false], [0.104, 0.012, true], [0.102, 0.04, true], [0.1, 0.042, false], [0.094, 0.085, false], [0.083, 0.12, false], [0.055, 0.128, false], [0.028, 0.122, false], [0.001, 0.12, false]];
  rings.forEach(([r, y, dark], j) => {
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2, s = Math.sin(a), k = Math.max(0, (r - 0.112) / 0.103) ** 1.5, top = j > 6 ? 1 : 0;
      const x = r * s * 0.9 * (1 - 0.22 * k * Math.abs(s)) * (1 - 0.14 * top * Math.max(0, Math.cos(a))), z = r * Math.cos(a) * 1.18;
      p.push(x, y + 0.085 * k * Math.abs(s) ** 1.7 - 0.02 * k * Math.cos(a) ** 2 - (j > 7 ? 0.034 * Math.exp(-((x / 0.026) ** 2)) : 0), z);
      const q = dark ? band : felt;
      c.push(q.r, q.g, q.b);
      if (i < N && j < rings.length - 1) { const o = j * (N + 1) + i, u = o + N + 1; at.push(o, o + 1, u, u, o + 1, u + 1); }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  g.setIndex(at);
  g.computeVertexNormals();
  return g;
}

/** Where the trampoline comes in and goes out, metres from where it passes the truck, and how big it is. */
const FROM = -40, TO = 56, R = 2.06;
interface Thing { o: THREE.Mesh; mid: THREE.Vector3; half: THREE.Vector3 }

/** Two things that somebody goes on about when they come by, so they had better come by: a trampoline doing cartwheels, and Earl's hat. */
export class Sights {
  readonly tramp: Thing;
  readonly hat: Thing;
  /**
   * The trampoline on its way: where it passes, the way it goes and how fast, how high and how far each hop is and where one of them comes down, how it stands, which way
   * round it turns, and how far along it is.
   */
  private roll: { s: number; x: number; z: number; dx: number; dz: number; v: number; high: number; long: number; down: number; stand: THREE.Quaternion; way: number } | null = null;
  private float: { t: number; yaw: number; way: number } | null = null;

  constructor(private g: Game) {
    const mk = (geo: THREE.BufferGeometry, m: THREE.MeshStandardMaterial, mid: [number, number, number], half: [number, number, number]): Thing => {
      const o = new THREE.Mesh(geo, m);
      o.visible = false;
      o.castShadow = o.receiveShadow = true;
      g.world.scene.add(o);
      return { o, mid: new THREE.Vector3(...mid), half: new THREE.Vector3(...half) };
    };
    this.tramp = mk(trampoline(), neverThin(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15 })), [0, -0.42, 0], [2.12, 0.5, 2.12]);
    this.hat = mk(hat(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }), [0, 0.06, 0], [0.25, 0.12, 0.3]);
  }
  stop() {
    this.roll = this.float = null;
    this.tramp.o.visible = this.hat.o.visible = false;
  }

  /** Sends the trampoline across the view on the near side of the storm, the way the wind blows there. Says no if there is no room for it. */
  bounce(): boolean {
    const g = this.g, w = g.world, tr = g.truck, look = Math.atan2(g.tornado.x - tr.p.x, g.tornado.z - tr.p.z), sn = Math.sin(look), cs = Math.cos(look);
    if (this.roll) return false;
    windAt(tr.p.x + sn * 20, tr.p.y + 3, tr.p.z + cs * 20, _w);
    const side = Math.sign(_w.x * cs - _w.z * sn) || 1, v = clamp(hypot(_w.x, _w.z) * 0.7, 15, 23), high = 2.5 + Math.random() * 0.8, long = v * 2 * Math.sqrt((2 * high) / 9.8);
    for (const far of [20, 25, 16, 31, 38]) for (const slant of [0.18, 0, 0.36, -0.2]) {
      // It passes just after the truck has been there.
      const x = tr.p.x + tr.v.x * (-FROM / v) + sn * far, z = tr.p.z + tr.v.z * (-FROM / v) + cs * far, a = look + (Math.PI / 2 - slant) * side, dx = Math.sin(a), dz = Math.cos(a);
      // It comes down on the road, so that it is well up over the fences beside it.
      const n = w.land.roads.nearest(x, z, 50), q = n && w.land.roads.at(n.road, n.s), k = q ? dx * -q.tz + dz * q.tx : 0, down = q && Math.abs(k) > 0.4 ? ((q.x - x) * -q.tz + (q.z - z) * q.tx) / k : 0;
      const rim = (s: number) => { const h = (((s - down) / long) % 1 + 1) % 1; return high * 4 * h * (1 - h); };
      let free = true;
      const block = (bx: number, bz: number, wide: number, top: number) => {
        const s = (bx - x) * dx + (bz - z) * dz;
        if (s > FROM - 2 && s < TO + 2 && Math.abs((bx - x) * dz - (bz - z) * dx) < wide + 0.7 && top > Math.min(rim(s - 1), rim(s), rim(s + 1)) - 0.1) free = false;
      };
      w.colliders.query(x, z, TO + 6, (c) => { if (c.on) block(c.x, c.z, Math.max(c.hx, c.hz), c.y1 - w.land.terrain(c.x, c.z)); });
      w.treesNear(x, z, TO + 6, (t) => { if (t.alive) block(t.x, t.z, 3.2, 99); });
      for (const c of g.traffic.cars) if (c.on && c.v.length() < 3) block(c.p.x, c.p.z, 2.6, 99);
      if (!free) continue;
      // On its rim, with the mat towards you. The top of the rim goes the way the whole thing goes.
      _n.set(-sn, 0.12, -cs).normalize();
      this.roll = { s: FROM, x, z, dx, dz, v, high, long, down, stand: new THREE.Quaternion().setFromUnitVectors(UP, _n), way: Math.sign(_n.x * dz - _n.z * dx) };
      return true;
    }
    return false;
  }
  /** Sends the hat past, close by. */
  blow() {
    const d = this.g.cam.getWorldDirection(_w), look = Math.atan2(d.x, d.z);
    windAt(this.g.cam.position.x, this.g.cam.position.y, this.g.cam.position.z, _w);
    this.float = { t: 0, yaw: look, way: Math.sign(_w.x * Math.cos(look) - _w.z * Math.sin(look)) || 1 };
  }

  update(dt: number) {
    const g = this.g, r = this.roll, f = this.float;
    if (r) {
      r.s += r.v * dt;
      const x = r.x + r.dx * r.s, z = r.z + r.dz * r.s, h = (((r.s - r.down) / r.long) % 1 + 1) % 1, o = this.tramp.o;
      if ((o.visible = r.s < TO || (r.s < 120 && g.truth.sees(x, z, 0, 8, 3)))) {
        o.position.set(x, g.world.land.ground(x, z) + R + r.high * 4 * h * (1 - h), z);
        // Leaning a little this way and that.
        o.quaternion.setFromAxisAngle(_w.set(r.dx, 0, r.dz), Math.sin(r.s * 0.13) * 0.16).multiply(r.stand).multiply(_q.setFromAxisAngle(UP, (r.way * r.s) / R));
      } else this.roll = null;
    }
    if (f) {
      f.t += dt;
      const o = this.hat.o, T = 3.8, k = f.t / T, c = g.cam.position;
      if ((o.visible = k < 1)) {
        // Hangs in the wind beside the truck for a moment, then off it goes.
        const far = 6.5 + 16 * smooth(0.62, 1, k), x = (-4.6 + 8.2 * k + 0.5 * Math.sin(f.t * 3.1)) * f.way * (far / 6.5), y = 0.7 + 0.35 * Math.sin(f.t * 4.3) + 5 * smooth(0.6, 1, k), sn = Math.sin(f.yaw), cs = Math.cos(f.yaw);
        o.position.set(c.x + sn * far + cs * x, c.y + y, c.z + cs * far - sn * x);
        o.position.y = Math.max(o.position.y, g.world.land.ground(o.position.x, o.position.z) + 0.4);
        o.quaternion.setFromEuler(new THREE.Euler(0.5 + Math.sin(f.t * 3.7) * 0.7, f.t * 5.2, Math.sin(f.t * 2.9) * 0.6));
        o.scale.setScalar(1.5);
      } else this.float = null;
    }
  }
  /** Whether the trampoline is in the picture, near enough to know it for one, and will still be by the time he gets to that word. */
  get there() {
    const r = this.roll, o = this.tramp.o.position, v = this.g.truck.v;
    return !!r && [0, 1].every((s) => {
      const x = o.x + (r.dx * r.v - v.x) * s, z = o.z + (r.dz * r.v - v.z) * s; // where it will be as seen from the truck, which moves on, too
      return hypot(x - this.g.cam.position.x, z - this.g.cam.position.z) < 60 && this.g.truth.sees(x, z, 0, 5, 1);
    });
  }
}

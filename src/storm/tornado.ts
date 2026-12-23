import { clamp, damp, lerp, TAU } from '../core/math';
import type { Road } from '../world/roads';
import type { World } from '../world/world';
import { U } from './shared';

/** A funnel's look and size. */
export interface Shape { name: string; r0: number; r1: number; h: number; rope: number; debris: number; dh: number; power: number; ground: number; sub: number; spin: number }
export const SHAPES = {
  rope: { name: 'Rope', r0: 9, r1: 40, h: 290, rope: 46, debris: 34, dh: 46, power: 1.7, ground: 1, sub: 0, spin: 3.4 },
  cone: { name: 'Cone', r0: 20, r1: 122, h: 290, rope: 16, debris: 58, dh: 54, power: 1.75, ground: 1, sub: 0, spin: 2.5 },
  stovepipe: { name: 'Stovepipe', r0: 32, r1: 82, h: 290, rope: 14, debris: 78, dh: 62, power: 2.4, ground: 1, sub: 0, spin: 2.1 },
  drill: { name: 'Drillbit', r0: 14, r1: 68, h: 290, rope: 20, debris: 50, dh: 56, power: 1.5, ground: 1, sub: 0, spin: 3.8 },
  multi: { name: 'Multi-vortex', r0: 62, r1: 185, h: 280, rope: 8, debris: 125, dh: 78, power: 1.8, ground: 0.8, sub: 1, spin: 1.5 },
  trunk: { name: 'Elephant trunk', r0: 15, r1: 78, h: 290, rope: 36, debris: 48, dh: 52, power: 2.1, ground: 1, sub: 0, spin: 3 },
  aloft: { name: 'Funnel cloud', r0: 21, r1: 112, h: 288, rope: 20, debris: 62, dh: 58, power: 1.7, ground: 0.5, sub: 0, spin: 2.7 },
  bowl: { name: 'Big cone', r0: 44, r1: 205, h: 284, rope: 12, debris: 105, dh: 74, power: 1.35, ground: 1, sub: 0.2, spin: 1.8 },
  wedge: { name: 'Wedge', r0: 118, r1: 270, h: 275, rope: 6, debris: 195, dh: 92, power: 1.7, ground: 1, sub: 0.5, spin: 1.05 },
} satisfies Record<string, Shape>;
export type ShapeId = keyof typeof SHAPES;

/** What a storm turns into next, and for how long. It works through `arc` in order, then starts over. */
export interface Life { arc: ShapeId[]; /** Mean seconds in each shape. */ hold: number; /** Chance that a change also drops a second funnel. */ twins: number }

export interface Chase {
  road: Road;
  /** Direction of travel along the road. */
  dir: 1 | -1;
  /** Preferred gap to the truck, metres from the edge of the core. */
  gap: number;
  /** Speed limits, m/s. */
  min: number;
  max: number;
  /** Seconds between lunges; 0 for none. */
  lunge: number;
  /** Sideways wander off the centre line, metres. */
  sway?: number;
}

/** Owns the storm's position and shape. Chases along the road, wanders in the open, or holds still. */
export class Tornado {
  shape: Shape = { ...SHAPES.cone };
  private target: Shape = { ...SHAPES.cone };
  x = 0;
  z = 0;
  speed = 0;
  /** 0 aloft, 1 fully on the ground. */
  strength = 0;
  want = 0;
  chase: Chase | null = null;
  s = 0;
  private lat = 0;
  private t = 0;
  private lungeT = 12;
  lunging = 0;
  heading = 0;
  wander = false;
  /** Fixed destination, for storms that pass over a spot. */
  aim: { x: number; z: number; v: number } | null = null;
  onLunge: () => void = () => {};
  onShape: (id: ShapeId) => void = () => {};
  onTwin: () => void = () => {};
  /** The shape it is, or is turning into. */
  id: ShapeId = 'cone';
  private life: Life | null = null;
  private lifeI = 0;
  private lifeT = 0;
  private twin = { t: 0, k: 0, a: 0, r: 12 };
  private dip = 0;
  private glow = { t: 2, n: 0, k: 0 };
  /** Seconds between flickers inside the cloud, on average. */
  flicker = 2.4;
  /** Where the truck is, and the smoothed direction from it to the storm. */
  seen = { x: 0, z: 1 };
  private away = { x: 0, z: -1 };

  constructor(private world: World) {}

  place(x: number, z: number, shape: ShapeId, strength: number) {
    this.x = x;
    this.z = z;
    this.shape = { ...SHAPES[shape] };
    this.target = { ...SHAPES[shape] };
    this.strength = this.want = strength;
    this.chase = null;
    this.aim = null;
    this.wander = false;
    this.speed = 0;
    this.lungeT = 14;
    this.lunging = 0;
    this.lat = 0;
    this.id = shape;
    this.life = null;
    this.twin.t = this.twin.k = this.dip = 0;
    this.write(0);
  }
  morph(shape: ShapeId) {
    this.target = { ...SHAPES[shape] };
    this.id = shape;
  }
  /** Touches down again `gap` metres short of a truck at `s`, as something small that grows. */
  redrop(s: number, dir: 1 | -1, gap: number) {
    this.shape = { ...SHAPES.rope };
    this.morph('cone');
    this.want = 1;
    this.lungeT = Math.max(this.lungeT, 10);
    if (!this.chase) return;
    this.s = s - dir * (gap + this.core);
    const a = this.world.land.roads.at(this.chase.road, this.s);
    this.x = a.x;
    this.z = a.z;
  }
  /** Lets it change shape by itself, `first` seconds from now. */
  live(life: Life | null, first = 0) {
    this.life = life;
    this.lifeI = 0;
    this.lifeT = first || (life?.hold ?? 0);
  }
  /** Drops a second funnel beside this one. It swings around the far side and never comes nearer the truck. */
  split(secs = 17) {
    this.twin.t = secs;
    this.twin.a = (Math.random() < 0.5 ? -1 : 1) * 1.25;
    this.twin.r = clamp(this.shape.r0 * 0.4, 8, 17) * (0.85 + Math.random() * 0.4);
    this.onTwin();
  }
  private age(dt: number) {
    const L = this.life;
    if (!L || this.want < 0.5) return;
    this.lifeT -= dt;
    if (this.lifeT > 0) return;
    this.lifeT = L.hold * (0.8 + Math.random() * 0.45);
    const id = L.arc[this.lifeI++ % L.arc.length];
    if (id !== this.id) {
      this.morph(id);
      this.onShape(id);
    } else this.dip = 5;
    if (this.twin.t <= 0 && Math.random() < L.twins) this.split();
  }
  /** Radius inside which the truck is lifted. */
  get core() {
    return this.shape.r0 * 1.15 + 7;
  }

  follow(c: Chase, s: number) {
    this.chase = c;
    this.s = s;
  }

  /** Remaining distance from the core edge to a point. */
  gapTo(x: number, z: number) {
    return Math.hypot(x - this.x, z - this.z) - this.core;
  }

  /** Off the road and coming straight for the truck. */
  hunting = false;

  /** `s` is the truck's place on the chased road, or null when it has left it. */
  update(dt: number, truck: { x: number; z: number; v: number; s?: number | null }) {
    this.t += dt;
    this.seen.x = truck.x;
    this.seen.z = truck.z;
    this.strength = damp(this.strength, this.want, 0.7, dt);
    this.age(dt);
    const was = this.core;
    const k = 1 - Math.exp(-0.3 * dt);
    for (const f of ['r0', 'r1', 'h', 'rope', 'debris', 'dh', 'power', 'ground', 'sub', 'spin'] as const) this.shape[f] = lerp(this.shape[f], this.target[f], k);
    // It grows away from the truck, not over it: the near edge stays where it was.
    const grew = this.core - was;
    if (this.chase && this.strength > 0.3) {
      this.x += this.away.x * grew;
      this.z += this.away.z * grew;
      if (!this.hunting) this.s -= grew * this.chase.dir;
    }
    const px = this.x;
    const pz = this.z;
    if (this.chase) {
      const c = this.chase;
      const gap = this.gapTo(truck.x, truck.z);
      if (c.lunge) {
        this.lungeT -= dt;
        if (this.lungeT < 0) {
          this.lunging = 6;
          this.lungeT = c.lunge * (0.75 + Math.random() * 0.5);
          this.onLunge();
        }
      }
      this.lunging = Math.max(0, this.lunging - dt);
      const g = this.lunging > 0 ? c.gap * 0.32 : c.gap;
      // It keeps up with a clean run, sprints in a lunge, and only closes for good on mistakes.
      const cap = this.lunging > 0 ? Math.max(c.max, truck.v + 9) : c.max + clamp((gap - g) * 0.16, 0, 9);
      // It has a pace of its own, so speeding up opens the gap and slowing down closes it.
      const v = clamp(lerp(c.max * 0.8, truck.v, this.lunging > 0 ? 0.8 : 0.35) + (gap - g) * 0.14, c.min, cap);
      let ahead = truck.s == null ? -1 : (truck.s - this.s) * c.dir;
      if (c.road.closed && truck.s != null) ahead = ((((ahead + c.road.length / 2) % c.road.length) + c.road.length) % c.road.length) - c.road.length / 2;
      // Leaving the road or slipping past it does not get you out of this.
      if (ahead < 0) {
        this.hunting = true;
        this.speed = damp(this.speed, Math.max(v, Math.min(c.max, 13)), 1.3, dt);
        const dx = truck.x - this.x;
        const dz = truck.z - this.z;
        const d = Math.hypot(dx, dz) || 1;
        this.x += (dx / d) * Math.min(d, this.speed * dt);
        this.z += (dz / d) * Math.min(d, this.speed * dt);
        this.write(dt, (this.x - px) / Math.max(dt, 1e-4), (this.z - pz) / Math.max(dt, 1e-4));
        const n = this.world.land.roads.nearest(this.x, this.z, 400, c.road);
        if (n) this.s = n.s;
        return;
      }
      this.hunting = false;
      this.speed = damp(this.speed, v, 1.3, dt);
      this.s += this.speed * c.dir * dt;
      this.lat = (Math.sin(this.t * 0.31) * 0.7 + Math.sin(this.t * 0.83 + 1) * 0.3) * (c.sway ?? 18);
      const a = this.world.land.roads.at(c.road, this.s);
      // Off the end of an open road it keeps coming in a straight line.
      const over = c.road.closed ? 0 : this.s < 0 ? this.s : Math.max(0, this.s - c.road.length);
      const tx = a.x - a.tz * this.lat + a.tx * over;
      const tz = a.z + a.tx * this.lat + a.tz * over;
      this.x = damp(this.x, tx, 2.2, dt);
      this.z = damp(this.z, tz, 2.2, dt);
    } else if (this.aim) {
      const dx = this.aim.x - this.x;
      const dz = this.aim.z - this.z;
      const d = Math.hypot(dx, dz);
      this.speed = damp(this.speed, d > 4 ? this.aim.v : 0, 1, dt);
      if (d > 0.5) {
        this.x += (dx / d) * this.speed * dt;
        this.z += (dz / d) * this.speed * dt;
      }
    } else if (this.wander) {
      const to = Math.atan2(truck.x - this.x, truck.z - this.z);
      const d = Math.hypot(truck.x - this.x, truck.z - this.z);
      const bias = d > 900 ? 1 : 0.35;
      const turn = Math.atan2(Math.sin(to - this.heading), Math.cos(to - this.heading));
      this.heading += (turn * bias * 0.3 + Math.sin(this.t * 0.21) * 0.22 + Math.sin(this.t * 0.07 + 2) * 0.2) * dt;
      this.speed = damp(this.speed, 9 + Math.sin(this.t * 0.13) * 4 + (d > 1100 ? 9 : 0), 0.5, dt);
      this.x += Math.sin(this.heading) * this.speed * dt;
      this.z += Math.cos(this.heading) * this.speed * dt;
    }
    this.write(dt, (this.x - px) / Math.max(dt, 1e-4), (this.z - pz) / Math.max(dt, 1e-4));
  }

  private write(dt: number, vx = 0, vz = 0) {
    const s = this.shape;
    const y = this.world.land.terrain(this.x, this.z);
    U.uTPos.value.set(this.x, y, this.z);
    const go = Math.min(1, 30 / (Math.hypot(vx, vz) + 0.01));
    U.uTMove.value.set(damp(U.uTMove.value.x, vx * go, 1.5, dt), damp(U.uTMove.value.y, vz * go, 1.5, dt));
    // Close to the truck the funnel leans back under its parent storm, so the wall cloud and base stand in view behind it instead of straight overhead.
    const eye = U.uEye.value;
    const dx = this.x - this.seen.x, dz = this.z - this.seen.z, d = Math.hypot(dx, dz);
    if (d > 20) {
      const q = dt ? 1 - Math.exp(-0.55 * dt) : 1;
      this.away.x = lerp(this.away.x, dx / d, q);
      this.away.z = lerp(this.away.z, dz / d, q);
    }
    const al = Math.hypot(this.away.x, this.away.z) || 1, ax = this.away.x / al, az = this.away.z / al;
    const wall = clamp(s.r1 * 1.05 + 110, 190, 440);
    const h = s.h + eye * 260;
    // Never quite the same from one moment to the next: it swells, tightens, and lifts its foot now and then.
    const t = this.t, calm = 1 - eye;
    this.dip = Math.max(0, this.dip - dt);
    const lift = (this.dip > 0 ? Math.sin((this.dip / 5) * Math.PI) * 0.5 : 0) + 0.1 * Math.max(0, Math.sin(t * 0.23 + 1) - 0.4);
    const w0 = 1 + calm * (0.1 * Math.sin(t * 0.61) + 0.06 * Math.sin(t * 1.43 + 2)), w1 = 1 + calm * (0.1 * Math.sin(t * 0.37 + 1) + 0.05 * Math.sin(t * 0.93));
    U.uTR.value.set(s.r0 * w0, s.r1 * w1, h, this.strength);
    U.uCell.value.set(wall * (1 + 0.07 * Math.sin(t * 0.19)), h + 165 + 16 * Math.sin(t * 0.11 + 2), 780 + wall, 620 + 130 * Math.sin(t * 0.15));
    const lean = Math.max(60, (wall + 620 - d) * 0.6) * clamp((d - 15) / 90, 0, 1) * (1 - eye);
    const tx = ax * lean + clamp(-vx * 1.5, -50, 50) + Math.sin(this.t * 0.31) * 46 + Math.sin(this.t * 0.77) * 14;
    const tz = az * lean + clamp(-vz * 1.5, -50, 50) + Math.cos(this.t * 0.27) * 46 + Math.cos(this.t * 0.69) * 14;
    U.uTTop.value.x = dt ? damp(U.uTTop.value.x, tx, 0.7, dt) : tx;
    U.uTTop.value.y = dt ? damp(U.uTTop.value.y, tz, 0.7, dt) : tz;
    // Rain falls to the right of the storm as the truck sees it, leaving a bright slot behind the funnel.
    U.uRainDir.value.set(ax * 0.2 - az * 0.98, az * 0.2 + ax * 0.98).normalize();
    U.uTShape.value.set(s.rope * (1 + 0.25 * Math.sin(t * 0.43)), t * 0.8, s.debris * (0.6 + 0.4 * this.strength) * (1 + 0.14 * Math.sin(t * 0.83)), s.dh * (1 + 0.22 * Math.sin(t * 0.57 + 1)));
    U.uTRot.value.x += dt * s.spin;
    U.uTRot.value.y = s.power;
    U.uTRot.value.z = s.ground * this.strength * (1 - lift * calm);
    U.uTRot.value.w = s.sub * this.strength;
    // The second funnel hangs off the first and circles it, staying on the side away from the truck.
    const q = this.twin;
    q.t = Math.max(0, q.t - dt);
    q.k = damp(q.k, q.t > 0 ? this.strength * calm : 0, q.t > 0 ? 0.55 : 0.9, dt);
    q.a += dt * 0.16 * (q.a > 0 ? -1 : 1) * (Math.abs(q.a) > 0.25 ? 1 : 0.4);
    const off = s.r0 * 2.1 + 78 + 10 * Math.sin(t * 0.7), ca = Math.cos(q.a), sa = Math.sin(q.a);
    U.uTwin.value.set((ax * ca - az * sa) * off, (az * ca + ax * sa) * off, q.r, q.k < 0.02 ? 0 : q.k);
    // Lightning flickering inside the cloud, in bursts of two to five.
    const f = this.glow;
    f.t -= dt;
    if (f.t < 0) {
      if (f.n <= 0) {
        f.n = 2 + Math.floor(Math.random() * 4);
        const a = Math.random() * TAU, d2 = 200 + Math.random() * 700;
        U.uGlow.value.set(this.x + U.uTTop.value.x + Math.cos(a) * d2, 230 + Math.random() * 260, this.z + U.uTTop.value.y + Math.sin(a) * d2, 0);
      }
      f.k = 0.5 + Math.random() * 0.8;
      f.n--;
      f.t = f.n > 0 ? 0.05 + Math.random() * 0.16 : this.flicker * (0.4 + Math.random() * 1.3);
    }
    f.k *= Math.exp(-9 * dt);
    U.uGlow.value.w = f.k < 0.01 ? 0 : f.k;
  }
}

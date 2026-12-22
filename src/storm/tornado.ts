import { clamp, damp, lerp } from '../core/math';
import type { Road } from '../world/roads';
import type { World } from '../world/world';
import { U } from './shared';

/** A funnel's look and size. */
export interface Shape { name: string; r0: number; r1: number; h: number; rope: number; debris: number; dh: number; power: number; ground: number; sub: number; spin: number }
export const SHAPES = {
  rope: { name: 'Rope', r0: 9, r1: 34, h: 620, rope: 70, debris: 34, dh: 55, power: 1.3, ground: 1, sub: 0, spin: 3.4 },
  cone: { name: 'Cone', r0: 20, r1: 120, h: 620, rope: 22, debris: 62, dh: 75, power: 1.5, ground: 1, sub: 0, spin: 2.5 },
  stovepipe: { name: 'Stovepipe', r0: 32, r1: 78, h: 620, rope: 24, debris: 84, dh: 100, power: 1.9, ground: 1, sub: 0, spin: 2.1 },
  drill: { name: 'Drillbit', r0: 14, r1: 58, h: 620, rope: 34, debris: 58, dh: 90, power: 1.2, ground: 1, sub: 0, spin: 3.8 },
  multi: { name: 'Multi-vortex', r0: 62, r1: 175, h: 600, rope: 8, debris: 130, dh: 110, power: 1.5, ground: 0.75, sub: 1, spin: 1.5 },
  wedge: { name: 'Wedge', r0: 118, r1: 270, h: 560, rope: 6, debris: 205, dh: 130, power: 1.4, ground: 1, sub: 0.7, spin: 1.05 },
} satisfies Record<string, Shape>;
export type ShapeId = keyof typeof SHAPES;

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
    this.write(0);
  }
  morph(shape: ShapeId) {
    this.target = { ...SHAPES[shape] };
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
    this.strength = damp(this.strength, this.want, 0.7, dt);
    const k = 1 - Math.exp(-0.35 * dt);
    for (const f of ['r0', 'r1', 'h', 'rope', 'debris', 'dh', 'power', 'ground', 'sub', 'spin'] as const) this.shape[f] = lerp(this.shape[f], this.target[f], k);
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
      const v = clamp(truck.v + (gap - g) * 0.16, c.min, cap);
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
      const over = c.road.closed ? 0 : this.s < 0 ? -this.s : Math.max(0, this.s - c.road.length);
      const tx = a.x - a.tz * this.lat + a.tx * c.dir * over;
      const tz = a.z + a.tx * this.lat + a.tz * c.dir * over;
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
    U.uTR.value.set(s.r0, s.r1, s.h, this.strength);
    // The top trails behind the base while it moves, and sways a little on its own.
    const tx = clamp(-vx * 5, -170, 170) + Math.sin(this.t * 0.17) * 60 + 40;
    const tz = clamp(-vz * 5, -170, 170) + Math.cos(this.t * 0.13) * 60;
    U.uTTop.value.x = dt ? damp(U.uTTop.value.x, tx, 0.4, dt) : tx;
    U.uTTop.value.y = dt ? damp(U.uTTop.value.y, tz, 0.4, dt) : tz;
    U.uTShape.value.set(s.rope, this.t * 0.35, s.debris * (0.6 + 0.4 * this.strength), s.dh);
    U.uTRot.value.x += dt * s.spin;
    U.uTRot.value.y = s.power;
    U.uTRot.value.z = s.ground * this.strength;
    U.uTRot.value.w = s.sub * this.strength;
  }
}

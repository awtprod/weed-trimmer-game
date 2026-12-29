import { clamp, damp, hypot, lerp, TAU, wrapAngle } from '../core/math';
import type { Road } from '../world/roads';
import { Field } from '../world/land';
import type { World } from '../world/world';
import { build, FORM_KEYS, Form, FormId, FORMS } from './forms';
import { U } from './shared';

/**
 * A funnel's look and size. r0 is where the wind's core meets the ground; tip is how much narrower the cloud is than that, because most funnels
 * end in a point inside a wider ring of dust. ground below one leaves the lower part as dust alone.
 */
export interface Shape { name: string; r0: number; r1: number; h: number; tip: number; rope: number; debris: number; dh: number; power: number; ground: number; sub: number; spin: number }
export const SHAPES = {
  rope: { name: 'Rope', r0: 9, r1: 40, h: 290, tip: 0.62, rope: 50, debris: 32, dh: 34, power: 2.7, ground: 1, sub: 0, spin: 3.4 },
  needle: { name: 'Needle', r0: 9, r1: 58, h: 290, tip: 0.32, rope: 34, debris: 26, dh: 26, power: 1.8, ground: 0.95, sub: 0, spin: 3.6 },
  cone: { name: 'Cone', r0: 20, r1: 98, h: 290, tip: 0.55, rope: 17, debris: 60, dh: 50, power: 1.1, ground: 1, sub: 0, spin: 2.5 },
  stovepipe: { name: 'Stovepipe', r0: 32, r1: 60, h: 290, tip: 0.9, rope: 18, debris: 92, dh: 66, power: 2.6, ground: 1, sub: 0, spin: 2.1 },
  drill: { name: 'Drillbit', r0: 14, r1: 62, h: 290, tip: 0.36, rope: 22, debris: 46, dh: 44, power: 1.1, ground: 1, sub: 0, spin: 3.8 },
  landspout: { name: 'Landspout', r0: 17, r1: 58, h: 290, tip: 0.9, rope: 16, debris: 34, dh: 235, power: 1.5, ground: 0.42, sub: 0, spin: 2.8 },
  dusty: { name: 'Dust column', r0: 34, r1: 108, h: 288, tip: 0.8, rope: 10, debris: 92, dh: 165, power: 1.2, ground: 0.4, sub: 0, spin: 2 },
  multi: { name: 'Multi-vortex', r0: 62, r1: 150, h: 285, tip: 0.85, rope: 8, debris: 108, dh: 52, power: 1.3, ground: 0.42, sub: 1, spin: 1.5 },
  trunk: { name: 'Elephant trunk', r0: 15, r1: 66, h: 290, tip: 0.8, rope: 40, debris: 48, dh: 46, power: 2.1, ground: 1, sub: 0, spin: 3 },
  aloft: { name: 'Funnel cloud', r0: 21, r1: 88, h: 288, tip: 0.3, rope: 20, debris: 58, dh: 50, power: 1.15, ground: 0.62, sub: 0, spin: 2.7 },
  bowl: { name: 'Big cone', r0: 44, r1: 158, h: 284, tip: 0.8, rope: 12, debris: 112, dh: 70, power: 1.05, ground: 1, sub: 0, spin: 1.8 },
  wedge: { name: 'Wedge', r0: 118, r1: 268, h: 275, tip: 1, rope: 6, debris: 195, dh: 84, power: 1.05, ground: 1, sub: 0.5, spin: 1.05 },
} satisfies Record<string, Shape>;
export type ShapeId = keyof typeof SHAPES;
const SIZE: Partial<Record<FormId, number>> = { mothership: 0.74, hp: 1.12, lp: 0.92 };
const _on = { x: 0, z: 0 };

/**
 * What there is to throw up from each kind of ground: how it colours the dust, and how much and how high it goes. Bare earth gives a tall brown cloud, stubble a pale one full of straw,
 * grass and corn hold on to theirs, and gravel is light and does not go far.
 */
const SOIL: Record<Field, [r: number, g: number, b: number, much: number]> = {
  [Field.Pasture]: [0.84, 0.86, 0.90, 0.84], [Field.Wheat]: [1.10, 1.07, 1.0, 1.0], [Field.Corn]: [0.74, 0.78, 0.80, 0.88], [Field.Plowed]: [1.0, 0.95, 0.90, 1.28], [Field.Cut]: [1.16, 1.12, 1.04, 1.08], [Field.Yard]: [1.10, 1.14, 1.24, 0.86],
};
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
  private t = 0;
  private lungeT = 12;
  lunging = 0;
  heading = 0;
  wander = false;
  /** Fixed destination, for storms that pass over a spot. */
  aim: { x: number; z: number; v: number } | null = null;
  onLunge: () => void = () => {};
  /** It begins to turn into another shape, or its foot comes off the ground for a few seconds. */
  onShape: (id: ShapeId) => void = () => {};
  onLift: () => void = () => {};
  onTwin: () => void = () => {};
  /** The shape it is, or is turning into. */
  id: ShapeId = 'cone';
  /** The parent storm: what kind it is or is turning into, and its build right now. */
  kind: FormId = 'classic';
  form: Form = { ...FORMS.classic, stack: [...FORMS.classic.stack] };
  toward: Form = { ...FORMS.classic };
  private life: Life | null = null;
  private lifeI = 0;
  private lifeT = 0;
  private twin = { t: 0, k: 0, a: 0, r: 12 };
  private dip = 0;
  /** Suction vortices: angle, how far round it keeps pace, distance out and size as shares of the core, full strength, strength now, and seconds left. */
  private subs = Array.from({ length: 6 }, () => ({ a: 0, pace: 0.65, out: 0.85, size: 0.2, top: 1, k: 0, t: 0 }));
  /** How far each layer of it has come, 0..1: the wall cloud let down out of the base, dust going round on the ground, the funnel reaching down to meet it. */
  /** How much cloud is torn off its sides, 0..1. Slower machines do without. */
  rag = 1;
  readonly layers = { wall: 1, dust: 1, fun: 1 };
  /** The cloud is turning up there and something will come of it. */
  brewing = false;
  /** Seconds the funnel takes to come all the way down. */
  private slow = 9;
  /** How far gone a dying one is, 0..1. It is drawn out into a rope that writhes, its foot comes up off the ground, and the rest goes up into the cloud. */
  private gone = 0;
  /** How fast the storm drifts away from the truck between two of them, m/s. */
  private roam = 0;
  /** It does none of that but whips up into the cloud, to come down again somewhere else. */
  private sly = false;
  /** What it stands on right now, how much of that is loose, and its colour against the dust of the place. */
  private readonly soil = { r: 1, g: 1, b: 1, much: 1 };
  /** Peak wind right now, m/s. */
  peak = 60;
  private glow = { t: 2, n: 0, k: 0 };
  /** Seconds between flickers inside the cloud, on average. */
  flicker = 9;
  /** How big it is against its usual size: a mothership is all cloud with little beneath it, and the wet ones run large. */
  private size = 1;
  /** Where the truck is, and the smoothed direction from it to the storm. */
  seen = { x: 0, z: 1 };
  private away = { x: 0, z: -1 };
  /** Which way the rain lies from the storm, as an angle. */
  private lie = 0;

  constructor(private world: World) {}

  /** `born`: how far along it is, 0 a cloud that has only begun to turn, 1 all there. */
  place(x: number, z: number, shape: ShapeId, strength: number, born = 1) {
    this.x = x;
    this.z = z;
    Object.assign(this.layers, { wall: lerp(0.3, 1, born), dust: strength * born, fun: strength * born });
    this.brewing = strength < 0.5;
    this.sly = false;
    this.gone = this.roam = 0;
    this.slow = 9;
    this.shape = this.sized(shape);
    this.target = this.sized(shape);
    this.strength = this.want = strength;
    this.chase = null;
    this.aim = null;
    this.wander = false;
    this.speed = 0;
    this.lungeT = 14;
    this.lunging = 0;
    this.id = shape;
    this.life = null;
    this.twin.t = this.twin.k = this.dip = 0;
    for (const q of this.subs) q.t = q.k = 0;
    this.write(0);
  }
  /** Makes the parent storm this kind: at once, or over the next minute. */
  become(kind: FormId, now = true, plain = false) {
    this.kind = kind;
    this.toward = plain ? { ...FORMS[kind] } : build(kind);
    this.size = SIZE[kind] ?? 1;
    this.target = this.sized(this.id);
    if (!now) return; // it grows into it
    this.form = { ...this.toward, stack: [...this.toward.stack] };
    if (this.strength < 0.05) this.shape = this.sized(this.id);
    this.write(0);
  }
  morph(shape: ShapeId) {
    if (shape !== this.id) this.onShape(shape);
    this.target = this.sized(shape);
    this.id = shape;
  }
  /** That shape as big as this kind of storm makes it. */
  sized(id: ShapeId): Shape {
    const s = { ...SHAPES[id] }, k = this.size;
    for (const f of ['r0', 'r1', 'rope', 'debris', 'dh'] as const) s[f] *= f === 'dh' ? Math.sqrt(k) : k;
    return s;
  }
  /** After the last has gone the same cloud makes another: it turns once more and lets its wall cloud down again, and nothing in the sky jumps. What comes of it comes down when `want` goes up. */
  renew(shape: ShapeId) {
    this.morph(shape);
    this.brewing = true;
    this.sly = false;
    this.slow = 9;
  }
  /** Lifts off within a few seconds, for `redrop` to bring it down again. */
  slip() {
    this.want = 0;
    this.sly = true;
    this.target = this.sized('rope');
  }
  /** Touches down again wherever the storm has got to by now, as something small that grows. While it was up there the storm came on to about 80 m from the truck. */
  redrop() {
    this.morph('cone');
    this.want = 1;
    this.slow = 6;
    this.lungeT = Math.max(this.lungeT, 10);
  }
  /** Lets it change shape by itself, `first` seconds from now. */
  live(life: Life | null, first = 0) {
    this.life = life;
    this.lifeI = 0;
    this.lifeT = first || (life?.hold ?? 0);
  }
  /** Drops a second funnel beside this one. It swings around the far side, the way everything turns here, and never comes nearer the truck. */
  split(secs = 21) {
    this.twin.t = secs;
    this.twin.a = Math.random() < 0.5 ? 1.45 : -0.6;
    this.twin.r = clamp(this.shape.r0 * 0.4, 8, 17) * (0.85 + Math.random() * 0.4);
    this.onTwin();
  }
  /**
   * It comes in order: the cloud over it is let down and turns, then dust goes round on the ground with nothing to be seen above it, then the funnel reaches down to meet it.
   * It ends the other way about.
   */
  private grow(dt: number) {
    const L = this.layers, up = this.want > 0.5, to = (v: number, goal: number, rate: number) => (v < goal ? Math.min(goal, v + rate * dt) : Math.max(goal, v - rate * dt));
    if (up) this.brewing = this.sly = false;
    this.gone = up || this.brewing || this.sly ? Math.max(0, this.gone - dt * 0.3) : Math.min(1, this.gone + dt / 15);
    L.wall = to(L.wall, up || this.brewing ? 1 : 0.2, up || this.brewing ? 0.11 : 0.04);
    L.dust = to(L.dust, this.strength, up ? 0.24 : this.sly ? 0.5 : 0.14);
    L.fun = to(L.fun, !up ? 0 : L.dust > 0.4 ? 1 : L.fun, up ? 1 / this.slow : this.sly ? 0.3 : this.gone < 0.15 ? 0.04 : 0.1);
  }
  private age(dt: number) {
    const L = this.life;
    if (!L || this.want < 0.5) return;
    this.lifeT -= dt;
    if (this.lifeT > 0) return;
    this.lifeT = L.hold * (0.8 + Math.random() * 0.45);
    const id = L.arc[this.lifeI++ % L.arc.length];
    if (id !== this.id) this.morph(id);
    else {
      this.dip = 5;
      this.onLift();
    }
    if (this.twin.t <= 0 && Math.random() < L.twins) this.split();
  }
  /** The wall cloud is on its way down. */
  get lowering() { return this.layers.wall > 0.4 && this.layers.wall < 0.97 && (this.brewing || this.want > 0.5); }
  /** Radius inside which the truck is lifted. */
  get core() {
    return this.shape.r0 * 1.15 + 7;
  }

  follow(c: Chase, s: number) {
    this.chase = c;
    this.s = s;
  }

  /** Where it goes when it is at `s` of the road at the time `t`: from side to side as it comes. */
  private on(c: Chase, s: number, t: number, out: { x: number; z: number }) {
    const lat = (Math.sin(t * 0.31) * 0.7 + Math.sin(t * 0.83 + 1) * 0.3) * (c.sway ?? 18), a = this.world.land.roads.at(c.road, s);
    // Off the end of an open road it keeps coming in a straight line.
    const over = c.road.closed ? 0 : s < 0 ? s : Math.max(0, s - c.road.length);
    out.x = a.x - a.tz * lat + a.tx * over;
    out.z = a.z + a.tx * lat + a.tz * over;
    return out;
  }
  /** The forecast track: where it will be `t` seconds from now if it goes on the way it does. */
  forecast(t: number, out: { x: number; z: number }) {
    const c = this.chase, v = this.speed * t;
    if (c && !this.hunting) { const q = this.on(c, this.s + v * c.dir, this.t + t, _on); out.x = q.x; out.z = q.z; return out; }
    let dx = Math.sin(this.heading), dz = Math.cos(this.heading), far = 1e9;
    if (c) { dx = this.seen.x - this.x; dz = this.seen.z - this.z; } else if (this.aim) { dx = this.aim.x - this.x; dz = this.aim.z - this.z; far = hypot(dx, dz); }
    const l = hypot(dx, dz) || 1, go = Math.min(v, far) / l;
    out.x = this.x + dx * go;
    out.z = this.z + dz * go;
    return out;
  }

  /** Remaining distance from the core edge to a point. */
  gapTo(x: number, z: number) {
    return hypot(x - this.x, z - this.z) - this.core;
  }

  /** Off the road and coming straight for the truck. */
  hunting = false;

  /** `s` is the truck's place on the chased road, or null when it has left it. */
  update(dt: number, truck: { x: number; z: number; v: number; s?: number | null }) {
    this.t += dt;
    this.seen.x = truck.x;
    this.seen.z = truck.z;
    this.strength = damp(this.strength, this.want, 0.7, dt);
    this.grow(dt);
    this.age(dt);
    { const q = 1 - Math.exp(-0.05 * dt); for (const f of FORM_KEYS) this.form[f] = lerp(this.form[f], this.toward[f], q); const a = this.form.stack, b = this.toward.stack; for (let i = 0; i < a.length; i++) a[i] = lerp(a[i], b[i], q); }
    const was = this.core;
    const k = 1 - Math.exp((this.gone > 0 ? -0.45 : -0.3) * dt);
    for (const f of ['r0', 'r1', 'h', 'tip', 'rope', 'debris', 'dh', 'power', 'ground', 'sub', 'spin'] as const) this.shape[f] = lerp(this.shape[f], this.target[f], k);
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
        // Not while there is nothing on the ground to come at them.
        this.lungeT = Math.max(this.lungeT - dt, this.strength < 0.6 || this.want < 0.6 ? 3 : -1);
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
      let v = clamp(lerp(c.max * 0.8, truck.v, this.lunging > 0 ? 0.8 : 0.35) + (gap - g) * 0.14, c.min, cap);
      // Up in the cloud there is nothing to be seen of it, and the storm comes on to where it will be back.
      if (this.sly && this.layers.fun < 0.15) v = clamp(truck.v + (gap - 80) * 0.7, -30, 70);
      let ahead = truck.s == null ? -1 : (truck.s - this.s) * c.dir;
      if (c.road.closed && truck.s != null) ahead = ((((ahead + c.road.length / 2) % c.road.length) + c.road.length) % c.road.length) - c.road.length / 2;
      // Leaving the road or slipping past it does not get you out of this.
      if (ahead < 0) {
        this.hunting = true;
        this.speed = damp(this.speed, Math.max(v, Math.min(c.max, 13)), 1.3, dt);
        const dx = truck.x - this.x;
        const dz = truck.z - this.z;
        const d = hypot(dx, dz) || 1;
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
      const q = this.on(c, this.s, this.t, _on);
      this.x = damp(this.x, q.x, 2.2, dt);
      this.z = damp(this.z, q.z, 2.2, dt);
    } else if (this.aim) {
      const dx = this.aim.x - this.x;
      const dz = this.aim.z - this.z;
      const d = hypot(dx, dz);
      this.speed = damp(this.speed, d > 4 ? this.aim.v : 0, 1, dt);
      if (d > 0.5) {
        this.x += (dx / d) * this.speed * dt;
        this.z += (dz / d) * this.speed * dt;
      }
    } else if (this.wander) {
      const to = Math.atan2(truck.x - this.x, truck.z - this.z);
      const d = hypot(truck.x - this.x, truck.z - this.z);
      const bias = d > 900 ? 1 : 0.35;
      const turn = Math.atan2(Math.sin(to - this.heading), Math.cos(to - this.heading));
      this.heading += (turn * bias * 0.3 + Math.sin(this.t * 0.21) * 0.22 + Math.sin(this.t * 0.07 + 2) * 0.2) * dt;
      this.speed = damp(this.speed, 9 + Math.sin(this.t * 0.13) * 4 + (d > 1100 ? 9 : 0), 0.5, dt);
      this.x += Math.sin(this.heading) * this.speed * dt;
      this.z += Math.cos(this.heading) * this.speed * dt;
      // With nothing on the ground the storm drifts to where the next one will be in reach of the truck, near but not on top of it, and over the county.
      const free = 1 - Math.min(1, this.layers.fun * 4), go = this.want < 0.5 ? clamp((clamp(d, 680, 950) - d) * 0.3, -110, 42) * free : 0, l = d || 1;
      this.roam = damp(this.roam, go, 0.8, dt);
      this.x += ((this.x - truck.x) / l) * this.roam * dt;
      this.z += ((this.z - truck.z) / l) * this.roam * dt;
      if (this.want < 0.5) { this.x += (clamp(this.x, -2600, 2600) - this.x) * 0.3 * dt; this.z += (clamp(this.z, -2600, 2600) - this.z) * 0.3 * dt; }
    }
    this.write(dt, (this.x - px) / Math.max(dt, 1e-4), (this.z - pz) / Math.max(dt, 1e-4));
  }

  /**
   * Moves the suction vortices round. They keep inside the edge of the core, are about a fifth its size, travel at a half to three quarters of the
   * peak wind, bunch up on one side, last half a minute or so, and swallow each other when they meet.
   */
  private swirl(dt: number, rc: number, sub: number) {
    const L = this.subs, want = sub > 0.05 ? Math.round(2 + 3 * sub) : 0;
    let live = L.reduce((n, q) => n + (q.t > 0 ? 1 : 0), 0);
    for (const [i, q] of L.entries()) {
      q.t -= dt;
      if (q.t <= 0 && q.k < 0.03 && live < want) {
        const lead = L.find((o) => o !== q && o.t > 0);
        Object.assign(q, { a: lead ? lead.a + 0.7 + Math.random() * 0.8 : Math.random() * TAU, pace: 0.52 + Math.random() * 0.22, out: 0.74 + Math.random() * 0.22, size: 0.1 + Math.random() * 0.14, top: 0.55 + Math.random() * 0.45, t: dt ? 16 + Math.random() * 22 : 5 + i * 6 });
        q.k = dt ? 0 : q.top;
        live++;
      }
      q.k = damp(q.k, q.t > 0 ? q.top : 0, q.t > 0 ? 0.8 : 1.1, dt);
      q.a += (dt * q.pace * this.peak) / (q.out * rc);
      for (const o of L) {
        if (o === q || o.t <= 0 || q.t <= 0 || o.size > q.size) continue;
        const gap = hypot(Math.cos(q.a) * q.out - Math.cos(o.a) * o.out, Math.sin(q.a) * q.out - Math.sin(o.a) * o.out);
        if (gap < 0.8 * q.size) {
          o.t = 0;
          q.size = Math.min(0.27, q.size * 1.12);
          q.t += 5;
        }
      }
      U.uSub.value[i].set(Math.cos(q.a) * q.out * rc, -Math.sin(q.a) * q.out * rc, q.size * rc, q.k < 0.02 ? 0 : q.k * Math.min(1, sub * 1.6));
      // Each leans back into the parent at a slant of its own, and in toward its middle.
      const v = U.uSub.value[i], s = U.uSlant.value[i], lean = 0.2 + 0.85 * ((i * 0.618 + 0.2) % 1), in1 = 0.5 * ((i * 0.414 + 0.1) % 1);
      s.x = v.y * lean - v.x * in1;
      s.y = -v.x * lean - v.y * in1;
    }
  }

  /** Picks up what lies under its foot. It takes a second or two for the whole cloud of it to turn over. */
  private stir(dt: number) {
    const [r, g, b, much] = SOIL[this.world.land.field(this.x, this.z)], wet = U.uWet.value, s = this.soil, k = dt ? 1 - Math.exp(-0.9 * dt) : 1;
    // Over a river it is all spray, and wet ground is dark and holds on to most of its dirt.
    const q = this.world.land.roads.riverAt(this.x, this.z, 40), to = q.dist < q.w * 0.9 ? [1.5, 1.75, 2.1, 1] : [r, g, b, much].map((v, i) => v * (i < 3 ? 1 - 0.42 * wet : 1 - 0.3 * wet));
    s.r = lerp(s.r, to[0], k); s.g = lerp(s.g, to[1], k); s.b = lerp(s.b, to[2], k); s.much = lerp(s.much, to[3], k);
    const d = U.uDust.value; U.uSoil.value.setRGB(d.r * s.r, d.g * s.g, d.b * s.b);
  }

  private write(dt: number, vx = 0, vz = 0) {
    const s = this.shape;
    const y = this.world.land.terrain(this.x, this.z);
    U.uTPos.value.set(this.x, y, this.z);
    const go = Math.min(1, 30 / (hypot(vx, vz) + 0.01));
    U.uTMove.value.set(damp(U.uTMove.value.x, vx * go, 1.5, dt), damp(U.uTMove.value.y, vz * go, 1.5, dt));
    // Close to the truck the funnel leans back under its parent storm, so the wall cloud and base stand in view behind it instead of straight overhead.
    const eye = U.uEye.value, L0 = this.layers;
    const dx = this.x - this.seen.x, dz = this.z - this.seen.z, d = hypot(dx, dz);
    if (d > 20) {
      const q = dt ? 1 - Math.exp(-0.55 * dt) : 1;
      this.away.x = lerp(this.away.x, dx / d, q);
      this.away.z = lerp(this.away.z, dz / d, q);
    }
    const al = hypot(this.away.x, this.away.z) || 1, ax = this.away.x / al, az = this.away.z / al;
    const wall = clamp(s.r1 * 1.15 + 112, 185, 420);
    const h = s.h + eye * 260;
    // Never quite the same from one moment to the next: it tightens a little as it strengthens, and lifts its foot now and then. The parent
    // storm is far too big to change in seconds, so nothing about its size may come and go on a beat: that looks like breathing.
    const t = this.t, calm = 1 - eye;
    this.dip = Math.max(0, this.dip - dt);
    const lift = (this.dip > 0 ? Math.sin((this.dip / 5) * Math.PI) * 0.5 : 0) + 0.1 * Math.max(0, Math.sin(t * 0.23 + 1) - 0.4);
    const beat = calm * (0.65 * Math.sin(t * 0.26) + 0.35 * Math.sin(t * 0.61)), w0 = 1 - 0.06 * beat, w1 = 1 + calm * 0.05 * Math.sin(t * 0.09 + 1);
    const thin = 1 - 0.45 * this.gone;
    U.uTR.value.set(s.r0 * w0 * thin, s.r1 * w1 * thin, h, this.strength);
    // Its strength comes and goes. It draws in as it strengthens, a rush of inflow comes first, and a dying one breathes out along the ground.
    const rc0 = s.r0 * 1.4 + 12, dying = this.want < 0.5 && this.strength > 0.04 ? 1 : 0;
    this.peak = Math.min(95, 50 + rc0 * 0.22) * (1 + 0.1 * beat) * (1 - 0.14 * Math.min(1, s.sub * this.strength)); // the vortices bring their own share
    const V = U.uTV.value;
    V.set(s.tip, this.peak, damp(V.z, dying ? -1 : 1 + 0.4 * calm * Math.cos(t * 0.26 - 0.5), 1.2, dt), 0);
    const many = s.sub * this.strength * clamp(L0.fun * 2 - 0.5, 0, 1); // the small ones come last
    this.swirl(dt, rc0, many);
    const F = this.form, wc = wall * (1 - 0.4 * F.smooth);
    U.uCell.value.set(wc, h + 165 + F.base, (860 + wall * 0.8) * F.wide, (640 + 90 * Math.sin(t * 0.021)) * (1 - 0.45 * F.smooth));
    U.uForm.value.set(F.smooth, F.cut * calm * 0.93, F.twist, F.deck);
    U.uTower.value.set(F.out * 0.93, F.waist, F.tall, F.lip);
    U.uRise.value.set(F.up, F.thread, F.skirt * F.tall);
    U.uPlate.value.forEach((v, i) => v.fromArray(F.stack, i * 4));
    U.uBands.value.set(F.arm, F.hook, F.hail, F.flank);
    const lean = Math.min(150 + 1.1 * s.r1, Math.max(60, (wall + 620 - d) * (0.6 + 0.24 * F.smooth))) // a thin funnel pulled out further than this looks like a bent pipe
       * clamp((d - 15) / 90, 0, 1) * (1 - eye);
    const tx = ax * lean + clamp(-vx * 1.5, -50, 50) + Math.sin(this.t * 0.17) * 46;
    const tz = az * lean + clamp(-vz * 1.5, -50, 50) + Math.cos(this.t * 0.14) * 46;
    U.uTTop.value.x = dt ? damp(U.uTTop.value.x, tx, 0.7, dt) : tx;
    U.uTTop.value.y = dt ? damp(U.uTTop.value.y, tz, 0.7, dt) : tz;
    // Rain falls to the right of the storm as the truck sees it, leaving a bright slot behind the funnel.
    // A storm is miles across: with the truck close by or going past, it comes round slowly and never swings from one side to the other.
    const lie = Math.atan2(az * 0.2 + ax * 0.98, ax * 0.2 - az * 0.98);
    this.lie = dt ? this.lie + clamp(wrapAngle(lie - this.lie) * 0.9, -0.16, 0.16) * dt : lie;
    U.uRainDir.value.set(Math.cos(this.lie), Math.sin(this.lie));
    this.stir(dt);
    const L = this.layers, big = 0.72 + 0.28 * this.soil.much, bare = 1 - L.fun; // with no funnel over it yet, a wide loose whirl of dust is all there is
    U.uTShape.value.set(s.rope * (1 + 0.2 * Math.sin(t * 0.13)) * (1 + 0.8 * this.gone), t * 0.45, Math.max(s.debris, 46 * bare) * big * (0.45 + 0.55 * L.dust) * (1 + 0.08 * Math.sin(t * 0.31)), Math.max(s.dh, 52 * bare) * big * big * (0.3 + 0.7 * L.dust) * (1 + 0.12 * Math.sin(t * 0.23 + 1)));
    U.uLife.value.set(L.wall, L.dust * Math.min(1.15, 0.35 + 0.65 * this.soil.much) * (1 + 0.5 * bare), Math.min(1, L.fun * 3), calm * (1 - 0.6 * F.smooth) * this.rag * (1 - 0.6 * U.uVeil.value));
    U.uTRot.value.x += dt * s.spin;
    U.uTRot.value.y = s.power;
    // Below zero there is nothing of it below the wall cloud.
    U.uTRot.value.z = lerp(-0.4, s.ground * (1 - lift * calm), Math.sqrt(L.fun)); // it is quick up there where hardly anybody sees it, and takes its time over the last stretch
    U.uTRot.value.w = many;
    // The second funnel hangs off the first and circles it, staying on the side away from the truck.
    const q = this.twin;
    q.t = Math.max(0, q.t - dt);
    q.k = damp(q.k, q.t > 0 ? this.strength * calm : 0, q.t > 0 ? 0.55 : 0.9, dt);
    q.a -= dt * 0.04;
    const off = Math.max(s.r0 * 2.1 + 78, s.r1 * 0.8 + 62) + 10 * Math.sin(t * 0.7), // clear of the wide top of the first, or its own top hides behind that
       ca = Math.cos(q.a), sa = Math.sin(q.a);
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
    const w = damp(U.uGlow.value.w, f.k * 1.25, 40, dt);
    U.uGlow.value.w = w < 0.01 && f.k < 0.01 ? 0 : w;
  }
}

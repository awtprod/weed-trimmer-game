import * as THREE from 'three';
import { damp, hypot, wrapAngle } from '../core/math';
import { funnelAt, type Slice, twinAt, U, vortexAt } from '../storm/shared';
import { SHAPES, type Shape } from '../storm/tornado';
import type { FormId } from '../storm/forms';
import { type Piece, windAt } from '../world/debris';
import { Field } from '../world/land';
import { paved } from '../world/roads';
import { EDGE, type Eye, FAINT, type Look, PLAIN } from './eye';
import type { Car, Cow } from './population';
import type { Game } from './game';

export type End = 'caught' | 'truck' | 'radar' | 'probes' | 'cows' | '';
/** A building that came down: how high it stood, and how far it reached to each side. */
export interface Fallen { kind: string; storm: boolean; x: number; z: number; tall: number; wide: number }
/** How the last run went, for what is said at the start of the next. */
export interface Past { job: string; won: boolean; why: End; place: string; road: string; form: string; health: number }

const _d = new THREE.Vector3(), _w = new THREE.Vector3(), _u = new THREE.Vector3(), _a: Slice = { x: 0, z: 0, r: 0 }, _b: Slice = { x: 0, z: 0, r: 0 };
const SIGHTS = ['gone', 'lost', 'seen', 'bold', 'plain'] as const;
type Sight = (typeof SIGHTS)[number];
const CARS = ['sedan', 'suv', 'news', 'tour', 'police'], HOMES = ['house', 'trailer'], WALLS = ['brick', 'wood', 'glass', 'metal'];

/**
 * What is going on, as somebody in the truck would see it. Everything anybody says is held against this twice: when a line is picked, and again when it is about to be
 * heard. What he says about how something looks has to be in the picture as well, because the player cannot tell a line about something out of sight from a wrong one.
 */
export class Truth {
  /** Metres from the truck to the middle of the tornado and to the edge of the wind that lifts it, and how fast that edge is gaining, m/s. */
  dist = 999;
  gap = 999;
  closing = 0;
  /** How fast it moves across the view, radians a second, and how fast its foot widens, m/s. */
  drift = 0;
  growing = 0;
  /** What it was before the last change of shape. */
  from: Shape = SHAPES.cone;
  /** The last thing the truck hit, the last thing that came down, the last power flash, how far off the last lightning struck, and what was picked up. */
  hit = { kind: '', speed: 0, soft: false };
  broke: Fallen = { kind: '', storm: false, x: 0, z: 0, tall: 0, wide: 0 };
  arc = { kind: '', far: 999, seen: false, storm: false, x: 0, y: 0, z: 0 };
  bolt = 9999;
  lifted: Car | null = null;
  /** The tree that was seen up there. */
  tree: { p: THREE.Vector3; long: number } | null = null;
  /** What is in the way: a car, something that stands there, and how many metres it is to the next bridge. */
  car: Car | null = null;
  block = '';
  bridge = 999;
  /** Which way the road bends on the screen, which with a trailer is not always the way to steer. */
  bend: 'left' | 'right' | null = null;
  /** How the run ended, and how the one before it did. */
  why: End = '';
  past: Past | null = null;
  /** This road was never driven before; this is another one than last time. */
  fresh = false;
  other = false;
  /** The run before this one was to a gas station. */
  wasGas = false;
  /** Pointing at the storm, by the rules of the job. */
  framed = false;
  /** How near it was when it came off the ground. */
  left = 999;
  private log: { k: string; t: number }[] = [];
  private to = 0;
  private r0 = 20;
  private side = 0;
  private way = 0;
  private roadT = 0;
  private flashGap = 999;
  /** How much closer it was at the last flash than at the one before, metres. */
  nearer = 0;
  private wasLit = false;
  private pace = 0;
  private drawn = 0;

  constructor(private g: Game) {}

  /** A new run. Nothing has happened yet. */
  reset() {
    this.log = [];
    this.closing = this.drift = this.growing = this.side = this.way = this.nearer = 0;
    this.flashGap = this.left = 999;
    this.hail0 = 0;
    this.hail1 = -9;
    this.why = '';
    this.car = this.bend = this.lifted = null;
    this.block = '';
    this.bridge = 999;
    this.framed = false;
    this.from = { ...this.g.tornado.shape };
    this.best = null;
    this.lookT = -9;
    this.askT = 0;
    this.watchT = 0.15;
    this.first = -1;
    for (const k of SIGHTS) this.since[k] = -1;
    for (const e of [this.g.eye, this.g.eye2]) e.forget();
    this.update(0);
  }
  /** Something happened just now. */
  note(k: string) {
    const t = this.g.time;
    this.log.push({ k, t });
    if (this.log.length > 60) this.log = this.log.filter((q) => t - q.t < 90);
  }
  /** Seconds since it last happened. */
  ago(k: string) {
    for (let i = this.log.length - 1; i >= 0; i--) if (this.log[i].k === k) return this.g.time - this.log[i].t;
    return 1e9;
  }
  /** How often it happened in the last so many seconds. */
  times(k: string, secs: number) {
    return this.log.reduce((n, q) => n + (q.k === k && this.g.time - q.t < secs ? 1 : 0), 0);
  }

  update(dt: number) {
    const g = this.g, T = g.tornado, p = g.truck.p, dx = T.x - p.x, dz = T.z - p.z, was = this.gap, to = Math.atan2(dx, dz);
    this.dist = hypot(dx, dz);
    this.gap = this.dist - T.core;
    if (dt > 0) {
      const v = (was - this.gap) / dt, cut = Math.abs(v) > 90;
      // One that was put down somewhere else has not moved there.
      this.closing = cut ? 0 : damp(this.closing, v, 1.2, dt);
      this.drift = cut ? 0 : damp(this.drift, Math.abs(wrapAngle(to - this.to)) / dt, 1, dt);
      this.growing = damp(this.growing, (T.shape.r0 - this.r0) / dt, 1.5, dt);
      const m = U.uTMove.value, over = (m.x * dz - m.y * dx) / (this.dist || 1);
      if (Math.abs(over) > 2 && Math.sign(over) !== this.way) {
        if (this.way) this.note('swing');
        this.way = Math.sign(over);
      }
      if ((this.roadT -= dt) < 0) {
        this.roadT = 0.2;
        const n = g.world.land.roads.nearest(T.x, T.z, 45), s = n?.road === g.road ? Math.sign(n.side) : 0;
        if (g.skies.surging && this.gust > 4) this.mark('dust');
        // It starts to blow from behind, after a while in which it did not.
        if (this.inflow) {
          if (g.time - this.drawn > 6) this.note('inflow');
          this.drawn = g.time;
        }
        if (s && this.side && s !== this.side && this.down) this.note('cross');
        this.side = s;
        // It comes round a bend of the road it follows.
        if (T.chase && !T.hunting && T.speed > 4 && Math.abs(g.world.land.roads.curvature(T.chase.road, T.s)) > 0.0075) this.mark('bend');
      }
      if ((this.watchT -= dt) < 0) {
        this.watchT = 0.2;
        this.watch();
      }
      if ((this.hailT -= dt) < 0) {
        this.hailT = 0.2;
        const q = g.skies.stones, e = g.eye;
        if (q.some(q.cm < 6 ? 7 : 10, (x, y, z, r) => e.size(x, y, z, 2 * r) >= 5 && e.shows(x, y, z))) {
          if (g.time - this.hail1 > 1) this.hail0 = g.time;
          this.hail1 = g.time;
        }
      }
      const lit = this.lit;
      if (lit && !this.wasLit && this.ago('lit') > 1) {
        this.nearer = this.flashGap - this.gap;
        this.flashGap = this.gap;
      }
      if (lit) this.mark('lit');
      this.wasLit = lit;
    }
    this.to = to;
    this.r0 = T.shape.r0;
  }
  /** For what goes on for a while: keeps only the last moment of it. */
  mark(k: string) {
    const q = this.log.find((o) => o.k === k);
    if (q) q.t = this.g.time;
    else this.note(k);
  }
  /** It starts to change. */
  turn() {
    this.from = { ...this.g.tornado.shape };
    this.note('shape');
  }
  lunge() {
    this.pace = this.g.tornado.speed;
    this.note('lunge');
  }

  // The storm
  get shape() { return this.g.tornado.shape; }
  get id() { return this.g.tornado.id; }
  /** On the ground and staying there. */
  get down() { return this.g.tornado.strength > 0.5 && this.g.tornado.want > 0.5; }
  /** How much of a change of shape is done, 0..1. */
  get done() { return 1 - Math.exp(-0.3 * this.ago('shape')); }
  /** Gathering speed after it was told to. */
  get rushing() { return this.down && this.g.tornado.lunging > 0 && this.g.tornado.speed > this.pace + 1.2 && this.closing > -4; }
  get lit() { return U.uFlash.value > 0.3 || U.uGlow.value.w > 0.36; }
  get day() { return this.g.mission.mood !== 'night'; }
  get night() { return !this.day; }
  /** The downdraft blows its dust across the view, and that hangs there for a moment longer. */
  get dusty() { return this.ago('dust') < 2.6; }
  /** This machine cannot tell how well it stands out from what is behind it. Then that is a guess, all or nothing. */
  blind = false;
  /** Whether anybody knows how much of it there is to see now. */
  private get known() { const l = this.view.look; return this.blind || this.dusty || !(l.any || l.other) || !!this.clear; }
  /** At how many of ten heights it, or its dust, or a part of it that stands by itself, stood out by so much a moment ago. */
  private heights(least: number) {
    const c = this.clear;
    return c ? [...c.funnel, ...c.dust, ...c.parts].filter((q) => q > least).length : this.blind && !(this.g.light.veil > 0.5 || (this.night && this.ago('lit') > 0.8 && this.gap > 45)) ? 9 : 0;
  }
  /** Since when, without a break, there has been nothing of it to see, nothing although it is in the picture, something, a lot, and its shape. */
  private since: Record<Sight, number> = { gone: -1, lost: -1, seen: -1, bold: -1, plain: -1 };
  /** When it was looked at for the first time in this run. */
  private first = -1;
  private watchT = 0;
  private watch() {
    const t = this.g.time, known = this.known, { any, other } = this.view.look, c = this.clear, none = known && (this.dusty || !(any || other) || (c ? c.most < FAINT : !this.heights(FAINT)));
    if (known && this.first < 0) this.first = t;
    const now: Record<Sight, boolean> = { gone: none, lost: none && !this.dusty && any > 1, seen: known && this.stands(EDGE, 2), bold: known && this.stands(PLAIN, 3), plain: known && this.shows(3) };
    for (const k of SIGHTS) this.since[k] = !now[k] ? -1 : this.since[k] < 0 ? t : this.since[k];
  }
  /** Nobody speaks of what comes and goes in a blink. At the start of a run the first few looks will do. */
  private held(k: Sight, secs: number) {
    const s = this.since[k], d = this.g.time - s;
    return s >= 0 && d >= (s === this.first ? 0.35 : secs);
  }
  /** Nobody could make out anything of it for a while: it is out of the picture, or lost in the rain or the dust, or it is dark and nothing lights it up. */
  get hidden() { return this.held('gone', 1.2); }
  /** It is in the picture and still cannot be made out. */
  get veiled() { return this.held('lost', 1.2); }
  /** Something stands in front of it, though it is right where they look. */
  get behind() { return this.hidden && !this.dusty && !this.view.look.any && this.aside < 0.45; }
  /** Some of what reaches from `lo` to `hi` metres up at a spot, and `wide` to each side, is in one of the pictures. */
  private inPicture(e: Eye, x: number, z: number, lo: number, hi: number, wide: number) {
    const y = this.g.world.land.terrain(x, z), p = e.cam.position, dx = x - p.x, dz = z - p.z, k = wide / (hypot(dx, dz) || 1);
    return [0.9, 0.5, 0.15].some((q) => { const h = y + lo + (hi - lo) * q; return e.shows(x, h, z) || (wide > 0 && (e.shows(x + dz * k, h, z - dx * k) || e.shows(x - dz * k, h, z + dx * k))); });
  }
  /** The pictures somebody would look at for what is ahead of the truck: the big one, and the small one when that is no mirror. */
  private get eyes() {
    const g = this.g;
    return g.pipMirror || g.cine ? [g.eye] : [g.eye, g.eye2];
  }
  sees(x: number, z: number, lo: number, hi: number, wide = 0) { return this.eyes.some((e) => this.inPicture(e, x, z, lo, hi, wide)); }
  /** Or in the mirror, if it is not too far for that. */
  shown(x: number, z: number, lo: number, hi: number, wide = 0, r = 90) {
    return this.sees(x, z, lo, hi, wide) || (hypot(x - this.g.truck.p.x, z - this.g.truck.p.z) < r && this.inPicture(this.g.eye2, x, z, lo, hi, wide));
  }
  /** Somebody or something this tall and this wide stands where it can be seen, in the mirror only if it is no more than `r` metres off. */
  there(p: { x: number; z: number }, tall: number, r: number, wide = 0) { return this.shown(p.x, p.z, 0.2, tall, wide, r); }
  /** So much larger than on a clear day something small has to look in the rain, in the dark, and through the windshield, to be told for what it is. */
  private get haze() {
    const wet = Math.min(1, this.rain + 0.5 * this.g.wx.hailing);
    return (this.g.inCab ? 1.2 + 0.9 * wet : 1 + 0.8 * wet) + (this.night && !this.lit ? 0.6 : 0);
  }
  /** Somebody or something this tall and this long can be told for what it is without a hint: it looks that many pixels long in a picture 1080 high, and more than that through the rain, or
   *  so many in the mirror. What lies that way and is so wide looks no longer than that end on. */
  plainly(p: { x: number; z: number }, tall: number, long: number, px = 36, mirror = 20, way = 0, wide = long) {
    const y = this.g.world.land.terrain(p.x, p.z) + tall / 2;
    return (this.g.cine ? [this.g.eye] : [this.g.eye, this.g.eye2]).some((e, i) => {
      const a = way - Math.atan2(p.x - e.cam.position.x, p.z - e.cam.position.z), l = Math.max(wide, long * Math.abs(Math.sin(a)) + wide * Math.abs(Math.cos(a)));
      return e.size(p.x, y, p.z, l) >= (i ? mirror : px * this.haze) && this.inPicture(e, p.x, p.z, 0.2, tall, 0);
    });
  }
  /** A car on the ground, or a cow, that anybody would know for one. */
  readonly isCar = (c: Car) => this.plainly(c.p, 1.5, c.model.len, 36, 20, c.heading, c.model.wid);
  /** One of a row of them along the road. Several are known for what they are when each is too small to be. */
  readonly inRow = (c: Car) => this.plainly(c.p, 1.5, c.model.len, 24, 14, c.heading, c.model.wid);
  readonly isCow = (c: Cow) => (c.state === 'graze' || c.state === 'run') && this.plainly(c.p, 1.5, 2.4, 36, 20, c.heading, 1.1);
  /** A power pole that goes down there can be seen to do it. */
  topples({ x, y, z }: { x: number; y: number; z: number }) {
    return [this.g.eye, this.g.eye2].some((e) => e.size(x, y + 4, z, 8.5) > 60 && this.inPicture(e, x, z, 1, 8.5, 0) && !e.dusted(x, y + 5, z));
  }
  /** How large a loose piece that flies about looks, pixels of a picture 1080 high: the side of a square of the same area. A long thin one is hardly there. */
  piece(d: Piece) {
    const { x, y, z } = d.s, thin = Math.min(x, y, z), e = this.g.eye;
    return e.size(d.p.x, d.p.y, d.p.z, Math.sqrt((x * y * z) / (thin || 1)));
  }
  /** So many of them fly about in plain sight, each that large in the picture and larger in the rain, no farther than this from the truck, and well off the ground. */
  litter(n: number, px: number, r = 400) {
    const { x, z } = this.g.truck.p, e = this.g.eye, l = this.g.world.land, least = px * this.haze;
    return this.g.world.debris.pieces.some((d) => d.on && !d.rest && hypot(d.p.x - x, d.p.z - z) < r && d.v.lengthSq() > 36 && this.piece(d) >= least && d.p.y > l.terrain(d.p.x, d.p.z) + (r < 50 ? 1 : 2.5) && e.shows(d.p.x, d.p.y, d.p.z) && !e.dusted(d.p.x, d.p.y, d.p.z) && !--n);
  }
  /** Up in the air, in plain sight, and large enough to tell what it is. */
  up(p: THREE.Vector3, long: number, px?: number) { return (this.day || this.ago('lit') < 0.25) && this.eyes.some((e) => e.aloft(p, long, px)); }
  /** A building that comes down over there can be seen to do it: it takes up some room in the picture, most of it is in plain view, and it is not behind the tornado or in the dust of it. */
  falls({ x, z, tall, wide }: Fallen) {
    const y = this.g.world.land.terrain(x, z);
    return this.eyes.some((e) => e.size(x, y, z, 1) ** 2 * tall * wide * 2 > 6000 && !e.dusted(x, y + tall * 0.6, z) && e.share(x, y, z, tall, wide) > 0.6);
  }
  /** Metres it lies ahead of the tailgate, the way they go. */
  ahead(p: { x: number; z: number }) {
    const t = this.g.truck, f = t.forward(_d), s = t.long > 3 ? -1 : 1;
    return -s * ((p.x - t.p.x) * f.x + (p.z - t.p.z) * f.z);
  }
  private lookT = -9;
  private best: { eye: Eye; look: Look } | null = null;
  /** The picture that shows the most of the tornado, and how much that is. */
  private get view() {
    const t = this.g.time;
    if (this.best && t >= this.lookT && t < this.lookT + 0.15) return this.best;
    this.lookT = t;
    return (this.best = this.eyes.map((eye) => ({ eye, look: eye.look() })).reduce((a, b) => (b.look.any + b.look.body + b.look.other * 0.1 > a.look.any + a.look.body + a.look.other * 0.1 ? b : a)));
  }
  private askT = 0;
  /** What to measure in the next picture. Twice a second or so, and whenever lightning shows it. */
  ask() {
    const t = this.g.time;
    if (this.g.phase !== 'play' || (t < this.askT && t > this.askT - 1 && !(this.lit && t > this.askT - 0.25))) return null;
    this.askT = t + 0.4;
    const { eye, look } = this.view;
    return look.any || look.other ? eye.marks() : null;
  }
  /** How well it stands out from what is behind it, if that was measured a moment ago. */
  private get clear() {
    const c = this.view.eye.clear, t = this.g.time;
    return c && t >= c.t && t - c.t < 1.3 ? c : null;
  }
  /** Whether he had a good look round in this run. */
  get looked() { return this.first >= 0 && this.g.time - this.first > 0.4; }
  private stands(least: number, n: number) { return this.g.tornado.strength > 0.35 && !this.dusty && this.view.look.any + this.view.look.other > 1 && this.heights(least) >= n; }
  /** The tornado is there to be looked at. A shade that some would notice and others not is neither this nor hidden, and he says nothing of it. */
  get seen() { return this.held('seen', 0.5); }
  /** Nobody could miss it, be it only the dust at its foot. */
  get bold() { return this.held('bold', 0.5); }
  /** The same two for the blink of a flash. */
  get glimpsed() { return this.stands(EDGE, 2); }
  get flared() { return this.stands(PLAIN, 3); }
  /** So can its shape be: a good part of the funnel itself, not only the dust at its foot. */
  get plain() { return this.held('plain', 0.5) && this.shows(3); }
  /** At so many of ten heights the funnel stands out well enough for anybody to see. */
  private shows(n: number) {
    const c = this.clear;
    // From the driver's seat there is a good deal less of it to go by, just the foot of it.
    return this.g.tornado.strength > 0.7 && !this.dusty && this.view.look.body > (this.g.inCab ? 3 : 2) && (c ? c.funnel.filter((q) => q > PLAIN).length >= n : this.blind && this.view.look.body >= n && this.g.light.veil < 0.1 && this.rain < 0.9);
  }
  /** Both its sides do, at so many of ten heights. With one of them lost in the rain nobody can tell what shape it has, or how wide it is. */
  outlined(n: number) {
    const c = this.clear;
    return this.plain && (c ? c.both.filter((q) => q > EDGE).length : this.view.look.both) >= n;
  }
  /** From so far off there is hardly anything to it. */
  get tiny() { const T = this.g.tornado; return this.g.eye.size(T.x, U.uTPos.value.y + 30, T.z, 2 * T.shape.r0) < 90; }
  /** There is no other beside it that he could mean. */
  get alone() { return U.uTwin.value.w < 0.3; }
  /** What shows of it bows out by this share of its length, and what shows of it stands straight. */
  curved(by: number) { return this.view.look.bend > by; }
  get upright() { return this.view.look.bend < 0.07 && this.view.look.lean < 0.24; }
  /** So is the cloud it hangs from: a good part of what is up there in the picture is the underside of it. */
  get clouds() {
    const T = this.g.tornado, c = U.uCell.value, q = U.uTTop.value, e = this.g.eye, p = e.cam.position, a = Math.atan2(T.x + q.x - p.x, T.z + q.y - p.z), up = U.uTPos.value.y + c.y - p.y;
    if (this.night || this.g.light.veil > 0.45 || U.uEye.value > 0.3 || this.dusty || this.shaken) return false;
    let n = 0;
    for (const s of [-0.55, -0.3, 0, 0.3, 0.55]) for (const t of [0.25, 0.4, 0.58]) {
      const d = up / t, x = p.x + Math.sin(a + s) * d, z = p.z + Math.cos(a + s) * d;
      if (hypot(x - T.x - q.x, z - T.z - q.y) < c.z * 0.95 && e.shows(x, p.y + up, z)) n++;
    }
    return n > 3;
  }
  /** Whether a spot of the storm cloud is in the big picture: metres from its middle toward the rain, to the left of that, and up. See storm() in body.glsl.ts. */
  private spot(al: number, side: number, up: number) {
    const T = this.g.tornado, q = U.uTTop.value, e = U.uRainDir.value, n = e.length() || 1;
    return this.g.eye.shows(T.x + q.x + (e.x * al - e.y * side) / n, U.uTPos.value.y + up, T.z + q.y + (e.y * al + e.x * side) / n);
  }
  /** Nobody admires clouds right after a crash. */
  get shaken() { return this.ago('hit') < 4 && this.hit.speed > 5; }
  /** Out of the downpour and the hail, and by day: only then do the parts of the cloud stand out from one another. */
  get airy() { return this.day && this.rain < 0.75 && this.g.wx.hailing < 0.5 && this.g.light.veil < 0.15 && U.uEye.value < 0.3 && !this.dusty && !this.shaken; }
  /** The wall cloud, near enough to see it turn. */
  get wall() {
    const c = U.uCell.value, r = c.x * 0.7, y = (U.uTR.value.z + c.y) / 2;
    return this.airy && this.dist < 900 && [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].filter(([a, b]) => this.spot(a, b, y)).length > 2;
  }
  /** Bright sky in the notch behind it. */
  get slot() {
    const r = U.uCell.value.z * 0.95;
    return this.airy && this.mood !== 'dust' && this.form.cut > 0.6 && [-2.1, -2.4].every((a) => this.spot(Math.cos(a) * r, Math.sin(a) * r, 0.2 * this.dist + 90));
  }
  /** The rain that comes down beside the storm stands there as a wall, with clear air next to it. See rainCore() in atmos.glsl.ts. */
  get curtain() {
    const k = U.uRain.value, e = this.g.eye, p = e.cam.position, T = U.uTPos.value, q = U.uTTop.value, d = U.uRainDir.value, n = d.length() || 1, x = d.x / n, z = d.y / n, m = Math.min(1, k * 1.4), a = 900 + 900 * m, b = 1300 + 1000 * m;
    if (!this.airy || this.rain > 0.6 || this.mood === 'dust' || k < 0.4) return false;
    // From the middle of it, along the way it lies from the storm and across, in shares of its size.
    const c = U.uCell.value.x * 1.2 + 90 - 210 * U.uBands.value.y + a, ox = p.x - T.x - q.x - x * c - z * 820, oz = p.z - T.z - q.y - z * c + x * 820, u = (ox * x + oz * z) / a, v = (ox * z - oz * x) / b, wide = Math.atan(Math.tan((e.cam.fov * Math.PI) / 360) * e.cam.aspect);
    let wet = 0, dry = 0;
    for (let i = -6; i <= 6; i++) {
      const to = this.g.facing + (wide * i) / 6.5, sx = Math.sin(to), sz = Math.cos(to), du = (sx * x + sz * z) / a, dv = (sx * z - sz * x) / b, A = du * du + dv * dv, B = du * u + dv * v, D = B * B - A * (u * u + v * v - 1), near = (-B - Math.sqrt(D)) / A;
      if (!(D > 0) || near < 0) dry++;
      else if ((2 * Math.sqrt(D)) / A > 700 && e.shows(p.x + sx * near, p.y + near * 0.12, p.z + sz * near)) wet++;
    }
    return wet > 2 && dry > 1;
  }
  /** The kind of storm, once it has the build of one. */
  is(k: FormId) {
    const T = this.g.tornado;
    return T.kind === k && Math.abs(T.form.smooth - T.toward.smooth) < 0.2;
  }
  get form() { return this.g.tornado.form; }
  /** How many small funnels going round in it show one beside the other, with daylight between them. */
  get subs() {
    if (U.uTRot.value.w < 0.8 || !this.plain || this.clear?.subs === 0) return 0;
    const { eye } = this.view, p = eye.cam.position, y = U.uTPos.value.y, to = Math.atan2(U.uTPos.value.x - p.x, U.uTPos.value.z - p.z), all: { a: number; w: number }[] = [];
    for (let i = 0; i < 6; i++) {
      if (U.uSub.value[i].w < 0.45 || [40, 75, 110].reduce((n, h) => (vortexAt(i, h, _a), n + +eye.shows(_a.x, y + h, _a.z)), 0) < 2) continue;
      vortexAt(i, 75, _a);
      all.push({ a: wrapAngle(Math.atan2(_a.x - p.x, _a.z - p.z) - to), w: _a.r / hypot(_a.x - p.x, _a.z - p.z) });
    }
    let n = 0, end = -9;
    for (const q of all.sort((a, b) => a.a - a.w - b.a + b.w)) {
      if (q.a - q.w > end + 0.008) n++;
      end = Math.max(end, q.a + q.w);
    }
    return Math.min(n, this.clear?.subs ?? n);
  }
  /** Two of them, side by side: the second is all the way down, and neither is behind the other or its dust. */
  get twins() {
    if (U.uTwin.value.w < 0.92 || !this.plain || (this.clear?.twin ?? 99) < PLAIN) return false;
    const { eye } = this.view, p = eye.cam.position, y = U.uTPos.value.y, S = U.uTShape.value;
    let n = 0;
    for (const h of [30, 60, 90, 130]) {
      twinAt(h, _a);
      funnelAt(h, _b);
      const apart = Math.abs(wrapAngle(Math.atan2(_a.x - p.x, _a.z - p.z) - Math.atan2(_b.x - p.x, _b.z - p.z))), wide = _a.r / hypot(_a.x - p.x, _a.z - p.z) + Math.max(_b.r, h < S.w * 1.1 ? S.z * 0.9 : 0) / hypot(_b.x - p.x, _b.z - p.z);
      if (apart > wide + 0.015 && eye.size(_a.x, y + h, _a.z, _a.r * 2) > 24 && eye.shows(_a.x, y + h, _a.z)) n++;
    }
    return n > 1;
  }
  /** It comes along the very road they are on. */
  get ours() {
    const n = this.g.world.land.roads.nearest(this.g.tornado.x, this.g.tornado.z, 30);
    return !!n && n.dist < 9 && n.road === this.lane?.road;
  }
  /** Metres from the middle of it to the nearest road. */
  get offRoad() { return this.g.world.land.roads.nearest(this.g.tornado.x, this.g.tornado.z, 400)?.dist ?? 400; }
  /** What grows where it is. */
  get under() { return this.g.world.land.fieldAt(this.g.tornado.x, this.g.tornado.z).type; }
  /** Neither side of it shows, only the middle. */
  get tooWide() { return this.seen && this.view.look.any > 2 && !this.view.look.body; }

  // The weather
  get rain() { return this.g.wx.raining; }
  get pellets() { return this.stones ? 0 : this.g.wx.hailing; }
  private hailT = 0;
  private hail0 = 0;
  private hail1 = -9;
  /** How big the big stones are that come down now, cm, or 0. Enough of them have to be so near that anybody can tell them from rain, and that for a moment. */
  get stones() { return this.g.time - this.hail1 < 0.7 && this.hail1 - this.hail0 > 1.3 ? this.g.skies.stones.cm : 0; }
  get gust() { return U.uGust.value.length(); }
  /** Wind at the truck, m/s. */
  get wind() {
    const p = this.g.truck.p;
    windAt(p.x, p.y + 1.5, p.z, _w);
    return hypot(_w.x, _w.z);
  }
  /** It blows from behind them toward the storm. */
  get inflow() {
    const w = this.wind, f = this.g.truck.forward(_d), T = this.g.tornado, p = this.g.truck.p;
    return w > 9 && (_w.x * f.x + _w.z * f.z) / w > 0.6 && (_w.x * (T.x - p.x) + _w.z * (T.z - p.z)) / (w * this.dist) > 0.45;
  }
  /** A good piece of a rainbow stands in the big picture, clear of trees and hills. It goes 42 degrees round the point opposite the sun. */
  get bow() {
    if (U.uBow.value < 0.8) return false;
    const e = this.view.eye, p = e.cam.position, a = _d.copy(U.uSunDir.value).negate(), side = _w.set(a.z, 0, -a.x).normalize(), up = _u.crossVectors(a, side);
    let n = 0;
    for (let k = 0; k < 16; k++) {
      const q = ((k + 0.5) / 16) * Math.PI, x = Math.cos(q) * 0.669, y = Math.sin(q) * 0.669, dy = a.y * 0.743 + up.y * y;
      if (dy > 0.06 && dy < 0.6 && e.shows(p.x + (a.x * 0.743 + side.x * x + up.x * y) * 130, p.y + dy * 130, p.z + (a.z * 0.743 + side.z * x + up.z * y) * 130)) n++;
    }
    return n > 2;
  }

  // The truck
  get speed() { return this.g.truck.speed; }
  get rev() { return -this.g.truck.long; }
  get health() { return this.g.truck.health; }
  /** Speed toward the storm, m/s. */
  get toward() {
    const t = this.g.truck, T = this.g.tornado;
    return (t.v.x * (T.x - t.p.x) + t.v.z * (T.z - t.p.z)) / (this.dist || 1);
  }
  /** How far the nose is off it, radians. */
  get askew() { return Math.abs(wrapAngle(this.to - this.g.truck.heading)); }
  get facing() { return this.askew < 0.4; }
  /** How far it is from the way the big picture looks, radians, which is also how far round from the top of the radar it is. */
  get aside() { return Math.abs(wrapAngle(this.to - this.g.facing)); }
  /** A crack in the windshield reaches this far, metres, or there are so many small ones that it comes to the same. From the driver's seat it has to be in the picture, too. */
  broken(far: number) {
    const s = this.g.shield;
    return (s.worst > far || s.all > far * 3.4) && (!this.g.inCab || this.g.eye.frames(s.middle(_d)));
  }
  get flying() { return this.g.truck.lofted || !this.g.truck.wheels.some((w) => w.contact); }
  private get lane() { return this.g.world.land.roads.nearest(this.g.truck.p.x, this.g.truck.p.z, 60); }
  /** Metres off the edge of the road. */
  get off() {
    const n = this.lane;
    return n ? Math.max(0, n.dist - n.road.half) : 60;
  }
  /** On it, or as good as. */
  get onRoad() { return this.off < 3; }
  get tarmac() {
    const n = this.lane;
    return !!n && n.road.kind !== 'dirt';
  }
  get field() { return this.g.world.land.fieldAt(this.g.truck.p.x, this.g.truck.p.z).type; }
  /** At how many of six spots beside the road, here and a little way on, tall corn stands. */
  get corn() {
    const l = this.g.world.land, p = this.g.truck.p, f = this.g.truck.forward(_d);
    return this.g.world.place.grow[2] < 0.75 ? 0 : [-20, 10, 40].reduce((n, a) => n + [-15, 15].filter((b) => l.field(p.x + f.x * a + f.z * b, p.z + f.z * a - f.x * b) === Field.Corn).length, 0);
  }
  get town() { return hypot(this.g.truck.p.x, this.g.truck.p.z) < 230; }
  get mainStreet() { return paved(this.g.truck.p.x, this.g.truck.p.z); }

  // Who and what is about
  cars(r: number, f: (c: Car) => boolean = () => true) {
    const p = this.g.truck.p;
    return this.g.traffic.cars.reduce((n, c) => n + (c.on && !c.farm && hypot(c.p.x - p.x, c.p.z - p.z) < r && f(c) ? 1 : 0), 0);
  }
  cows(r: number, f: (c: Cow) => boolean = (c) => c.state === 'graze' || c.state === 'run') {
    const p = this.g.truck.p;
    return this.g.cattle.cows.reduce((n, c) => n + (c.on && hypot(c.p.x - p.x, c.p.z - p.z) < r && f(c) ? 1 : 0), 0);
  }
  /** Standing in the road, not beside it. */
  readonly inRoad = (c: Cow) => (c.state === 'graze' || c.state === 'run') && (this.g.world.land.roads.nearest(c.p.x, c.p.z, 9)?.dist ?? 9) < 5;
  /** A cow up there that can be known for one, through the rain too. Far off that takes a storm that can be made out as well: the same air hangs in front of both. */
  readonly aloft = (c: Cow, px = 32) => c.state === 'air' && c.p.y - this.g.world.land.ground(c.p.x, c.p.z) > 5 && (this.seen || hypot(c.p.x - this.g.truck.p.x, c.p.z - this.g.truck.p.z) < 60) && this.up(c.p, 2.4 * c.size, px * this.haze);
  /** A car up there, large enough to be told from everything else that flies about, and through a wet windshield that has to be a good deal larger. */
  readonly flies = (c: Car, at = c.p) => !!(c.ride || c.fly) && this.up(at, c.model.len, 40 * (this.g.inCab ? 1.25 + this.rain : 1 + 0.4 * this.rain));
  /** The one he saw go up is one of these, and still in plain sight. */
  took(kinds: string[]) { return !!this.lifted && kinds.includes(this.lifted.kind) && this.flies(this.lifted); }
  /** People in sight. The mirror leaves them out. */
  folk(r: number) { return this.g.crowd.near(this.g.truck.p.x, this.g.truck.p.z, this.day ? r : Math.min(r, 20), (p) => this.plainly(p, 1.7, 1.7, 48, 1e9)); }
  trees(r: number) {
    let n = 0;
    const p = this.g.truck.p;
    this.g.world.treesNear(p.x, p.z, r, (t) => { if (t.alive && hypot(t.x - p.x, t.z - p.z) < r) n++; });
    return n;
  }
  /** A house in sight that still stands. */
  home(r: number) {
    const p = this.g.truck.p;
    return this.g.world.structures.some((s) => s.kind === 'house' && s.alive > s.parts.length * 0.8 && hypot(s.x - p.x, s.z - p.z) < r && this.plainly(s, 5, 8, 40, 30));
  }
  /** Cars that stand across the road, still to be passed. */
  across(kind: string, r: number) { return this.cars(180, (c) => c.kind === kind && c.state === 'parked' && Math.abs(c.yaw) > 1 && this.ahead(c.p) > 10 && this.there(c.p, 1.8, r, 2)) > 0; }
  /** The car he means is still in the way. */
  get coming() { return !!this.car?.on && this.ahead(this.car.p) > 10 && this.ahead(this.car.p) < 100; }

  // The job
  get job() { return this.g.mission.kind; }
  get stage() { return this.g.stage; }
  /** Times this mission was played before. */
  get n() { return this.g.dealt?.n ?? 0; }
  get place() { return this.g.world.place.id; }
  get mood() { return this.g.mission.mood; }
  get viewers() { return this.g.viewers; }
  get turnTo() { return this.g.hud.turn; }
  get game() { return this.g; }

  /** Whether it is true. */
  ok(id: string) { return (WHEN[id] ?? any)(this); }
  /** Whether it is about this moment, and not something that could be said at any time. */
  apt(id: string) { return (WHEN[id] ?? any) !== any; }
}

type Test = (t: Truth) => boolean;
const any: Test = () => true, never: Test = () => false;
/** What the last seconds were about. */
const struck = (kind: string | string[], more: Test = any): Test => (t) => t.ago('hit') < 2.5 && (typeof kind === 'string' ? t.hit.kind === kind : kind.includes(t.hit.kind)) && more(t);
const hard = (v: number, more: Test = any): Test => (t) => t.ago('hit') < 2.5 && t.hit.speed > v && more(t);
const fell = (kinds: string[], more: Test = any): Test => (t) => t.ago('fell') < 3 && kinds.includes(t.broke.kind) && t.falls(t.broke) && more(t);
const just = (k: string, secs = 3, more: Test = any): Test => (t) => t.ago(k) < secs && more(t);
const lost = (more: Test = any): Test => (t) => !!t.past && !t.past.won && t.past.job === t.game.mission.id && more(t);
/** It has the width of what it is turning into, or nearly. */
const grown = (t: Truth, id: string) => { const r = SHAPES[id as keyof typeof SHAPES].r0; return Math.abs(t.shape.r0 - r) < Math.max(4, r * 0.35); };
/** It has turned into something, far enough to see it, out of something else. */
const became = (id: string, done: number, was: (s: Shape) => boolean = () => true, more: Test = (t) => grown(t, id)): Test => (t) => t.id === id && t.done > done && t.ago('shape') < 16 && was(t.from) && t.outlined(4) && t.alone && more(t);
const kind = (id: FormId, more: Test = any): Test => (t) => t.is(id) && t.clouds && more(t);
/** The sky, at the start of a run. */
const view = (more: Test = any): Test => (t) => t.day && t.clouds && more(t);

/** When each line is true. Lines that say nothing that could be wrong are `any`. The ones a reply belongs to answer for it: see `CALLS`. */
const TABLE: [ids: string, when: Test][] = [
  // Back up
  ['backup_01 backup_02 backup_03 backup_04 backup_05 backup_06 backup_07 backup_08 backup_13 backup_14 backup_15 backup_17 backup_21 backup_22 backup_23 backup_24 backup_27 backup_29 backup_30 backup_31 backup_34 backup_36 backup_37 backup_38 backup_39 backup_40 title_01', any],
  ['backup_09', (t) => t.down && t.gap < 130],
  ['backup_10 backup_18 backup_28 backup_35', (t) => t.rev > 3],
  ['backup_25', (t) => t.rev > 5 && t.health > 35],
  ['backup_12', (t) => t.rev < 4],
  ['backup_16', (t) => t.down && t.closing > 1 && t.drift < 0.08 && t.gap < 280],
  ['backup_19', (t) => t.down && t.gap < 260],
  ['backup_20', (t) => t.off < 1],
  ['backup_26', (t) => t.rev > 4 && t.trees(45) >= 3],
  ['backup_32', (t) => t.down && t.gap < 300],
  ['backup_33', (t) => t.speed < 7],
  // Close
  ['close_01', (t) => t.gap < 45],
  ['close_02', (t) => t.down && t.dist < U.uTShape.value.z + 8],
  ['close_03', (t) => t.gap < 90],
  ['close_04', (t) => t.stage === 2],
  ['close_05 close_10 close_12 close_15', (t) => t.gap < 65],
  ['close_06', (t) => t.flying],
  ['close_07', (t) => t.gap < 120 && t.bold],
  ['close_08 close_13', any],
  ['close_09', (t) => t.gap < 160 && U.uTV.value.z > 0.4],
  ['close_11', just('antenna', 4)],
  ['close_14', just('hood', 4, (t) => t.down && t.gap < 45)],
  ['close_16', (t) => t.gap < 150],
  ['close_17 hit_14', struck('fence')],
  ['close_18', (t) => t.gap < 80],
  // Far off
  ['safe_01', (t) => t.gap > 280 && t.rev > 8],
  ['safe_02 safe_05 safe_06 safe_08', (t) => t.gap > 280],
  ['safe_03', (t) => t.gap > 250 && t.clouds],
  ['safe_09', (t) => t.gap > 420 && t.clouds && t.wall],
  ['safe_04', (t) => t.gap > 340 && t.seen],
  ['safe_07', (t) => t.gap > 280 && t.shape.r0 < 40 && t.seen],
  // The road
  ['left_01 left_02 left_03 left_06', (t) => t.turnTo === 'left'],
  ['left_04 left_05', (t) => t.turnTo === 'left' && t.bend === 'left' && t.onRoad],
  ['right_01 right_02 right_03 right_05 right_06', (t) => t.turnTo === 'right'],
  ['right_04', (t) => t.turnTo === 'right' && t.bend === 'right' && t.onRoad],
  ['haz_turn', (t) => t.turnTo !== null && t.onRoad],
  ['haz_bridge', (t) => t.bridge < 50 && t.onRoad],
  ['haz_bridge_02', (t) => t.bridge < 20 && t.onRoad],
  ['haz_cow', (t) => t.cows(62, (c) => (c.state === 'graze' || c.state === 'run') && t.there(c.p, 1.5, 62)) > 0],
  ['haz_cow_02', (t) => t.cows(90, (c) => t.inRoad(c) && t.there(c.p, 1.5, 60)) >= 2],
  ['haz_cow_air haz_cow_air_02', (t) => t.cows(900, (c) => t.aloft(c, 36)) > 0],
  ['haz_car', (t) => t.coming],
  ['haz_car_02', (t) => t.coming && t.car!.v.length() < 0.8],
  ['haz_car_03 haz_car_04', (t) => t.coming && t.car!.state === 'drive' && t.car!.v.length() > 2],
  ['haz_tractor', (t) => t.coming && t.car!.kind === 'tractor'],
  ['haz_tractor_02', (t) => t.coming && t.car!.kind === 'tractor' && t.car!.v.length() > 0.4 && t.car!.v.length() < 5],
  ['haz_bale', (t) => t.block === 'bale'],
  ['haz_pole', (t) => t.block === 'pole'],
  ['overpass_01', never],
  // Coming down
  ['haz_house haz_house_03', fell(HOMES, (t) => t.broke.storm)],
  ['haz_house_02', fell([...HOMES, 'barn', 'shop', 'church', 'gas'], (t) => t.broke.storm)],
  ['haz_church', fell(['church'], (t) => t.broke.storm)],
  ['haz_tower', fell(['tower'])],
  ['haz_gas', fell(['gas'])],
  ['haz_shop', fell(['shop'])],
  ['ramble_13', fell(['barn'], (t) => t.broke.storm)],
  ['ramble_34', fell(['silo', 'elevator'], (t) => t.broke.storm)],
  ['ramble_19', just('tree', 2.5, (t) => !!t.tree && t.up(t.tree.p, t.tree.long, 30))],
  // Hail and rain
  ['haz_hail', (t) => t.stones >= 7],
  ['haz_hail_03 haz_hail_05', (t) => t.stones >= 9],
  ['haz_hail_09', (t) => t.stones >= 6.5 && t.stones < 8],
  ['haz_hail_02', (t) => t.stones > 0 || t.pellets > 0.3],
  ['haz_hail_04', (t) => t.stones > 3.5 && t.stones < 6],
  ['haz_hail_06', (t) => t.pellets > 0.4],
  ['haz_hail_07', (t) => U.uHailG.value.x > 0.8 && t.day && t.mood !== 'golden' && t.mood !== 'dust' && t.onRoad],
  ['haz_hail_08', (t) => t.pellets > 0.4 && t.game.wx.hailCm < 1.3],
  ['glass_01', just('glass', 4, (t) => t.broken(0.24))],
  ['glass_02', just('glass', 4, (t) => t.broken(0.45))],
  ['rain_01', just('rain', 9, (t) => t.rain > 0.2 && t.rain < 0.65)],
  ['rain_07 rain_08', just('more', 8, (t) => t.rain > t.game.skies.had + 0.2)],
  ['rain_02', (t) => t.rain > 0.9],
  ['rain_03', (t) => t.rain > 0.7 && t.gust > 7],
  ['rain_04', (t) => t.rain > 0.65],
  ['rain_05', (t) => t.rain > 0.25 && U.uSunOut.value > 0.25],
  ['rain_06', (t) => t.bow && t.plain],
  // Hits, and things only just missed
  ['hit_02 hit_03 hit_04 hit_07 hit_08 hit_10 hit_11', hard(4)],
  ['hit_01 hit_05', hard(6)],
  ['hit_09', hard(5, (t) => !t.hit.soft)],
  ['hit_12', hard(4, (t) => t.health > 12)],
  ['hit_13', (t) => t.ago('tear') < 2 || (t.ago('hit') < 2.5 && t.hit.speed > 7)],
  ['hit_06 mail_01 mail_02', struck('mailbox')],
  ['hit_15', struck('tree', (t) => !t.hit.soft)],
  ['hit_16', struck('car')],
  ['hit_17', struck(WALLS)],
  ['hit_18', struck('bale')],
  ['hit_19', struck(['sign', 'billboard'])],
  ['hit_20', struck('pole')],
  ['near_01 near_02 near_03 near_04 near_05 near_06 near_07 near_08', just('near')],
  ['boost_01 boost_02 boost_06', just('boost', 2, (t) => t.rev > 2)],
  ['boost_03 boost_04 boost_05', just('boost', 2)],
  ['hurt_01', (t) => t.health < 68],
  ['hurt_02', (t) => t.health < 48],
  ['fast_01', (t) => t.rev > 26.6 && t.rev < 28.8],
  ['fast_02', (t) => t.rev > 31.1 && t.rev < 33.3],
  // Power
  ['flash_01 flash_04', just('arc', 1.8, (t) => t.arc.seen && t.arc.far < 420 - 180 * t.rain && t.shown(t.arc.x, t.arc.z, 0, 14, 4, 140))],
  ['flash_02', just('arc', 1.8, (t) => t.arc.kind === 'can' && t.arc.storm && t.arc.seen)],
  ['flash_03', just('arc', 1.8, (t) => (t.arc.kind === 'can' || t.arc.kind === 'snap') && t.arc.seen)],
  // On the ground, or not
  ['drop_01', (t) => t.down && t.seen],
  ['drop_02', (t) => (t.game.forming || t.game.tornado.layers.fun < 0.4) && t.offRoad < 80 && t.clouds && t.wall],
  ['drop_03', (t) => t.down && t.shape.r0 > 30 && t.bold],
  ['dying_01', (t) => t.game.tornado.want < 0.5 && t.game.tornado.strength < 0.85 && t.bold],
  ['where_01', (t) => t.down && t.ours && t.gap < 280 && t.off < 3 && t.seen],
  ['where_02', (t) => t.down && t.offRoad > Math.max(55, t.shape.r0 + 30) && t.under !== Field.Yard && t.seen],
  ['where_03', (t) => t.down && Math.abs(t.game.tornado.x) < 250 && Math.abs(t.game.tornado.z) < 160 && t.seen],
  // The wrong way, off the road, or not at all
  ['forward_01 forward_02 forward_03', (t) => t.toward > 2],
  ['forward_04', (t) => t.toward > 2 && t.gap < 200],
  ['offroad_01', (t) => t.off > 2 && t.field === Field.Wheat],
  ['offroad_02 offroad_06', (t) => t.off > 4],
  ['offroad_03', (t) => t.off > 2 && (t.field === Field.Wheat || t.field === Field.Corn)],
  ['offroad_04', (t) => t.off > 6 && t.off < 55 && t.tarmac],
  ['offroad_05', (t) => t.off > 4 && t.speed > 6],
  ['offroad_07', (t) => t.off > 3 && t.field === Field.Corn && t.game.world.place.grow[2] > 0.75],
  ['offroad_08', (t) => t.off > 4 && t.field === Field.Pasture && t.cows(120, t.isCow) > 0],
  ['stuck_01 stuck_02 stuck_03 backup_11', (t) => t.speed < 2],
  ['stuck_04', (t) => t.speed < 2 && t.game.input.back < 0.2],
  ['stuck_05', (t) => t.speed < 2.5 && t.down && t.closing > 0.5],
  // Filming
  ['shot_01 film_01', (t) => t.framed && t.gap < 420 && t.seen],
  ['film_02', (t) => t.framed && t.askew < 0.16 && t.gap < 420 && t.seen],
  ['shot_02', (t) => t.viewers >= 1e6],
  ['shot_03 lost_01', (t) => !t.framed],
  ['far_01', (t) => t.framed && t.gap > 420 && t.tiny && t.seen],
  // Cows, probes, the trailer
  ['cow_01 cow_02 caught_01 caught_02', just('caught')],
  ['caught_03', just('caught', 3, (t) => t.game.roof.length > 1)],
  ['cow_03', just('shed', 4)],
  ['missed_01', just('landed', 4)],
  ['probe_01 planted_01', just('planted')],
  ['probe_02 gotit_01', just('gotit')],
  ['probe_03 missit_01', just('missit')],
  ['trailer_01', (t) => t.game.trailer.jack > 0.6],
  ['trailer_02', (t) => t.game.trailer.on && t.game.save.help === 'off'],
  ['tow_01 tow_02 tow_03', (t) => t.game.trailer.on],
  // After dark
  ['night_01', (t) => t.night && t.hidden && t.down],
  ['dark_01', (t) => t.night && t.down && t.gap < 260],
  ['dark_02', (t) => t.night && t.down && t.gap < 320 && t.shape.r0 > 35 && t.bold],
  ['dark_03', (t) => t.night && !t.lit],
  ['dark_04', (t) => t.night && t.down && t.gap < 60 && t.facing && t.seen],
  ['night_02', (t) => t.night && t.shape.r0 > 30 && t.flared && t.ago('lit') < 0.7],
  ['lit_01', (t) => t.night && t.glimpsed && t.ago('lit') < 0.7],
  ['lit_02', (t) => t.night && t.glimpsed && t.lit && t.nearer > 8],
  // The finale
  ['anchor_01', (t) => t.stage === 1 && t.game.truck.anchored < 0.5],
  ['anchor_02', (t) => t.stage === 1 && t.game.truck.anchored > 0.5],
  ['anchor_03', (t) => t.stage === 2 && U.uEye.value > 0.4],
  ['rocket_01', (t) => t.stage === 2],
  // The end
  ['win_01 win_02', (t) => t.game.mission.reverseOnly],
  ['win_03 win_04 win_06 win_07 dana_win dana_win_02 dana_win_03', any],
  ['win_05', (t) => t.game.tally.hits <= 2 && t.health > 60],
  ['lose_01 lose_04 lose_05 lose_07 dana_lose', (t) => t.why === 'caught'],
  ['lose_02 lose_03 dana_lose_03', any],
  ['lose_06', (t) => t.job === 'cows'],
  ['lose_08', (t) => t.why === 'truck'],
  ['lose_09', (t) => t.why === 'radar'],
  ['lose_10', (t) => t.why === 'probes'],
  ['dana_lose_02', (t) => t.why === 'caught' && t.game.truck.upright < -0.2],
  // The briefings
  ['m1_dana', (t) => t.game.mission.reverseOnly && t.gap > 134 && t.gap < 172],
  ['m1_dana_2', (t) => /gas station/.test(t.game.mission.goal) && t.n > 0],
  ['m1_dana_3', (t) => t.down && t.shape.ground > 0.7],
  ['m1_weed', (t) => t.game.mission.reverseOnly],
  ['m1_weed_2', (t) => /gas station/.test(t.game.mission.goal) && t.past?.job === t.game.mission.id && t.past.place === t.place && t.wasGas],
  ['m2_dana', (t) => t.viewers < 6],
  ['m2_dana_2', (t) => t.viewers > 6 && t.viewers < 13],
  ['m2_dana_3 m2_weed m2_weed_2 m3_earl m4_dana m4_dana_2 m4_dana_3 m4_weed_2 m5_dana m5_dana_2 m5_dana_3 m5_weed m5_weed_2 m7_dana_3 m8_dana_2 m8_dana_3 m8_weed', any],
  ['m3_earl_3', (t) => t.mood !== 'night' && t.mood !== 'dawn'],
  ['m3_earl_2 m3_weed', (t) => t.cows(900, (c) => t.aloft(c)) > 1],
  ['m3_weed_2', (t) => t.game.coming],
  ['m4_weed', (t) => !t.game.save.best.trailer],
  ['m6_weed', (t) => t.cars(130, t.inRow) > 1],
  ['m6_dana', (t) => t.game.mission.parked >= 5 && t.cars(150, (c) => c.state === 'parked') > 2 && t.cars(130, t.inRow) > 0],
  ['m6_weed_2', (t) => t.cars(150, (c) => c.state === 'parked' && t.inRow(c)) > 1],
  ['m6_dana_2', (t) => t.game.mission.parked >= 3],
  ['m6_dana_3', (t) => t.game.mission.traffic >= 4 && t.game.mission.oncoming >= 3],
  ['m7_dana', (t) => t.night && t.game.mission.rain >= 0.6],
  ['m7_dana_2', (t) => t.night && !t.seen && !t.glimpsed],
  ['m7_weed', (t) => t.night && t.game.mission.bolts < 7],
  ['m7_weed_2', (t) => t.night && t.hidden],
  ['m8_dana m8_weed_2', (t) => t.shape.r0 > 80],
  ['free_dana free_dana_2', (t) => !t.down],
  // Dana along the way
  ['dana_warn_01', (t) => t.down && t.gap < 200],
  ['dana_warn_02', (t) => t.down && t.ago('bend') < 4 && t.gap < 260 && t.seen],
  ['dana_half dana_half_02 dana_half_03', any],
  ['dana_dmg dana_dmg_02', (t) => t.health < 40],
  // While nothing else is going on
  ['ramble_01 ramble_09 ramble_11 ramble_23 ramble_25 ramble_30 ramble_36', (t) => t.seen],
  ['ramble_02', (t) => t.seen && t.mood !== 'dawn'],
  ['ramble_03', (t) => t.subs >= 3],
  ['ramble_04', (t) => t.down && t.gap < 90],
  ['ramble_05', (t) => t.growing > 1 && t.under !== Field.Yard && t.seen],
  ['ramble_06', (t) => t.slot && t.clouds],
  ['ramble_07', (t) => t.down],
  ['ramble_08', (t) => t.down && t.gap < 200],
  ['ramble_10', just('cross', 2.5, (t) => t.gap < 320 && t.seen)],
  ['ramble_12', (t) => t.rev > 2],
  ['ramble_14', just('swing', 4, (t) => t.times('swing', 26) > 1 && t.seen)],
  ['ramble_15 ramble_18 ramble_20 ramble_27 ramble_29 ramble_37 ramble_39 ramble_41 ramble_46', any],
  ['ramble_21', (t) => t.health < 80],
  ['ramble_24', (t) => t.down],
  ['ramble_45', (t) => t.down && t.gap < 330],
  ['ramble_26', (t) => t.down && t.aside > 2.2],
  ['ramble_47', (t) => t.down && t.gap < 330 && t.aside < 0.45],
  ['ramble_48', (t) => t.down && t.day && t.rain > 0.5 && t.veiled],
  ['ramble_16', (t) => t.down && t.gap < 420 && t.rain < 0.4 && t.game.wx.hailing < 0.1 && !t.stones && t.gust < 3 && t.mood !== 'dawn'],
  ['ramble_17', (t) => t.speed < 42 && t.speed > 5],
  ['ramble_22', just('trampoline', 5, (t) => t.game.sights.there)],
  ['ramble_28', (t) => t.shape.dh > 130 && t.seen],
  ['ramble_31', (t) => t.gap < 150],
  ['ramble_32', (t) => t.health < 75],
  ['ramble_33', (t) => t.down && t.gap < 130],
  ['ramble_35', (t) => t.subs >= 2],
  ['ramble_38', (t) => t.clouds],
  ['ramble_40', (t) => t.times('shape', 60) > 1 && t.done > 0.6 && t.outlined(3)],
  ['ramble_42', (t) => t.shape.r0 > 36 && (t.outlined(3) || (t.bold && t.tooWide))],
  ['ramble_43', (t) => t.closing > 1.5 && t.drift < 0.05 && t.gap < 320 && t.seen],
  ['ramble_44', just('inflow', 4, (t) => t.down && t.inflow)],
  // It sprints
  ['lunge_01 lunge_04 lunge_06', (t) => t.rushing],
  ['lunge_02 lunge_03 lunge_05', (t) => t.rushing && t.closing > 0.4],
  // It changes
  ['new_rope_01', became('rope', 0.5, (s) => s.r0 > 13, (t) => t.curved(0.075) && grown(t, 'rope'))],
  ['new_rope_02', (t) => t.done > 0.6 && t.ago('shape') < 16 && t.shape.r0 < 15 && t.shape.r1 < 78 && t.from.r0 > 13 && t.outlined(4)],
  ['new_rope_03', became('rope', 0.65)],
  ['new_trunk_01', became('trunk', 0.7)],
  ['new_trunk_02', became('trunk', 0.7, (s) => s.rope < 36, (t) => t.curved(0.08) && grown(t, 'trunk'))],
  ['new_trunk_03', became('trunk', 0.7, (s) => s.rope < 36, (t) => t.curved(0.11) && grown(t, 'trunk'))],
  ['new_cone_01', became('cone', 0.6, (s) => s.r0 < 18.5)],
  ['new_cone_02', became('cone', 0.7)],
  ['new_stovepipe_01', became('stovepipe', 0.75)],
  ['new_stovepipe_02', became('stovepipe', 0.75, undefined, (t) => t.upright && grown(t, 'stovepipe'))],
  ['new_stovepipe_03', became('stovepipe', 0.82, undefined, (t) => t.upright && grown(t, 'stovepipe'))],
  ['new_drill_01 new_drill_03', became('drill', 0.6, (s) => s.r0 > 18)],
  ['new_drill_02', became('drill', 0.5, (s) => s.spin < 3.4)],
  ['new_multi_01', (t) => t.subs >= 2 && t.ago('shape') < 16 && t.id === 'multi'],
  ['new_multi_02', (t) => t.subs >= 2],
  ['new_multi_03', (t) => t.subs >= 3],
  ['wedge_01', (t) => t.shape.r0 > 95 && t.outlined(2)],
  ['new_wedge_01', became('wedge', 0.35, (s) => s.r0 < 80, any)],
  ['new_wedge_02', (t) => t.shape.r1 * 2 > t.shape.h * 1.5 && t.shape.r0 > 85 && t.outlined(3)],
  ['new_wedge_03', (t) => t.shape.r0 > 70 && t.tooWide],
  ['new_bowl_01', became('bowl', 0.7, (s) => s.r0 < 26 && s.r0 > 17 && s.r1 > 84)],
  ['new_bowl_02', became('bowl', 0.45, (s) => s.r0 < 36, any)],
  ['new_dusty_01 new_dusty_02', became('dusty', 0.7)],
  ['new_landspout_01 new_landspout_02', became('landspout', 0.75)],
  ['new_needle_01', became('needle', 0.7)],
  ['new_needle_02', became('needle', 0.8)],
  ['new_aloft_01', just('lift', 5, (t) => t.ago('lift') > 2 && t.plain)],
  ['new_aloft_02', became('aloft', 0.65)],
  ['twin_01 twin_02 twin_03', (t) => t.twins && t.subs < 2],
  // The cloud
  ['sky_01', (t) => t.form.smooth < 0.4 && t.wall],
  ['sky_07', (t) => t.form.smooth < 0.4 && t.clouds && t.wall],
  ['sky_02 sky_14', kind('mothership', (t) => t.dist > 250)],
  ['sky_03 sky_08', (t) => t.clouds],
  ['sky_06', (t) => t.game.tornado.lowering && t.wall],
  ['sky_09', kind('lp', (t) => t.rain < 0.03 && !t.stones && t.gap > 140 && t.outlined(6))],
  ['sky_10', kind('hp', (t) => t.curtain)],
  ['sky_11', kind('bell', (t) => t.dist > 480 && t.airy)],
  ['sky_12', (t) => t.form.smooth < 0.5 && t.slot],
  ['sky_13', (t) => t.night && t.ago('lit') < 1 && U.uGlow.value.w > 0.2],
  ['sky_05 sky_15', kind('plates', (t) => t.dist > 480 && t.airy)],
  ['bolt_01', just('bolt', 2, (t) => t.bolt < 380)],
  ['bolt_02', just('bolt', 2, (t) => t.bolt < 650)],
  ['bolt_03', just('bolt', 2, (t) => t.bolt < 260)],
  ['side_01', any],
  // People, cows and traffic
  ['jam_01', (t) => t.cars(80, t.isCar) > 1],
  ['jam_02', (t) => t.folk(35) > 0 || t.cars(30, t.isCar) > 0],
  ['jam_03', (t) => t.cars(130, (c) => c.state === 'parked' && t.isCar(c)) > 2],
  ['town_01', (t) => t.mainStreet && t.rev > 3],
  ['town_02', (t) => t.town && t.folk(60) > 0],
  ['town_03', (t) => t.town && t.rev > 3 && t.folk(50) > 0],
  ['folk_01', (t) => t.down && t.gap < 380 && t.folk(55) > 1],
  ['moo_01', (t) => t.down && t.gap < 420 && t.cows(70, t.isCow) > 2],
  ['debris_01', (t) => t.litter(8, 14) && t.litter(2, 26)],
  ['debris_02', (t) => t.litter(1, 70, 14)],
  ['loft_01 loft_03', just('lift-off', 2.5, (t) => t.took(CARS))],
  ['loft_02', just('lift-off', 2.5, (t) => t.took(['pickup', 'semi']))],
  ['loft_04', just('lift-off', 2.5, (t) => t.times('lift-off', 30) > 1 && t.took([...CARS, 'pickup', 'semi']))],
  // The radio. Whoever asks answers for the reply.
  ['rad_01 rad_02 rad_06 rad_10 rad_11', any],
  ['rad_03', any],
  ['rad_04', (t) => t.ago('fence') < 60],
  ['rad_05', (t) => t.down && t.gap < 140],
  ['rad_07', (t) => t.place === 'mulch' && t.ago('shop') < 400],
  ['rad_08', (t) => t.home(260)],
  ['rad_09', (t) => t.growing > 0.8 && t.seen],
  ['rad_12', (t) => t.down && t.gap < 420],
  ['rad_13', (t) => t.health < 70],
  ['rad_14', (t) => ['supercell', 'steel', 'dust', 'green'].includes(t.mood)],
  // Another go
  ['again_01 again_04', lost((t) => t.past!.why === 'caught')],
  ['again_02', lost((t) => t.past!.road === t.game.mission.road && t.past!.place === t.place && t.past!.form === t.game.tornado.kind)],
  ['again_03 again_05 again_10', (t) => t.n > 0],
  ['again_06 again_07 dana_again_01 dana_again_03', lost()],
  ['again_08', lost((t) => t.past!.why === 'caught' || t.past!.why === 'truck')],
  ['again_09', (t) => !!t.past?.won && t.past.job === t.game.mission.id],
  ['dana_again_02', (t) => !!t.past && (t.past.health < 60 || t.past.why === 'caught' || t.past.why === 'truck')],
  // The sky and the place this time
  ['in_dust_01', (t) => t.mood === 'dust' && t.down && t.bold],
  ['in_dust_02', (t) => t.mood === 'dust'],
  ['in_dusk_01', view((t) => t.mood === 'dusk')],
  ['in_dusk_02', (t) => t.mood === 'dusk'],
  ['in_dawn_01 in_dawn_02', (t) => t.mood === 'dawn'],
  ['in_night_01', (t) => t.night],
  ['in_green_01', view((t) => t.mood === 'green')],
  ['in_road_01', (t) => t.fresh],
  ['in_road_02 in_road_dana_01', (t) => t.other],
  ['in_road_03', (t) => t.n > 0],
  ['in_lp_01', view((t) => t.is('lp') && t.rain < 0.02 && !t.stones && t.dist > 220 && t.outlined(4))],
  ['in_hp_01', (t) => t.is('hp') && t.down && t.veiled],
  ['in_mothership_01 in_mothership_02', view((t) => t.is('mothership') && t.dist > 220)],
  ['in_plates_01', view((t) => t.is('plates') && t.dist > 480 && t.airy)],
  ['in_bell_01', view((t) => t.is('bell') && t.dist > 480 && t.airy)],
  ['in_classic_01', view((t) => t.is('classic') && t.slot && t.wall)],
  ['in_caprock_01', (t) => t.place === 'caprock' && t.day],
  ['in_panhandle_01', (t) => t.place === 'panhandle' && t.down && t.seen],
  ['in_flint_01', (t) => t.place === 'flint' && t.day],
  ['in_sandhills_01', (t) => t.place === 'sandhills'],
  ['in_corn_01', (t) => t.place === 'corn' && t.corn > 3],
  ['in_pines_01', (t) => t.place === 'pines' && t.behind],
  ['in_badlands_01', (t) => t.place === 'badlands'],
  // Surprises
  ['ev_flying_01 ev_flying_02', (t) => t.cars(900, (c) => !!c.fly && t.flies(c)) > 0],
  ['ev_herd_01 ev_herd_02', (t) => t.cows(130, (c) => t.inRoad(c) && t.ahead(c.p) > 8 && t.there(c.p, 1.5, 62)) > 2],
  ['ev_block_01 ev_block_02', (t) => t.across('police', 105)],
  ['ev_semi_01', (t) => t.across('semi', 125)],
  ['ev_rush_01', (t) => t.cars(200, (c) => c.state === 'drive' && c.dir === -t.game.mission.dir && t.ahead(c.p) > 10 && t.there(c.p, 1.5, 110)) > 1],
  ['ev_gone_01', (t) => t.game.tornado.want < 0.5 && t.game.tornado.strength < 0.32 && t.hidden],
  ['ev_back_01', just('back', 6, (t) => t.down && t.gap < t.left)],
  ['ev_wrap_01', (t) => t.game.light.veil > 0.5 && t.hidden],
  ['ev_core_01 ev_core_02', (t) => t.game.skies.id === 'core' && t.stones > 0 && t.game.wx.hailing > 0.75],
  // The first of them is well on its way by then.
  ['ev_lines_01', (t) => t.times('pole', 6) > Math.max(1, t.times('pole', 1))],
  ['ev_bolts_01', (t) => t.times('bolt', 5) > 1],
  ['ev_crate_01', any],
  ['ev_rfd_01', (t) => t.gust > 9],
  ['ev_rfd_02', (t) => t.gust > 9 && Math.abs(Math.sin(Math.atan2(U.uGust.value.x, U.uGust.value.y) - t.game.truck.heading)) > 0.6],
];
export const WHEN: Record<string, Test> = Object.fromEntries(TABLE.flatMap(([ids, when]) => ids.split(' ').map((id) => [id, when])));

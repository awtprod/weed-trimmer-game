import * as THREE from 'three';
import { clamp, damp, hypot } from '../core/math';
import { Hailstones, truckTop } from '../storm/hail';
import type { FormId } from '../storm/forms';
import type { MoodId } from '../storm/moods';
import { U } from '../storm/shared';
import { storm, under } from '../storm/state';
import type { Game } from './game';

export type SkyId = 'drops' | 'shower' | 'pour' | 'sheets' | 'pea' | 'golf' | 'base' | 'soft' | 'core' | 'cover' | 'dry' | 'sun';
interface Spell {
  /** Shown when it starts, and what is shown instead if it was raining before. */
  title: string;
  wet?: string;
  rain: number;
  /** How thick the small stones are in the air, and how big stones are, cm. Among big ones there are always small ones too. */
  hail: number;
  cm: number;
  /** Big stones a second around you. */
  stones?: number;
  /** How far it closes the view in. */
  veil?: number;
  /** Wind blowing through it, m/s. */
  wind?: number;
  /** How far from its middle it reaches, metres. */
  r: number;
}
const SPELL: Record<SkyId, Spell> = {
  drops: { title: 'First fat drops', wet: '', rain: 0.4, hail: 0, cm: 1, r: 330 },
  shower: { title: 'Rain moving in', wet: 'Heavier rain', rain: 0.75, hail: 0, cm: 1, veil: 0.2, r: 430 },
  pour: { title: 'Downpour', rain: 1, hail: 0, cm: 1, veil: 0.55, r: 520 },
  sheets: { title: 'Rain blowing sideways', rain: 1, hail: 0, cm: 1, veil: 0.44, wind: 17, r: 480 },
  pea: { title: 'Pea-size hail', rain: 0.5, hail: 1, cm: 1, r: 330 },
  cover: { title: 'Hail is covering the road', rain: 0.8, hail: 1, cm: 1.6, veil: 0.2, r: 390 },
  // Little rain among the big ones, or nobody could tell which is which.
  golf: { title: 'Golf ball hail', rain: 0.1, hail: 0.4, cm: 4.4, stones: 360, r: 340 },
  base: { title: 'Baseball hail', rain: 0.05, hail: 0.14, cm: 7.2, stones: 280, r: 320 },
  soft: { title: 'Softball hail. Mind the glass', rain: 0, hail: 0.05, cm: 10.5, stones: 180, r: 300 },
  /** All of it at once. */
  core: { title: 'Hail core', rain: 0.45, hail: 1, cm: 7.2, stones: 340, veil: 0.2, r: 420 },
  /** Nothing falls. Behind most storms this is where the dry air comes round and lets the sun in. */
  dry: { title: '', rain: 0, hail: 0, cm: 1, r: 0 },
  sun: { title: 'Rain with the sun out', rain: 0.6, hail: 0, cm: 1, r: 430 },
};
/** What each kind of storm throws. Dry ones hardly rain and still drop the biggest hail; wet ones pour. The others let you out into the clear in between. */
const DRY: SkyId[] = ['drops', 'golf', 'dry', 'soft', 'pea', 'base'], WET: SkyId[] = ['pour', 'sheets', 'cover', 'shower', 'golf', 'pour'], MIX: SkyId[] = ['drops', 'golf', 'shower', 'dry', 'base', 'pea', 'pour', 'dry', 'cover', 'sheets', 'dry', 'soft'];
const FORM: Partial<Record<FormId, SkyId[]>> = { lp: DRY, hp: WET };
/** How each kind of storm keeps you company between the bands: its share of the usual drizzle, seconds until the next one (at least, and up to so many more), how far its own rain closes round the tornado, its wind, and how hazy the air is. */
const HABIT: Record<FormId, { wet: number; lull: [number, number]; wrap: number; wind: number; haze: number }> = {
  classic: { wet: 1, lull: [7, 8], wrap: 0, wind: 1, haze: 1 }, lp: { wet: 0, lull: [11, 12], wrap: 0, wind: 0.85, haze: 0.55 }, hp: { wet: 1.7, lull: [4, 5], wrap: 0.46, wind: 1.4, haze: 1.5 },
  mothership: { wet: 0.7, lull: [8, 9], wrap: 0, wind: 1.1, haze: 0.9 }, plates: { wet: 0.5, lull: [8, 9], wrap: 0, wind: 1, haze: 0.8 }, bell: { wet: 0.4, lull: [8, 10], wrap: 0, wind: 1, haze: 0.8 },
};
const smooth = (a: number, b: number, v: number) => { const q = clamp((v - a) / (b - a), 0, 1); return q * q * (3 - 2 * q); };
/** A band under way: what it is made of, the way it comes from, how far off its middle still is that way, and how fast it comes: `rush` as far as `near`, `v` from there. `grow` is how many seconds it takes to come on. */
interface Way { s: Spell; x: number; z: number; at: number; v: number; near: number; rush: number; grow: number }

/** The weather over a run: it changes every so often, rain to hail to nothing and back, and leaves its marks on the road and the truck. */
export class Skies {
  private list: SkyId[] = [];
  private at = 0;
  private left = 0;
  private lull = true;
  private now: Spell | null = null;
  private forced: { s: Spell; t: number } | null = null;
  /** The bands of storm.bands, in the same order. */
  private way: (Way | null)[] = [null, null];
  /** What comes next and how long it will stay. */
  private next: SkyId = 'dry';
  private stay = 15;
  private form: FormId = 'classic';
  private live = false;
  /** How far the clear slot has come over the truck, 0..1. */
  open = 0;
  private blow = new THREE.Vector2();
  private cost = 0;
  private wet = 0;
  /** The drizzle between the bands right now, below zero before the first of it, and how far rain has closed round the tornado: by itself, and because something sent it, 0..1. */
  private drip = -1;
  private rap = 0;
  private close = 0;
  /** How much it rained when the last of these began. */
  had = 0;
  readonly stones: Hailstones;
  /** What the surprises want on top: rain wrapping round. */
  murk = 0;
  /** What has come over so far, for the tests. */
  readonly done: SkyId[] = [];
  id: SkyId | '' = '';

  constructor(private g: Game) {
    const land = g.world.land;
    this.stones = new Hailstones(g.world.scene, (x, z) => land.ground(x, z), (x, z) => !!land.roads.nearest(x, z, 4.6), g.wx.big);
    this.stones.onHit = (at, cm, where, dist, local) => this.land(at, cm, where, dist, local);
  }

  start(on: boolean, form: FormId, mood: MoodId, first: boolean) {
    this.stop();
    this.live = on;
    this.turn(form, mood, first);
    this.left = 9 + Math.random() * 7;
    this.wet = this.g.light.mood.wet;
    if (on) this.send();
  }
  /** The parent storm is of this kind from now on. */
  turn(form: FormId, mood: MoodId = this.g.light.id, first = false, now = true) {
    const l = [...(FORM[form] ?? MIX)];
    // The first time through it builds up in order. After that it comes as it comes, only never straight into the worst.
    if (!first) for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; }
    if (l[0] === 'soft' || l[0] === 'dry') l.push(l.shift()!);
    if ((mood === 'golden' || mood === 'dawn') && form !== 'hp') l.splice(first ? 1 : Math.floor(Math.random() * 3), 0, 'sun');
    this.list = mood === 'dust' ? l.filter((q) => q !== 'cover' && q !== 'pour') : l;
    this.at = 0;
    this.form = form;
    this.g.light.lean({ air: HABIT[form].haze }, now);
  }
  /** Picks what comes next and sets it off out of the core, so that its edge gets to the truck when this lull is over. It comes over the road from there and draws back into the rain on that side ahead of the storm, so it never leaves it. */
  private send() {
    this.next = this.list[this.at++ % this.list.length];
    this.stay = 13 + Math.random() * 9;
    const s = SPELL[this.next];
    if (!s.r) return;
    const v = (1.8 * s.r) / this.stay;
    this.roll(s, 0.9 * s.r + v * this.left, v, v, 5);
  }
  private roll(s: Spell, at: number, v: number, rush: number, grow: number) {
    const e = U.uRainDir.value, B = storm.bands;
    // In place of the fainter of the two there are.
    if (B[1].k * B[1].r <= B[0].k * B[0].r) { B.reverse(); this.way.reverse(); }
    this.way[0] = { s, x: e.x * 0.62 + e.y * 0.78, z: e.y * 0.62 - e.x * 0.78, at, v, near: 0.5 * s.r, rush, grow };
    Object.assign(B[0], { r: s.r, rain: s.rain, hail: Math.max(s.hail, s.stones ? 0.9 : 0), cm: s.cm, k: 0 });
  }
  /** Moves the bands along and says which one is over the truck, and how much of it. */
  private pass(dt: number) {
    const tr = this.g.truck.p, e = U.uRainDir.value;
    let over = 0, s: Spell | null = null;
    this.way.forEach((w, i) => {
      const b = storm.bands[i];
      const u = U.uBand.value[i];
      if (!w) { b.r = b.k = 0; return void u.set(0, 0, 0, 0); }
      w.at -= (w.at > w.near ? w.rush : w.v) * dt;
      // Once it is past it rains itself out.
      const past = w.at < -0.95 * b.r;
      b.k = clamp(b.k + (past ? -dt / 6 : dt / w.grow), 0, 1);
      if (past && b.k <= 0) { this.way[i] = null; b.r = 0; return void u.set(0, 0, 0, 0); }
      // It comes from the back of the core, over the truck, and off to the side it came from.
      const by = 0.62 * (Math.sqrt(w.at * w.at + 6400) - 80), to = 0.78 * w.at;
      b.x = tr.x + e.x * by + e.y * to;
      b.z = tr.z + e.y * by - e.x * to;
      u.set(b.x, b.z, b.r, Math.max(b.rain, b.hail * 0.6) * b.k * (1 - smooth(0.05, 0.6, U.uEye.value)));
      const k = under(b, tr.x, tr.z);
      if (k > over) { over = k; s = w.s; }
    });
    return { over, s: s as Spell | null };
  }
  stop() {
    this.live = false;
    this.now = this.forced = null;
    this.lull = true;
    this.at = this.murk = this.cost = this.open = 0;
    this.way = [null, null];
    for (const b of storm.bands) b.r = b.k = 0;
    this.drip = -1;
    this.rap = this.close = 0;
    storm.zone = 'inflow';
    storm.drizzle = storm.wrap = 0;
    this.g.light.open = 0;
    this.id = '';
    this.done.length = 0;
    this.stones.clear();
    U.uHailG.value.set(0, 1);
    U.uBow.value = 0;
  }
  /** Something sent this on purpose, for a while. */
  force(id: SkyId, t: number, quiet = false) {
    const s = SPELL[id];
    this.forced = { s, t };
    // It builds up beside the truck and is over it within two or three seconds.
    if (s.r) this.roll(s, 1.3 * s.r, (1.1 * s.r) / t, (0.8 * s.r) / 2.4, 2.4);
    this.id = id;
    if (!quiet) this.g.ui.pop(SPELL[id].title, '#a9c7ff');
  }

  update(dt: number) {
    const g = this.g, m = g.mission, wx = g.wx;
    if (this.live && g.phase === 'play' && !this.forced && (this.left -= dt) <= 0) {
      const H = HABIT[this.form];
      if ((this.lull = !this.lull)) {
        this.now = null;
        this.left = H.lull[0] + Math.random() * H.lull[1];
        this.id = '';
        this.send();
      } else {
        this.id = this.next;
        this.now = SPELL[this.id];
        this.left = this.stay;
        this.cost = 0;
        this.done.push(this.id);
        // Out from under the rain into the clear air behind the storm.
        const s = this.now, dry = (this.had = wx.raining) < 0.02, title = this.id === 'dry' && g.tornado.form.cut > 0.4 ? 'Clear slot' : dry ? s.title : s.wet ?? s.title;
        if (title) g.ui.pop(title, '#a9c7ff');
        // He says so once it comes down.
        if (s.hail > 0.3 || s.stones) g.soon('haz_hail', s.stones ? 4 : 3, 1.6, 7);
        else if (s.rain > 0.35) {
          if (dry) g.truth.note('rain');
          else if (s.rain > this.had + 0.25) g.truth.note('more');
          g.soon('rain', 2, 2.2, 7);
        }
      }
    }
    if (this.forced && (this.forced.t -= dt) <= 0) {
      const w = this.way.find((q) => q?.s === this.forced?.s);
      if (w) w.v = w.rush = 60;
      this.forced = null;
      this.id = '';
      this.cost = 0;
    }
    const { over, s: here } = this.pass(dt), t = g.tornado, tr = g.truck, H = HABIT[this.form], mood = g.light.mood;
    // Inside the eye the air is clear.
    const eye = U.uEye.value > 0.3, s = eye || over < 0.02 ? null : here, dx = tr.p.x - t.x, dz = tr.p.z - t.z, d = hypot(dx, dz) || 1;
    // When filming, or towing, the view matters more than the weather.
    const film = m.kind === 'film' ? 0.5 : 1;
    // Between the bands there is a drizzle at most, except under a storm that is all rain. Its own rain comes round the tornado and goes again.
    const base = eye || this.id === 'dry' ? 0 : this.live ? Math.min(0.9, m.rain * m.rain * 0.8 * H.wet + (this.form === 'hp' ? 0.12 : 0)) : m.rain;
    const wave = smooth(-0.1, 0.9, Math.sin(g.time * 0.23) + 0.5 * Math.sin(g.time * 0.41 + 1)), wrap = this.live ? H.wrap * wave * t.strength * t.layers.fun : 0;
    const veil = eye ? 0 : Math.max(this.murk ? 1 : 0, (s?.veil ?? 0) * over * film, wrap * film);
    // None of this may come or go from one moment to the next: the radar shows all of it at once.
    this.drip = this.drip < 0 ? base : damp(this.drip, base, 0.7, dt);
    this.rap = damp(this.rap, wrap, 0.7, dt);
    this.close = clamp(this.close + (this.murk > 0 && !eye ? dt / 3.5 : -dt / 5), 0, 1);
    const shut = 0.95 * smooth(0, 1, this.close);
    storm.drizzle = this.drip;
    storm.at.x = tr.p.x;
    storm.at.z = tr.p.z;
    storm.wrap = Math.max(this.rap, shut);
    // It never sets in or lets up from one moment to the next.
    wx.rainAmount = damp(wx.rainAmount, Math.max(this.drip, s ? s.rain * over : 0, shut), 1.6, dt);
    wx.hailAmount = damp(wx.hailAmount, s ? s.hail * over : this.live ? 0 : m.hail, 1.6, dt);
    wx.hailCm = damp(wx.hailCm, s && s.hail && !s.stones ? s.cm : 1.7, 3, dt);
    this.stones.cm = s?.cm ?? 4;
    this.stones.rate = (s?.stones ?? 0) * over;
    g.light.veil = damp(g.light.veil, veil, 0.7, dt);
    // The clear slot: dry air from behind the storm, the sun on the road, a wind that has gone round to the other side.
    const slot = !eye && ((this.id === 'dry' && t.form.cut > 0.4) || this.surging);
    this.open = damp(this.open, slot ? 1 : 0, 0.55, dt);
    g.light.open = this.open * (1 - g.light.veil);
    storm.zone = this.close > 0.4 || this.rap > 0.3 ? 'wrap' : s && over > 0.35 ? (s.hail > 0.3 || s.stones ? 'hail' : 'rain') : slot ? 'slot' : 'inflow';
    // On the clear side the air on the ground runs in toward the storm. Under a band it comes out of it, and from the slot it comes round behind the tornado.
    {
      const w = hypot(mood.wind[0], mood.wind[1]) * H.wind, far = clamp(1.4 - d / 900, 0.4, 1), W = U.uWind.value, o = this.way.find((q) => q?.s === s);
      let ax = -dx / d, az = -dz / d, v = w * 0.9 + 4.5 * t.strength * far;
      if (s && o) { ax = ax * (1 - over) - o.x * over; az = az * (1 - over) - o.z * over; v = w * 1.2 + 2; }
      else if (slot) { ax = (dx * 0.55 + dz * 0.84) / d; az = (dz * 0.55 - dx * 0.84) / d; v = w + 7; }
      if (g.phase !== 'title') W.set(damp(W.x, ax * v, 0.7, dt), damp(W.y, az * v, 0.7, dt));
      if (s?.wind && o && this.blow.lengthSq() < 1) this.blow.set(-o.x * s.wind, -o.z * s.wind);
    }
    if (this.blow.lengthSq() > 1 && !this.surging) {
      const k = s?.wind ? 1 + 0.35 * Math.sin(g.time * 1.7) + 0.2 * Math.sin(g.time * 4.3) : 0, v = U.uGust.value;
      v.set(damp(v.x, this.blow.x * k, 1.4, dt), damp(v.y, this.blow.y * k, 1.4, dt));
      if (!s?.wind && v.lengthSq() < 0.2) { v.set(0, 0); this.blow.set(0, 0); }
    }
    // Roads soak in seconds and dry over minutes. Small hail lies white for a while.
    const r = wx.rainAmount, to = Math.max(mood.wet, r > 0.05 ? clamp(0.3 + r, 0, 1) : 0);
    this.wet += (to - this.wet) * Math.min(1, dt * (to > this.wet ? 0.06 + 0.3 * r : 0.012));
    U.uWet.value = this.wet;
    const h = U.uHailG.value, fall = Math.min(1, wx.hailAmount) * (s?.stones && s.hail < 1 ? 0.03 : 0.075);
    h.x = clamp(h.x + (fall - 0.012 * h.x) * dt, 0, 1);
    h.y = damp(h.y, wx.hailCm, 0.3, dt);
    U.uBow.value = damp(U.uBow.value, clamp(mood.sunOut * 3, 0, 1) * clamp(r * 2.5, 0, 1) * (1 - g.light.veil), 0.4, dt);
    const b = g.hero.body.matrixWorld;
    this.inv.copy(b).invert();
    g.cam.getWorldDirection(this.dir);
    wx.truck(this.inv, b, this.dir);
    this.stones.update(dt, g.cam.position, this.dir, { inv: this.inv, world: b, vx: tr.v.x, vz: tr.v.z });
  }
  /** The downdraft surprise is using the wind. */
  surging = false;
  private readonly inv = new THREE.Matrix4();
  private readonly dir = new THREE.Vector3();

  private land(at: THREE.Vector3, cm: number, where: 'truck' | 'road' | 'ground', dist: number, p: THREE.Vector3) {
    const g = this.g;
    if (where !== 'truck') {
      g.snd.stone(cm, false, dist);
      if (where === 'road' && dist < 24) g.wx.burst(U.uWet.value > 0.4 ? 'drops' : 'ice', cm > 5 ? 5 : 3, at.x, at.y + 0.03, at.z, 1.6, 1.6);
      // It tears up grass, and no more. Dust would hang in the air in front of the storm, puff by puff.
      else if (cm > 4 && dist < 18 && Math.random() < 0.4) g.wx.burst(U.uWet.value > 0.5 ? 'mud' : 'leaf', 3, at.x, at.y + 0.05, at.z, 1.1, 1.5, 0, 0, 0.4);
      return;
    }
    const cab = g.inCab, tr = g.truck;
    g.snd.stone(cm, true, 0);
    g.hero.pits = Math.min(1, g.hero.pits + cm * cm * 0.0011);
    g.wx.burst('ice', 6, at.x, at.y + 0.04, at.z, 2, 2.2, tr.v.x, tr.v.z);
    // On the glass it leaves a star, and a big one leaves a big star.
    if (p.z > 0.78 && p.z < 1.17 && cm > 3) {
      g.shield.star(0.5 + p.x / 1.96, (truckTop(p.z) - 0.74) / 0.47, cm);
      g.cracked();
      g.snd.crash(0.25, 'glass');
      g.shake(cab ? 0.16 : 0.06);
    } else g.shake(cab ? cm * 0.009 : cm * 0.004);
    const c = 0.022 * Math.max(0, cm - 2.5) ** 1.35;
    if (this.cost < 9) {
      this.cost += c;
      g.pelt(c);
    }
  }
}

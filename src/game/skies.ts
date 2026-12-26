import * as THREE from 'three';
import { clamp, damp } from '../core/math';
import { Hailstones, truckTop } from '../storm/hail';
import type { FormId } from '../storm/forms';
import type { MoodId } from '../storm/moods';
import { U } from '../storm/shared';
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
}
const SPELL: Record<SkyId, Spell> = {
  drops: { title: 'First fat drops', wet: '', rain: 0.4, hail: 0, cm: 1 },
  shower: { title: 'Rain moving in', wet: 'Heavier rain', rain: 0.75, hail: 0, cm: 1, veil: 0.16 },
  pour: { title: 'Downpour', rain: 1, hail: 0, cm: 1, veil: 0.55 },
  sheets: { title: 'Rain blowing sideways', rain: 1, hail: 0, cm: 1, veil: 0.44, wind: 17 },
  pea: { title: 'Pea-size hail', rain: 0.5, hail: 1, cm: 1 },
  cover: { title: 'Hail is covering the road', rain: 0.8, hail: 1, cm: 1.6, veil: 0.2 },
  // Little rain among the big ones, or nobody could tell which is which.
  golf: { title: 'Golf ball hail', rain: 0.1, hail: 0.4, cm: 4.4, stones: 360 },
  base: { title: 'Baseball hail', rain: 0.05, hail: 0.14, cm: 7.2, stones: 280 },
  soft: { title: 'Softball hail. Mind the glass', rain: 0, hail: 0.05, cm: 10.5, stones: 180 },
  /** All of it at once. */
  core: { title: 'Hail core', rain: 0.45, hail: 1, cm: 7.2, stones: 340, veil: 0.2 },
  dry: { title: '', rain: 0, hail: 0, cm: 1 },
  sun: { title: 'Rain with the sun out', rain: 0.6, hail: 0, cm: 1 },
};
/** What each kind of storm throws. Dry ones hardly rain and still drop the biggest hail; wet ones pour. */
const DRY: SkyId[] = ['drops', 'golf', 'dry', 'soft', 'pea', 'base'], WET: SkyId[] = ['pour', 'sheets', 'cover', 'shower', 'golf', 'pour'], MIX: SkyId[] = ['drops', 'golf', 'shower', 'base', 'pea', 'pour', 'cover', 'dry', 'sheets', 'soft'];
const FORM: Partial<Record<FormId, SkyId[]>> = { lp: DRY, hp: WET };

/** The weather over a run: it changes every so often, rain to hail to nothing and back, and leaves its marks on the road and the truck. */
export class Skies {
  private list: SkyId[] = [];
  private at = 0;
  private left = 0;
  private lull = true;
  private now: Spell | null = null;
  private forced: { s: Spell; t: number } | null = null;
  private live = false;
  private blow = new THREE.Vector2();
  private cost = 0;
  private wet = 0;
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
    const l = [...(FORM[form] ?? MIX)];
    // The first time through it builds up in order. After that it comes as it comes, only never straight into the worst.
    if (!first) for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; }
    if (l[0] === 'soft' || l[0] === 'dry') l.push(l.shift()!);
    if ((mood === 'golden' || mood === 'dawn') && form !== 'hp') l.splice(first ? 1 : Math.floor(Math.random() * 3), 0, 'sun');
    this.list = mood === 'dust' ? l.filter((q) => q !== 'cover' && q !== 'pour') : l;
    this.left = 9 + Math.random() * 7;
    this.wet = this.g.light.mood.wet;
  }
  stop() {
    this.live = false;
    this.now = this.forced = null;
    this.lull = true;
    this.at = this.murk = this.cost = 0;
    this.id = '';
    this.done.length = 0;
    this.stones.clear();
    U.uHailG.value.set(0, 1);
    U.uBow.value = 0;
  }
  /** Something sent this on purpose, for a while. */
  force(id: SkyId, t: number, quiet = false) {
    this.forced = { s: SPELL[id], t };
    this.id = id;
    if (!quiet) this.g.ui.pop(SPELL[id].title, '#a9c7ff');
  }

  update(dt: number) {
    const g = this.g, m = g.mission, wx = g.wx;
    if (this.live && g.phase === 'play' && !this.forced && (this.left -= dt) <= 0) {
      if ((this.lull = !this.lull)) {
        this.now = null;
        this.left = 6 + Math.random() * 9;
        this.id = '';
      } else {
        this.id = this.list[this.at++ % this.list.length];
        this.now = SPELL[this.id];
        this.left = 13 + Math.random() * 9;
        this.cost = 0;
        this.done.push(this.id);
        const s = this.now, dry = (this.had = wx.raining) < 0.02, title = dry ? s.title : s.wet ?? s.title, a = Math.random() * 6.283;
        if (title) g.ui.pop(title, '#a9c7ff');
        this.blow.set(Math.cos(a), Math.sin(a)).multiplyScalar(s.wind ?? 0);
        // He says so once it comes down.
        if (s.hail > 0.3 || s.stones) g.soon('haz_hail', s.stones ? 4 : 3, 1, 7);
        else if (s.rain > 0.35) {
          if (dry) g.truth.note('rain');
          else if (s.rain > this.had + 0.25) g.truth.note('more');
          g.soon('rain', 2, 1.5, 7);
        }
      }
    }
    if (this.forced && (this.forced.t -= dt) <= 0) { this.forced = null; this.id = ''; this.cost = 0; }
    // Inside the eye the air is clear.
    const s = U.uEye.value > 0.3 ? SPELL.dry : this.forced?.s ?? this.now;
    // When filming, or towing, the view matters more than the weather.
    const film = m.kind === 'film' ? 0.5 : 1;
    wx.rainAmount = Math.max(s ? s.rain : m.rain, this.murk ? 0.95 : 0);
    wx.hailAmount = s ? s.hail : m.hail;
    wx.hailCm = damp(wx.hailCm, s && s.hail && !s.stones ? s.cm : 1.7, 3, dt);
    this.stones.cm = s?.cm ?? 4;
    this.stones.rate = s?.stones ?? 0;
    g.light.veil = damp(g.light.veil, Math.max(this.murk ? 1 : 0, (s?.veil ?? 0) * film), 0.7, dt);
    if (this.blow.lengthSq() > 1 && !this.surging) {
      const k = s?.wind ? 1 + 0.35 * Math.sin(g.time * 1.7) + 0.2 * Math.sin(g.time * 4.3) : 0, v = U.uGust.value;
      v.set(damp(v.x, this.blow.x * k, 1.4, dt), damp(v.y, this.blow.y * k, 1.4, dt));
      if (!s?.wind && v.lengthSq() < 0.2) { v.set(0, 0); this.blow.set(0, 0); }
    }
    // Roads soak in seconds and dry over minutes. Small hail lies white for a while.
    const mood = g.light.mood, r = wx.rainAmount, to = Math.max(mood.wet, r > 0.05 ? clamp(0.3 + r, 0, 1) : 0);
    this.wet += (to - this.wet) * Math.min(1, dt * (to > this.wet ? 0.06 + 0.3 * r : 0.012));
    U.uWet.value = this.wet;
    const h = U.uHailG.value, fall = Math.min(1, wx.hailAmount) * (s?.stones && s.hail < 1 ? 0.03 : 0.075);
    h.x = clamp(h.x + (fall - 0.012 * h.x) * dt, 0, 1);
    h.y = damp(h.y, wx.hailCm, 0.3, dt);
    U.uBow.value = damp(U.uBow.value, clamp(mood.sunOut * 3, 0, 1) * clamp(r * 2.5, 0, 1) * (1 - g.light.veil), 0.4, dt);
    const tr = g.truck, b = g.hero.body.matrixWorld;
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

import * as THREE from 'three';
import type { Music, Sound } from '../audio/engine';
import type { Voice } from '../audio/voice';
import type { Action, Input } from '../core/input';
import { FORMS, type FormId } from '../storm/forms';
import { PLACES, type PlaceId } from '../world/places';
import { windAt } from '../world/debris';
import { puddleAt } from '../world/terrain';
import { clamp, damp, hypot, lerp, sat, smooth, TAU, wrapAngle } from '../core/math';
import { Save, store } from '../core/save';
import type { Weather } from '../storm/fx';
import type { Lighting } from '../storm/moods';
import { through } from '../render/steady';
import type { ArcKind } from '../storm/arcs';
import { funnelAt, U } from '../storm/shared';
import { SHINE } from '../storm/shine';
import { storm as weather } from '../storm/state';
import { SHAPES, ShapeId, Tornado } from '../storm/tornado';
import { dip } from '../storm/survey';
import type { Gesture } from '../chars/person';
import type { CarKind } from '../vehicle/cars';
import { CAB } from '../vehicle/cab';
import { Hero, PAINTS } from '../vehicle/hero';
import { Mesher } from '../vehicle/mesher';
import { BASE_SPEC, Controls, Truck } from '../vehicle/physics';
import { Probe, THROW } from './probe';
import { Trailer } from '../vehicle/trailer';
import { fmt, Hud, HudState } from '../ui/hud';
import type { Road } from '../world/roads';
import type { World } from '../world/world';
import type { FaceCam } from './facecam';
import { chatLine, Mission, MISSIONS } from './missions';
import { deal, Deal, SKY, plain, Side, Want } from './deal';
import { Crowd } from './crowd';
import { Cattle, Cow, Traffic } from './population';
import { Scene, Surprises } from './surprises';
import { Eye, Panel } from './eye';
import { Sights } from './sights';
import { Skies } from './skies';
import { End, Truth } from './truth';
import { Windshield } from '../vehicle/windshield';

export type Phase = 'title' | 'play' | 'caught' | 'won' | 'lost' | 'paused';
export type CamMode = 'storm' | 'road' | 'cab';
export interface Result { won: boolean; mission: Mission; score: number; medal: number; cash: number; feet: number; seconds: number; topMph: number; near: number; reason: string; best: boolean; extra: [string, string][] }

const FT = 3.28084;
const MPH = 2.23694;
const _v = new THREE.Vector3();
const _u = new THREE.Vector3();
const _s = new THREE.Vector3();
const _n = new THREE.Vector3();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v2 = new THREE.Vector3();
const _tint = new THREE.Color();
const _f = { x: 0, z: 0, r: 0 };
/** Top of the mattress on the roof. */
const PAD_TOP = 1.95;
/** What a side job pays. */
const SIDE_PAY = 1500;
/** Cows that may hit the ground before the job is lost. */
const COWS_LOST = 8;
/** Seconds for a cow to be carried up out of the dust. */
const RISE = 5;

interface Pickup { on: boolean; kind: 'drink' | 'wrench' | 'crate'; x: number; y: number; z: number; mesh: THREE.Group }
interface Drop { cow: Cow; size: number; lat: number; x0: number; z0: number; h: number; vx: number; vz: number; x: number; y: number; z: number; t: number; T: number; ring: THREE.Mesh }

/** Fallback camera spots for tight places: turn round the truck, height above it. */
const NOOKS: [number, number][] = [[0, 2], [0, 1.8], [0, 1.6], [0, 2.8], [0.6, 2], [-0.6, 2], [1.3, 2], [-1.3, 2], [0.6, 1.6], [-0.6, 1.6], [1.3, 1.6], [-1.3, 1.6], [2.2, 2], [-2.2, 2], [Math.PI, 2]];

/** How urgent it is to say what is in the way: he breaks off a remark for it, but nothing more than that. */
const WARN = 3.5;
/** What people come in to see a tornado. */
const CHASERS: CarKind[] = ['suv', 'tour', 'pickup', 'news', 'police', 'sedan'];
/** What he remarks on when it is there, and how many seconds he leaves between two remarks of a kind. Whether it is there is up to truth.ts. */
const REMARKS: [group: string, every: number][] = [['where', 38], ['folk', 45], ['moo', 50], ['debris', 42], ['rain', 40], ['sky', 21]];

/** Runs one chase: rules, director, camera and score. Rendering is left to main. */
export class Game {
  phase: Phase = 'title';
  /** Seconds of slow motion left after a big smash, and when the next one is allowed. */
  /** The tree he has his eye on, and for how many looks. */
  private treeUp: THREE.Vector3 | null = null;
  private treeN = 0;
  private treeWas = new THREE.Vector3();
  /** How near he lets a bridge come before he says something. */
  private bridgeAt = 49;
  private slowT = 0;
  private slowAt = 0;
  /** How long the title card has been up at the start of a run, in seconds. */
  private openT = 9;
  /** Letterboxed: the HUD and its cameras are off. */
  cine = false;
  readonly truck: Truck;
  readonly hero: Hero;
  readonly tornado: Tornado;
  readonly traffic: Traffic;
  readonly cattle: Cattle;
  readonly crowd: Crowd;
  readonly trailer: Trailer;
  readonly cam = new THREE.PerspectiveCamera(62, 1.7, 0.25, 9000);
  readonly pipCam = new THREE.PerspectiveCamera(48, 2.35, 0.2, 9000);
  mode: CamMode = 'storm';
  pipMirror = true;
  mission: Mission = MISSIONS[0];
  time = 0;
  private sparkT = 0;
  trauma = 0;
  readonly shield: Windshield;
  /** Looking out from the driver's seat right now, not only set to. Cutaway shots are outside. */
  inCab = false;
  radio = 0;
  onEnd: (r: Result) => void = () => {};
  onPause: () => void = () => {};
  onPhoto: () => void = () => {};

  /** Off for tests that need the same run every time. */
  vary = true;
  /** Forces parts of the next deal. */
  want: Want = {};
  dealt!: Deal;
  readonly surprises: Surprises;
  readonly skies: Skies;
  /** What is going on, which decides what may be said. */
  readonly truth: Truth;
  readonly sights: Sights;
  /** What can be seen in the picture, and in the small one, and what lies over the picture: the mirror and Weed. */
  readonly eye = new Eye(this, this.cam, true);
  readonly eye2 = new Eye(this, this.pipCam, false);
  panels: Panel[] = [{ x0: -0.33, x1: 0.33, y0: 0.47, y1: 0.98 }, { x0: -0.98, x1: -0.55, y0: -0.97, y1: -0.54 }];
  /** What he will say as soon as it is true: how much it matters, from when, and when it is too late. */
  private cues: { group: string; pri: number; from: number; to: number; every: number }[] = [];
  /** The side job: how far along, whether it is over, and the counts it is judged on. */
  private side: { job: Side; at: number; state: 'open' | 'done' | 'lost' } | null = null;
  tally = { grab: 0, smash: 0, honk: 0, loud: 0, close: 0, hits: 0, off: 0 };

  road!: Road;
  t = 0;
  private s = 0;
  private prog = 0;
  private feet = 0;
  private score = 0;
  private mult = 1;
  private near = 0;
  private top = 0;
  private scream = 1;
  viewers = 4;
  private peak = 4;
  /**
   * The view behind the truck: which way it looks before the player turns it, how fast that is turning, where it stands, and the height of the truck it goes by. `way` is
   * the way the truck is going as the view takes it, and `pace` how fast.
   */
  private camYaw = 0;
  private camTurn = 0;
  private way = 0;
  private pace = 0;
  private camPos = new THREE.Vector3();
  private camY = 0;
  /** How far the driver has looked over a shoulder. */
  private glance = 0;
  /** Which way the picture looks, for things that should happen in it. */
  facing = 0;
  /** Whether the picture shows what is in front of the truck, which is where the storm is when it backs away. */
  private ahead = true;
  private caughtT = 0;
  private endT = 0;
  private reason = '';
  private stillT = 0;
  private pinT = 0;
  private hitV = 0;
  /** 1 when the camera has its full distance, less when a building is in the way. */
  private camK = 1;
  private fwdT = 0;
  /** How long the brake has been held at a standstill. */
  private gearT = 0;
  /** Furthest point reached, so shuffling back and forth is not paid twice. */
  private far = 0;
  private chatT = 2;
  private spawnT = 0;
  private popT = 0;
  /** Nothing of this run has been on the screen yet, so people may turn up anywhere. */
  private newcomers = false;
  private headS = 0;
  private pickS = 0;
  private pickups: Pickup[] = [];
  readonly probes: Probe[] = [];
  private probeHits = 0;
  private marked = false;
  private probeStock = 9;
  private drops: Drop[] = [];
  roof: Cow[] = [];
  private missed = 0;
  /** Which way to go to get under the cow that is falling now. */
  private cue: { side: 'left' | 'right' | null; text: string } | null = null;
  /** How far the pile leans, and how fast: across, then along the truck. */
  private sway = { x: 0, z: 0, vx: 0, vz: 0, lx: 0, lz: 0 };
  private dropT = 5;
  private endless = 0;
  stage = 0;
  private strain = 0;
  private strainV = 0;
  private insideT = 0;
  private rocket: { mesh: THREE.Group; v: number; t: number } | null = null;
  private freeT = 0;
  /** An open chase: the cloud is turning and nothing has come down yet, and at the other end, it is thinning out and about to lift. */
  forming = false;
  /** The funnel has come all the way down, and that has been remarked on. */
  private landed = true;
  private roping = false;
  private filmed = 0;
  /** Storms so far in an open chase. */
  private freed = 0;
  private acc = 0;
  private steerIn = 0;
  private holdT = 0;
  private bestStart = 0;
  /** Missions whose briefing has been heard this visit. */
  private briefed = new Set<string>();
  private hitAt = -9;
  private finish: THREE.Group;
  private zone: THREE.Mesh;
  private readonly ringGeo = new THREE.RingGeometry(1.7, 2.3, 40).rotateX(-Math.PI / 2);
  readonly hud: HudState = {
    goal: '', big: '', progress: 0, hint: '', mph: 0, gear: 'R', scream: 1, health: 100, gapFt: 0, stormName: '', danger: 0, hideStorm: false, forming: false, viewers: 4, steer: 0, behind: 999, turn: null, turnFt: 0, cue: null, balance: null, side: null,
  };

  private _actorsReady = false;
  get actorsReady() { return this._actorsReady; }

  constructor(
    readonly world: World, readonly light: Lighting, readonly wx: Weather, readonly snd: Sound, readonly music: Music, readonly voice: Voice, readonly input: Input, readonly ui: Hud, readonly face: FaceCam, readonly save: Save, msaa = false,
  ) {
    const low = save.quality === 'low';
    this.truck = new Truck(world);
    this.hero = new Hero(this.truck, world.scene, low);
    face.radar.map = this.hero.screenTex;
    this.shield = new Windshield(this.hero, wx.scene);
    this.tornado = new Tornado(world);
    this.traffic = new Traffic(world, low);
    wx.scene.add(this.traffic.ghosts);
    this.cattle = new Cattle(world);
    this.crowd = new Crowd(world, this.traffic, save.quality === 'low', msaa);
    this.trailer = new Trailer(world);
    this.finish = this.buildFinish();
    this.zone = new THREE.Mesh(new THREE.RingGeometry(7, 8.4, 48).rotateX(-Math.PI / 2), through(new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.9, 0.2), opacity: 0.85 })));
    this.zone.visible = false;
    world.scene.add(this.traffic.group, this.cattle.group, this.crowd.group, this.trailer.group, this.finish, this.zone);
    for (let i = 0; i < 6; i++) this.pickups.push(this.buildPickup(i % 3 === 2 ? 'wrench' : 'drink'));
    for (let i = 0; i < 6; i++) this.pickups.push(this.buildPickup('crate'));
    this.surprises = new Surprises(this);
    this.skies = new Skies(this);
    this.truth = new Truth(this);
    this.sights = new Sights(this);
    // Nobody says a word before the opening words: those would only cut it off.
    voice.fits = (id) => !this.first && this.truth.ok(id);
    voice.apt = (id) => this.truth.apt(id);
    this.traffic.onCrash = (c) => {
      const d = c.p.distanceTo(this.truck.p);
      this.snd.crash(clamp(1.1 - d / 160, 0.2, 1), 'car');
      this.shake(clamp(0.5 - d / 180, 0, 0.45));
      this.wx.burst('dust', 16, c.p.x, c.p.y + 0.4, c.p.z, 6, 3, 0, 0, 2);
      this.wx.burst('spark', 34, c.p.x, c.p.y + 0.5, c.p.z, 9, 5);
    };

    this.traffic.onLift = (c) => {
      const d = c.p.distanceTo(this.truck.p);
      if (d > 420 || this.phase !== 'play') return;
      this.snd.crash(clamp(0.75 - d / 420, 0.1, 0.6), 'metal');
      this.wx.burst('dust', 14, c.p.x, c.p.y + 0.5, c.p.z, 7, 6, 0, 0, 2.4);
    };
    this.truck.onHit = (h) => this.hit(h.speed, h.x, h.y, h.z, h.nx, h.nz, h.kind, h.soft);
    this.traffic.onHit = (c, sp) => {
      const x = (c.p.x + this.truck.p.x) / 2, z = (c.p.z + this.truck.p.z) / 2;
      this.hit(sp, x, this.truck.p.y, z, 0, 0, 'car', false);
      // Broken lamps, trim, and at speed the bumper.
      if (sp > 2.5) this.bits(x, c.p.y + 0.1, z, sp, c.v, c.paint, Math.min(16, 3 + sp));
      if (sp > 6) this.loose('sheet', x, c.p.y, z, 1.5, 0.2, 0.05, c.paint, c.v, 3);
    };
    this.traffic.onGlass = (c, k) => this.bits(c.p.x, c.p.y + 0.6, c.p.z, 10 * k, c.v, '#6f8583', 14);
    this.hero.wreck.onTear = (at, size) => {
      this.snd.crash(0.35 + size * 0.15, 'metal');
      this.wx.burst('spark', 14, at.x, at.y, at.z, 5, 3, this.truck.v.x * 0.5, this.truck.v.z * 0.5);
      this.truth.note('tear');
      const p = this.hero.body.worldToLocal(_s.copy(at));
      if (p.z > 0.9 && p.y > 0.2 && Math.abs(p.x) < 0.9) this.truth.note('hood');
      this.soon('torn', 4, 0, 3, 20);
    };
    this.traffic.onNearMiss = () => this.nearMiss();
    this.trailer.onHit = (sp) => {
      this.trailer.health = Math.max(0, this.trailer.health - sp * 2);
      this.snd.crash(sp / 12, 'car');
      this.shake(0.4);
      if (this.trailer.jack > 0.7) this.soon('trailer_01', 4, 0, 1.4, 6);
      if (this.trailer.health <= 0) this.lose("Dana's radar took too much damage.", 'radar');
    };
    this.trailer.onBreak = (what, speed, at) => {
      const far = at.distanceTo(this.cam.position);
      if (what === 'hitch') this.snd.clunk();
      this.snd.crash(clamp((what === 'ground' ? speed / 14 : 0.9) * (1 - far / 160), 0, 1), what === 'ground' ? 'ground' : 'car');
      if (what === 'ground') this.wx.burst('dust', 18, at.x, this.world.land.ground(at.x, at.z) + 0.4, at.z, 6, 4, 0, 0, 2.2);
      else this.wx.burst('spark', 40, at.x, at.y + 1, at.z, 8, 5, this.truck.v.x * 0.5, this.truck.v.z * 0.5);
    };
    this.cattle.onMoo = (c, loud) => {
      const d = c.p.distanceTo(this.truck.p);
      if (d < 260) this.snd.moo(loud, 1 - d / 300);
    };
    this.cattle.onBump = (c, sp) => {
      this.snd.moo(true);
      this.snd.crash(0.3, 'cow');
      this.shake(0.35);
      this.soon('haz_cow', 4, 0, 1.4, 5);
      this.chat('cow');
      if (sp > 6) this.damage(sp * 0.35);
      void c;
    };
    this.cattle.onLand = (c) => {
      this.drops = this.drops.filter((d) => {
        if (d.cow !== c) return true;
        world.scene.remove(d.ring);
        if (this.phase !== 'play') return false;
        this.missed++;
        c.v.copy(this.truck.v).multiplyScalar(0.55);
        const left = COWS_LOST - this.missed;
        this.ui.pop(left > 3 ? 'Missed her. She walked it off.' : left > 1 ? `Missed. ${left} more and you lose` : left === 1 ? 'Missed. One more and you lose' : 'Missed', '#ffb3a6');
        this.snd.moo(false, 0.7);
        this.truth.note('landed');
        this.soon('missed', 3, 0, 3.5, 12);
        return false;
      });
      this.wx.burst('dust', 9, c.p.x, c.p.y + 0.3, c.p.z, 3, 1.5);
    };
    this.crowd.onScream = (p) => {
      if (p.distanceTo(this.truck.p) < 60) this.snd.tone(620 + Math.random() * 260, 0.34, 'sawtooth', 0.05, 980);
    };
    this.tornado.onLunge = () => {
      if (this.phase !== 'play') return;
      this.truth.lunge();
      // He says so once it really comes. Most times, or it would be the same every time.
      if (Math.random() < 0.7) this.soon('lunge', 4.5, 0.4, 3);
      this.ui.pop('It sped up!', '#ff9d8c');
      this.shake(0.3);
    };
    this.tornado.onShape = (id) => {
      this.truth.turn();
      if (this.phase === 'play' && this.stage === 0) this.soon(`new_${id}`, 3, 1.5, 11);
    };
    this.tornado.onLift = () => {
      this.truth.note('lift');
      // On its way back down by then.
      if (this.phase === 'play' && this.stage === 0) this.soon('new_aloft', 3, 2.6, 1.6);
    };
    this.tornado.onTwin = () => {
      if (this.phase === 'play' && this.stage === 0) this.soon('twin', 4, 1, 12);
    };
    this.wx.onThunder = (d) => {
      this.snd.thunder(d);
      this.truth.bolt = d;
      this.truth.note('bolt');
      if (d < 900 && this.phase === 'play' && this.t > 12) this.soon('bolt', 2, 0.1, 1.8, 25);
    };
    world.onCrack = (x, y, z, k, leaf) => {
      const d = hypot(x - this.truck.p.x, z - this.truck.p.z);
      if (d > 260) return;
      this.snd.crack(k * clamp(1 - d / 260, 0.05, 1));
      if (leaf >= 0) this.wx.burst('leaf', Math.round(10 + 14 * k), x, y, z, 5, 3, 0, 0, leaf >= 4 ? 0.7 : 1);
      this.wx.burst('chip', Math.round(6 * k), x, y, z, 4, 3);
      if (k > 1 && y < this.world.land.ground(x, z) + 6) this.wx.burst('dust', 5, x, y, z, 5, 1.2, 0, 0, 2);
    };
    world.onBreak = (e) => {
      const d = hypot(e.x - this.truck.p.x, e.z - this.truck.p.z);
      if (e.by === 'car' && d < 12) this.tally.smash++;
      if (d < 330 && this.phase === 'play') {
        if (e.kind === 'shop' || (e.kind === 'pole' && this.truth.topples(e))) this.truth.note(e.kind);
      }
      if (e.kind === 'pole' && e.live) this.arc(e.can ? 'can' : 'snap', e.x, e.y + (e.can ? 7.6 : 8.7), e.z, 1, false, e.by === 'storm');
      if (d > 520) return;
      if (['house', 'barn', 'shop', 'gas', 'church', 'trailer', 'elevator', 'tower', 'silo'].includes(e.kind)) {
        this.snd.crash(clamp(1 - d / 520, 0.15, 0.9), 'house');
        this.wx.burst('dust', 22, e.x, e.y + 2, e.z, 9, 6, 0, 0, 2.6);
        if (e.kind === 'gas') this.wx.burst('spark', 60, e.x, e.y + 3, e.z, 12, 14, 0, 0, 3);
        const it = { kind: e.kind, storm: e.by === 'storm', x: e.x, z: e.z, tall: e.tall ?? 5, wide: e.wide ?? 5 };
        if (d < 210 && this.phase === 'play' && this.truth.falls(it)) {
          this.truth.broke = it;
          this.truth.note('fell');
          this.soon('haz_house', 3, 0, 2.8, 14);
        }
        // The wires to the house go with it.
        if (Math.random() < 0.4) this.arc('snap', e.x, e.y + 4.5, e.z, 0.8);
      }
    };
    world.onArc = (...a) => this.arc(...a);
    world.arcDue = (...a) => this.phase !== 'title' && wx.arcs.room(...a);
    this.voice.onLine = (l) => {
      this.ui.say(this.phase === 'title' && l?.who !== 'weed' ? null : l);
      // What somebody says is there had better be there.
      if (l?.id === 'rad_03') this.hero.signal = true;
      else if (l?.id === 'rad_12r') this.sights.blow();
      else if (l?.id === 'flash_01' || l?.id === 'flash_04') this.rearc = this.time + 0.3 + Math.random() * 0.25;
    };
  }
  /** When the last power flash strikes again. The breaker down the line closes a second or two after a fault to see whether it has cleared, and there it is once more: just as he calls it. */
  private rearc = 1e9;

  /** A power flash: its light, the molten metal that rains out of it, and its noise, which takes its time to get here. If it is not its turn there are only sparks. */
  private arc(kind: ArcKind, x: number, y: number, z: number, k = 1, kept = false, storm = false) {
    if (this.phase === 'title') return;
    const d = hypot(x - this.cam.position.x, z - this.cam.position.z);
    if (d > 4000) return;
    if (!this.wx.arcs.fire(kind, x, y, z, k, d, kept)) {
      if (d < 260 && kind !== 'earth' && this.time - this.sparkT > 0.8) {
        this.sparkT = this.time;
        this.wx.burst('blue', 14, x, y, z, 6, 4);
        this.snd.arc('slap', d, 0.4);
      }
      return;
    }
    if (d < 300) {
      const big = kind === 'can' ? 2 : kind === 'earth' ? 0.6 : 1;
      this.wx.burst('blue', Math.round(12 * big), x, y, z, 6, 4);
      this.wx.burst('drip', Math.round(22 * big), x, y, z, 4.5, kind === 'earth' ? 5 : 3, 0, 0, 1.1);
      if (kind === 'can') this.wx.burst('soot', 12, x, y, z, 2.5, 2, 0, 0, 1.5);
      else if (kind === 'earth') this.wx.burst('smoke', 4, x, y, z, 1, 1, 0, 0, 0.7);
    }
    this.snd.arc(kind, d, k);
    this.truth.arc = { kind, far: d, seen: this.truth.shown(x, z, 0, 14, 4, 140), storm, x, y, z };
    this.truth.note('arc');
    if (d < 420 && this.phase === 'play') this.soon('flash', 3, 0, 1.7, 16);
  }

  /** Has him say something about it when it is true, within so many seconds. */
  soon(group: string, pri: number, wait = 0, last = 6, every = 0) {
    this.cues = this.cues.filter((c) => c.group !== group);
    this.cues.push({ group, pri, from: this.time + wait, to: this.time + wait + last, every });
    // The most urgent first.
    this.cues.sort((a, b) => b.pri - a.pri);
    this.voice.warm(group);
  }
  private buildFinish() {
    const g = new THREE.Group();
    const m = new Mesher(1);
    for (const s of [-1, 1]) {
      m.cyl(s * 7.4, 3.2, 0, 0.13, 6.4, '#b9bdb9');
      for (let i = 0; i < 4; i++) m.cyl(s * 7.4, 0.35 + i * 0.36, 0, 0.36 - i * 0.05, 0.36, i % 2 ? '#f4f2ea' : '#ee6a1c', [0, 0, 0], 0.33 - i * 0.05);
    }
    for (let i = 0; i < 15; i++) for (let j = 0; j < 2; j++) m.box(-7 + i, 5.4 + j * 0.8, 0, 1, 0.8, 0.05, (i + j) % 2 ? '#15181a' : '#f0b51c');
    const q = new THREE.Mesh(m.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, emissive: '#ffffff', emissiveIntensity: 0.05 }));
    q.castShadow = true;
    g.add(q);
    g.visible = false;
    return g;
  }

  /** Sets a sponsor crate down on the road. */
  crate(x: number, y: number, z: number) {
    const p = this.pickups.find((q) => !q.on && q.kind === 'crate');
    if (!p) return;
    Object.assign(p, { on: true, x, y: y + 1.05, z });
    p.mesh.visible = true;
    p.mesh.position.set(x, p.y, z);
  }

  private buildPickup(kind: Pickup['kind']): Pickup {
    const g = new THREE.Group();
    const m = new Mesher();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.3, emissive: kind === 'drink' ? '#f0b51c' : kind === 'crate' ? '#c47a35' : '#4be08b', emissiveIntensity: kind === 'crate' ? 0.3 : 0.55 });
    if (kind === 'drink') m.cyl(0, 0, 0, 0.3, 0.95, '#f0b51c').cyl(0, 0.52, 0, 0.3, 0.1, '#d5d8d5', [0, 0, 0], 0.25).cyl(0, -0.52, 0, 0.25, 0.1, '#d5d8d5', [0, 0, 0], 0.3).box(0, 0.05, 0.3, 0.32, 0.4, 0.04, '#1b1a14');
    else if (kind === 'crate') {
      m.box(0, 0, 0, 1.05, 0.95, 1.05, '#b9793f');
      for (const e of [-1, 1]) for (const s of [-1, 1]) m.box(e * 0.5, 0, s * 0.5, 0.14, 1.03, 0.14, '#6f4522').box(0, e * 0.45, s * 0.53, 1.1, 0.13, 0.04, '#6f4522').box(s * 0.53, e * 0.45, 0, 0.04, 0.13, 1.1, '#6f4522');
      m.box(0, 0, 0, 1.12, 0.3, 1.12, '#f0b51c');
    } else m.box(0, 0, 0, 0.16, 1.0, 0.1, '#4be08b').torus(0, 0.6, 0, 0.19, 0.075, '#4be08b', [0, 0, 2.1], 4.6).torus(0, -0.58, 0, 0.13, 0.06, '#4be08b');
    g.add(new THREE.Mesh(m.build(), mat));
    const r = new THREE.Mesh(this.ringGeo, through(new THREE.MeshBasicMaterial({ color: kind === 'wrench' ? '#4be08b' : '#f0b51c', opacity: 0.5 })));
    r.scale.setScalar(0.5);
    r.position.y = -1;
    g.add(r);
    g.visible = false;
    this.world.scene.add(g);
    return { on: false, kind, x: 0, y: 0, z: 0, mesh: g };
  }

  get spec() {
    return this.truck.spec;
  }
  applyUpgrades() {
    const u = this.save.up;
    this.truck.spec = {
      ...BASE_SPEC, reverse: BASE_SPEC.reverse + u.gear * 1.6, power: BASE_SPEC.power * (1 + u.engine * 0.13), grip: BASE_SPEC.grip * (1 + u.tyres * 0.07), armor: 1 + u.armor * 0.28,
      // The missions leave one limping forward gear, about 15 mph: enough to get unstuck or straighten up, never enough to run from a storm.
      forward: this.mission.reverseOnly ? 6.5 : BASE_SPEC.forward,
    };
    this.hero.setPaint(PAINTS.find((p) => p.id === this.save.paint) ?? PAINTS[0]);
  }

  /** Draws the next go at a mission: where, in what weather, with what trouble. With `stay` it does not move to another place. */
  plan(asked: Mission, stay = false): Deal {
    const m = asked.from ?? asked;
    return this.vary ? deal(m, this.save, this.want, stay ? this.world.place.id : undefined) : plain(m, this.want);
  }

  /** Goes to a place. Everything the last one had is put away first. */
  private travel(id: PlaceId) {
    if (id !== this.world.place.id) this.world.load(id);
    const [a, b] = PLACES[id].pal.dirt, [c, d] = PLACES.mulch.pal.dirt, w = (k: number) => ((a[k] + b[k]) / (c[k] + d[k])) ** 0.8;
    this.light.soil.setRGB(w(0), w(1), w(2));
    this.voice.away = id !== 'mulch';
  }
  /** Sets the kind of parent storm, and the rain and anvil that go with it: all at once, or bit by bit where somebody is looking. */
  private brew(id: FormId, now = true, mood = this.light.id) {
    this.tornado.become(id, now, !this.vary);
    const f = this.tornado.toward;
    this.light.lean({ rain: f.rain, wet: f.wet, anvil: f.anvil }, now);
    this.skies.turn(id, mood, false, now);
  }
  /** Where a stretch of road is, as a chaser would say it. */
  private whence(road: Road, s: number) {
    const p = this.world.land.roads.at(road, s), side = ['east', 'southeast', 'south', 'southwest', 'west', 'northwest', 'north', 'northeast'][(Math.round(Math.atan2(p.z, p.x) / (Math.PI / 4)) + 8) % 8];
    return road.kind === 'dirt' ? road.name : `${road.name}, ${side} ${road.closed ? 'side' : 'end'}`;
  }

  start(asked: Mission, planned?: Deal) {
    this.clean();
    const go = (this.dealt = planned ?? this.plan(asked)), m = go.m, was = this.truth.past, here = `${go.place}/${m.road}`;
    this.truth.fresh = !this.save.been.includes(here);
    this.truth.other = was ? was.place !== go.place || was.road !== m.road : go.newRoad;
    if (this.truth.fresh) this.save.been.push(here);
    store(this.save);
    this.travel(go.place);
    this.mission = m;
    this.phase = 'play';
    this.road = this.world.road(m.road);
    const N = this.world.land.roads, town = this.world.place.town;
    // Distances along the road are written for home. The same bend is a little nearer or further here.
    const s0 = N.here(this.road, m.s), s1 = N.here(this.road, m.s + m.dir * m.length);
    m.s = s0;
    m.length = Math.abs(s1 - s0);
    m.goal = m.goal.replace('Mulch', town);
    this.applyUpgrades();
    const a = this.world.land.roads.at(this.road, m.s);
    const head = m.reverseOnly ? Math.atan2(-a.tx * m.dir, -a.tz * m.dir) : Math.atan2(a.tx * m.dir, a.tz * m.dir);
    // Our side of the road, seen in the direction of travel.
    const off = (m.dir * this.road.half) / 2;
    this.truck.reset(a.x - a.tz * off, a.z + a.tx * off, head);
    this.brew(go.form);
    this.behind(head);
    this.s = m.s;
    this.light.set(m.mood);
    if (m.kind === 'free') {
      Object.assign(this.tornado.seen, { x: this.truck.p.x, z: this.truck.p.z });
      const t = this.tornado, w = this.vary ? Math.random() * TAU : 2.6, d = 650 + 350 * (this.vary ? Math.random() : 0.5);
      t.place(clamp(a.x + Math.sin(w) * d, -2600, 2600), clamp(a.z + Math.cos(w) * d, -2600, 2600), 'cone', 0, 0);
      t.brewing = false;
      t.wander = true;
      this.freeT = 5;
    } else {
      const ts = m.s - m.dir * (m.gap0 + this.tornado.sized(m.shape).r0 * 1.15);
      const q = this.world.land.roads.at(this.road, ts);
      // Near the end of an open road the storm starts out past it, in the field.
      const over = this.road.closed ? 0 : ts < 0 ? ts : Math.max(0, ts - this.road.length);
      Object.assign(this.tornado.seen, { x: this.truck.p.x, z: this.truck.p.z });
      this.tornado.place(q.x + q.tx * over, q.z + q.tz * over, m.shape, 1, m.kind === 'finale' ? 1 : 0.25);
      this.landed = m.kind === 'finale';
      this.tornado.follow({ road: this.road, dir: m.dir, gap: m.gap, min: m.min, max: m.kind === 'trailer' && this.save.help === 'off' ? 11.5 : m.max, lunge: m.lunge, sway: m.kind === 'probes' ? 34 : m.kind === 'trailer' ? 9 : 18 }, ts);
      this.tornado.live(m.life, 9);
    }
    this.wx.rainAmount = m.rain;
    this.wx.hailAmount = m.hail;
    this.wx.boltEvery = m.bolts;
    // At night the flicker inside the cloud is what you see the storm by.
    this.tornado.flicker = m.mood === 'night' ? 2.6 : 9;
    this.hero.bed(m.kind === 'cows');
    this.hero.load(m.kind === 'probes' ? this.probeStock : 0);
    if (m.kind === 'trailer') {
      this.trailer.attach(this.truck);
    } else this.trailer.detach();
    if (m.length > 0) {
      const e = this.world.land.roads.at(this.road, this.endS());
      this.finish.visible = true;
      this.finish.position.set(e.x, e.y, e.z);
      this.finish.rotation.y = Math.atan2(e.tx, e.tz);
    }
    this.headS = m.s + m.dir * 130;
    this.pickS = 260;
    this.bestStart = this.save.best[m.id]?.score ?? 0;
    // Word has got round since the first time.
    if (m.kind === 'film' && go.n) this.viewers = this.peak = 9;
    this.truth.reset();
    // Second time round he has something new to say instead of the whole briefing.
    const again = this.briefed.has(m.id) || go.n > 0;
    this.briefed.add(m.id);
    this.firstT = 0;
    this.first = () => this.voice.sequence(again ? this.opening(m, go) : m.intro.map((l) => (l === 'backup' ? this.voice.pick('backup') : l)));
    this.side = go.side && { job: go.side, at: 0, state: 'open' };
    this.skies.start(go.events.length > 0, go.form, m.mood, go.n === 0);
    this.surprises.start(go.events, m.kind === 'endless' || m.kind === 'free', go.n || Object.keys(this.want).length ? 13 + Math.random() * 7 : 30);
    this.music.playing = true;
    this.music.station = this.radio === 2 ? 2 : m.mood === 'night' ? 1 : this.radio;
    this.fillRoad(true);
    if (m.kind === 'convoy') this.gather();
    this.popT = 0;
    this.newcomers = true;
    this.ui.reset();
    this.openT = 0;
    this.slowT = this.slowAt = 0;
    this.ui.card({ tag: `Exit ${m.exit}, ${this.world.place.name}`, title: m.title, note: go.n || go.newRoad ? `${this.whence(this.road, m.s)}. ${[this.tornado.form.name, go.note].filter(Boolean).join(', ')}` : `${this.world.place.region}. ${this.tornado.form.name}` });
    for (let i = 0; i < 3; i++) this.chat('idle');
  }

  /** The opening words. They go by what there is to see, so they wait until the storm, the light and the camera are in their places. */
  private first: (() => void) | null = null;
  private firstT = 0;
  private blockT = 0;
  private bendT = 0;
  /** What gets said at the start of a repeat: the job, where you are this time, or what the sky is doing. */
  private opening(m: Mission, go: Deal) {
    const v = this.voice, job = m.intro.filter((l) => /^(m\d|free)_/.test(l)), radio = job.find((l) => !l.includes('weed')), him = job.find((l) => l.includes('weed'));
    const sky = { dust: 'in_dust', dusk: 'in_dusk', dawn: 'in_dawn', night: 'in_night', green: 'in_green' }[m.mood as string];
    const kind = `in_${go.form}`, place = `in_${go.place}`;
    // The kind of storm and the place get a word more often than the rest, since they are what changed most.
    const notes = [kind, kind, place, place, go.newRoad ? 'in_road' : '', go.newRoad ? 'in_road_dana' : '', sky ?? '', sky ?? '', 'again', 'dana_again'].filter((k) => k && v.has(k));
    // It can be that none of it is true or worth a word. Then it is about the job alone.
    const a = notes.length ? notes[Math.floor(Math.random() * notes.length)] : him, dana = !!a?.includes('dana');
    const b = dana ? him ?? 'backup' : radio;
    return (dana ? [a, b] : [b, a]).filter((l): l is string => !!l).map((l) => v.pick(l));
  }

  /** Some other kind of storm than the one overhead, unless the player asked for just the one. */
  private another(): FormId {
    if (this.save.form in FORMS || !this.vary) return this.tornado.kind;
    const l = (Object.keys(FORMS) as FormId[]).filter((k) => k !== this.tornado.kind);
    return l[Math.floor(Math.random() * l.length)];
  }

  private endS() {
    return this.mission.s + this.mission.dir * this.mission.length;
  }

  private clean() {
    this.surprises.stop();
    this.skies.stop();
    this.sights.stop();
    this.side = this.first = null;
    this.tally = { grab: 0, smash: 0, honk: 0, loud: 0, close: 0, hits: 0, off: 0 };
    for (const d of this.drops) this.world.scene.remove(d.ring);
    this.circling.length = 0;
    for (const p of this.probes) p.remove();
    this.hero.load(0);
    if (this.rocket) this.world.scene.remove(this.rocket.mesh);
    this.world.restore();
    this.wx.blown.clear();
    this.wx.arcs.clear();
    this.traffic.clear();
    this.cattle.clear();
    this.crowd.clear();
    this.hero.repair();
    this.shield.repair();
    this.hero.bed(false);
    this.finish.visible = this.zone.visible = false;
    for (const p of this.pickups) {
      p.on = false;
      p.mesh.visible = false;
    }
    Object.assign(this, {
      t: 0, prog: 0, feet: 0, score: 0, mult: 1, near: 0, top: 0, scream: 1, viewers: 4, peak: 4, caughtT: 0, endT: 0, reason: '', stillT: 0, pinT: 0, camK: 1, fwdT: 0, gearT: 0, far: 0, cues: [], rearc: 1e9, forming: false, landed: true, roping: false, plucked: 0, rolled: false, hold: 0, help: 0, edgeT: 0, chatT: 2, spawnT: 0, drops: [], probes: [], probeHits: 0, probeStock: 9,
      roof: [], missed: 0, cue: null, sway: { x: 0, z: 0, vx: 0, vz: 0, lx: 0, lz: 0 }, dropT: 5, endless: 0, stage: 0, strain: 0, strainV: 0, insideT: 0, rocket: null, freeT: 0, filmed: 0, freed: 0, trauma: 0, hitAt: -9, holdT: 0,
    });
    this.hud.balance = null;
    U.uEye.value = 0;
  }

  /** Idle scene behind the menus. */
  title() {
    this.ui.cine((this.cine = false));
    this.clean();
    this.phase = 'title';
    this.voice.stop();
    this.music.playing = false;
    this.applyUpgrades();
    this.mission = MISSIONS[0];
    this.road = this.world.road('hwy9');
    const s = this.world.land.roads.here(this.road, 1330);
    this.travel(this.world.place.id);
    const a = this.world.land.roads.at(this.road, s);
    const head = Math.atan2(-a.tx, -a.tz);
    this.truck.reset(a.x - a.tz * 2.4, a.z + a.tx * 2.4, head);
    this.light.set('supercell');
    const q = this.world.land.roads.at(this.road, s - 310);
    this.brew(this.tornado.kind);
    Object.assign(this.tornado.seen, { x: this.truck.p.x, z: this.truck.p.z });
    this.tornado.place(q.x, q.z, 'stovepipe', 1);
    this.tornado.aim = { x: q.x, z: q.z, v: 0 };
    this.trailer.detach();
    this.wx.rainAmount = 0.1;
    this.wx.hailAmount = 0;
    this.wx.boltEvery = 7;
    this.snd.hush();
  }

  action(a: Action) {
    if (this.phase === 'title') return;
    if (a === 'photo') {
      if (this.phase !== 'paused') this.onPhoto();
      return;
    }
    if (a === 'pause') {
      if (this.phase === 'play' || this.phase === 'caught') this.onPause();
      return;
    }
    if (a === 'restart' && this.phase === 'play') {
      this.remember(false);
      this.start(this.mission, this.plan(this.mission, true));
      return;
    }
    if (this.phase !== 'play') return;
    if (a === 'camera') {
      this.mode = this.mode === 'storm' ? 'road' : this.mode === 'road' ? 'cab' : 'storm';
      this.behind(this.truck.heading);
      this.ui.pop({ storm: 'Storm view', road: 'Road view', cab: 'Driver view' }[this.mode]);
    } else if (a === 'centre') this.input.centre();
    else if (a === 'horn') {
      this.snd.horn();
      if (this.tornado.strength > 0.35 && this.tornado.gapTo(this.truck.p.x, this.truck.p.z) < 200) this.tally.honk++;
    }
    else if (a === 'radio') {
      this.radio = (this.radio + 1) % 3;
      this.music.station = this.radio;
      this.ui.pop(['Banjo Panic 98.5', 'Doom Country 101.1', 'Radio off'][this.radio]);
    } else if (a === 'use') this.use();
  }

  private use() {
    if (this.mission.kind === 'probes') this.dropProbe();
    else if (this.mission.kind === 'finale' && this.stage === 2 && !this.rocket) this.launch();
  }

  shake(v: number) {
    this.trauma = Math.min(1, this.trauma + v);
  }
  chat(topic: string) {
    const c = chatLine(topic);
    this.ui.chat(c.name, c.text, c.hot);
  }

  private hit(speed: number, x: number, y: number, z: number, nx: number, nz: number, kind: string, soft: boolean) {
    if (this.phase !== 'play' && this.phase !== 'caught') return;
    this.truth.hit = { kind, speed, soft };
    this.truth.note('hit');
    if (kind === 'fence') this.truth.note('fence');
    this.snd.crash(speed / 13, kind);
    this.shake(clamp(speed / 16, 0.05, 0.75));
    const pr = { fence: 'chip', mailbox: 'chip', bale: 'dust', tree: 'chip', cone: 'chip', wood: 'chip', brick: 'dust', glass: 'splash' }[kind] ?? 'spark';
    if (kind === 'brick' || kind === 'wood') this.wx.burst('dust', 10, x, y + 0.8, z, 4, 2.5, 0, 0, 2.2);
    this.wx.burst(pr as 'chip', Math.round(6 + speed * 1.5), x, y, z, 5, 4, this.truck.v.x * 0.5, this.truck.v.z * 0.5, kind === 'bale' || kind === 'brick' ? 1.8 : 1);
    if (!nx && !nz) {
      nx = this.truck.p.x - x;
      nz = this.truck.p.z - z;
      const l = hypot(nx, nz) || 1;
      nx /= l;
      nz /= l;
    }
    if (this.phase === 'play' && this.truck.speed > 11 && (kind === 'brick' || kind === 'wood' || kind === 'tree') && this.time > this.slowAt) {
      this.slowT = kind === 'tree' ? 0.4 : 0.75;
      this.slowAt = this.time + 9;
    }
    if (speed > (soft ? 2 : 1.6)) {
      // A wall meets the whole side, a car the bumper and a bit more, a post one spot. Light things only scrape the paint.
      const [wide, high] = kind === 'ground' ? [2.6, 9] : kind === 'car' ? [0.95, 0.75] : kind === 'tree' ? [0.42, 9] : soft ? [0.5, 0.7] : [1.5, 9];
      if (kind === 'ground') _n.set(0, 1, 0);
      else _n.set(nx, 0, nz);
      this.hero.dent(_s.set(x, kind === 'ground' ? y : this.truck.p.y + 0.1, z), _n, soft ? Math.min(7, speed * 0.5) : speed, wide, high);
    }
    if (!soft && speed > 5) this.bits(x, this.truck.p.y, z, speed, this.truck.v, '#59625e', Math.min(18, speed));
    if (!soft && speed > 9) {
      const was = this.shield.broken;
      this.shield.hit(_s.set(x, Math.max(y, this.truck.p.y + 0.4), z), speed);
      if (this.shield.broken > was) this.cracked();
      if (this.roof.length) this.shedCow();
    }
    // Scraping along several rail sections is one mistake, not five.
    const again = this.t - this.hitAt < 0.9 && speed < this.hitV * 1.2 ? 0.35 : 1;
    if (speed > 4 && again === 1) this.tally.hits++;
    if (again === 1) {
      this.hitAt = this.t;
      this.hitV = speed;
    }
    // Damage climbs faster than speed, the way crash energy does. Cars crumple, so they are kinder than walls.
    // No single one ends a run: a head-on takes about a quarter of the truck.
    const cost = (soft ? 0.32 : kind === 'car' ? 0.5 : 0.56) * Math.max(0, speed - (soft ? 1.6 : 2)) ** 1.4;
    this.damage(again * Math.min(cost, kind === 'car' ? 26 : 45));
    if (this.phase === 'play') {
      if (kind === 'mailbox') this.soon('mail', 3, 0, 2.3, 14);
      else if (speed > (soft ? 1.5 : 4)) this.soon('hit', 3, 0, 2.3, 9);
      if (kind === 'mailbox') this.chat('mail');
      else if (speed > 4 && Math.random() < 0.6) this.chat('hit');
    }
  }
  /** Something has gone through, or into, the windshield. */
  cracked() {
    this.truth.note('glass');
    if (this.phase === 'play') this.soon('glass', 4, 0.2, 3);
  }

  /** Hail wears the truck down, but it never finishes it off. */
  pelt(v: number) {
    if (this.phase === 'play' && this.truck.health > 12) this.damage(v);
  }
  private loose(as: 'shard' | 'chunk' | 'sheet', x: number, y: number, z: number, l: number, w: number, t: number, color: string, v: { x: number; z: number }, out: number) {
    const r = Math.random;
    this.world.debris.spawn({ prim: 'box', tex: 0, emis: 0, hold: 0, index: 0, live: true, color: _tint.set(color), pos: _s.set(x + (r() - 0.5) * 0.8, y, z + (r() - 0.5) * 0.8), quat: _q1.setFromAxisAngle(_u.set(r() - 0.5, r(), r() - 0.5).normalize(), r() * 6), size: _v.set(l, w, t) },
      _v2.set(v.x * 0.6 + (r() - 0.5) * out, 0.8 + r() * out * 0.45, v.z * 0.6 + (r() - 0.5) * out), 5, as);
  }
  /** What a crash leaves in the road: lamp glass, black trim and flakes of paint. */
  private bits(x: number, y: number, z: number, speed: number, v: { x: number; z: number }, paint: string, n: number) {
    const r = Math.random, out = 3 + speed * 0.35;
    for (let i = 0; i < n; i++) {
      const s = 0.03 + r() * 0.09, k = r();
      if (k < 0.55) this.loose('shard', x, y, z, s, s * (0.6 + r()), 0.006, k < 0.08 ? '#a3160e' : k < 0.14 ? '#c46a10' : '#8fa19e', v, out);
      else this.loose(k < 0.8 ? 'chunk' : 'sheet', x, y, z, s * 1.8, s * 1.1, k < 0.8 ? s * 0.6 : 0.012, k < 0.85 ? '#141515' : paint, v, out);
    }
  }
  private damage(v: number) {
    if (this.phase !== 'play' || v <= 0) return;
    const was = this.truck.health, now = (this.truck.health -= v / this.spec.armor);
    if (v > 3) this.ui.knock();
    if (now < 40 && was >= 40) this.soon('dana_dmg', 4, 0.8, 14);
    else if ((now < 66 && was >= 66) || (now < 47 && was >= 47)) this.soon('hurt', 3, 1.5, 12);
    if (this.truck.health <= 0) {
      this.truck.health = 0;
      this.lose('The truck took too much damage.', 'truck');
    }
  }

  private nearMiss() {
    if (this.phase !== 'play') return;
    this.near++;
    const pts = 250 * this.mult;
    this.score += pts;
    this.scream = Math.min(1, this.scream + 0.2);
    this.ui.pop(`Threaded it +${fmt(pts)}`, '#f0b51c');
    this.snd.whoosh();
    this.truth.note('near');
    this.soon('near', 3, 0, 2.6, 9);
    if (Math.random() < 0.7) this.chat('near');
  }

  private lose(reason: string, why: End) {
    if (this.phase !== 'play' && this.phase !== 'caught') return;
    this.truth.why = why;
    if (this.phase === 'play') this.voice.say('lose', 8, 0);
    this.reason = reason;
    this.ui.card({ tag: 'You lost', title: reason, end: true });
    this.phase = 'lost';
    this.endT = 0;
    this.chat('lose');
    this.chat('lose');
  }
  private win() {
    if (this.phase !== 'play') return;
    this.phase = 'won';
    this.ui.card({ tag: 'Job done', title: this.mission.title, end: true });
    this.endT = 0;
    this.score += Math.round(this.truck.health * 25);
    this.voice.sequence([this.voice.pick('win'), this.voice.pick('dana_win')]);
    this.snd.good(0);
    if (this.tornado.chase) {
      this.tornado.chase.max = 0;
      this.tornado.chase.min = 0;
    }
    this.tornado.want = 0;
    this.tornado.morph('rope');
    for (let i = 0; i < 4; i++) this.chat('win');
  }

  /** Ends an open chase or an endless run from the pause menu. */
  cashOut() {
    this.phase = 'won';
    this.finishUp();
  }

  /** What the start of the next run may refer back to. */
  private remember(won: boolean) {
    this.truth.wasGas = /gas station/.test(this.mission.goal);
    this.truth.past = { job: this.mission.id, won, why: won ? '' : this.truth.why, place: this.world.place.id, road: this.mission.road, form: this.tornado.kind, health: this.truck.health };
  }
  private finishUp() {
    const m = this.mission;
    const won = this.phase === 'won';
    this.remember(won);
    const endless = m.kind === 'endless';
    const score = Math.round(this.score);
    const medal = won || endless ? (score >= m.gold ? 3 : score >= m.silver ? 2 : won || score > 4000 ? 1 : 0) : 0;
    const extra: [string, string][] = [];
    const q = this.side;
    if (q?.job.keep && q.state === 'open') q.state = won && (q.job.id !== 'shiny' || this.truck.health >= q.job.need) ? 'done' : 'lost';
    // Finished is finished, even if the tornado wins afterwards.
    const paid = q?.state === 'done' ? SIDE_PAY : 0;
    if (q) extra.push([`Side job: ${q.job.text.charAt(0).toLowerCase()}${q.job.text.slice(1)}`, paid ? `done, $${fmt(paid)}` : 'not done']);
    const cash = paid + Math.round(m.kind === 'free' ? this.filmed : score * (won || endless ? 0.35 : 0.08));
    if (m.kind === 'cows') extra.push(['Cows on the roof', `${this.roof.length} of 5`], ['Cows missed', `${this.missed}, you lose at ${COWS_LOST}`]);
    if (m.kind === 'probes') extra.push(['Probes hit', `${this.probeHits} of 5`]);
    if (m.kind === 'film' || m.kind === 'free') extra.push(['Peak viewers', fmt(this.peak)]);
    if (m.kind === 'trailer') extra.push(['Radar condition', `${Math.round(this.trailer.health)}%`]);
    extra.push(['Things destroyed by the storm', fmt(this.world.destroyed)]);
    this.save.cash += cash;
    const prev = this.save.best[m.id];
    if (m.kind !== 'free' && (won || endless)) this.save.best[m.id] = { score: Math.max(prev?.score ?? 0, score), medal: Math.max(prev?.medal ?? 0, medal) };
    this.onEnd({ won, mission: m.from ?? m, score, medal, cash, feet: this.feet * FT, seconds: this.t, topMph: this.top * MPH, near: this.near, reason: this.reason, best: score > this.bestStart && (won || endless), extra });
  }

  update(dt: number) {
    if (this.phase === 'paused') return;
    let k = 1;
    if (this.phase === 'caught') k = this.endT < 1.2 ? 0.45 : 0.8;
    if (this.phase === 'lost' && this.endT < 0.8) k = 0.4;
    if ((this.slowT -= dt) > 0) k *= 0.32 + 0.68 * (1 - sat(this.slowT / 0.25));
    dt *= k;
    this.time += dt;
    this.input.poll();
    if (this.phase === 'title') this.idle(dt);
    else this.play(dt);
    this.shared(dt);
    // He looks before he speaks: it takes a few pictures to find out what there is to see.
    if (!this.landed && this.phase === 'play' && this.tornado.layers.fun > 0.86) {
      this.landed = true;
      this.soon('drop', 4.5, 0, 7);
    }
    if (this.first && (this.truth.looked || this.phase !== 'play' || (this.firstT += dt) > 1.4)) {
      const say = this.first;
      this.first = null;
      say();
    }
  }

  private idle(dt: number) {
    this.truck.step(Math.min(dt, 1 / 60), { throttle: 0, steer: 0, brake: 1, boost: false, anchor: false });
    const p = this.truck.p, a = this.truck.heading + Math.PI + 0.42;
    this.cam.position.set(p.x + Math.sin(a) * 8.4, p.y + 0.75, p.z + Math.cos(a) * 8.4);
    this.cam.position.y = Math.max(this.cam.position.y, this.world.land.ground(this.cam.position.x, this.cam.position.z) + 0.6);
    // Aim left of the truck so the sign has room.
    const yaw = Math.atan2(p.x - this.cam.position.x, p.z - this.cam.position.z) + 0.4;
    this.cam.up.set(0, 1, 0);
    this.cam.lookAt(this.cam.position.x + Math.sin(yaw), this.cam.position.y + 0.15, this.cam.position.z + Math.cos(yaw));
    this.cam.fov = 58;
  }

  private play(dt: number) {
    const m = this.mission;
    const tr = this.truck;
    const inp = this.input;
    this.t += dt;
    const live = this.phase === 'play';
    const back = live ? inp.back : 0;
    const brk = live ? inp.brake : this.phase === 'won' ? 0.5 : 0;
    const flip = this.swapped ? 1 : -1;
    this.steerIn = damp(this.steerIn, live ? inp.steer * flip : 0, Math.abs(inp.steer) > 0.05 ? 7 : 11, dt);
    const boost = live && inp.boost && this.scream > 0.02 && back > 0;
    const began = boost && !tr.boosting;
    tr.boosting = boost;
    if (began) {
      this.snd.boost();
      this.truth.note('boost');
      this.voice.say('boost', 7, 5);
    }
    this.scream = clamp(this.scream + (boost ? -dt / (2.6 + this.save.up.scream * 0.7) : dt * (0.028 + this.save.up.scream * 0.012)), 0, 1);

    const vl = tr.long;
    let throttle = -back;
    let brake = inp.hand && live ? 1 : 0;
    if (brk > 0) {
      // Stop first, then a beat on the brake before it finds the forward gear, so stopping on the brake does not send it at the storm.
      if (vl > -0.8) this.gearT += dt;
      const go = !inp.anchor && tr.anchored < 0.05 && (vl > 0.8 || this.gearT > (m.reverseOnly ? 0.3 : 0));
      if (go) throttle = brk;
      else brake = Math.max(brake, brk * 0.75);
    } else this.gearT = 0;
    if (vl > 0.8 && back > 0) brake = Math.max(brake, back * 0.6);

    const wantAnchor = live && m.kind === 'finale' && this.stage >= 1 && inp.anchor && tr.speed < 2.5;
    if (wantAnchor && tr.anchored < 0.05) {
      this.snd.clunk();
      this.soon('anchor_02', 6, 0, 3);
    }
    tr.anchored = clamp(tr.anchored + (wantAnchor || (this.stage >= 2 && this.phase !== 'lost') ? dt * 2.2 : -dt * 2), 0, 1);

    const steer = this.assist(dt, live ? inp.steer * flip : 0);
    throttle *= this.ease;
    brake = Math.max(brake, this.slow);
    const c: Controls = { throttle, steer, brake, boost, anchor: wantAnchor };
    const sub = Math.max(1, Math.ceil(dt * 120));
    for (let i = 0; i < sub; i++) {
      tr.step(dt / sub, c);
      this.trailer.step(dt / sub, tr);
    }

    // Anything riding on the truck is placed against the model, so the model has to be where the truck is now, not a frame ago.
    this.hero.root.position.copy(tr.p);
    this.hero.root.quaternion.copy(tr.q);
    this.world.settle(dt);
    Object.assign(this.world.debris.body, { x: tr.p.x, y: tr.p.y, z: tr.p.z, s: Math.sin(tr.heading), c: Math.cos(tr.heading), vx: tr.v.x, vz: tr.v.z });
    // Shoving a fallen tree off the road costs speed, more for a big one.
    const pull = this.world.timber.drag;
    if (pull.x || pull.z) {
      const t = tr.spec.mass / 1000, l = hypot(pull.x, pull.z) / t, k = Math.min(1, (tr.speed * 0.3 + 0.2) / l) / t;
      tr.v.x += pull.x * k;
      tr.v.z += pull.z * k;
      if (pull.hit) this.hit(pull.hit * 0.2, pull.at.x, pull.at.y, pull.at.z, 0, 0, 'tree', true);
      pull.x = pull.z = pull.hit = 0;
    }
    if (live) this.rescue(dt, throttle);

    // Progress along the road, unaffected by weaving.
    const near = this.world.land.roads.nearest(tr.p.x, tr.p.z, 60, m.kind === 'free' ? undefined : this.road);
    if (near) {
      if (near.road === this.road) {
        let ds = near.s - this.s;
        if (this.road.closed) {
          if (ds > this.road.length / 2) ds -= this.road.length;
          if (ds < -this.road.length / 2) ds += this.road.length;
        }
        if (Math.abs(ds) < 60) this.prog += ds * m.dir;
      } else {
        this.road = near.road;
      }
      this.s = near.s;
    }
    const moved = Math.max(0, -vl) * dt;
    if (live) this.feet += moved;
    this.top = Math.max(this.top, Math.max(0, -vl));

    const m0 = this.road;
    const gap = this.tornado.gapTo(tr.p.x, tr.p.z);
    const storm = this.tornado.strength > 0.35;
    this.mult = !storm ? 1 : gap < 55 ? 5 : gap < 120 ? 3 : gap < 230 ? 2 : 1;
    if (live && (m.kind === 'free' || this.prog > this.far - 3)) this.score += moved * 2.5 * this.mult;
    this.far = Math.max(this.far, this.prog);

    this.skies.update(dt);
    if (live) {
      this.rules(dt, gap, storm, near);
      if (this.stage === 0 && this.phase === 'play') this.surprises.update(dt, this.scene(near, gap));
      this.sideJob(dt, gap, storm, near);
      this.director(dt, gap, storm, near);
      this.fillRoad(false);
      this.collect(dt);
    }
    for (const p of this.probes) p.update(dt, this.cam.position);
    this.tornado.update(dt, { x: tr.p.x, z: tr.p.z, v: tr.speed, s: near && near.road === m0 && near.dist < 24 ? near.s : null });
    this.truth.update(dt);
    this.sights.update(dt);
    if (live) {
      this.oddities(dt, gap, storm);
      this.overhead(dt);
    }
    this.traffic.update(dt, tr);
    this.roofCows(dt);
    if (m.kind === 'cows') this.carry(dt);
    this.cattle.update(dt, tr, this.time);
    this.cattle.flush(dt);
    this.crowd.update(dt, tr);
    this.populate(dt);

    if (live && storm && gap < 0 && tr.anchored < 0.8) {
      this.caughtT += dt;
      this.shake(dt * 3);
      if (this.caughtT > 0.3) {
        this.phase = 'caught';
        this.endT = 0;
        tr.lofted = true;
        tr.v.y += 9;
        this.truth.why = 'caught';
        this.voice.sequence([Math.random() < 0.2 ? 'close_06' : this.voice.pick('lose')]);
        this.reason = 'The tornado caught up with you.';
        this.ui.card({ tag: 'You lost', title: this.reason, end: true });
        this.chat('lose');
        this.chat('lose');
        this.snd.crash(1, 'car');
      }
    } else this.caughtT = 0;
    if (this.phase !== 'play') {
      this.endT += dt;
      if (this.phase === 'caught' && this.endT > 4.6) {
        this.phase = 'lost';
        this.endT = 0;
        this.voice.sequence([Math.random() < 0.5 ? 'lose_03' : this.voice.pick('dana_lose')]);
        this.finishUp();
        this.phase = 'paused';
      } else if (this.phase === 'lost' && this.endT > 2.4) {
        this.finishUp();
        this.phase = 'paused';
      } else if (this.phase === 'won' && this.endT > 4.2) {
        this.finishUp();
        this.phase = 'paused';
      }
    }
    this.camera(dt, gap);
    this.traffic.clearLens(dt, this.cam.position, this.inCab ? null : tr.p);
    this.tyres(dt);
    this.wakes(dt);
    this.readouts(dt, gap, storm, near);
  }

  private plucked = 0;
  private rolled = false;
  /** Things that happen on the side: the antennas come off in the worst of the wind, and once in a while somebody's trampoline comes by. */
  private oddities(dt: number, gap: number, storm: boolean) {
    const tr = this.truck;
    // Where one goes, the other follows.
    this.plucked = this.truth.ago('antenna') > 2 && (!storm || this.truth.wind < 44 || tr.lofted) ? Math.max(0, this.plucked - dt) : this.plucked + dt;
    if (this.plucked > 1.1) {
      this.plucked = 0.1;
      const a = this.hero.pluck();
      if (a) {
        this.world.debris.spawn({ prim: 'cyl', tex: 0, emis: 0, hold: 0, index: 0, live: true, color: _tint.set('#26292a'), pos: a.at, quat: tr.q, size: _u.set(0.03, a.long, 0.03) }, _v2.copy(tr.v).setY(tr.v.y + 5), 6);
        this.snd.crash(0.22, 'metal');
        if (this.truth.ago('antenna') > 3) this.soon('torn', 5, 0.25, 3);
        this.truth.note('antenna');
      }
    }
    if (!this.rolled && storm && this.t > 24 && gap > 60 && gap < 330 && this.stage === 0 && Math.random() < dt / 170 && this.sights.bounce()) this.rolled = true;
    if (this.sights.there && this.truth.ago('trampoline') > 20) {
      this.truth.note('trampoline');
      this.soon('trampoline', 4, 0, 2.5);
    }
  }

  private lookT = 0;
  /** He points out what is up there once it has been in plain sight for a moment, not when it leaves the ground somewhere in the dust. */
  private overhead(dt: number) {
    if ((this.lookT -= dt) > 0) return;
    this.lookT = 0.1;
    const f = this.truth;
    for (const c of this.traffic.cars) {
      if (!c.on || !(c.ride || c.fly)) c.shown = 0;
      if (c.shown > 3 || !(c.ride || c.fly)) continue;
      // In sight for more than a blink, and for as long as it takes to say so.
      const now = c.on && f.flies(c), next = _v.copy(c.p).sub(c.was).multiplyScalar(7).add(c.p);
      c.was.copy(c.p);
      c.shown = now ? c.shown + 1 : 0;
      if (c.shown < (c.fly ? 3 : 4) || (!c.fly && !f.flies(c, next))) {
        c.shown = Math.min(c.shown, 3);
        continue;
      }
      c.shown = 4;
      f.lifted = c;
      f.note('lift-off');
      if (c.fly) this.soon('ev_flying', 4, 0, 1);
      else this.soon('loft', 3, 0, 1, 14);
    }
    if (f.ago('tree') > 4) this.world.timber.aloft((p, tall) => {
      if (f.ago('tree') < 4 || !f.up(p, tall * 0.7, 30)) return;
      if (this.treeUp !== p) this.treeN = 0;
      const next = _v.copy(p).sub(this.treeWas).multiplyScalar(7).add(p);
      this.treeUp = p;
      this.treeWas.copy(p);
      if (++this.treeN < 4 || !f.up(next, tall * 0.7, 30)) return;
      f.tree = { p, long: tall * 0.7 };
      f.note('tree');
      this.soon('took', 3, 0, 1.4, 30);
    });
  }

  scene(near = this.world.land.roads.nearest(this.truck.p.x, this.truck.p.z, 60, this.mission.kind === 'free' ? undefined : this.road), gap = this.tornado.gapTo(this.truck.p.x, this.truck.p.z)): Scene {
    const m = this.mission;
    // On an open chase, whichever way along the road the tailgate points.
    const dir = m.kind === 'free' && near ? (this.truck.forward(_u).x * near.tx + _u.z * near.tz > 0 ? -1 : 1) : m.dir;
    return { road: this.road, s: this.s, dir, t: this.t, left: m.length ? m.length - this.prog : 1e6, gap, onRoad: !!near && near.road === this.road && near.dist < near.road.half + 4 };
  }
  /** Left on the keyboard is always left on the screen, whichever way that looks, unless that is switched off. What is written on the screen goes by the same rule. */
  private get swapped() {
    return !this.ahead && this.save.steerByScreen;
  }

  /** The extra job on the side: counts it, and says when it is done or gone. */
  private sideJob(dt: number, gap: number, storm: boolean, near: ReturnType<World['land']['roads']['nearest']>) {
    const q = this.side, n = this.tally;
    if (this.truck.boosting) n.loud += dt;
    if (storm && gap > 0 && gap * FT < 200) n.close += dt;
    n.off = near && near.dist < near.road.half + 2.5 ? 0 : n.off + dt;
    if (!q) return void (this.hud.side = null);
    const j = q.job;
    q.at = { near: this.near, fast: Math.max(0, -this.truck.long) * MPH, close: n.close, grab: n.grab, loud: n.loud, smash: n.smash, honk: n.honk, clean: n.hits, quiet: n.loud, road: n.off, shiny: this.truck.health }[j.id];
    if (q.state === 'open') {
      if (j.keep ? (j.id === 'clean' && n.hits > 0) || (j.id === 'quiet' && n.loud > 0.1) || (j.id === 'road' && n.off > 1.5) : q.at >= j.need) {
        q.state = j.keep ? 'lost' : 'done';
        if (q.state === 'done') this.sidePaid();
      }
    }
    const most = j.id === 'fast' ? this.top * MPH : q.at;
    this.hud.side = { state: q.state, text: q.state === 'done' ? `${j.text}: done` : j.keep || q.state === 'lost' ? `Side job: ${j.text.charAt(0).toLowerCase()}${j.text.slice(1)}` : `Side job: ${j.text.charAt(0).toLowerCase()}${j.text.slice(1)} (${Math.floor(Math.min(most, j.need))})` };
  }
  private sidePaid() {
    this.ui.pop(`Side job done, $${fmt(SIDE_PAY)}`, '#7ff0ae');
    this.snd.good(4);
    this.soon('side', 3, 0.3, 5);
  }

  /** Mission-specific goals. */
  private rules(dt: number, gap: number, storm: boolean, near: ReturnType<World['land']['roads']['nearest']>) {
    const m = this.mission;
    const h = this.hud;
    const tr = this.truck;
    const nose = tr.forward(_v);
    const ang = Math.abs(wrapAngle(Math.atan2(nose.x, nose.z) - Math.atan2(this.tornado.x - tr.p.x, this.tornado.z - tr.p.z)));
    const framed = (this.truth.framed = storm && ang < 0.33);
    const heat = clamp(160 / Math.max(gap, 25), 0.2, 4);
    h.goal = m.goal;
    h.progress = -1;
    h.hint = '';
    h.balance = null;
    if (m.kind !== 'film') {
      const t = (framed ? 900 : 260) * heat * (1 + this.score / 6000);
      this.viewers = Math.max(4, damp(this.viewers, t * 14, 0.12, dt));
    }
    if (m.kind === 'reach' || m.kind === 'convoy' || m.kind === 'trailer') {
      const left = m.length - this.prog;
      h.big = `${fmt(Math.max(0, left * FT))} ft to go`;
      h.progress = this.prog / m.length;
      if (m.kind === 'trailer') h.hint = `Radar condition ${Math.round(this.trailer.health)}%${this.trailer.jack > 0.05 ? '. It is folding! Let go of the wheel and slow down.' : this.save.help === 'off' ? '. Steer left to go right.' : this.input.usingTouch ? '. Hold Back up to speed up, let go to slow down.' : '. Hold S to speed up, let go to slow down.'}`;
      else if (this.t < 14) h.hint = this.input.usingTouch ? 'Hold Back up to speed up, let go to slow down. Brake for bends.' : 'Hold S to speed up, let go to slow down. W brakes, then drives forward. Space to scream.';
      else if (this.t < 21) h.hint = this.input.usingTouch ? 'Drag the picture to look around, tap it twice to look straight again. View changes the camera.' : `${this.input.freeLook ? 'Move the mouse' : 'Drag with the mouse'} to look around, V to look straight again. C changes the camera.`;
      if (left < m.length / 2 && left > m.length / 2 - 40) this.voice.say('dana_half', 4, 60);
      if (left <= 0) this.win();
    } else if (m.kind === 'film') {
      // The count waits while Dana reads it out.
      if (this.t < 9 && this.voice.speaking?.who === 'dana') void 0;
      else if (framed && gap < 420) this.viewers += dt * 13000 * heat * (tr.long < -4 ? 1 : 0.45);
      else {
        this.viewers = Math.max(4, this.viewers - dt * (6000 + this.viewers * 0.022));
        if (this.t > 12) this.voice.say(framed ? 'far' : 'lost', 3, framed ? 14 : 9);
      }
      if (framed) this.voice.say('film', 1, 24);
      h.big = fmt(this.viewers);
      h.progress = this.viewers / 1e6;
      h.hint = framed ? (gap < 420 ? 'In frame. Closer pays more.' : 'Too far away to see it.') : 'Point the nose at the tornado.';
      if (this.viewers >= 1e6) {
        this.voice.say('shot_02', 8, 0);
        this.win();
      }
    } else if (m.kind === 'cows') this.cowRules(dt, near);
    else if (m.kind === 'probes') this.probeRules(gap);
    else if (m.kind === 'endless') {
      const d = this.prog * FT;
      h.big = `${fmt(Math.max(0, d))} ft`;
      h.hint = `Best score ${fmt(this.bestStart)}. Now ${fmt(this.score)}.`;
      const ch = this.tornado.chase!;
      ch.max = Math.min(this.spec.reverse + 4, 19 + this.t * 0.045);
      ch.min = Math.min(17, 7.5 + this.t * 0.03);
      ch.gap = Math.max(58, 125 - this.t * 0.22);
      const lv = Math.floor(this.prog / 1100);
      if (lv > this.endless) {
        this.endless = lv;
        const now = (['cone', 'stovepipe', 'drill', 'multi', 'wedge'] as ShapeId[])[Math.min(4, lv)];
        this.tornado.morph(now);
        this.tornado.live({ arc: ['trunk', 'bowl', 'landspout', 'multi', 'dusty', now], hold: 16, twins: 0.35 }, 15);
        const mood = this.dealt.moods[(lv - 1) % this.dealt.moods.length];
        this.wx.strike(this.cam.position, this.facing, 700);
        this.light.set(mood, 9);
        this.brew(this.another(), false, mood);
        Object.assign(m, { mood, rain: SKY[mood].rain, hail: SKY[mood].hail, bolts: mood === 'night' ? 3.5 : 9 });
        this.wx.boltEvery = m.bolts;
        this.ui.pop(`Stage ${lv + 1}: ${SHAPES[now].name}`, '#f0b51c');
        this.snd.good(lv);
      }
    } else if (m.kind === 'finale') this.finaleRules(dt, gap);
    else this.freeRules(dt, gap, framed, heat);
    if (m.reverseOnly && this.stage === 0 && (!near || near.dist > 24)) h.hint = 'It is coming straight for you. Get back on the road.';
    // Leaning on something that will not move: say how to get off it.
    if (this.pinT > 0.5 && this.input.back > 0) h.hint = this.input.usingTouch ? 'Stuck. Hold Brake to pull forward.' : 'Stuck. Hold W to pull forward.';
    this.peak = Math.max(this.peak, this.viewers);
    if (this.save.vol.master >= 0) h.viewers = this.viewers;
  }

  private cowRules(dt: number, near: ReturnType<World['land']['roads']['nearest']>) {
    const h = this.hud;
    const tr = this.truck;
    h.big = `${this.roof.length} of 5`;
    h.progress = this.roof.length / 5;
    h.hint = this.missed ? `Missed ${this.missed}. You lose at ${COWS_LOST}.` : `Get the truck over the yellow ring. Miss ${COWS_LOST} and you lose.`;
    this.dropT -= dt;
    if (this.dropT < 0 && near && this.drops.length < 2) {
      this.dropT = 6.2;
      const T = 3.5;
      const a = this.world.land.roads.at(this.road, this.s);
      const wide = Math.min(2.9, this.road.half - 1);
      const lat = (Math.random() - 0.5) * 2 * wide;
      const x = a.x - a.tz * lat;
      const z = a.z + a.tx * lat;
      const y = this.world.land.ground(x, z);
      // The one that is on its way round to this side.
      const l = this.circling, far = (q: (typeof l)[0]) => (q.t < RISE ? 1e9 : hypot(q.cow.p.x - tr.p.x, q.cow.p.z - tr.p.z)), up = l.length ? l.reduce((a, q) => (far(q) < far(a) ? q : a)) : null;
      const flown = !!up && far(up) < 1e9, cow = flown ? up!.cow : this.cattle.spawn(x, z);
      if (cow) {
        if (flown) l.splice(l.indexOf(up!), 1);
        else { cow.p.set(this.tornado.x, y + 135, this.tornado.z); cow.v.set(0, 0, 0); }
        const h = cow.p.y - y, vx = cow.v.x, vz = cow.v.z;
        cow.state = 'air';
        cow.target = new THREE.Vector3(x, y, z);
        cow.v.y = (-h + 0.5 * 9.8 * T * T) / T;
        cow.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(6);
        const ring = new THREE.Mesh(this.ringGeo, through(new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2, 0.2), opacity: 0.9, depthTest: false })));
        ring.position.set(x, y + 0.25, z);
        ring.renderOrder = 20;
        this.world.scene.add(ring);
        this.drops.push({ cow, size: cow.size, lat, x0: cow.p.x, z0: cow.p.z, h, vx, vz, x, y, z, t: 0, T, ring });
        this.snd.moo(true, 0.8);
        this.soon('haz_cow_air', 3, 0.2, 3, 7);
        if (!this.roof.length && !this.missed) this.soon('m3_weed', 4, 0.3, 1.6);
      }
    }
    this.hero.root.updateMatrixWorld(true);
    const inv = this.hero.root.matrixWorld.clone().invert();
    this.cue = null;
    this.drops = this.drops.filter((d) => {
      d.t += dt;
      const k = 1 - d.t / d.T;
      d.ring.scale.setScalar(1 + Math.max(0, k) * 1.1);
      // The ring keeps pace along the road, in plain sight, so catching is all about being on the right side of it.
      if (k > 0) {
        // The storm lets go of her, she sails over and comes straight down at the end.
        const e = k * k * (3 - 2 * k), t = Math.min(d.t, d.T), go = t * k * k * k;
        if (near && near.road === this.road) {
          const a = this.world.land.roads.at(this.road, this.s + this.mission.dir * 0.7);
          d.x = a.x - a.tz * d.lat;
          d.z = a.z + a.tx * d.lat;
          d.y = this.world.land.ground(d.x, d.z);
          d.ring.position.set(d.x, d.y + 0.25, d.z);
        }
        const x = d.x + (d.x0 - d.x) * e + d.vx * go, z = d.z + (d.z0 - d.z) * e + d.vz * go;
        d.cow.p.y = d.y + d.h + ((-d.h + 0.5 * 9.8 * d.T * d.T) / d.T) * t - 4.9 * t * t;
        d.cow.v.x = ((d.x - d.x0) * 6 * k * (1 - k)) / d.T;
        d.cow.v.z = ((d.z - d.z0) * 6 * k * (1 - k)) / d.T;
        d.cow.p.x = x;
        d.cow.p.z = z;
        d.cow.led = true;
        d.cow.size = 1 + (d.size - 1) * k * k;
      }
      const f = tr.forward(_s), off = (d.z - tr.p.z) * f.x - (d.x - tr.p.x) * f.z;
      const lined = Math.abs(off) < 1.5;
      (d.ring.material as THREE.MeshBasicMaterial).color.setRGB(lined ? 0.1 : 1.5, lined ? 1.3 : 1, lined ? 0.4 : 0.08);
      const side = lined ? null : (off > 0) !== this.swapped ? 'right' : 'left';
      this.cue = { side, text: side ? `Cow! Go ${side}` : 'Cow! Hold it there' };
      const p = _u.copy(d.cow.p).applyMatrix4(inv);
      if (p.y < 2.3 && p.y > 0.2 && d.cow.v.y < 0 && Math.abs(p.x) < 2.2 && p.z > -4.2 && p.z < 2.8) {
        d.cow.state = 'roof';
        d.cow.size = 1;
        d.cow.target = null;
        d.cow.slot = this.roof.length;
        d.cow.landed = 0;
        d.cow.from.copy(p);
        d.cow.fromQ.copy(this.hero.root.quaternion).invert().multiply(d.cow.q);
        this.roof.push(d.cow);
        this.world.scene.remove(d.ring);
        this.score += 900;
        this.shake(0.4);
        this.snd.crash(0.35, 'cow');
        this.snd.moo(false);
        this.snd.good(this.roof.length);
        this.ui.pop('Cow secured +900', '#f0b51c');
        this.truth.note('caught');
        this.soon('caught', 5, 0, 2.6, 3);
        this.chat('cow');
        if (this.roof.length >= 5) {
          // A clean, quick job has to pay better than a long, clumsy one.
          this.score += Math.max(0, COWS_LOST - this.missed) * 2000;
          this.win();
        }
        return false;
      }
      return true;
    });
    if (this.missed >= COWS_LOST) this.lose(`You let ${this.missed} cows hit the ground.`, 'cows');
  }

  /** One of them is on its way down, with time left to get under her. */
  get coming() { return this.drops.some((d) => d.t < d.T * 0.6); }
  /** Some of the cows go round the storm the whole time, clear of its dust. Behind it they fly high, on the side of the truck low and wide, near enough to be known for cows even through
   *  a wet windshield. The ones that come down are taken from these. */
  private circling: { cow: Cow; a: number; r: number; h: number; t: number; out: number }[] = [];
  private carry(dt: number) {
    const T = this.tornado, l = this.circling;
    if (T.strength < 0.4) {
      for (const q of l) { q.cow.target = null; q.cow.size = 1; }
      l.length = 0;
      return;
    }
    while (l.length < 6) {
      const cow = this.cattle.spawn(T.x, T.z);
      if (!cow) break;
      cow.state = 'air';
      cow.target = new THREE.Vector3();
      cow.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(4);
      l.push({ cow, a: (l.length ? l[l.length - 1].a : Math.random() * 6.283) + 0.85 + Math.random() * 0.4, r: 18 + Math.random() * 26, h: 24 + Math.random() * 38, t: this.t < 1 ? RISE : 0, out: 60 });
    }
    const tr = this.truck.p, y = this.world.land.terrain(T.x, T.z), to = Math.atan2(tr.x - T.x, tr.z - T.z), d = hypot(tr.x - T.x, tr.z - T.z);
    for (const q of l) {
      // Round first, then how far out she is there. The other way about, `out` is a frame old and she shakes whenever frames differ in length.
      q.a += (27 / q.out) * dt;
      // A new one comes up out of the dust at the foot. `w`: how far round to the side of the truck it is.
      const k = sat((q.t += dt) / RISE), e = k * k * (3 - 2 * k), w = e * ((1 + Math.cos(q.a - to)) / 2) ** 2;
      const h = lerp(3 + (q.h - 3 + Math.sin(this.time * 0.8 + q.h) * 3) * e, 5 + q.h * 0.2, w), f = funnelAt(h, _f), near = f.r + q.r * (0.3 + 0.7 * e), r = (q.out = near + Math.max(0, d - 70 - q.r - near) * w);
      const x = f.x + Math.sin(q.a) * r, z = f.z + Math.cos(q.a) * r, land = this.world.land.terrain(x, z), p = _u.set(x, Math.max(lerp(y, land, w) + h, land + 4), z);
      if (q.t > dt && dt > 0) q.cow.v.copy(p).sub(q.cow.p).divideScalar(dt).clampLength(0, 60);
      q.cow.p.copy(p);
      q.cow.led = true;
      q.cow.size = 1 + (clamp(hypot(x - tr.x, z - tr.z) / 23, 1, 4.4) - 1) * e;
    }
  }

  private shedCow() {
    const c = this.roof.pop();
    if (!c) return;
    c.state = 'air';
    c.target = null;
    c.v.copy(this.truck.v).multiplyScalar(0.5);
    c.v.y = 5;
    c.w.set(3, 1, 2);
    this.ui.pop('Hard hit. A cow fell off', '#ffb3a6');
    this.truth.note('shed');
    this.soon('missed', 5, 0, 3.2, 3);
    this.snd.moo(true);
  }
  private roofCows(dt: number) {
    if (!this.roof.length) return;
    this.hero.root.updateMatrixWorld(true);
    // They are heavy and lying down. All they do is lean a little when the truck brakes, pulls away or corners, then settle.
    const w = this.sway, f = this.truck.forward(_u), step = Math.min(dt, 1 / 30);
    const across = this.truck.v.x * f.z - this.truck.v.z * f.x, along = this.truck.v.x * f.x + this.truck.v.z * f.z;
    const push = (now: number, was: number) => clamp(((now - was) / Math.max(dt, 1e-3)) * 0.006, -0.05, 0.05);
    // Turning throws them outward: speed times how fast the truck is turning.
    const ax = push(across, w.lx) + clamp(along * this.truck.w.y * 0.006, -0.05, 0.05), az = push(along, w.lz);
    w.lx = across;
    w.lz = along;
    w.vx += (60 * (ax - w.x) - 10 * w.vx) * step;
    w.vz += (60 * (-az - w.z) - 10 * w.vz) * step;
    w.x += w.vx * step;
    w.z += w.vz * step;
    _q2.setFromEuler(_e.set(w.z, 0, w.x));
    // Lying down across the mattress: three side by side, two more in the dips between them.
    this.roof.forEach((c, i) => {
      const top = i > 2, z = top ? -1.27 + (i - 3) * 0.84 : -0.85 + [0, -0.84, 0.84][i];
      c.landed = Math.min(1, c.landed + dt * 1.9);
      const k = c.landed, e = k * k * (3 - 2 * k), dip = Math.sin(k * Math.PI);
      // Caught on the edge or the bonnet, she scrambles up and over instead of through the truck.
      const hop = dip * Math.max(0, PAD_TOP + 0.5 - c.from.y) * 0.8;
      _v.set((i % 2 ? 0.1 : -0.1) + (top ? 0.05 : 0), top ? 0.6 : 0, 0).applyQuaternion(_q2);
      _v.z += z;
      _v.y += PAD_TOP - this.cattle.belly - dip * 0.05;
      c.p.copy(c.from).lerp(_v, e);
      c.p.y += hop;
      c.p.applyMatrix4(this.hero.root.matrixWorld);
      _q1.setFromEuler(_e.set(0, (i % 2 ? 1 : -1) * Math.PI * 0.5 + (i - 2) * 0.05, 0)).premultiply(_q2);
      c.q.copy(c.fromQ).slerp(_q1, e).premultiply(this.truck.q);
      this.cattle.pose(c, this.time);
    });
  }

  private dropProbe() {
    if (this.probeStock <= 0) {
      this.ui.pop('No probes left', '#ffb3a6');
      return;
    }
    const tr = this.truck;
    if (this.probes.some((p) => !p.done && hypot(p.x - tr.p.x, p.z - tr.p.z) < 45)) {
      this.ui.pop('Too close to the last probe', '#ffb3a6');
      return;
    }
    // Off the roof rack and over the side, so the truck is never between you and it.
    const f = tr.forward(_v), side = this.probeStock % 2 ? 1 : -1;
    // It leaves with the truck's own speed, so it sails along beside you before it lands.
    const x = tr.p.x + tr.v.x * THROW + f.x * 4.5 + f.z * 3.1 * side, z = tr.p.z + tr.v.z * THROW + f.z * 4.5 - f.x * 3.1 * side;
    const p = new Probe(_s.set(0, 2.1, -1.5).applyMatrix4(this.hero.root.matrixWorld).clone(), x, this.world.land.ground(x, z), z);
    p.onLand = () => {
      this.snd.clunk();
      this.wx.burst('dust', 14, x, this.world.land.ground(x, z) + 0.2, z, 2.6, 1.4, 0, 0, 1.2);
    };
    this.world.scene.add(p.mesh);
    this.probes.push(p);
    this.probeStock--;
    this.hero.load(this.probeStock);
    this.snd.clunk();
    this.ui.pop('Probe away', '#ff8a3c');
    this.truth.note('planted');
    this.soon('planted', 4, 0, 2.6, 4);
  }
  private probeRules(gap: number) {
    const h = this.hud;
    h.big = `${this.probeHits} of 5`;
    h.progress = this.probeHits / 5;
    // While one is waiting, say how far the storm still has to come.
    const wait = this.probes.filter((p) => !p.done).map((p) => hypot(p.x - this.tornado.x, p.z - this.tornado.z) - this.tornado.shape.r0 - 10);
    const key = this.input.usingTouch ? 'Tap Use' : 'Press E';
    h.hint = wait.length ? `The storm is ${fmt(Math.max(0, Math.round((Math.min(...wait) * 3.28) / 10) * 10))} ft from your probe.${this.probeStock ? ` ${key} to throw another, ${this.probeStock} left.` : ''}` : `${key} to throw a probe in its path. ${this.probeStock} left on the roof.`;
    const R = this.tornado.shape.r0 + 10;
    for (const p of this.probes) {
      if (p.done) continue;
      const d = hypot(p.x - this.tornado.x, p.z - this.tornado.z);
      p.min = Math.min(p.min, d);
      if (d < R) {
        p.done = true;
        p.burst();
        this.probeHits++;
        const pts = Math.round(1100 + clamp(260 - gap, 0, 220) * 5);
        this.score += pts;
        this.ui.pop(`Direct hit +${fmt(pts)}`, '#f0b51c');
        this.ui.pop(`Probe ${this.probeHits}: ${Math.round(this.tornado.peak * 2.237)} mph, pressure down ${Math.round(dip(this.tornado.peak))} mb`, '#cfe3ea');
        this.snd.good(this.probeHits);
        this.truth.note('gotit');
        this.soon('gotit', 5, 0, 2.6, 3);
        if (this.probeHits >= 5) this.win();
      } else if (d > p.min + 45 && p.min < 160) {
        p.done = true;
        this.ui.pop('It missed the probe', '#ffb3a6');
        this.truth.note('missit');
        this.soon('missit', 4, 0, 2.6, 4);
      }
    }
    if (this.probeStock <= 0 && this.probeHits < 5 && this.probes.every((p) => p.done)) this.lose('You ran out of probes before five of them were hit.', 'probes');
  }

  private finaleRules(dt: number, gap: number) {
    const m = this.mission;
    const h = this.hud;
    const tr = this.truck;
    if (this.stage === 0) {
      const left = m.length - this.prog;
      h.big = `${fmt(Math.max(0, left * FT))} ft to go`;
      h.progress = this.prog / m.length;
      if (left <= 0) {
        // It arrives as a wedge and stays one.
        this.stage = 1;
        this.tornado.live(null);
        this.tornado.morph('wedge');
        this.voice.say('anchor_01', 8, 0);
        this.finish.visible = false;
        this.ui.pop('Stop here and drop the spikes', '#f0b51c');
      }
    } else if (this.stage === 1) {
      h.goal = 'Stop and drop the spikes';
      h.big = tr.anchored > 0.8 ? 'Hold on' : tr.speed > 2.5 ? 'Stop the truck' : this.input.usingTouch ? 'Hold Use' : 'Hold F';
      h.hint = 'It is coming straight over you.';
      const ch = this.tornado.chase;
      if (ch && tr.anchored > 0.8) {
        this.tornado.chase = null;
        this.tornado.aim = { x: tr.p.x, z: tr.p.z, v: 17 };
      }
      if (tr.anchored > 0.8 && gap < -20) {
        this.stage = 2;
        this.insideT = 0;
        this.voice.say('close_04', 8, 0);
      }
    } else if (this.stage === 2) {
      this.insideT += dt;
      h.goal = 'Inside the tornado';
      const fight = this.insideT < 13;
      if (fight) {
        // Gusts push the needle; steer against them.
        const g = Math.sin(this.time * 1.9) * 0.9 + Math.sin(this.time * 4.3 + 1) * 0.55;
        this.strainV += (g * 1.5 + this.strain * 1.2 + this.input.steer * 4.4) * dt;
        this.strainV *= Math.exp(-1.7 * dt);
        this.strain = clamp(this.strain + this.strainV * dt, -1, 1);
        h.balance = this.strain;
        const left = Math.ceil(13 - this.insideT);
        h.big = left === 1 ? '1 second' : `${left} seconds`;
        h.hint = '';
        this.shake(dt * 0.9);
        if (Math.abs(this.strain) > 0.93) {
          this.damage(dt * 26);
          this.shake(dt * 2);
        }
        if (Math.random() < dt * 2) this.wx.burst('spark', 8, tr.p.x, tr.p.y, tr.p.z, 4, 3);
      } else {
        this.strainV = 0;
        U.uEye.value = damp(U.uEye.value, 1, 1.4, dt);
        h.big = this.rocket ? 'Data incoming' : this.input.usingTouch ? 'Tap Use to launch' : 'Press E to launch';
        h.hint = this.rocket ? 'Look up to watch it go.' : 'The eye. Put the rocket up it.';
        this.voice.say('anchor_03', 5, 30);
      }
      if (this.rocket) {
        const r = this.rocket;
        r.t += dt;
        r.v += 15 * dt;
        r.mesh.position.y += r.v * dt;
        r.mesh.rotation.y += dt * 8;
        this.wx.burst('smoke', 2, r.mesh.position.x, r.mesh.position.y - 1, r.mesh.position.z, 0.6, -2, 0, 0, 1.6);
        this.wx.burst('spark', 2, r.mesh.position.x, r.mesh.position.y - 0.9, r.mesh.position.z, 1, -6);
        if (r.t > 4.2) {
          this.score += 5000;
          this.win();
        }
      }
    }
  }
  private launch() {
    if (this.insideT < 13) return;
    const g = new THREE.Group();
    const m = new Mesher().cyl(0, 0, 0, 0.11, 1.3, '#f4f2ea').cyl(0, 0.85, 0, 0.11, 0.42, '#b3261c', [0, 0, 0], 0.01);
    for (let i = 0; i < 3; i++) m.box(Math.cos(i * 2.094) * 0.18, -0.55, Math.sin(i * 2.094) * 0.18, 0.22, 0.32, 0.03, '#b3261c', [0, -i * 2.094, 0]);
    g.add(new THREE.Mesh(m.build(), new THREE.MeshStandardMaterial({ vertexColors: true, emissive: '#ffffff', emissiveIntensity: 0.15 })));
    g.scale.setScalar(1.9);
    g.position.copy(this.truck.p);
    g.position.y += 2.6;
    this.world.scene.add(g);
    this.rocket = { mesh: g, v: 2, t: 0 };
    this.voice.say('rocket_01', 8, 0);
    this.snd.boost();
  }

  private freeRules(dt: number, gap: number, framed: boolean, heat: number) {
    const h = this.hud;
    const t = this.tornado;
    this.freeT -= dt;
    if (this.freeT < 0) {
      if (this.forming) {
        // Down it comes.
        this.forming = false;
        t.want = 1;
        this.freeT = 110 + Math.random() * 70;
        this.soon('drop', 5, 0.8, 9);
        this.ui.pop(`${SHAPES[t.id].name} on the ground`, '#f0b51c');
      } else if (t.want < 0.5) {
        const shape = (['rope', 'cone', 'stovepipe', 'drill', 'multi', 'wedge', 'needle', 'landspout', 'dusty'] as ShapeId[])[Math.floor(Math.random() * 9)];
        t.renew(shape);
        t.live({ arc: ([['cone', 'bowl', 'wedge', 'multi', 'rope'], ['stovepipe', 'multi', 'cone', 'trunk'], ['trunk', 'drill', 'cone', 'bowl', 'trunk'], ['landspout', 'dusty', 'bowl', 'multi', 'needle']] as ShapeId[][])[Math.floor(Math.random() * 4)], hold: 20, twins: 0.35 }, 18);
        // The last one has rained itself out. The same cloud grows into a different storm.
        if (this.freed++) this.brew(this.another(), false);
        t.heading = Math.atan2(this.truck.p.x - t.x, this.truck.p.z - t.z) + (Math.random() - 0.5) * 0.8;
        // It turns for a while and lets its wall cloud down before anything comes out of it.
        this.forming = true;
        this.freeT = 8;
        this.soon('drop', 5, 0.3, 4);
      } else if (!this.roping) {
        this.roping = true;
        t.live(null);
        t.morph('rope');
        this.freeT = 9;
      } else {
        this.roping = false;
        t.want = 0;
        this.soon('dying', 3, 0.3, 3);
        this.freeT = 20;
      }
    }
    if (framed && gap < 650) this.filmed += dt * 42 * heat * (this.truck.long < -3 ? 2 : 1);
    h.goal = 'Open chase';
    h.big = `$${fmt(this.filmed)}`;
    h.hint = t.want < 0.5 ? (t.layers.fun > 0.15 && !this.forming ? 'It is roping out. Another one may follow.' : 'Nothing on the ground yet.') : framed && gap < 650 ? (this.truck.long < -3 ? 'Filming in reverse pays double.' : 'Filming. Back up to double it.') : 'Point the nose at the storm to film it.';
    const g = this.world.places.gas;
    if (this.truck.health < 60) h.hint = `Stop at the gas station in ${this.world.place.town} to fix the truck.`;
    if (hypot(this.truck.p.x - g.x, this.truck.p.z - g.z) < 27 && this.truck.speed < 2 && this.truck.health < 100) {
      this.truck.health = Math.min(100, this.truck.health + dt * 22);
      if (this.truck.health >= 100) {
        this.hero.repair();
        this.shield.repair();
        this.ui.pop('Truck repaired', '#4be08b');
        this.snd.good();
      }
    }
  }

  /** Decides what Weed is screaming about. */
  private director(dt: number, gap: number, storm: boolean, near: ReturnType<World['land']['roads']['nearest']>) {
    const tr = this.truck;
    const m = this.mission;
    const vl = tr.long;
    this.stillT = tr.speed < 2 && tr.anchored < 0.1 ? this.stillT + dt : 0;
    this.fwdT = vl > 3 ? this.fwdT + dt : 0;
    const intro = this.t < 2, v = this.voice;
    const calm = !storm || gap > 700;
    for (const c of this.cues) if (this.time >= c.from && v.say(c.group, c.pri, c.every)) c.to = 0;
    if (this.time > this.rearc) {
      this.rearc = 1e9;
      const a = this.truth.arc, land = this.world.land;
      // It jumps on the nearest stretch that still hangs and is in the big picture, or in the mirror if there is none, or else from the wire on the ground.
      const l = [...(a.kind === 'slap' ? [a] : []), ...this.world.wires.hanging(a.x, a.z, 150)].map((q) => ({ q, up: q.y - land.terrain(q.x, q.z), far: hypot(q.x - this.cam.position.x, q.z - this.cam.position.z) })).filter((q) => q.far > 40 && q.far < 260);
      const { q } = l.find((c) => this.truth.sees(c.q.x, c.q.z, c.up - 2, c.up)) ?? l.find((c) => this.truth.shown(c.q.x, c.q.z, c.up - 2, c.up, 0, 140)) ?? {};
      if (q) this.arc('slap', q.x, q.y, q.z, 1, true);
      else this.arc('earth', a.x, land.terrain(a.x, a.z) + 0.3, a.z, 1, true);
    }
    this.cues = this.cues.filter((c) => this.time < c.to);
    if (!intro && !calm && this.stage === 0) {
      if (gap < 38) v.say('close', 4, 4.5);
      if (this.fwdT > (m.reverseOnly ? 1.6 : 0.8) && gap < 420) v.say('forward', 3, 9);
      if (this.stillT > 2.2) v.say('stuck', 3, 8);
      if (near && near.dist > near.road.half + 5 && tr.speed > 5) v.say('offroad', 2, 14);
      const every = gap < 60 ? 2.6 : gap < 110 ? 4.2 : gap < 200 ? 7 : 13;
      if (vl < 3) v.say('backup', gap < 60 ? 3 : 2, every);
      if (vl < -26) v.say('fast', 2, 80);
      if (gap > 300 && this.t > 20 && m.kind !== 'finale') v.say('safe', 1, 22);
      // He never really stops talking. Anything more urgent cuts him off.
      if (gap > 85 && this.t > 16) v.call(34);
      if (gap < 260 && this.t > 25) v.say('dana_warn', 2, 90);
      if (m.mood === 'night') v.say(this.truth.lit ? 'lit' : 'dark', 1, 17);
      if (m.kind === 'trailer') {
        // Only true when the truck is not doing it for you.
        if (this.save.help === 'off') v.say('towoff', 1, 90);
        v.say('tow', 1, 24);
      }
      if (m.kind === 'convoy' && this.t > 8) v.say('jam', 1, 24);
      if (this.t > 10 && hypot(tr.p.x, tr.p.z) < 230) v.say('town', 1, 30);
      if (this.t > 9) for (const [g, every] of REMARKS) v.say(g, 1, every);
      if (this.t > 6) v.say('ramble', 1, gap < 200 ? 6 : 9);
      if (this.wx.hailAmount > 0.2) v.say('haz_hail', 1, 45);
    } else if (m.kind === 'free' && this.t > 7) v.say('sky', 1, 21);
    // Road ahead of the tailgate: bends first, then things to hit.
    const h = this.hud;
    h.turn = null;
    this.bend = 0;
    h.cue = this.mission.kind === 'cows' ? this.cue : null;
    const sc = this.scene(near, gap), bar = h.cue ? null : this.surprises.next(sc);
    if (bar && sc.onRoad) {
      const a = this.world.land.roads.at(sc.road, sc.s + sc.dir * Math.max(4, bar.d)), f = tr.forward(_s);
      // How far the clear side is from the line the truck is on now, across the road.
      const off = ((a.x - a.tz * bar.lat - tr.p.x) * f.z - (a.z + a.tx * bar.lat - tr.p.z) * f.x) * -1, now = (near?.side ?? 0) - bar.lat;
      const side = Math.abs(now) < 1.5 ? null : off > 0 !== this.swapped ? 'right' : 'left';
      h.cue = { side, text: side ? `${bar.name}! Go ${side}` : `${bar.name}! Stay there` };
    }
    h.behind = 999;
    if (near && near.road.kind !== 'street') {
      const travel = -vl > 2 ? Math.sign(-(tr.forward(_v).x * near.tx + _v.z * near.tz)) || m.dir : 0;
      if (travel) {
        for (let d = 40; d <= 150; d += 14) {
          const c = this.world.land.roads.curvature(near.road, near.s + travel * d) * travel;
          if (Math.abs(c) < 0.0072) continue;
          // Curving right in the direction of travel is a left on screen when facing the storm.
          const right = c > 0;
          // With the help off, a trailer goes the opposite way to the wheel.
          const screenRight = (this.swapped ? right : !right) !== (this.trailer.on && this.save.help === 'off');
          h.turn = screenRight ? 'right' : 'left';
          this.bend = right ? 1 : -1;
          h.turnFt = d * FT;
          this.truth.bend = this.ahead ? (right ? 'left' : 'right') : right ? 'right' : 'left';
          // One call a bend.
          if (d < 85 && this.time > this.bendT && v.say(Math.random() < 0.15 ? 'haz_turn' : h.turn, WARN, 0)) this.bendT = this.time + 7;
          break;
        }
      }
      for (const c of this.traffic.cars) {
        if (!c.on || c.farm) continue;
        const dx = c.p.x - tr.p.x;
        const dz = c.p.z - tr.p.z;
        const al = -(dx * _v.x + dz * _v.z);
        const sd = Math.abs(dx * _v.z - dz * _v.x);
        // On the shoulder beyond a bend it is in nobody's way, as long as the truck keeps to the road.
        if (al > 16 && c.state === 'parked' && c.road === near.road && Math.abs(c.lane) > near.road.half + 0.8 && Math.abs(near.side) < near.road.half - 0.6) continue;
        if (al > 0 && al < 75 && sd < 2.6) {
          h.behind = Math.min(h.behind, al);
          if (al < 60 && vl < -7) {
            this.truth.car = c;
            v.say(c.kind === 'tractor' ? 'haz_tractor' : 'haz_car', WARN, 8);
          }
        }
      }
      if (vl < -7) for (const c of this.cattle.cows) {
        if (!c.on || (c.state !== 'graze' && c.state !== 'run')) continue;
        const dx = c.p.x - tr.p.x, dz = c.p.z - tr.p.z, al = -(dx * _v.x + dz * _v.z);
        if (al > 0 && al < 55 && Math.abs(dx * _v.z - dz * _v.x) < 2.6) v.say('haz_cow', WARN, 10);
      }
      this.truth.bridge = vl < -6 ? [0, 12, 24, 36, 48].find((d) => this.world.land.roads.at(near.road, near.s + travel * d).bridge) ?? 999 : 999;
      if (this.truth.bridge > 900) this.bridgeAt = Math.random() < 0.35 ? 13 : 49;
      else if (this.truth.bridge < this.bridgeAt) v.say('haz_bridge', WARN, 25);
    }
    // Out in a field there are poles and bales to back into.
    if (near && near.dist > near.road.half + 2 && vl < -7 && (this.blockT -= dt) < 0) {
      this.blockT = 0.2;
      this.truth.block = '';
      const f = tr.forward(_v);
      this.world.colliders.query(tr.p.x - f.x * 22, tr.p.z - f.z * 22, 24, (k) => {
        if (!k.on || (k.owner.kind !== 'pole' && k.owner.kind !== 'bale')) return;
        const dx = k.owner.x - tr.p.x, dz = k.owner.z - tr.p.z, al = -(dx * f.x + dz * f.z);
        if (al > 4 && al < 42 && Math.abs(dx * f.z - dz * f.x) < 2.2) this.truth.block = k.owner.kind;
      });
      if (this.truth.block) v.say(`haz_${this.truth.block}`, WARN, 12);
    }
    if (this.finish.visible && gap < 400 && m.length - this.prog < 60 && this.stage === 0) h.turn = null, (this.bend = 0);

    this.chatT -= dt;
    if (this.chatT < 0) {
      this.chatT = storm && gap < 90 ? 0.55 + Math.random() * 0.5 : 1.8 + Math.random() * 2.4;
      const f = this.truth;
      this.chat(this.fwdT > 1 && f.toward > 2 ? 'forward' : storm && gap < 90 ? 'close' : gap > 320 && Math.random() < 0.4 ? (storm && f.seen ? 'far' : 'hidden') : 'idle');
    }
  }

  /** Which way round the bend behind goes, as those in the cab see it: 1 towards the driver's side, -1 towards Weed's, 0 for none. */
  private bend = 0;
  /** Seconds he goes on as if he were still talking, so the gaps between his words do not make his hands jump, and until he may think of something else to do. */
  private talk = 0;
  private stay = 0;

  /** What the two in the cab do with their hands, and where they look. */
  private crew(dt: number, panic: number, gap: number) {
    const tr = this.truck, T = this.time, w = this.hero.weed, d = this.hero.driver, f = this.face.weed, storm = this.tornado.strength > 0.05;
    // Where the storm is, seen from the cab: radians to the left of straight ahead.
    const at = wrapAngle(Math.atan2(this.tornado.x - tr.p.x, this.tornado.z - tr.p.z) - tr.heading), there: Gesture = Math.abs(at) < 0.6 ? 'point' : Math.abs(at) > 2.4 ? 'back' : at > 0 ? 'across' : 'side';
    this.talk = this.voice.level > 0.15 ? 0.8 : this.talk - dt;
    this.stay -= dt;
    let g = w.gesture;
    const quiet: Gesture = gap < 120 ? 'brace' : 'radar';
    if (this.phase === 'won') g = 'cheer';
    else if (this.phase === 'title') g = Math.sin(T * 0.7) > 0 ? there : 'hands';
    else if (this.phase === 'play' && (this.stay < 0 || (this.talk > 0 && g === quiet))) {
      const beat = Math.floor(T / 1.7) % 4;
      g = this.talk <= 0 ? quiet : this.bend && beat < 2 ? (this.bend > 0 ? 'across' : 'side') : gap < 70 && beat !== 1 ? 'hands' : beat === 3 ? 'back' : storm ? there : 'hands';
    } else if (tr.lofted) g = 'brace';
    if (g !== w.gesture) this.stay = 1.5;
    w.gesture = f.gesture = g;
    // He looks where he points, and otherwise at the storm, with a glance at the radar, over his shoulder, or at whoever is driving.
    const look = storm ? clamp(at, -1.1, 1.1) : 0, idle = Math.sin(T * 0.9) * 0.14 + Math.sin(T * 0.37) * 0.1, round = T % 11, up = 0.1 + 0.22 * this.tornado.strength * sat(1 - gap / 320);
    let yaw = look + idle, pitch = up;
    if (g === 'side') [yaw, pitch] = [-1.05, 0.02];
    else if (g === 'across') [yaw, pitch] = [0.95, 0.04];
    else if (g === 'back') [yaw, pitch] = [1.15, 0.02];
    else if (g === 'radar' && round < 5) [yaw, pitch] = [0.78 + idle * 0.3, -0.4];
    else if (round > 9.4) [yaw, pitch] = [1.05, 0.02];
    w.lookYaw = yaw;
    w.lookPitch = pitch;
    // In his own picture he keeps his face to the lens.
    f.lookYaw = clamp(yaw * 0.62, -0.62, 0.6);
    f.lookPitch = pitch * 0.7;
    // Backing up, Dana drives by the mirrors, with a look at the storm now and then.
    const eyes = T % 4.4, rear = tr.long < 1;
    d.lookYaw = this.input.glance ? -1.15 : !rear ? idle * 0.6 : eyes < 2.4 ? -0.55 : eyes < 3.3 ? 0.7 : look * 0.5;
    d.lookPitch = this.input.glance ? 0 : !rear ? -0.02 : eyes < 2.4 ? 0.16 : -0.04;
    d.open = 0;
    d.panic = panic * 0.4;
    w.open = this.voice.level;
    w.panic = panic;
    w.toward = f.toward = clamp(at, -1.5, 1.5);
    Object.assign(f.push, w.push);
  }

  /** Keeps traffic, parked chasers and pickups coming, always beyond the tailgate. */
  private fillRoad(first: boolean) {
    const m = this.mission;
    if (m.kind === 'free') {
      if (!first && (this.spawnT -= 1 / 60) > 0) return;
      this.spawnT = 1.2;
      if (this.traffic.active < 12) {
        const n = this.world.land.roads.nearest(this.truck.p.x, this.truck.p.z, 80);
        if (n && n.road.kind !== 'street') {
          const s = n.s + (Math.random() < 0.5 ? -1 : 1) * (170 + Math.random() * 220);
          if (n.road.closed || (s > 20 && s < n.road.length - 20)) this.spawnCar(n.road, s, Math.random() < 0.5 ? 1 : -1, Math.random() < 0.2);
        }
      }
      return;
    }
    const total = m.traffic + m.oncoming + m.parked;
    if (!total) return;
    const dens = clamp(560 / total, 30, 240);
    const me = m.s + m.dir * this.prog;
    let guard = 0;
    while ((this.headS - me) * m.dir < (first ? 420 : 380) && guard++ < 24) {
      this.headS += m.dir * dens * (0.6 + Math.random() * 0.8);
      const done = m.length ? (this.headS - m.s) * m.dir > m.length + 60 : false;
      if (done || (!this.road.closed && (this.headS < 30 || this.headS > this.road.length - 30))) continue;
      const r = Math.random() * total;
      if (r < m.traffic) this.spawnCar(this.road, this.headS, m.dir, false);
      else if (r < m.traffic + m.oncoming) this.spawnCar(this.road, this.headS, -m.dir as 1 | -1, false);
      else this.spawnCar(this.road, this.headS, Math.random() < 0.5 ? 1 : -1, true);
    }
  }
  /** Where a crowd of chasers is what it is about, they are the first thing to see: a row of them on the far shoulder, beside the truck and along the way out. */
  private gather() {
    const m = this.mission, r = this.road, L = this.world.land.roads, side = -m.dir;
    // Straight behind the truck at any moment on the way there, it looks as if there is going to be a crash.
    const inLine = (x: number, z: number, d: number) => {
      for (let q = 0; q < d - 6; q += 5) { const a = L.at(r, m.s + m.dir * q), k = (m.dir * r.half) / 2; if (Math.abs((x - a.x + a.tz * k) * a.tz - (z - a.z - a.tx * k) * a.tx) < 4.6) return true; }
      return false;
    };
    for (const d of [-14, -26, -38, -50, -62, 44, 62, 81]) for (let i = 0; i < 3; i++) {
      const q = d + Math.sign(d) * i * 4 + Math.random() * 1.5, a = L.at(r, m.s + m.dir * q), k = side * (r.half + 1.25);
      const c = inLine(a.x - a.tz * k, a.z + a.tx * k, q) ? null : this.park(r, m.s + m.dir * q, m.dir, side, CHASERS);
      // Nobody stands about next to a car the wind is already shifting.
      if (c) { c.odds.slide = Math.max(c.odds.slide, 52); break; }
    }
  }
  /** On the shoulder of that side, off the road, nose the way they will want to leave. */
  private park(road: Road, s: number, way: 1 | -1, side: number, kinds = this.dealt.cars ?? CHASERS) {
    const a = this.world.land.roads.at(road, s), lane = side * (road.half + 1.25);
    if (this.traffic.cars.some((c) => c.on && c.road === road && c.state === 'parked' && Math.abs(c.s - s) < 11) || a.bridge || (Math.abs(a.x) < 262 && Math.abs(a.z) < 165) || [-2.2, 0, 2.2].some((q) => !this.world.clear(a.x - a.tz * lane + a.tx * q, a.z + a.tx * lane + a.tz * q, 1.15))) return null;
    return this.traffic.place(road, s, way, 'parked', 0, kinds, lane);
  }
  private spawnCar(road: Road, s: number, dir: 1 | -1, parked: boolean) {
    for (const c of this.traffic.cars) if (c.on && c.road === road && Math.abs(c.s - s) < 15) return;
    if (parked) {
      const way = this.mission.kind === 'free' ? dir : this.mission.dir;
      for (let i = 0; i < 4; i++, s += way * 13) {
        // Farther along there may be the end of the road, or the last one that found no room.
        if ((!road.closed && (s < 20 || s > road.length - 20)) || this.park(road, s, way, way)) return;
      }
    }
    else this.traffic.place(road, s, dir, 'drive', this.mission.kind === 'convoy' ? 5 + Math.random() * 7 : 8 + Math.random() * 7, road.kind === 'dirt' ? ['pickup', 'tractor', 'suv'] : this.dealt.cars);
  }

  private collect(dt: number) {
    const m = this.mission;
    const tr = this.truck;
    if (m.kind !== 'free' && m.kind !== 'trailer' && this.prog + 200 > this.pickS) {
      const kind = tr.health < 55 || (tr.health < 85 && Math.random() < 0.6) ? 'wrench' : 'drink';
      const p = this.pickups.find((q) => !q.on && q.kind === kind);
      const s = m.s + m.dir * (this.pickS + 90);
      // Help comes sooner when the truck is in a bad way.
      this.pickS += (tr.health < 55 ? 190 : 300) + Math.random() * (tr.health < 55 ? 90 : 200);
      if (p && (this.road.closed || (s > 10 && s < this.road.length - 10)) && (!m.length || this.pickS < m.length)) {
        const a = this.world.land.roads.at(this.road, s);
        const lat = (Math.random() < 0.5 ? 1 : -1) * this.road.half * 0.5;
        Object.assign(p, { on: true, x: a.x - a.tz * lat, z: a.z + a.tx * lat, y: a.y + 1.15 });
        p.mesh.visible = true;
        p.mesh.position.set(p.x, p.y, p.z);
      }
    }
    for (const p of this.pickups) {
      if (!p.on) continue;
      p.mesh.rotation.y += dt * 2.4;
      p.mesh.position.y = p.y + Math.sin(this.time * 3 + p.x) * 0.12;
      const d = hypot(p.x - tr.p.x, p.z - tr.p.z);
      if (d < 2.9) {
        p.on = false;
        p.mesh.visible = false;
        this.tally.grab++;
        if (p.kind === 'crate') {
          this.score += 400;
          this.ui.pop('Sponsor crate +400', '#f0b51c');
        } else if (p.kind === 'drink') {
          this.scream = 1;
          this.score += 200;
          this.ui.pop('Pull Cord Energy: scream refilled', '#f0b51c');
        } else {
          tr.health = Math.min(100, tr.health + 35);
          this.ui.pop('Duct tape: truck +35', '#4be08b');
        }
        this.snd.good(p.kind === 'drink' ? 4 : 0);
      } else if (d > 60 && (p.x - tr.p.x) * tr.forward(_v).x + (p.z - tr.p.z) * _v.z > 0) {
        p.on = false;
        p.mesh.visible = false;
      }
    }
  }

  private populate(dt: number) {
    this.popT -= dt;
    if (this.popT > 0) return;
    this.popT = 0.5;
    const b = this.truck.forward(_v).multiplyScalar(-1);
    if (this.mission.kind !== 'cows') this.cattle.populate(this.truck.p, b.x, b.z, this.save.quality === 'low' ? 5 : 9);
    const town = Math.max(Math.abs(this.truck.p.x), Math.abs(this.truck.p.z)) < 380;
    this.crowd.populate(this.truck.p, b.x, b.z, this.cam, town || this.mission.kind === 'convoy', this.newcomers);
    this.newcomers = false;
  }

  private tyres(dt: number) {
    const tr = this.truck;
    // Steam from the radiator first, then thick dark smoke, then fire under the hood.
    if (tr.health < 65 && Math.random() < dt * (tr.health < 35 ? 15 : 7) * (this.inCab ? 0.45 : 1)) {
      const f = tr.forward(_v), s = Math.random() - 0.5;
      const x = tr.p.x + f.x * 1.9 + f.z * s, z = tr.p.z + f.z * 1.9 - f.x * s;
      this.wx.puff(tr.health < 35 ? 'soot' : 'smoke', x, tr.p.y + 0.7, z, tr.v.x * 0.6, 1.8, tr.v.z * 0.6, tr.health < 35 ? 1.3 : 0.9);
      if (tr.health < 18) this.wx.puff('spark', x, tr.p.y + 0.7, z, tr.v.x * 0.8, 2.5, tr.v.z * 0.8, 1.6);
    }
    if (tr.speed < 2) return;
    // Something hanging off scrapes along the road.
    const tip = tr.speed > 5 && Math.random() < dt * 40 ? this.hero.wreck.trailing : null;
    if (tip && tr.wheels.some((w) => w.contact && w.surface === 'road')) {
      const q = _s.copy(tip).applyMatrix4(this.hero.body.matrixWorld);
      this.wx.puff('spark', q.x, this.world.land.ground(q.x, q.z) + 0.05, q.z, tr.v.x * 0.35, 1.4, tr.v.z * 0.35, 1.2);
    }
    for (const w of tr.wheels) {
      if (!w.contact) continue;
      const k = w.surface === 'road' ? w.slip * 26 + (U.uWet.value > 0.4 ? tr.speed * 0.5 : 0) : tr.speed * 0.9;
      if (Math.random() > k * dt) continue;
      const kind = w.surface === 'road' ? (w.slip > 0.3 && U.uWet.value < 0.5 ? 'smoke' : 'splash') : U.uWet.value > 0.6 ? 'mud' : 'dust';
      this.wx.puff(kind, w.gx, w.gy + 0.15, w.gz, tr.v.x * 0.3, kind === 'mud' ? 4 : 0.8, tr.v.z * 0.3, kind === 'mud' ? 1.4 : 1, kind === 'dust' ? this.dirtOf(w.surface) : undefined);
    }
    const wet = U.uWet.value;
    // Standing water goes off to the side in a sheet as a wheel runs into it, and keeps flying while it is in there.
    if (wet > 0.25 && tr.speed > 3) for (const [i, w] of tr.wheels.entries()) {
      const deep = w.contact ? puddleAt(this.world.land, w.gx, w.gz) : 0, into = deep > 0.5 && !this.inWater[i];
      this.inWater[i] = deep > (this.inWater[i] ? 0.25 : 0.5);
      if (!into && (!this.inWater[i] || Math.random() > dt * 14)) continue;
      const k = sat(tr.speed / 24) * sat(deep * 1.4) * (into ? 1 : 0.5), f = tr.forward(_v), out = w.x < 0 ? -1 : 1;
      if (into) this.snd.splash(k);
      for (let n = into ? 13 : 3; n > 0; n--) {
        const o = (n % 4 ? out : -out) * (1 + 6.5 * k * Math.random() ** 0.7), up = (0.7 + 3.9 * k) * (0.35 + 0.65 * Math.random()), go = 0.25 + 0.4 * Math.random();
        this.wx.puff('sheet', w.gx, w.gy + 0.08, w.gz, tr.v.x * go + f.z * o, up, tr.v.z * go - f.x * o, 0.7 + 1.2 * k);
        if (n % 2) this.wx.puff('drops', w.gx, w.gy + 0.1, w.gz, tr.v.x * go + f.z * o * 1.25, up * 1.4, tr.v.z * go - f.x * o * 1.25, 1.2);
      }
    }
    // On a wet road each tyre throws up a rooster tail, and the lot hangs behind as mist.
    if (wet > 0.3 && tr.speed > 8) {
      const v = sat((tr.speed - 8) / 20) * wet;
      for (const w of tr.wheels) {
        if (!w.contact || w.surface !== 'road' || Math.random() > dt * 34 * v) continue;
        this.wx.puff('spray', w.gx, w.gy + 0.25, w.gz, tr.v.x * 0.5, 1.2 + v * 1.4, tr.v.z * 0.5, 0.7 + v);
        if (Math.random() < 0.5) this.wx.puff('drops', w.gx, w.gy + 0.1, w.gz, tr.v.x * 0.35, 2.6 * v + 0.6, tr.v.z * 0.35, 1);
      }
    }
    if (tr.boosting && this.mode !== 'cab') {
      const f = tr.forward(_v);
      for (const s of [-1, 1]) {
        const x = tr.p.x + f.z * s * 1.02 - f.x * 2.2;
        const z = tr.p.z - f.x * s * 1.02 - f.z * 2.2;
        this.wx.puff('spark', x, tr.p.y + 1.6, z, tr.v.x * 0.6 + f.x * 5, 7, tr.v.z * 0.6 + f.z * 5, 2.4);
      }
    }
  }

  /** Which wheels stand in water. */
  private readonly inWater = [false, false, false, false];
  /** What everyone else's tyres throw up: spray off a wet road, dust off a dry one that is not paved. */
  private wakes(dt: number) {
    const wet = U.uWet.value, eye = this.cam.position, look = this.cam.getWorldDirection(_u), R = Math.random;
    let left = 5;
    for (const c of this.traffic.cars) {
      if (!c.on || !left || c.ride || c.fly) continue;
      const v = hypot(c.v.x, c.v.z), dx = c.p.x - eye.x, dz = c.p.z - eye.z, d = hypot(dx, dz);
      if (v < 6 || d > 150 || dx * look.x + dz * look.z < -6 || c.p.y > this.world.land.ground(c.p.x, c.p.z) + 1.2) continue;
      const dirt = c.state === 'loose' ? !this.world.land.roads.nearest(c.p.x, c.p.z, 4.4) : c.road?.kind === 'dirt';
      if (dirt ? wet > 0.75 : wet < 0.3) continue;
      left--;
      // Far off a few big ones do for many small.
      const k = sat((v - 5) / 18), big = 1 + d / 70;
      for (let n = (dt * 52 * (0.3 + 0.7 * k)) / big + R(); n > 1; n--) {
      const fx = c.v.x / v, fz = c.v.z / v, s = (R() < 0.5 ? -1 : 1) * c.model.wid * 0.4, back = c.model.len * 0.42, x = c.p.x - fx * back + fz * s, z = c.p.z - fz * back - fx * s, y = this.world.land.ground(x, z) + 0.25;
      if (dirt) this.wx.puff('dust', x, y, z, c.v.x * 0.3, 0.9, c.v.z * 0.3, (0.9 + 0.9 * k) * big, this.dirtOf('dirt'));
      else this.wx.puff('spray', x, y, z, c.v.x * 0.55, 0.8 + 1.5 * k, c.v.z * 0.55, (1 + 1.1 * k * wet) * big);
      }
    }
  }
  private readonly dirt = { r: 1, g: 1, b: 1 };
  /** What colour the dust off this kind of ground is here, against the red dirt at home. A gravel road gives a pale one, and grass hardly any but its own chaff. */
  private dirtOf(on: 'road' | 'dirt' | 'grass') {
    const s = this.light.soil, q = this.dirt;
    if (on === 'grass') { q.r = 0.5 + 0.4 * s.r; q.g = 0.72 + 0.34 * s.g; q.b = 0.74 + 0.26 * s.b; }
    else { q.r = 0.35 + 0.68 * s.r; q.g = 0.52 + 0.68 * s.g; q.b = 0.68 + 0.66 * s.b; }
    return q;
  }
  /** The lamps that show in the wet road: our own at the back, and those of the nearest cars on the side that faces the camera. */
  private shine() {
    const L = SHINE.uLamp.value, C = SHINE.uLampCol.value, tr = this.truck, night = this.light.look.night, k = 0.5 + 0.9 * night, h = this.hero;
    for (const q of L) q.w = 0;
    SHINE.uWake.value.set(tr.p.x, tr.p.z, 0, tr.wheels.some((w) => w.contact) ? sat(tr.speed / 16) : 0);
    if (U.uWet.value < 0.1 || this.inCab) return;
    let n = 0;
    const eye = this.cam.position, put = (x: number, y: number, z: number, w: number, r: number, g: number, b: number) => { if (n < L.length && w > 0.02) { L[n].set(x, y, z, w * k); C[n++].set(r, g, b); } };
    const m = h.body.matrixWorld, f = tr.forward(_v), behind = (eye.x - tr.p.x) * f.x + (eye.z - tr.p.z) * f.z < 0;
    for (const s of [-1, 1]) {
      if (behind) {
        _u.set(s * 0.965, 0.14, -2.5).applyMatrix4(m);
        put(_u.x, _u.y, _u.z, h.rev.emissiveIntensity * 0.8, 1, 0.97, 0.9);
        _u.set(s * 0.965, 0.46, -2.5).applyMatrix4(m);
        put(_u.x, _u.y, _u.z, h.tail.emissiveIntensity * 0.55, 1, 0.05, 0.03);
      } else {
        _u.set(s * 0.755, 0.27, 2.45).applyMatrix4(m);
        put(_u.x, _u.y, _u.z, h.head.emissiveIntensity * 1.1, 1, 0.92, 0.75);
      }
    }
    const near = this.traffic.cars.filter((c) => c.on && c.state === 'drive' && !c.ride && !c.fly).map((c) => ({ c, d: hypot(c.p.x - eye.x, c.p.z - eye.z) })).filter((q) => q.d < 130).sort((a, b) => a.d - b.d);
    for (const { c, d } of near) {
      const fx = Math.sin(c.heading), fz = Math.cos(c.heading), front = (eye.x - c.p.x) * fx + (eye.z - c.p.z) * fz > 0, e = (c.model.len / 2) * (front ? 1 : -1), one = d > 45;
      for (const s of one ? [0] : [-1, 1]) {
        const o = s * c.model.wid * 0.36, w = one ? 1.5 : 1;
        if (front) put(c.p.x + fx * e + fz * o, c.p.y + 0.7, c.p.z + fz * e - fx * o, 2.6 * w, 1, 0.92, 0.76);
        else put(c.p.x + fx * e + fz * o, c.p.y + 0.75, c.p.z + fz * e - fx * o, 1.1 * w, 1, 0.05, 0.03);
      }
      if (n >= L.length) break;
    }
  }

  /** Where across the road the truck is being held, metres right of the road's own direction. */
  private hold = 0;
  private help = 0;

  /**
   * Steering help. Hands off, the truck follows the road at the spot you left it. Steering swings it to a sensible angle across the road and
   * stops at the edge line unless you keep pushing. Far from a road, or turning off one, the wheel is all yours.
   */
  private assist(dt: number, want: number) {
    const tr = this.truck, set = this.save.help;
    const raw = this.steerIn;
    this.ease = 1;
    this.slow = 0;
    // With the radar on the back it is the trailer that has to stay on the road, so that is what gets steered.
    const tow = this.trailer.on, at = tow ? this.trailer.pos : tr.p;
    if ((set === 'off' && !tow) || tr.lofted) return raw;
    // Pulling forward, the trailer just follows, so the wheel is a plain wheel.
    if (tow && tr.long > 0.5) {
      this.help = 0;
      this.hold = 0;
      return raw;
    }
    const free = this.mission.kind === 'free';
    const n = set === 'off' ? null : this.world.land.roads.nearest(at.x, at.z, 24, free ? undefined : this.road);
    const v = Math.max(Math.abs(tr.long), 3), way = tr.long < 0.8 ? -1 : 1;
    let k = 0, auto = 0;
    if (n) {
      const half = n.road.half, f = tow ? this.trailer.forward(_v) : tr.forward(_v);
      // Direction of travel, and the road running the same way.
      const tx = f.x * way, tz = f.z * way, run = tx * n.tx + tz * n.tz < 0 ? -1 : 1;
      const rx = n.tx * run, rz = n.tz * run;
      const lat = n.side * run;
      // Positive when pointing toward greater `lat`.
      const off = Math.atan2(rx * tz - rz * tx, tx * rx + tz * rz);
      k = (1 - sat((n.dist - half - 5) / 14)) * (1 - sat((Math.abs(off) - 0.75) / 0.5)) * sat((Math.abs(tr.long) - 1) / 3) * (set === 'full' ? 1 : tow ? 0.94 : 0.82);
      if (free && Math.abs(want) > 0.05) k *= 0.25;
      // The way the wheel is asking to go across the road, in the same sense as `lat`.
      const side = -way * this.steerIn;
      const push = Math.abs(want) > 0.05;
      // A trailer is slow to answer, so the wheel moves the spot it is heading for and it never gets sent off the edge.
      if (push) this.hold = tow ? lat + side * 2 : lat;
      // At speed the trailer runs wide in bends, so it keeps further from the edge.
      const room = half - 1.35 - (tow ? sat((v - 14) / 12) * 0.9 : 0);
      this.hold = clamp(this.hold, -room, room);
      let aim: number;
      if (push && !tow) {
        const out = sat((lat * Math.sign(side) - (half - 2.1)) / 1.6);
        this.edgeT = out > 0.5 ? this.edgeT + dt : 0;
        aim = side * (0.3 - 0.13 * sat(v / 26)) * (1 - out * (1 - 0.8 * sat((this.edgeT - 0.9) / 0.6)));
      } else {
        this.edgeT = 0;
        // The trailer needs room to straighten up again, so the closer it is to its spot the shallower it goes.
        const far = this.hold - lat, room = tow ? Math.min(0.3, Math.sqrt((this.trailer.most(tr) * 0.7 * Math.abs(far)) / v)) : 0.3;
        aim = clamp((far * (tow ? 0.45 : 1.15)) / Math.max(v, 7), -room, room);
      }
      const bend = this.world.land.roads.curvature(n.road, n.s + run * v * (tow ? 0.45 : 0.32)) * run;
      // Ease off for bends the way a careful driver would: no more than the grip under the wheels allows, looking far enough ahead to slow down.
      let most = 99;
      for (let d = 0; d < 100; d += 10) {
        const c = Math.abs(this.world.land.roads.curvature(n.road, n.s + run * d));
        most = Math.min(most, Math.sqrt(((tow ? 0.33 : 0.42) * tr.grip * 9.81) / Math.max(c, 1e-4) + 2 * 2.2 * d));
      }
      // Lifting off is not always enough on a wet road, so it touches the brakes too.
      this.slow = sat((Math.abs(tr.long) - most - 0.8) / 5) * 0.55 * k;
      this.ease = lerp(1, sat((most - Math.abs(tr.long)) / 2 + 1), k);
      // Bicycle model backwards: what wheel angle turns the truck this fast? Right of travel is a negative turn about the vertical.
      const rate = v * bend + (aim - off) * (tow ? 1.6 : 3.4);
      if (tow) auto = rate;
      const lock = 0.62 / (1 + Math.abs(tr.long) * 0.066);
      if (!tow) auto = clamp(Math.atan((rate * 3.34) / v) / lock, -1, 1) * -way;
    }
    this.help = damp(this.help, k, 6, dt);
    if (tow) {
      // Past a certain angle the front tyres cannot push the truck round fast enough to straighten the pair. The slower it goes, the further that is.
      const safe = this.trailer.safe(tr);
      this.slow = Math.max(this.slow, sat((-tr.long - safe - 0.5) / 3) * 0.7);
      this.ease = Math.min(this.ease, sat((safe + tr.long) / 2 + 1));
      // On your own, the wheel asks for a hitch angle, the wrong way round like a real one: a tap for a little, more the longer it is held.
      const own = set === 'off' ? -1 : 1;
      this.holdT = Math.abs(want) > 0.05 ? this.holdT + dt : 0;
      const bent = own < 0 ? 0.13 + 0.3 * sat((this.holdT - 0.8) / 3) : 0.36;
      const most = this.trailer.most(tr);
      const turn = lerp(clamp((-way * this.steerIn * own * v * Math.sin(bent)) / this.trailer.reach(tr.long), -most, most), auto, this.help);
      return this.trailer.wheelFor(tr, -turn);
    }
    return lerp(raw, auto, this.help);
  }
  private edgeT = 0;
  /** How much of the throttle the bend ahead allows. */
  private ease = 1;
  /** How much brake it wants. */
  private slow = 0;

  /** If the truck truly cannot move, the winch puts it back on the road for a small price. */
  private rescue(dt: number, throttle: number) {
    const tr = this.truck;
    const flipped = tr.upright < 0.35 && tr.speed < 3;
    const pinned = Math.abs(throttle) > 0.4 && tr.speed < 0.9;
    this.pinT = !tr.lofted && tr.anchored < 0.1 && (flipped || pinned) ? this.pinT + dt : Math.max(0, this.pinT - dt * 3);
    if (this.pinT < 2.6) return;
    this.pinT = 0;
    const n = this.world.land.roads.nearest(tr.p.x, tr.p.z, 400, this.mission.kind === 'free' ? undefined : this.road);
    if (!n) return;
    const a = this.world.land.roads.at(n.road, n.s);
    const along = Math.atan2(a.tx, a.tz);
    const h = Math.abs(wrapAngle(along - tr.heading)) < Math.PI / 2 ? along : along + Math.PI;
    const health = tr.health;
    tr.reset(a.x, a.z, h);
    tr.health = Math.max(1, health - 6);
    if (this.trailer.on) {
      const keep = this.trailer.health;
      this.trailer.attach(tr);
      this.trailer.health = keep;
    }
    this.camYaw = h;
    this.camTurn = 0;
    this.camK = 1;
    this.ui.pop('Winched back to the road', '#f0b51c');
    this.snd.clunk();
  }

  private nook = NOOKS[0];
  /** How far along a line you can see before a building or a vehicle is in the way. */
  sight(a: THREE.Vector3, b: THREE.Vector3, pad = 0.3) {
    return Math.min(this.world.sight(a, b, pad), this.traffic.sight(a, b, pad));
  }

  /** Pulls the camera in, and up, when a wall or roof would come between it and the truck. Nothing else moves it: vehicles in the way are seen through instead, see `Traffic.clearLens`. */
  private clearView(dt: number, x: number, y: number, z: number) {
    const tr = this.truck;
    const eye = _s.set(tr.p.x, tr.p.y + 1.25, tr.p.z);
    const free = this.world.sight(eye, _v.set(x, y, z));
    this.camK = free < this.camK ? damp(this.camK, free, 16, dt) : damp(this.camK, free, 2.2, dt);
    const k = sat(this.camK);
    const near = Math.max(k, 0.3);
    _v.set(tr.p.x + (x - tr.p.x) * near, y + (1 - k) * 3.4, tr.p.z + (z - tr.p.z) * near);
    // Whatever the easing says, never end up on the far side of something solid.
    const hard = this.world.sight(eye, _v);
    if (hard < 1) _v.sub(eye).multiplyScalar(Math.max(0, hard - 0.03)).add(eye);
    // In a tight room, sit just above the roof rack instead of inside the cab.
    const back = hypot(_v.x - eye.x, _v.z - eye.z);
    if (back < 3.3 && _v.y < tr.p.y + 2) {
      const d = hypot(x - tr.p.x, z - tr.p.z) || 1;
      const ux = (x - tr.p.x) / d, uz = (z - tr.p.z) / d;
      const spot = (turn: number, up: number) => {
        const c = Math.cos(turn), n = Math.sin(turn);
        _v.set(tr.p.x + (ux * c + uz * n) * 1.9, tr.p.y + up, tr.p.z + (uz * c - ux * n) * 1.9);
        return this.world.sight(eye, _v, 0.2);
      };
      // Keep to the last clear spot while it lasts, so the view does not hop about; otherwise look round, then higher.
      let best = spot(this.nook[0], this.nook[1]), pick = this.nook;
      if (best < 1 || this.nook !== NOOKS[0]) {
        for (const q of NOOKS) {
          const f = spot(q[0], q[1]);
          if (f > best || (f === 1 && q === NOOKS[0])) { best = f; pick = q; }
          if (f === 1) break;
        }
      }
      this.nook = pick;
      spot(pick[0], pick[1]);
    } else this.nook = NOOKS[0];
    this.camPos.copy(_v);
  }

  /** Puts the view where it starts from: straight behind the truck, or straight ahead from the driver's seat. */
  private behind(heading: number) {
    this.camYaw = this.way = heading;
    this.camTurn = this.glance = this.pace = 0;
    this.camPos.copy(this.truck.p);
    this.camY = this.truck.p.y;
    this.ahead = this.mode !== 'road';
    this.input.recentre();
  }

  /**
   * The view belongs to the player. It is fixed to the truck, looks where it was last turned to, and is not moved, tilted, zoomed or shaken for effect. All that moves
   * it otherwise is the truck: it goes round bends with it, though not with every wiggle of the wheel.
   */
  private camera(dt: number, gap: number) {
    const tr = this.truck;
    const cam = this.cam;
    const inp = this.input;
    // Pose the model first: cameras bolted to it would otherwise sit one frame behind, inside the tailgate at speed.
    this.hero.root.position.copy(tr.p);
    this.hero.root.quaternion.copy(tr.q);
    this.hero.root.updateMatrixWorld(true);
    const m = this.hero.root.matrixWorld, h = tr.heading;
    const flung = this.phase === 'caught' || (this.phase === 'lost' && tr.lofted);
    if (this.inCab && (this.mode !== 'cab' || flung)) this.hero.driver.fade(0);
    this.inCab = this.mode === 'cab' && !flung;
    cam.up.set(0, 1, 0);
    cam.near = 0.25;
    if (flung) {
      // There is nothing left to drive. The view backs off far enough to take it in, still looking the way it did, and watches.
      const L = inp.aim(dt, 9, -0.9, 0.25), two = this.trailer.on, a = this.camYaw - L.x, far = two ? 23 + Math.min(34, Math.max(0, tr.p.distanceTo(this.trailer.pos) - 8) * 1.5) : 17;
      this.camPos.lerp(_v.set(tr.p.x - Math.sin(a) * far, tr.p.y * 0.45 + 5 - L.y * 13, tr.p.z - Math.cos(a) * far), 1 - Math.exp(-(two ? 3 : 2.2) * dt));
      this.camPos.y = Math.max(this.camPos.y, this.world.land.ground(this.camPos.x, this.camPos.z) + 1.2);
      cam.position.copy(this.camPos);
      cam.lookAt(two ? _v.copy(tr.p).lerp(this.trailer.pos, 0.48 * sat(this.endT / 0.8) * sat((70 - tr.p.distanceTo(this.trailer.pos)) / 30)) : tr.p);
    } else if (this.inCab) {
      const L = inp.aim(dt, 2.75, -0.8, 1.05);
      this.glance = damp(this.glance, inp.glance ? Math.PI * 0.97 : 0, 12, dt);
      const yaw = this.glance - L.x, e = 0.05 + L.y;
      // Turning to look behind, the head comes round past the seat.
      const round = sat((Math.abs(wrapAngle(yaw)) - 1.3) / 1.2);
      cam.position.copy(CAB.eye).addScaledVector(_u.set(-0.2, 0.05, 0.02), 0.2 * round).applyMatrix4(m);
      cam.up.transformDirection(m);
      cam.lookAt(_v.set(Math.sin(yaw) * Math.cos(e), Math.sin(e), Math.cos(yaw) * Math.cos(e)).transformDirection(m).add(cam.position));
      this.camYaw = h;
      // Your own shoulders are behind you by then, and gone. Before that, looking down, they come right up to the eye, and only then does the picture begin that close: it costs
      // sharpness in the distance, which is out of sight while you look at your lap.
      const side = Math.abs(wrapAngle(yaw));
      this.hero.driver.fade(smooth(1.2, 1.42, side));
      cam.near = 0.25 - 0.16 * smooth(0.12, 0.42, -L.y) * (1 - smooth(1.42, 1.5, side));
    } else {
      const back = inp.glance !== (this.mode === 'road'), dir = back ? 1 : -1;
      // It goes by where the truck is heading for more than by where its nose points, so a slide shows in the truck and not in the whole picture. A knock that sends it
      // off sideways is over before it counts: the way is only taken to turn as fast as tyres could turn it. The little turns that keep it on the road are left out.
      const fast = smooth(4, 10, tr.speed), most = (this.pace = Math.max(tr.speed, this.pace - 12 * dt, 5), (7 / this.pace) * dt);
      this.way = fast ? wrapAngle(this.way + clamp(wrapAngle((tr.long < 0 ? Math.atan2(-tr.v.x, -tr.v.z) : Math.atan2(tr.v.x, tr.v.z)) - this.way), -most, most)) : h;
      const slip = wrapAngle(this.way - h), e = wrapAngle(h + slip * fast * (1 - smooth(0.6, 1.3, Math.abs(slip))) - this.camYaw);
      this.camTurn = this.save.follow ? damp(this.camTurn, clamp((2.8 * e * e * e) / (e * e + 0.0018), -1, 1), 8, dt) : 0;
      this.camYaw = wrapAngle(this.camYaw + this.camTurn * dt);
      this.camY = Math.abs(tr.p.y - this.camY) > 3 ? tr.p.y : damp(this.camY, tr.p.y, 5, dt);
      // You can swing right round the truck, look down on it, or crouch and look up at the cloud.
      const L = inp.aim(dt, 9, -1.15, 1.2), high = Math.max(0, -L.y), low = Math.max(0, L.y), lift = this.trailer.on ? 1.5 : this.hero.pad.visible ? 1.3 : 0;
      const far = back ? 8.8 : this.trailer.on ? 15.8 : 9.8, dist = far * Math.cos(high * 0.85), sx = Math.sin(this.camYaw - L.x) * dir, cz = Math.cos(this.camYaw - L.x) * dir, x = tr.p.x + sx * dist, z = tr.p.z + cz * dist;
      this.clearView(dt, x, Math.max(this.camY + (back ? 3.1 : 2.15) + lift + far * Math.sin(high * 0.85) - Math.min(low * 2.2, 1.35), this.world.land.ground(x, z) + 0.7), z);
      cam.position.copy(this.camPos);
      const up = clamp(Math.atan((back ? -0.13 : 0.155 - lift * 0.03) - (1 - sat(this.camK)) * 0.62) + L.y, -1.45, 1.45), c = Math.cos(up);
      cam.lookAt(this.camPos.x - sx * c * 10, this.camPos.y + Math.sin(up) * 10, this.camPos.z - cz * c * 10);
    }
    cam.fov = this.inCab ? 74 : 66;
    cam.getWorldDirection(_v);
    this.facing = Math.atan2(_v.x, _v.z);
    // A key that is held down never changes its meaning, so this waits for the wheel to be let go of.
    const c = Math.cos(this.facing - h);
    if (Math.abs(c) > 0.17 && Math.abs(inp.steer) < 0.05) this.ahead = c > 0;
    this.trauma = Math.max(0, this.trauma - dt * 1.3);
    if (this.save.rattle) {
      const sk = this.trauma ** 2 * 0.7 + this.tornado.strength * sat(1 - gap / 170) * 0.05, T = this.time, n = (a: number, b: number) => Math.sin(T * a + b) * 0.6 + Math.sin(T * a * 1.9 + b * 2) * 0.4;
      cam.position.x += n(31, 0) * sk * 0.5;
      cam.position.y += n(37, 2) * sk * 0.4;
      cam.rotateZ(n(27, 4) * sk * 0.07);
    }
    // The title card stays up a moment, sooner gone once you are moving.
    if (this.phase === 'play') this.openT += dt * (1 + sat((tr.speed - 4) / 8));
    const cine = (this.openT < 2.3 && this.phase === 'play') || flung || this.phase === 'won' || this.phase === 'lost';
    if (this.phase !== 'paused' && cine !== this.cine) this.ui.cine((this.cine = cine));

    // The mirror always shows whatever the main view cannot see.
    const front = !this.ahead && !this.inCab && this.phase === 'play';
    this.pipMirror = !front;
    const p = this.pipCam;
    p.position.set(0, front ? 1.75 : 1.5, front ? 0.9 : -2.9).applyMatrix4(m);
    // Backed right up against something tall, the mirror stays on our side of it.
    if (!front && !this.trailer.on) {
      const e = _s.set(0, 1.5, -1.9).applyMatrix4(m), k = this.traffic.sight(e, p.position, 0.3);
      if (k < 1) p.position.sub(e).multiplyScalar(k).add(e);
    }
    if (this.trailer.on && !front) p.position.set(0, 2.1, -2.75).applyMatrix4(this.trailer.group.matrixWorld);
    p.lookAt((this.trailer.on && !front ? _v.set(-Math.sin(this.trailer.group.rotation.y), -0.24, -Math.cos(this.trailer.group.rotation.y)) : _v.set(0, front ? 0.12 : -0.13, front ? 1 : -1).transformDirection(m)).add(p.position));
  }

  /** The wind at the truck, m/s, as it is heard. */
  private blowing = 0;
  /** Where it is in its life, or what shape it has. */
  private phaseName() {
    const t = this.tornado, n = SHAPES[t.id].name;
    if (t.want < 0.5 || this.roping) return 'Roping out';
    if (t.strength > 0.3 && t.layers.fun < 0.3) return 'Touching down';
    return weather.zone === 'wrap' ? 'Rain-wrapped' : n;
  }
  private odd = 0;
  /** Where the tornado will be over the next 20 seconds. */
  private readonly track = Array.from({ length: 8 }, () => ({ x: 0, z: 0 }));
  private readouts(dt: number, gap: number, storm: boolean, near: ReturnType<World['land']['roads']['nearest']>) {
    const h = this.hud;
    const tr = this.truck;
    void near;
    h.mph = tr.speed * MPH;
    h.gear = tr.anchored > 0.5 ? 'P' : tr.long > 0.8 ? 'D' : 'R';
    h.scream = this.scream;
    h.health = tr.health;
    h.gapFt = gap * FT;
    h.hideStorm = !storm;
    h.forming = this.tornado.brewing && this.forming;
    h.stormName = `${this.phaseName()}${this.mult > 1 ? `, score x${this.mult}` : ''}`;
    h.danger = storm ? sat(1 - gap / 75) * (1 - U.uEye.value) : 0;
    h.steer = tr.steer;
    h.viewers = this.viewers;
    this.ui.update(dt, h, this.voice.level);
    if (this.probes.length || this.marked) {
      this.cam.updateMatrixWorld();
      const list = this.phase !== 'play' ? [] : this.probes.filter((p) => p.landed && !p.done).flatMap((p) => {
        const v = p.top(_v).project(this.cam);
        return v.z < 1 && Math.abs(v.x) < 0.98 && Math.abs(v.y) < 0.95 ? [{ x: v.x * 0.5 + 0.5, y: 0.5 - v.y * 0.5, text: `Probe ${fmt(Math.round((p.mesh.position.distanceTo(tr.p) * 3.28) / 10) * 10)} ft` }] : [];
      });
      this.marked = list.length > 0;
      this.ui.marks(list);
    }
    this.acc += dt;
    if (this.acc > (this.save.quality === 'low' ? 0.125 : 0.066)) {
      this.acc = 0;
      const m = this.mission;
      let goal: { x: number; z: number } | null = null;
      if (this.finish.visible) goal = this.finish.position;
      else if (this.drops[0]) goal = this.drops[0];
      const t = this.tornado, fun = t.layers.fun * t.strength;
      for (let i = 0; i < this.track.length; i++) t.forecast((i + 1) * 2.5, this.track[i]);
      this.blips.length = 0;
      for (const c of this.traffic.cars) if (c.on && !c.farm) this.blips.push({ x: c.p.x, z: c.p.z, c: c.kind === 'police' ? '#7db4ff' : '#ff8a5c' });
      for (const p of this.probes) if (!p.done) this.blips.push({ x: p.x, z: p.z, c: '#ffd21f' });
      this.ui.radar(this.world, tr.p.x, tr.p.z, this.facing, this.ahead, { x: t.x, z: t.z, k: t.strength, r: t.core, fun, way: this.track }, this.blips, m.kind === 'free' ? this.world.places.gas : goal, this.time);
      // Seen from outside it is only on the small screen in the back of the driver's picture, which a phone draws less often still.
      if (this.inCab || ++this.odd % (this.save.quality === 'low' ? 8 : 2) === 0) this.hero.drawRadar(this.time, tr.p, { x: t.x, z: t.z, k: t.strength, fun });
    }
  }
  private readonly blips: { x: number; z: number; c: string }[] = [];
  private photoOut = false;
  private faceInited = false;

  initActors() {
    if (this._actorsReady) return;
    this.traffic.init();
    this.cattle.init();
    this.crowd.init();
    this._actorsReady = true;
  }

  /** Runs in every phase: characters, effects, sound. */
  private shared(dt: number) {
    const tr = this.truck;
    const night = this.light.look.night;
    const gap = this.tornado.gapTo(tr.p.x, tr.p.z);
    if (this.phase === 'title') this.tornado.update(dt, { x: tr.p.x, z: tr.p.z, v: 0 });
    const panic = clamp(0.25 + this.tornado.strength * sat(1 - gap / 320), 0, 1);
    this.crew(dt, panic, gap);
    this.hero.wreck.update(dt, (x, z) => this.world.land.ground(x, z));
    this.hero.update(dt, this.time, night, tr.long < -0.3 || this.input.back > 0, this.input.brake > 0);
    // From the driver's seat you see the driver's own arms, and nothing of the head you are looking out of.
    const cab = this.inCab, near = cab ? 'full' : 'far';
    if (this.save.quality === 'low') {
      const showCab = cab || this.photoOut || this.phase === 'title';
      this.hero.cabin.visible = this.hero.weed.root.visible = this.hero.driver.root.visible = showCab;
      this.hero.glass.opacity = showCab ? 0.34 : 0.78;
    }
    this.hero.driver.headless(cab);
    this.hero.weed.setDetail(near);
    this.hero.driver.setDetail(near);
    this.hero.root.updateMatrixWorld(true);
    this.shine();
    this.shield.update(dt, this.wx.rainAmount);
    if (this.hero.weed.root.visible) {
      this.hero.weed.update(dt, this.time);
      this.hero.driver.update(dt, this.time);
    }
    if (!this.faceInited || (!this.cine && this.phase !== 'title')) {
      this.faceInited = true;
      this.face.update(dt, this.time, -tr.long, this.voice.level, panic, this.save.rattle ? this.trauma : 0, night);
    }
    this.wx.update(dt, this.cam, tr.v, this.phase === 'title' ? this.tornadoBearing() : Math.atan2(this.tornado.x - this.cam.position.x, this.tornado.z - this.cam.position.z));
    this.light.update(_v.copy(tr.p).addScaledVector(_u.set(this.cam.getWorldDirection(_u).x, 0, _u.z), 26), dt);
    this.music.intensity = damp(this.music.intensity, this.tornado.strength * sat(1.15 - gap / 330), 0.8, dt);
    this.music.update();
    this.voice.update(dt);
    this.snd.talking = !!this.voice.speaking;
    if (this.phase !== 'title') {
      let slip = 0, airborne = true;
      for (let i = 0; i < tr.wheels.length; i++) {
        const w = tr.wheels[i];
        if (w.slip > slip) slip = w.slip;
        if (w.contact) airborne = false;
      }
      const air = windAt(tr.p.x, tr.p.y + 3, tr.p.z, _v), W = U.uWave.value;
      // The same gusts that run through the grass.
      this.blowing = hypot(air.x, air.z) * (1 + 0.22 * Math.sin((tr.p.x * W.x + tr.p.z * W.y) * 0.05 - this.time * 2.1) + 0.1 * Math.sin(this.time * 5.3));
      let pol = 999;
      for (const c of this.traffic.cars) if (c.on && c.kind === 'police') { const d = c.p.distanceTo(tr.p); if (d < pol) pol = d; }
      this.snd.update(dt, {
        speed: tr.speed, long: tr.long, throttle: this.phase === 'play' ? Math.max(this.input.back, this.input.brake * 0.3) : 0, rpmLoad: 0, boost: tr.boosting, tornadoGap: Math.max(0, gap), tornadoPower: this.tornado.strength, wind: this.blowing, rain: this.wx.rainAmount,
        hail: this.wx.hailAmount, hailCm: this.wx.hailCm, slip, surface: tr.wheels[2].surface, airborne, sirenDist: this.tornado.strength > 0.3 ? hypot(tr.p.x, tr.p.z) : 9999, inside: this.stage === 2 && this.insideT > 13 ? 1 : 0, policeDist: pol,
      });
    }
  }
  /** Puts everything back that the view from inside the cab hides, so the truck can be looked at from outside, or undoes that. */
  outside(on: boolean) {
    this.photoOut = on;
    const cab = this.inCab, close = this.save.quality === 'low' ? 'far' : 'full';
    if (on) this.traffic.solid();
    if (this.save.quality === 'low') {
      const showCab = cab || on || this.phase === 'title';
      this.hero.cabin.visible = this.hero.weed.root.visible = this.hero.driver.root.visible = showCab;
      this.hero.glass.opacity = showCab ? 0.34 : 0.78;
    }
    // A lens can come right up to the windows, so both get their real skin for the picture.
    this.hero.weed.setDetail(on ? close : cab ? 'full' : 'far');
    this.hero.driver.setDetail(on ? close : cab ? 'full' : 'far');
    this.hero.driver.headless(cab && !on);
    if (on || !cab) this.hero.driver.fade(0);
  }

  private tornadoBearing() {
    return Math.atan2(this.tornado.x - this.cam.position.x, this.tornado.z - this.cam.position.z);
  }
}

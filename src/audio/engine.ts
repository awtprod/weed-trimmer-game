import { clamp, sat } from '../core/math';

export interface AudioState {
  speed: number; long: number; throttle: number; rpmLoad: number; boost: boolean;
  tornadoGap: number; tornadoPower: number; wind: number; rain: number; hail: number; hailCm: number; slip: number; surface: 'road' | 'dirt' | 'grass'; airborne: boolean;
  sirenDist: number; inside: number; policeDist: number;
}

type N = AudioNode;
/** Everything you hear except the voices is synthesised here. */
export class Sound {
  ctx: AudioContext | null = null;
  master!: GainNode;
  sfx!: GainNode;
  music!: GainNode;
  voice!: GainNode;
  private noise!: AudioBuffer;
  private brown!: AudioBuffer;
  private g: Record<string, GainNode> = {};
  private f: Record<string, BiquadFilterNode> = {};
  private o: Record<string, OscillatorNode> = {};
  private beepT = 0;
  private hailT = 0;
  private sirenPh = 0;
  private rpm = 0;
  private out: AudioNode | null = null;
  private duck!: GainNode;
  talking = false;
  /** Feeds the final mix somewhere else as well, for recording. */
  tap(to: AudioNode) {
    this.out?.connect(to);
  }
  vol = { master: 0.9, sfx: 0.9, music: 0.55, voice: 1 };

  /** Must be called from a click or key press. */
  start() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const c = (this.ctx = new AudioContext());
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -12;
    comp.ratio.value = 5;
    comp.attack.value = 0.004;
    comp.release.value = 0.18;
    comp.connect(c.destination);
    this.out = comp;
    const bus = (v: number) => {
      const g = c.createGain();
      g.gain.value = v;
      return g;
    };
    this.master = bus(this.vol.master * 0.52);
    this.master.connect(comp);
    this.sfx = bus(this.vol.sfx);
    this.music = bus(this.vol.music);
    this.voice = bus(this.vol.voice);
    // Everything else drops back while someone is talking, so the lines stay clear of the roar.
    this.duck = bus(1);
    this.duck.connect(this.master);
    this.sfx.connect(this.duck);
    this.music.connect(this.duck);
    this.voice.connect(this.master);
    const make = (sec: number, brown: boolean) => {
      const b = c.createBuffer(1, c.sampleRate * sec, c.sampleRate);
      const d = b.getChannelData(0);
      let l = 0;
      for (let i = 0; i < d.length; i++) {
        const w = Math.random() * 2 - 1;
        if (brown) {
          l = (l + 0.02 * w) / 1.02;
          d[i] = l * 3.4;
        } else d[i] = w;
      }
      return b;
    };
    this.noise = make(3, false);
    this.brown = make(5, true);

    // Diesel: two detuned saws and a sub through a moving low-pass.
    this.f.eng = this.filter('lowpass', 400, 2);
    this.g.eng = this.gain(0, this.sfx);
    this.f.eng.connect(this.g.eng);
    for (const [k, type, det] of [['e1', 'sawtooth', 0], ['e2', 'square', 9], ['e3', 'triangle', -5]] as const) {
      const o = c.createOscillator();
      o.type = type;
      o.detune.value = det * 3;
      o.frequency.value = 40;
      o.connect(this.f.eng);
      o.start();
      this.o[k] = o;
    }
    // Straight-cut reverse gear whine. The sound of the whole game.
    for (const [k, type] of [['w1', 'triangle'], ['w2', 'sine']] as const) {
      const o = c.createOscillator();
      o.type = type;
      o.frequency.value = 100;
      this.g[k] = this.gain(0, this.sfx);
      o.connect(this.g[k]);
      o.start();
      this.o[k] = o;
    }
    const loop = (k: string, buf: AudioBuffer, type: BiquadFilterType, fr: number, q: number, rate = 1) => {
      const s = c.createBufferSource();
      s.buffer = buf;
      s.loop = true;
      s.playbackRate.value = rate;
      this.f[k] = this.filter(type, fr, q);
      this.g[k] = this.gain(0, this.sfx);
      s.connect(this.f[k]);
      this.f[k].connect(this.g[k]);
      s.start(0, Math.random() * 2);
    };
    loop('roar', this.brown, 'lowpass', 190, 0.6, 0.7);
    loop('train', this.brown, 'bandpass', 95, 2.4, 1.2);
    loop('howl', this.noise, 'bandpass', 520, 5, 0.6);
    loop('wind', this.noise, 'bandpass', 700, 0.5, 0.5);
    loop('rain', this.noise, 'highpass', 2600, 0.3, 1);
    loop('tyre', this.noise, 'lowpass', 500, 0.5, 0.6);
    loop('skid', this.noise, 'bandpass', 1100, 6, 1);
    const s = c.createOscillator();
    s.type = 'sawtooth';
    this.f.siren = this.filter('lowpass', 1100, 1);
    this.g.siren = this.gain(0, this.sfx);
    s.connect(this.f.siren);
    this.f.siren.connect(this.g.siren);
    s.start();
    this.o.siren = s;
    const p = c.createOscillator();
    p.type = 'square';
    const pf = this.filter('bandpass', 1300, 1);
    this.g.police = this.gain(0, this.sfx);
    p.connect(pf);
    pf.connect(this.g.police);
    p.start();
    this.o.police = p;
  }

  applyVolumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.vol.master * 0.52, t, 0.05);
    this.sfx.gain.setTargetAtTime(this.vol.sfx, t, 0.05);
    this.music.gain.setTargetAtTime(this.vol.music, t, 0.05);
    this.voice.gain.setTargetAtTime(this.vol.voice, t, 0.05);
  }
  suspend(on: boolean) {
    if (!this.ctx) return;
    if (on) void this.ctx.suspend();
    else void this.ctx.resume();
  }

  private gain(v: number, to: N) {
    const g = this.ctx!.createGain();
    g.gain.value = v;
    g.connect(to);
    return g;
  }
  private filter(type: BiquadFilterType, f: number, q: number) {
    const b = this.ctx!.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    return b;
  }
  private set(p: AudioParam, v: number, tc = 0.06) {
    p.setTargetAtTime(v, this.ctx!.currentTime, tc);
  }

  update(dt: number, s: AudioState) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const back = s.long < -0.5;
    const v = Math.abs(s.long);
    const gear = back ? 14 : 9;
    const cyc = back ? sat(v / 34) : ((v % gear) / gear) * 0.6 + sat(v / 30) * 0.4;
    const want = 0.16 + cyc * 0.75 + Math.abs(s.throttle) * 0.14;
    this.rpm += (want - this.rpm) * Math.min(1, dt * 6);
    const base = 26 + this.rpm * 78;
    this.set(this.o.e1.frequency, base);
    this.set(this.o.e2.frequency, base * 0.5);
    this.set(this.o.e3.frequency, base * 1.5);
    this.set(this.f.eng.frequency, 160 + this.rpm * 900 + Math.abs(s.throttle) * 420 + (s.boost ? 700 : 0));
    this.set(this.g.eng.gain, 0.1 + 0.13 * Math.abs(s.throttle) + this.rpm * 0.07);
    const wh = back ? sat(v / 26) : 0;
    this.set(this.o.w1.frequency, 90 + v * 43);
    this.set(this.o.w2.frequency, 180 + v * 86.6);
    this.set(this.g.w1.gain, wh * 0.075);
    this.set(this.g.w2.gain, wh * 0.03);
    if (back && !s.airborne) {
      this.beepT -= dt;
      if (this.beepT < 0) {
        this.beepT = 0.92;
        this.tone(1240, 0.36, 'square', 0.02);
      }
    } else this.beepT = 0;

    this.set(this.duck.gain, this.talking ? 0.5 : 1, this.talking ? 0.05 : 0.3);
    const near = s.tornadoPower * Math.pow(sat(1 - s.tornadoGap / 1100), 2.2);
    const wob = 0.82 + 0.18 * Math.sin(this.ctx.currentTime * 7.3) * Math.sin(this.ctx.currentTime * 2.1);
    this.set(this.g.roar.gain, near * 1.05 * (1 - s.inside * 0.75), 0.15);
    this.set(this.f.roar.frequency, 120 + near * 420, 0.2);
    this.set(this.g.train.gain, near * near * 1.5 * wob * (1 - s.inside * 0.8), 0.05);
    this.set(this.g.howl.gain, Math.pow(near, 3) * 0.1 * (1 - s.inside * 0.6), 0.2);
    this.set(this.f.howl.frequency, 380 + 260 * Math.sin(this.ctx.currentTime * 0.7) + near * 260, 0.2);
    this.set(this.g.wind.gain, sat((s.wind - 3) / 62) * 0.17 + sat(v / 40) * 0.05, 0.12);
    this.set(this.f.wind.frequency, 460 + 7 * Math.min(80, s.wind), 0.15);
    this.set(this.g.rain.gain, s.rain * (0.06 + 0.07 * s.rain), 0.3);
    this.set(this.g.tyre.gain, s.airborne ? 0 : sat(v / 25) * (s.surface === 'road' ? 0.08 : s.surface === 'dirt' ? 0.24 : 0.2));
    this.set(this.f.tyre.frequency, s.surface === 'road' ? 340 + v * 16 : 850);
    this.set(this.g.skid.gain, s.surface === 'road' ? s.slip * 0.17 : 0, 0.03);
    this.sirenPh += dt * 0.16;
    this.set(this.o.siren.frequency, 250 + 260 * Math.pow(Math.sin(this.sirenPh * Math.PI) ** 2, 0.6), 0.1);
    this.set(this.g.siren.gain, 0.075 * sat(1 - s.sirenDist / 1300) ** 1.5, 0.3);
    this.set(this.o.police.frequency, 760 + 420 * Math.sin(this.ctx.currentTime * 17), 0.01);
    this.set(this.g.police.gain, 0.03 * sat(1 - s.policeDist / 110) ** 2, 0.1);
    if (s.hail > 0.05) {
      this.hailT -= dt;
      while (this.hailT < 0) {
        this.hailT += 0.035 / s.hail;
        const k = Math.max(1, s.hailCm);
        this.hit((1800 + Math.random() * 3200) / k ** 0.45, 0.03 + k * 0.004, (0.05 + Math.random() * 0.12) * Math.min(1.5, 0.7 + k * 0.12));
      }
    } else this.hailT = 0;
  }

  /** Fades every continuous loop, for menus. */
  hush() {
    if (!this.ctx) return;
    for (const k of Object.keys(this.g)) this.set(this.g[k].gain, 0, 0.25);
  }

  tone(f: number, d: number, type: OscillatorType, vol: number, to = f, at = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + at;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, to), t + d);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.008);
    g.gain.setValueAtTime(vol, t + d * 0.7);
    g.gain.linearRampToValueAtTime(0, t + d);
    o.connect(g).connect(this.sfx);
    o.start(t);
    o.stop(t + d + 0.02);
  }

  private stoneAt = 0;
  /** A big hailstone lands: a bang and a ring on sheet steel, a smack on the road, a thump in the grass. */
  stone(cm: number, truck: boolean, dist: number) {
    if (!this.ctx || (!truck && (this.ctx.currentTime < this.stoneAt || dist > 24))) return;
    const v = truck ? 1 : 0.32 / (1 + (dist / 7) ** 2), k = Math.min(1, cm / 10);
    if (!truck) this.stoneAt = this.ctx.currentTime + 0.03;
    this.hit((truck ? 900 : 1500) / (0.5 + k), 0.05 + 0.05 * k, (0.35 + 0.5 * k) * v, 1.6);
    if (!truck) return;
    this.tone(210 - 110 * k, 0.09 + 0.1 * k, 'sine', 0.22 + 0.4 * k, 60);
    this.tone(430 + Math.random() * 380, 0.12 + Math.random() * 0.12, 'triangle', 0.05 + 0.05 * k, 390);
  }

  private splashAt = 0;
  /** A wheel goes through standing water. */
  splash(k: number) {
    if (!this.ctx || this.ctx.currentTime < this.splashAt) return;
    this.splashAt = this.ctx.currentTime + 0.11;
    this.hit(900 + 500 * Math.random(), 0.16 + 0.16 * k, 0.10 + 0.22 * k, 0.6);
    this.hit(230, 0.1, 0.16 * k, 1.2);
  }

  private hit(f: number, d: number, vol: number, q = 6) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    const b = this.filter('bandpass', f, q);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + d);
    s.connect(b).connect(g).connect(this.sfx);
    s.start(t, Math.random() * 2.5, d + 0.05);
  }

  private burst(type: BiquadFilterType, f0: number, f1: number, d: number, vol: number, at = 0, buf = this.noise) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + at;
    const s = this.ctx.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    const b = this.filter(type, f0, 0.8);
    b.frequency.setValueAtTime(f0, t);
    b.frequency.exponentialRampToValueAtTime(f1, t + d);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0008, t + d);
    s.connect(b).connect(g).connect(this.sfx);
    s.start(t, Math.random() * 2);
    s.stop(t + d + 0.05);
  }

  crash(k: number, kind: string) {
    if (!this.ctx) return;
    if (kind === 'brick') this.burst('lowpass', 900, 90, 0.9, 0.7 * clamp(k, 0.2, 1));
    if (kind === 'glass') for (let i = 0; i < 14; i++) setTimeout(() => this.hit(4200 + Math.random() * 5200, 0.12, 0.2, 12), Math.random() * 520);
    k = clamp(k, 0.1, 1);
    this.burst('lowpass', 2600, 160, 0.28 + k * 0.4, 0.55 * k);
    this.tone(95, 0.2, 'sine', 0.5 * k, 38);
    if (['fence', 'mailbox', 'house', 'barn', 'bench', 'shed', 'tree', 'wood', 'brick'].includes(kind)) for (let i = 0; i < 5; i++) setTimeout(() => this.hit(500 + Math.random() * 900, 0.09, 0.4 * k, 3), i * 32 + Math.random() * 30);
    else {
      for (const f of [310, 523, 811, 1240]) this.tone(f * (0.9 + Math.random() * 0.2), 0.16 + Math.random() * 0.25, 'triangle', 0.05 * k, f * 0.93);
      if (k > 0.45) for (let i = 0; i < 9; i++) setTimeout(() => this.hit(3500 + Math.random() * 4500, 0.08, 0.16 * k, 9), 40 + Math.random() * 380);
    }
  }
  /** Green wood giving way: a run of sharp reports, a groan, and the thump of what comes down. */
  crack(k: number) {
    if (!this.ctx || k < 0.03) return;
    k = Math.min(1, k);
    const n = 5 + Math.floor(Math.random() * 6);
    for (let i = 0, at = 0; i < n; i++) { const q = 700 + Math.random() * 1900, v = (0.55 - (0.35 * i) / n) * k; setTimeout(() => this.hit(q, 0.045 + Math.random() * 0.05, v, 2.2), at); at += 14 + Math.random() * 75; }
    this.burst('bandpass', 1500, 380, 0.22, 0.42 * k);
    this.burst('lowpass', 420, 70, 0.55, 0.4 * k, 0.1, this.brown);
  }
  thunder(dist: number) {
    if (!this.ctx) return;
    // Sound covers 343 metres a second, so count the seconds.
    const at = dist / 343;
    const v = clamp(1.1 - dist / 3200, 0.18, 1);
    if (dist < 900) this.burst('highpass', 1800, 300, 0.25, 0.5 * v, at);
    this.burst('lowpass', 900, 70, 1.4, 1.0 * v, at, this.brown);
    this.burst('lowpass', 260, 45, 3.6, 0.9 * v, at + 0.35, this.brown);
  }
  /** A power flash, `dist` metres off: the crack of the arc, the mains hum in it, and what sizzles after. A transformer goes with a thump. */
  arc(kind: 'slap' | 'snap' | 'earth' | 'can', dist: number, k = 1) {
    const v = k * clamp(1.05 - dist / 900, 0, 1) ** 1.6, at = dist / 343;
    if (!this.ctx || v < 0.02) return;
    const long = kind === 'slap' ? 0.32 : kind === 'snap' ? 0.55 : 1;
    this.burst('highpass', 2600, 700, 0.07, 0.75 * v, at);
    this.burst('bandpass', 2900, 900, long, 0.32 * v, at + 0.02);
    if (kind === 'can') { this.burst('lowpass', 520, 50, 1.1, 1.1 * v, at + 0.05, this.brown); this.burst('bandpass', 800, 160, 0.4, 0.5 * v, at + 0.05); }
    setTimeout(() => {
      for (const [f, g] of [[120, 0.15], [240, 0.07], [361, 0.05]]) this.tone(f, long * 0.9, 'sawtooth', g * v, f * 0.97);
      for (let i = 0; i < 5 + long * 9; i++) setTimeout(() => this.hit(2400 + Math.random() * 5200, 0.02 + Math.random() * 0.03, (0.1 + 0.16 * Math.random()) * v, 5), Math.random() * (long + 0.5) * 1000);
    }, at * 1000);
  }
  whoosh() {
    this.burst('bandpass', 400, 2400, 0.35, 0.22);
  }
  boost() {
    this.burst('bandpass', 300, 3800, 0.8, 0.35);
    this.tone(180, 0.7, 'sawtooth', 0.08, 620);
  }
  horn(on = 0.45) {
    for (const f of [311, 392]) this.tone(f, on, 'sawtooth', 0.07);
  }
  moo(loud: boolean, vol = 1) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const d = loud ? 1.5 : 1.0;
    const o = this.ctx.createOscillator();
    o.type = 'sawtooth';
    const p = loud ? 165 : 118;
    o.frequency.setValueAtTime(p * 0.82, t);
    o.frequency.linearRampToValueAtTime(p * (loud ? 1.6 : 1.12), t + d * 0.35);
    o.frequency.linearRampToValueAtTime(p * 0.75, t + d);
    const v = this.ctx.createOscillator();
    v.frequency.value = loud ? 9 : 5;
    const vg = this.ctx.createGain();
    vg.gain.value = loud ? 12 : 3;
    v.connect(vg).connect(o.frequency);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.34 * vol, t + 0.12);
    g.gain.setValueAtTime(0.34 * vol, t + d * 0.7);
    g.gain.linearRampToValueAtTime(0, t + d);
    for (const [f, q, a] of [[320, 6, 1], [780, 9, 0.5]] as const) {
      const b = this.filter('bandpass', f * 0.7, q);
      b.frequency.linearRampToValueAtTime(f * 1.35, t + d * 0.4);
      b.frequency.linearRampToValueAtTime(f * 0.7, t + d);
      const bg = this.ctx.createGain();
      bg.gain.value = a * 2.4;
      o.connect(b).connect(bg).connect(g);
    }
    g.connect(this.sfx);
    o.start(t);
    v.start(t);
    o.stop(t + d);
    v.stop(t + d);
  }
  clunk() {
    this.tone(70, 0.24, 'square', 0.25, 34);
    this.burst('lowpass', 1500, 120, 0.3, 0.5);
    this.burst('bandpass', 2600, 900, 0.5, 0.14, 0.05);
  }
  good(step = 0) {
    [523, 659, 784].forEach((f, i) => this.tone(f * 2 ** (step / 12), 0.11, 'triangle', 0.13, f * 2 ** (step / 12), i * 0.07));
  }
  tick() {
    this.tone(880, 0.05, 'triangle', 0.08);
  }
  bad() {
    this.tone(220, 0.32, 'sawtooth', 0.09, 110);
  }
}

const NOTE = (n: number) => 440 * 2 ** ((n - 69) / 12);
/** Bluegrass that gets more alarmed as the storm gets closer. Plucked strings are Karplus-Strong. */
export class Music {
  station = 0;
  static STATIONS = ['Banjo Panic 98.5', 'Doom Country 101.1', 'Radio off'];
  intensity = 0;
  playing = false;
  private cache = new Map<string, AudioBuffer>();
  private next = 0;
  private step = 0;
  constructor(private s: Sound) {}

  private pluck(n: number, bright: number, sec: number) {
    const k = `${n}|${bright}|${sec}`;
    const have = this.cache.get(k);
    if (have) return have;
    const c = this.s.ctx!;
    const N = Math.round(c.sampleRate / NOTE(n));
    const b = c.createBuffer(1, c.sampleRate * sec, c.sampleRate);
    const d = b.getChannelData(0);
    const ring = new Float32Array(N);
    let lp = 0;
    for (let i = 0; i < N; i++) {
      lp += ((Math.random() * 2 - 1) - lp) * bright;
      ring[i] = lp;
    }
    const dec = 0.4985 - (n > 70 ? 0.0012 : 0);
    // Made while the game runs, so it has to be quick: the fade is one multiply a sample.
    const fade = Math.exp((bright > 0.7 ? -3.2 : -1.6) / c.sampleRate);
    for (let i = 0, j = 0, v = 1; i < d.length; i++, v *= fade) {
      const a = ring[j], k = j + 1 === N ? 0 : j + 1;
      ring[j] = (a + ring[k]) * dec;
      d[i] = a * v;
      j = k;
    }
    this.cache.set(k, b);
    return b;
  }
  private play(b: AudioBuffer, t: number, v: number, pan = 0) {
    const c = this.s.ctx!;
    const s = c.createBufferSource();
    s.buffer = b;
    const g = c.createGain();
    g.gain.value = v;
    const p = c.createStereoPanner();
    p.pan.value = pan;
    s.connect(g).connect(p).connect(this.s.music);
    s.start(t);
  }
  private drum(t: number, kind: 'k' | 's' | 'h', v: number) {
    const c = this.s.ctx!;
    const g = c.createGain();
    g.connect(this.s.music);
    if (kind === 'k') {
      const o = c.createOscillator();
      o.frequency.setValueAtTime(130, t);
      o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
      g.gain.setValueAtTime(v, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
      o.connect(g);
      o.start(t);
      o.stop(t + 0.22);
    } else {
      const k = `n${kind}`;
      let b = this.cache.get(k);
      if (!b) {
        b = c.createBuffer(1, c.sampleRate * 0.2, c.sampleRate);
        const d = b.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp((-i / c.sampleRate) * (kind === 's' ? 22 : 70));
        this.cache.set(k, b);
      }
      const s = c.createBufferSource();
      s.buffer = b;
      const f = c.createBiquadFilter();
      f.type = 'highpass';
      f.frequency.value = kind === 's' ? 1400 : 6500;
      g.gain.value = v;
      s.connect(f).connect(g);
      s.start(t);
    }
  }

  update() {
    const c = this.s.ctx;
    if (!c || c.state !== 'running' || !this.playing || this.station === 2) return;
    if (this.next < c.currentTime) this.next = c.currentTime + 0.05;
    while (this.next < c.currentTime + 0.18) {
      if (this.station === 0) this.banjo(this.next);
      else this.doom(this.next);
      this.step++;
    }
  }

  private banjo(t: number) {
    const I = this.intensity;
    const sp = 60 / (132 + I * 46) / 4;
    const bar = Math.floor(this.step / 16) % 16;
    const q = this.step % 16;
    // G G C G | G Em D D | G G C C | G D G G, in rolls.
    const root = [55, 55, 60, 55, 55, 52, 50, 50, 55, 55, 60, 60, 55, 50, 55, 55][bar];
    const minor = root === 52;
    const ch = [0, minor ? 3 : 4, 7, 12, minor ? 15 : 16, 19];
    const roll = [[3, 1, 5, 2, 3, 5, 1, 5, 3, 2, 5, 3, 1, 5, 4, 5], [2, 3, 5, 1, 3, 5, 2, 5, 4, 3, 5, 2, 3, 5, 1, 5]][bar % 2];
    const swing = q % 2 ? sp * 0.08 : 0;
    this.play(this.pluck(root + 12 + ch[roll[q]] - 5 + 5, 0.92, 0.7), t + swing, 0.34 + (q % 4 === 0 ? 0.14 : 0), 0.25);
    if (I > 0.35 && q % 8 === 6) this.play(this.pluck(root + 24 + ch[(bar + q) % 4], 0.95, 0.5), t + swing, 0.24, -0.35);
    if (q % 8 === 0) this.play(this.pluck(root - 12 + (q === 8 ? 7 : 0), 0.35, 1), t, 0.85);
    if (q % 8 === 4) for (const k of [0, 1, 2, 3]) this.play(this.pluck(root + ch[k], 0.6, 0.35), t + k * 0.004, 0.15, -0.2);
    if (I > 0.12 && q % 4 === 0) this.drum(t, 'k', 0.4 + I * 0.25);
    if (q % 8 === 4) this.drum(t, 's', 0.18 + I * 0.3);
    if (I > 0.3 && q % 2 === 0) this.drum(t, 'h', 0.1 + I * 0.1);
    if (I > 0.75 && q % 2 === 1) this.drum(t, 's', 0.1);
    this.next += sp;
  }

  private doom(t: number) {
    const sp = 60 / 74 / 4;
    const bar = Math.floor(this.step / 16) % 8;
    const q = this.step % 16;
    const root = [40, 40, 43, 38, 40, 40, 36, 35][bar];
    if (q === 0) {
      this.play(this.pluck(root - 12, 0.3, 3), t, 1);
      this.play(this.pluck(root, 0.55, 3), t, 0.5, -0.3);
      this.play(this.pluck(root + 7, 0.55, 3), t + 0.02, 0.4, 0.3);
      this.drum(t, 'k', 0.7);
    }
    if (q === 8) this.drum(t, 's', 0.4 + this.intensity * 0.2);
    if ([3, 6, 10, 13].includes(q)) this.play(this.pluck(root + 24 + [0, 3, 7, 10, 12][(bar * 3 + q) % 5], 0.7, 2), t, 0.24, q % 2 ? 0.5 : -0.5);
    if (this.intensity > 0.4 && q % 4 === 2) this.drum(t, 'h', 0.14);
    this.next += sp;
  }
}

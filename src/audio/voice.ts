import script from '../../tools/voice/lines.json';
import type { Sound } from './engine';

export type Who = 'weed' | 'dana' | 'earl';
export interface Line { id: string; who: Who; text: string; scream: number; /** Caption, where he draws the words out. */ cap?: string }
const LINES = new Map((script.lines as Line[]).map((l) => [l.id, l]));
/** Lines that fit a different moment than their name suggests. */
const MOVED: Record<string, string> = {
  backup_11: 'stuck', title_01: 'boost', hit_06: 'mail', night_01: 'dark', night_02: 'lit', trailer_02: 'towoff', shot_01: 'film', shot_03: 'lost', cow_01: 'caught', cow_02: 'caught', cow_03: 'missed',
  probe_01: 'planted', probe_02: 'gotit', probe_03: 'missit', wedge_01: 'new_wedge',
};
const HOME = /\bMulch\b/;
const GROUPS = new Map<string, Line[]>();
for (const l of LINES.values()) {
  const g = MOVED[l.id] ?? l.id.replace(/_\d+$/, '');
  GROUPS.set(g, [...(GROUPS.get(g) ?? []), l]);
}

/** Radio calls and what he shouts back. */
export const CALLS = [...LINES.keys()].filter((k) => /^rad_\d+$/.test(k)).map((k) => [k, `${k}r`]);
const HEARD = 'back-up-heard';

/** Picks, queues and plays voice lines, and reports loudness so mouths can move. */
export class Voice {
  /** Current loudness, 0..1, for Weed's jaw. */
  level = 0;
  speaking: Line | null = null;
  onLine: (l: Line | null) => void = () => {};
  private bufs = new Map<string, Promise<AudioBuffer | null>>();
  private known = new Set<string>();
  private src: AudioBufferSourceNode | null = null;
  private an: AnalyserNode | null = null;
  private data = new Uint8Array(256);
  private queue: Line[] = [];
  private until = 0;
  private pri = 0;
  private last = new Map<string, number>();
  /** When each line was last heard, as a running count, kept between visits so he works through all of them before starting over. */
  private heard: Record<string, number> = {};
  private count = 0;
  /** What each group will say next, picked early so it can be fetched in time. */
  private next = new Map<string, Line>();
  private token = 0;
  private now = 0;

  constructor(private s: Sound) {
    try {
      const h = JSON.parse(localStorage.getItem(HEARD) ?? '{}') as Record<string, unknown>;
      for (const [k, v] of Object.entries(h)) if (LINES.has(k) && typeof v === 'number' && v > 0) this.heard[k] = v;
      this.count = Math.max(0, ...Object.values(this.heard));
    } catch {
      // No storage: he starts from the top each visit.
    }
    fetch('audio/vo/manifest.json').then((r) => (r.ok ? r.json() : {})).then((m: Record<string, unknown>) => {
      for (const k of Object.keys(m)) if (LINES.has(k)) this.known.add(k);
      this.next.clear();
    }).catch(() => undefined);
  }

  private load(id: string) {
    let p = this.bufs.get(id);
    if (!p) {
      p = !this.known.has(id) ? Promise.resolve(null) : fetch(`audio/vo/${id}.mp3`).then((r) => r.arrayBuffer()).then((b) => this.s.ctx!.decodeAudioData(b)).catch(() => null);
      this.bufs.set(id, p);
    }
    return p;
  }
  private preloading = false;
  /** Set when this is not Mulch County, so nobody says it is. */
  away = false;
  /** Fetches the next line of every group gradually (max 2 in flight) so gameplay never stutters. */
  preload() {
    if (!this.s.ctx || this.preloading) return;
    this.preloading = true;
    const priority = ['backup', 'close', 'lunge', 'hit', 'boost', 'near', 'haz_car', 'haz_house', 'dana_dmg', 'lose', 'win'];
    const rest = [...GROUPS.keys()].filter((g) => !priority.includes(g));
    const list = [...priority.filter((g) => GROUPS.has(g)), ...rest];
    let idx = 0;
    const worker = async () => {
      while (idx < list.length) {
        const g = list[idx++];
        const l = this.pickReady(g, false);
        if (l) await this.load(l.id);
      }
    };
    void Promise.all([worker(), worker()]).finally(() => { this.preloading = false; });
  }
  /** The line a group will say next: one never heard before if there is any, otherwise one from the third heard longest ago. */
  private pickReady(group: string, eager: boolean) {
    const had = this.next.get(group);
    if (had && !(this.away && HOME.test(had.text))) return had;
    let list = GROUPS.get(group) ?? (LINES.has(group) ? [LINES.get(group)!] : []);
    // Never caption a line that has no recording.
    if (this.known.size) list = list.filter((l) => this.known.has(l.id));
    if (this.away) list = list.filter((l) => !HOME.test(l.text));
    if (!list.length) return null;
    const at = (l: Line) => this.heard[l.id] ?? 0;
    const fresh = list.filter((l) => !at(l));
    const pool = fresh.length ? fresh : [...list].sort((a, b) => at(a) - at(b)).slice(0, Math.ceil(list.length / 3));
    const l = pool[Math.floor(Math.random() * pool.length)];
    this.next.set(group, l);
    if (eager && this.s.ctx) void this.load(l.id);
    return l;
  }
  private ready(group: string) {
    return this.pickReady(group, true);
  }
  private said(l: Line) {
    this.heard[l.id] = ++this.count;
    for (const [g, n] of this.next) if (n.id === l.id) this.next.delete(g);
    try {
      localStorage.setItem(HEARD, JSON.stringify(this.heard));
    } catch {
      // Remembered for this visit only.
    }
    // Keep the decoded sound of recent lines only.
    this.bufs.set(l.id, this.bufs.get(l.id) ?? this.load(l.id));
    const keep = new Set([...this.next.values()].map((n) => n.id));
    for (const id of this.bufs.keys()) {
      if (this.bufs.size <= 90) break;
      if (!keep.has(id) && id !== l.id && !this.queue.some((q) => q.id === id)) this.bufs.delete(id);
    }
  }

  /** Whether there is anything to say about this. */
  has(group: string) {
    return !!this.ready(group);
  }

  /** Says a line from a group. Higher priority interrupts. Returns false if it stayed quiet. */
  say(group: string, pri = 1, cooldown = 4) {
    if (this.now - (this.last.get(group) ?? -99) < cooldown) return false;
    if (this.speaking && pri <= this.pri) return false;
    const l = this.ready(group);
    if (!l) return false;
    // If all he has for this moment is something he said lately, he mostly lets it go and leaves room for something new.
    const ago = this.count - (this.heard[l.id] ?? -999);
    if (pri < 6 && ago < 110 && Math.random() < (ago < 55 ? 0.85 : 0.6)) {
      this.last.set(group, this.now - cooldown * 0.35);
      return false;
    }
    this.last.set(group, this.now);
    this.queue = [];
    void this.play(l, pri);
    this.ready(group);
    return true;
  }
  /** A line from a group, for use in a sequence. */
  pick(group: string) {
    const id = this.ready(group)?.id ?? group;
    this.next.delete(group);
    return id;
  }
  /** Someone calls on the radio and he answers. The pair heard longest ago goes first. */
  call(cooldown: number) {
    if (this.speaking || this.now - (this.last.get('call') ?? -12) < cooldown) return false;
    const ok = CALLS.filter((c) => c.every((k) => LINES.has(k) && !(this.away && HOME.test(LINES.get(k)!.text)) && (!this.known.size || this.known.has(k))));
    if (!ok.length) return false;
    const at = (c: string[]) => this.heard[c[0]] ?? 0;
    const low = Math.min(...ok.map(at));
    const pool = ok.filter((c) => at(c) === low);
    this.last.set('call', this.now);
    this.sequence(pool[Math.floor(Math.random() * pool.length)], 2);
    return true;
  }
  /** Plays specific lines back to back, over everything else. */
  sequence(ids: string[], pri = 9) {
    const ls = ids.map((i) => LINES.get(i)).filter((l): l is Line => !!l && !(this.away && HOME.test(l.text)));
    this.queue = ls.slice(1);
    for (const l of ls.slice(1)) if (this.s.ctx) void this.load(l.id);
    if (ls[0]) void this.play(ls[0], pri);
  }

  private async play(l: Line, pri: number) {
    const tk = ++this.token;
    this.said(l);
    this.stopSrc();
    this.speaking = l;
    this.pri = pri;
    this.until = this.now + 0.55 + l.text.length * 0.052;
    this.onLine(l);
    if (!this.s.ctx) return;
    const b = await this.load(l.id);
    if (tk !== this.token || !b || !this.s.ctx) return;
    const src = this.s.ctx.createBufferSource();
    src.buffer = b;
    if (!this.an) {
      this.an = this.s.ctx.createAnalyser();
      this.an.fftSize = 512;
      this.an.smoothingTimeConstant = 0.3;
      this.an.connect(this.s.voice);
    }
    src.connect(this.an);
    src.start();
    this.src = src;
    this.until = this.now + b.duration + 0.12;
  }
  private stopSrc() {
    try {
      this.src?.stop();
    } catch {
      // Already ended.
    }
    this.src = null;
  }
  stop() {
    this.token++;
    this.queue = [];
    this.stopSrc();
    this.speaking = null;
    this.level = 0;
    this.onLine(null);
  }

  update(dt: number) {
    this.now += dt;
    if (this.speaking && this.now > this.until) {
      const n = this.queue.shift();
      // Follow-up lines give way if something urgent happens.
      if (n) void this.play(n, 2);
      else {
        this.speaking = null;
        this.src = null;
        this.pri = 0;
        this.onLine(null);
      }
    }
    let v = 0;
    if (this.speaking?.who === 'weed') {
      if (this.src && this.an) {
        this.an.getByteTimeDomainData(this.data);
        let m = 0;
        for (const q of this.data) m += (q - 128) ** 2;
        v = Math.min(1, (Math.sqrt(m / this.data.length) / 128) * 4.2);
      } else v = 0.35 + 0.6 * Math.abs(Math.sin(this.now * 13) * Math.sin(this.now * 5.1));
    }
    this.level += (v - this.level) * Math.min(1, dt * 28);
  }
}

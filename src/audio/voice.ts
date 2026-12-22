import script from '../../tools/voice/lines.json';
import type { Sound } from './engine';

export type Who = 'weed' | 'dana' | 'earl';
export interface Line { id: string; who: Who; text: string; scream: number; /** Caption, where he draws the words out. */ cap?: string }
const LINES = new Map((script.lines as Line[]).map((l) => [l.id, l]));
/** Lines that fit a different moment than their name suggests. */
const MOVED: Record<string, string> = { backup_11: 'stuck', title_01: 'boost' };
const GROUPS = new Map<string, Line[]>();
for (const l of LINES.values()) {
  const g = MOVED[l.id] ?? l.id.replace(/_\d+$/, '');
  GROUPS.set(g, [...(GROUPS.get(g) ?? []), l]);
}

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
  private recent: string[] = [];
  private token = 0;
  private now = 0;

  constructor(private s: Sound) {
    fetch('audio/vo/manifest.json').then((r) => (r.ok ? r.json() : {})).then((m: Record<string, unknown>) => {
      for (const k of Object.keys(m)) if (LINES.has(k)) this.known.add(k);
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
  /** Fetches the common yells up front so the first one is not late. */
  preload() {
    if (!this.s.ctx) return;
    for (const id of this.known) if (/^(backup|close|left|right|haz|hit|near|drop|lose|ramble)/.test(id)) void this.load(id);
  }

  /** Says a random line from a group. Higher priority interrupts. Returns false if it stayed quiet. */
  say(group: string, pri = 1, cooldown = 4) {
    let list = GROUPS.get(group) ?? (LINES.has(group) ? [LINES.get(group)!] : null);
    // Never caption a line that has no recording.
    if (this.known.size) list = list?.filter((l) => this.known.has(l.id)) ?? null;
    if (!list?.length) return false;
    if (this.now - (this.last.get(group) ?? -99) < cooldown) return false;
    if (this.speaking && pri <= this.pri) return false;
    const fresh = list.filter((l) => !this.recent.includes(l.id));
    const l = (fresh.length ? fresh : list)[Math.floor(Math.random() * (fresh.length || list.length))];
    this.last.set(group, this.now);
    this.recent = [l.id, ...this.recent].slice(0, 9);
    this.queue = [];
    void this.play(l, pri);
    return true;
  }
  /** Plays specific lines back to back, over everything else. */
  sequence(ids: string[]) {
    const ls = ids.map((i) => LINES.get(i)).filter((l): l is Line => !!l);
    this.queue = ls.slice(1);
    if (ls[0]) void this.play(ls[0], 9);
  }

  private async play(l: Line, pri: number) {
    const tk = ++this.token;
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

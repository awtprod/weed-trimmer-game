/**
 * Keeps frames evenly spaced. An even 60 looks smooth; hopping between 60 and 90 does not. So this finds a rate the machine can hold, and a picture size the
 * graphics card can hold it at, by timing the card itself. When it is the processor that is late, a smaller picture would not help, so it draws less instead.
 */
const mid = (a: Float32Array, n: number, k: number, tmp: Float32Array) => {
  tmp.set(a);
  const s = tmp.subarray(0, n).sort();
  return s[Math.min(n - 1, Math.floor(n * k))];
};
const N = 48;
const KEY = 'back-up-pace';
/** How small the picture may get before more is left out, and at the end of it. */
export const FLOOR = [0.6, 0.5, 0.4];

export class Pace {
  /** Size of the picture against the window, each way. It starts a little small: going up is not seen, but a late start is. */
  scale = 0.8;
  /** 0 draws everything, 1 and 2 leave out more. */
  trim = 0;
  /** Screen refreshes to each frame. */
  every = 1;
  /** Milliseconds between refreshes of this screen. */
  period = 1000 / 60;
  private raw = new Float32Array(N);
  private cpu = new Float32Array(N);
  private gpu = new Float32Array(N);
  private tmp = new Float32Array(N);
  private n = 0;
  private g = 0;
  private gaps = new Float32Array(N);
  private gn = 0;
  private best = 1e9;
  private good = 0;
  private bad = 0;
  private wait = 6;
  private raised = 0;
  private looks = 0;
  private locked = false;
  private ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private open: WebGLQuery[] = [];
  private spare: WebGLQuery[] = [];
  private live: WebGLQuery | null = null;
  /** What it last saw, for tests. */
  seen = { cpu: 0, gpu: 0, late: 0 };

  constructor(private gl: WebGL2RenderingContext, private id: string, private change: () => void) {
    this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    // Start where it ended up last time, instead of finding out again in the first minute of play.
    try {
      const s = JSON.parse(localStorage.getItem(KEY) ?? 'null');
      // What was saved before pictures were gathered over time was for a cheaper frame.
      if (s?.id === id) { this.scale = Math.min(1, Math.max(FLOOR[2], (+s.scale || 1) * (s.v === 2 ? 1 : 0.85))); this.trim = Math.min(2, Math.max(0, s.trim | 0)); }
    } catch { /* A fresh start is fine. */ }
  }

  lock(scale: number) {
    this.locked = true;
    this.scale = scale;
    this.trim = 0;
    this.change();
  }

  /** Called on every refresh. Says whether to draw on this one. */
  due(gap: number, since: number) {
    if (gap > 2 && gap < 60) {
      this.gaps[this.gn++] = gap;
      if (this.gn === N) {
        this.gn = 0;
        this.best = Math.min(this.best, mid(this.gaps, N, 0.2, this.tmp));
        this.period = this.best > 21 ? 1000 / 60 : this.best;
      }
    }
    return since > this.period * (this.every - 0.5);
  }
  /** Seconds since the last frame, without the noise browsers add to their clocks. */
  step(ms: number) {
    const k = Math.round(ms / this.period);
    return (k > 0 && k < 5 && Math.abs(ms - k * this.period) < this.period * 0.2 ? k * this.period : ms) / 1000;
  }

  begin() {
    const ext = this.ext, gl = this.gl;
    if (!ext) return;
    while (this.open.length && gl.getQueryParameter(this.open[0], gl.QUERY_RESULT_AVAILABLE)) {
      const q = this.open.shift()!, ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
      this.spare.push(q);
      // Cards that change speed as they go mark most readings as doubtful. Three quarters of the way up a list of 48 that does not matter.
      if (ms > 0.2 && ms < 200) this.gpu[this.g++ % N] = ms;
    }
    if (this.open.length > 5) return;
    const q = this.spare.pop() ?? gl.createQuery();
    if (!q) return;
    gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
    this.live = q;
  }
  end() {
    if (!this.live || !this.ext) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.open.push(this.live);
    this.live = null;
  }

  /** A frame has been drawn: `raw` since the last one, `cpu` of it spent working. */
  note(raw: number, cpu: number) {
    if (raw > 400) return;
    this.raw[this.n] = raw;
    this.cpu[this.n++] = cpu;
    if (this.n < N) return;
    this.n = 0;
    this.look();
  }

  private look() {
    const goal = this.period * this.every, cpu = mid(this.cpu, N, 0.75, this.tmp), wait = mid(this.raw, N, 0.6, this.tmp), raw75 = mid(this.raw, N, 0.75, this.tmp);
    let late = 0;
    for (const v of this.raw) if (v > goal * 1.5) late++;
    late /= N;
    // Without a clock on the card (e.g. iOS Safari / mobile WebGL2): if frames slip past the refresh budget and it was not the processor, it was the card.
    const gpu = this.g >= N
      ? mid(this.gpu, N, 0.75, this.tmp)
      : (late > 0.12 || raw75 > goal * 1.15) && cpu < goal * 0.75
        ? Math.max(wait, raw75)
        : Math.min(goal * 0.6, wait * 0.6);
    this.seen = { cpu, gpu, late };
    this.looks++;
    const heavy = Math.max(cpu, gpu);
    if (this.locked || (this.looks < 2 && !(late > 0.28 || heavy > goal * 1.35))) return;
    const fast = this.period < 12;
    const was = `${this.scale} ${this.trim} ${this.every}`;
    if ((late > 0.08 && heavy > goal * 0.8) || heavy > goal * 0.95) {
      this.good = 0;
      this.bad++;
      // Going up did not last, so think longer before trying again.
      if (this.looks - this.raised < 12) this.wait = Math.min(60, this.wait * 2);
      if (fast && goal < 14) this.every++;
      else if (gpu > goal * 0.8 && this.scale > FLOOR[this.trim]) {
        // A slightly softer picture first, then less grass and a shorter view, and only then a blurry one. Far too slow, and it takes both at once.
        const fit = Math.min(this.scale - 0.05, Math.floor(this.scale * Math.sqrt((0.74 * goal) / gpu) * 20) / 20);
        this.scale = Math.max(FLOOR[this.trim], fit);
        if (this.trim < 2 && fit < FLOOR[this.trim] - 0.04) this.trim++;
      } else if (this.trim < 2) this.trim++;
      // As a last resort an even 30, because a frame that lands early or late at random is worse.
      else if (this.bad > 5 && late > 0.35 && goal < 20) this.every++;
    } else {
      this.bad = 0;
      const room = this.scale < 1 ? 0.62 : 0.66;
      if (heavy < goal * room && ++this.good >= this.wait) {
        this.good = 0;
        this.raised = this.looks;
        if (this.every > 1 && heavy < this.period * (this.every - 1) * 0.62) this.every--;
        else if (this.trim > 0 && this.scale >= FLOOR[0]) this.trim--;
        else if (this.scale < 1) this.scale = Math.min(1, Math.round((this.scale + 0.1) * 20) / 20);
      } else if (heavy >= goal * room) this.good = 0;
    }
    if (was === `${this.scale} ${this.trim} ${this.every}`) return;
    this.n = this.g = 0;
    this.change();
    try { localStorage.setItem(KEY, JSON.stringify({ v: 2, id: this.id, scale: this.scale, trim: this.trim })); } catch { /* Private windows. */ }
  }
}

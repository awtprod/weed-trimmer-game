import { Echo } from '../storm/state';
import { clamp, hypot, sat } from '../core/math';
import type { Input } from '../core/input';
import type { Line } from '../audio/voice';
import type { World } from '../world/world';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = '') => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
};
const ARROW = '<svg viewBox="0 0 32 32" aria-hidden="true"><path fill="currentColor" d="M13 4 2 15l11 11v-7h7c3 0 5 2 5 5v4h5v-6c0-6-4-10-10-10h-7z"/></svg>';
const NF = new Intl.NumberFormat('en-US');
export const fmt = (n: number) => NF.format(Math.round(n));

export interface HudState {
  /** The extra job, with how it is going. */
  side: { text: string; state: 'open' | 'done' | 'lost' } | null;
  goal: string; big: string; progress: number; hint: string;
  mph: number; gear: string; scream: number; health: number;
  gapFt: number; stormName: string; danger: number; hideStorm: boolean; forming: boolean;
  viewers: number; steer: number; behind: number;
  turn: 'left' | 'right' | null; turnFt: number;
  /** Takes the place of the bend sign. */
  cue: { side: 'left' | 'right' | null; text: string } | null;
  balance: number | null;
}

/** Everything drawn over the 3-D view while driving. Text is written with textContent only. */
export class Hud {
  readonly pip: HTMLElement;
  readonly face: HTMLElement;
  private n: Record<string, HTMLElement> = {};
  private guide: CanvasRenderingContext2D;
  private rad: CanvasRenderingContext2D;
  private last = new Map<HTMLElement, string>();
  private sayT = 0;
  private cardT = 0;
  private sayScream = 0;

  constructor(readonly root: HTMLElement, input: Input) {
    root.innerHTML = `
<div id="edge"></div>
<section id="goal"><h2></h2><div class="n"></div><div class="bar"><i></i></div><p class="hint"></p><p class="side" hidden></p></section>
<div id="pip"><canvas width="560" height="238"></canvas></div>
<div id="turn" hidden>${ARROW}<span></span></div>
<div id="radar"><canvas width="300" height="300"></canvas></div>
<div id="gap"><b></b><span></span></div>
<div id="chat" aria-hidden="true"></div>
<div id="face"><div class="live"><span>Live</span><span class="v"></span></div></div>
<div id="say" aria-live="polite"></div>
<div id="marks" aria-hidden="true"></div>
<div id="pop"></div>
<div id="balance" hidden>Steer to hold her down<div><i></i></div></div>
<div id="dash"><div><span class="gear">R</span><span class="spd"><span></span><small>mph</small></span></div>
<div class="meter scream"><span>Scream</span><div><i></i></div></div><div class="meter hull"><span>Truck</span><div><i></i></div></div></div>
<div id="pads"></div>
<div class="bars" aria-hidden="true"><i></i><i></i></div><div id="card" hidden><span></span><b></b><i></i></div>`;
    const q = (s: string) => root.querySelector(s) as HTMLElement;
    this.pip = q('#pip');
    this.face = q('#face');
    Object.assign(this.n, {
      goal: q('#goal h2'), big: q('#goal .n'), bar: q('#goal .bar i'), barBox: q('#goal .bar'), hint: q('#goal .hint'), side: q('#goal .side'), gap: q('#gap'), gapN: q('#gap b'), gapS: q('#gap span'), chat: q('#chat'), view: q('#face .v'),
      say: q('#say'), pop: q('#pop'), marks: q('#marks'), bal: q('#balance'), balN: q('#balance i'), gear: q('#dash .gear'), spd: q('#dash .spd span'), scream: q('.meter.scream i'), hull: q('.meter.hull i'), hullBox: q('.meter.hull'), edge: q('#edge'), turn: q('#turn'), turnN: q('#turn span'),
    });
    this.guide = (q('#pip canvas') as HTMLCanvasElement).getContext('2d')!;
    this.rad = (q('#radar canvas') as HTMLCanvasElement).getContext('2d')!;
    this.pads(q('#pads'), input);
  }

  /** Letterbox on or off. Speech stays, everything else fades. */
  cine(on: boolean) {
    this.root.classList.toggle('cine', on);
    // The opening title goes with the opening shot. The ending brings its own.
    if (!on) this.cardT = window.setTimeout(() => ((this.root.querySelector('#card') as HTMLElement).hidden = true), 400);
  }
  /** Opening title, how it ended, or nothing. */
  card(m: { tag: string; title: string; note?: string; end?: boolean } | null) {
    const c = this.root.querySelector('#card') as HTMLElement;
    clearTimeout(this.cardT);
    c.hidden = true;
    if (!m) return;
    c.querySelector('span')!.textContent = m.tag;
    c.querySelector('b')!.textContent = m.title;
    const i = c.querySelector('i')!;
    i.textContent = m.note ?? '';
    i.hidden = !m.note;
    c.classList.toggle('end', !!m.end);
    c.classList.toggle('bad', m.tag === 'You lost');
    void c.offsetWidth;
    c.hidden = false;
  }

  private pads(box: HTMLElement, input: Input) {
    const add = (label: string, cls: string, on: (v: boolean) => void) => {
      const b = el('button', cls, label);
      const set = (v: boolean) => (e: Event) => {
        e.preventDefault();
        b.classList.toggle('on', v);
        on(v);
      };
      b.addEventListener('pointerdown', set(true));
      for (const t of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(t, set(false));
      box.append(b);
    };
    add('Left', 'left', (v) => (input.touch.left = v));
    add('Right', 'right', (v) => (input.touch.right = v));
    add('Back up', 'gas', (v) => (input.touch.gas = v));
    add('Brake', 'brake', (v) => (input.touch.brake = v));
    add('Scream', 'boost', (v) => (input.touch.boost = v));
    add('Use', 'use', (v) => {
      input.touch.anchor = v;
      if (v) input.onAction('use');
    });
    add('Pause', 'pause', (v) => v && input.onAction('pause'));
    add('View', 'view', (v) => v && input.onAction('camera'));
    addEventListener('touchstart', () => {
      input.usingTouch = true;
      document.body.classList.add('touch');
      dispatchEvent(new Event('resize'));
    }, { once: true, passive: true });
  }

  private text(e: HTMLElement, s: string) {
    if (this.last.get(e) === s) return;
    this.last.set(e, s);
    e.textContent = s;
  }

  reset() {
    this.n.chat.replaceChildren();
    this.n.pop.replaceChildren();
    this.say(null);
  }

  update(dt: number, s: HudState, level: number) {
    const n = this.n;
    this.text(n.goal, s.goal);
    this.text(n.big, s.big);
    this.text(n.hint, s.hint);
    n.side.hidden = !s.side;
    if (s.side) {
      this.text(n.side, s.side.text);
      n.side.className = `side ${s.side.state}`;
    }
    n.barBox.hidden = s.progress < 0;
    n.bar.style.width = `${sat(s.progress) * 100}%`;
    this.text(n.spd, String(Math.round(s.mph)));
    this.text(n.gear, s.gear);
    n.scream.style.width = `${s.scream * 100}%`;
    n.hull.style.width = `${s.health}%`;
    n.hullBox.classList.toggle('low', s.health < 35);
    this.text(n.gapN, s.hideStorm ? (s.forming ? 'Forming' : 'No storm') : s.gapFt <= 0 ? 'Inside it' : `${fmt(s.gapFt)} ft`);
    this.text(n.gapS, s.hideStorm ? (s.forming ? 'Rotating wall cloud' : 'Watch the radar') : s.stormName);
    n.gap.className = s.hideStorm ? '' : s.gapFt < 200 ? 'crit' : s.gapFt < 420 ? 'hot' : '';
    this.text(n.view, `${s.viewers >= 1e6 ? (s.viewers / 1e6).toFixed(2) + 'M' : s.viewers >= 1e4 ? Math.round(s.viewers / 1000) + 'K' : fmt(s.viewers)} watching`);
    n.edge.style.opacity = String(sat(s.danger) * (0.55 + 0.25 * Math.sin(performance.now() / 90)));
    n.turn.hidden = !s.turn && !s.cue;
    if (s.cue) {
      n.turn.className = `cue ${s.cue.side === 'right' ? 'r' : s.cue.side ? '' : 'ok'}`;
      this.text(n.turnN, s.cue.text);
    } else if (s.turn) {
      n.turn.className = s.turn === 'right' ? 'r' : '';
      this.text(n.turnN, `${s.turn === 'right' ? 'Right' : 'Left'} bend ${Math.max(0, Math.round(s.turnFt / 50) * 50)} ft`);
    }
    n.bal.hidden = s.balance === null;
    if (s.balance !== null) n.balN.style.left = `${50 + clamp(s.balance, -1, 1) * 48}%`;
    this.guides(s.steer, s.behind);
    if (this.sayScream) {
      const k = 1 + level * 0.22;
      n.say.style.transform = `translateX(-50%) scale(${k}) rotate(${(Math.random() - 0.5) * level * 3}deg)`;
    }
    this.sayT -= dt;
  }

  private lastSteer = 99;
  private lastWarn = false;

  /** Back-up camera guide lines that bend with the wheel. */
  private guides(steer: number, behind: number) {
    const warn = behind < 45;
    if (!warn && !this.lastWarn && Math.abs(steer - this.lastSteer) < 0.002) return;
    this.lastSteer = steer;
    this.lastWarn = warn;
    const g = this.guide;
    const W = 560;
    const H = 238;
    g.clearRect(0, 0, W, H);
    const pt = (side: number, t: number) => {
      const persp = 1 / (1 + t * 3.1);
      const y = H * (0.52 + 0.47 * persp);
      const x = W / 2 + side * 205 * persp + -steer * 460 * t * t * persp * 1.3;
      return [x, y] as const;
    };
    const cols = ['#ff4a38', '#ffc42e', '#4be08b'];
    g.lineWidth = 5;
    g.lineCap = 'round';
    for (let c = 0; c < 3; c++) {
      g.strokeStyle = cols[c];
      g.globalAlpha = 0.9;
      for (const s of [-1, 1]) {
        g.beginPath();
        for (let i = 0; i <= 8; i++) {
          const [x, y] = pt(s, (c + i / 8) / 3);
          if (i) g.lineTo(x, y);
          else g.moveTo(x, y);
        }
        g.stroke();
      }
      const a = pt(-1, (c + 1) / 3);
      const b = pt(1, (c + 1) / 3);
      g.beginPath();
      g.moveTo(...a);
      g.lineTo(a[0] + (b[0] - a[0]) * 0.18, a[1]);
      g.moveTo(...b);
      g.lineTo(b[0] - (b[0] - a[0]) * 0.18, b[1]);
      g.stroke();
    }
    if (behind < 45) {
      g.globalAlpha = 0.35 + 0.65 * (Math.sin(performance.now() / 60) > 0 ? 1 : 0);
      g.strokeStyle = '#ff4a38';
      g.lineWidth = 12;
      g.strokeRect(6, 6, W - 12, H - 12);
    }
    g.globalAlpha = 1;
  }

  /** Rain, hail and debris as the radar has them. */
  private readonly echo = new Echo(1010, 57, 2);
  private seen = -9;
  /** Where the outline of the forecast is drawn first. */
  private readonly hem = Object.assign(document.createElement('canvas'), { width: 300, height: 300 });
  /** Radar turned to match the main view, so left on the radar is left on the screen. `t` is the tornado: where, how strong, how wide, how far its funnel is down, and its forecast track. */
  radar(world: World, x: number, z: number, facing: number, backwards: boolean, t: { x: number; z: number; k: number; r: number; fun: number; way: { x: number; z: number }[] }, dots: { x: number; z: number; c: string }[], goal: { x: number; z: number } | null, time: number) {
    const g = this.rad;
    const R = 150;
    const scale = 0.17;
    const c = Math.cos(facing);
    const s = Math.sin(facing);
    const oy = backwards ? -10 : 10;
    const to = (px: number, pz: number) => {
      const dx = px - x;
      const dz = pz - z;
      return [R - (dx * c - dz * s) * scale, R + oy - (dx * s + dz * c) * scale] as const;
    };
    // Round the middle of the map, which is not where the truck is.
    const mx = x + (s * oy) / scale, mz = z + (c * oy) / scale;
    // In another place or after a break there is nothing to go on from.
    if (this.echo.lost || hypot(mx - this.echo.at.x, mz - this.echo.at.z) > 500 || time < this.seen || time - this.seen > 1) this.echo.whole(mx, mz, t.fun);
    else {
      this.echo.update(mx, mz, t.fun, 15); // a new picture every fourth time, or what moves would be seen to tick
      this.echo.flip();
    }
    this.seen = time;
    g.clearRect(0, 0, 300, 300);
    g.save();
    g.beginPath();
    g.arc(R, R, 146, 0, 7);
    g.clip();
    g.fillStyle = 'rgba(10,20,18,.78)';
    g.fillRect(0, 0, 300, 300);
    g.globalAlpha = 0.82;
    this.echo.draw(g, x, z, R, R + oy, scale, facing);
    g.globalAlpha = 1;
    // The forecast: where it goes if it carries on, less sure the further ahead. It lies under the roads.
    if (t.k > 0.05) {
      const p = [to(t.x, t.z), ...t.way.map((q) => to(q.x, q.z))], e = p[p.length - 1], n = p.length - 1;
      if (hypot(e[0] - p[0][0], e[1] - p[0][1]) > 14) {
        // Only its outline, like the box of a warning, or it would paint over the rain.
        const h = this.hem.getContext('2d')!;
        h.clearRect(0, 0, 300, 300);
        h.fillStyle = '#f7a5f0';
        for (const rim of [0, 3]) {
          h.globalCompositeOperation = rim ? 'destination-out' : 'source-over';
          h.beginPath();
          for (let i = 0; i <= n * 4; i++) {
            const j = Math.min(n - 1, i >> 2), k = i / 4 - j, x = p[j][0] + (p[j + 1][0] - p[j][0]) * k, y = p[j][1] + (p[j + 1][1] - p[j][1]) * k, r = Math.max(6, t.r * scale) + 1 + (i / (n * 4)) * 25 - rim;
            h.moveTo(x + r, y);
            h.arc(x, y, r, 0, 7);
          }
          h.fill();
        }
        g.drawImage(this.hem, 0, 0);
        g.setLineDash([10, 7]);
        g.strokeStyle = '#f7a5f0';
        g.lineWidth = 4;
        g.beginPath();
        p.forEach((q, i) => (i ? g.lineTo(...q) : g.moveTo(...q)));
        g.stroke();
        g.setLineDash([]);
      }
    }
    for (const r of world.land.roads.roads) {
      g.beginPath();
      g.strokeStyle = r.kind === 'dirt' ? '#a98658' : '#e9ece6';
      g.lineWidth = r.kind === 'highway' ? 5 : 3;
      let pen = false;
      const st = r.kind === 'street' ? 4 : 5;
      for (let i = 0; i < r.samples.length; i += st) {
        const q = r.samples[i], dx = q.x - x, dz = q.z - z;
        if (Math.abs(dx) > 960 || Math.abs(dz) > 960) {
          // The next ones are some metres on at most, so far off there is no need to look at each.
          if (Math.abs(dx) > 1500 || Math.abs(dz) > 1500) i += st * 7;
          pen = false;
          continue;
        }
        const px = R - (dx * c - dz * s) * scale, py = R + oy - (dx * s + dz * c) * scale;
        if (pen) g.lineTo(px, py);
        else g.moveTo(px, py);
        pen = true;
      }
      g.stroke();
    }
    // Heavy rain is the colour of a car, so they have an outline.
    g.strokeStyle = '#14100e';
    g.lineWidth = 4;
    for (const col of new Set(dots.map((d) => d.c))) {
      g.beginPath();
      for (const d of dots) if (d.c === col) {
        const p = to(d.x, d.z);
        if (hypot(p[0] - R, p[1] - R) > 155) continue;
        g.moveTo(p[0] + 5, p[1]);
        g.arc(p[0], p[1], 5, 0, 7);
      }
      g.stroke();
      g.fillStyle = col;
      g.fill();
    }
    if (t.k > 0.05) {
      let [tx, ty] = to(t.x, t.z), q = Math.max(9, t.r * scale);
      const d = hypot(tx - R, ty - R);
      // Too far off for the picture: at the edge, on the side where it is.
      if (d > 134) { tx = R + ((tx - R) / d) * 134; ty = R + ((ty - R) / d) * 134; q = 9; }
      for (const [col, w] of [['#1a0a1c', 11], ['#f06be6', 6]] as const) {
        g.strokeStyle = col;
        g.lineWidth = w;
        for (const a of [0, Math.PI]) {
          g.beginPath();
          g.arc(tx, ty, q, a - time * 3, a - time * 3 + 2.2);
          g.stroke();
        }
      }
    }
    if (goal) {
      let [gx, gy] = to(goal.x, goal.z);
      const d = hypot(gx - R, gy - R);
      if (d > 132) {
        gx = R + ((gx - R) / d) * 132;
        gy = R + ((gy - R) / d) * 132;
      }
      g.fillStyle = '#f0b51c';
      g.save();
      g.translate(gx, gy);
      g.rotate(Math.PI / 4);
      g.fillRect(-9, -9, 18, 18);
      g.restore();
    }
    const f = backwards ? -1 : 1;
    g.fillStyle = '#fff';
    g.beginPath();
    g.moveTo(R, R + oy - 14 * f);
    g.lineTo(R + 11, R + oy + 12 * f);
    g.lineTo(R, R + oy + 6 * f);
    g.lineTo(R - 11, R + oy + 12 * f);
    g.fill();
    g.restore();
    g.strokeStyle = '#f4f4ee';
    g.lineWidth = 5;
    g.beginPath();
    g.arc(R, R, 146, 0, 7);
    g.stroke();
  }

  say(l: Line | null) {
    const e = this.n.say;
    e.replaceChildren();
    e.style.transform = 'translateX(-50%)';
    this.sayScream = 0;
    if (!l) {
      e.className = '';
      return;
    }
    if (l.who === 'weed') {
      e.className = 'scream';
      this.sayScream = l.scream;
      e.style.fontSize = `clamp(26px, ${l.scream > 2 ? ((l.cap ?? l.text).length < 26 ? 4.6 : 3.2) : 2.4}vw, 84px)`;
      e.textContent = l.cap ?? l.text;
    } else {
      e.className = 'radio';
      e.style.fontSize = '';
      const b = document.createElement('b');
      b.textContent = l.who === 'dana' ? 'Doppler Dana ' : 'Earl ';
      e.append(b, l.text);
    }
  }
  chat(name: string, text: string, hot: boolean) {
    const p = el('p');
    const b = el('b');
    b.textContent = `${name} `;
    let h = 0;
    for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360;
    b.style.color = `hsl(${h} 80% 76%)`;
    p.append(b, text);
    if (hot) p.style.fontWeight = '800';
    this.n.chat.append(p);
    while (this.n.chat.childElementCount > 6) this.n.chat.firstElementChild!.remove();
  }
  /** Labels pinned to things in the world. x and y run from 0 to 1 across the screen, from the top left. */
  marks(list: { x: number; y: number; text: string }[]) {
    const box = this.n.marks;
    while (box.childElementCount < list.length) box.append(el('span'));
    while (box.childElementCount > list.length) box.lastElementChild!.remove();
    list.forEach((m, i) => {
      const e = box.children[i] as HTMLElement;
      e.style.left = `${(m.x * 100).toFixed(2)}%`;
      e.style.top = `${(m.y * 100).toFixed(2)}%`;
      if (e.textContent !== m.text) e.textContent = m.text;
    });
  }
  /** The truck's bar jumps red when it takes a real hit. */
  knock() {
    const b = this.n.hullBox;
    b.classList.remove('knock');
    void b.offsetWidth;
    b.classList.add('knock');
  }

  pop(text: string, color = '#f4f4ee') {
    const p = el('p');
    p.textContent = text;
    p.style.color = color;
    this.n.pop.append(p);
    while (this.n.pop.childElementCount > 2) this.n.pop.firstElementChild!.remove();
    setTimeout(() => p.remove(), 1500);
  }
}

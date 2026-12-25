import { creditsHtml } from './credits';
import type { Save, Upgrade } from '../core/save';
import { store } from '../core/save';
import type { Result } from '../game/game';
import { ALL, ENDLESS, FREE, Mission, MISSIONS } from '../game/missions';
import { FORMS } from '../storm/forms';
import { PLACE_IDS, PLACES } from '../world/places';
import { PAINTS } from '../vehicle/hero';
import { fmt } from './hud';

const DOWN = '<svg viewBox="0 0 26 26" aria-hidden="true"><path fill="currentColor" d="M10 2h6v11h7L13 25 3 13h7z"/></svg>';
const shield = (n: number, on: boolean) => `<svg class="shield m${n}${on ? ' on' : ''}" viewBox="0 0 21 23" aria-hidden="true"><path d="M3.4 2 7 3.4 10.5 1.6 14 3.4 17.6 2c3 4 1.200 6.500 1.900 9.700.6 4.400-3.500 7.700-9 10.100-5.500-2.400-9.600-5.700-9-10.100C2.200 8.500.4 6 3.400 2z"/></svg>`;
const MEDAL = ['No award', 'Bronze', 'Silver', 'Gold'];

const UPS: Record<Upgrade, { name: string; text: string }> = {
  gear: { name: 'Reverse gearing', text: 'Higher top speed, backwards.' },
  engine: { name: 'Engine', text: 'Gets there sooner.' },
  tyres: { name: 'Tyres', text: 'More grip in bends, mud and rain.' },
  armor: { name: 'Armour', text: 'Mailboxes hurt less.' },
  scream: { name: 'Throat lozenges', text: 'Longer screams that refill faster.' },
};
const PRICE = [800, 2000, 4500, 9000];
const CHUNK = `<div class="keys">
<kbd>S or Down</kbd><span>Hold to speed up, let go to slow down</span><kbd>A D or Left Right</kbd><span>Steer</span><kbd>W or Up</kbd><span>Brake. Keep holding to drive forward</span>
<kbd>Space</kbd><span>Scream boost</span><kbd>Shift</kbd><span>Handbrake</span><kbd>Mouse</kbd><span>Look around in any camera. It stays where you leave it. I J K L does the same</span><kbd>V</kbd><span>Look straight again</span><kbd>C</kbd><span>Change camera</span><kbd>Q</kbd><span>Hold to look the other way</span>
<kbd>E</kbd><span>Drop a probe, launch the rocket</span><kbd>F</kbd><span>Hold to drop the spikes</span><kbd>H</kbd><span>Horn</span><kbd>M</kbd><span>Radio station</span><kbd>R</kbd><span>Restart</span><kbd>T</kbd><span>Take a picture</span><kbd>Esc</kbd><span>Pause</span></div>`;

const BASICS = `<div class="keys"><kbd>S or Down</kbd><span>Hold to speed up, let go to slow down</span><kbd>A D or Left Right</kbd><span>Steer</span><kbd>W or Up</kbd><span>Brake. Keep holding to drive forward</span><kbd>Space</kbd><span>Scream boost</span><kbd>Q</kbd><span>Hold to look where you are going</span><kbd>Mouse</kbd><span>Look around</span><kbd>V</kbd><span>Look straight again</span><kbd>C</kbd><span>Change camera</span></div>`;
const TOUCH = '<p class="say">Hold Back up with your right thumb to speed up and let go to slow down. Steer with your left. The truck follows the road when you let go of the wheel. Hold Brake to stop, and keep holding to pull forward. Scream is a speed boost. Drag the picture to look around, and tap it twice to look straight again. Turn the phone sideways for a wider view.</p>';

export interface MenuHost {
  save: Save;
  /** With `stay`, wherever we are now will do. */
  play(m: Mission, stay?: boolean): void;
  resume(): void;
  photo(): void;
  quit(): void;
  cashOut(): void;
  volumes(): void;
  paint(): void;
  click(): void;
  mouse(): void;
  reload(): void;
}

/** Every menu is a highway sign. */
export class Menu {
  private sel: Mission = MISSIONS[0];
  private back: () => void = () => {};
  private pads: boolean[] = [];
  private view = '';

  constructor(readonly root: HTMLElement, private h: MenuHost) {
    addEventListener('keydown', (e) => {
      if (this.root.hidden) return;
      if (e.code === 'Escape' && !e.repeat) {
        e.preventDefault();
        e.stopImmediatePropagation();
        this.back();
        return;
      }
      const t = e.target;
      if (t instanceof HTMLInputElement || t instanceof HTMLSelectElement) return;
      const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.code];
      if (d) {
        e.preventDefault();
        this.move(d);
      }
    }, true);
  }

  get open() {
    return !this.root.hidden;
  }
  close() {
    this.root.hidden = true;
    this.root.replaceChildren();
    this.view = '';
  }

  private move(d: number) {
    const l = [...this.root.querySelectorAll<HTMLElement>('button:not(:disabled), input, select')];
    const i = l.indexOf(document.activeElement as HTMLElement);
    l[(i + d + l.length) % l.length]?.focus();
  }
  /** Lets a controller drive the menus. */
  poll() {
    const gp = this.open && navigator.getGamepads?.().find((g) => g?.connected && g.mapping === 'standard');
    if (!gp) return;
    const now = [gp.buttons[12].pressed || gp.axes[1] < -0.6, gp.buttons[13].pressed || gp.axes[1] > 0.6, gp.buttons[0].pressed, gp.buttons[1].pressed];
    if (now[0] && !this.pads[0]) this.move(-1);
    if (now[1] && !this.pads[1]) this.move(1);
    if (now[2] && !this.pads[2]) (document.activeElement as HTMLElement)?.click();
    if (now[3] && !this.pads[3]) this.back();
    this.pads = now;
  }

  private show(view: string, html: string, back: () => void, on: Record<string, (e: HTMLElement) => void>) {
    // Redrawing the same screen keeps the reader's place.
    const same = this.view === view;
    const key = same ? (document.activeElement as HTMLElement | null)?.dataset.k : undefined;
    const top = this.root.scrollTop;
    this.view = view;
    this.back = back;
    this.root.hidden = false;
    this.root.innerHTML = html;
    if (same) this.root.querySelector('.gantry')?.setAttribute('style', 'animation:none');
    this.root.scrollTop = same ? top : 0;
    for (const e of this.root.querySelectorAll<HTMLElement>('[data-do]')) {
      e.addEventListener('click', () => {
        this.h.click();
        on[e.dataset.do!]?.(e);
      });
    }
    const f = (key && this.root.querySelector<HTMLElement>(`[data-k="${CSS.escape(key)}"]`)) || this.root.querySelector<HTMLElement>('[data-first]');
    f?.focus({ preventScroll: true });
  }

  next(): Mission {
    return MISSIONS.find((m) => !(this.h.save.best[m.id]?.medal > 0)) ?? ENDLESS;
  }

  title() {
    const n = this.next();
    const lane = (k: string, a: string, b: string, first = false) => `<button class="lane" data-do="${k}" data-k="${k}"${first ? ' data-first' : ''}>${DOWN}<span>${a}</span><small>${b}</small></button>`;
    const on = { play: () => this.begin(n), pick: () => this.pick(), endless: () => this.begin(ENDLESS), free: () => this.begin(FREE), garage: () => this.garage(), set: () => this.settings(() => this.title()) };
    this.show('title', `<div class="screen title"><div class="gantry"><div class="tab">Exits 1 to 8</div><div class="sign">
<h1>Back up!</h1><p class="sub">There is a tornado on the hood and only one gear worth using. Weed Trimmer will tell you which.</p>
<nav class="lanes">${lane('play', n === ENDLESS ? 'Play endless' : `Play exit ${n.exit}`, n.title, true)}${lane('pick', 'Choose a mission', `${MISSIONS.filter((m) => this.h.save.best[m.id]?.medal > 0).length} of 8 done`)}${lane('free', 'Open chase', 'Free roam')}${lane('garage', 'Garage', `$${fmt(this.h.save.cash)}`)}${lane('set', 'Settings and controls', '')}</nav>
</div></div><p class="foot">Sound on. He is most of the game.</p></div>`, () => {}, on);
  }

  private begin(m: Mission) {
    if (this.h.save.seenHelp) {
      this.h.play(m);
      return;
    }
    this.show('help', `<div class="screen over"><div class="sign"><h2 style="font-size:46px">How to back up</h2><p class="say">You face the storm and drive away from it. The mirror at the top shows where you are going. Left is always left on your screen, and the truck follows the road when you let go of the wheel.</p>${matchMedia('(pointer: coarse)').matches ? TOUCH : BASICS}<div class="row" style="margin-top:24px"><button class="go" data-do="go" data-first>Start backing up</button></div></div></div>`, () => this.title(), {
      go: () => {
        this.h.save.seenHelp = true;
        store(this.h.save);
        this.h.play(m);
      },
    });
  }

  pick(m = this.sel) {
    this.sel = m;
    const s0 = this.h.save, b = s0.best;
    const med = (q: Mission) => (q.kind === 'free' ? '' : `<span class="medals">${[1, 2, 3].map((i) => shield(i, (b[q.id]?.medal ?? 0) >= i)).join('')}</span>`);
    const s = m.silver;
    const list = ALL.map((q) => `<button class="exit" data-do="sel" data-k="${q.id}" data-id="${q.id}" aria-pressed="${q === m}"${q === m ? ' data-first' : ''}><span class="n">${q === ENDLESS ? 'Loop' : 'Exit'}<b>${q.exit}</b></span><span>${q.title}</span>${med(q)}</button>`).join('');
    this.show('pick', `<div class="screen pick"><div class="top"><h2>Choose a mission</h2><button class="plain" data-do="back">Back to title</button></div><div class="exits">${list}</div>
<div class="sign detail"><h3>${m.title}</h3><p>${m.blurb}${(b[m.id] || this.h.save.runs[m.id]) && m.kind !== 'free' ? ' The road, the weather and the trouble change every time.' : ''}</p><dl><dt>Goal</dt><dd>${m.goal}</dd>${m.kind === 'free' ? '' : `<dt>Silver</dt><dd>${fmt(s)} points</dd><dt>Gold</dt><dd>${fmt(m.gold)} points</dd><dt>Your best</dt><dd>${b[m.id] ? `${fmt(b[m.id].score)}, ${MEDAL[b[m.id].medal].toLowerCase()}` : 'Not played yet'}</dd>`}</dl><div class="set where"><label for="pl">Place</label><select id="pl" data-k="pl"><option value="">Surprise me</option>${PLACE_IDS.map((k) => `<option value="${k}"${s0.place === k ? ' selected' : ''}>${PLACES[k].name}</option>`).join('')}</select><label for="fm">Storm</label><select id="fm" data-k="fm"><option value="">Surprise me</option>${Object.entries(FORMS).map(([k, f]) => `<option value="${k}"${s0.form === k ? ' selected' : ''}>${f.name}</option>`).join('')}</select></div><p class="about">${s0.place in PLACES ? PLACES[s0.place as keyof typeof PLACES].about : `The first time is in ${PLACES[m.place].name}. After that it could be anywhere.`}</p><button class="go" data-do="go" data-k="go">${m.kind === 'free' ? 'Start chasing' : 'Start backing up'}</button></div></div>`, () => this.title(), {
      back: () => this.title(), go: () => this.begin(this.sel), sel: (e) => {
        const q = ALL.find((x) => x.id === e.dataset.id)!;
        this.pick(q);
      },
    });
    for (const [id, k] of [['pl', 'place'], ['fm', 'form']] as const) this.root.querySelector<HTMLSelectElement>(`#${id}`)!.addEventListener('change', (e) => {
      s0[k] = (e.target as HTMLSelectElement).value;
      store(s0);
      this.pick(m);
    });
    // On a narrow screen the details sit below the list.
    if (matchMedia('(max-width: 700px)').matches && document.activeElement instanceof HTMLElement && document.activeElement.dataset.id) this.root.querySelector('.detail')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  garage() {
    const s = this.h.save;
    const ups = (Object.keys(UPS) as Upgrade[]).map((k) => {
      const n = s.up[k];
      const p = PRICE[n];
      return `<div class="up"><div><b>${UPS[k].name}</b><span>${UPS[k].text}</span></div><div class="pips" role="img" aria-label="Level ${n} of 4">${[0, 1, 2, 3].map((i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</div><button class="buy" data-do="buy" data-k="u-${k}" data-id="${k}" ${n >= 4 || s.cash < p ? 'disabled' : ''}>${n >= 4 ? 'Maxed' : `$${fmt(p)}`}</button></div>`;
    }).join('');
    const paint = PAINTS.map((p) => {
      const own = s.owned.includes(p.id);
      return `<button class="paint" data-do="paint" data-k="p-${p.id}" data-id="${p.id}" aria-pressed="${s.paint === p.id}" ${!own && s.cash < p.price ? 'disabled' : ''}><i style="background:linear-gradient(100deg, ${p.body} 68%, ${p.trim} 68%)"></i><span>${p.name}</span><span>${s.paint === p.id ? 'On' : own ? 'Owned' : `$${fmt(p.price)}`}</span></button>`;
    }).join('');
    this.show('garage', `<div class="screen shop"><div class="top"><h2>Garage</h2><div class="row"><h2>$${fmt(s.cash)}</h2><button class="plain" data-do="back" data-first>Back to title</button></div></div><div class="cols"><div class="sign"><h3>Upgrades</h3>${ups}</div><div class="sign"><h3>Paint</h3>${paint}</div></div></div>`, () => this.title(), {
      back: () => this.title(),
      buy: (e) => {
        const k = e.dataset.id as Upgrade;
        const p = PRICE[s.up[k]];
        if (s.up[k] >= 4 || s.cash < p) return;
        s.cash -= p;
        s.up[k]++;
        store(s);
        this.garage();
      },
      paint: (e) => {
        const p = PAINTS.find((q) => q.id === e.dataset.id)!;
        if (!s.owned.includes(p.id)) {
          if (s.cash < p.price) return;
          s.cash -= p.price;
          s.owned.push(p.id);
        }
        s.paint = p.id;
        store(s);
        this.h.paint();
        this.garage();
      },
    });
  }

  credits(back: () => void) {
    this.show('credits', `<div class="screen shop"><div class="top"><h2>Credits</h2><button class="plain" data-do="back" data-first>Back to settings</button></div>${creditsHtml()}</div>`, back, { back });
  }

  settings(back: () => void, inGame = false, was = this.h.save.quality) {
    const s = this.h.save;
    const done = () => {
      store(s);
      if (s.quality !== was) this.h.reload();
      else back();
    };
    const vol = (k: keyof Save['vol'], n: string) => `<label for="v-${k}">${n}</label><input id="v-${k}" type="range" min="0" max="1" step="0.05" value="${s.vol[k]}" data-vol="${k}">`;
    this.show('settings', `<div class="screen shop"><div class="top"><h2>Settings and controls</h2>${inGame ? '' : '<button class="plain" data-do="credits" style="margin-left:auto">Credits</button>'}<button class="plain" data-do="back" data-first>${inGame ? 'Back to pause' : 'Back to title'}</button></div><div class="cols"><div class="sign"><h3>Controls</h3>${CHUNK}<p style="margin-top:16px">Controller: left trigger backs up, right trigger brakes, A screams, right stick looks around.</p></div>
<div class="sign"><h3>Sound</h3><div class="set">${vol('master', 'Everything')}${vol('voice', 'Weed and radio')}${vol('sfx', 'Storm and truck')}${vol('music', 'Music')}</div><h3 style="margin-top:22px">Picture</h3><div class="set">
${inGame ? '' : `<label for="q">Graphics</label><select id="q">${['low', 'medium', 'high', 'ultra'].map((q) => `<option value="${q}"${q === s.quality ? ' selected' : ''}>${q[0].toUpperCase() + q.slice(1)}</option>`).join('')}</select>`}
<label for="flw">Camera turns with the truck</label><input id="flw" type="checkbox"${s.follow ? ' checked' : ''}><label for="shk">Camera shake</label><input id="shk" type="checkbox"${s.rattle ? ' checked' : ''}><label for="mse">Look around with the mouse</label><input id="mse" type="checkbox"${s.mouse ? ' checked' : ''}><label for="mbl">Motion blur</label><input id="mbl" type="checkbox"${s.blur ? ' checked' : ''}><label for="hlp">Steering help</label><select id="hlp">${([['full', 'Full'], ['some', 'Some'], ['off', 'Off']] as const).map(([k, n]) => `<option value="${k}"${k === s.help ? ' selected' : ''}>${n}</option>`).join('')}</select><label for="sbs">Left is always left on the screen</label><input id="sbs" type="checkbox"${s.steerByScreen ? ' checked' : ''}></div>${inGame ? '' : '<p style="margin-top:14px;font-size:16px">Changing graphics reloads the game. Progress is saved.</p>'}</div></div></div>`, done, { back: done, credits: () => (store(s), this.credits(() => this.settings(back, false, was))) });
    for (const e of this.root.querySelectorAll<HTMLInputElement>('[data-vol]')) {
      e.addEventListener('input', () => {
        s.vol[e.dataset.vol as keyof Save['vol']] = Number(e.value);
        this.h.volumes();
      });
    }
    const $ = <T extends HTMLElement>(q: string) => this.root.querySelector<T>(q);
    $<HTMLSelectElement>('#q')?.addEventListener('change', (e) => (s.quality = (e.target as HTMLSelectElement).value as Save['quality']));
    $<HTMLSelectElement>('#hlp')!.addEventListener('change', (e) => (s.help = (e.target as HTMLSelectElement).value as Save['help']));
    $<HTMLInputElement>('#flw')!.addEventListener('change', (e) => (s.follow = (e.target as HTMLInputElement).checked));
    $<HTMLInputElement>('#shk')!.addEventListener('change', (e) => (s.rattle = (e.target as HTMLInputElement).checked));
    $<HTMLInputElement>('#mse')!.addEventListener('change', (e) => { s.mouse = (e.target as HTMLInputElement).checked; this.h.mouse(); });
    $<HTMLInputElement>('#mbl')!.addEventListener('change', (e) => (s.blur = (e.target as HTMLInputElement).checked));
    $<HTMLInputElement>('#sbs')!.addEventListener('change', (e) => (s.steerByScreen = (e.target as HTMLInputElement).checked));
  }

  pause(m: Mission) {
    const open = m.kind === 'free' || m.kind === 'endless';
    this.show('pause', `<div class="screen over"><div class="sign"><h2>Rest area</h2><p class="say">${m.title}${/[!?.]$/.test(m.title) ? '' : '.'} ${m.goal}.</p><div class="lanes">
${[['resume', 'Keep going'], ...(open ? [['cash', m.kind === 'free' ? 'End the chase and get paid' : 'End the run and keep the score']] : []), ['again', 'Restart'], ['photo', 'Take a picture'], ['set', 'Settings and controls'], ['quit', 'Quit to title']].map(([k, t], i) => `<button class="lane" data-do="${k}" data-k="${k}"${i ? '' : ' data-first'}>${DOWN}<span>${t}</span></button>`).join('')}</div></div></div>`, () => this.h.resume(), {
      resume: () => this.h.resume(), again: () => this.h.play(m, true), quit: () => this.h.quit(), cash: () => this.h.cashOut(), photo: () => this.h.photo(), set: () => this.settings(() => this.pause(m), true),
    });
  }

  result(r: Result) {
    const m = r.mission;
    const good = r.won || m.kind === 'endless';
    const i = MISSIONS.indexOf(m);
    const nx = r.won && i >= 0 ? MISSIONS[i + 1] ?? ENDLESS : null;
    const head = m.kind === 'free' ? 'Payday' : m.kind === 'endless' ? `${fmt(r.feet)} ft` : r.won ? (m.kind === 'finale' ? 'It went over you' : 'You backed up') : 'You lost';
    const say = m.kind === 'endless' ? 'All of it in reverse.' : r.won ? (m.kind === 'free' ? 'The sponsors saw enough.' : `${m.title}: done.`) : r.reason;
    const rows: [string, string][] = [
      ...(m.kind === 'free' ? [] : [['Score', `${fmt(r.score)}${r.best && r.won ? ', a new best' : ''}`] as [string, string]]), ['Backed up', `${fmt(r.feet)} ft`], ['Time', `${Math.floor(r.seconds / 60)}:${String(Math.floor(r.seconds % 60)).padStart(2, '0')}`], ['Top speed in reverse', `${Math.round(r.topMph)} mph`], ['Near misses', String(r.near)], ...r.extra, ['Earned', `$${fmt(r.cash)}`],
    ];
    const goal = r.medal >= 3 ? '' : r.medal === 2 ? `${fmt(m.gold)} for gold` : `${fmt(m.silver)} for silver`;
    this.show('result', `<div class="screen over"><div class="sign${good ? '' : ' red'}"><h2>${head}</h2><p class="say">${say}</p>${m.kind !== 'free' && r.medal ? `<div class="award">${shield(r.medal, true)}<span>${MEDAL[r.medal]}${goal ? `<br><small style="font-weight:500;font-size:16px">${goal}</small>` : ''}</span></div>` : ''}<dl class="tally">${rows.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('')}</dl>
<div class="row">${nx ? `<button class="go" data-do="next" data-first>${nx === ENDLESS ? 'Play endless' : `Next: exit ${nx.exit}`}</button><button class="plain" data-do="again">Play again</button>` : `<button class="go" data-do="again" data-first>${good ? 'Go again' : 'Try again'}</button>`}<button class="plain" data-do="pick">Missions</button><button class="plain" data-do="garage">Garage</button></div></div></div>`, () => this.h.quit(), {
      next: () => this.h.play(nx!), again: () => this.h.play(m, !good), pick: () => {
        this.h.quit();
        this.pick(nx && nx !== ENDLESS ? nx : m);
      }, garage: () => {
        this.h.quit();
        this.garage();
      },
    });
  }
}

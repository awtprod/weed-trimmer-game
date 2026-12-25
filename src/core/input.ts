import { clamp, hypot, wrapAngle } from './math';

export type Action = 'camera' | 'centre' | 'use' | 'horn' | 'radio' | 'pause' | 'restart' | 'confirm' | 'photo';
const MAP: Record<string, Action> = { KeyC: 'camera', KeyV: 'centre', KeyE: 'use', KeyH: 'horn', KeyM: 'radio', Escape: 'pause', KeyP: 'pause', KeyR: 'restart', Enter: 'confirm', KeyT: 'photo' };

/** Keyboard, gamepad and touch folded into one set of controls. */
export class Input {
  private keys = new Set<string>();
  private pads: boolean[] = [];
  touch = { left: false, right: false, gas: false, brake: false, boost: false, anchor: false };
  usingTouch = false;
  back = 0;
  brake = 0;
  steer = 0;
  boost = false;
  hand = false;
  anchor = false;
  glance = false;
  /** Where the player has turned the camera, radians off its usual line: x to the right, y up. It stays there: nothing but the player ever changes it. */
  readonly look = { x: 0, y: 0 };
  /** Follows the mouse without a button held. */
  freeLook = true;
  /** On its way back to the usual line, because the player asked for that. */
  private homing = false;
  private tapped = { t: -1e9, x: 0, y: 0 };
  private held = new Map<number, { x: number; y: number }>();
  private rate = { x: 0, y: 0 };
  onAction: (a: Action) => void = () => {};

  constructor(el: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code) && !(e.target instanceof HTMLButtonElement)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      const a = MAP[e.code];
      if (a && !(a === 'confirm' && e.target instanceof HTMLButtonElement)) this.onAction(a);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); this.held.clear(); });
    el.addEventListener('pointerdown', (e) => {
      if (!this.live) return;
      // The wheel button, or two quick taps in one spot.
      const t = this.tapped, twice = e.timeStamp - t.t < 320 && hypot(e.clientX - t.x, e.clientY - t.y) < 40;
      this.tapped = { t: twice || e.pointerType === 'mouse' ? -1e9 : e.timeStamp, x: e.clientX, y: e.clientY };
      if (twice || e.button === 1) {
        e.preventDefault();
        return this.onAction('centre');
      }
      this.held.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (e.pointerType === 'mouse') this.grab();
      else el.setPointerCapture(e.pointerId);
    });
    // The mouse turns the camera while the game has hold of it. Without that, or with a finger, drag the picture.
    addEventListener('pointermove', (e) => {
      if (!this.live) return;
      const h = this.held.get(e.pointerId), locked = document.pointerLockElement === el;
      if (locked) this.turn(e.movementX, e.movementY, 0.0021);
      else if (h) {
        this.turn(h.x - e.clientX, h.y - e.clientY, -0.0052);
        h.x = e.clientX;
        h.y = e.clientY;
      }
    });
    for (const t of ['pointerup', 'pointercancel']) addEventListener(t, (e) => this.held.delete((e as PointerEvent).pointerId));
    // Esc lets go of the mouse before the page hears about it, so letting go is what pauses the game.
    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement !== el && this.live) this.onAction('pause');
    });
    this.el = el;
  }
  private el: HTMLElement;
  /** True while there is a camera to turn. */
  private live = false;
  /** Starts or stops taking the mouse. */
  capture(on: boolean) {
    this.live = on;
    this.held.clear();
    if (on) this.grab();
    else if (document.pointerLockElement === this.el) document.exitPointerLock();
  }
  private grab() {
    if (!this.freeLook || this.usingTouch || document.pointerLockElement === this.el || !this.el.requestPointerLock) return;
    // Refused right after Esc, or without a click. The next click on the picture asks again, and dragging works meanwhile.
    try { void Promise.resolve(this.el.requestPointerLock() as unknown).catch(() => undefined); } catch { /* same */ }
  }
  private turn(dx: number, dy: number, k: number) {
    // Some browsers report one huge jump as the mouse is taken.
    if (this.homing || Math.abs(dx) > 400 || Math.abs(dy) > 400) return;
    this.look.x += dx * k;
    this.look.y -= dy * k;
  }
  /** Straight ahead again, at once. */
  recentre() {
    this.look.x = this.look.y = 0;
    this.homing = false;
  }
  /** Straight ahead again, in a quick swing. */
  centre() {
    this.homing = true;
  }
  /** Keeps the view within `side` and `down`..`up`. */
  aim(dt: number, side: number, down: number, up: number) {
    const l = this.look;
    this.turn(this.rate.x * dt, this.rate.y * dt, 1);
    l.x = side > 3 ? wrapAngle(l.x) : clamp(l.x, -side, side);
    l.y = clamp(l.y, down, up);
    if (this.homing) {
      const k = Math.exp(-dt * 11);
      l.x *= k;
      l.y *= k;
      if (hypot(l.x, l.y) < 0.003) this.recentre();
    }
    return l;
  }

  poll() {
    const k = (...c: string[]) => c.some((q) => this.keys.has(q));
    let st = (k('ArrowLeft', 'KeyA') || this.touch.left ? -1 : 0) + (k('ArrowRight', 'KeyD') || this.touch.right ? 1 : 0);
    let back = k('ArrowDown', 'KeyS') || this.touch.gas ? 1 : 0;
    let brake = k('ArrowUp', 'KeyW') || this.touch.brake ? 1 : 0;
    this.boost = k('Space') || this.touch.boost;
    this.hand = k('ShiftLeft', 'ShiftRight');
    this.anchor = k('KeyF') || this.touch.anchor;
    this.glance = k('KeyQ');
    this.rate.x = (k('KeyL') ? 1.9 : 0) - (k('KeyJ') ? 1.9 : 0);
    this.rate.y = (k('KeyK') ? 1.3 : 0) - (k('KeyI') ? 1.3 : 0);
    const gp = navigator.getGamepads?.().find((g) => g?.connected && g.mapping === 'standard');
    if (gp) {
      const x = gp.axes[0];
      if (Math.abs(x) > 0.12) st = clamp(x * 1.1, -1, 1);
      // Left trigger is reverse in every car game. Here it is the gas.
      back = Math.max(back, gp.buttons[6].value);
      brake = Math.max(brake, gp.buttons[7].value);
      this.boost ||= gp.buttons[0].pressed;
      this.hand ||= gp.buttons[1].pressed;
      this.anchor ||= gp.buttons[5].pressed;
      this.glance ||= gp.buttons[4].pressed;
      const acts: [number, Action][] = [[3, 'camera'], [11, 'centre'], [2, 'use'], [10, 'horn'], [12, 'radio'], [9, 'pause'], [8, 'restart'], [13, 'photo']];
      for (const [b, a] of acts) {
        if (gp.buttons[b]?.pressed && !this.pads[b]) this.onAction(a);
        this.pads[b] = !!gp.buttons[b]?.pressed;
      }
      if (hypot(gp.axes[2], gp.axes[3]) > 0.15) {
        const f = (v: number) => v * Math.abs(v) * 3.1;
        this.rate.x += f(gp.axes[2]);
        this.rate.y += f(gp.axes[3]) * 0.7;
      }
    }
    this.steer = st;
    this.back = back;
    this.brake = brake;
  }
}

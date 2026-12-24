import { clamp } from './math';

export type Action = 'camera' | 'use' | 'horn' | 'radio' | 'pause' | 'restart' | 'confirm' | 'photo';
const MAP: Record<string, Action> = { KeyC: 'camera', KeyE: 'use', KeyH: 'horn', KeyM: 'radio', Escape: 'pause', KeyP: 'pause', KeyR: 'restart', Enter: 'confirm', KeyT: 'photo' };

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
  lookX = 0;
  lookY = 0;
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
    addEventListener('blur', () => this.keys.clear());
    el.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      this.lookX = clamp((e.clientX / innerWidth) * 2 - 1, -1, 1);
      this.lookY = clamp((e.clientY / innerHeight) * 2 - 1, -1, 1);
    });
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
      const acts: [number, Action][] = [[3, 'camera'], [2, 'use'], [10, 'horn'], [12, 'radio'], [9, 'pause'], [8, 'restart'], [13, 'photo']];
      for (const [b, a] of acts) {
        if (gp.buttons[b]?.pressed && !this.pads[b]) this.onAction(a);
        this.pads[b] = !!gp.buttons[b]?.pressed;
      }
      if (Math.hypot(gp.axes[2], gp.axes[3]) > 0.15) {
        this.lookX = gp.axes[2];
        this.lookY = gp.axes[3];
      }
    }
    this.steer = st;
    this.back = back;
    this.brake = brake;
  }
}

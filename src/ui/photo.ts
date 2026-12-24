import * as THREE from 'three';
import { clamp } from '../core/math';
import type { View, Look } from '../render/pipeline';

const FILM: Record<string, { name: string; sat: number; tint: [number, number, number]; exp: number; grain: number }> = {
  live: { name: 'As it was', sat: 1, tint: [1, 1, 1], exp: 1, grain: 0 },
  print: { name: 'Old print', sat: 0.82, tint: [1.1, 1, 0.84], exp: 1.06, grain: 0.7 },
  cold: { name: 'Cold front', sat: 0.8, tint: [0.88, 0.99, 1.12], exp: 0.96, grain: 0.25 },
  mono: { name: 'Black and white', sat: 0, tint: [1, 1, 1], exp: 1.06, grain: 0.7 },
};
const REACH = 60;

export interface PhotoHost {
  cam: THREE.PerspectiveCamera;
  view: View;
  /** What the shot starts out looking at. */
  subject: () => THREE.Vector3;
  ground: (x: number, z: number) => number;
  clear: (a: THREE.Vector3, b: THREE.Vector3) => number;
  /** Draws a frame, in full detail for the finished picture. */
  shoot: (full: boolean) => void;
  leave: () => void;
  name: () => string;
}

/** Time stands still while you walk a camera around the scene. */
export class Photo {
  on = false;
  private keys = new Set<string>();
  private yaw = 0;
  private pitch = 0;
  private roll = 0;
  private pos = new THREE.Vector3();
  private home = new THREE.Vector3();
  private fov = 50;
  private film = 'live';
  private was = { pos: new THREE.Vector3(), q: new THREE.Quaternion(), fov: 60 };
  private fingers = new Map<number, { x: number; y: number }>();
  private moved = 0;
  private pads: boolean[] = [];

  constructor(private root: HTMLElement, private canvas: HTMLCanvasElement, private h: PhotoHost) {
    addEventListener('keydown', (e) => {
      if (!this.on) return;
      if (e.code === 'Escape' || e.code === 'KeyT') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat) this.close();
        return;
      }
      if (e.target instanceof HTMLSelectElement) return;
      e.stopImmediatePropagation();
      if (e.target instanceof HTMLInputElement && e.code.startsWith('Arrow')) return;
      if (e.code === 'KeyH' && !e.repeat) this.root.classList.toggle('bare');
      if (e.code === 'Enter' && !(e.target instanceof HTMLButtonElement)) this.save();
      if (e.code.startsWith('Arrow')) e.preventDefault();
      this.keys.add(e.code);
    }, true);
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); this.fingers.clear(); });
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.on) return;
      if (this.root.classList.contains('bare') && e.pointerType !== 'mouse') { this.root.classList.remove('bare'); return; }
      canvas.setPointerCapture(e.pointerId);
      this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.moved = 0;
    });
    canvas.addEventListener('pointermove', (e) => {
      const f = this.fingers.get(e.pointerId);
      if (!this.on || !f) return;
      const dx = e.clientX - f.x, dy = e.clientY - f.y;
      if (this.fingers.size === 1) {
        const k = (this.fov / 55) * 0.0032;
        this.yaw += dx * k;
        this.pitch = clamp(this.pitch + dy * k, -1.45, 1.45);
      } else {
        // Two fingers: spread to walk forward, slide to step sideways or up.
        const o = [...this.fingers].find(([id]) => id !== e.pointerId)![1];
        this.walk(-dx * 0.012, dy * 0.012, (Math.hypot(e.clientX - o.x, e.clientY - o.y) - Math.hypot(f.x - o.x, f.y - o.y)) * 0.03);
      }
      this.moved += Math.abs(dx) + Math.abs(dy);
      f.x = e.clientX;
      f.y = e.clientY;
    });
    const up = (e: PointerEvent) => {
      if (!this.fingers.delete(e.pointerId) || !this.on || this.moved > 6 || e.type !== 'pointerup') return;
      this.h.view.pFinal.u.uFocusAt.value.set(e.clientX / innerWidth, 1 - e.clientY / innerHeight);
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', (e) => {
      if (this.on) this.zoom(this.fov * Math.exp(clamp(e.deltaY, -120, 120) * 0.0012));
    }, { passive: true });
  }

  private zoom(v: number) {
    this.fov = clamp(v, 12, 90);
    const i = this.root.querySelector<HTMLInputElement>('#ph-zoom');
    if (i) i.value = String(102 - this.fov);
  }

  open() {
    if (this.on) return;
    this.on = true;
    this.keys.clear();
    this.fingers.clear();
    const c = this.h.cam;
    this.was.pos.copy(c.position);
    this.was.q.copy(c.quaternion);
    this.was.fov = c.fov;
    this.home.copy(this.h.subject());
    this.pos.copy(c.position);
    const d = c.getWorldDirection(new THREE.Vector3());
    // From the driver's seat the first picture is better taken from outside.
    if (this.pos.distanceTo(this.home) < 3) {
      this.pos.copy(this.home).addScaledVector(new THREE.Vector3(d.x, 0, d.z).normalize(), -8).add(new THREE.Vector3(2.5, 1.6, 0));
      d.copy(this.home).sub(this.pos);
    }
    this.yaw = Math.atan2(d.x, d.z);
    this.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
    this.roll = 0;
    this.film = 'live';
    const v = this.home.clone().project(c);
    this.h.view.pFinal.u.uFocusAt.value.set(Math.abs(v.x) < 0.95 && v.z < 1 ? v.x * 0.5 + 0.5 : 0.5, Math.abs(v.y) < 0.95 && v.z < 1 ? v.y * 0.5 + 0.5 : 0.4);
    const touch = matchMedia('(pointer: coarse)').matches;
    this.root.className = '';
    this.root.hidden = false;
    this.root.innerHTML = `<div class="tray"><div class="dials">
<label>Zoom<input id="ph-zoom" type="range" min="12" max="90" step="1"></label>
<label>Background blur<input id="ph-ap" type="range" min="0" max="1" step="0.02" value="0"></label>
<label>Tilt<input id="ph-roll" type="range" min="-0.5" max="0.5" step="0.01" value="0"></label>
<label>Film<select id="ph-film">${Object.entries(FILM).map(([k, f]) => `<option value="${k}">${f.name}</option>`).join('')}</select></label></div>
<div class="row"><button class="go" data-a="save">Save picture</button><button class="plain" data-a="bare">Hide controls</button><button class="plain" data-a="close">Back</button></div>
<p>${touch ? 'Drag to look around. Use two fingers to move. Tap something to focus on it.' : 'Drag to look around. W A S D moves, Q and E go down and up. Click something to focus on it. H brings the controls back.'}</p></div>`;
    const q = <T extends HTMLElement>(s: string) => this.root.querySelector<T>(s)!;
    this.zoom(c.fov);
    q<HTMLInputElement>('#ph-zoom').addEventListener('input', (e) => (this.fov = 102 - Number((e.target as HTMLInputElement).value)));
    q<HTMLInputElement>('#ph-ap').addEventListener('input', (e) => (this.h.view.pFinal.u.uAperture.value = Number((e.target as HTMLInputElement).value)));
    q<HTMLInputElement>('#ph-roll').addEventListener('input', (e) => { const v = Number((e.target as HTMLInputElement).value); this.roll = Math.abs(v) < 0.025 ? 0 : v; });
    q<HTMLSelectElement>('#ph-film').addEventListener('change', (e) => (this.film = (e.target as HTMLSelectElement).value));
    for (const b of this.root.querySelectorAll<HTMLElement>('[data-a]')) b.addEventListener('click', () => (b.dataset.a === 'save' ? this.save() : b.dataset.a === 'bare' ? this.root.classList.add('bare') : this.close()));
  }

  close() {
    if (!this.on) return;
    this.on = false;
    this.root.hidden = true;
    this.root.replaceChildren();
    this.h.view.pFinal.u.uAperture.value = 0;
    const c = this.h.cam;
    c.up.set(0, 1, 0);
    c.position.copy(this.was.pos);
    c.quaternion.copy(this.was.q);
    c.fov = this.was.fov;
    this.h.leave();
  }

  /** Metres to the right, up, and forward along the view. */
  private walk(right: number, up: number, fwd: number) {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), p = Math.cos(this.pitch);
    const to = this.pos.clone();
    to.x += s * p * fwd - c * right;
    to.z += c * p * fwd + s * right;
    to.y += Math.sin(this.pitch) * fwd + up;
    const d = to.clone().sub(this.home);
    if (d.length() > REACH) to.copy(this.home).add(d.setLength(REACH));
    to.y = Math.max(to.y, this.h.ground(to.x, to.z) + 0.22);
    // Walls stop the camera.
    if (to.distanceToSquared(this.pos) > 1e-8 && this.h.clear(this.pos, to) >= 1) this.pos.copy(to);
  }

  update(dt: number) {
    const k = (c: string) => (this.keys.has(c) ? 1 : 0);
    const v = (k('ShiftLeft') || k('ShiftRight') ? 14 : 5) * dt;
    let r = k('KeyD') + k('ArrowRight') - k('KeyA') - k('ArrowLeft'), u = k('KeyE') - k('KeyQ'), f = k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown');
    const gp = navigator.getGamepads?.().find((g) => g?.connected && g.mapping === 'standard');
    if (gp) {
      const ax = gp.axes.map((a) => (Math.abs(a) > 0.14 ? a : 0));
      r += ax[0];
      f -= ax[1];
      this.yaw -= ax[2] * dt * 1.6;
      this.pitch = clamp(this.pitch - ax[3] * dt * 1.2, -1.45, 1.45);
      u += gp.buttons[7].value - gp.buttons[6].value;
      if (gp.buttons[0].pressed && !this.pads[0]) this.save();
      this.pads[0] = gp.buttons[0].pressed;
      if (gp.buttons[1].pressed) return this.close();
    }
    if (r || u || f) this.walk(r * v, u * v, f * v);
    this.pose();
  }
  private pose() {
    const c = this.h.cam;
    c.position.copy(this.pos);
    c.up.set(0, 1, 0);
    c.lookAt(this.pos.x + Math.sin(this.yaw) * Math.cos(this.pitch), this.pos.y + Math.sin(this.pitch), this.pos.z + Math.cos(this.yaw) * Math.cos(this.pitch));
    c.rotateZ(this.roll);
    c.fov = this.fov;
  }

  look(l: Look): Look {
    const f = FILM[this.film];
    return { ...l, saturation: l.saturation * f.sat, exposure: l.exposure * f.exp, tint: l.tint.map((t, i) => (f.sat ? t * f.tint[i] : 1)) as [number, number, number], night: Math.max(l.night, f.grain) };
  }

  private save() {
    this.pose();
    this.h.shoot(true);
    this.canvas.toBlob((b) => {
      if (!b) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(b);
      a.download = `${this.h.name()}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 20000);
    }, 'image/png');
    this.h.shoot(false);
    this.root.classList.remove('flash');
    void this.root.offsetWidth;
    this.root.classList.add('flash');
  }
}

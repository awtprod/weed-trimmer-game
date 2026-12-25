import * as THREE from 'three';
import { clamp } from '../core/math';

/**
 * Where things are inside the truck, in its own space: metres, x towards the driver's side, y up, z towards the nose. Read off the model. The two in the cab hold on to
 * these and keep out of the rest of it; tools/cab.mjs goes through every pose and says if any part of an arm is on the wrong side of something.
 */
export const CAB = {
  /** Middle of each seat, and the hips of whoever sits in it. The cushion ends in the hollow of the knee, at `front`; the model has it deeper than these legs are long. */
  seat: { x: 0.537, y: 0.29, z: 0.165, front: 0.455, made: 0.565 },
  /** The driver's eyes. A little ahead of where they really are, or the roof would fill half the picture. */
  eye: new THREE.Vector3(0.537, 0.972, 0.335),
  /** The grab bar along the tray in front of the passenger: middle of its top edge. */
  bar: { y: 0.722, z: 0.669, from: -0.87, to: -0.31 },
  /**
   * The steering wheel leans well back, as in a bus: its middle, which way it faces, which way is up on it, and how far out the middle of the rim is. `made` is where the
   * model has it, with the rim cutting into the hood over the dials. It turns `turns` times as far as the front wheels and never past `most`, where both hands still
   * reach it from the seat, so they never have to let go.
   */
  helm: { at: new THREE.Vector3(0.538, 0.628, 0.589), made: new THREE.Vector3(0.538, 0.641, 0.61), face: new THREE.Vector3(0, 0.845, -0.5347), up: new THREE.Vector3(0, 0.5347, 0.845), r: 0.213, thick: 0.017, turns: 2.6, most: 1 },
  /** The laptop on its stand: middle of the keyboard, how far it is swung round to the driver, and how far the lid leans back. */
  laptop: { x: 0.0, y: 0.555, z: 0.45, turn: 0.35, lean: 0.42 },
};

/** How far forward the glass is, at a height and a distance from the middle. */
const glass = (x: number, y: number) => 1.145 - 0.145 * Math.abs(x) ** 2.6 - 0.55 * (y - 0.72);

/** Moves a point out of the roof, the windows, the doors, the dash and the console, `r` clear of each. */
export function keepIn(p: THREE.Vector3, r: number) {
  p.y = Math.min(p.y, 1.16 - r);
  const wall = p.y > 0.72 ? 1.02 - (p.y - 0.72) * 0.153 : p.y > 0.5 ? 0.95 : 0.87;
  p.x = clamp(p.x, r - wall, wall - r);
  p.z = Math.min(p.z, glass(p.x, p.y) - r * 1.15);
  // The dash, and in the middle the console with its round vents: up on to it or back from it, whichever is nearer.
  const mid = Math.abs(p.x) < 0.2 + r, front = (mid ? 0.62 : 0.65) - r, top = (mid ? 0.8 : 0.735) + r;
  if (p.z > front && p.y < top) {
    if (p.z - front < top - p.y) p.z = front;
    else p.y = top;
  }
  p.y = Math.max(p.y, (mid ? (p.z < 0.3 ? 0.38 : 0.3) : 0.38) + r);
  return p;
}

const _d = new THREE.Vector3();
/** How far a spot is from things that hands hold on to, negative inside them. */
export const SOLID = {
  /** The grab bar, thicker than it is wide and leaning forward, and the edge of the dash close behind it. */
  bar(p: THREE.Vector3) {
    const k = clamp(((p.z - 0.664) * 0.01 + (p.y - 0.689) * 0.021) / 5.41e-4, 0, 1), a = 0.7225 - p.z, b = p.y - 0.678;
    return Math.min(Math.hypot(p.z - 0.664 - 0.01 * k, p.y - 0.689 - 0.021 * k) - 0.0138, Math.hypot(Math.max(a, 0), Math.max(b, 0)) - 0.02 + Math.min(Math.max(a, b), 0));
  },
  /** The rim of the steering wheel. */
  helm(p: THREE.Vector3) {
    const w = CAB.helm, h = _d.copy(p).sub(w.at).dot(w.face);
    return Math.hypot(_d.addScaledVector(w.face, -h).length() - w.r, h) - w.thick;
  },
  /** The keys of the laptop. */
  keys: (p: THREE.Vector3) => p.y - 0.568,
};

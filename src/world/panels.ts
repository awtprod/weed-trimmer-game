import * as THREE from 'three';
import { hypot } from '../core/math';
import type { Part, Structure } from './parts';
import { Tex } from './textures';

/** Things the truck meets piece by piece, instead of as one solid block. */
export const BUILDINGS = new Set(['house', 'barn', 'shed', 'trailer', 'shop', 'gas', 'church', 'silo', 'elevator', 'tower']);
export type Stuff = 'brick' | 'wood' | 'metal' | 'glass';

/** One upright piece of a building, in the ground plane. */
export interface Panel {
  part: Part;
  owner: Structure;
  x: number; z: number; y0: number; y1: number;
  /** Half extents, or a radius in hx when hz is 0. */
  hx: number; hz: number; c: number; s: number;
  /** Closing speed (m/s) that breaks it, and what it weighs once it does. */
  hold: number;
  mass: number;
  stuff: Stuff;
  /** 0..1. Leaning on a wall wears it down until it gives. */
  stress: number;
  /** Carries whatever is above it. */
  bears: boolean;
}

const SPEC: Partial<Record<Tex, [hold: number, kgPerM2: number, stuff: Stuff]>> = {
  [Tex.Brick]: [4.2, 230, 'brick'],
  [Tex.Stucco]: [3.2, 130, 'brick'],
  [Tex.Concrete]: [6, 300, 'brick'],
  [Tex.Clapboard]: [2.4, 135, 'wood'],
  [Tex.BarnWood]: [2, 95, 'wood'],
  [Tex.Bark]: [3, 90, 'wood'],
  [Tex.Pole]: [3, 90, 'wood'],
  [Tex.Corrugated]: [1.7, 62, 'metal'],
  [Tex.Rust]: [1.6, 40, 'metal'],
  [Tex.GarageDoor]: [1.1, 24, 'metal'],
  [Tex.Window]: [0.6, 14, 'glass'],
  [Tex.Storefront]: [0.7, 22, 'glass'],
  [Tex.Door]: [0.9, 24, 'wood'],
};
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();

export function panelsOf(s: Structure): Panel[] {
  const out: Panel[] = [];
  for (const p of s.parts) {
    if (p.prim === 'prism' || p.prim === 'cone' || p.prim === 'ball') continue;
    _y.set(0, 1, 0).applyQuaternion(p.quat);
    if (_y.y < 0.985) continue;
    const y0 = p.pos.y - p.size.y / 2, y1 = p.pos.y + p.size.y / 2;
    // Floor slabs and steps are low enough to drive over; roofs and signs are out of reach.
    if (y1 < s.y + 0.72 || y0 > s.y + 2.6) continue;
    _x.set(1, 0, 0).applyQuaternion(p.quat);
    const l = hypot(_x.x, _x.z) || 1;
    const round = p.prim === 'cyl';
    const [hold, kg, stuff] = SPEC[p.tex] ?? [1.4, 40, 'metal' as Stuff];
    const wide = Math.max(p.size.x, p.size.z), thin = Math.min(p.size.x, p.size.z);
    const hard = (s.kind === 'tower' && p.size.y > 6) || s.kind === 'silo' || (s.kind === 'elevator' && p.tex === Tex.Concrete);
    out.push({
      part: p, owner: s, x: p.pos.x, z: p.pos.z, y0, y1,
      hx: p.size.x / 2, hz: round ? 0 : p.size.z / 2, c: _x.x / l, s: -_x.z / l,
      hold: hard ? 1e9 : hold, mass: Math.max(12, Math.min(3200, kg * Math.min(3, p.size.y) * wide * (thin > 0.5 ? 1.6 : 1))),
      stuff, stress: 0, bears: p.size.y > 1.9 && (wide > 1.4 || round) && stuff !== 'glass' && p.tex !== Tex.Door && p.tex !== Tex.GarageDoor,
    });
  }
  return out;
}

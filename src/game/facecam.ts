import * as THREE from 'three';
import { Person } from '../chars/person';
import type { View } from '../render/pipeline';
import { U } from '../storm/shared';

/** The stream's face camera: Weed in the passenger seat, lit by the sky and the dash. */
export class FaceCam {
  readonly scene = new THREE.Scene();
  readonly cam = new THREE.PerspectiveCamera(30, 16 / 9, 0.05, 60);
  readonly weed = new Person('weed');
  private key = new THREE.DirectionalLight('#fff', 2);
  private hemi = new THREE.HemisphereLight('#fff', '#444', 1);
  private dash = new THREE.PointLight('#59e0b0', 0.25, 3, 1.5);
  private sky: THREE.MeshBasicMaterial;
  private posts = new THREE.Group();
  private kick = 0;

  constructor() {
    const o = new THREE.Group();
    o.position.y = 5000;
    this.scene.add(o);
    this.sky = new THREE.MeshBasicMaterial({ side: THREE.BackSide });
    o.add(new THREE.Mesh(new THREE.SphereGeometry(40, 16, 10), this.sky));
    this.weed.sit();
    this.weed.root.position.set(0, 0, 0);
    o.add(this.weed.root);
    const dark = new THREE.MeshStandardMaterial({ color: '#2c302f', roughness: 0.9 });
    const box = (x: number, y: number, z: number, w: number, h: number, d: number, m: THREE.Material = dark, rz = 0) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      b.position.set(x, y, z);
      b.rotation.z = rz;
      o.add(b);
    };
    const seat = new THREE.MeshStandardMaterial({ color: '#4a4036', roughness: 1 });
    box(0, 0.5, -0.24, 0.58, 0.8, 0.16, seat);
    box(0, 0.98, -0.25, 0.3, 0.2, 0.12, seat);
    box(0.62, 0.35, -0.1, 0.06, 0.75, 1.6);
    box(-0.9, 0.55, -0.9, 0.09, 1.7, 0.09, dark, 0.12);
    box(0.62, 1.0, -0.72, 0.09, 1.2, 0.09, dark, -0.1);
    box(0, 1.34, -0.3, 3, 0.1, 2.2);
    box(-1.1, 0.3, -1.2, 1.4, 0.7, 0.1);
    // Things going past the window sell the speed.
    for (let i = 0; i < 7; i++) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.16, 7, 0.16), new THREE.MeshBasicMaterial({ color: '#1a1c1a' }));
      p.position.set(i * 9 - 30, 1, -14);
      this.posts.add(p);
    }
    const land = new THREE.Mesh(new THREE.PlaneGeometry(90, 12), new THREE.MeshBasicMaterial({ color: '#4a4526' }));
    land.position.set(0, -5.6, -18);
    this.posts.add(land);
    o.add(this.posts, this.key, this.key.target, this.hemi);
    this.dash.position.set(-0.3, 0.45, 0.6);
    o.add(this.dash);
    this.key.position.set(1.5, 2, 2);
    this.cam.position.set(-0.2, 5000.86, 1.12);
    this.cam.lookAt(0.02, 5000.8, 0);
  }

  update(dt: number, time: number, speed: number, level: number, panic: number, shake: number, night: number) {
    const w = this.weed;
    w.open = level;
    w.panic = panic;
    w.update(dt, time);
    this.kick += (level * 0.05 - this.kick) * Math.min(1, dt * 12);
    const j = (0.004 + shake * 0.02 + panic * 0.006) * 1;
    this.cam.position.set(-0.2 + Math.sin(time * 23) * j, 5000.86 + Math.sin(time * 29 + 1) * j, 1.12 - this.kick * 1.6);
    this.cam.rotation.z = Math.sin(time * 9) * j * 1.4;
    this.sky.color.copy(U.uHorizon.value).multiplyScalar(0.62).addScalar(U.uFlash.value * 0.7);
    this.key.color.copy(U.uSunCol.value);
    this.key.intensity = 2.3 * (1 - night * 0.86) + U.uFlash.value * 1.6;
    this.hemi.color.copy(U.uCloudLight.value).multiplyScalar(2.2);
    this.hemi.intensity = 1.5;
    this.dash.intensity = 0.12 + night * 0.7;
    this.posts.children.forEach((p, i) => {
      if (i > 6) return;
      p.position.x += speed * dt * 0.5;
      if (p.position.x > 32) p.position.x -= 63;
      if (p.position.x < -32) p.position.x += 63;
    });
  }
  render(v: View) {
    v.render(this.scene, null, this.cam);
  }
}

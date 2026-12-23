import * as THREE from 'three';
import { Person } from '../chars/person';
import { part } from '../core/assets';
import type { View } from '../render/pipeline';
import { U } from '../storm/shared';

/** The stream's face camera: Weed in the passenger seat, lit by the sky and the dash. */
export class FaceCam {
  readonly scene = new THREE.Scene();
  readonly cam = new THREE.PerspectiveCamera(42, 16 / 9, 0.05, 60);
  readonly weed = new Person('weed');
  private key = new THREE.DirectionalLight('#fff', 2);
  private hemi = new THREE.HemisphereLight('#fff', '#444', 1);
  private dash = new THREE.PointLight('#cfe8dc', 0.25, 0, 0.3);
  private sky: THREE.MeshBasicMaterial;
  private posts = new THREE.Group();
  private kick = 0;
  private aim = new THREE.Vector3();

  constructor() {
    const o = new THREE.Group();
    o.position.y = 5000;
    this.scene.add(o);
    this.sky = new THREE.MeshBasicMaterial({ side: THREE.BackSide });
    o.add(new THREE.Mesh(new THREE.SphereGeometry(40, 16, 10), this.sky));
    // The same cabin the truck has, so the seats, pillars and windows behind him are the real ones.
    const seat = new THREE.Vector3(-0.46, 0.29, 0.2);
    this.weed.root.position.copy(seat);
    this.weed.root.scale.setScalar(0.9);
    o.add(this.weed.root);
    const gear = part('hero', 'cabin')!;
    const shell = part('hero', 'hull')!;
    const std = (m: THREE.MeshStandardMaterial, color: string) => new THREE.MeshStandardMaterial({ map: m.map, roughnessMap: m.roughnessMap, roughness: 1, color });
    o.add(new THREE.Mesh(gear.geo, std(gear.mat, '#ffffff')), new THREE.Mesh(shell.geo, std(shell.mat, '#8d9692')));
    // Things going past the window sell the speed.
    for (let i = 0; i < 7; i++) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.16, 7, 0.16), new THREE.MeshBasicMaterial({ color: '#1a1c1a' }));
      p.position.set(i * 9 - 30, 1, -14);
      this.posts.add(p);
    }
    // Haze thickens toward the horizon, with a dark tree line on it.
    const cv = document.createElement('canvas');
    cv.width = 1024;
    cv.height = 128;
    const x = cv.getContext('2d')!;
    const gr = x.createLinearGradient(0, 0, 0, 128);
    gr.addColorStop(0, '#8d8c6c');
    gr.addColorStop(0.25, '#6f6d44');
    gr.addColorStop(1, '#3a3a20');
    x.fillStyle = gr;
    x.fillRect(0, 14, 1024, 114);
    for (let i = 0; i < 260; i++) {
      const w = 4 + Math.random() * 16;
      const q = Math.sin(i * 0.31) + Math.sin(i * 0.083);
      if (q < 0) continue;
      x.fillStyle = `rgba(52,58,38,${0.45 + Math.random() * 0.4})`;
      x.beginPath();
      x.ellipse(i * 4, 15, w, 2 + q * 5 * Math.random(), 0, 0, 7);
      x.fill();
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const land = new THREE.Mesh(new THREE.PlaneGeometry(90, 12), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
    land.position.set(0, -5.6, -18);
    this.posts.add(land);
    o.add(this.posts, this.key, this.key.target, this.hemi);
    this.dash.position.set(-0.3, 0.75, 0.75);
    o.add(this.dash);
    this.aim.set(-0.43, 5000.955, 0.2);
    this.key.position.set(0.7, 2.2, 3);
  }

  update(dt: number, time: number, speed: number, level: number, panic: number, shake: number, night: number) {
    const w = this.weed;
    w.open = level;
    w.panic = panic;
    w.update(dt, time);
    this.kick += (level * 0.05 - this.kick) * Math.min(1, dt * 12);
    const j = (0.004 + shake * 0.02 + panic * 0.006) * 1;
    this.cam.position.set(-0.27 + Math.sin(time * 23) * j, 5000.95 + Math.sin(time * 29 + 1) * j, 0.93 - this.kick * 1.4);
    this.cam.lookAt(this.aim);
    this.cam.rotateZ(Math.sin(time * 9) * j * 1.4);
    this.sky.color.copy(U.uHorizon.value).multiplyScalar(0.62).addScalar(U.uFlash.value * 0.7);
    this.key.color.copy(U.uSunCol.value);
    this.key.intensity = 1.55 * (1 - night * 0.8) + U.uFlash.value * 1.6;
    this.hemi.color.copy(U.uCloudLight.value).multiplyScalar(2.2);
    this.hemi.intensity = 1.5;
    this.dash.intensity = (0.1 + night * 0.7) * 1.7;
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

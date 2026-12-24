import * as THREE from 'three';
import { Person } from '../chars/person';
import { part } from '../core/assets';
import type { View } from '../render/pipeline';
import { U } from '../storm/shared';

const LED = ['#59ff7a', '#ffb23c', '#59ff7a', '#5cc8ff', '#ff4b3a', '#59ff7a'].map((c) => new THREE.Color(c));
/** The stream's face camera: Weed in the passenger seat, lit by the sky and the dash. */
export class FaceCam {
  readonly scene = new THREE.Scene();
  readonly cam = new THREE.PerspectiveCamera(42, 16 / 9, 0.05, 60);
  readonly weed = new Person('weed');
  private key = new THREE.DirectionalLight('#fff', 2);
  private hemi = new THREE.HemisphereLight('#fff', '#444', 1);
  private dash = new THREE.PointLight('#cfe8dc', 0.25, 0, 0.3);
  private sky: THREE.ShaderMaterial;
  private leds: THREE.MeshBasicMaterial[] = [];
  private radar!: THREE.CanvasTexture;
  private tree = new THREE.Group();
  private rim = new THREE.DirectionalLight('#fff', 1);
  private kick = 0;
  private aim = new THREE.Vector3();
  private shTick = 0;

  constructor() {
    const o = new THREE.Group();
    o.position.y = 5000;
    this.scene.add(o);
    // Out of the windows is the road behind, as the mirror camera sees it: out of focus, and through wet glass when it rains.
    this.sky = new THREE.ShaderMaterial({
      side: THREE.BackSide, uniforms: { uBack: { value: null }, uTan: { value: new THREE.Vector2(1, 0.5) }, uHor: U.uHorizon, uZen: U.uZenith, uRain: U.uRain, uTime: U.uTime, uFlash: U.uFlash, uFlip: { value: 1 }, uSlide: { value: 0 } },
      vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 vD; uniform sampler2D uBack; uniform vec2 uTan; uniform vec3 uHor; uniform vec3 uZen; uniform float uRain; uniform float uTime; uniform float uFlash; uniform float uFlip; uniform float uSlide;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main(){
  vec3 d = normalize(vD); vec2 q = vec2(atan(d.x, -d.z) * 0.85, d.y / length(d.xz)); vec2 g = q * vec2(26.0, 15.0); g.y += floor(h(vec2(floor(g.x), 1.0)) * 7.0) + uTime * 0.35 * (0.3 + h(vec2(floor(g.x), 2.0))); vec2 f = fract(g) - 0.5, c = vec2(h(floor(g)), h(floor(g) + 9.0)) * 0.6 - 0.3;
  float r = length((f - c) * vec2(1.0, 0.8)), on = step(h(floor(g) + 3.0), uRain * 0.6) * smoothstep(0.2, 0.05, r); q -= (f - c) * on * 0.35;
  vec2 u = q / uTan; u.x = (u.x + uSlide) * uFlip; u.x = abs(mod(u.x + 1.0, 4.0) - 2.0) - 1.0; vec3 s = vec3(0.0);
  for (int i = 0; i < 4; i++){ float a = float(i) * 1.5708 + 0.4, k = 0.024; vec2 v = clamp((u + vec2(cos(a), sin(a) * 1.6) * k) * 0.5 + 0.5, 0.01, 0.99); s += min(texture2D(uBack, v).rgb, vec3(3.0)); }
  s = mix(s * 0.25, mix(uHor, uZen, 0.45), smoothstep(0.75, 1.5, u.y)) * (1.0 + 0.35 * on) + uFlash * 0.4; gl_FragColor = vec4(s * 0.95, 1.0); }`,
    });
    o.add(new THREE.Mesh(new THREE.SphereGeometry(40, 20, 12), this.sky));
    // The same cabin the truck has, so the seats, pillars and windows behind him are the real ones.
    const seat = new THREE.Vector3(-0.46, 0.29, 0.2);
    this.weed.setDetail('face');
    this.weed.root.position.copy(seat);
    this.weed.root.scale.setScalar(0.9);
    o.add(this.weed.root);
    const trimBehind = (geo: THREE.BufferGeometry, maxZ = 1.05) => {
      const pos = geo.getAttribute('position'), idx = geo.index;
      if (!pos || !idx) return geo;
      const src = idx.array, out: number[] = [];
      for (let i = 0; i < src.length; i += 3) {
        const a = src[i], b = src[i + 1], c = src[i + 2];
        if (pos.getZ(a) > maxZ && pos.getZ(b) > maxZ && pos.getZ(c) > maxZ) continue;
        out.push(a, b, c);
      }
      geo.setIndex(out);
      return geo;
    };
    const gear = part('hero', 'cabin')!;
    const shell = part('hero', 'hull')!;
    const mat = (m: THREE.MeshStandardMaterial, color: string, k: number) => new THREE.MeshStandardMaterial({ map: m.map, normalMap: m.normalMap, color: new THREE.Color(color).multiplyScalar(k), roughness: 0.62, metalness: 0.05 });
    o.add(new THREE.Mesh(trimBehind(gear.geo), mat(gear.mat, '#ffffff', 1.9)), new THREE.Mesh(trimBehind(shell.geo), mat(shell.mat, '#8d9692', 1.3)));
    this.gear(o);
    o.add(this.key, this.key.target, this.hemi);
    this.dash.position.set(-0.3, 0.75, 0.75);
    o.add(this.dash);
    this.rim.position.set(-4, 1.4, 0.4);
    this.rim.target.position.set(-0.4, 0.8, 0);
    o.add(this.rim, this.rim.target);
    this.aim.set(-0.43, 5000.955, 0.2);
    // Enough of a shadow that the cap shades his eyes and his chin shades his neck.
    this.key.target.position.copy(this.aim).setY(this.aim.y - 5000);
    this.key.position.set(0.55, 2.55, 2.1).add(this.key.target.position);
    o.add(this.key, this.key.target);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(256, 256);
    this.key.shadow.radius = 3;
    this.key.shadow.bias = -0.0006;
    this.key.shadow.normalBias = 0.003;
    Object.assign(this.key.shadow.camera, { left: -0.55, right: 0.55, top: 0.45, bottom: -0.65, near: 1, far: 5 });
    this.weed.root.traverse((q) => { q.castShadow = q.receiveShadow = true; });
  }

  /** The chaser's clutter: a rack of radios behind the seats, a laptop with the radar on it, a cable run, and the pine tree off the mirror. */
  private gear(o: THREE.Group) {
    const box = (x: number, y: number, z: number, w: number, h: number, d: number, m: THREE.Material, rx = 0, ry = 0, p: THREE.Object3D = o) => { const q = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); q.position.set(x, y, z); q.rotation.set(rx, ry, 0); p.add(q); return q; };
    const std = (c: string, roughness = 0.6, metalness = 0) => new THREE.MeshStandardMaterial({ color: c, roughness, metalness });
    const black = std('#17191b', 0.5), grey = std('#4b5052', 0.45, 0.4), tan = std('#9b845c', 0.95), orange = std('#c4641f', 0.7), paper = std('#cfcab8', 0.95);
    const led = (x: number, y: number, z: number, c: string, s = 0.007) => { const m = new THREE.MeshBasicMaterial({ color: c }); this.leds.push(m); box(x, y, z, s, s, 0.004, m); };
    // Equipment rack between the back seats.
    box(0.28, 0.75, -1.0, 0.4, 0.34, 0.3, black);
    for (let i = 0; i < 2; i++) {
      box(0.28, 0.66 + i * 0.145, -0.845, 0.37, 0.125, 0.02, i % 2 ? grey : std('#2a2e31', 0.4, 0.3));
      for (let k = 0; k < 6; k++) led(0.14 + k * 0.028, 0.69 + i * 0.145, -0.832, ['#59ff7a', '#ffb23c', '#59ff7a', '#5cc8ff', '#ff4b3a', '#59ff7a'][(i * 5 + k * 3) % 6]);
      for (let k = 0; k < 2; k++) { const q = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.02, 14), black); q.rotation.x = Math.PI / 2; q.position.set(0.36 + k * 0.045, 0.65 + i * 0.145, -0.828); o.add(q); }
    }
    // The radar, on a laptop strapped on top of it.
    const cv = document.createElement('canvas');
    cv.width = 256; cv.height = 160;
    this.radar = new THREE.CanvasTexture(cv);
    this.radar.colorSpace = THREE.SRGBColorSpace;
    box(0.28, 0.93, -0.9, 0.34, 0.015, 0.22, grey);
    const scr = box(0.28, 1.045, -1.0, 0.34, 0.22, 0.012, black, -0.16);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.315, 0.197), new THREE.MeshBasicMaterial({ map: this.radar, color: '#d8e4ea' }));
    face.position.z = 0.0075;
    scr.add(face);
    // Hard cases, a rolled jacket, a coil of cable and a road atlas on the shelf behind.
    box(-0.52, 0.72, -1.25, 0.5, 0.34, 0.34, orange); box(-0.52, 0.9, -1.25, 0.52, 0.03, 0.36, black); box(-0.52, 0.72, -1.07, 0.07, 0.06, 0.03, grey);
    box(-0.09, 0.56, -1.3, 0.3, 0.3, 0.3, tan); box(-0.09, 0.56, -1.148, 0.06, 0.3, 0.004, paper); box(-0.09, 0.725, -1.28, 0.26, 0.02, 0.2, paper, 0, 0.3);
    for (let i = 0; i < 3; i++) { const q = new THREE.Mesh(new THREE.TorusGeometry(0.11 - i * 0.008, 0.011, 8, 26), i === 1 ? orange : black); q.position.set(0.0, 0.98 + i * 0.012, -1.1); q.rotation.set(0.25, 0.4 + i * 0.1, 0); o.add(q); }
    // Hanging off the mirror, close to the lens.
    const sh = new THREE.Shape([[0, 0.06], [0.022, 0.03], [0.012, 0.03], [0.03, 0], [0.017, 0], [0.038, -0.034], [0.006, -0.034], [0.006, -0.05], [-0.006, -0.05], [-0.006, -0.034], [-0.038, -0.034], [-0.017, 0], [-0.03, 0], [-0.012, 0.03], [-0.022, 0.03]].map(([a, b]) => new THREE.Vector2(a, b)));
    const card = new THREE.Mesh(new THREE.ShapeGeometry(sh), new THREE.MeshStandardMaterial({ color: '#1f7a3a', roughness: 0.9, side: THREE.DoubleSide }));
    card.position.y = -0.17;
    box(0, -0.055, 0, 0.0022, 0.11, 0.0022, paper, 0, 0, this.tree);
    this.tree.add(card);
    this.tree.position.set(-0.125, 1.235, 0.42);
    o.add(this.tree);
  }

  private paintRadar(time: number) {
    const cv = this.radar.image as HTMLCanvasElement, x = cv.getContext('2d')!, a = time * 1.6;
    x.fillStyle = '#06131a'; x.fillRect(0, 0, 256, 160);
    for (const [c, r, dx] of [['#1c7a35', 58, 0], ['#36b04a', 46, 4], ['#e3d13b', 34, 7], ['#e88a26', 24, 9], ['#d8322a', 14, 8]] as const) { x.fillStyle = c; x.beginPath(); for (let i = 0; i <= 28; i++) { const t = (i / 28) * 6.2832, q = r * (1 + 0.16 * Math.sin(t * 3 + r) + 0.1 * Math.sin(t * 7 + time * 0.2)); x.lineTo(136 + dx + Math.cos(t) * q * 1.35, 74 + Math.sin(t) * q * 0.85); } x.fill(); }
    // The hook, and the couplet everyone is shouting about.
    x.strokeStyle = '#d8322a'; x.lineWidth = 7; x.beginPath(); x.arc(112, 104, 13, -0.6, 3.6); x.stroke(); x.fillStyle = Math.sin(time * 9) > 0 ? '#ff5cf0' : '#7a2fd0'; x.beginPath(); x.arc(112, 104, 5, 0, 7); x.fill();
    x.strokeStyle = 'rgba(150,220,235,.35)'; x.lineWidth = 1; for (const r of [30, 60, 90]) { x.beginPath(); x.arc(128, 80, r, 0, 7); x.stroke(); }
    x.strokeStyle = 'rgba(160,255,200,.8)'; x.beginPath(); x.moveTo(128, 80); x.lineTo(128 + Math.cos(a) * 120, 80 + Math.sin(a) * 120); x.stroke();
    x.fillStyle = '#cfe9ee'; x.font = '700 13px sans-serif'; x.fillText('KMLH  0.5 deg', 6, 15); x.fillStyle = '#ff5a48'; x.fillText('TOR', 224, 15);
    this.radar.needsUpdate = true;
  }
  private inked = 0;

  /** `back`: what the mirror camera last saw, and how wide it sees. */
  through(back: THREE.Texture, cam: THREE.PerspectiveCamera, flip: boolean, env: THREE.Texture | null) {
    const u = this.sky.uniforms, t = Math.tan((cam.fov * Math.PI) / 360);
    u.uBack.value = back;
    u.uTan.value.set(t * cam.aspect, t);
    u.uFlip.value = flip ? 1 : -1;
    this.scene.environment = env;
    this.scene.environmentIntensity = 0.55;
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
    this.key.color.copy(U.uSunCol.value);
    this.key.intensity = 2.3 * (1 - night * 0.8) + U.uFlash.value * 1.6;
    this.hemi.color.copy(U.uCloudLight.value).multiplyScalar(2.2);
    this.hemi.intensity = 2.1;
    this.dash.intensity = (0.1 + night * 0.7) * 1.7;
    // Light from the side windows, broken up by poles and trees going by.
    const pass = 0.75 + 0.25 * Math.sin(time * speed * 0.55) * Math.sin(time * speed * 0.21 + 1);
    this.rim.color.copy(U.uHorizon.value);
    this.rim.intensity = (2.4 * (1 - night * 0.8)) * (speed > 2 ? pass : 1) + U.uFlash.value * 2;
    this.leds.forEach((m, i) => m.color.multiplyScalar(0).add(LED[i % 6]).multiplyScalar(Math.sin(time * (2 + (i % 5) * 1.7) + i * 2.1) > -0.45 ? 1.5 : 0.12));
    const swing = 0.12 * Math.sin(time * 5.1) + 0.05 * Math.sin(time * 8.3 + 1) + panic * 0.16 * Math.sin(time * 7);
    this.tree.rotation.set(0.1 * Math.sin(time * 4.3), 0.6 * Math.sin(time * 1.3), swing * (0.35 + Math.min(1, speed / 22)));
    if (time - this.inked > 0.12 || time < this.inked) { this.inked = time; this.paintRadar(time); }
  }
  render(v: View, r: THREE.WebGLRenderer, shadow: boolean) {
    this.key.castShadow = shadow;
    r.shadowMap.needsUpdate = shadow && (++this.shTick % 2 === 1);
    v.render(this.scene, null, this.cam);
  }
}

import * as THREE from 'three';
import { Lighting, MoodId } from './storm/moods';
import { View } from './render/pipeline';
import { buildNoise3, U } from './storm/shared';
import { World } from './world/world';

const q = new URLSearchParams(location.search);
const n = (k: string, d: number) => Number(q.get(k) ?? d);
const T0 = performance.now();
const canvas = document.getElementById('c') as HTMLCanvasElement;
const r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
r.setSize(innerWidth, innerHeight, false);
r.setClearColor(0x000000, 0);
r.shadowMap.enabled = true;
r.shadowMap.type = THREE.PCFShadowMap;
buildNoise3();
const w = new World(r, n('grass', 1));
const light = new Lighting(w.scene, q.has('nosh') ? 0 : 2048);
if (q.has('hide')) for (const i of q.get('hide')!.split(',')) w.scene.children[Number(i)].visible = false;
const v = new View(r, { samples: n('ms', 4), skySteps: n('sky', 20), funnelSteps: n('fs', 48), atmosScale: 0.5, bloomLevels: 5 });
v.resize(innerWidth, innerHeight);
const cam = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.25, 9000);
const dir = new THREE.Vector3();
let t = 0;
/** One load, many shots: called by tools/shot.mjs with a query string. */
(window as unknown as { shot: (s: string) => Promise<string> }).shot = async (str) => {
  const p = new URLSearchParams(str);
  const g = (k: string, d: number) => Number(p.get(k) ?? d);
  light.set((p.get('mood') ?? 'supercell') as MoodId);
  const x = g('x', 0), z = g('z', 0), yaw = g('yaw', 0);
  cam.fov = g('fov', 60);
  cam.updateProjectionMatrix();
  cam.position.set(x, w.land.ground(x, z) + g('h', 3), z);
  dir.set(Math.sin(yaw), g('pitch', 0), Math.cos(yaw)).normalize();
  cam.lookAt(cam.position.clone().add(dir));
  const td = g('td', 500);
  const tx = x + Math.sin(yaw + g('ta', 0)) * td, tz = z + Math.cos(yaw + g('ta', 0)) * td;
  U.uTPos.value.set(tx, w.land.terrain(tx, tz), tz);
  U.uTR.value.set(g('r0', 28), g('r1', 95), 620, g('tv', 1));
  U.uTTop.value.set(g('tx', 90), g('tz', 120));
  U.uTShape.value.set(g('rope', 18), 1, g('dr', 75), g('dh', 90));
  U.uTRot.value.w = g('sub', 0);
  U.uFlash.value = g('flash', 0);
  U.uFlashDir.value.copy(dir).setY(0.3);
  const step = () => {
    const dt = 1 / 60;
    t += dt;
    U.uTime.value = t;
    U.uTRot.value.x += dt * 1.8;
    light.update(cam.position.clone().addScaledVector(dir, 40));
    w.update(dt, cam.position, dir, 2600);
  };
  for (let i = 0; i < g('sim', 5); i++) step();
  const px = new Uint8Array(4);
  let ms = 0;
  for (let i = 0; i < 6; i++) {
    const a = performance.now();
    step();
    v.render(w.scene, null, cam);
    v.present(light.mood.look, null);
    r.getContext().readPixels(0, 0, 1, 1, 6408, 5121, px);
    if (i > 1) ms += performance.now() - a;
    if (i < 5) await new Promise(requestAnimationFrame);
  }
  return `${(ms / 4).toFixed(1)}ms calls=${r.info.render.calls}`;
};
document.title = `ready ${(performance.now() - T0).toFixed(0)}ms`;
import { Hero, PAINTS } from './vehicle/hero';
import { BASE_SPEC, Truck } from './vehicle/physics';
void BASE_SPEC;
const truck = new Truck(w);
const hero = new Hero(truck, w.scene);
(window as unknown as { truckShot: (s: string) => Promise<string> }).truckShot = async (str) => {
  const p = new URLSearchParams(str);
  const g = (k: string, d: number) => Number(p.get(k) ?? d);
  const o = (window as unknown as { shot: (s: string) => Promise<string> }).shot;
  truck.reset(g('px', 700), g('pz', 60), g('hd', 1.57));
  hero.setPaint(PAINTS[g('paint', 0)]);
  hero.pad.visible = g('pad', 0) > 0;
  hero.weed.gesture = (p.get('ges') ?? 'point') as never;
  hero.weed.open = g('open', 1);
  hero.weed.panic = 1;
  const pre = new THREE.PMREMGenerator(r);
  if (!w.scene.environment) {
    const s = new THREE.Scene();
    s.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.MeshBasicMaterial({ side: THREE.BackSide, color: '#8a9a94' })));
    w.scene.environment = pre.fromScene(s).texture;
    w.scene.environmentIntensity = 0.35;
  }
  for (let i = 0; i < 90; i++) {
    truck.step(1 / 90, { throttle: g('thr', 0), steer: g('st', 0), brake: 0, boost: false, anchor: false });
    hero.update(1 / 90, i / 90, light.mood.look.night, true, false);
    hero.weed.update(1 / 90, i / 90);
    hero.driver.update(1 / 90, i / 90);
  }
  if (g('dent', 0)) {
    hero.root.updateMatrixWorld(true);
    hero.dent(truck.p.x - 2.7, 0, truck.p.z + 0.5, 1, 0, 1);
    hero.dent(truck.p.x, 0, truck.p.z + 1.2, 0, -1, 1);
  }
  hero.drawRadar(1, { x: 300, z: -200 }, 1);
  const a = g('ca', 2.5), d = g('cd', 6.5);
  const cx = truck.p.x + Math.sin(a) * d + g('ox', 0), cz = truck.p.z + Math.cos(a) * d + g('oz', 0);
  const e = `x=${cx}&z=${cz}&yaw=${a + Math.PI}`;
  return `${await o(`${e}&h=${g('ch', 1.6)}&pitch=${g('cp', -0.08)}&fov=${g('cf', 45)}&td=700&ta=${g('ta', 0)}&mood=${p.get('mood') ?? 'supercell'}`)} y=${truck.p.y.toFixed(2)} v=${truck.long.toFixed(1)}`;
};

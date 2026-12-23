// What crashes do to the truck. Rams things tail first, prints what each hit costs, and takes close-ups of the bodywork as it gets worse.
// node tools/wreck.mjs [prefix]   env Q=high
import { chromium } from 'playwright-core';
const pre = process.argv[2] ?? 'wreck';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
p.on('console', (m) => { if (m.type() === 'error') console.log('[error]', (m.text().match(/ERROR:.*/g)?.join(' | ') ?? m.text()).slice(0, 900)); });
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'high' })));
await p.goto('http://127.0.0.1:5199/?manual');
await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
await p.evaluate(() => {
  const g = bu.game, i = bu.input; bu.world.scene.updateMatrixWorld(true);
  bu.menu.h.play(bu.missions.find((m) => m.kind === 'free')); i.poll = () => {}; i.update = () => {}; i.back = i.brake = i.steer = 0; i.boost = i.hand = false; g.freeT = 1e9; g.openT = 9; bu.scale = 1;
  const tick = (n) => { for (let k = 0; k < n; k++) { g.update(1 / 60); bu.world.debris.update(1 / 60); } };
  // Same truck throughout, so the marks add up.
  window.ram = (kind, n, v, nose, side) => {
    const t = g.truck, hp = t.health; g.traffic.clear(); g.crowd.clear();
    const s = bu.world.structures.filter((q) => q.kind === kind && q.alive > 3)[n], c = s.colliders[0] ?? { hz: 5, s: 0, c: 1 };
    const fx = c.s, fz = c.c, d = (c.hz || c.hx) + 8, h = Math.atan2(fx, fz) + (nose ? Math.PI : 0) + (side ?? 0);
    t.reset(s.x + fx * d, s.z + fz * d, h); t.health = hp; g.phase = 'play'; g.camYaw = h; g.camPos.copy(t.p); g.camY = t.p.y + 2.35;
    const f = nose ? 1 : -1; t.v.set(-fx * v, 0, -fz * v); i[nose ? 'brake' : 'back'] = 1; tick(50); i.back = i.brake = 0; tick(20);
    return `${kind} at ${(v * 2.237).toFixed(0)} mph: ${hp.toFixed(0)} -> ${t.health.toFixed(0)}`;
  };
  window.car = (v) => {
    const t = g.truck, hp = t.health; t.reset(0, 60, 0); t.health = hp; g.phase = 'play'; g.traffic.clear();
    let o = Infinity; const was = g.damage; t.v.set(0, 0, -v);
    g.hit(v * 0.42, t.p.x, t.p.y, t.p.z - 3, 0, 0, 'car', false); tick(20);
    return `car at ${(v * 2.237).toFixed(0)} mph: ${hp.toFixed(0)} -> ${t.health.toFixed(0)}`;
  };
  window.look = (eye, at) => {
    const t = g.truck, hp = t.health; t.reset(-60, 1300, 0); t.health = hp; tick(30); i.back = 0; g.hero.root.updateMatrixWorld(true);
    const V = (a) => new bu.THREE.Vector3(...a).applyMatrix4(g.hero.root.matrixWorld);
    document.getElementById('hud').style.visibility = 'hidden';
    g.cam.position.copy(V(eye)); g.cam.up.set(0, 1, 0); g.cam.lookAt(V(at)); g.cam.fov = 38; g.trauma = 0; g.speedBlur = 0; for (let k = 0; k < 6; k++) bu.draw(1 / 60);
    document.getElementById('hud').style.visibility = '';
  };
});
const steps = [['ram', 'shop', 6, 11], ['ram', 'house', 3, 20], ['ram', 'shop', 9, 20, true], ['ram', 'barn', 1, 26, false, 0.5]];
let n = 0;
for (const [f, ...a] of [null, ...steps].map((q) => q ?? ['none'])) {
  if (f !== 'none') console.log(await p.evaluate(([f, a]) => window[f](...a), [f, a]));
  for (const [k, eye, at] of [['r', [-4.4, 1.9, -5.8], [0, 0.1, -0.3]], ['f', [4.6, 1.5, 5.6], [0, 0.1, 0.2]]]) {
    await p.evaluate(([e, t]) => look(e, t), [eye, at]);
    await p.evaluate(() => (document.getElementById("hud").style.visibility = "hidden")); await p.screenshot({ path: `tools/shots/${pre}-${n}${k}.png` });
  }
  n++;
}
// Backing into real traffic at speed, as the player sees it: the moment, a second later, and the road from behind.
for (const [i, v] of [[0, 12], [1, 22]]) {
  const say = await p.evaluate(([v]) => {
    const g = bu.game, t = g.truck, i = bu.input; g.hero.wreck.repair(); bu.menu.h.play(bu.missions.find((m) => m.kind === 'free')); g.openT = 9; i.back = i.brake = 0;
    document.getElementById('hud').style.visibility = ''; for (let k = 0; k < 40; k++) g.update(1 / 60);
    const R = bu.world.land.roads, V = bu.THREE.Vector3; g.traffic.clear(); t.v.copy(t.forward(new V())).multiplyScalar(-v); i.back = 1; for (let k = 0; k < 40; k++) { t.v.setLength(v); g.update(1 / 60); }
    // Right across the back of the truck, wherever the steering has taken it.
    g.traffic.clear(); const f = t.forward(new V()), n = R.nearest(t.p.x, t.p.z, 40), a = R.at(n.road, n.s), way = f.x * a.tx + f.z * a.tz > 0 ? -1 : 1, x = t.p.x - f.x * 13, z = t.p.z - f.z * 13;
    const c = g.traffic.place(n.road, n.s + way * 13, 1, 'parked', 0, ['sedan', 'suv', 'pickup'], 0); c.p.x = x + f.z * 0.35; c.p.z = z - f.x * 0.35;
    let k = 0; const hp = t.health; while (t.health === hp && k++ < 240) g.update(1 / 60); const at = t.health;
    for (let q = 0; q < 8; q++) g.update(1 / 60); window.after = (n) => { for (let q = 0; q < n; q++) { g.update(1 / 60); bu.world.debris.update(1 / 60); } for (let q = 0; q < 5; q++) bu.draw(1 / 60); }; after(1);
    return `car at ${(v * 2.237).toFixed(0)} mph: ${hp.toFixed(0)} -> ${at.toFixed(0)} after ${k} frames, loose pieces ${g.hero.wreck.scraps.length}`;
  }, [v]);
  console.log(say);
  await p.screenshot({ path: `tools/shots/${pre}-car${i}a.png` });
  await p.evaluate(() => { bu.input.back = 0; after(45); });
  await p.screenshot({ path: `tools/shots/${pre}-car${i}b.png` });
}
await b.close();

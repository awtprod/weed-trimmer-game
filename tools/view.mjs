// Points a free camera at the storm, a road or flying debris, several views per run, on one sheet.
// node tools/view.mjs <sheet> <view> [view…]   view = mission:shape:gap:yaw:pitch:fov[:height[:side[:road,s]]]
// yaw is degrees away from the tornado (positive = right), gap is metres from the camera to its edge. SIZE=960x540, Q=high|medium|low.
// A mission may be written mission@form@mood@place, as in shot@mothership@golden@caprock, to choose the kind of parent storm, the light and the location.
// A shape may be written cone+twin for a second funnel beside it, or cone+twin0.5 for one that is half way down. Any of its sizes may be set: cone~r1=90~tip=0.3.
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
const [name = 'view', ...views] = process.argv.slice(2);
const [width, height] = (process.env.SIZE ?? '1280x720').split('x').map(Number);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width, height } });
let n = 0;
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !m.text().includes('ReadPixels') && n++ < 6) console.log(`[${m.type()}]`, (m.text().match(/ERROR:.*/g)?.slice(0, 6).join(' | ') ?? m.text()).slice(0, 1200)); });
await p.addInitScript((q) => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: q })), process.env.Q || 'high');
await p.goto((process.env.URL || 'http://127.0.0.1:5199/') + '?manual'); await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
await p.addStyleTag({ content: '#boot, #menu, #hud { display: none !important }' }); // they come and go in their own time
await p.evaluate(() => Object.defineProperty(document.getElementById('hud'), 'hidden', { get: () => true, set() {} })); // the mirror and the driver's picture are drawn wherever the panels are not hidden
const files = [];
for (const [i, v] of views.entries()) {
  const [[mission, form = 'classic', mood = '', place = ''], shape, gap, yaw, pitch, fov, up = 2.2, side = 0, at = ''] = v.split(':').map((q, i) => (i ? q : q.split('@')));
  const ms = await p.evaluate(({ mission, form, mood, place, shape, gap, yaw, pitch, fov, up, side, at, steps }) => {
    const g = bu.game, V = bu.THREE.Vector3, D = Math.PI / 180;
    const t0 = performance.now(), had = bu.world.place.id; g.want = { place: place || 'mulch' };
    bu.menu.h.play(bu.missions.find((x) => x.id === mission)); const made = had === bu.world.place.id ? 0 : performance.now() - t0, L = bu.world.land; g.openT = 9; bu.scale = 1;
    bu.input.poll = () => Object.assign(bu.input, { back: 0, steer: 0, brake: 1, boost: false });
    g.tornado.live(null); g.tornado.chase = null; g.tornado.wander = false; g.tornado.want = g.tornado.strength = 1; g.wx.boltEvery = 0; g.tornado.split = () => {}; g.tornado.flicker = 1e9; g.wx.strike = () => {};
    g.tornado.become(form, true, true); if (mood) bu.light.set(mood); bu.light.form = { rain: g.tornado.form.rain, wet: g.tornado.form.wet, anvil: g.tornado.form.anvil }; const [what, ...set] = shape.split('~'), [sh, tw = ''] = what.split('+twin'), two = what.includes('+twin') ? +(tw || 1) : 0; g.tornado.morph(sh); for (const q of set) g.tornado.target[q.split('=')[0]] = +q.split('=')[1]; if (two) Object.assign(g.tornado.twin, { t: 1e6, a: -0.9, r: Math.min(17, Math.max(8, g.tornado.target.r0 * 0.4)) }); for (const k of ['r0', 'r1', 'h', 'tip', 'rope', 'debris', 'dh', 'power', 'ground', 'sub', 'spin']) g.tornado.shape[k] = g.tornado.target[k];
    let f = g.truck.forward(new V()), o = g.truck.p.clone();
    if (at) { const [id, s] = at.split(','), r = L.roads.get(id), q = L.roads.at(r, +s); o.set(q.x, q.y, q.z); f = new V(q.tx, 0, q.tz).normalize(); g.truck.p.set(q.x - q.tx * 30, q.y + 1.2, q.z - q.tz * 30); }
    const d = gap + g.tornado.core, tick = () => { g.tornado.x = o.x + f.x * d; g.tornado.z = o.z + f.z * d; g.tornado.aim = { x: g.tornado.x, z: g.tornado.z, v: 0 }; g.tornado.speed = 0; if (two) { g.tornado.twin.k = two; g.tornado.twin.a = -0.9; } if (g.phase !== "play") return; g.truck.health = 100; g.update(1 / 60); bu.U.uTime.value += 1 / 60; bu.world.debris.update(1 / 60); };
    for (let k = 0; k < 420; k++) tick(); g.tornado.flicker = 2.4; bu.U.uGlow.value.w = 0; bu.U.uFlash.value = 0;
    if (steps) { const [a, b] = steps.split(',').map(Number); Object.assign(bu.view.opts, { skySteps: a, funnelSteps: b }); } const cam = () => { const e = new V(o.x - f.z * side, 0, o.z + f.x * side); e.y = L.ground(e.x, e.z) + up; const a = Math.atan2(f.x, f.z) - yaw * D; g.cam.position.copy(e); g.cam.up.set(0, 1, 0); g.cam.fov = fov; g.cam.lookAt(e.x + Math.sin(a) * Math.cos(pitch * D), e.y + Math.sin(pitch * D), e.z + Math.cos(a) * Math.cos(pitch * D)); g.trauma = 0; bu.world.grass.update(e, g.cam.getWorldDirection(new V())); bu.world.verge.update(e); bu.world.forest.update(e, 2600); bu.light.update(e); bu.U.uFlash.value = 0; };
    g.cine = false; if (g.phase === 'play') g.phase = 'paused';
    const px = new Uint8Array(4), rd = () => bu.r.getContext().readPixels(0, 0, 1, 1, 6408, 5121, px);
    for (let k = 0; k < 16; k++) { bu.U.uTime.value += 1 / 60; cam(); bu.draw(1 / 60); } rd();
    const t = performance.now(); for (let k = 0; k < 6; k++) { cam(); bu.draw(1 / 60); } rd(); const t6 = (performance.now() - t) / 6, v = bu.view, best = []; for (let q = 0; q < 6; q++) { const a = performance.now(); for (let k = 0; k < 6; k++) v.pAtmos.draw(bu.r, v.atmos); bu.r.setRenderTarget(null); rd(); best.push((performance.now() - a) / 6); } return [t6, made, bu.world.partCount, bu.world.structures.length, Math.min(...best)];
  }, { mission, form, mood, place, shape, gap: +gap, yaw: +yaw, pitch: +pitch, fov: +fov, up: +up, side: +side, at, steps: process.env.LIMIT });
  files.push(`tools/shots/${name}-${i}.png`); await p.screenshot({ path: files.at(-1) }); console.log(v, ms[0].toFixed(1), 'ms, storm', ms[4].toFixed(1), 'ms', ms[1] ? `built in ${ms[1].toFixed(0)} ms` : '', ms[2], 'parts', ms[3], 'things');
}
await b.close();
const c = files.length < 2 ? 1 : 2, W = Math.min(960, width);
if (files.length > 1) execFileSync('ffmpeg', ['-v', 'error', '-y', ...files.flatMap((f) => ['-i', f]), '-filter_complex', `${files.map((_, i) => `[${i}]scale=${W}:-2[a${i}]`).join(';')};${files.map((_, i) => `[a${i}]`).join('')}xstack=inputs=${files.length}:fill=black:layout=${files.map((_, i) => `${i % c ? 'w0' : '0'}_${Array.from({ length: Math.floor(i / c) }, () => 'h0').join('+') || 0}`).join('|')}`, '-frames:v', '1', `tools/shots/${name}.jpg`]);

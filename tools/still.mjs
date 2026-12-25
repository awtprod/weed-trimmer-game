// What moves and what stands still beside the tornado. Films a fixed view for a few seconds with the storm close by, and paints every spot by how much it changed:
// grey is dead still, orange to white moves. Rain, leaves and whatever else flies is left out of that map, because it passes in front of everything; dust running over the ground is in it.
// node tools/still.mjs <name> <view> [view…]   view = place/kind[/which]@gap[,bearing[,back[,up[,turn]]]]
// kind is what to look at: house barn shop church gas pole fence sign billboard windmill silo trailer tree tractor pond … or road:<id>:<metres>, or town:x:z.
// gap is metres from what is looked at to the edge of the core, bearing where the storm stands behind it (degrees, 0 straight behind, positive to the right),
// back how far off the camera is, up how high, turn how many degrees the camera is turned round it. SIZE=960x540 Q=high from outside; --secs=3 --shape=stovepipe, --js='…' to change anything first,
// --film writes an mp4 too, --keep leaves people and cars in. One view a run takes about half a minute; up to four runs can go at once.
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
const flags = process.argv.slice(2).filter((a) => a.startsWith('--')), [name = 'still', ...views] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const [width, height] = (process.env.SIZE || '960x540').split('x').map(Number), secs = +(flags.find((f) => f.startsWith('--secs='))?.slice(7) ?? 3), shape = flags.find((f) => f.startsWith('--shape='))?.slice(8) ?? 'stovepipe', js = flags.find((f) => f.startsWith('--js='))?.slice(5);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width, height } });
let n = 0;
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !m.text().includes('ReadPixels') && n++ < 6) console.log(`[${m.type()}]`, (m.text().match(/ERROR:.*/g)?.join(' | ') ?? m.text()).slice(0, 1200)); });
await p.addInitScript((q) => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: q })), process.env.Q || 'high');
await p.goto((process.env.URL || 'http://127.0.0.1:5199/') + '?manual'); await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
const sheet = [];
for (const [i, v] of views.entries()) {
  const [what, how = '80'] = v.split('@'), [place, kind, which = '0'] = what.split('/'), [gap, bearing = 20, back = 0, up = 2.2, turn = 0] = how.split(',').map(Number);
  const said = await p.evaluate(({ place, kind, which, gap, bearing, back, up, turn, shape, keep, js }) => {
    const g = bu.game, V = bu.THREE.Vector3, D = Math.PI / 180; g.want = { place }; g.vary = false; bu.menu.h.play(bu.missions.find((x) => x.id === 'backup')); bu.scale = 1; g.openT = 9;
    document.getElementById('hud').hidden = true; document.getElementById('menu').style.display = 'none';
    const w = bu.world, L = w.land, t = g.tornado; bu.input.poll = () => Object.assign(bu.input, { back: 0, steer: 0, brake: 1, boost: false });
    g.wx.boltEvery = 0; g.wx.strike = () => {}; g.wx.rainAmount = g.wx.hailAmount = 0; t.live(null); t.chase = null; t.wander = false; t.want = t.strength = 1; t.split = () => {}; t.flicker = 1e9; g.surprises.update = () => {}; g.skies.update = () => {};
    // The thing looked at, and the road beside it, from which it is seen.
    let o, r = 6;
    if (kind.startsWith('road:')) { const [, id, s] = kind.split(':'), q = L.roads.at(L.roads.get(id), +s); o = { x: q.x, y: q.y, z: q.z }; }
    else if (kind.startsWith('town:')) { const [, x, z] = kind.split(':').map(Number); o = { x, z, y: L.ground(x, z) }; }
    else { const l = (kind === 'tree' ? w.forest.trees.filter((q) => q.kind < 3) : kind === 'pond' ? L.ponds : kind === 'tractor' ? w.tractors.map((q) => ({ ...q, y: L.ground(q.x, q.z), r: 4 })) : w.structures.filter((q) => q.kind === kind)).filter((q) => { const n = L.roads.nearest(q.x, q.z, 70); return n && Math.max(Math.abs(q.x), Math.abs(q.z)) < 2500; }); if (!l.length) return `no ${kind} here, only ${[...new Set(w.structures.map((q) => q.kind))].join(' ')}`; o = l[Math.min(l.length - 1, Math.floor(which * (which < 1 ? l.length : 1)))]; r = o.r ?? 5; }
    const near = L.roads.nearest(o.x, o.z, 90), a = (near ? Math.atan2(L.roads.at(near.road, near.s).x - o.x, L.roads.at(near.road, near.s).z - o.z) : 0) + turn * D, d = back || r * 1.7 + 12;
    const e = new V(o.x + Math.sin(a) * d, 0, o.z + Math.cos(a) * d); e.y = L.ground(e.x, e.z) + up; const look = new V(o.x, o.y + Math.min(6, r * 0.45), o.z);
    // The truck waits beside the camera, out of the picture. People and cars gather round it.
    if (near) { const q = L.roads.at(near.road, near.s); g.road = near.road; g.s = near.s; g.truck.reset(e.x + Math.sin(a) * 9, e.z + Math.cos(a) * 9, Math.atan2(q.tx, q.tz)); }
    t.morph(shape); for (const k of Object.keys(t.shape)) if (typeof t.shape[k] === 'number') t.shape[k] = t.target[k];
    const f = a + Math.PI - bearing * D; window.at = { x: o.x + Math.sin(f) * (gap + t.core), z: o.z + Math.cos(f) * (gap + t.core) };
    const wz = bu.wx.scene.children;
    window.hush = (on) => { for (const m of wz) { m.userData.v ??= m.layers.mask; m.layers.mask = on ? 0 : m.userData.v; } };
    window.step = () => { t.x = at.x; t.z = at.z; t.aim = { x: at.x, z: at.z, v: 0 }; t.speed = 0; g.truck.health = 100; g.phase = 'play'; g.caughtT = 0; g.update(1 / 60); bu.U.uTime.value += 1 / 60; if (!keep) { g.crowd.group.visible = g.traffic.group.visible = false; } g.hero.root.visible = false; g.cam.position.copy(e); g.cam.up.set(0, 1, 0); g.cam.fov = 58; g.cam.lookAt(look); g.trauma = 0; bu.U.uFlash.value = 0; };
    window.shot = () => { const s = bu.r.domElement, c = (window.cv ??= document.createElement('canvas')); c.width = 640; c.height = Math.round((640 * s.height) / s.width); const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(s, 0, 0, c.width, c.height); return x.getImageData(0, 0, c.width, c.height); };
    if (js) new Function(js)();
    step(); for (let k = 0; k < 50; k++) { step(); bu.draw(1 / 60); }
    return `${kind} at ${o.x.toFixed(0)},${o.z.toFixed(0)}, wind there ${(() => { const q = new V(); const dx = o.x - at.x, dz = o.z - at.z, R = Math.hypot(dx, dz), rc = bu.U.uTR.value.x * 1.4 + 12; return (R < rc ? R / rc : (rc / R) ** 0.67) * bu.U.uTV.value.y; })().toFixed(0)} m/s`;
  }, { place, kind, which: +which, gap, bearing, back, up, turn, shape, keep: flags.includes('--keep'), js });
  console.log(v, said); if (said.startsWith('no ')) continue;
  const N = Math.round(secs * 15), dir = mkdtempSync('/tmp/still-');
  // Two seconds with the air left clear for the map; the film has everything in it.
  const res = await p.evaluate(({ N, film }) => {
    const film2 = []; let was = null, sum = null, first = null, w, h;
    for (let i = 0; i < N; i++) {
      hush(true); for (let q = 0; q < 4; q++) { step(); if (q === 3 && film) { hush(false); bu.draw(1 / 60); film2.push(bu.r.domElement.toDataURL('image/jpeg', 0.85)); hush(true); } else bu.draw(1 / 60); }
      if (film) bu.draw(0);
      const im = shot(); w = im.width; h = im.height; const L = new Float32Array(w * h); for (let k = 0; k < L.length; k++) L[k] = im.data[k * 4] * 0.3 + im.data[k * 4 + 1] * 0.6 + im.data[k * 4 + 2] * 0.1;
      if (!sum) { sum = new Float32Array(w * h); first = im; } else for (let k = 0; k < L.length; k++) sum[k] += Math.abs(L[k] - was[k]); was = L;
    }
    hush(false); bu.draw(1 / 60);
    const c = document.createElement('canvas'); c.width = w * 2; c.height = h; const x = c.getContext('2d'); x.drawImage(bu.r.domElement, 0, 0, w, h);
    const im = x.createImageData(w, h); let still = 0, all = 0;
    for (let k = 0; k < sum.length; k++) { const m = sum[k] / (N - 1), l = (first.data[k * 4] + first.data[k * 4 + 1] + first.data[k * 4 + 2]) / 3 * 0.55, y = Math.floor(k / w); if (y > h * 0.35) { all++; if (m < 1.2) still++; } const a = Math.min(1, Math.max(0, (m - 1.2) / 9)); im.data[k * 4] = l * (1 - a) + 255 * a; im.data[k * 4 + 1] = l * (1 - a) + 170 * a * a + 20 * a; im.data[k * 4 + 2] = l * (1 - a) + 90 * a * a * a; im.data[k * 4 + 3] = 255; }
    x.putImageData(im, w, 0); return { png: c.toDataURL('image/png'), film: film2, still: Math.round((still / all) * 100) };
  }, { N, film: flags.includes('--film') });
  console.log(`   ${res.still}% of the lower two thirds of the picture is dead still`);
  sheet.push(`${dir}/map.png`); writeFileSync(sheet.at(-1), Buffer.from(res.png.split(',')[1], 'base64'));
  if (res.film.length) { res.film.forEach((q, k) => writeFileSync(`${dir}/${String(k).padStart(4, '0')}.jpg`, Buffer.from(q.split(',')[1], 'base64'))); execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-framerate', '15', '-i', `${dir}/%04d.jpg`, '-c:v', 'libx264', '-crf', '21', '-pix_fmt', 'yuv420p', `tools/shots/${name}-${i}.mp4`]); }
}
await b.close();
if (sheet.length) execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', ...sheet.flatMap((f) => ['-i', f]), ...(sheet.length > 1 ? ['-filter_complex', `${sheet.map((_, i) => `[${i}]`).join('')}vstack=inputs=${sheet.length}`] : []), '-frames:v', '1', `tools/shots/${name}.png`]);
console.log(`tools/shots/${name}.png`);

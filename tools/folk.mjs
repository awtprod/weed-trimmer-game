// Do people stand where people would stand, and get about like people? Drives past them, with the storm far off and close by, and counts who is on the road, inside a wall,
// in a post or a car, on top of somebody else, out in the open with nothing to be there for, or gone in plain sight.
// node tools/folk.mjs count [case…]            a table, one line a case, and exit code 1 if anybody is where nobody should be
// node tools/folk.mjs film <name> <case>           films whoever is nearest for --secs=6, with six stills of it on a sheet; --cam=back,up,side metres off, or --cam=-1 for the game's own camera.
//                                             --pick='f.car' waits for somebody like that, --at=300 starts that many metres along the way,
//                                             and --gap= --v= --s= change how far off the storm is, how fast it goes and where on the road
// --place=pines,corn goes somewhere else, --place=all to every one of them in turn.
// Cases: town calm edge street farm country station, and two with the storm as close as it mostly is: main chase. From outside: URL SIZE Q; --js='…'. Runs several cases in one go; about half a minute.
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
const flags = process.argv.slice(2).filter((a) => a.startsWith('--')), [what = 'count', ...rest] = process.argv.slice(2).filter((a) => !a.startsWith('--')), flag = (k, d) => flags.find((f) => f.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
// Road, where on it, how far, how fast, and how far behind the storm is: from its middle to the truck, metres, or 0 for none in sight.
const CASES = {
  calm: { from: [-250, 1.8], to: [250, 1.8], v: 12, gap: 3000 }, town: { from: [-250, 1.8], to: [250, 1.8], v: 13, gap: 520 }, edge: { from: [-250, 1.8], to: [250, 1.8], v: 12, gap: 250 },
  street: { from: [-230, 126.5], to: [230, 126.5], v: 12, gap: 600 }, country: { road: 'hwy9', s: 700, len: 900, v: 22, gap: 700 }, farm: { road: 'hwy9', s: 2300, len: 900, v: 22, gap: 420 }, station: { road: 'hwy9', s: 1650, len: 500, v: 14, gap: 500 },
  chase: { road: 'hwy9', s: 700, len: 900, v: 18, gap: 175 }, main: { from: [-250, 1.8], to: [250, 1.8], v: 18, gap: 175 },
};
const [width, height] = (process.env.SIZE || (what === 'film' ? '960x540' : '320x180')).split('x').map(Number);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width, height } });
let n = 0;
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !m.text().includes('ReadPixels') && n++ < 6) console.log(`[${m.type()}]`, (m.text().match(/ERROR:.*/g)?.join(' | ') ?? m.text()).slice(0, 1200)); });
await p.addInitScript((q) => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: q })), process.env.Q || (what === 'film' ? 'high' : 'low'));
await p.goto((process.env.URL || 'http://127.0.0.1:5199/') + '?manual'); await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
const PLACES = ['mulch', 'caprock', 'panhandle', 'flint', 'sandhills', 'corn', 'pines', 'badlands'], place = flag('place', 'mulch'), places = place === 'all' ? PLACES : place.split(',');
await p.evaluate(({ js }) => {
  const g = bu.game, w = bu.world, H = Math.hypot; let L;
  window.visit = (place) => { if (w.place.id !== place) w.load(place); L = w.land; };
  window.ride = (c) => {
    g.want = { place: w.place.id }; g.vary = false; bu.menu.h.play(bu.missions.find((x) => x.id === 'backup')); bu.scale = 1; g.openT = 9;
    document.getElementById('hud').hidden = true; document.getElementById('menu').style.display = 'none';
    bu.input.poll = () => Object.assign(bu.input, { back: 0, steer: 0, brake: 1, boost: false });
    const t = g.tornado; g.wx.boltEvery = 0; g.wx.strike = () => {}; g.wx.rainAmount = g.wx.hailAmount = 0; t.live(null); t.chase = null; t.wander = false; t.want = t.strength = 1; t.split = () => {}; t.flicker = 1e9; g.surprises.update = () => {}; g.skies.update = () => {};
    t.morph('stovepipe'); for (const k of Object.keys(t.shape)) if (typeof t.shape[k] === 'number') t.shape[k] = t.target[k];
    const R = c.road ? (L.roads.roads.find((q) => q.id === c.road) ?? L.roads.roads[0]) : null; window.gone = 0;
    // Chasers' cars along the shoulder, and no other traffic.
    if (R) { g.mission = { ...g.mission, s: c.s, dir: 1, length: 1e5, parked: 5, traffic: 0, oncoming: 0 }; g.headS = c.s + 40; }
    window.at = (m) => { if (R) { const a = L.roads.at(R, c.s + m); return { x: a.x - a.tz * 1.8, z: a.z + a.tx * 1.8, tx: a.tx, tz: a.tz, road: R, s: c.s + m }; } const l = H(c.to[0] - c.from[0], c.to[1] - c.from[1]), tx = (c.to[0] - c.from[0]) / l, tz = (c.to[1] - c.from[1]) / l, q = { x: c.from[0] + tx * m, z: c.from[1] + tz * m, tx, tz }, h = L.roads.nearest(q.x, q.z, 60); return { ...q, road: h?.road ?? g.road, s: h?.s ?? 0 }; };
    window.long = c.len ?? H(c.to[0] - c.from[0], c.to[1] - c.from[1]); window.v = c.v; window.gap = c.gap;
    window.put = (m) => { const a = at(m), tr = g.truck; tr.reset(a.x, a.z, Math.atan2(-a.tx, -a.tz)); tr.v.set(a.tx * v, 0, a.tz * v); g.road = a.road; g.s = a.s; t.x = a.x - a.tx * gap - a.tz * gap * 0.25; t.z = a.z - a.tz * gap + a.tx * gap * 0.25; t.aim = { x: t.x, z: t.z, v: 0 }; t.speed = 0; tr.health = 100; g.phase = 'play'; g.caughtT = 0; };
    window.go = (dt = 1 / 60) => { put(gone); g.update(dt); w.storm(dt); bu.U.uTime.value += dt; gone += v * dt; };
    g.crowd.clear(); g.traffic.clear(); put(0);
  };
  // What there is to stand by: a door, a building, a car.
  window.why = (f) => {
    let d = 1e9; for (const s of w.structures) if (['house', 'shop', 'gas', 'church', 'barn', 'trailer', 'shed', 'elevator', 'cellar'].includes(s.kind)) { const k = H(s.x - f.p.x, s.z - f.p.z); if (k < 40) d = Math.min(d, k - s.r); }
    for (const c of g.traffic.cars) if (c.on && c.state === 'parked') d = Math.min(d, H(c.p.x - f.p.x, c.p.z - f.p.z) - 3); return d;
  };
  window.box = (c, x, z, r) => { const dx = x - c.x, dz = z - c.z; if (!c.hz) return H(dx, dz) < c.hx + r; const u = dx * c.c - dz * c.s, k = dx * c.s + dz * c.c; return Math.abs(u) < c.hx + r && Math.abs(k) < c.hz + r; };
  if (js) new Function(js)();
}, { js: flag('js') });
await p.evaluate((q) => visit(q), places[0]);
let bad = 0;
if (what === 'count') for (const place of places) for (const name of rest.length ? rest : Object.keys(CASES)) {
  await p.evaluate((q) => visit(q), place);
  const r = await p.evaluate((c) => {
    ride(c); const g = bu.game, w = bu.world, L = w.land, T = { n: 0, move: 0, road: 0, wall: 0, post: 0, car: 0, touch: 0, open: 0, high: 0 }, was = new Map(), eg = {}; let popped = 0, came = 0, seen = new Set(), k = 0, water = 0;
    const say = (key, f) => { (eg[key] ??= []).length < 3 && eg[key].push(`${f.act}/${f.mode} ${f.p.x.toFixed(1)},${f.p.z.toFixed(1)}`); };
    while (gone < long) {
      go(); if (++k % 6) continue; const on = g.crowd.folk.filter((f) => f.on), tr = g.truck.p;
      for (const f of on) {
        // There from one moment to the next, where the camera is looking, and not out of a door.
        if (k > 60 && !was.has(f) && !f.inside && f.mode !== 'out') { g.cam.updateMatrixWorld(); const c = g.cam.position, e = g.cam.matrixWorld.elements, x = f.p.x - c.x, z = f.p.z - c.z, d = Math.hypot(x, z), l = Math.hypot(e[8], e[10]) || 1; if (d < ((-x * e[8] - z * e[10]) / l / d > 0.45 ? 105 : 28)) { came++; say('came', f); } }
        seen.add(f); const a = was.get(f), sp = a ? Math.hypot(f.p.x - a.x, f.p.z - a.z) / 0.1 : 0, leap = f.mode === 'leap' || f.mode === 'dive'; T.n++; if (sp > 0.4) T.move++;
        if (f.inside || leap) { was.set(f, { x: f.p.x, z: f.p.z, on: f.on }); continue; }
        const h = L.roads.nearest(f.p.x, f.p.z, 14); if (h && h.dist < h.road.half - 0.05) { T.road++; say('road', f); }
        let hit = ''; w.lots(f.p.x, f.p.z, 1, (s) => { for (const q of s.colliders) if (q.on && q.mass > 1e5 && box(q, f.p.x, f.p.z, -0.05)) hit = 'wall'; }); if (hit) { T.wall++; say('wall', f); }
        let post = false; w.colliders.query(f.p.x, f.p.z, 2, (q) => { if (q.on && q.owner?.kind !== 'pavement' && !(q.owner?.kind === 'bench' && f.act === 'sit') && box(q, f.p.x, f.p.z, 0.05)) post = q.owner?.kind ?? 'tree'; }); if (post) { T.post++; say('post', { act: f.act, mode: post, p: f.p }); }
        for (const q of g.traffic.cars) if (q.on && Math.hypot(q.p.x - f.p.x, q.p.z - f.p.z) < 12) { const s = Math.sin(q.heading), co = Math.cos(q.heading), dx = f.p.x - q.p.x, dz = f.p.z - q.p.z; if (Math.abs(dx * co - dz * s) < q.model.wid - 0.05 && Math.abs(dx * s + dz * co) < q.model.len / 2 - 0.05) { T.car++; say('car', f); } }
        for (const o of on) if (o !== f && !o.inside && Math.hypot(o.p.x - f.p.x, o.p.z - f.p.z) < 0.42) { T.touch++; say('touch', f); break; }
        if (why(f) > 9 && !['in', 'car', 'down'].includes(f.mode)) { T.open++; say('open', f); }
        const dy = f.p.y - L.ground(f.p.x, f.p.z); if (dy > 1.2 || dy < -0.15) { T.high++; say('high', f); }
        was.set(f, { x: f.p.x, z: f.p.z, on: true, y: f.p.y });
      }
      // Gone from one moment to the next, near enough to see, and not in at a door or into a car.
      for (const [f, a] of was) if (!f.on || Math.hypot(f.p.x - a.x, f.p.z - a.z) > 6) { if (!f.inside && !a.in && Math.hypot(a.x - tr.x, a.z - tr.z) < 90 && why({ p: a }) > -0.4) { popped++; say('popped', { act: f.act, mode: f.mode, p: a }); } was.delete(f); }
    }
    return { T, popped, came, people: seen.size, eg };
  }, CASES[name]);
  const { T } = r, pc = (k) => `${((T[k] / Math.max(1, T.n)) * 100).toFixed(1)}%`.padStart(6);
  console.log(`${places.length > 1 ? place.padEnd(10) : ''}${name.padEnd(8)} ${String(r.people).padStart(2)} people, moving ${pc('move')} | on the road ${pc('road')} | in a wall ${pc('wall')} | in a post ${pc('post')} | in a car ${pc('car')} | on each other ${pc('touch')} | in the open ${pc('open')} | off the ground ${pc('high')} | gone in sight ${r.popped} | turned up in sight ${r.came}`);
  if (flags.includes('--eg')) console.log('   ', JSON.stringify(r.eg));
  if ((T.road + T.wall + T.post + T.car + T.touch) / Math.max(1, T.n) > 0.01 || r.popped > 0 || r.came > 0) bad++;
} else {
  const [name, id = 'town'] = rest, secs = +flag('secs', 6), ahead = +flag('at', 220), [back = 9, up = 1.7, side = 0.35] = flag('cam', '').split(',').filter(Boolean).map(Number), dir = mkdtempSync('/tmp/folk-');
  console.log(await p.evaluate(({ c, ahead, back, up, side, pick, skip }) => {
    ride(c); while (gone < ahead) go(); const g = bu.game, w = bu.world, want = new Function('f', `return ${pick}`);
    if (pick !== 'true') for (let i = 0; i < 2400 && !g.crowd.folk.some((f) => f.on && want(f) && f.p.distanceTo(g.truck.p) < 150); i++) go();
    const a = at(gone), all = g.crowd.folk.filter((f) => f.on && want(f)).map((f) => ({ f, d: (f.p.x - a.x) * a.tx + (f.p.z - a.z) * a.tz, near: g.crowd.folk.filter((o) => o.on && o.p.distanceTo(f.p) < 7).length })).filter((q) => pick !== 'true' || (q.d > 25 && q.d < 200)).sort((x, y) => (y.near - x.near) || x.d - y.d);
    if (back < 0) { for (let i = 0; i < 40; i++) go(); g.mode = 'storm'; window.frame = () => { go(); g.trauma = 0; bu.U.uFlash.value = 0; }; for (let i = 0; i < 90; i++) frame(); for (let i = 0; i < 20; i++) bu.draw(1 / 60); return `as played: ${g.crowd.folk.filter((f) => f.on).length} people about`; }
    if (!all.length) { window.frame = null; return 'nobody here'; } const o = all[Math.min(skip, all.length - 1)].f, mid = o.p.clone(), f = Math.atan2(a.x + a.tx * o.d - mid.x || 1, 0);
    // From the middle of the road, a little to one side, as they are seen from the truck.
    const h = w.land.roads.nearest(mid.x, mid.z, 80), q = h ? w.land.roads.at(h.road, h.s) : a, ang = Math.atan2(q.x - mid.x, q.z - mid.z) + side, e = mid.clone(); e.x += Math.sin(ang) * back; e.z += Math.cos(ang) * back; e.y = w.land.ground(e.x, e.z) + up;
    window.frame = () => { go(); w.debris.update; g.hero.root.visible = false; g.cam.position.copy(e); g.cam.up.set(0, 1, 0); g.cam.fov = 50; g.cam.lookAt(mid.x, mid.y + 1.0, mid.z); g.trauma = 0; bu.U.uFlash.value = 0; };
    for (let i = 0; i < 30; i++) { frame(); bu.draw(1 / 60); }
    return `${g.crowd.folk.filter((f) => f.on).length} people about; watching ${all[Math.min(skip, all.length - 1)].near} at ${mid.x.toFixed(0)},${mid.z.toFixed(0)}`;
  }, { c: { ...CASES[id], ...Object.fromEntries(['gap', 's', 'v'].filter((k) => flag(k)).map((k) => [k, +flag(k)])) }, ahead, back, up, side, skip: +flag('who', 0), pick: flag('pick', 'true') }));
  const N = Math.round(secs * 15), shots = await p.evaluate((N) => { const out = []; if (!window.frame) return out; for (let i = 0; i < N; i++) for (let k = 0; k < 4; k++) { frame(); bu.draw(1 / 60); if (k === 3) out.push(bu.r.domElement.toDataURL('image/jpeg', 0.86)); } return out; }, N).catch((e) => (console.log(String(e).slice(0, 300)), []));
  shots.forEach((q, k) => writeFileSync(`${dir}/${String(k).padStart(4, '0')}.jpg`, Buffer.from(q.split(',')[1], 'base64')));
  if (shots.length) { execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-framerate', '15', '-i', `${dir}/%04d.jpg`, '-c:v', 'libx264', '-crf', '21', '-pix_fmt', 'yuv420p', `tools/shots/${name}.mp4`]); execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-i', `tools/shots/${name}.mp4`, '-vf', `select=not(mod(n\\,${Math.ceil(N / 6)})),scale=720:-2,tile=2x3`, '-frames:v', '1', `tools/shots/${name}.png`]); console.log(`tools/shots/${name}.mp4 tools/shots/${name}.png`); }
}
await b.close(); process.exit(bad ? 1 : 0);

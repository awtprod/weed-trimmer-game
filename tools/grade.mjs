// How the picture is graded, in numbers: 24 scenes over every sky, storm, place and funnel, the same ones in every version of the game.
// node tools/grade.mjs <name> [part/of]   writes tools/shots/<name>-NN.jpg and <name>-<part>.json. Compare two versions with grade.py.   Q=high|medium|low  SIZE=960x540  URL=…
// For each: the cast of sky and ground (Lab a and b), how the brightest quarter differs from the darkest in warmth, how far funnel and wall cloud stand off from what is beside
// them (dE, and dL below zero for a dark funnel), how much the clouds have in them, and what share of the sky is burnt out or black.
import { chromium } from 'playwright-core';
import { readFileSync, writeFileSync } from 'node:fs';
const [name = 'grade', part = '1/1', only = ''] = process.argv.slice(2), [pi, pn] = part.split('/').map(Number);
export const SCENES = [
  ['supercell', 'classic', 'mulch', 'cone', 'chase', 170], ['supercell', 'mothership', 'panhandle', 'stovepipe', 'chase', 260], ['supercell', 'lp', 'caprock', 'rope', 'chase', 200],
  ['steel', 'plates', 'panhandle', 'drill', 'chase', 220], ['steel', 'bell', 'corn', 'multi', 'chase', 240], ['steel', 'hp', 'corn', 'wedge', 'chase', 300],
  ['golden', 'mothership', 'flint', 'stovepipe', 'chase', 230], ['golden', 'lp', 'badlands', 'needle', 'chase', 200], ['golden', 'classic', 'sandhills', 'cone', 'cab', 180],
  ['green', 'classic', 'sandhills', 'cone', 'chase', 180], ['green', 'hp', 'mulch', 'wedge', 'chase', 330], ['green', 'plates', 'pines', 'bowl', 'chase', 240],
  ['dusk', 'mothership', 'flint', 'cone', 'chase', 250], ['dusk', 'classic', 'mulch', 'trunk', 'cab', 160], ['dusk', 'bell', 'caprock', 'landspout', 'chase', 220],
  ['dawn', 'classic', 'corn', 'cone', 'chase', 200], ['dawn', 'hp', 'pines', 'bowl', 'chase', 220], ['dawn', 'lp', 'panhandle', 'aloft', 'chase', 260],
  ['dust', 'classic', 'badlands', 'dusty', 'chase', 200], ['dust', 'plates', 'caprock', 'cone', 'chase', 160], ['dust', 'bell', 'panhandle', 'multi', 'chase', 260],
  ['night', 'hp', 'pines', 'stovepipe', 'chase', 160], ['night', 'classic', 'mulch', 'cone', 'cab', 170], ['night', 'mothership', 'flint', 'wedge', 'chase', 320],
];
const RAIN = { supercell: 0.3, steel: 0.6, golden: 0, green: 0.65, dusk: 0.25, dawn: 0.25, dust: 0, night: 1 };
const [width, height] = (process.env.SIZE || '960x540').split('x').map(Number);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width, height } });
let bad = 0;
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !m.text().includes('ReadPixels') && bad++ < 6) console.log(`[${m.type()}]`, (m.text().match(/ERROR:.*/g)?.join(' | ') ?? m.text()).slice(0, 1200)); });
await p.addInitScript((q) => { localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: q })); let s = 7; Math.random = () => (s = (s * 16807) % 2147483647) / 2147483647; window.reseed = (n) => (s = n); }, process.env.Q || 'high');
await p.goto((process.env.URL || 'http://127.0.0.1:5199/') + '?manual'); await p.waitForFunction(() => window.bu, null, { timeout: 90000 });
await p.addScriptTag({ content: readFileSync(new URL('./driver.js', import.meta.url), 'utf8') });
await p.addStyleTag({ content: '#boot, #menu, #hud { display: none !important }' });
await p.evaluate(() => Object.defineProperty(document.getElementById('hud'), 'hidden', { get: () => true, set() {} }));
const rows = [], want = only ? only.split(',').map(Number) : null;
for (const [i, [mood, form, place, shape, cam, gap]] of SCENES.entries()) {
  if (want ? !want.includes(i) : i % pn !== pi - 1) continue;
  const m = await p.evaluate(({ mood, form, place, shape, cam, gap, rain, i }) => {
    reseed(1000 + i * 77);
    const g = bu.game, V = bu.THREE.Vector3, U = bu.U, t = g.tornado; g.want = { place }; g.vary = false; bu.menu.h.play(bu.missions[0]); bu.scale = 1; g.openT = 9;
    t.live(null); t.chase = null; t.wander = false; t.want = t.strength = 1; t.split = () => {}; t.flicker = 1e9; g.surprises.update = () => {}; g.wx.boltEvery = 0; g.wx.strike = () => {}; bu.world.wires.hunt = 1e9; bu.wx.arcs.fire = () => false;
    t.become(form, true, true); bu.light.set(mood); bu.light.form = { rain: t.form.rain, wet: t.form.wet, anvil: t.form.anvil }; t.morph(shape); for (const k of Object.keys(t.shape)) if (typeof t.shape[k] === 'number') t.shape[k] = t.target[k];
    g.mission.mood = mood; g.mission.hail = 0; g.mission.rain = Math.min(1, Math.max(rain * t.form.rain, t.form.wet * 0.7)); if (g.mission.rain < 0.06) g.mission.rain = 0; g.skies.live = false; g.skies.now = null;
    g.mode = cam; g.camYaw = cam === 'cab' ? 0 : g.truck.heading;
    drive('good'); if (!window.poll0) window.poll0 = bu.input.poll; const was = bu.input.poll; bu.input.poll = () => { was(); if (g.truck.speed > 14) bu.input.back = 0; };
    const f = new V(), step = () => { g.truck.health = 100; g.truck.forward(f); const d = gap + t.core; t.x = g.truck.p.x + f.x * d; t.z = g.truck.p.z + f.z * d; t.aim = { x: t.x, z: t.z, v: 0 }; t.speed = 0; g.phase = 'play'; g.caughtT = 0; g.update(1 / 60); U.uTime.value += 1 / 60; bu.world.debris.update(1 / 60); };
    for (let k = 0; k < 480; k++) step(); for (let k = 0; k < 44; k++) { step(); bu.draw(1 / 60); }
    const s = bu.r.domElement, W = 960, H = Math.round(W * s.clientHeight / s.clientWidth), c = (window.gradeCanvas ??= document.createElement('canvas')); c.width = W; c.height = H; const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(s, 0, 0, W, H);
    const px = x.getImageData(0, 0, W, H).data, lin = Float32Array.from({ length: 256 }, (_, v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)), F = (v) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
    const L = new Float32Array(W * H), A = new Float32Array(W * H), B = new Float32Array(W * H);
    for (let k = 0; k < W * H; k++) { const r = lin[px[k * 4]], q = lin[px[k * 4 + 1]], e = lin[px[k * 4 + 2]], X = F((0.4124 * r + 0.3576 * q + 0.1805 * e) / 0.9505), Y = F(0.2126 * r + 0.7152 * q + 0.0722 * e), Z = F((0.0193 * r + 0.1192 * q + 0.9505 * e) / 1.089); L[k] = 116 * Y - 16; A[k] = 500 * (X - Y); B[k] = 200 * (Y - Z); }
    const cm = g.cam, at = (wx, wy, wz) => { const q = new V(wx, wy, wz).project(cm); return [(q.x * 0.5 + 0.5) * W, (0.5 - q.y * 0.5) * H, q.z < 1 && q.z > -1]; };
    const cp = cm.position, d = cm.getWorldDirection(new V()), hy = Math.max(20, Math.min(H - 20, at(cp.x + d.x * 5000, cp.y, cp.z + d.z * 5000)[1]));
    const mean = (y0, y1, x0 = 0, x1 = W) => { let n = 0, l = 0, a = 0, e = 0; for (let y = Math.max(0, Math.round(y0)); y < Math.min(H, y1); y++) for (let q = Math.max(0, Math.round(x0)); q < Math.min(W, x1); q++) { const k = y * W + q; n++; l += L[k]; a += A[k]; e += B[k]; } return n ? [l / n, a / n, e / n] : null; };
    // Its middle and radius at a height, as funnelAt in shared.ts has them.
    const T = U.uTPos.value, top = U.uTTop.value, R = U.uTR.value, S = U.uTShape.value, slice = (h) => { const k = Math.min(1, h / R.z), le = k * (0.5 + k * (1.5 - k)), w = 4.3 * k * (1 - k) ** 1.5 * S.x, q = -9 * k - S.y * 2.3, foot = R.x * U.uTV.value.x; return [T.x + top.x * le + w * (Math.sin(k * 3.3 + S.y) + 0.17 * Math.cos(q)), T.z + top.y * le + w * (Math.cos(k * 2.8 + S.y * 0.83) + 0.17 * Math.sin(q)), foot + (R.y - foot) * k ** U.uTRot.value.y]; };
    const right = new V().crossVectors(d, new V(0, 1, 0)).normalize(), stand = [];
    const beside = (h, X, Z, r) => { const m = at(X, T.y + h, Z), e = at(X + right.x * r, T.y + h, Z + right.z * r); if (!m[2]) return null; const w = Math.abs(e[0] - m[0]), y0 = m[1] - 4, y1 = m[1] + 4; if (y0 < 0 || y1 > hy) return null; const i1 = mean(y0, y1, m[0] - w * 0.55, m[0] + w * 0.55), l = m[0] - w * 2.4 > 0 ? mean(y0, y1, m[0] - w * 2.4 - 6, m[0] - w * 1.5 - 4) : null, r1 = m[0] + w * 2.4 < W ? mean(y0, y1, m[0] + w * 1.5 + 4, m[0] + w * 2.4 + 6) : null; if (!i1 || (!l && !r1)) return null; return [l, r1].filter(Boolean).map((o) => [Math.hypot(i1[0] - o[0], i1[1] - o[1], i1[2] - o[2]), i1[0] - o[0]]); };
    for (let h = 0.18; h < 0.8; h += 0.06) { const [X, Z, r] = slice(h * R.z), q = beside(h * R.z, X, Z, r); if (q) stand.push(q); }
    const flat = stand.flat(), avg = (v) => (v.length ? v.reduce((a, o) => a + o, 0) / v.length : null), weak = avg(stand.map((q) => Math.min(...q.map((o) => o[0]))));
    // What there is in the clouds: how much brightness varies inside patches of 40 by 40, and from patch to patch.
    let inn = 0, pn = 0; const pm = []; for (let y = 0; y + 40 <= hy; y += 40) for (let q = 0; q + 40 <= W; q += 40) { let a = 0, e = 0; for (let v = y; v < y + 40; v++) for (let u = q; u < q + 40; u++) { const l = L[v * W + u]; a += l; e += l * l; } a /= 1600; inn += Math.sqrt(Math.max(0, e / 1600 - a * a)); pn++; pm.push(a); }
    const pa = avg(pm), all = Array.from({ length: Math.floor((W * H) / 7) }, (_, k) => k * 7).sort((a, e) => L[a] - L[e]), q4 = Math.floor(all.length / 4), side = (l) => [avg(l.map((k) => A[k])), avg(l.map((k) => B[k])), avg(l.map((k) => L[k]))], lo = side(all.slice(0, q4)), hi = side(all.slice(-q4));
    let burnt = 0, black = 0, nn = 0; for (let k = 0; k < hy * W; k += 3) { nn++; if (L[k] > 94) burnt++; if (L[k] < 6) black++; }
    return { sky: mean(0, hy), ground: mean(hy + 6, H), dark: lo, light: hi, stand: avg(flat.map((q) => q[0])), weak, dL: avg(flat.map((q) => q[1])), inn: inn / Math.max(1, pn), over: Math.sqrt(avg(pm.map((v) => (v - pa) ** 2))), burnt: burnt / nn, black: black / nn, horizon: hy / H, rain: bu.wx.rainAmount };
  }, { mood, form, place, shape, cam, gap, rain: RAIN[mood], i });
  rows.push({ i, id: `${mood} ${form} ${place} ${shape} ${cam} ${gap}`, ...m });
  await p.screenshot({ path: `tools/shots/${name}-${String(i).padStart(2, '0')}.jpg`, type: 'jpeg', quality: 90 });
}
writeFileSync(`tools/shots/${name}-${pi}of${pn}.json`, JSON.stringify(rows)); console.log(`${name} ${part}: ${rows.length} scenes`);
await b.close();

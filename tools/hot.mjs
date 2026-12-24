// Looks for pixels whose maths went wrong (not a number, infinite, or absurdly bright). They bloom into white blobs, and only show now and then.
// node tools/hot.mjs [seconds per place] [place…]   SIZE=1280x720, Q=high|medium|low, LIMIT=brightest a pixel may be.
// FAULT=nan|wild|normal breaks one leaf pixel in two thousand on purpose, as some graphics cards do, and saves tools/shots/hot-<fault>.png: no white blobs should show.
import { chromium } from 'playwright-core';
const [secs = '25', ...only] = process.argv.slice(2), [width, height] = (process.env.SIZE ?? '1280x720').split('x').map(Number);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width, height } });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 500)));
await p.addInitScript((q) => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: q })), process.env.Q || 'high');
await p.goto((process.env.URL || 'http://127.0.0.1:5199/') + '?manual'); await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
const places = only.length ? only : ['mulch', ...await p.evaluate(async () => Object.keys((await import('/src/world/places.ts')).PLACES).filter((x) => x !== 'mulch'))];
const [fault, tag = ''] = (process.env.FAULT ?? '').split(':');
if (fault) await p.evaluate((f) => {
  const seen = new Set(); window.breakLeaves = () => bu.world.scene.traverse((o) => { const m = o.material; if (!m?.customProgramCacheKey?.().startsWith?.('tree-') || seen.has(m)) return; seen.add(m); const old = m.onBeforeCompile, key = m.customProgramCacheKey();
    m.onBeforeCompile = (s, r) => { old(s, r); const [at, what] = { nan: ['alphatest_fragment', 'diffuseColor.rgb = vec3(uintBitsToFloat(0x7fc00000u))'], wild: ['alphatest_fragment', 'diffuseColor.rgb *= 4000.0'], normal: ['lights_fragment_begin', 'normal = vec3(uintBitsToFloat(0x7fc00000u))'] }[f];
      s.fragmentShader = s.fragmentShader.replace(`#include <${at}>`, `if (fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453) > 0.9994) ${what};\n#include <${at}>`); }; m.customProgramCacheKey = () => key + 'broken'; m.needsUpdate = true; });
}, fault);
let bad = 0; setTimeout(() => { console.log('out of time'); process.exit(2); }, (places.length * (+secs + 12) + 10) * 1000).unref();
for (const place of places) {
  const r = await p.evaluate(({ place, secs, limit }) => {
    const { game: g, world: w, view: v, r, wx, THREE } = bu; bu.scale = 1;
    g.want = { place }; bu.menu.h.play(bu.missions[0]); g.want = null; g.title();
    const buf = {}, half = THREE.DataUtils.fromHalfFloat;
    const scan = (name) => {
      const t = v[name], n = t.width * t.height * 4; buf[name] = buf[name]?.length === n ? buf[name] : new Uint16Array(n);
      const a = buf[name]; r.readRenderTargetPixels(t, 0, 0, t.width, t.height, a); const out = []; let top = 0, nan = 0, inf = 0, big = 0, neg = 0;
      for (let i = 0; i < n; i += 4) for (let c = 0; c < 3; c++) {
        const x = a[i + c], e = x & 0x7fff; if (e > 0x7c00) nan++; else if (e === 0x7c00) inf++; else if (x === e || !e) { if (e > top) top = e; if (e < limit) continue; big++; } else { if (e > 0x3000) neg++; else continue; }
        if (out.length < 40) out.push([(i / 4) % t.width, Math.floor(i / 4 / t.width), half(a[i]), half(a[i + 1]), half(a[i + 2])]); break;
      }
      return { top: +half(top).toFixed(1), nan, inf, big, neg, out };
    };
    const sum = { top: 0, frames: 0, who: {} };
    const lim = THREE.DataUtils.toHalfFloat(limit); limit = lim;
    // Whose pixel is it? Hide things one at a time in the frozen picture until it goes away.
    const blame = (x, y) => {
      const mats = new Map(), px = new Uint16Array(4); w.scene.traverse((o) => { if (o.isMesh && o.visible) mats.set(o.material, [...(mats.get(o.material) ?? []), o]); });
      const at = () => { v.render(w.scene, wx.scene, g.cam); r.readRenderTargetPixels(v.scene, x, y, 1, 1, px); return [0, 1, 2].some((c) => (px[c] < 0x8000 ? px[c] >= lim : px[c] > 0xb000)); };
      if (!at()) return 'gone when drawn again';
      for (const [m, os] of mats) { for (const o of os) o.visible = false; const gone = !at(); for (const o of os) o.visible = true; if (gone) return `${os[0].name || os[0].parent?.name || ''} ${m.type} ${m.customProgramCacheKey?.().slice(0, 40)}`; }
      return 'several';
    };
    window.breakLeaves?.();
    const end = performance.now() + secs * 1000;
    for (let f = 0; performance.now() < end; f++) {
      const hw = w.land.roads, rd = g.road, s = hw.at(rd, 200 + ((f * 137) % Math.max(300, rd.length - 400)));
      if (f % 2) { g.truck.p.set(s.x, s.y + 1.2, s.z); }
      for (let k = 0; k < 3; k++) { g.update(1 / 20); bu.U.uTime.value += 1 / 20; } bu.draw(1 / 20); sum.frames++;
      for (const n of ['comp', 'scene']) { if (n === 'scene' && !sum.last) continue; const q = scan(n); sum.top = Math.max(sum.top, q.top); if (n === 'comp') sum.last = q.out.length; if (q.out.length) { const o = q.out[0]; sum.count = (sum.count ?? 0) + 1; if (n === 'scene') { const who = sum.asked > 24 ? 'not asked' : blame(o[0], o[1]), k = (sum.who[who] ??= { n: 0, lo: 0, hi: 0, nan: 0 }); k.n++; sum.asked = (sum.asked ?? 0) + 1; k.nan += q.nan + q.inf; for (const v of o.slice(2)) { k.lo = Math.min(k.lo, v); k.hi = Math.max(k.hi, v); } } } }
    }
    return sum;
  }, { place, secs: +secs, limit: +(process.env.LIMIT || 40) });
  if (fault) await p.evaluate(() => { const g = bu.game; g.title(); document.getElementById('hud').hidden = true; for (let k = 0; k < 40; k++) { g.update(1 / 30); bu.draw(1 / 30); } document.getElementById('hud').hidden = true; });
  if (fault) await p.screenshot({ path: `tools/shots/hot-${fault}${tag}.png` });
  bad += r.count ?? 0; console.log(place, `${r.frames} pictures, brightest ${r.top}, bad ${r.count ?? 0}`); for (const [k, h] of Object.entries(r.who)) console.log('  ', k, JSON.stringify(h));
}
await b.close(); process.exitCode = bad ? 1 : 0;

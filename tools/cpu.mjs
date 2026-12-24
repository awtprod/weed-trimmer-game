// Where the main thread's time goes during play, and the real gaps between frames. node tools/cpu.mjs [mission] [quality] [seconds] [bare]   `bare` leaves the profiler off, for a fair comparison of frame spacing
import { chromium } from 'playwright-core';
const [mission = 'backup', quality = 'high', secs = '9', bare = ''] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const [width, height] = (process.env.SIZE || '1280x720').split('x').map(Number);
const p = await b.newPage({ viewport: { width, height } });
let bad = 0; p.on('pageerror', (e) => bad++ < 3 && console.log('ERROR', e.message));
await p.addInitScript((q) => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: q })), quality);
await p.goto((process.env.URL || 'http://127.0.0.1:5199/'));
await p.waitForFunction(() => window.bu, null, { timeout: 90000 });
await p.evaluate((mission) => { const m = bu.missions.find((q) => q.id === mission) ?? bu.missions[0]; bu.menu.h.play(m); }, mission);
await p.waitForFunction(() => bu.game.phase === 'play' && document.getElementById('boot').classList.contains('gone'), null, { timeout: 60000 });
await p.keyboard.down('KeyS'); await p.waitForTimeout(5000);
const cdp = await p.context().newCDPSession(p);
if (!bare) await cdp.send('Profiler.enable'); if (!bare) { await cdp.send('Profiler.setSamplingInterval', { interval: 250 }); await cdp.send('Profiler.start'); }
const gaps = await p.evaluate((ms) => new Promise((done) => { const a = [], t0 = performance.now(); let l = 0; const f = (t) => { if (l) a.push(t - l); l = t; performance.now() - t0 > ms ? done({ a, scale: bu.scale, v: bu.game.truck.speed }) : requestAnimationFrame(f); }; requestAnimationFrame(f); }), +secs * 1000);
const { profile } = bare ? {} : await cdp.send('Profiler.stop');
await b.close();
const g = gaps.a.slice().sort((x, y) => x - y), n = g.length, F = n; const uneven = gaps.a.slice(1).reduce((s, x, i) => s + (Math.abs(x - gaps.a[i]) > 6 ? 1 : 0), 0) / n;
console.log(mission, quality, `frames ${n} mean ${(g.reduce((a, x) => a + x, 0) / n).toFixed(1)} median ${g[n >> 1].toFixed(1)} p95 ${g[Math.floor(n * 0.95)].toFixed(1)} p99 ${g[Math.floor(n * 0.99)].toFixed(1)} worst ${g[n - 1].toFixed(1)} scale ${gaps.scale.toFixed(2)} speed ${gaps.v.toFixed(0)} uneven ${(uneven * 100).toFixed(0)}%`);
if (bare) process.exit();
const self = {}, id = new Map(profile.nodes.map((x) => [x.id, x])), par = new Map(); for (const x of profile.nodes) for (const c of x.children ?? []) par.set(c, x.id);
const nm = (x) => `${x.callFrame.functionName || '(anon)'} ${x.callFrame.url.split('/').slice(-2).join('/').split('?')[0]}:${x.callFrame.lineNumber + 1}`;
const tot = {}; profile.samples.forEach((s, i) => { const dt = profile.timeDeltas[i] / 1000, x = id.get(s); self[nm(x)] = (self[nm(x)] ?? 0) + dt; const seen = new Set(); for (let q = s; q; q = par.get(q)) { const k = nm(id.get(q)); if (!seen.has(k)) { seen.add(k); tot[k] = (tot[k] ?? 0) + dt; } } });
// The longest single frames, and what they were busy with.
{ let t = profile.startTime, cur = null; const runs = []; const chain = (s) => { const a = []; for (let q = s; q; q = par.get(q)) a.push(id.get(q)); return a; };
  profile.samples.forEach((s, i) => { t += profile.timeDeltas[i]; const dt = profile.timeDeltas[i + 1] / 1000 || 0, c = chain(s), k = c.findIndex((x) => x.callFrame.functionName === 'tick' && /main/.test(x.callFrame.url)); const gc = c[0].callFrame.functionName === '(garbage collector)'; if (k < 0 && !gc) { cur = null; return; } if (!cur) { if (gc) return; runs.push((cur = { t0: t, ms: 0, f: {} })); } cur.ms += dt; const seen = new Set(); for (const x of (k < 0 ? c.slice(0, 1) : c.slice(0, k))) { const n = nm(x); if (!seen.has(n)) { seen.add(n); cur.f[n] = (cur.f[n] ?? 0) + dt; } } });
  runs.sort((a, b) => b.ms - a.ms); for (const r of runs.slice(0, 5)) console.log(`${r.ms.toFixed(0)}ms at ${((r.t0 - profile.startTime) / 1e6).toFixed(1)}s: ` + Object.entries(r.f).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([n, v]) => `${n.replace(/deps\/three.module-\w+.js/, 'three')} ${v.toFixed(0)}`).join(', ')); }
const top = (o, k) => Object.entries(o).sort((x, y) => y[1] - x[1]).slice(0, k).map(([a, v]) => `  ${(v / F).toFixed(2)}ms ${a}`).join('\n');
console.log('self, a frame\n' + top(self, 26)); console.log('with everything under it\n' + top(tot, 60));

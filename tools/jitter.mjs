// Where unevenness comes from. Plays a mission by the clock's own steps, and for every frame notes what it cost to prepare and to draw, how much was drawn,
// and how smoothly the picture moved. node tools/jitter.mjs [mission] [quality] [seconds]
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
const [mission = 'town', quality = 'high', secs = '14'] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan', '--js-flags=--expose-gc', '--enable-precise-memory-info'] });
const [width, height] = (process.env.SIZE || '1280x720').split('x').map(Number);
const p = await b.newPage({ viewport: { width, height } });
p.on('pageerror', (e) => console.log('ERROR', e.message));
await p.addInitScript((q) => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: q })), quality);
await p.goto((process.env.URL || 'http://127.0.0.1:5199/') + '?manual');
await p.waitForFunction(() => window.bu, null, { timeout: 90000 });
await p.addScriptTag({ content: readFileSync('tools/driver.js', 'utf8') }).catch(() => {});
const out = await p.evaluate(async ({ mission, secs }) => {
  const g = bu.game, gl = bu.r.getContext(), px = new Uint8Array(4), V = bu.THREE.Vector3;
  const m = bu.missions.find((q) => q.id === mission) ?? bu.missions[0];
  bu.menu.h.play(m); await new Promise((r) => setTimeout(r, 1500));
  bu.input.back = 1; bu.input.poll = () => {};
  const flush = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const rows = [], N = Math.round(secs * 60); let last = null, lv = null;
  const progs0 = bu.r.info.programs.length;
  for (let i = 0; i < N; i++) {
    const mem = performance.memory.usedJSHeapSize;
    const t0 = performance.now(); g.update(1 / 60); bu.U.uTime.value += 1 / 60;
    const t1 = performance.now(); bu.draw(1 / 60);
    const t2 = performance.now(); flush();
    const t3 = performance.now();
    const c = g.cam, q = new V(0, 0, -1).applyQuaternion(c.quaternion), rel = g.truck.p.clone().sub(c.position).applyQuaternion(c.quaternion.clone().invert());
    const s = { yaw: Math.atan2(q.x, q.z), pitch: Math.asin(q.y), rx: rel.x, ry: rel.y, rz: rel.z, roll: new V(0, 1, 0).applyQuaternion(g.truck.q).applyQuaternion(c.quaternion.clone().invert()).x, y: g.truck.p.y };
    rows.push({ i, sim: t1 - t0, draw: t2 - t1, gpu: t3 - t2, calls: bu.r.info.render.calls, tris: bu.r.info.render.triangles, alloc: performance.memory.usedJSHeapSize - mem, progs: bu.r.info.programs.length, s, v: g.truck.speed });
  }
  return { rows, progs0 };
}, { mission, secs: +secs });
await b.close();
const R = out.rows.slice(60), med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1], pc = (a, k) => a.slice().sort((x, y) => x - y)[Math.floor(a.length * k)];
const f = (x) => x.toFixed(2);
for (const k of ['sim', 'draw', 'gpu']) { const a = R.map((r) => r[k]); console.log(k.padEnd(5), 'median', f(med(a)), 'p95', f(pc(a, 0.95)), 'p99', f(pc(a, 0.99)), 'worst', f(Math.max(...a))); }
const tot = R.map((r) => r.sim + r.draw + r.gpu); console.log('total median', f(med(tot)), 'p95', f(pc(tot, 0.95)), 'p99', f(pc(tot, 0.99)));
console.log('by frame mod 12: ' + [...Array(12).keys()].map((k) => { const a = R.filter((r) => r.i % 12 === k); return `${k}: ${f(med(a.map((r) => r.sim + r.draw + r.gpu)))}ms ${med(a.map((r) => r.calls))}c ${(med(a.map((r) => r.tris)) / 1e6).toFixed(2)}M`; }).join('\n                 '));
console.log('alloc KB/frame', f(R.filter((r) => r.alloc > 0).reduce((a, r) => a + r.alloc, 0) / R.length / 1024), 'collections', R.filter((r) => r.alloc < -1e6).length, 'new programs in play', R.at(-1).progs - out.progs0);
console.log('slowest', R.slice().sort((a, b) => (b.sim + b.draw + b.gpu) - (a.sim + a.draw + a.gpu)).slice(0, 8).map((r) => `#${r.i} sim ${f(r.sim)} draw ${f(r.draw)} gpu ${f(r.gpu)} p${r.progs}`).join(' | '));
// Shaking = change of change from one frame to the next, in thousandths.
for (const k of ['yaw', 'pitch', 'rx', 'ry', 'rz', 'roll', 'y']) { const a = []; for (let i = 2; i < R.length; i++) { let d = R[i].s[k] - 2 * R[i - 1].s[k] + R[i - 2].s[k]; if (Math.abs(d) < 0.5) a.push(Math.abs(d) * 1000); } console.log('shake', k.padEnd(5), 'median', f(med(a)), 'p95', f(pc(a, 0.95)), 'worst', f(Math.max(...a))); }

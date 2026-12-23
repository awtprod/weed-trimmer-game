// Plays a mission many times over, dealt differently each time, and says how each went. No pictures, faster than real time.
// node tools/vary.mjs <mission> [runs=6 | routes | events] [seed=1]   routes: once on every road it can use. events: once with each surprise.
// Add :0/3, :1/3 and :2/3 to split the list over three runs at the same time. A fourth word, arrow, is a
// driver who only does what the arrow on the screen says, on a road with no other traffic.
import { chromium } from 'playwright-core';
const [id = 'backup', whole = '6', seed = '1', bot = 'good'] = process.argv.slice(2);
const [what, slice = '0/1'] = whole.split(':'), [part, parts] = slice.split('/').map(Number);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 320, height: 200 } });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'low' })));
await p.goto(`${process.env.URL || 'http://127.0.0.1:5199/'}?manual`);
await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
await p.addScriptTag({ path: new URL('./driver.js', import.meta.url).pathname });
const EV = ['flying', 'herd', 'block', 'semi', 'rush', 'crates', 'lines', 'bolts', 'core', 'wrap', 'gone', 'twin'];
const jobs = what === 'routes' ? Array.from({ length: 9 }, (_, k) => ({ route: k, events: [], seed: +seed + k })) : what === 'events' ? EV.map((e, k) => ({ events: [e], seed: +seed + k })) : Array.from({ length: +what }, (_, k) => ({ seed: +seed + k * 101 }));
for (let k = jobs.length - 1; k >= 0; k--) if (k % parts !== part) jobs.splice(k, 1);
let won = 0, all = 0; const seen = new Set();
for (const want of jobs) {
  const r = await p.evaluate(({ id, want, bot }) => {
    const g = bu.game; g.vary = true; g.want = want; bu.save.up = { gear: 0, engine: 0, tyres: 0, armor: 0, scream: 0 }; { const m = bu.missions.find((q) => q.id === id); bu.menu.h.play(bot === 'arrow' ? { ...m, traffic: 0, oncoming: 0, parked: 0 } : m); } window.cues = []; drive(bot);
    window.lane = undefined; let hits = 0, low = 100; const h = bu.world, o = g.hit; if (!g._o) { g._o = o; g.hit = (...a) => { if (a[0] > 4 && !a[7]) window.hits.push(`${a[6]}${a[0].toFixed(0)}`); return g._o.apply(g, a); }; } window.hits = []; let how = '';
    let k = 0; for (; k < 175 * 60 && !bu.menu.open; k++) { g.update(1 / 60); h.storm(1 / 60); h.debris.update(1 / 60); low = Math.min(low, g.truck.health); if (g.phase === 'won') how = 'WON'; else if (g.phase === 'lost' || g.phase === 'caught') how = `LOST ${g.reason}`; }
    const m = g.mission, end = how || 'out of time';
    return { key: `${m.road}${Math.round(m.s / 400)}|${m.mood}|${m.shape}`, won: end === 'WON', text: `${end.padEnd(6)} ${String(Math.round(g.t)).padStart(3)} s  truck ${String(Math.round(g.truck.health)).padStart(3)}  score ${String(Math.round(g.score)).padStart(6)}  ${m.road} ${Math.round(m.s)}${m.dir > 0 ? '>' : '<'} ${m.mood} ${m.shape}  events: ${g.surprises.done.join(' ') || 'none'}  side ${g.side ? `${g.side.job.id} ${g.side.state}` : '-'}  hits ${window.hits.join(' ') || 'none'}` };
  }, { id, want, bot });
  if (what === 'routes' && seen.has(r.key.split('|')[0])) continue;
  all++; won += r.won; seen.add(what === 'routes' ? r.key.split('|')[0] : r.key);
  console.log(`${id.padEnd(8)} ${r.text}`);
}
console.log(`== ${id} ${what}: won ${won} of ${all}, ${seen.size} different`);
await b.close();

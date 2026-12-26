// Pictures out of ordinary runs, nothing staged: a mission as the player gets it, with its own storm, sky, weather and surprises, driven by the scripted driver, panels and all.
// node tools/real.mjs <name> <mission:seed[:seconds[:camera[:yaw]]]>…   writes tools/shots/<name>-<n>.jpg. The same seed gives the same run.  SIZE=1600x900  Q=high|medium|low  URL=…  LIMIT=place, or place@form@mood
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
const [name = 'real', ...runs] = process.argv.slice(2), [width, height] = (process.env.SIZE || '1600x900').split('x').map(Number), [place, form, mood] = (process.env.LIMIT || '').split('@');
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width, height } });
let bad = 0;
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/ReadPixels|GL Driver/.test(m.text()) && bad++ < 6) console.log(`[${m.type()}]`, m.text().slice(0, 900)); });
await p.addInitScript((q) => { localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: q })); let s = 7; Math.random = () => (s = (s * 16807) % 2147483647) / 2147483647; window.reseed = (n) => (s = n); }, process.env.Q || 'high');
await p.goto((process.env.URL || 'http://127.0.0.1:5199/') + '?manual'); await p.waitForFunction(() => window.bu, null, { timeout: 90000 });
await p.addScriptTag({ content: readFileSync(new URL('./driver.js', import.meta.url), 'utf8') });
await p.addStyleTag({ content: '#boot, #menu { display: none !important }' });
for (const [i, run] of runs.entries()) {
  const [id, seed = '1', secs = '14', cam = 'chase', yaw = '0'] = run.split(':');
  const say = await p.evaluate(({ id, seed, secs, cam, yaw, place, form, mood }) => {
    reseed(+seed * 7919 + 13); const g = bu.game; g.want = { ...(place && { place }), ...(form && { form }), ...(mood && { mood }) }; g.vary = true; bu.menu.h.play(bu.missions.find((m) => m.id === id)); bu.scale = 1; g.openT = 9; document.getElementById('hud').hidden = false;
    g.mode = cam; drive('good');
    const step = () => { g.truck.health = Math.max(g.truck.health, 60); g.update(1 / 60); bu.world.storm(1 / 60); bu.world.debris.update(1 / 60); bu.world.timber.update(1 / 60, bu.world.debris.body); bu.U.uTime.value += 1 / 60; };
    for (let k = 0; k < +secs * 60; k++) step();
    g.camYaw += +yaw; for (let k = 0; k < 40; k++) { step(); bu.draw(1 / 60); }
    return { id, form: g.tornado.kind, shape: g.truth.id, mood: g.mission.mood, place: bu.world.place.id, gap: Math.round(g.truth.gap), rain: +bu.wx.rainAmount.toFixed(2), hail: +bu.wx.hailAmount.toFixed(2), veil: +bu.light.veil.toFixed(2), kmh: Math.round(g.truck.speed * 3.6) };
  }, { id, seed, secs, cam, yaw, place, form, mood });
  await p.screenshot({ path: `tools/shots/${name}-${i}.jpg`, type: 'jpeg', quality: 90 });
  console.log(`${name}-${i} ${run}: ${Object.values(say).join(' ')}`);
}
await b.close();

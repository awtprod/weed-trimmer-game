// Pictures out of ordinary runs, nothing staged: a mission as the player gets it, with its own storm, sky, weather and surprises, driven by the scripted driver, panels and all.
// node tools/real.mjs <name> <mission:seed[:seconds[:camera[:yaw[:event@second]]]]>…   writes tools/shots/<name>-<n>.jpg, or with several moments, as 2+5+9, <name>-<n>-<moment>.jpg. The same seed gives the same run. --bare leaves the panels out.  SIZE=1600x900  Q=high|medium|low  URL=…  LIMIT=place, or place@form@mood
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
const bare = process.argv.includes('--bare'), [name = 'real', ...runs] = process.argv.slice(2).filter((a) => !a.startsWith('--')), [width, height] = (process.env.SIZE || '1600x900').split('x').map(Number), [place, form, mood] = (process.env.LIMIT || '').split('@');
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width, height } });
let bad = 0;
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/ReadPixels|GL Driver/.test(m.text()) && bad++ < 6) console.log(`[${m.type()}]`, m.text().slice(0, 900)); });
await p.addInitScript((q) => { localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: q })); let s = 7; Math.random = () => (s = (s * 16807) % 2147483647) / 2147483647; window.reseed = (n) => (s = n); }, process.env.Q || 'high');
await p.goto((process.env.URL || 'http://127.0.0.1:5199/') + '?manual'); await p.waitForFunction(() => window.bu, null, { timeout: 90000 });
await p.addScriptTag({ content: readFileSync(new URL('./driver.js', import.meta.url), 'utf8') });
await p.addStyleTag({ content: `#boot, #menu${bare ? ', #hud' : ''} { display: none !important }` });
for (const [i, run] of runs.entries()) {
  const [id, seed = '1', secs = '14', cam = 'chase', yaw = '0', ev = ''] = run.split(':');
  const moments = secs.split('+').map(Number);
  for (const [k, at] of moments.entries()) {
  const say = await p.evaluate(({ id, seed, secs, cam, yaw, place, form, mood, from, ev }) => {
    const g = bu.game; if (from === null) {
    reseed(+seed * 7919 + 13); g.want = { ...(place && { place }), ...(form && { form }), ...(mood && { mood }) }; g.vary = true; bu.menu.h.play(bu.missions.find((m) => m.id === id)); bu.scale = 1; g.openT = 9; document.getElementById('hud').hidden = false;
    g.mode = cam; drive('good'); g.camYaw += +yaw; window.lived = 0; }
    const [what, when] = ev.split('@');
    const step = () => { if (what && lived <= +when && (lived += 1 / 60) > +when) { g.surprises.list.unshift(what); g.surprises.wait = 0; } g.truck.health = Math.max(g.truck.health, 60); g.update(1 / 60); bu.world.storm(1 / 60); bu.world.debris.update(1 / 60); bu.world.timber.update(1 / 60, bu.world.debris.body); bu.U.uTime.value += 1 / 60; };
    const n = Math.max(0, Math.round((secs - (from ?? 0)) * 60)), d = Math.min(n, 40); for (let k = 0; k < n; k++) { step(); if (k >= n - d) bu.draw(1 / 60); }
    return { id, form: g.tornado.kind, shape: g.truth.id, mood: g.mission.mood, place: bu.world.place.id, gap: Math.round(g.truth.gap), rain: +bu.wx.rainAmount.toFixed(2), hail: +bu.wx.hailAmount.toFixed(2), veil: +bu.light.veil.toFixed(2), layers: Object.values(g.tornado.layers ?? {}).map((v) => v.toFixed(2)).join('/'), kmh: Math.round(g.truck.speed * 3.6) };
  }, { id, seed, secs: at, cam, yaw, place, form, mood, ev, from: k ? moments[k - 1] : null });
  await p.screenshot({ path: `tools/shots/${name}-${i}${moments.length > 1 ? `-${k}` : ''}.jpg`, type: 'jpeg', quality: 90 });
  console.log(`${name}-${i} ${run} @${at}: ${Object.values(say).join(' ')}`);
  }
}
await b.close();

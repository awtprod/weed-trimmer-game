// Looks round the way a player does: mouse held by the game, mouse dragged, a finger, keys, in every camera; then lets go and drives, which must not move the view, and has
// it look straight ahead again. node tools/look.mjs
import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
let bad = 0; const errs = [], ok = (n, v, d = '') => { console.log(v ? 'ok  ' : 'FAIL', n, d); if (!v) bad++; };
const open = async (o) => {
  const c = await b.newContext({ viewport: { width: 960, height: 540 }, ...o }), p = await c.newPage(); p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript(() => { if (!localStorage.getItem('back-up-save')) localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'low' })); });
  await p.goto(process.env.URL || 'http://127.0.0.1:5199/'); await p.waitForFunction(() => window.bu, null, { timeout: 45000 }); return p;
};
const yaw = (p) => p.evaluate(() => { const d = bu.game.cam.getWorldDirection(new bu.THREE.Vector3()), f = bu.game.truck.forward(new bu.THREE.Vector3()); let a = Math.atan2(d.x, d.z) - Math.atan2(f.x, f.z); a = Math.atan2(Math.sin(a), Math.cos(a)); return [a, Math.asin(d.y), bu.input.look.x, bu.input.look.y].map((v) => +v.toFixed(2)); });
const gap = (a, c) => Math.abs(Math.atan2(Math.sin(a - c), Math.cos(a - c)));
{
  const p = await open({}); await p.click('[data-do=play]'); await p.waitForFunction(() => bu.game.phase === 'play' && bu.game.openT > 3.05, null, { timeout: 30000 }); await p.evaluate(() => setInterval(() => { const g = bu.game, T = g.tornado, t = g.truck.p; T.chase = null; T.aim = null; if (Math.hypot(T.x - t.x, T.z - t.z) < 500) { const f = g.truck.forward(new bu.THREE.Vector3()); T.x = t.x + f.x * 600; T.z = t.z + f.z * 600; } g.truck.health = 100; }, 100));
  ok('the game takes the mouse', await p.evaluate(() => !!document.pointerLockElement));
  await p.mouse.move(480, 270); await p.evaluate(() => bu.input.recentre());
  for (let i = 0; i < 3; i++) {
    const mode = await p.evaluate(() => bu.game.mode), a = await yaw(p);
    for (let k = 1; k <= 8; k++) await p.mouse.move((i % 2 ? 800 - k * 40 : 480 + k * 40), 270 - k * 4);  await p.waitForTimeout(500);
    const c = await yaw(p); ok(`${mode}: mouse turns the view`, gap(a[0], c[0]) > 0.25, `${a} -> ${c}`); // the second time it has only half as far to go
    if (i === 0) {
      await p.waitForTimeout(1500); const d = await yaw(p); ok('it stays put while the truck stands still', gap(c[0], d[0]) < 0.05, String(d));
      await p.keyboard.down('KeyS'); await p.waitForTimeout(6000); const e = await yaw(p); ok('it stays where it was left while driving', e[2] === c[2] && e[3] === c[3] && gap(c[0], e[0]) < 0.25, String(e));
      await p.keyboard.press('KeyV'); await p.waitForTimeout(900); const v = await yaw(p); ok('V looks straight ahead again', !v[2] && !v[3] && Math.abs(v[0]) < 0.2, String(v)); await p.keyboard.up('KeyS');
      for (let k = 1; k <= 4; k++) await p.mouse.move(800 - k * 40, 238 + k * 4); await p.waitForTimeout(200); const m = await yaw(p); await p.mouse.click(640, 254, { button: 'middle' }); await p.waitForTimeout(900); const w = await yaw(p); ok('so does the wheel button', Math.abs(m[2]) > 0.1 && !w[2] && !w[3], `${m} -> ${w}`);
    }
    await p.keyboard.down('KeyJ'); await p.waitForTimeout(700); await p.keyboard.up('KeyJ'); const f = await yaw(p); ok(`${mode}: J turns it to the left`, f[2] < (i ? c[2] : 0) - 0.5, String(f));
    await p.keyboard.press('KeyC'); await p.waitForTimeout(400);
  }
  await p.evaluate(() => document.exitPointerLock()); await p.waitForTimeout(400); ok('letting go of the mouse pauses', (await p.evaluate(() => bu.game.phase)) === 'paused' || !!(await p.$('[data-do=resume]')));
  await p.click('[data-do=resume]'); await p.waitForTimeout(400); ok('carrying on takes it again, or dragging works', (await p.evaluate(() => bu.game.phase)) === 'play');
  await p.close();
}
{
  const p = await open({ hasTouch: true, isMobile: true, viewport: { width: 844, height: 390 } }); await p.tap('[data-do=play]'); await p.waitForFunction(() => bu.game.phase === 'play' && bu.game.openT > 3.05, null, { timeout: 30000 }); await p.evaluate(() => setInterval(() => { const g = bu.game, T = g.tornado, t = g.truck.p; T.chase = null; T.aim = null; if (Math.hypot(T.x - t.x, T.z - t.z) < 500) { const f = g.truck.forward(new bu.THREE.Vector3()); T.x = t.x + f.x * 600; T.z = t.z + f.z * 600; } g.truck.health = 100; }, 100));
  const s = await p.context().newCDPSession(p), t = (type, pts) => s.send('Input.dispatchTouchEvent', { type, touchPoints: pts }), a = await yaw(p);
  await t('touchStart', [{ x: 420, y: 150, id: 1 }]); for (let k = 1; k <= 8; k++) { await t('touchMove', [{ x: 420 - k * 18, y: 150, id: 1 }]); await p.waitForTimeout(30); } await p.waitForTimeout(300); const c = await yaw(p); await t('touchEnd', []);
  ok('a finger drags the view', gap(a[0], c[0]) > 0.3, `${a} -> ${c}`); for (let k = 0; k < 2; k++) { await t('touchStart', [{ x: 420, y: 150, id: 1 }]); await t('touchEnd', []); await p.waitForTimeout(90); } await p.waitForTimeout(900); const e = await yaw(p); ok('two quick taps look straight ahead again', !e[2] && !e[3], String(e)); ok('no mouse hold on a phone', await p.evaluate(() => !document.pointerLockElement)); await p.screenshot({ path: 'tools/shots/look-touch.png' }); await p.close();
}
ok('no errors', !errs.length, errs.join('; ').slice(0, 300)); await b.close(); process.exitCode = bad ? 1 : 0;

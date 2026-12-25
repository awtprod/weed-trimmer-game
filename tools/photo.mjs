// Photo mode as a player meets it: T while driving, walk, blur the background, save, leave, carry on. node tools/photo.mjs
// A third number in SIZE is how many pixels the screen has to a point. The game is then made to draw a smaller picture, as it does on such screens, and the saved one is to be whole all the same.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const [width, height, dots = 1] = (process.env.SIZE ?? '1280x720').split('x').map(Number), url = process.env.URL || 'http://127.0.0.1:5199/', touch = !!process.env.TOUCH;
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const c = await b.newContext({ viewport: { width, height }, deviceScaleFactor: dots, acceptDownloads: true, hasTouch: touch, isMobile: touch }), p = await c.newPage();
let bad = 0; const ok = (t, v, x = '') => { console.log(v ? 'ok  ' : 'FAIL', t, x); if (!v) bad++; };
p.on('pageerror', (e) => { ok('no script errors', false, e.stack?.slice(0, 500)); });
p.on('console', (m) => { if (m.type() === 'error') ok('no console errors', false, m.text().slice(0, 900)); });
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'high', place: 'mulch', form: 'classic' })));
await p.goto(url); await p.waitForSelector('[data-do=play]', { timeout: 60000 }); await p.click('[data-do=play]');
await p.waitForFunction(() => !document.getElementById('hud').hidden, null, { timeout: 60000 });
if (dots > 1) await p.evaluate(() => { if (window.bu) { bu.pace.locked = true; bu.pace.scale = 0.7; bu.pace.change(); } });
const shot = (n) => p.screenshot({ path: `tools/shots/photo-${n}.png` });
if (!touch) await p.keyboard.down('KeyS'); await p.waitForTimeout(7000); await shot('drive');
if (touch) { await p.evaluate(() => window.bu?.game.onPhoto()); } else { await p.keyboard.up('KeyS'); await p.keyboard.press('KeyT'); }
await p.waitForTimeout(700);
ok('T opens the camera', await p.isVisible('#photo .tray')); ok('the driving display is away', await p.evaluate(() => document.getElementById('hud').hidden)); await shot('open');
const at = () => p.evaluate(() => window.bu ? [...bu.game.cam.position.toArray(), bu.game.cam.fov, bu.game.truck.p.x] : null);
const a0 = await at();
if (!touch) { await p.keyboard.down('KeyA'); await p.waitForTimeout(900); await p.keyboard.up('KeyA'); await p.keyboard.down('KeyQ'); await p.waitForTimeout(300); await p.keyboard.up('KeyQ'); }
await p.mouse.move(width / 2, height / 3); await p.mouse.down(); await p.mouse.move(width / 2 - 90, height / 3 - 20, { steps: 5 }); await p.mouse.up();
const a1 = await at(); if (a0 && !touch) ok('walking moves the camera, not the truck', Math.hypot(a0[0] - a1[0], a0[2] - a1[2]) > 1 && a0[4] === a1[4]);
await p.locator('#ph-ap').fill('0.6'); await p.waitForTimeout(500); await shot('blur');
await p.locator('#ph-film').selectOption('print'); await p.locator('#ph-ap').fill('0'); await p.waitForTimeout(300);
const [d] = await Promise.all([p.waitForEvent('download', { timeout: 15000 }), p.click('[data-a=save]')]); await d.saveAs('tools/shots/photo-saved.png');
const png = fs.readFileSync('tools/shots/photo-saved.png'); ok('the picture is saved full size', png.readUInt32BE(16) >= width && png.length > 200000, `${d.suggestedFilename()} ${png.readUInt32BE(16)}x${png.readUInt32BE(20)} ${(png.length / 1e6).toFixed(1)} MB`);
await p.click('[data-a=bare]'); ok('controls hide', !(await p.isVisible('#photo .tray'))); if (touch) await p.touchscreen.tap(width / 2, height / 2); else await p.keyboard.press('KeyH'); await p.waitForTimeout(100); ok('and come back', await p.isVisible('#photo .tray'));
if (touch) await p.click('[data-a=close]'); else await p.keyboard.press('Escape'); await p.waitForTimeout(300);
ok('leaving returns to the pause sign', await p.isVisible('[data-do=resume]')); await p.click('[data-do=photo]'); await p.waitForTimeout(200); ok('it opens from the pause sign too', await p.isVisible('#photo .tray')); await p.click('[data-a=close]'); await p.click('[data-do=resume]');
const t0 = await at(); if (!touch) await p.keyboard.down('KeyS'); await p.waitForTimeout(2500); const t1 = await at(); if (t0 && !touch) ok('the game carries on', Math.abs(t0[4] - t1[4]) > 1 || (await p.evaluate(() => bu.game.phase)) !== 'paused'); ok('the display is back', !(await p.evaluate(() => document.getElementById('hud').hidden))); await shot('after');
await b.close(); console.log(bad ? `${bad} failed` : 'all ok'); process.exit(bad ? 1 : 0);

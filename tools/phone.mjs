// Plays a built game the way a phone does: a touch screen, a phone's name and its own first start. Pictures of the title, the how-to and the drive, in both directions.
// node tools/phone.mjs <address of a built game> <name for the pictures> [seconds to drive]
import { chromium } from 'playwright-core';
const [url, name, secs = '8'] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const c = await b.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
const p = await c.newPage(); let bad = 0, got = 0;
p.on('pageerror', (e) => { bad++; console.log('[pageerror]', e.message); });
p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/ReadPixels/.test(m.text())) { bad++; console.log(`[${m.type()}]`, m.text().slice(0, 300)); } });
p.on('response', async (r) => { if (r.status() >= 400) { bad++; console.log(r.status(), r.url()); } got += +(r.headers()['content-length'] ?? 0); });
const shot = (n) => p.screenshot({ path: `tools/shots/phone-${name}-${n}.jpg`, type: 'jpeg', quality: 88, scale: 'css' });
const t0 = Date.now();
await p.goto(url); await p.locator('[data-do=play]').waitFor({ timeout: 60000 });
const title = Date.now() - t0; await p.waitForTimeout(700); await shot('title');
await p.locator('[data-do=play]').tap(); await p.waitForTimeout(400); await shot('how');
const t1 = Date.now(); await p.locator('[data-do=go]').tap();
await p.waitForFunction(() => document.getElementById('boot').classList.contains('gone') && !document.getElementById('hud').hidden, null, { timeout: 60000 });
const drive = Date.now() - t1;
// A thumb on "Back up", as the game sees it.
const press = (on) => p.evaluate((on) => document.querySelector('#pads .gas').dispatchEvent(new PointerEvent(on ? 'pointerdown' : 'pointerup', { bubbles: true, pointerId: 7, pointerType: 'touch' })), on);
await press(true);
const frames = await p.evaluate((ms) => new Promise((d) => { let n = 0; const t = performance.now(), f = (q) => { n++; q - t < ms ? requestAnimationFrame(f) : d(Math.round((n * 1000) / (q - t))); }; requestAnimationFrame(f); }), +secs * 1000);
await shot('drive');
const hud = (await p.locator('#hud').innerText()).replace(/\s+/g, ' ').slice(0, 90);
await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(1200); await shot('upright');
console.log(JSON.stringify({ name, title, drive, frames, touch: await p.evaluate(() => document.body.classList.contains('touch')), booting: await p.evaluate(() => sessionStorage.getItem('back-up-booting')), quality: await p.evaluate(() => JSON.parse(localStorage.getItem('back-up-save') ?? '{}').quality), bad, hud }));
await b.close();

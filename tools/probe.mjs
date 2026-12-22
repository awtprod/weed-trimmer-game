// Runs a snippet inside the game page: node tools/probe.mjs '<async js body using bu>' [screenshot.png]
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
const [width, height] = (process.env.SIZE ?? '1280x720').split('x').map(Number);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan', '--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage({ viewport: { width, height } });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 900)));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true })));
await p.goto('http://127.0.0.1:5199/?manual');
await p.waitForFunction(() => window.bu, null, { timeout: 45000 });
console.log(await p.evaluate(`(async () => { const g = bu.game; const start = (id) => bu.menu.h.play(bu.missions.find((m) => m.id === id)); ${readFileSync('tools/bot.js', 'utf8')} ${process.argv[2]} })()`));
if (process.argv[3]) { await p.waitForTimeout(200); await p.screenshot({ path: process.argv[3] }); }
await b.close();

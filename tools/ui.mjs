// Walks the menus with real clicks and keys at one window size. SIZE=390x844 node tools/ui.mjs <prefix>
import { chromium } from 'playwright-core';
const [width, height] = (process.env.SIZE ?? '1280x720').split('x').map(Number);
const pre = process.argv[2];
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const ctx = await b.newContext({ viewport: { width, height }, hasTouch: width < 900 });
const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
p.on('console', (m) => m.type() === 'error' && console.log('[error]', m.text().slice(0, 300)));
await p.goto(process.env.URL || 'http://127.0.0.1:5199/');
await p.waitForSelector('[data-do=play]', { timeout: 45000 });
await p.waitForTimeout(1500);
let n = 0;
const snap = async (w) => {
  const o = await p.evaluate(() => {
    const bad = [];
    for (const e of document.querySelectorAll('#menu button, #menu dd, #menu p, #menu h2, #menu h3, #hud > *')) {
      if (!e.offsetParent && getComputedStyle(e).position !== 'fixed') continue;
      const r = e.getBoundingClientRect();
      if (r.width && (r.left < -2 || r.right > innerWidth + 2)) bad.push(`${e.id || e.className || e.tagName}:${Math.round(r.left)}..${Math.round(r.right)}`);
    }
    return { bad, scroll: document.querySelector('#menu').scrollHeight, h: innerHeight, focus: document.activeElement?.textContent?.trim().slice(0, 24) };
  });
  console.log(w, JSON.stringify(o));
  await p.screenshot({ path: `tools/shots/${pre}-${n++}.png` });
};
await snap('title');
await p.click('[data-do=pick]');
await p.click('[data-id=cows]');
await snap('pick');
await p.click('[data-do=back]');
await p.click('[data-do=garage]');
await snap('garage');
await p.keyboard.press('Escape');
await p.click('[data-do=set]');
await snap('settings');
await p.click('[data-do=credits]');
await snap('credits');
await p.keyboard.press('Escape');
await p.click('[data-do=back]');
await p.click('[data-do=play]');
await snap('help');
await p.click('[data-do=go]');
if (width < 900) await p.evaluate(() => { document.body.classList.add('touch'); dispatchEvent(new Event('resize')); bu.input.usingTouch = true; bu.input.touch.gas = true; });
else await p.keyboard.down('KeyS');
await p.waitForTimeout(4000);
await snap('play');
await p.keyboard.press('Escape');
await p.waitForTimeout(300);
await snap('pause');
await p.keyboard.press('Escape');
await p.waitForTimeout(500);
console.log('resumed', await p.evaluate(() => bu.game.phase));
await b.close();

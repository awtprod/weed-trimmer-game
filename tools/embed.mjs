// Unzips the public package and plays it inside a page on another origin, the way itch.io hosts games.
import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bu-embed-'));
execFileSync('python3', ['-I', '-c', 'import sys,zipfile; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])', 'release/back-up-web.zip', root]);
const T = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', json: 'application/json', mp3: 'audio/mpeg', woff2: 'font/woff2' };
const game = http.createServer((q, s) => {
  const f = path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/^\/html\/123\//, ''));
  if (!q.url.startsWith('/html/123/') || !f.startsWith(root) || !fs.existsSync(f)) { console.log('404', q.url); s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': T[f.split('.').pop()] ?? 'application/octet-stream' });
  fs.createReadStream(f).pipe(s);
}).listen(5311, '127.0.0.1');
const host = http.createServer((_, s) => { s.writeHead(200, { 'content-type': 'text/html' }); s.end('<body style="margin:0"><iframe width=1280 height=720 frameborder=0 allow="autoplay; fullscreen; gamepad" sandbox="allow-scripts allow-same-origin allow-pointer-lock allow-popups" src="http://127.0.0.1:5311/html/123/index.html"></iframe>'); }).listen(5312, '127.0.0.1');
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('pageerror', (e) => console.log('[pageerror]', e.message));
p.on('console', (m) => m.type() === 'error' && console.log('[error]', m.text().slice(0, 300)));
await p.goto('http://localhost:5312/');
const f = p.frameLocator('iframe');
await f.locator('[data-do=play]').waitFor({ timeout: 50000 });
await p.waitForTimeout(1000);
await f.locator('[data-do=play]').click();
await f.locator('[data-do=go]').click();
await p.keyboard.down('KeyS');
await p.waitForTimeout(7000);
await p.screenshot({ path: 'tools/shots/embed.png' });
console.log('hud:', (await f.locator('#hud').innerText()).replace(/\s+/g, ' ').slice(0, 160));
await b.close(); game.close(); host.close();
fs.rmSync(root, { recursive: true });

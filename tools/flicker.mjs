// How much the picture shimmers and how sharp it is, as somebody with a 2x screen sees it. Every frame is compared with a very fine drawing of the same moment:
// "flicker" is how much more it changes from one frame to the next than it should, "error" how far off it is, both in 1/255ths and by part of the picture; "pops" is the share of
// pixels that jump when they should not. Soft detail that moves counts as error, not as flicker.
// node tools/flicker.mjs [tag] [scene,scene…]   SIZE=1400x700  Q=high@0.85 (quality @ picture size)   LIMIT=frames measured
// Scenes: title creep drive look still cab weed hands glass road rain night dust trailer, gale and lines with the storm right beside the road, and fell bits hail pellets folk herd probe cars whip cut for what might leave a trail.
// A third number in SIZE is how many pixels the screen has to a point. "moves by itself" is how much the fine drawing changes. --at=600 measures as if the game had been running that many seconds.
// --out=1.25 shows the picture at another size (pixels to a point), --lod=0 pins how sharp textures are read. --dry saves no pictures. --try="this=>that" changes a line of the shader that gathers the picture (render/steady.ts) before measuring.
// --heat=40 brings out the last faint flicker in the heat map (5 is usual). --js="…" runs something in the game first. --strip=1230,790,140,80 also saves the last six pictures of one place (left, top, width, height on a 2800x1400 screen) in a row, above the fine drawings of them.
import { chromium } from 'playwright-core';
import { readFileSync, writeFileSync } from 'node:fs';
const [tag = 'now', which = 'title,creep,drive,look', ...flags] = process.argv.slice(2);
const [width, height, dpr = 2] = (process.env.SIZE || '1400x700').split('x').map(Number), [quality, scale] = (process.env.Q || 'high@0.85').split('@'), N = +(process.env.LIMIT || 20);
const save = (name, url) => writeFileSync(`tools/shots/flick-${tag}-${name}.png`, Buffer.from(url.split(',')[1], 'base64'));
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const c = await b.newContext({ viewport: { width, height }, deviceScaleFactor: dpr }), p = await c.newPage(); let n = 0;
p.on('pageerror', (e) => console.log('ERR', e.stack?.slice(0, 700)));
p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !m.text().includes('ReadPixels') && n++ < 4) console.log(`[${m.type()}]`, (m.text().match(/ERROR:.*/g)?.slice(0, 6).join(' | ') ?? m.text()).slice(0, 900)); });
// Chance is the same every time, so that two versions of the game are measured on the same scene.
await p.addInitScript((q) => { let s = 7; Math.random = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646; window.again = () => (s = 7); localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: q, place: 'pines' })); }, quality);
await p.goto((process.env.URL || 'http://127.0.0.1:5199/') + '?manual'); await p.waitForFunction(() => window.bu, null, { timeout: 90000 });
await p.addScriptTag({ content: readFileSync('tools/driver.js', 'utf8') });
await p.evaluate(({ W, H, scale }) => {
  const T = bu.THREE, r = bu.r, view = bu.view, g = bu.game, gl = r.getContext(), View = view.constructor; bu.scale = scale;
  const wire = (bu.world.wires.mesh ?? bu.world.wires).material.uniforms.uView.value;
  const tri = new T.BufferGeometry(); tri.setAttribute('position', new T.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); tri.setAttribute('uv', new T.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
  const pass = (frag, u, blend) => { const m = new T.ShaderMaterial({ glslVersion: T.GLSL3, vertexShader: 'out vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: 'precision highp float; in vec2 v; out vec4 o;' + frag, uniforms: u, depthTest: false, depthWrite: false, blending: blend ? T.CustomBlending : T.NoBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor, blendSrcAlpha: T.OneFactor, blendDstAlpha: T.OneFactor, transparent: !!blend });
    const s = new T.Scene(), q = new T.Mesh(tri, m), cam = new T.Camera(); q.frustumCulled = false; s.add(q); return (t) => { r.setRenderTarget(t); r.render(s, cam); }; };
  const rt = (w, h, type = T.HalfFloatType) => new T.WebGLRenderTarget(w, h, { type, depthBuffer: false, minFilter: T.LinearFilter, magFilter: T.LinearFilter });
  const cw = r.domElement.width, ch = r.domElement.height;
  const Is = [0, 1].map(() => rt(cw, ch, T.UnsignedByteType)), One = rt(W, H, T.UnsignedByteType), Sums = [rt(W, H), rt(W, H)], Acc = rt(W, H, T.FloatType), Reg = rt(W, H, T.UnsignedByteType);
  const U0 = { a: { value: null }, b: { value: null }, a0: { value: null }, b0: { value: null }, px: { value: new T.Vector2(1 / W, 1 / H) }, d: { value: null }, k: { value: 1 }, inv: { value: new T.Matrix4() }, own: { value: [new T.Matrix4(), new T.Matrix4()] }, size: { value: [new T.Vector3(), new T.Vector3()] }, cam: { value: new T.Vector3() } };
  const add = pass('uniform sampler2D a; uniform float k; void main(){ o = texture(a, v) * k; }', U0, true), copy = pass('uniform sampler2D a; uniform float k; void main(){ o = vec4(texture(a, v).rgb * k, 1.0); }', U0);
  // What the fine drawing does at a point or right beside it is allowed.
  const acc = pass(`uniform sampler2D a; uniform sampler2D b; uniform sampler2D a0; uniform sampler2D b0; uniform vec2 px; float y(vec3 c){ return dot(abs(c), vec3(0.3, 0.5, 0.2)); } float t(vec2 e){ vec2 u = v + e * px; return y(texture(b, u).rgb - texture(b0, u).rgb); }
    void main(){ vec3 n = texture(a, v).rgb; float x = max(0.0, y(n - texture(a0, v).rgb) - max(t(vec2(0.0)), max(max(t(vec2(1.5, 1.5)), t(vec2(-1.5, 1.5))), max(t(vec2(1.5, -1.5)), t(vec2(-1.5)))))); o = vec4(x, y(n - texture(b, v).rgb), step(0.07, x), t(vec2(0.0))); }`, U0, true);
  const region = pass(`uniform sampler2D d; uniform mat4 inv; uniform mat4 own[2]; uniform vec3 size[2]; uniform vec3 cam; void main(){ float z = texture(d, v).r; vec4 w = inv * vec4(v * 2.0 - 1.0, z * 2.0 - 1.0, 1.0); w /= w.w; float k = z >= 1.0 ? 3.0 : distance(w.xyz, cam) < 35.0 ? 1.0 : 2.0;
    for (int i = 0; i < 2; i++){ vec3 q = abs((own[i] * w).xyz) - size[i]; if (z < 1.0 && max(q.x, max(q.y, q.z)) < 0.0) k = 0.0; } o = vec4(k / 255.0, 0.0, 0.0, 1.0); }`, U0);
  const truth = new View(r, { ...view.opts, steady: false, samples: 4, ao: 8, ssr: true, skySteps: 14, funnelSteps: 34, atmosScale: 0.42, rays: 0.62 }); truth.resize(W, H);
  const F = view.pFinal.u; if (F.uGrain) F.uGrain.value = 0; else for (const x of [view, truth]) { x.pFinal.mat.fragmentShader = x.pFinal.mat.fragmentShader.replace('(0.014 + uNight * 0.03)', '0.0'); x.pFinal.mat.needsUpdate = true; }
  const prev = new T.Matrix4(), now = new T.Matrix4(), BOX = [new T.Matrix4().makeTranslation(0, 1.08, -0.05), new T.Matrix4().makeTranslation(0, 1.75, 0)];
  const png = (t, w, h) => { const px = new Uint8Array(w * h * 4); r.readRenderTargetPixels(t, 0, 0, w, h, px); const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const x = cv.getContext('2d'), im = x.createImageData(w, h); for (let y = 0; y < h; y++) im.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4); for (let i = 3; i < im.data.length; i += 4) im.data[i] = 255; x.putImageData(im, 0, 0); return cv.toDataURL('image/png'); };
  /** One moment, drawn very finely into Sum. */
  const fine = (Sum, K = 4) => {
    // The small picture was drawn last, and with it only the ground that is in view there.
    bu.world.focus(g.cam.position);
    const cam = g.cam, look = bu.light.mood.look, e = cam.projectionMatrix.elements, w0 = wire.x, h0 = wire.y, t0 = bu.U.uTime.value; wire.set(W, H); r.shadowMap.needsUpdate = false; const had = bu.world.scene.matrixWorldAutoUpdate; cam.updateProjectionMatrix(); now.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    const f = truth.pFinal.u; for (const q of ['uShutter', 'uOwn', 'uOwnSize', 'uLens', 'uShake']) f[q].value = F[q].value; f.uSharp.value = 0; if (f.uGrain) f.uGrain.value = 0;
    r.setRenderTarget(Sum); r.setClearColor(0, 0); r.clear(true, false, false);
    for (let k = 0; k < K; k++) { cam.updateProjectionMatrix(); e[8] += (((k * 0.618 + 0.11) % 1) - 0.5) * 2 / W; e[9] += ((k + 0.5) / K - 0.5) * 2 / H; cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert(); truth.wantBack = view.wantBack; truth.render(bu.world.scene, bu.wx.scene, cam); truth.before.copy(prev); bu.U.uTime.value = t0 + k * 0.0037; truth.present(look, null, One); bu.U.uTime.value = t0; U0.a.value = One.texture; U0.k.value = 1 / K; add(Sum); }
    cam.updateProjectionMatrix(); prev.copy(now); wire.set(w0, h0); void had;
  };
  const mine = (t) => view.present(bu.light.mood.look, null, t);
  const snip = (t, at) => { const [x, y, w, h] = at.map((q) => Math.round((q * t.width) / 2800)), px = new Uint8Array(w * h * 4), cv = document.createElement('canvas'); cv.width = w; cv.height = h; r.readRenderTargetPixels(t, x, t.height - y - h, w, h, px); const c = cv.getContext('2d'), im = c.createImageData(w, h); for (let j = 0; j < h; j++) im.data.set(px.subarray((h - 1 - j) * w * 4, (h - j) * w * 4), j * w * 4); for (let j = 3; j < im.data.length; j += 4) im.data[j] = 255; c.putImageData(im, 0, 0); return cv; };
  let strip = null;
  window.fl = {
    measure(step, N, warm) {
      const DT = 1 / 60; for (let i = 0; i < warm; i++) { step(); bu.draw(DT); } prev.multiplyMatrices(g.cam.projectionMatrix, g.cam.matrixWorldInverse); r.setRenderTarget(Acc); r.clear(true, false, false); for (let i = 0; i < 14; i++) { step(); bu.draw(DT); fine(Sums[0], 1); }
      for (let i = 0; i <= N; i++) { step(); bu.draw(DT); const k = i & 1; mine(Is[k]); fine(Sums[k]); if (i) { U0.a.value = Is[k].texture; U0.a0.value = Is[1 - k].texture; U0.b.value = Sums[k].texture; U0.b0.value = Sums[1 - k].texture; acc(Acc); }
        if (window.STRIP && i > N - 6) { const at = STRIP, w = Math.min(420, 1900 / 6), h = (w * at[3]) / at[2], n = i - N + 5; strip ??= Object.assign(document.createElement('canvas'), { width: w * 6, height: h * 2 + 6 }); const c = strip.getContext('2d'); c.imageSmoothingEnabled = false; U0.a.value = Sums[k].texture; U0.k.value = 1; copy(One); c.drawImage(snip(Is[k], at), n * w, 0, w - 4, h); c.drawImage(snip(One, at), n * w, h + 6, w - 4, h); }
        if (i === N >> 1) { U0.d.value = truth.scene.depthTexture; U0.inv.value.multiplyMatrices(g.cam.projectionMatrix, g.cam.matrixWorldInverse).invert(); U0.cam.value.copy(g.cam.position); U0.own.value[0].copy(g.hero.root.matrixWorld).multiply(BOX[0]).invert(); U0.own.value[1].copy(g.trailer.group.matrixWorld).multiply(BOX[1]).invert(); U0.size.value[0].set(1.45, 2.11, 3.05); U0.size.value[1].set(...(g.trailer.on ? [2.2, 1.72, 4.2] : [0, 0, 0])); region(Reg); } }
      const A = new Float32Array(W * H * 4), R = new Uint8Array(W * H * 4); r.readRenderTargetPixels(Acc, 0, 0, W, H, A); r.readRenderTargetPixels(Reg, 0, 0, W, H, R);
      const out = [0, 1, 2, 3].map(() => ({ n: 0, f: 0, e: 0, p: 0, m: 0 })), maps = [0, 1].map((c) => { const cv = document.createElement('canvas'); cv.width = W / 2; cv.height = H / 2; const x = cv.getContext('2d'); return { c, cv, x, im: x.createImageData(W / 2, H / 2) }; });
      for (let y = 0, i = 0; y < H; y++) for (let q = 0; q < W; q++, i += 4) { const o = out[R[i]]; o.n++; o.f += A[i]; o.e += A[i + 1]; o.p += A[i + 2]; o.m += A[i + 3]; const j = (((H - 1 - y) >> 1) * (W >> 1) + (q >> 1)) * 4; for (const { c, im: { data } } of maps) { const k = (A[i + c] / N) * 255 * (c ? 3 : window.HEAT ?? 5); data[j] = Math.max(data[j], Math.min(255, k * 1.6)); data[j + 1] = Math.max(data[j + 1], Math.min(255, k * 0.8 - 40)); data[j + 2] = Math.max(data[j + 2], Math.min(255, k * 0.5 - 90)); data[j + 3] = 255; } }
      for (const { x, im } of maps) x.putImageData(im, 0, 0); const all = out.reduce((s, o) => ({ n: s.n + o.n, f: s.f + o.f, e: s.e + o.e, p: s.p + o.p, m: s.m + o.m }), { n: 0, f: 0, e: 0, p: 0, m: 0 });
      const row = (o) => o.n ? { flicker: +((o.f / o.n / N) * 255).toFixed(2), error: +((o.e / o.n / N) * 255).toFixed(2), pops: +((o.p / o.n / N) * 100).toFixed(2), moves: +((o.m / o.n / N) * 255).toFixed(2), share: Math.round((o.n / W / H) * 100) } : null;
      r.setRenderTarget(null); U0.a.value = Sums[N & 1].texture; U0.k.value = 1; copy(One);
      return { heat: maps[0].cv.toDataURL('image/png'), err: maps[1].cv.toDataURL('image/png'), truck: row(out[0]), near: row(out[1]), far: row(out[2]), sky: row(out[3]), all: row(all), size: `${view.w}x${view.h} on ${cw}x${ch}`, img: png(Is[N & 1], cw, ch), fine: png(One, W, H), strip: strip?.toDataURL('image/png') };
    },
    /** Starts a mission at speed or standing, with the storm kept well away and nothing able to end it. */
    go({ mission, place, mood, mode = 'chase', secs = 4, speed = 99, rain, form }) {
      g.want = { place }; g.vary = false; bu.menu.h.play(bu.missions.find((q) => q.id === mission)); document.getElementById('menu').style.display = 'none'; g.openT = 9; if (mood) bu.light.set(mood); if (form) g.tornado.become(form, true, true);
      g.wx.boltEvery = 0; g.wx.strike = () => {}; g.tornado.flicker = 1e9; g.mode = mode; g.camYaw = mode === 'cab' ? 0 : g.truck.heading; drive('good'); const was = bu.input.poll; bu.input.poll = () => { was(); if (g.truck.speed > speed) bu.input.back = 0; if (speed < 0.1) Object.assign(bu.input, { back: 0, brake: 1, steer: 0 }); };
      const tick = (dt = 1 / 60) => { g.truck.health = 100; g.drops?.splice?.(0); if (rain !== undefined) { bu.wx.rainAmount = rain; } bu.U.uFlash.value = 0; g.update(dt); bu.U.uTime.value += dt; if (rain !== undefined) bu.wx.rainAmount = rain; };
      for (let t = 0; t < secs * 60; t++) { tick(); bu.world.storm?.(1 / 60); bu.world.debris.update(1 / 60); } return tick;
    },
    /** From the driver's seat, looking to the right and up by so much, with Weed talking and the wheel going to and fro. */
    seat(x, y) {
      const t = fl.go({ mission: 'backup', place: 'mulch', mode: 'cab', secs: 5, speed: 9 }), was = bu.input.poll; bu.input.poll = () => { was(); bu.input.steer = Math.sin(bu.U.uTime.value * 1.6) * 0.3; };
      Object.defineProperty(bu.voice, 'level', { get: () => 0.5 + 0.5 * Math.sin(bu.U.uTime.value * 9), set() {}, configurable: true });
      return () => { Object.assign(bu.input.look, { x, y }); t(); };
    },
    /** Standing on a road of Mulch with the edge of the core `gap` metres off, so that all there is moves in its wind. */
    beside({ road, s, at, gap = 80 }) {
      const tick = fl.go({ mission: 'backup', place: 'mulch', speed: 0, secs: 0.2 }), t = g.tornado, L = bu.world.land, q = road ? L.roads.at(L.roads.roads.find((r) => r.id === road), s) : { x: at[0], z: at[1], tx: 1, tz: 0 }, x = q.x - q.tz * 1.8, z = q.z + q.tx * 1.8;
      t.live(null); t.chase = null; t.wander = false; t.want = t.strength = 1; t.split = () => {}; g.surprises.update = () => {}; g.skies.update = () => {}; t.morph('stovepipe'); for (const k of Object.keys(t.shape)) if (typeof t.shape[k] === 'number') t.shape[k] = t.target[k];
      g.truck.reset(x, z, Math.atan2(-q.tx, -q.tz)); if (road) g.s = s; const d = gap + t.core, X = x - q.tx * d - q.tz * d * 0.3, Z = z - q.tz * d + q.tx * d * 0.3;
      return () => { t.x = X; t.z = Z; t.aim = { x: X, z: Z, v: 0 }; t.speed = 0; g.phase = 'play'; g.caughtT = 0; tick(); };
    },
  };
}, { W: width * 2, H: height * 2, scale: +scale || 1 });
const SCENES = {
  title: () => { const g = bu.game; g.travel('pines'); g.title(); document.getElementById('menu').style.display = 'none'; g.wx.boltEvery = 0; return [() => { g.update(1 / 60); bu.U.uTime.value += 1 / 60; }, 40]; },
  creep: () => [fl.go({ mission: 'backup', place: 'mulch', speed: 2.2, secs: 5 }), 24],
  drive: () => [fl.go({ mission: 'backup', place: 'pines', secs: 9 }), 24],
  look: () => { const t = fl.go({ mission: 'shot', place: 'flint', speed: 0, secs: 3 }); let a = 0; const c = bu.game.cam, q = new bu.THREE.Quaternion(), Y = new bu.THREE.Vector3(0, 1, 0); return [() => { t(); a += 0.004; const o = bu.game.truck.p.clone().setY(c.position.y); c.position.sub(o).applyAxisAngle(Y, a).add(o); c.quaternion.premultiply(q.setFromAxisAngle(Y, a)); }, 24]; },
  still: () => [fl.go({ mission: 'convoy', place: 'corn', speed: 0, secs: 3 }), 30],
  cab: () => [fl.go({ mission: 'backup', place: 'mulch', mode: 'cab', secs: 6, speed: 9 }), 24],
  weed: () => [fl.seat(1, -0.12), 40],
  hands: () => [fl.seat(0.2, -0.6), 40],
  glass: () => { const t = fl.go({ mission: 'backup', place: 'pines', mode: 'cab', secs: 6, speed: 12, rain: 0.8 }), w = bu.game.shield; w.star(0.3, 0.55, 9); w.star(0.72, 0.4, 22); bu.game.skies.force('pour', 99, true); return [t, 90]; },
  road: () => [fl.go({ mission: 'convoy', place: 'corn', mode: 'road', secs: 6 }), 24],
  rain: () => [fl.go({ mission: 'finale', place: 'mulch', rain: 0.9, secs: 6, speed: 8 }), 24],
  night: () => [fl.go({ mission: 'night', place: 'pines', rain: 0.8, secs: 6 }), 24],
  dust: () => [fl.go({ mission: 'backup', place: 'panhandle', mood: 'dust', secs: 7 }), 24],
  trailer: () => [fl.go({ mission: 'trailer', place: 'caprock', secs: 7 }), 24],
  // Things that could leave a trail: trees going over, hail, a camera thrown round, and one that jumps.
  fell: () => { const t = fl.go({ mission: 'backup', place: 'pines', speed: 0, secs: 3 }), w = bu.world, g = bu.game, c = g.cam.position, d = new bu.THREE.Vector3(); g.cam.getWorldDirection(d); for (const [k, far, side] of [[0, 26, -7], [3, 34, 8], [9, 20, 6], [10, 44, -12]]) { const x = c.x + d.x * far - d.z * side, z = c.z + d.z * far + d.x * side; w.timber.fell({ x, y: w.land.ground(x, z), z, s: 1.1, rot: k, kind: 0, model: k, alive: true }, new bu.THREE.Vector3(-side * 1.6, 0, 7), side > 0 ? 1 : -1); } return [t, 34]; },
  hail: () => { const t = fl.go({ mission: 'backup', place: 'flint', secs: 5, speed: 9 }); bu.game.skies.force('golf', 99, true); return [t, 120]; },
  pellets: () => { const t = fl.go({ mission: 'backup', place: 'flint', secs: 5, speed: 9 }); bu.game.skies.force('cover', 99, true); return [t, 200]; },
  folk: () => { const t = fl.go({ mission: 'backup', place: 'mulch', speed: 0, secs: 3 }), g = bu.game, c = g.cam.position, d = new bu.THREE.Vector3(); g.cam.getWorldDirection(d); g.crowd.clear(); for (let i = 0; i < 14; i++) { const far = 9 + (i % 5) * 4, side = (i - 6.5) * 1.5; g.crowd.add(c.x + d.x * far - d.z * side, c.z + d.z * far + d.x * side); } const A = Math.atan2(-d.z, d.x); return [() => { g.crowd.folk.forEach((f, i) => { if (f.on && i % 3 && f.mode !== 'down') { const h = A + (i % 2) * Math.PI; Object.assign(f, { mode: 'down', at: 0, h, tight: [0, 0], from: { x: f.p.x, z: f.p.z, up: 0 }, path: [{ x: f.p.x + Math.sin(h) * 300, z: f.p.z + Math.cos(h) * 300, up: 0 }] }); } }); t(); }, 20]; },
  herd: () => { const t = fl.go({ mission: 'backup', place: 'flint', speed: 0, secs: 3 }), g = bu.game, c = g.cam.position, d = new bu.THREE.Vector3(); g.cam.getWorldDirection(d); g.cattle.clear(); for (let i = 0; i < 9; i++) { const far = 10 + (i % 3) * 7, side = (i - 4) * 2.4, w = g.cattle.spawn(c.x + d.x * far - d.z * side, c.z + d.z * far + d.x * side); if (i % 2) { w.state = 'air'; w.p.y += 3; w.v.set(-d.z * 6, 9, d.x * 6); w.w.set(1.5, 2, -1); } else { w.state = 'run'; w.t = 9; w.speed = 7; w.heading = Math.atan2(-d.z, d.x); w.q.setFromAxisAngle(new bu.THREE.Vector3(0, 1, 0), w.heading); } } return [t, 14]; },
  // Broken bits hanging in the air close by, turning over slowly and drifting.
  bits: () => { const t = fl.go({ mission: 'backup', place: 'flint', speed: 0, secs: 3 }), T = bu.THREE, W = bu.world.debris, c = bu.game.cam, V = T.Vector3; W.clear(); const f = c.getWorldDirection(new V()), r = new V(-f.z, 0, f.x).normalize(), up = r.clone().cross(f), mine = [];
    [['cyl', [1.5, 1.2, 1.5], '#c9a85a', 8], ['cyl', [0.6, 0.9, 0.6], '#2f5f8a', 0], ['box', [2, 1, 0.03], '#b9bdb9', 4], ['box', [2.6, 0.14, 0.05], '#a58a68', 5], ['cyl', [0.4, 3, 0.4], '#6a5440', 9], ['box', [0.9, 0.9, 0.9], '#cfcabd', 0], ['cyl', [1.2, 2.4, 1.2], '#d9d7cf', 0], ['box', [1.2, 0.8, 0.02], '#d8d4c8', 6]].forEach(([prim, s, col, tex], i) => {
      const at = c.position.clone().addScaledVector(f, 9).addScaledVector(r, ((i % 4) - 1.5) * 3).addScaledVector(up, i < 4 ? 2.6 : 0.4); W.spawn({ prim, tex, size: new V(...s), pos: at, quat: new T.Quaternion().setFromEuler(new T.Euler(0.5, 0.4, 0.55)), color: new T.Color(col), mass: 5, emis: 0 }, new V()); });
    for (const q of W.pieces) if (q.on && q.p.distanceTo(c.position) < 16) mine.push([q, q.w.clone().normalize().multiplyScalar(2.2)]);
    return [() => { t(); mine.forEach(([q, w], i) => { q.v.set(i % 2 ? 0.7 : -0.7, 9.8 / 60, 0); q.w.copy(w); q.rest = 0; }); }, 24]; },
  probe: () => { const t = fl.go({ mission: 'probes', place: 'pines', secs: 5, speed: 9 }); bu.game.dropProbe(); return [t, 16]; },
  cars: () => { const t = fl.go({ mission: 'backup', place: 'mulch', speed: 0, secs: 3 }), g = bu.game, c = g.cam.position, d = new bu.THREE.Vector3(); g.cam.getWorldDirection(d); const cs = g.traffic.cars.filter((q) => q.on).slice(0, 5); cs.forEach((q) => { q.state = 'parked'; }); let a = 0; return [() => { t(); a += 1 / 60; cs.forEach((q, i) => { const far = 12 + i * 16, side = -14 - i * 5 + a * (16 + i * 3); q.p.set(c.x + d.x * far - d.z * side, 0, c.z + d.z * far + d.x * side); q.p.y = bu.world.land.ground(q.p.x, q.p.z); q.group.position.copy(q.p); q.group.rotation.set(0, Math.atan2(-d.z, d.x), 0); q.group.visible = true; }); }, 10]; },
  // The storm right beside the road: the shopping street, and the power line out of town.
  gale: () => [fl.beside({ at: [-30, 0] }), 100],
  lines: () => [fl.beside({ road: 'hwy9', s: 900 }), 100],
  whip: () => { const t = fl.go({ mission: 'shot', place: 'pines', speed: 0, secs: 3 }), c = bu.game.cam, q = new bu.THREE.Quaternion(), Y = new bu.THREE.Vector3(0, 1, 0); let a = 0; return [() => { t(); a += 0.05; const o = bu.game.truck.p.clone().setY(c.position.y); c.position.sub(o).applyAxisAngle(Y, a).add(o); c.quaternion.premultiply(q.setFromAxisAngle(Y, a)); }, 24]; },
  cut: () => { const t = fl.go({ mission: 'backup', place: 'pines', secs: 6 }), c = bu.game.cam; let n = 0; return [() => { t(); if ((n++ >> 2) & 1) { const o = bu.game.truck.p; c.position.set(o.x + 9, o.y + 3, o.z + 9); c.lookAt(o.x, o.y + 1, o.z); } }, 24]; },
};
const at = +(flags.find((f) => f.startsWith('--at='))?.slice(5) ?? 0); if (at) await p.evaluate((t) => { bu.U.uTime.value = t; }, at);
const flag = (n) => { const f = flags.find((q) => q.startsWith(`--${n}=`)); return f ? +f.slice(n.length + 3) : undefined; };
await p.evaluate(({ out, lod }) => {
  if (lod !== undefined) Object.defineProperty(bu.U.uLod, 'value', { get: () => (bu.U.uStep.value.x ? lod : 0), set() {} });
  if (out) { const R = bu.view.resize, P = bu.r.setPixelRatio, k = out / Math.min(devicePixelRatio, bu.r.getPixelRatio()); bu.view.resize = function (w, h, W, H) { return R.call(this, w, h, W * k, H * k); }; bu.r.setPixelRatio = function (q) { return P.call(this, q * k); }; dispatchEvent(new Event('resize')); }
}, { out: flag('out'), lod: flag('lod') });
for (const f of flags) if (f.startsWith('--try=')) await p.evaluate(([a, b]) => { const m = bu.view.steady.pass.mat; if (!m.fragmentShader.includes(a)) throw new Error('not in the shader: ' + a); m.fragmentShader = m.fragmentShader.replace(a, b); m.needsUpdate = true; }, f.slice(6).split('=>'));
for (const f of flags) if (f.startsWith('--js=')) await p.evaluate(f.slice(5));
const place = flags.find((f) => f.startsWith('--strip='))?.slice(8).split(',').map(Number); if (place) await p.evaluate((at) => { window.STRIP = at; }, place);
await p.evaluate((k) => { if (k) window.HEAT = k; }, flag('heat'));
const total = {};
for (const s of which.split(',')) {
  const t0 = Date.now(), r = await p.evaluate(`(() => { again(); const [step, warm] = (${SCENES[s]})(); return fl.measure(step, ${N}, warm); })()`);
  if (r.strip) save(`${s}-strip`, r.strip);
  if (!flags.includes('--dry')) { save(`${s}-heat`, r.heat); save(`${s}-err`, r.err); save(`${s}-img`, r.img); save(`${s}-fine`, r.fine); }
  const f = (o) => (o ? `${String(o.flicker).padStart(5)} ${String(o.error).padStart(5)} ${String(o.pops).padStart(5)}%` : '                   ');
  console.log(s.padEnd(8), r.size, '| all', f(r.all), '| truck', f(r.truck), '| near', f(r.near), '| far', f(r.far), '| sky', f(r.sky), `| moves by itself ${r.all.moves} near ${r.near?.moves ?? 0} | ${((Date.now() - t0) / 1000).toFixed(0)}s`); for (const k of ['all', 'truck', 'near', 'far', 'sky']) if (r[k]) (total[k] ??= []).push(r[k]);
}
const m = (a, k) => (a.reduce((s, q) => s + q[k], 0) / a.length).toFixed(2); console.log('mean    ', Object.entries(total).map(([k, a]) => `${k} flicker ${m(a, 'flicker')} error ${m(a, 'error')} pops ${m(a, 'pops')}%`).join(' | '));
await b.close();

import { GHOSTS } from './render/fine';
import * as THREE from 'three';
import './ui/style.css';
import { Music, Sound } from './audio/engine';
import { Voice } from './audio/voice';
import { loadActorAssets, loadCoreAssets } from './core/assets';
import { Input } from './core/input';
import { firstVisit, load, Quality, store } from './core/save';
import { FaceCam } from './game/facecam';
import * as state from './storm/state';
import { ALL, MISSIONS } from './game/missions';
import { Game, Phase } from './game/game';
import type { Car } from './game/population';
import { guardMaterials } from './render/guard';
import { FLOOR, Pace } from './render/pace';
import { View, ViewOpts } from './render/pipeline';
import { Gauge } from './render/gauge';
import { pose } from './render/pose';
import { warm } from './render/warm';
import { Weather } from './storm/fx';
import { Lighting, Mood } from './storm/moods';
import { buildStormNoise } from './storm/noise';
import { buildNoise3, U } from './storm/shared';
import { Hud } from './ui/hud';
import { Menu } from './ui/menu';
import { Photo } from './ui/photo';
import { loadSurfaces, SURFACE_FILES } from './world/textures';
import { loadTrees } from './world/flora';
import { PLACE_IDS, PlaceId, PLACES } from './world/places';
import { WIRE_VIEW } from './world/parts';
import { World } from './world/world';

/** `ratio` is how finely the scene is drawn against the page, `out` how finely the picture gathered from it is shown. */
interface Tier { tex: number; trees: number; grass: number; shadow: number; fx: number; dist: number; ratio: number; out: number; main: ViewOpts; pip: ViewOpts }
const TIERS: Record<Quality, Tier> = {
  low: { tex: 512, trees: 0.4, grass: 0.18, shadow: 768, fx: 0.35, dist: 850, ratio: 0.72, out: 0.85, main: { steady: true, ao: 0, ssr: false, samples: 0, skySteps: 6, funnelSteps: 16, atmosScale: 0.28, rays: 0.5, bloomLevels: 2, low: true }, pip: { samples: 0, skySteps: 5, funnelSteps: 12, atmosScale: 0.28, bloomLevels: 0, low: true } },
  medium: { tex: 1024, trees: 0.8, grass: 0.6, shadow: 2048, fx: 0.7, dist: 1700, ratio: 1, out: 1.25, main: { steady: true, ao: 6, ssr: true, samples: 0, skySteps: 11, funnelSteps: 28, atmosScale: 0.4, rays: 0.5, bloomLevels: 4 }, pip: { samples: 4, skySteps: 8, funnelSteps: 22, atmosScale: 0.35, bloomLevels: 0 } },
  high: { tex: 1024, trees: 1, grass: 1, shadow: 2048, fx: 1, dist: 2600, ratio: 1, out: 1.5, main: { steady: true, ao: 8, ssr: true, samples: 0, skySteps: 14, funnelSteps: 34, atmosScale: 0.42, rays: 0.5, bloomLevels: 4 }, pip: { samples: 4, skySteps: 8, funnelSteps: 24, atmosScale: 0.4, bloomLevels: 0 } },
  ultra: { tex: 1024, trees: 1.6, grass: 1.5, shadow: 4096, fx: 1.4, dist: 3600, ratio: 1.5, out: 2, main: { steady: true, ao: 12, ssr: true, samples: 0, skySteps: 20, funnelSteps: 52, atmosScale: 0.55, rays: 0.5, bloomLevels: 5 }, pip: { samples: 4, skySteps: 10, funnelSteps: 30, atmosScale: 0.45, bloomLevels: 0 } },
};

/** A phone on low: smaller pictures and shadows than a slow computer gets, and no memory of past pictures. */
const PHONE: Tier = { tex: 256, trees: 0.35, grass: 0.18, shadow: 512, fx: 0.28, dist: 850, ratio: 0.6, out: 0.7, main: { steady: false, ao: 0, ssr: false, samples: 0, skySteps: 6, funnelSteps: 18, atmosScale: 0.3, rays: 0.5, bloomLevels: 1 }, pip: { samples: 0, skySteps: 4, funnelSteps: 10, atmosScale: 0.3, bloomLevels: 0 } };

/** Middles of the truck and the trailer, from their own origins. */
const BOX = [new THREE.Matrix4().makeTranslation(0, 0.9, 0), new THREE.Matrix4().makeTranslation(0, 1.6, 0)];
/** What the truck fills, crew, masts and a cow on the roof included, and what the trailer does. They end a hand's breadth above the road, or its markings would hang about under the bumper. */
const TRUCK_MID = new THREE.Vector3(0, 1.11, -0.05), TRUCK_HALF = new THREE.Vector3(1.45, 2.08, 3.05), TOW_MID = new THREE.Vector3(0, 2.25, 1.4), TOW_HALF = new THREE.Vector3(1.4, 2.19, 3.95), DISH_MID = new THREE.Vector3(0, 0.78, 0.4), DISH_HALF = new THREE.Vector3(1.32, 1.2, 0.9), DRUM_MID = new THREE.Vector3(0, 0.24, 0), DRUM_HALF = new THREE.Vector3(0.88, 0.3, 0.88);
const $ = (id: string) => document.getElementById(id)!;
const boot = async (msg: string, k: number) => {
  $('boot-msg').textContent = msg;
  $('boot-bar').style.width = `${k * 100}%`;
  // Two frames, so the message is on screen before the main thread is busy.
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
};

/** Set for as long as a phone is starting the game. */
const BOOTING = 'back-up-booting';

async function main() {
  guardMaterials();
  // Newer iPads call themselves Macs. `?mobile=1` tries the phone version on a computer.
  const mobile = matchMedia('(pointer: coarse)').matches || /iPhone|iPad|iPod|Android/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) || new URLSearchParams(location.search).get('mobile') === '1';
  const save = load();
  if (mobile) {
    // A phone starts on low, and goes back to low when the last start never got as far as the title: it most likely ran out of memory.
    try {
      if (firstVisit() || sessionStorage.getItem(BOOTING) === '1') save.quality = 'low';
      sessionStorage.setItem(BOOTING, '1');
    } catch {
      save.quality = 'low';
    }
  }
  const phone = mobile && save.quality === 'low';
  // Kick off network fetches immediately so they overlap with WebGL setup and font loading.
  const got = [0, 0];
  const show = () => ($('boot-bar').style.width = `${10 + got[0] * 30 + (got[1] / SURFACE_FILES) * 12}%`);
  const coreP = loadCoreAssets((k) => { got[0] = k; show(); }, mobile);
  const surfP = loadSurfaces(() => { got[1]++; show(); }, mobile);
  const treeP = loadTrees();
  const fontsP = Promise.all(['500', '700', '800', '900'].map((w) => document.fonts.load(`${w} 40px "Overpass Variable"`))).catch(() => undefined);

  const canvas = $('view') as HTMLCanvasElement;
  await boot('Checking the radar', 0.08);
  let r: THREE.WebGLRenderer;
  try {
    r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  } catch {
    $('boot-msg').textContent = 'This browser has no WebGL 2, which the game needs. Turn on hardware acceleration or try another browser.';
    return;
  }
  if (firstVisit() && !mobile) {
    // Guess once from the graphics chip and device class. Settings can change it, and the choice is saved from then on.
    const gl = r.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    const maxTex = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 8192;
    const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
    const cores = navigator.hardwareConcurrency ?? 8;
    const discrete = /rtx|gtx|radeon rx|radeon pro|geforce|quadro|arc\b|apple m[2-9]|apple m1 (pro|max|ultra)|apple gpu/i.test(gpu);
    if (
      maxTex <= 4096 ||
      /swiftshader|llvmpipe|basic render|mali|adreno|powervr|xclipse|intel(?!.*arc)/i.test(gpu) ||
      (!discrete && (mem <= 4 || cores <= 4))
    ) save.quality = 'low';
    else if (/radeon\(?(tm)?\)? (graphics|vega)|apple m1\b(?! (pro|max|ultra))/i.test(gpu)) save.quality = 'medium';
  }
  const tier = phone ? PHONE : TIERS[save.quality];
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    $('boot-msg').textContent = 'The graphics driver dropped out. Reload the page to carry on. Progress is saved.';
    $('boot').classList.remove('gone');
  });
  r.setClearColor(0x000000, 0);
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFShadowMap;
  r.shadowMap.autoUpdate = false;
  r.info.autoReset = false;
  const view = new View(r, { ...tier.main });
  view.ask();
  buildNoise3(r);
  buildStormNoise(r, save.quality === 'low' ? 64 : 128);
  await boot('Loading the truck', 0.1);
  try {
    // Road signs and decals are painted with Overpass Variable, so wait for fonts + core assets together.
    await Promise.all([fontsP, coreP, surfP, treeP]);
  } catch {
    $('boot-msg').textContent = 'The truck did not finish downloading. Check your connection and reload the page.';
    return;
  }
  // Traffic, cattle and crowd models download in the background while the world builds and title screen shows. A phone waits for the first drive.
  let coming: Promise<void> | undefined;
  const actors = () => {
    if (!coming) { coming = loadActorAssets(undefined, mobile); coming.catch(() => undefined); }
    return coming;
  };
  if (!mobile) void actors();

  const manual = import.meta.env.DEV && new URLSearchParams(location.search).has('manual');
  // Start where the next mission is, so the first drive is a short one.
  const first = MISSIONS.find((m) => !save.runs[m.id]?.n && !(save.best[m.id]?.medal > 0)), at = manual ? 'mulch' : ((save.place in PLACES ? save.place : first?.place ?? PLACE_IDS[Math.floor(Math.random() * PLACE_IDS.length)]) as PlaceId);
  await boot(`Building ${PLACES[at].name}`, 0.55);
  const world = new World(r, tier.grass, tier.tex, tier.trees, at);
  await boot('Starting the truck', 0.75);
  const light = new Lighting(world.scene, tier.shadow);
  world.lit = { at: light.sun.target.position, from: light.from };
  const wx = new Weather(world, tier.fx);
  const input = new Input(canvas);
  if (mobile) { input.usingTouch = true; document.body.classList.add('touch'); }
  input.freeLook = save.mouse;
  const snd = new Sound();
  snd.vol = save.vol;
  const music = new Music(snd);
  const voice = new Voice(snd);
  const hud = new Hud($('hud'), input);
  const face = new FaceCam(save.quality === 'low');
  const game = new Game(world, light, wx, snd, music, voice, input, hud, face, save, tier.main.samples > 0);
  game.vary = !manual;
  game.tornado.rag = { low: 0, medium: 0.7, high: 1, ultra: 1 }[save.quality];
  const pip = new View(r, tier.pip);
  const gauge = new Gauge(r);
  const cam2 = new View(r, { direct: true, samples: tier.pip.samples, skySteps: 0, funnelSteps: 0, atmosScale: 0, bloomLevels: 0 });
  let held: Phase = 'play';
  let last = performance.now();

  const menu = new Menu($('menu'), {
    save,
    async play(m, stay) {
      snd.start();
      snd.suspend(false);
      snd.applyVolumes();
      voice.preload();
      menu.close();
      if (!game.actorsReady) {
        $('boot').classList.remove('gone');
        await boot('Loading traffic', 0.2);
        try {
          await actors();
          game.initActors();
        } catch (e) {
          console.error(e);
          $('boot-msg').textContent = 'The traffic did not finish loading. Reload the page to try again.';
          return;
        }
      }
      const go = game.plan(m, stay);
      // What belonged to the old place goes with it, and nothing of the new one has been drawn yet.
      if (go.place !== world.place.id) ready.clear();
      if (go.place !== world.place.id && !manual) {
        // Building a place holds everything up for a second or two, so put the sign up first.
        $('boot').classList.remove('gone');
        await boot(`Driving to ${PLACES[go.place].name}`, 0.35);
      }
      $('hud').hidden = false;
      layout();
      game.start(m, go);
      input.capture(true);
      if (!ready.has(shade())) {
        $('boot').classList.remove('gone');
        await boot('Warming up the engine', 0.8);
        // Getting every shader ready at once is too much for a phone, which gets them as they come.
        if (phone) ready.add(shade());
        else prime();
      }
      if ($('boot').classList.contains('gone')) return;
      draw(1 / 60);
      $('boot-bar').style.width = '100%';
      last = performance.now();
      $('boot').classList.add('gone');
    },
    resume() {
      menu.close();
      game.phase = held;
      snd.suspend(false);
      input.capture(true);
    },
    photo: () => shoot(),
    quit() {
      $('hud').hidden = true;
      snd.suspend(false);
      game.title();
      menu.title();
    },
    cashOut: () => game.cashOut(),
    volumes: () => snd.applyVolumes(),
    paint: () => game.applyUpgrades(),
    click() {
      snd.start();
      snd.tick();
    },
    mouse: () => (input.freeLook = save.mouse),
    reload: () => location.reload(),
  });
  // Pictures are taken with the clock stopped; leaving goes back to the pause sign.
  const photo: Photo = new Photo($('photo'), canvas, {
    cam: game.cam, view, subject: () => game.truck.p.clone().setY(game.truck.p.y + 0.7), ground: (x, z) => world.land.ground(x, z), clear: (a, b) => game.sight(a, b),
    shoot(full) {
      const small = pace.scale < 1;
      if (full && small) { whole = true; size(); }
      // The picture builds up over several, and at a new size it starts from nothing.
      for (let i = full ? 18 : 1; i > 0; i--) draw(0);
      if (full && small) { whole = false; anew = true; }
    },
    leave() {
      game.outside(false);
      $('hud').hidden = false;
      layout();
      menu.pause(game.mission);
    },
    name: () => `back-up-${game.mission.id}-${Math.floor(performance.now() / 1000)}`,
  });
  const shoot = () => {
    if (game.phase !== 'paused') {
      held = game.phase;
      game.phase = 'paused';
      snd.suspend(true);
    }
    menu.close();
    input.capture(false);
    $('hud').hidden = true;
    game.outside(true);
    photo.open();
  };
  game.onPhoto = shoot;
  input.onAction = (a) => {
    if (!menu.open && !photo.on) game.action(a);
  };
  game.onPause = () => {
    held = game.phase;
    game.phase = 'paused';
    snd.suspend(true);
    input.capture(false);
    menu.pause(game.mission);
  };
  game.onEnd = (res) => {
    store(save);
    snd.hush();
    music.playing = false;
    game.phase = 'paused';
    input.capture(false);
    menu.result(res);
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && !menu.open && !photo.on) game.action('pause');
  });

  // Reflections come from a small sky dome per light mood.
  const pm = new THREE.PMREMGenerator(r);
  const envs = new Map<Mood, THREE.Texture>();
  const env = (m: Mood) => {
    let t = envs.get(m);
    if (!t) {
      const g = new THREE.SphereGeometry(50, 24, 16);
      const c = new Float32Array(g.attributes.position.count * 3);
      const hz = new THREE.Color(m.horizon), ze = new THREE.Color(m.zenith), gr = new THREE.Color(m.hemiGround), q = new THREE.Color();
      for (let i = 0; i < g.attributes.position.count; i++) {
        const y = g.attributes.position.getY(i) / 50;
        if (y < 0) q.copy(hz).lerp(gr, Math.min(1, -y * 5));
        else q.copy(hz).lerp(ze, Math.min(1, y * 1.8));
        q.toArray(c, i * 3);
      }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
      const s = new THREE.Scene();
      s.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
      t = pm.fromScene(s).texture;
      envs.set(m, t);
      g.dispose();
    }
    return t;
  };

  const pace = new Pace(r.getContext() as WebGL2RenderingContext, `${save.quality} ${innerWidth}x${innerHeight}`, () => { anew = true; world.lush = [1, 0.65, 0.4][pace.trim]; });
  /** Full size for a picture, whatever the game is running at. */
  let whole = false;
  /** The next picture is to be of another size. Changing it any sooner would wipe the one on screen. */
  let anew = false;
  const own = [new THREE.Matrix4(), new THREE.Matrix4()], last3 = new THREE.Vector3();
  const near: Car[] = [];
  /** How bright whatever flashes was in the last picture. */
  let lit = 0;
  let rPip = { x: 0, y: 0, w: 1, h: 1 };
  let rFace = { x: 0, y: 0, w: 1, h: 1 };
  /** Changes the size of the main picture and nothing else. Touching the page here would show as a hitch, and so does a new canvas, so that is made only for a big step, or if this is the time for it. */
  const size = (exact = false) => {
    const pr = Math.min(devicePixelRatio, tier.ratio), k = whole ? 1 : pace.scale;
    // A machine that has to draw a smaller picture should not have to work at showing it finer either, nor at the sky: what does not get smaller leaves too little to save.
    const least = Math.min(1, tier.out) * Math.min(1, Math.max(0.8, 0.3 + k)), had = r.getPixelRatio(), want = Math.min(devicePixelRatio, Math.max(pr * k, least + (tier.out - least) * Math.min(1, Math.max(0, (k - 0.7) / 0.25))));
    const out = !exact && k > FLOOR[2] && Math.abs(want - had) < 0.16 ? had : want;
    if (had !== out) r.setPixelRatio(out);
    let rw = innerWidth * pr * k, rh = innerHeight * pr * k;
    if (save.quality === 'low' && !whole && rw * rh > 320_000) {
      const cap = Math.sqrt(320_000 / (rw * rh));
      rw *= cap;
      rh *= cap;
    }
    view.resize(rw, rh, innerWidth * out, innerHeight * out, innerWidth * pr * Math.max(k, 0.85 * Math.min(1, k / 0.75)));
    WIRE_VIEW.value.set(view.w, view.h);
  };
  const layout = () => {
    const w = innerWidth, h = innerHeight;
    r.setSize(w, h, false);
    size(true);
    const p = hud.pip.getBoundingClientRect();
    const f = hud.face.getBoundingClientRect();
    const subPr = save.quality === 'low' ? Math.min(devicePixelRatio, 0.6) : Math.min(devicePixelRatio, tier.ratio, 1);
    if (p.width) {
      rPip = { x: p.x, y: p.y, w: p.width, h: p.height };
      pip.resize(p.width * subPr, p.height * subPr);
    }
    if (f.width) {
      rFace = { x: f.x, y: f.y, w: f.width, h: f.height };
      cam2.resize(f.width * subPr, f.height * subPr);
    }
    // The chat grows upward from where it starts.
    const [radar, chat] = ['#radar', '#chat'].map((q) => hud.root.querySelector(q)!.getBoundingClientRect()), tall = Math.max(chat.height, h * 0.17);
    game.panels = [p, f, radar, { x: chat.x, y: chat.bottom - tall, width: chat.width, height: tall }].filter((q) => q.width).map((q) => ({ x0: (q.x / w) * 2 - 1, x1: ((q.x + q.width) / w) * 2 - 1, y0: 1 - ((q.y + q.height) / h) * 2, y1: 1 - (q.y / h) * 2 }));
    game.cam.aspect = w / h;
    game.pipCam.aspect = rPip.w / rPip.h;
    game.pipCam.updateProjectionMatrix();
  };
  addEventListener('resize', layout);

  game.title();
  layout();
  await boot('Warming up his voice', 0.9);

  let frame = 0;
  const dir = new THREE.Vector3();
  const frustum = new THREE.Frustum();
  const pipFrustum = new THREE.Frustum();
  const projView = new THREE.Matrix4();
  const WHITE: [number, number, number] = [1, 1, 1];
  const pipLook = { ...light.look, bloom: 0 };
  const faceLook = { ...light.look, bloom: 0, exposure: 1.05, tint: WHITE, cool: WHITE, warm: WHITE, night: 0 };
  const look2 = () => {
    Object.assign(pipLook, light.look);
    pipLook.bloom = 0;
    return pipLook;
  };
  const draw = (dt: number) => {
    if (anew) { anew = false; size(); }
    const m = light.mood, still = frame === 0 || dt === 0;
    world.scene.environment = env(m);
    world.scene.environmentIntensity = (m.look.night ? 0.5 : 0.38) * light.sunny;
    game.cam.updateProjectionMatrix();
    game.cam.updateMatrixWorld(true);
    game.cam.getWorldDirection(dir);
    projView.multiplyMatrices(game.cam.projectionMatrix, game.cam.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projView);
    const reach = tier.dist * [1, 0.7, 0.5][pace.trim];
    world.update(dt, game.cam.position, dir, reach, frustum);
    game.crowd.place(game.cam);
    r.info.reset();
    // Every frame: the truck drives half a metre in one, so a shadow drawn every other frame jumps back and forth under it.
    r.shadowMap.needsUpdate = true;
    pose(world.scene);
    pose(wx.scene);
    if (view.steady) {
      const st = view.steady, c = game.cam.position;
      st.begin();
      const now = U.uFlash.value + U.uGlow.value.w + (U.uArc.value[0].w + U.uArc.value[1].w + U.uArc.value[2].w) / 500;
      st.calm = Math.max(0, 1 - Math.abs(now - lit) * 5);
      lit = now;
      if (last3.distanceToSquared(c) >= 12) st.cut();
      for (const [o, mid, half] of game.hero.loose) st.follow(o, mid, half);
      game.hero.stir(st.follow(game.hero.root, TRUCK_MID, TRUCK_HALF), st.count);
      if (game.trailer.on) st.follow(game.trailer.dish, DISH_MID, DISH_HALF), st.follow(game.trailer.group, TOW_MID, TOW_HALF);
      for (const q of game.probes) if (q.loose) st.follow(q.drum, DRUM_MID, DRUM_HALF);
      const tr = game.sights.tramp, ht = game.sights.hat;
      if (tr.o.visible) st.follow(tr.o, tr.mid, tr.half);
      if (ht.o.visible) st.follow(ht.o, ht.mid, ht.half);
      near.length = 0;
      // One that flies is looked at from much farther off, and it is fast: not followed, it would be a smear.
      const off = (q: Car) => q.p.distanceTo(c) * (q.ride || q.fly ? 0.28 : 1);
      for (const q of game.traffic.cars) if (q.on && off(q) < 70) near.push(q);
      near.sort((a, b) => off(a) - off(b));
      for (let i = 0; i < Math.min(6, near.length); i++) st.follow(near[i].sprung, near[i].mid, near[i].half);
    }
    view.step = dt;
    view.care = whole ? 1 : [1, 0.86, 0.72][pace.trim];
    view.wantBack = game.shield.see(game.cam.position);
    view.render(world.scene, wx.scene, game.cam);
    const u = view.pFinal.u;
    const on = game.phase !== 'title';
    // The road streaks past as it would on film with a 1/150 s shutter. Cuts and stopped clocks do not streak.
    u.uShutter.value = on && save.blur && tier.main.ao && dt > 0 && last3.distanceToSquared(game.cam.position) < 12 ? 1 / 150 / dt : 0;
    last3.copy(game.cam.position);
    if (u.uShutter.value) {
      own[0].copy(game.hero.root.matrixWorld).multiply(BOX[0]).invert();
      own[1].copy(game.trailer.group.matrixWorld).multiply(BOX[1]).invert();
      u.uOwn.value[0].copy(own[0]);
      u.uOwn.value[1].copy(own[1]);
      u.uOwnSize.value[0].set(1.5, 1.9, 3.3);
      if (game.trailer.on) u.uOwnSize.value[1].set(2.2, 3.4, 4.2);
      else u.uOwnSize.value[1].set(0, 0, 0);
    }
    u.uSharp.value = 0.85;
    u.uShake.value = save.rattle ? game.trauma : 0;
    // Drops on the lens when the camera is out in the rain; in the cab they are on the windshield.
    u.uLens.value = on && (!game.inCab || photo.on) ? Math.min(1, wx.rainAmount * 1.3) * 0.4 : 0;
    view.present(photo.on ? photo.look(light.look) : light.look, null);
    if (!$('hud').hidden && !game.cine) {
      const everySub = save.quality === 'low' || pace.trim >= 2 ? 4 : pace.trim === 1 ? 3 : 2;
      // The two small pictures take turns, so every frame is about as much work as the last.
      if (still || frame % everySub === 0) {
        game.pipCam.updateMatrixWorld(true);
        game.pipCam.getWorldDirection(dir);
        projView.multiplyMatrices(game.pipCam.projectionMatrix, game.pipCam.matrixWorldInverse);
        pipFrustum.setFromProjectionMatrix(projView);
        const pipDist = Math.min(reach, save.quality === 'low' ? 300 : 480);
        world.focus(game.pipCam.position, dir, pipFrustum, pipDist);
        const h = game.hero;
        const wasCab = h.cabin.visible, wasWeed = h.weed.root.visible, wasDrv = h.driver.root.visible, wasCrowd = game.crowd.group.visible, wasCattle = game.cattle.group.visible;
        h.cabin.visible = h.weed.root.visible = h.driver.root.visible = game.crowd.group.visible = false;
        if (save.quality === 'low') game.cattle.group.visible = false;
        world.setPipDetail(false);
        try {
          // Wires and posts are at least one pixel wide, and here that is one of the mirror's.
          WIRE_VIEW.value.set(pip.w, pip.h);
          GHOSTS.value = 0;
          pip.render(world.scene, null, game.pipCam);
          GHOSTS.value = 1;
          WIRE_VIEW.value.set(view.w, view.h);
        } finally {
          h.cabin.visible = wasCab;
          h.weed.root.visible = wasWeed;
          h.driver.root.visible = wasDrv;
          game.crowd.group.visible = wasCrowd;
          game.cattle.group.visible = wasCattle;
          world.setPipDetail(true);
          world.cullParts(game.cam.position, reach, frustum);
        }
      }
      pip.pFinal.u.uMirror.value = game.pipMirror ? 1 : 0;
      pip.present(look2(), rPip);
      if (still || frame % everySub === (everySub >> 1)) {
        face.through(pip.comp.texture, game.pipCam, !game.pipMirror, world.scene.environment);
        face.render(cam2, r, !!tier.main.ao);
      }
      Object.assign(faceLook, light.look);
      faceLook.bloom = 0;
      faceLook.exposure = 1.05;
      faceLook.tint = WHITE;
      faceLook.cool = WHITE;
      faceLook.warm = WHITE;
      faceLook.night = light.look.night * 0.4;
      cam2.present(faceLook, rFace);
    }
    // How well the tornado stands out where somebody would look for it: nobody remarks on what can hardly be seen.
    const q = photo.on ? null : game.truth.ask(), small = q?.eye === game.eye2;
    if (q) gauge.take(small ? pip : view, small ? look2() : light.look, q.at, (dE) => q.eye.told(q.read(dE)), manual);
    game.truth.blind = gauge.dead;
    frame++;
  };

  // Shaders come in two sets, by whether the truck's lamps are lit, so each is got ready before the first mission that needs it.
  world.scene.matrixWorldAutoUpdate = wx.scene.matrixWorldAutoUpdate = false;
  const ready = new Set<string>(), shade = () => (light.look.night > 0.01 ? 'night' : 'day');
  const prime = () => {
    ready.add(shade());
    const cine = game.cine, crew = [game.hero.weed, game.hero.driver], near = crew.map((p) => p.detail);
    game.cine = false;
    $('hud').hidden = false;
    layout();
    for (const p of crew) p.setDetail('full');
    frame = 0;
    warm(r, [{ scene: world.scene, cam: game.cam, target: view.scene }, { scene: wx.scene, cam: game.cam, target: view.front }, { scene: world.scene, cam: game.pipCam, target: pip.scene }], [world.debris.group, game.traffic.group, game.cattle.group, game.crowd.group, game.trailer.group], () => {
      draw(1 / 60);
      // From the driver's seat, the driver has no head.
      game.hero.driver.headless(true);
      draw(1 / 60);
      view.prime();
      gauge.take(view, light.look, [0.5, 0.5], () => undefined, true);
    });
    game.hero.driver.headless(game.inCab);
    crew.forEach((p, i) => p.setDetail(near[i]));
    game.cine = cine;
  };
  // Behind the title there is no traffic yet, so only what the title shows is drawn here.
  $('hud').hidden = phone;
  layout();
  game.update(1 / 60);
  draw(1 / 60);
  $('hud').hidden = true;
  if (manual) {
    await actors();
    game.initActors();
    prime();
    $('hud').hidden = true;
  } else if (!mobile) void actors().then(() => {
    // Done while the menu is up, unless somebody is quicker than that.
    if (!menu.open || game.actorsReady) return;
    game.initActors();
    prime();
    $('hud').hidden = true;
    last = performance.now();
  }).catch(() => undefined);
  await boot('Ready', 1);
  $('boot').classList.add('gone');
  menu.title();
  if (mobile) {
    try {
      sessionStorage.removeItem(BOOTING);
    } catch {
      // Storage unavailable; then nothing was noted down either.
    }
  }

  last = performance.now();
  let refresh = last;
  const tick = (now: number) => {
    if (!manual) requestAnimationFrame(tick);
    // Building a place moves the clock past this frame's own start, so never let time run backwards.
    const raw = Math.max(0, now - last), gap = now - refresh;
    refresh = now;
    if (!pace.due(gap, raw)) return;
    last = now;
    const dt = Math.min(0.05, pace.step(raw)), t0 = performance.now();
    menu.poll();
    if (photo.on) photo.update(dt);
    game.update(dt);
    U.uTime.value += game.phase === 'paused' ? 0 : dt;
    pace.begin();
    draw(game.phase === 'paused' ? 0 : dt);
    pace.end();
    if (!photo.on && game.phase !== 'paused') pace.note(raw, performance.now() - t0);
  };
  if (import.meta.env.DEV) Object.assign(window, { bu: { missions: ALL, game, world, wx, view, pip, r, menu, photo, save, draw, tick, U, input, snd, voice, light, THREE, pace, gauge, storm: { ...state }, get scale() { return pace.scale; }, set scale(v: number) { pace.lock(v); size(); } } });
  document.title = 'Back up!';
  if (!manual) requestAnimationFrame(tick);
}
main().catch((e) => {
  console.error(e);
  $('boot').classList.remove('gone');
  $('boot-msg').textContent = 'The game failed to start. Reload the page. If it happens again, try another browser.';
});

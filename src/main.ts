import * as THREE from 'three';
import './ui/style.css';
import { Music, Sound } from './audio/engine';
import { Voice } from './audio/voice';
import { actorsLoaded, loadActorAssets, loadCoreAssets } from './core/assets';
import { Input } from './core/input';
import { firstVisit, load, Quality, store } from './core/save';
import { FaceCam } from './game/facecam';
import { ALL, MISSIONS } from './game/missions';
import { Game, Phase } from './game/game';
import { guardMaterials } from './render/guard';
import { View, ViewOpts } from './render/pipeline';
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

interface Tier { tex: number; trees: number; grass: number; shadow: number; fx: number; dist: number; ratio: number; pipEvery: number; main: ViewOpts; pip: ViewOpts }
const TIERS: Record<Quality, Tier> = {
  low: { tex: 512, trees: 0.5, grass: 0.3, shadow: 1024, fx: 0.4, dist: 1100, ratio: 0.8, pipEvery: 5, main: { ao: 0, ssr: false, samples: 0, skySteps: 8, funnelSteps: 22, atmosScale: 0.35, bloomLevels: 3 }, pip: { samples: 0, skySteps: 5, funnelSteps: 12, atmosScale: 0.35, bloomLevels: 0 } },
  medium: { tex: 1024, trees: 0.8, grass: 0.6, shadow: 2048, fx: 0.7, dist: 1700, ratio: 1, pipEvery: 4, main: { ao: 6, ssr: true, samples: 0, skySteps: 11, funnelSteps: 28, atmosScale: 0.4, bloomLevels: 4 }, pip: { samples: 0, skySteps: 6, funnelSteps: 12, atmosScale: 0.35, bloomLevels: 0 } },
  high: { tex: 1024, trees: 1, grass: 1, shadow: 2048, fx: 1, dist: 2600, ratio: 1, pipEvery: 4, main: { ao: 8, ssr: true, samples: 0, skySteps: 14, funnelSteps: 34, atmosScale: 0.42, bloomLevels: 4 }, pip: { samples: 0, skySteps: 6, funnelSteps: 14, atmosScale: 0.35, bloomLevels: 0 } },
  ultra: { tex: 1024, trees: 1.6, grass: 1.5, shadow: 4096, fx: 1.4, dist: 3600, ratio: 1.5, pipEvery: 2, main: { ao: 12, ssr: true, samples: 2, skySteps: 20, funnelSteps: 52, atmosScale: 0.55, bloomLevels: 5 }, pip: { samples: 0, skySteps: 8, funnelSteps: 20, atmosScale: 0.42, bloomLevels: 0 } },
};

/** Middles of the truck and the trailer, from their own origins. */
const BOX = [new THREE.Matrix4().makeTranslation(0, 0.9, 0), new THREE.Matrix4().makeTranslation(0, 1.6, 0)];
const $ = (id: string) => document.getElementById(id)!;
const boot = async (msg: string, k: number) => {
  $('boot-msg').textContent = msg;
  $('boot-bar').style.width = `${k * 100}%`;
  // Two frames, so the message is on screen before the main thread is busy.
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
};

async function main() {
  guardMaterials();
  // Kick off network fetches immediately so they overlap with WebGL setup and font loading.
  const got = [0, 0];
  const show = () => ($('boot-bar').style.width = `${10 + got[0] * 30 + (got[1] / SURFACE_FILES) * 12}%`);
  const coreP = loadCoreAssets((k) => { got[0] = k; show(); });
  const surfP = loadSurfaces(() => { got[1]++; show(); });
  const treeP = loadTrees();
  const fontsP = Promise.all(['500', '700', '800', '900'].map((w) => document.fonts.load(`${w} 40px "Overpass Variable"`))).catch(() => undefined);

  const save = load();
  const canvas = $('view') as HTMLCanvasElement;
  await boot('Checking the radar', 0.08);
  let r: THREE.WebGLRenderer;
  try {
    r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  } catch {
    $('boot-msg').textContent = 'This browser has no WebGL 2, which the game needs. Turn on hardware acceleration or try another browser.';
    return;
  }
  if (firstVisit()) {
    // Guess once from the graphics chip. Settings can change it, and the choice is saved from then on.
    const gl = r.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    if (matchMedia('(pointer: coarse)').matches || /swiftshader|llvmpipe|basic render|mali|adreno|powervr|intel(?!.*arc)/i.test(gpu)) save.quality = 'low';
    else if (/radeon\(?(tm)?\)? (graphics|vega)|apple m1\b(?! (pro|max|ultra))/i.test(gpu)) save.quality = 'medium';
  }
  const tier = TIERS[save.quality];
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
  // Traffic, cattle and crowd models download in the background while the world builds and title screen shows.
  const actorsP = loadActorAssets();
  actorsP.catch(() => undefined);

  const manual = import.meta.env.DEV && new URLSearchParams(location.search).has('manual');
  // Start where the next mission is, so the first drive is a short one.
  const first = MISSIONS.find((m) => !save.runs[m.id]?.n && !(save.best[m.id]?.medal > 0)), at = manual ? 'mulch' : ((save.place in PLACES ? save.place : first?.place ?? PLACE_IDS[Math.floor(Math.random() * PLACE_IDS.length)]) as PlaceId);
  await boot(`Building ${PLACES[at].name}`, 0.55);
  const world = new World(r, tier.grass, tier.tex, tier.trees, at);
  await boot('Starting the truck', 0.75);
  const light = new Lighting(world.scene, tier.shadow);
  const wx = new Weather(world, tier.fx);
  const input = new Input(canvas);
  input.freeLook = save.mouse;
  const snd = new Sound();
  snd.vol = save.vol;
  const music = new Music(snd);
  const voice = new Voice(snd);
  const hud = new Hud($('hud'), input);
  const face = new FaceCam();
  const game = new Game(world, light, wx, snd, music, voice, input, hud, face, save, tier.main.samples > 0);
  game.vary = !manual;
  const view = new View(r, { ...tier.main });
  const pip = new View(r, tier.pip);
  const cam2 = new View(r, { direct: true, samples: 0, skySteps: 0, funnelSteps: 0, atmosScale: 0, bloomLevels: 0 });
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
        if (!actorsLoaded) {
          $('boot').classList.remove('gone');
          await boot('Loading traffic', 0.2);
          await actorsP;
        }
        game.initActors();
      }
      const go = game.plan(m, stay);
      if (go.place !== world.place.id && !manual) {
        // Building a place holds everything up for a second or two, so put the sign up first.
        $('boot').classList.remove('gone');
        await boot(`Driving to ${PLACES[go.place].name}`, 0.35);
      }
      $('hud').hidden = false;
      layout();
      game.start(m, go);
      input.capture(true);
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
      const was = scale;
      if (full && scale < 1) { scale = 1; layout(); }
      for (let i = full ? 0 : 1; i < 2; i++) draw(0);
      if (full && was < 1) { scale = was; restore = true; }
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

  let scale = 1;
  /** Drop back to the working resolution after a full-size picture. */
  let restore = false;
  const own = [new THREE.Matrix4(), new THREE.Matrix4()], last3 = new THREE.Vector3();
  let cap = 1;
  let rPip = { x: 0, y: 0, w: 1, h: 1 };
  let rFace = { x: 0, y: 0, w: 1, h: 1 };
  const layout = () => {
    const w = innerWidth, h = innerHeight;
    const pr = Math.min(devicePixelRatio, tier.ratio);
    r.setPixelRatio(pr);
    r.setSize(w, h, false);
    view.resize(w * pr * scale, h * pr * scale);
    WIRE_VIEW.value.set(view.w, view.h);
    const p = hud.pip.getBoundingClientRect();
    const f = hud.face.getBoundingClientRect();
    const subPr = Math.min(pr, 1);
    if (p.width) {
      rPip = { x: p.x, y: p.y, w: p.width, h: p.height };
      pip.resize(p.width * subPr, p.height * subPr);
    }
    if (f.width) {
      rFace = { x: f.x, y: f.y, w: f.width, h: f.height };
      cam2.resize(f.width * subPr, f.height * subPr);
    }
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
  const projView = new THREE.Matrix4();
  const look2 = () => ({ ...light.mood.look, bloom: 0 });
  const draw = (dt: number) => {
    const m = light.mood;
    world.scene.environment = env(m);
    world.scene.environmentIntensity = m.look.night ? 0.5 : 0.38;
    game.cam.updateProjectionMatrix();
    game.cam.updateMatrixWorld(true);
    game.cam.getWorldDirection(dir);
    projView.multiplyMatrices(game.cam.projectionMatrix, game.cam.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projView);
    world.update(dt, game.cam.position, dir, tier.dist, frustum);
    game.crowd.place(game.cam);
    r.info.reset();
    r.shadowMap.needsUpdate = frame === 0 || dt === 0 || frame % 2 === 0;
    view.wantBack = game.shield.see(game.cam.position);
    view.render(world.scene, wx.scene, game.cam);
    const u = view.pFinal.u;
    const on = game.phase !== 'title';
    // The road streaks past as it would on film with a 1/95 s shutter. Cuts and stopped clocks do not streak.
    u.uShutter.value = on && save.blur && tier.main.ao && dt > 0 && last3.distanceToSquared(game.cam.position) < 12 ? 1 / 95 / dt : 0;
    last3.copy(game.cam.position);
    if (u.uShutter.value) {
      u.uOwn.value = [own[0].copy(game.hero.root.matrixWorld).multiply(BOX[0]).invert(), own[1].copy(game.trailer.group.matrixWorld).multiply(BOX[1]).invert()];
      u.uOwnSize.value[0].set(1.5, 1.9, 3.3);
      u.uOwnSize.value[1].set(...(game.trailer.on ? [2.2, 3.4, 4.2] : [0, 0, 0]) as [number, number, number]);
    }
    u.uSharp.value = 0.85;
    u.uShake.value = game.trauma;
    // Drops on the lens when the camera is out in the rain; in the cab they are on the windshield.
    u.uLens.value = on && (!game.inCab || photo.on) ? Math.min(1, wx.rainAmount * 1.3) * 0.4 : 0;
    view.present(photo.on ? photo.look(m.look) : m.look, null);
    if (!$('hud').hidden && !game.cine) {
      if (frame % tier.pipEvery === 0) {
        game.pipCam.updateMatrixWorld(true);
        game.pipCam.getWorldDirection(dir);
        projView.multiplyMatrices(game.pipCam.projectionMatrix, game.pipCam.matrixWorldInverse);
        frustum.setFromProjectionMatrix(projView);
        const pipDist = Math.min(tier.dist, 750);
        world.focus(game.pipCam.position, dir, frustum, pipDist);
        const h = game.hero;
        const wasCab = h.cabin.visible, wasWeed = h.weed.root.visible, wasDrv = h.driver.root.visible, wasCrowd = game.crowd.group.visible;
        h.cabin.visible = h.weed.root.visible = h.driver.root.visible = game.crowd.group.visible = false;
        world.setPipDetail(false);
        try {
          pip.render(world.scene, null, game.pipCam);
        } finally {
          h.cabin.visible = wasCab;
          h.weed.root.visible = wasWeed;
          h.driver.root.visible = wasDrv;
          game.crowd.group.visible = wasCrowd;
          world.setPipDetail(true);
          if (pipDist < tier.dist) world.cullParts(game.cam.position, tier.dist);
        }
      }
      pip.pFinal.u.uMirror.value = game.pipMirror ? 1 : 0;
      pip.present(look2(), rPip);
      if (frame === 0 || frame % 3 === 1) {
        face.through(pip.comp.texture, game.pipCam, !game.pipMirror, world.scene.environment);
        face.render(cam2, r, !!tier.main.ao);
      }
      cam2.present({ ...look2(), exposure: 1.05, tint: [1, 1, 1], night: m.look.night * 0.4 }, rFace);
    }
    frame++;
  };

  // Single warmup pass compiles the main, PIP, and facecam pipelines while the boot screen is still up.
  $('hud').hidden = false;
  layout();
  game.update(1 / 60);
  game.hero.weed.setDetail('full');
  draw(1 / 60);
  game.hero.weed.setDetail('far');
  $('hud').hidden = true;
  if (manual) {
    await actorsP;
    game.initActors();
  }
  await boot('Ready', 1);
  $('boot').classList.add('gone');
  menu.title();

  let sum = 0, cnt = 0, calm = 0;
  last = performance.now();
  const tick = (now: number) => {
    if (!manual) requestAnimationFrame(tick);
    // Building a place moves the clock past this frame's own start, so never let time run backwards.
    const raw = Math.max(0, (now - last) / 1000);
    last = now;
    const dt = Math.min(0.05, raw);
    menu.poll();
    if (restore && !(restore = false)) layout();
    if (photo.on) photo.update(dt);
    game.update(dt);
    U.uTime.value += game.phase === 'paused' ? 0 : dt;
    draw(game.phase === 'paused' ? 0 : dt);
    // Trade resolution for frame rate, and win it back slowly.
    if (raw < 1.0 && !photo.on) {
      sum += raw;
      cnt++;
      if (cnt === 40 || (cnt >= 10 && sum > 0.45)) {
        const ms = (sum / cnt) * 1000;
        if (ms > 21 && scale > 0.5) {
          if (calm < 0) cap = Math.max(0.5, scale * 0.96);
          scale = Math.max(0.5, scale * (ms > 40 ? 0.72 : ms > 30 ? 0.8 : 0.9));
          calm = 0;
          layout();
        } else if (ms < 17.6 && ++calm > 8 && scale < cap) {
          scale = Math.min(cap, scale * 1.08);
          calm = -3;
          layout();
        }
        sum = cnt = 0;
      }
    }
  };
  if (import.meta.env.DEV) Object.assign(window, { bu: { missions: ALL, game, world, wx, view, r, menu, photo, save, draw, tick, U, input, snd, voice, light, THREE, get scale() { return scale; }, set scale(v: number) { scale = cap = v; layout(); } } });
  document.title = 'Back up!';
  if (!manual) requestAnimationFrame(tick);
}
main().catch((e) => {
  console.error(e);
  $('boot').classList.remove('gone');
  $('boot-msg').textContent = 'The game failed to start. Reload the page. If it happens again, try another browser.';
});

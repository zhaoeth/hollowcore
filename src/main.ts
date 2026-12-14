import '@fontsource/chakra-petch/400.css';
import '@fontsource/chakra-petch/600.css';
import '@fontsource/chakra-petch/700.css';
import '@fontsource/share-tech-mono/400.css';
import './ui/style.css';
import type * as THREE from 'three';
import { AudioEngine } from './audio/audio';
import { Radio, RADIO_LINES } from './audio/radio';
import { GUN_MODELS, GUN_ORDER, GUNS, type AmmoKind, type GunId } from './data/defs';
import { FLOORS, forceZone, themeFor } from './data/themes';
import { ARC_CD, FLARE_CD, Game, PICK_GUN, type GameEvent, type GameInput } from './game/game';
import type { Player } from './game/player';
import { TD_GUN_Y, TD_WALL_H, TopDown } from './game/topdown';
import { Input, loadSettings, type Settings } from './input/input';
import {
  loadDecals,
  loadFloorDecals,
  loadFaces,
  loadGunView,
  loadPropTextures,
  loadTopDownAtlas,
  loadWorldAtlas,
  loadZoneTextures,
  surfaceTones,
  makeNoiseTexture,
  setMaxAnisotropy,
  ZONE_LAYERS,
  type Decals,
  type Faces,
  type GunView,
  type WorldAtlas,
} from './render/assets';
import { Cast } from './render/cast';
import { gunNode, gunPickup, kioskModel } from './render/gunkit';
import { Renderer, type Quality } from './render/renderer';
import { PROP_TEX } from './world/props';
import { Hud } from './ui/hud';
import { Screens } from './ui/screens';

const params = new URLSearchParams(location.search);
const CAST_MODELS = ['rin', 'warden', 'skitter', 'kite', 'doll', 'spindle', 'ox', 'matriarch', 'sentry', 'bulwark', 'mortar', 'gnat', 'lancer', 'tick', 'ram', 'auger', 'brood'];
const PICKUP_MODELS = ['health', 'healthBig', 'armor', 'armorBig', 'ammoBullets', 'ammoShells', 'ammoCells', 'wKestrel', 'wBreaker', 'wLance'].map((k) => 'pk_' + k);
const DEBUG = params.has('debug');
const TOPDOWN = !params.has('fps');
let topDown: TopDown | null = null;
if (DEBUG) forceZone(params.get('zone'));
const settings = loadSettings();
const coarse = matchMedia('(pointer: coarse)').matches;

function qualityFor(s: Settings): Quality {
  const low = s.quality === 'low' || (s.quality === 'auto' && coarse);
  if (low) return { half: true, scale: 0.72, maxDpr: 2, reflections: true, reflScale: 0.35, msaa: 2 };
  if (s.quality === 'high') return { half: false, scale: 1, maxDpr: 2, reflections: true, reflScale: 0.5, msaa: 4 };
  return { half: false, scale: 1, maxDpr: 2, reflections: true, reflScale: 0.5, msaa: 4 };
}

const canvas = document.getElementById('game') as HTMLCanvasElement;
let renderer: Renderer;
try {
  renderer = new Renderer(canvas, qualityFor(settings));
} catch (err) {
  document.body.innerHTML = `<div style="padding:40px;font-family:monospace;color:#86ffbe">HOLLOWCORE needs WebGL2, which this browser could not start.<br><br>${String(err)}</div>`;
  throw err;
}
const quality = renderer.quality;
const input = new Input(canvas, settings);
const audio = new AudioEngine();
audio.setVolumes(settings.music, settings.sfx, settings.voice);
const BASE = import.meta.env.BASE_URL + 'assets/';
const screens = new Screens(settings, `${BASE}ui/title${quality.half ? '@half' : ''}.webp`, TOPDOWN);
let hud: Hud | null = null;
const radio = new Radio(
  audio,
  (who, text, dur) => hud?.radio(who, text, dur),
  () => hud?.radioOff(),
);
let atlas: WorldAtlas;
let decals: Decals;
let faces: Faces | null = null;
const views: Partial<Record<GunId, GunView>> = {};
const zoneCache = new Map<string, Promise<THREE.DataArrayTexture>>();
let nextSeed = Number(params.get('seed')) || Math.floor(Math.random() * 1e9);
const takeSeed = () => {
  const s = nextSeed;
  nextSeed = Math.floor(Math.random() * 1e9);
  return s;
};

type State = 'boot' | 'title' | 'loading' | 'play' | 'pause' | 'implant' | 'over' | 'market';
let state: State = 'boot';
let game: Game | null = null;
let liftT = -1;
let deadT = -1;
let fadeIn = false;
let pauseMenu: 'pause' | 'title' = 'pause';

interface Snap {
  hp: number;
  maxHp: number;
  armor: number;
  guns: GunId[];
  gun: GunId;
  mag: Record<GunId, number>;
  ammo: Record<AmmoKind, number>;
  implants: Record<string, number>;
}
let snap: Snap | null = null;
const takeSnap = (p: Player): Snap => ({
  hp: p.hp,
  maxHp: p.maxHp,
  armor: p.armor,
  guns: [...p.guns],
  gun: p.gun,
  mag: { ...p.mag },
  ammo: { ...p.ammo },
  implants: { ...p.implants },
});
function restoreSnap(p: Player, s: Snap) {
  p.hp = s.hp;
  p.maxHp = s.maxHp;
  p.armor = s.armor;
  p.guns = new Set(s.guns);
  p.gun = s.gun;
  p.mag = { ...s.mag };
  p.ammo = { ...s.ammo };
  p.implants = { ...s.implants };
}

const dbg = { manual: false, god: false, input: null as Partial<GameInput> | null };

function zoneTex(dir: string) {
  let p = zoneCache.get(dir);
  if (!p) {
    p = loadZoneTextures(dir, quality.half, () => {});
    zoneCache.set(dir, p);
  }
  return p;
}

async function boot() {
  screens.show('loading');
  renderer.resize();
  setMaxAnisotropy(renderer.gl.capabilities.getMaxAnisotropy());
  renderer.setNoise(makeNoiseTexture());
  let done = 0;
  let total = ZONE_LAYERS + 4 + (TOPDOWN ? 2 : 0);
  let worldCounted = false;
  let shown = 0;
  const tick = (what: string) => {
    done++;
    shown = Math.max(shown, Math.min(1, done / total));
    screens.loading(shown, what);
  };
  screens.loading(0, 'LOADING');
  const first = themeFor(1, nextSeed);
  const zp = loadZoneTextures(first.dir, quality.half, () => tick('SURFACES'));
  zoneCache.set(first.dir, zp);
  const [a, d, f, hv] = await Promise.all([
    loadWorldAtlas(quality.half, (pages) => {
      if (!worldCounted) {
        worldCounted = true;
        total += pages;
      }
      tick('SPRITES');
    }),
    loadDecals(quality.half).then((x) => (tick('SIGNS'), x)),
    loadFaces()
      .then((x) => (tick('OPERATIVE'), x))
      .catch(() => null),
    (TOPDOWN ? Promise.resolve(null) : loadGunView('hornet', quality.half)).then((x) => (tick('SIDEARM'), x)),
    loadPropTextures(PROP_TEX.length, quality.half).then((t) => (tick('PROPS'), renderer.setPropTextures(t))),
    loadFloorDecals(quality.half).then((t) => t && renderer.setFloorDecalAtlas(t)),
    zp,
  ]);
  atlas = a;
  decals = d;
  faces = f;
  if (hv) views.hornet = hv;
  if (TOPDOWN) {
    const td = await loadTopDownAtlas(quality.half, atlas.pages.length);
    tick('VIEW');
    topDown = new TopDown(td.anims);
    topDown.cam = renderer.camera;
    topDown.canvas = canvas;
    input.topdown = true;
    renderer.setSpritePages([...atlas.pages, ...td.pages]);
    if (!(DEBUG && params.has('drawn'))) {
      const cast = new Cast(renderer.U);
      // every gun without a hand-made model gets one built in code, hung on Rin's right hand
      for (const g of [...GUN_MODELS, ...GUN_ORDER]) cast.gunBones.add(g);
      cast.beforeRig = (kind, root) => {
        if (kind !== 'rin') return;
        const hand = root.getObjectByName('rin_hand_R');
        if (!hand) return;
        for (const g of GUN_ORDER) {
          const node = gunNode(g);
          if (node) hand.add(node);
        }
      };
      await cast.load(`${BASE}models/`, [...CAST_MODELS, ...PICKUP_MODELS]);
      for (const [pk, g] of Object.entries(PICK_GUN)) {
        if (cast.has('pk_' + pk)) continue;
        const root = gunPickup('pk_' + pk, g);
        if (root) cast.addTemplate('pk_' + pk, root);
      }
      cast.addTemplate('mk_kiosk', kioskModel('mk_kiosk'));
      renderer.setCast(cast);
    }
    tick('CAST');
    document.body.classList.add('topdown');
  } else renderer.setSpritePages(atlas.pages);
  hud = new Hud(faces);
  layout();
  hud.onReload = () => input.queue('KeyR');
  hud.onGun = (i) => input.pickGun(GUN_ORDER[i]);
  hud.onMarket = () => input.queue('Market');
  hud.onPause = () => pause();
  for (const g of GUN_MODELS) {
    if (g === 'hornet' || TOPDOWN) continue;
    void loadGunView(g, quality.half).then((v) => {
      views[g] = v;
      if (game) game.views[g] = v;
    });
  }
  const auto = DEBUG && (params.has('play') || params.has('floor'));
  if (auto) {
    void startRun(takeSeed(), Number(params.get('floor')) || 1);
  } else toTitle();
}

function toTitle() {
  state = 'title';
  game = null;
  radio.clear();
  hud?.show(false);
  input.setEnabled(false);
  input.unlock();
  screens.show('title');
  pauseMenu = 'title';
  void zoneTex(themeFor(1, nextSeed).dir);
  if (audio.ctx) audio.setMusic('title', 2);
}

async function enterFloor(depth: number) {
  const g = game!;
  const theme = themeFor(depth, g.seed);
  if (!zoneCache.has(theme.dir)) {
    state = 'loading';
    screens.show('loading');
    screens.loading(0.6, 'DESCENDING');
  }
  const tex = await zoneTex(theme.dir);
  g.setupFloor(depth);
  renderer.setFloor(g.plan, g.theme, g.lm, tex, decals, topDown ? { wallH: TD_WALL_H } : {});
  g.fx.tones = surfaceTones(tex);
  g.fx.shards = renderer.shards;
  g.propHost = { geo: renderer.propGeo, hide: (i) => renderer.hideProp(i) };
  topDown?.snap();
  const next = depth < FLOORS ? themeFor(depth + 1, g.seed).dir : '';
  if (next) void zoneTex(next);
  for (const [dir, p] of zoneCache) {
    if (dir === theme.dir || dir === next) continue;
    zoneCache.delete(dir);
    void p.then((t) => t.dispose());
  }
  snap = takeSnap(g.player);
  audio.setMusic(theme.music, 2.5);
  g.fade = 0;
  fadeIn = true;
  liftT = -1;
  deadT = -1;
}

function newGame(seed: number) {
  const g = new Game(atlas, seed);
  g.td = topDown;
  g.sound = (n, x, z, v, r) => audio.play(n, x, z, v ?? 1, r ?? 1);
  g.near = (n, v) => audio.near(n, v ?? 1);
  Object.assign(g.views, views);
  return g;
}

async function startRun(seed: number, depth = 1, from: Snap | null = null, keepStats = false) {
  const old = game;
  if (keepStats) radio.clear();
  else radio.newRun();
  game = newGame(seed);
  if (from) restoreSnap(game.player, from);
  if (keepStats && old) Object.assign(game.stats, old.stats);
  state = 'loading';
  screens.show('loading');
  screens.loading(0.8, 'DESCENDING');
  await enterFloor(depth);
  beginPlay();
}

function beginPlay() {
  state = 'play';
  screens.show(null);
  hud?.show(true);
  input.reset();
  input.setEnabled(true);
  last = performance.now();
}

function pause() {
  if (state !== 'play') return;
  state = 'pause';
  pauseMenu = 'pause';
  input.setEnabled(false);
  input.unlock();
  screens.show('pause');
  audio.duck(true);
}

function resume() {
  if (state !== 'pause') return;
  audio.duck(false);
  input.lock();
  beginPlay();
}

function goFullscreen() {
  if (input.device !== 'touch') return;
  const el = document.documentElement;
  if (document.fullscreenElement || !el.requestFullscreen) return;
  el.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
}

screens.onSound = (n) => audio.play(n, undefined, undefined, 0.6);
screens.onAct = (act) => {
  unlockAudio();
  switch (act) {
    case 'start':
      input.lock();
      goFullscreen();
      void startRun(takeSeed());
      break;
    case 'resume':
      resume();
      break;
    case 'settings':
      screens.show('settings', state === 'title' ? 'title' : 'pause');
      break;
    case 'howto':
      screens.show('howto', state === 'title' ? 'title' : 'pause');
      break;
    case 'back':
      screens.show(screens.backTo ?? (pauseMenu === 'title' ? 'title' : 'pause'));
      break;
    case 'quit':
      toTitle();
      break;
    case 'retry':
      if (game && snap) {
        input.lock();
        void startRun(game.seed, game.depth, snap, true);
      }
      break;
    case 'new':
      input.lock();
      void startRun(takeSeed());
      break;
    case 'title':
      toTitle();
      break;
  }
};
screens.onSettings = (s) => {
  audio.setVolumes(s.music, s.sfx, s.voice);
  const q = qualityFor(s);
  quality.scale = q.scale;
  quality.maxDpr = q.maxDpr;
  quality.reflScale = q.reflScale;
  renderer.resize();
};

input.onPause = () => pause();
if (DEBUG && params.has('touch')) input.device = 'touch';
hudTouch();

function hudTouch() {
  const set = () => {
    document.body.classList.toggle('touch', input.device === 'touch');
    layout();
  };
  set();
  input.onAny = set;
}

function layout() {
  const up = input.device === 'touch' && window.innerHeight > window.innerWidth;
  document.body.classList.toggle('upright', up);
  input.setUpright(up);
  hud?.setUpright(up);
}

type Rumbler = { playEffect?: (type: string, o: object) => Promise<unknown> };

function rumble(k: number) {
  if (input.device === 'touch') {
    navigator.vibrate?.(Math.round(18 + 30 * k));
    return;
  }
  if (input.device !== 'pad' || !navigator.getGamepads) return;
  for (const pad of navigator.getGamepads()) {
    const act = (pad as (Gamepad & { vibrationActuator?: Rumbler }) | null)?.vibrationActuator;
    void act?.playEffect?.('dual-rumble', { startDelay: 0, duration: Math.round(90 + 120 * k), weakMagnitude: 0.35 + 0.4 * k, strongMagnitude: 0.2 + 0.6 * k })?.catch(() => {});
  }
}

function onEvent(e: GameEvent) {
  const g = game!;
  switch (e.type) {
    case 'banner':
    case 'hit':
    case 'pickup':
    case 'chain':
      hud?.event(e);
      break;
    case 'hurt':
      hud?.event(e);
      if (e.dmg >= 9) audio.stun(Math.min(1, Math.max(0.25, (e.dmg - 6) / 14)));
      rumble(Math.min(1, Math.max(0.25, e.dmg / 14)));
      break;
    case 'boss':
      audio.setMusic(e.on ? 'boss' : g.theme.music, e.on ? 1 : 3);
      break;
    case 'lift':
      liftT = 0;
      audio.setMusic('lift', 2.5);
      break;
    case 'dead':
      deadT = 0;
      audio.setMusic('', 2.5);
      radio.clear();
      break;
    case 'market':
      openMarket();
      break;
    case 'radio':
      radio.say(e.line, e.delay, e.ttl);
      break;
    case 'won':
      state = 'over';
      input.setEnabled(false);
      input.unlock();
      hud?.show(false);
      screens.stats('won', g.stats);
      screens.show('won');
      audio.setMusic('title', 3);
      break;
  }
}

function openMarket() {
  const g = game!;
  if (state !== 'play') return;
  state = 'market';
  input.setEnabled(false);
  input.unlock();
  hud?.show(false);
  audio.play('door_open', undefined, undefined, 0.6);
  const view = () => ({ credits: g.player.credits, ...g.marketOffers() });
  screens.market(
    view(),
    (id, sell) => {
      const msg = g.marketDeal(id, sell);
      const ok = !msg.startsWith('!');
      audio.play(ok ? (sell ? 'pick_ammo' : 'pick_weapon') : 'empty', undefined, undefined, 0.8);
      screens.refreshMarket(view(), ok ? msg : msg.slice(1), ok);
      paintedPause = false;
    },
    () => {
      input.lock();
      beginPlay();
    },
  );
}

function toImplant() {
  const g = game!;
  state = 'implant';
  input.setEnabled(false);
  input.unlock();
  hud?.show(false);
  const next = g.depth + 1;
  screens.implant(g.implantChoices(3), g.player.implants, next, (id) => {
    g.applyImplant(id);
    audio.play('implant', undefined, undefined, 0.8);
    input.lock();
    void enterFloor(next).then(beginPlay);
  });
}

let last = performance.now();
let ema = 1 / 60;
let dynT = 0;
let paintedPause = false;

function tick(dt: number, raw: number) {
  screens.poll(dt);
  if (state === 'play' || state === 'over' || state === 'implant') radio.update(dt);
  const g = game;
  if (!g || state !== 'play') {
    if (g && (state === 'pause' || state === 'implant' || state === 'over' || state === 'market') && !paintedPause) {
      paintedPause = true;
      draw(g);
    }
    return;
  }
  paintedPause = false;
  const inp = input.frame(dt);
  if (dbg.input) Object.assign(inp, dbg.input);
  if (dbg.god) g.player.ghostT = Math.max(g.player.ghostT, 0.5);
  g.update(dt, inp);
  for (const e of g.events) onEvent(e);
  g.events.length = 0;
  if (fadeIn) {
    g.fade = Math.min(1, g.fade + dt * 1.4);
    if (g.fade >= 1) fadeIn = false;
  }
  if (liftT >= 0) {
    liftT += dt;
    g.fade = Math.max(0, 1 - Math.max(0, liftT - 0.6) / 1.0);
    if (liftT > 1.9) {
      liftT = -1;
      toImplant();
    }
  }
  if (deadT >= 0) {
    deadT += dt;
    if (deadT > 2.4 && state === 'play') {
      deadT = -1;
      state = 'over';
      input.setEnabled(false);
      input.unlock();
      hud?.show(false);
      screens.stats('dead', g.stats);
      screens.show('dead');
    }
  }
  const p = g.player;
  audio.listener.x = p.x;
  audio.listener.z = p.z;
  audio.listener.yaw = topDown ? 0 : p.yaw;
  draw(g);
  if (hud) {
    hud.device = input.device;
    hud.padKind = input.padKind;
  }
  hud?.update(g, dt, !!g.target && g.mode === 'play');
  const sb = input.spellBtns;
  sb.Arc.classList.toggle('wait', g.arcCd > 0);
  sb.Flare.classList.toggle('wait', g.flareCd > 0);
  sb.Over.classList.toggle('full', g.od >= 1);
  sb.Arc.style.setProperty('--k', String(1 - Math.max(0, g.arcCd) / ARC_CD));
  sb.Flare.style.setProperty('--k', String(1 - Math.max(0, g.flareCd) / FLARE_CD));
  sb.Over.style.setProperty('--k', String(g.od));
  input.dashBtn.classList.toggle('wait', p.dashCd > 0);
  if (topDown && hud) {
    const c = (input.device === 'mouse' && input.cursorAt()) || topDown.screenOf(topDown.aimX, TD_GUN_Y, topDown.aimZ);
    hud.reticle(c, g.mode === 'play' && p.alive);
  }
  dynamicResolution(raw);
}

function draw(g: Game) {
  renderer.view.view = topDown ? null : (g.views[GUNS[g.player.gun].model] ?? null);
  g.draw(renderer);
  renderer.render(g.frameView(renderer.vw / renderer.vh));
}

function dynamicResolution(raw: number) {
  if (raw <= 0 || raw > 0.25 || document.hidden) return;
  ema += (raw - ema) * 0.05;
  dynT += raw;
  if (dynT < 1.5 || settings.quality !== 'auto') return;
  dynT = 0;
  const top = qualityFor(settings).scale;
  let s = quality.scale;
  if (ema > 1 / 40 && s > 0.5) s = Math.max(0.5, s - 0.08);
  else if (ema < 1 / 56 && s < top) s = Math.min(top, s + 0.04);
  if (s !== quality.scale) {
    quality.scale = s;
    renderer.applyScale();
  }
}

function loop(now: number) {
  requestAnimationFrame(loop);
  const raw = (now - last) / 1000;
  last = now;
  if (dbg.manual) return;
  tick(Math.min(1 / 20, Math.max(0, raw)), raw);
}

audio.occluded = (x, z) => {
  const g = game;
  if (!g) return false;
  return !g.level.los(g.player.x, 1.5, g.player.z, x, 1.3, z);
};

window.addEventListener('resize', () => {
  layout();
  renderer.resize();
  paintedPause = false;
});
new ResizeObserver(() => {
  renderer.resize();
  paintedPause = false;
}).observe(canvas);
document.addEventListener('visibilitychange', () => {
  if (DEBUG) return;
  if (document.hidden) {
    pause();
    audio.suspend(true);
  } else audio.suspend(false);
});
let voicesAsked = false;
function unlockAudio() {
  audio.unlock();
  if (voicesAsked || !audio.ctx) return;
  voicesAsked = true;
  setTimeout(() => audio.preloadVoices(RADIO_LINES), 2500);
}
const firstGesture = () => {
  unlockAudio();
  if (state === 'title') audio.setMusic('title', 2);
  window.removeEventListener('pointerdown', firstGesture);
  window.removeEventListener('keydown', firstGesture);
};
window.addEventListener('pointerdown', firstGesture);
window.addEventListener('keydown', firstGesture);

if (DEBUG) {
  const hc = {
    get game() {
      return game;
    },
    get state() {
      return state;
    },
    renderer,
    input,
    audio,
    screens,
    get hud() {
      return hud;
    },
    dbg,
    step(n = 1, dt = 1 / 60, inp: Partial<GameInput> | null = null) {
      dbg.manual = true;
      dbg.input = inp;
      for (let i = 0; i < n; i++) tick(dt, dt);
      dbg.input = null;
      return state;
    },
    run() {
      dbg.manual = false;
    },
    start(depth = 1, seed = 1234) {
      return startRun(seed, depth);
    },
    god(on = true) {
      dbg.god = on;
    },
    give() {
      const p = game?.player;
      if (!p) return;
      for (const g of GUN_ORDER) {
        p.guns.add(g);
        p.mag[g] = p.magSize(g);
        const def = GUNS[g];
        if (def.ammo !== 'none') p.ammo[def.ammo] = def.maxAmmo;
      }
      p.hp = p.maxHp;
      p.armor = 100;
    },
    killAll() {
      const g = game;
      if (!g) return;
      for (const f of g.foes) if (f.alive && f.state !== 'spawn') f.die(g);
    },
    floor(n: number) {
      if (game) return enterFloor(n).then(beginPlay);
    },
    tp(x: number, z: number, yaw?: number) {
      const p = game?.player;
      if (!p) return;
      p.x = x;
      p.z = z;
      if (yaw !== undefined) p.yaw = yaw;
    },
    look(yaw: number, pitch = 0) {
      const p = game?.player;
      if (!p) return;
      p.yaw = yaw;
      p.pitch = pitch;
    },
    walk(pts: [number, number][], maxN = 900) {
      const g = game;
      if (!g) return null;
      let i = 0;
      let n = 0;
      while (i < pts.length && n < maxN) {
        const p = g.player;
        const [tx, tz] = pts[i];
        const dx = tx - p.x;
        const dz = tz - p.z;
        if (Math.hypot(dx, dz) < 0.7) {
          i++;
          continue;
        }
        const dy = Math.atan2(Math.sin(Math.atan2(-dx, -dz) - p.yaw), Math.cos(Math.atan2(-dx, -dz) - p.yaw));
        hc.step(1, 1 / 60, { dyaw: -dy * 0.3, my: Math.abs(dy) < 0.5 ? 1 : 0.2 });
        n++;
        if (state !== 'play' || g.mode !== 'play') break;
      }
      return { i, n, x: g.player.x, z: g.player.z, hp: g.player.hp, mode: g.mode, lock: g.lockInfo() };
    },
    fight(maxN = 600, room?: number) {
      const g = game;
      if (!g) return null;
      let n = 0;
      while (n < maxN) {
        const p = g.player;
        const foes = g.foes.filter((f) => f.alive && f.state !== 'spawn' && (room === undefined || f.room === room));
        if (!foes.length) {
          hc.step(1);
          n++;
          if (!g.lockInfo()) break;
          continue;
        }
        foes.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
        const f = foes[0];
        const dx = f.x - p.x;
        const dz = f.z - p.z;
        const want = Math.atan2(-dx, -dz);
        const dy = Math.atan2(Math.sin(want - p.yaw), Math.cos(want - p.yaw));
        const pitchTo = Math.atan2(f.cy - 1.62, Math.hypot(dx, dz));
        hc.step(1, 1 / 60, { dyaw: -dy * 0.35, dpitch: -(pitchTo - p.pitch) * 0.35, fire: Math.abs(dy) < 0.08, mx: Math.sin(n / 40) });
        n++;
        if (g.mode !== 'play') break;
      }
      const p = g.player;
      return { n, hp: Math.round(p.hp), armor: p.armor, mode: g.mode, lock: g.lockInfo(), kills: g.stats.kills, shots: g.stats.shots, hits: g.stats.hits };
    },
    info() {
      const g = game;
      if (!g) return null;
      return {
        start: g.plan.start,
        exit: g.plan.exit,
        rooms: g.plan.rooms.map((r) => `${r.id}:${r.kind}@${r.x},${r.z} ${r.w}x${r.h} ${r.state} waves=${r.waves.map((w) => w.length).join('/')} doors=${r.doors.join(',')}`),
        doors: g.plan.doors.map((d) => `${d.id}:c${d.cx},${d.cz} ${d.axis}${(d as { lift?: string }).lift ? ' ' + (d as { lift?: string }).lift : ''}${d.locked ? ' locked' : ''}`),
      };
    },
  };
  (window as unknown as { __hc: typeof hc }).__hc = hc;
}

requestAnimationFrame(loop);
void boot().catch((err) => {
  console.error(err);
  screens.loading(1, String(err?.message ?? err).toUpperCase().slice(0, 80));
});

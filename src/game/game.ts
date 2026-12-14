import type * as THREE from 'three';
import { clamp, wrapAngle } from '../core/math';
import { Rng, hashSeed } from '../core/rng';
import { AMMO_PACK, BODY_SKINS, LAIR_BOSSES, DEBRIS, FOE_CLASS_NAME, FOES, STRONG_VS, GUN_KEYS, GUN_ORDER, GUN_PRICE, GUN_SKINS, GUNS, MAX_UPGRADE, UPGRADE_NAME, gunVs, upgradePrice, IMPLANTS, type AmmoKind, type GunDef, type GunId, type ProjDef, type ImplantDef } from '../data/defs';
import { FLOORS, isBossFloor, themeFor, type Theme } from '../data/themes';
import { generateFloor } from '../gen/dungeon';
import type { GunView, WorldAtlas } from '../render/assets';
import type { DynLight, FrameView, Renderer } from '../render/renderer';
import type { Anim, SpriteDraw } from '../render/sprites';
import { Level, type RayHit } from '../world/level';
import { bakeLightmap, poolLights, sampleLight, type Lightmap } from '../world/lightmap';
import { C, CELL, type Door, type EnemyKind, type FloorObjective, type FloorPlan, type PickupKind, type PropSpot, type Room } from '../world/types';
import { Bullets, BULLET_COLORS, LANE, paced, type Bullet, type BulletSpec, type BulletWorld } from './bullets';
import { Foe, tierOf, type FoeWorld } from './foes';
import { Breakage } from './breakage';
import { CRACKS, CRATER, FIRE, Fx, SMOKE } from './fx';
import { skins, type SkinSlot } from './skins';
import { Hazards } from './hazards';
import { FlowField } from './nav';
import { EYE, Player, type MoveInput } from './player';
import { TD_COVER, TD_GUN_Y, TD_REACH, TD_SHOT_K, type TopDown } from './topdown';

export type Aim = { kind: 'point'; x: number; y: number } | { kind: 'dir'; x: number; y: number };

export interface GameInput extends MoveInput {
  fire: boolean;
  arc?: boolean;
  flare?: boolean;
  over?: boolean;
  /** open the black market (when standing at the kiosk) */
  market?: boolean;
  reload: boolean;
  weapon: GunId | null;
  /** number key 1–7 pressed this frame (0 = none) */
  slot: number;
  cycle: number;
  assist: number;
  autoFire: boolean;
  aim?: Aim | null;
}

export type GameEvent =
  | { type: 'banner'; title: string; tone: 'alert' | 'ok' | 'info'; sub?: string }
  | { type: 'hit'; kill: boolean; eff?: number }
  | { type: 'hurt'; dir: number; dmg: number }
  | { type: 'pickup'; text: string }
  | { type: 'lift' }
  | { type: 'dead' }
  | { type: 'won' }
  | { type: 'boss'; on: boolean }
  | { type: 'chain'; n: number }
  | { type: 'radio'; line: string; delay?: number; ttl?: number }
  | { type: 'market' };

interface Pickup {
  kind: PickupKind;
  x: number;
  z: number;
  taken: boolean;
  t: number;
}

interface Beam {
  on: boolean;
  x: number;
  y: number;
  z: number;
  a: number;
  len: number;
  warn: boolean;
}

export type Mode = 'play' | 'lift' | 'dead' | 'won';

export const PICK_TEXT: Record<PickupKind, string> = {
  health: 'MEDGEL',
  healthBig: 'FIELD KIT',
  armor: 'ARMOR PLATE',
  armorBig: 'ARMOR VEST',
  ammoBullets: 'ROUNDS',
  ammoShells: 'SHELLS',
  ammoCells: 'CELLS',
  ammoGrenades: 'GRENADES',
  ammoRockets: 'ROCKETS',
  ammoBolts: 'BOLTS',
  ammoFuel: 'FUEL',
  wKestrel: 'KESTREL',
  wBreaker: 'BREAKER',
  wLance: 'LANCE',
  wViper: 'VIPER',
  wWasp: 'WASP',
  wHawk: 'HAWK',
  wOsprey: 'OSPREY',
  wTempest: 'TEMPEST',
  wThumper: 'THUMPER',
  wComet: 'COMET',
  wUzi: 'MAMBA',
  wBurst: 'TALON',
  wCrossbow: 'QUILL',
  wLaser: 'PRISM',
  wFlamer: 'DRAGON',
  wPaint: 'SPLAT',
  wMortar: 'ATLAS',
  pRapid: 'RAPID FIRE',
  pSpread: 'SPREAD SHOT',
  pVolt: 'VOLT ROUNDS',
  pBlaze: 'BLAZE ROUNDS',
  keycard: 'LIFT KEYCARD',
  cache: 'IMPLANT CACHE',
};

/** Which gun each weapon pickup gives. */
export const PICK_GUN: Partial<Record<PickupKind, GunId>> = {
  wKestrel: 'kestrel', wBreaker: 'breaker', wLance: 'lance', wViper: 'viper', wWasp: 'wasp', wHawk: 'hawk',
  wOsprey: 'osprey', wTempest: 'tempest', wThumper: 'thumper', wComet: 'comet', wUzi: 'uzi', wBurst: 'burst', wCrossbow: 'crossbow',
  wLaser: 'laser', wFlamer: 'flamer', wPaint: 'paint', wMortar: 'mortar',
};
/** Pickups without a 3D model of their own borrow one. */
const PK_LOOK: Partial<Record<PickupKind, PickupKind>> = {
  ammoGrenades: 'ammoShells', ammoRockets: 'ammoCells', ammoBolts: 'ammoBullets', ammoFuel: 'ammoCells',
};

const PAINT: [number, number, number][] = [
  [2.2, 0.3, 1.6],
  [0.3, 2.0, 0.4],
  [0.3, 0.9, 2.4],
  [2.4, 1.9, 0.2],
  [2.4, 0.7, 0.1],
  [1.2, 0.3, 2.4],
];

export interface MarketOffer {
  id: string;
  name: string;
  kind: string;
  price: number;
  /** can be bought / sold right now */
  ok: boolean;
  /** small label on the right instead of a price (OWNED, ON, MAX) */
  tag?: string;
  /** section heading shown above this row */
  sec?: string;
  /** colour swatch for skins */
  sw?: [number, number, number] | 'rainbow';
}

interface Round {
  kind: ProjDef['kind'];
  /** gun that fired it (for monster matchups) */
  gun: GunId;
  /** enemies a flame has already scorched */
  hit?: Set<Foe>;
  col?: [number, number, number];
  life: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  t: number;
  r: number;
  dmg: number;
}

export const BOOSTS = ['pRapid', 'pSpread', 'pVolt', 'pBlaze'] as const;
export type BoostKind = (typeof BOOSTS)[number];
export const BOOST_COL: Record<BoostKind, [number, number, number]> = {
  pRapid: [1.5, 0.95, 0.25],
  pSpread: [0.55, 1.45, 0.6],
  pVolt: [0.45, 1.05, 1.6],
  pBlaze: [1.6, 0.42, 0.14],
};
const BOOST_TIME = 12;

const DEATH: Record<EnemyKind, [number, number, number]> = {
  gnat: [0.42, 0, 0],
  skitter: [0.68, 0, 0],
  kite: [0.75, 0, 0],
  warden: [0.85, 0, 0],
  doll: [0.8, 0, 0],
  lancer: [0.9, 0, 0],
  sentry: [1.15, 30, 0],
  spindle: [1.35, 40, 0],
  bulwark: [1.3, 40, 0],
  mortar: [1.55, 55, 2.5],
  ox: [2.1, 70, 3.5],
  matriarch: [3, 0, 0],
  tick: [2.2, 70, 1.5],
  ram: [1.3, 40, 0],
  auger: [1.2, 35, 0],
  brood: [1.9, 60, 2.5],
};

const ROLE_BANNER: Record<NonNullable<Room['role']>, [string, string]> = {
  holdout: ['HOLD THE UPLINK', 'STAY IN THE RING'],
  generator: ['GENERATOR', 'STAY IN THE RING TO POWER IT'],
  vault: ['VAULT', 'ELITE GUARD  ·  IMPLANT CACHE'],
  gauntlet: ['GAUNTLET', 'SENTRY LINE'],
  courier: ['COURIER', 'IT RUNS  ·  IT HAS THE KEYCARD'],
  lair: ['BOSS LAIR', 'OPTIONAL BOSS  ·  BIG REWARD'],
};

export type RoomEvent = '' | 'storm' | 'swarm' | 'champion' | 'blitz';
const EVENT_SUB: Record<RoomEvent, string> = { '': '', storm: 'STORM CELL', swarm: 'SWARM', champion: 'CHAMPION', blitz: 'BLITZ' };

/** how close to a terminal or generator counts as holding it */
export const HOLD_R = 4.6;
const HOLD_TIME = { holdout: 20, generator: 14 };
const GOLD: [number, number, number] = [1.7, 1.2, 0.3];
const KEY_COL: [number, number, number] = [1.6, 0.45, 1.5];

export interface Marker {
  x: number;
  z: number;
  col: string;
}

export const ARC_CD = 6;
export const FLARE_CD = 9;
/** how many foes one overdrive can chain through */
export const OD_MAX = 8;

export interface BlastOpts {
  r: number;
  /** player gun that caused it (for monster matchups) */
  gun?: GunId;
  dmg: number;
  rin?: number;
  fire?: boolean;
  burn?: number;
  burnFoes?: boolean;
  by?: Foe;
  props?: number;
  shake?: number;
  sound?: string;
  scar?: boolean;
  boss?: boolean;
}

const rayHit: RayHit = { t: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, what: 'none' };
const _mu = { x: 0, y: 0, z: 0 };
const VIEWS = ['front', 'front34', 'side', 'back34', 'back'];

function standFrame(a: Anim): number {
  if (a.stand === undefined) {
    let best = 0;
    for (let i = 1; i < a.frames.length; i++) if (a.frames[i].w < a.frames[best].w) best = i;
    a.stand = best;
  }
  return a.stand;
}

export class Game implements FoeWorld {
  readonly player = new Player();
  readonly fx: Fx;
  foes: Foe[] = [];
  readonly bullets = new Bullets();
  pickups: Pickup[] = [];
  plan!: FloorPlan;
  level!: Level;
  flow!: FlowField;
  theme!: Theme;
  lm!: Lightmap;
  depth = 1;
  time = 0;
  frameDt = 1 / 60;
  mode: Mode = 'play';
  modeT = 0;
  events: GameEvent[] = [];
  views: Partial<Record<GunId, GunView>> = {};
  sound: (name: string, x?: number, z?: number, vol?: number, rate?: number) => void = () => {};
  near: (name: string, vol?: number) => void = () => {};
  breakage!: Breakage;
  private timers: { t: number; fn: () => void }[] = [];
  readonly warns: { x: number; z: number; r: number; t: number; life: number; kind: 'strike' | 'fire' }[] = [];
  private quakes: { x: number; z: number; t: number; max: number; dmg: number; hit: boolean; spokes: number[]; next: number[] }[] = [];
  readonly rounds: Round[] = [];
  /** black-market kiosk on this floor */
  market: { x: number; z: number; yaw: number } | null = null;
  /** Rin is standing at the kiosk */
  nearMarket = false;
  /** gun of the shot being fired, and the best matchup it hit (1.5 strong, 0.65 weak) */
  private shotGun: GunId = 'hornet';
  private shotEff = 1;
  readonly flares: { x: number; y: number; z: number; vx: number; vy: number; vz: number; t: number }[] = [];
  chain = 0;
  chainT = 0;
  score = 0;
  od = 0;
  arcCd = 0;
  flareCd = 0;
  boost: BoostKind | null = null;
  boostT = 0;
  private boostHitT = 0;
  roomEv: RoomEvent[] = [];
  private evT: number[] = [];
  propHost: { geo: THREE.BufferGeometry | null; hide: (i: number) => void } | null = null;
  private hitStop = 0;
  private stopAt = -1;
  private hurtSoundAt = -1;
  stats = { kills: 0, shots: 0, hits: 0, time: 0, damage: 0, floors: 0, score: 0, chain: 0 };
  readonly rng: Rng;
  private doorStamp = 0;
  private roomWave: number[] = [];
  private roomTimer: number[] = [];
  private exitDoor: (Door & { lift?: string }) | null = null;
  private exitN = { x: 0, z: 0 };
  liftOnline = false;
  boss: Foe | null = null;
  private beam: Beam = { on: false, x: 0, y: 0, z: 0, a: 0, len: 0, warn: false };
  td: TopDown | null = null;
  private beamSparkT = 0;
  private readonly openAt = (x: number, z: number) => this.level.free(x, z, 0.04);
  private flickers: DynLight[] = [];
  private flickerBase: { r: number; g: number; b: number; f: number; seed: number }[] = [];
  target: Foe | null = null;
  private targetT = 0;
  private asked = new Map<string, number>();
  private briefT = 0;
  private hitTimes: number[] = [];
  private hitSoundT = 0;
  private alertT = 0;
  fov = 74;
  fade = 1;
  private pickFlash = 0;
  private whiteFlash = 0;
  objective = '';
  hazards!: Hazards;
  /** what this floor asks for before the lift will run */
  goal: FloorObjective = 'lift';
  gens = 0;
  gensNeed = 0;
  keycard = false;
  courier: Foe | null = null;
  private holdT: number[] = [];
  private greeted = new Set<number>();
  private wonT = -1;
  floorT = 0;
  private startShut = false;

  constructor(
    readonly atlas: WorldAtlas,
    readonly seed: number,
  ) {
    this.fx = new Fx(atlas);
    this.fx.solid = (x, z) => !!this.level && !this.level.free(x, z, 0.05);
    this.rng = new Rng(seed ^ 0x5eed);
  }

  get px() {
    return this.player.x;
  }
  get pz() {
    return this.player.z;
  }
  get pvx() {
    return this.player.vx;
  }
  get pvz() {
    return this.player.vz;
  }
  get pGhost() {
    return this.player.ghostT > 0;
  }
  get reach() {
    return this.td ? TD_REACH : 1;
  }
  inView(x: number, z: number) {
    return this.td ? this.td.inView(x, z) : true;
  }

  sfx(name: string, x?: number, z?: number, vol = 1, rate = 1) {
    this.sound(name, x, z, vol, rate);
  }

  bullet(x: number, y: number, z: number, a: number, spec: BulletSpec) {
    this.bullets.spawn(x, y, z, a, this.td ? paced(spec, TD_SHOT_K) : spec);
  }

  private graceT = 0;
  private impactsThisFrame = 0;

  private bulletWorld: BulletWorld = {
    level: null as unknown as Level,
    px: 0,
    pz: 0,
    hittable: false,
    hitPlayer: (b: Bullet) => {
      if (this.graceT > 0) return;
      this.hurtPlayer(b.dmg, b.x - b.vx, b.z - b.vz);
      this.graceT = 0.22;
      const c = BULLET_COLORS[b.color];
      this.fx.flash(b.x, b.y, b.z, c[0] * 0.6, c[1] * 0.6, c[2] * 0.6, 2.5, 0.1);
    },
    impact: (b: Bullet, x: number, y: number, z: number) => {
      if (this.theme.key === 'servers') this.breakage.blast(x, y, z, 0.75, b.dmg * 2.4, 3, 'rack');
      if (this.impactsThisFrame > 6) return;
      const p = this.player;
      if (Math.abs(x - p.x) + Math.abs(z - p.z) > 26) return;
      this.impactsThisFrame++;
      this.fx.spawn('fx_spark', x, y, z, { scale: b.kind === 'slug' ? 0.55 : 0.28 });
      if (b.kind === 'slug') this.sfx('boom', x, z, 0.35);
    },
    landed: (b: Bullet, x: number, z: number) => {
      const p = this.player;
      if (Math.abs(x - p.x) + Math.abs(z - p.z) < 26) {
        this.fx.explode(x, 0.35, z, { r: 0.9, shake: 0 });
        this.sfx('explode_small', x, z, 0.6);
      }
      this.breakage.blast(x, 0.4, z, 1.0, 60, 5);
      if (this.bulletWorld.hittable && Math.hypot(x - p.x, z - p.z) < 1.5) this.hurtPlayer(b.dmg, x, z);
    },
  };

  private marks: { key: string; x: number; z: number; k: number }[] = [];

  mark(key: string, x: number, z: number, k = 1) {
    if (this.marks.length < 16) this.marks.push({ key, x, z, k });
  }

  hurtPlayer(dmg: number, fromX: number, fromZ: number) {
    const p = this.player;
    if (!p.alive || this.mode !== 'play') return;
    if (p.ghostT > 0) return;
    const hp0 = p.hp;
    const ar0 = p.armor;
    const lost = p.hurt(dmg);
    this.stats.damage += dmg;
    p.lastHurt = this.time;
    const ang = Math.atan2(-(fromX - p.x), -(fromZ - p.z));
    const rel = wrapAngle(ang - (this.td ? 0 : p.yaw));
    this.events.push({ type: 'hurt', dir: rel, dmg });
    if (this.time - this.hurtSoundAt > 0.07) {
      this.hurtSoundAt = this.time;
      const armored = ar0 - p.armor >= lost;
      this.near(dmg >= 11 ? 'hurt_heavy' : armored ? 'hurt_armor' : 'hurt', clamp(0.6 + dmg / 22, 0.65, 1));
    }
    const k = clamp(dmg / 12, 0.35, 1.4);
    p.punch(rel, k);
    p.hurtK = clamp(0.55 + dmg / 18, 0.6, 1.3);
    p.hurtDir = rel;
    if (dmg >= 14) this.fx.shake(0.008, 0.25);
    if (!p.alive) {
      this.mode = 'dead';
      this.modeT = 0;
      this.events.push({ type: 'dead' });
      this.radio('dead', 0.9, undefined, 0);
      return;
    }
    this.hitTimes.push(this.time);
    while (this.time - this.hitTimes[0] > 2.5) this.hitTimes.shift();
    if (this.hitTimes.length >= 3) this.radio('dash', 0.4, 8);
    const low = p.maxHp * 0.3;
    if (hp0 >= low && p.hp < low) this.radio('lowhp', 0.6, 6, 0);
  }

  private radio(line: string, delay = 0, ttl?: number, again = 20) {
    const t = this.asked.get(line);
    if (t !== undefined && this.time - t < again) return;
    this.asked.set(line, this.time);
    this.events.push({ type: 'radio', line, delay, ttl });
  }

  /** a one-off hint about how this zone works */
  tip(line: string) {
    this.radio(line, 0.5, 12, 1e9);
  }

  /** a kill that was not the player's own shot: a train, a vent, a terminal */
  felled(f: Foe) {
    this.onKill(f, true);
  }

  private briefFoes() {
    const p = this.player;
    const ey = this.eyeY();
    for (const f of this.foes) {
      if (!f.alive || f.hidden || f.alpha < 0.6) continue;
      const line = f.kind === 'matriarch' ? (this.depth >= FLOORS ? 'foe_matriarch_final' : 'foe_matriarch') : 'foe_' + f.kind;
      const t = this.asked.get(line);
      if (t !== undefined && this.time - t < 20) continue;
      const dx = f.x - p.x;
      const dz = f.z - p.z;
      if (Math.hypot(dx, dz) > 24) continue;
      if (this.td) {
        if (Math.abs(dx) > 12 || dz < -11 || dz > 5) continue;
        if (!this.level.los(p.x, TD_GUN_Y, p.z, f.x, TD_GUN_Y, f.z)) continue;
      } else {
        if (Math.abs(wrapAngle(Math.atan2(-dx, -dz) - p.yaw)) > 0.75) continue;
        if (!this.level.los(p.x, ey, p.z, f.x, f.cy, f.z)) continue;
      }
      this.radio(line, 0.3, 12);
    }
  }

  spawnFoe(kind: EnemyKind, x: number, z: number, room: number, mother?: Foe): Foe | null {
    if (this.foes.filter((f) => f.alive).length > 40) return null;
    const f = new Foe(kind, x, z, room, false, this.depth);
    f.state = 'spawn';
    f.t = 0;
    this.foes.push(f);
    if (mother) {
      f.mother = mother;
      f.t = 0.25;
      f.face = mother.face + Math.PI;
      this.fx.sparks(x, 1.5, z, 0, 1, 0, 6, 3);
      return f;
    }
    this.fx.glitch(x, z, FOES[kind].cy * 2 + 0.2);
    this.sfx('teleport', x, z, 0.8);
    return f;
  }

  detonate(f: Foe) {
    const strong = f.elite || f.champion;
    this.blast(f.x, 0.45, f.z, { r: strong ? 2.8 : 2.3, dmg: strong ? 90 : 70, rin: 10 + this.depth * 1.1, burn: 1.5, burnFoes: true, by: f, props: 120, shake: 0.012, sound: 'explode_big' });
    f.die(this);
  }

  crash(x: number, z: number, a: number) {
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    this.fx.explode(x, 0.6, z, { r: 0.9, fire: false, shake: 0.012 });
    this.fx.sparks(x, 0.7, z, -ca, 0.6, -sa, 16, 6);
    this.fx.dust(x, z, 6, 0.5, 2.5, -ca, -sa);
    this.sfx('ram_crash', x, z, 1);
    this.breakage.blast(x, 0.6, z, 1.4, 160, 6);
  }

  burst(x: number, z: number, dmg: number) {
    this.fx.explode(x, 0.15, z, { r: 1.1, fire: false, shake: 0.01 });
    this.fx.dust(x, z, 10, 0.55, 3.2);
    this.fx.scar(x, z, 1.8, CRATER, [0.5, 0.3, 0.2], 0.6, 0.5);
    this.sfx('auger_burst', x, z, 1);
    const p = this.player;
    if (Math.hypot(p.x - x, p.z - z) < 1.5) this.hurtPlayer(dmg, x, z);
    this.breakage.blast(x, 0.4, z, 1.3, 110, 5);
  }

  bossBeam(on: boolean, x: number, y: number, z: number, a: number, len: number, warn: boolean) {
    const b = this.beam;
    b.on = on;
    b.x = x;
    b.y = y;
    b.z = z;
    b.a = a;
    b.len = len;
    b.warn = warn;
  }

  setupFloor(depth: number) {
    this.depth = depth;
    this.theme = themeFor(depth, this.seed);
    this.plan = generateFloor(this.seed, depth);
    this.level = new Level(this.plan);
    this.level.cover = this.td ? TD_COVER : 0;
    if (this.td) poolLights(this.plan);
    this.lm = bakeLightmap(this.plan);
    this.flow = new FlowField(this.level);
    this.foes = [];
    this.bullets.clear();
    this.fx.clear();
    this.breakage = new Breakage(this);
    this.timers = [];
    this.warns.length = 0;
    this.quakes = [];
    this.flares.length = 0;
    this.rounds.length = 0;
    this.chain = 0;
    this.chainT = 0;
    this.mode = 'play';
    this.modeT = 0;
    this.floorT = 0;
    this.startShut = false;
    this.boss = null;
    this.liftOnline = false;
    this.beam.on = false;
    this.target = null;
    const plan = this.plan;
    this.roomWave = plan.rooms.map(() => 0);
    this.roomTimer = plan.rooms.map(() => 0);
    this.holdT = plan.rooms.map(() => 0);
    this.greeted.clear();
    this.goal = plan.objective;
    this.gens = 0;
    this.gensNeed = plan.rooms.filter((r) => r.role === 'generator').length;
    this.keycard = false;
    this.courier = null;
    this.hazards = new Hazards(this);
    let lastEv: RoomEvent = '';
    this.roomEv = plan.rooms.map((r) => {
      const e = this.pickEvent(r, lastEv);
      if (e) lastEv = e;
      return e;
    });
    this.evT = plan.rooms.map(() => 0);
    for (const room of plan.rooms) {
      room.state = 'idle';
      if (!room.waves.length) continue;
      for (const s of room.waves[0]) {
        for (const [x, z] of this.swarmAt(s.kind, s.x, s.z)) {
          const f = new Foe(s.kind, x, z, room.id, !!s.elite, depth);
          this.foes.push(f);
          if (s.lord !== undefined) this.makeLord(f, s.lord);
          if (s.kind === 'matriarch') this.boss = f;
          if (s.courier) {
            f.courier = true;
            f.maxHp = f.hp = f.hp * 5;
            f.scale *= 1.2;
            this.courier = f;
          }
        }
      }
    }
    this.pickups = plan.pickups.map((p) => ({ kind: p.kind, x: p.x, z: p.z, taken: false, t: Math.random() * 6 }));
    this.market = plan.market ?? null;
    this.nearMarket = false;
    const p = this.player;
    p.x = plan.start.x;
    p.z = plan.start.z;
    p.yaw = plan.start.yaw;
    p.pitch = 0;
    p.vx = p.vz = 0;
    p.dashT = 0;
    p.hurtT = 0;
    this.exitDoor = plan.doors.find((d) => (d as Door & { lift?: string }).lift === 'exit') ?? null;
    if (this.exitDoor) {
      const d = this.exitDoor;
      for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const q = (d.cz + oz) * plan.w + (d.cx + ox);
        if (plan.cell[q] === C.Open) {
          this.exitN = { x: ox, z: oz };
          break;
        }
      }
    }
    this.flickers = [];
    this.flickerBase = [];
    for (const l of plan.lights) {
      if (!l.flicker) continue;
      this.flickers.push({ x: l.x, y: l.y, z: l.z, r: l.r, g: l.g, b: l.b, radius: l.radius });
      this.flickerBase.push({ r: l.r, g: l.g, b: l.b, f: l.flicker, seed: Math.random() * 100 });
    }
    this.stats.floors = depth;
    this.objective = this.objectiveText();
    const t = this.theme;
    this.events.push({ type: 'banner', title: t.name, tone: 'info', sub: `FLOOR B${depth}  /  ${FLOORS}` });
    if (this.goal === 'generators') this.events.push({ type: 'banner', title: 'LIFT OFFLINE', tone: 'alert', sub: `POWER ${this.gensNeed} GENERATORS` });
    else if (this.goal === 'keycard') this.events.push({ type: 'banner', title: 'LIFT SEALED', tone: 'alert', sub: 'A COURIER HAS THE KEYCARD' });
    if (depth === 1) this.radio('intro', 1.2, undefined, 0);
    else this.radio('zone_' + t.key, 2.2, 25, 0);
    if (this.goal === 'generators') this.radio('obj_generators', 5, 40, 0);
    else if (this.goal === 'keycard') this.radio('obj_keycard', 5, 40, 0);
    if (t.key !== 'transit' && t.key !== 'core') this.radio('tip_' + t.key, depth === 1 ? 16 : 9, 60, 0);
  }

  private stepSfx = (n: string, v?: number) => {
    if (n === 'splash') this.fx.splash(this.player.x, this.player.z, sampleLight(this.lm, this.player.x, this.player.z, this.splashLight));
    this.sfx(n, undefined, undefined, v);
  };
  private splashLight: [number, number, number] = [0, 0, 0];

  isWater(x: number, z: number) {
    const q = this.level.idxAt(x, z);
    return q >= 0 && q < this.plan.water.length && this.plan.water[q] === 1;
  }

  update(dt: number, inp: GameInput) {
    this.time += dt;
    this.frameDt = dt;
    this.modeT += dt;
    this.floorT += dt;
    if (this.mode === 'play') this.stats.time += dt;
    const p = this.player;
    this.hitSoundT -= dt;
    if (this.ejectT > 0 && (this.ejectT -= dt) <= 0) this.eject(true);
    this.alertT -= dt;
    this.pickFlash = Math.max(0, this.pickFlash - dt * 3);
    this.whiteFlash = Math.max(0, this.whiteFlash - dt * 0.8);
    p.hurtT = Math.max(0, p.hurtT - dt * 1.6);
    const sfxHere = (n: string, v?: number) => this.sfx(n, undefined, undefined, v);

    if (this.mode === 'play' && p.alive) {
      if (this.td) this.aimFromAbove(inp);
      this.findTarget(dt, inp.assist);
      if (!this.td) this.assistLook(inp, dt);
      p.move(this.level, inp, dt, this.stepSfx, (x, z) => this.isWater(x, z), !!this.td);
      if (inp.weapon && p.guns.has(inp.weapon)) p.selectGun(inp.weapon);
      else if (inp.slot) p.selectSlot(inp.slot);
      if (inp.cycle) p.cycleGun(inp.cycle);
      if (inp.reload) p.startReload(sfxHere);
      const can = p.updateGun(dt, sfxHere);
      let trigger = inp.fire;
      if (!trigger && inp.autoFire && this.target && this.onTarget(this.target)) trigger = true;
      if (!trigger) p.dryClick = false;
      const rolling = p.dashT > 0;
      const spinUp = GUNS[p.gun].spin;
      if (spinUp) {
        const want = trigger && !rolling && p.gunState === 'ready' && p.mag[p.gun] > 0;
        if (want && p.spin < 1) this.sfxGap('spindle_spin', p.x, p.z, 0.55, 0.5);
        p.spin = clamp(p.spin + (want ? dt / spinUp : -dt / (spinUp * 1.6)), 0, 1);
      } else p.spin = 0;
      if (p.burstLeft > 0) {
        p.burstT -= dt;
        if (p.burstT <= 0) {
          const bd = GUNS[p.gun];
          if (bd.burst && p.mag[p.gun] > 0 && p.gunState === 'ready' && !rolling) {
            this.inBurst = true;
            this.tryFire(inp.assist);
            this.inBurst = false;
            p.burstLeft--;
            p.burstT = bd.burstGap ?? 0.07;
          } else p.burstLeft = 0;
        }
      }
      if (can && trigger && !rolling && p.burstLeft <= 0 && (!spinUp || p.spin >= 1 || p.mag[p.gun] <= 0)) this.tryFire(inp.assist);
      if (!rolling) {
        if (inp.arc && this.arcCd <= 0) this.castArc();
        if (inp.flare && this.flareCd <= 0) this.throwFlare();
        if (inp.over && this.od >= 1) this.overdrive();
      }
      if (p.rolled) {
        p.rolled = false;
        this.fx.dust(p.x, p.z, 4, 0.22, 1.6, -p.dashX * 1.5, -p.dashZ * 1.5);
      }
      this.takePickups();
      const mk = this.market;
      const was = this.nearMarket;
      this.nearMarket = !!mk && Math.hypot(mk.x - p.x, mk.z - p.z) < 1.8;
      if (this.nearMarket && !was) this.sfx('ui_tap', mk!.x, mk!.z, 0.6);
      if (this.nearMarket && inp.market) this.events.push({ type: 'market' });
      const nan = p.imp('nanite');
      if (nan && p.hp < p.maxHp * 0.5 && this.time - p.lastHurt > 3) p.hp = Math.min(p.maxHp * 0.5, p.hp + 2.5 * nan * dt);
    } else {
      p.updateGun(dt, sfxHere);
      p.vx *= Math.pow(0.001, dt);
      p.vz *= Math.pow(0.001, dt);
    }

    this.updateDoors(dt);
    this.updateRooms(dt);
    this.flow.update(p.x, p.z, this.doorStamp);
    const wdt = this.hitStop > 0 ? 0 : dt;
    this.hitStop = Math.max(0, this.hitStop - dt);
    for (const f of this.foes) f.update(this, wdt);
    this.updateBullets(wdt);
    this.updateMayhem(dt, wdt);
    if (this.mode === 'play') this.hazards.update(wdt);
    this.fx.update(wdt);
    this.updateFlicker();
    this.checkLift();
    this.markSeen();
    this.briefT -= dt;
    if (this.briefT <= 0 && p.alive && this.mode === 'play') {
      this.briefT = 0.3;
      this.briefFoes();
    }
    if (this.wonT >= 0) {
      this.wonT += dt;
      if (this.wonT > 3.5 && this.mode === 'play') {
        this.mode = 'won';
        this.modeT = 0;
        this.events.push({ type: 'won' });
      }
    }
  }

  private markSeen() {
    const lv = this.level;
    const cx = Math.floor(this.player.x / CELL);
    const cz = Math.floor(this.player.z / CELL);
    const rid = lv.regionAt(this.player.x, this.player.z);
    if (rid >= 0 && !this.plan.rooms[rid].seen) {
      const room = this.plan.rooms[rid];
      room.seen = true;
      for (const q of room.cells) lv.seen[q] = 1;
    }
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) if (lv.inBounds(cx + dx, cz + dz)) lv.seen[lv.idx(cx + dx, cz + dz)] = 1;
  }

  private updateFlicker() {
    const t = this.time;
    for (let i = 0; i < this.flickers.length; i++) {
      const b = this.flickerBase[i];
      const L = this.flickers[i];
      const n = Math.sin(t * 13.1 + b.seed) * Math.sin(t * 7.3 + b.seed * 2.1) + Math.sin(t * 31 + b.seed) * 0.3;
      const k = n > 0.55 * b.f ? 0.15 : 1;
      L.r = b.r * k;
      L.g = b.g * k;
      L.b = b.b * k;
    }
  }

  private eyeY() {
    return EYE;
  }

  private aimFromAbove(inp: GameInput) {
    const p = this.player;
    const td = this.td!;
    const a = inp.aim;
    let ax = td.aimX - p.x;
    let az = td.aimZ - p.z;
    if (a?.kind === 'point') {
      const g = td.groundAt(a.x, a.y, TD_GUN_Y);
      if (g) {
        ax = g.x - p.x;
        az = g.z - p.z;
      }
    } else if (a?.kind === 'dir') {
      const l = Math.hypot(a.x, a.y) || 1;
      ax = (a.x / l) * 6;
      az = (-a.y / l) * 6;
    } else {
      const d = Math.max(0.5, Math.hypot(ax, az));
      ax = -Math.sin(p.yaw) * d;
      az = -Math.cos(p.yaw) * d;
    }
    if (Math.hypot(ax, az) > 0.35) p.yaw = Math.atan2(-ax, -az);
    td.aimX = p.x + ax;
    td.aimZ = p.z + az;
  }

  private findTarget(dt: number, assist: number) {
    this.targetT -= dt;
    if (this.targetT > 0 && this.target?.alive) return;
    this.targetT = 0.08;
    const p = this.player;
    let best: Foe | null = null;
    let bestScore = Infinity;
    const td = !!this.td;
    const cone = td ? (assist > 0 ? 0.16 + assist * 0.14 : 0.04) : 0.05 + assist * 0.08;
    for (const f of this.foes) {
      if (!f.alive || f.hidden || f.alpha < 0.5) continue;
      const dx = f.x - p.x;
      const dz = f.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > 45 || d < 0.3) continue;
      const yawTo = Math.atan2(-dx, -dz);
      const off = Math.abs(wrapAngle(yawTo - p.yaw));
      const size = Math.atan2(f.radius * 1.3, d);
      if (off > size + cone) continue;
      if (td) {
        if (d > 24 || !this.level.los(p.x, TD_GUN_Y, p.z, f.x, TD_GUN_Y, f.z)) continue;
      } else {
        const pitchTo = Math.atan2(f.cy - this.eyeY(), d);
        const voff = Math.abs(pitchTo - p.pitch);
        if (voff > 0.5 + assist * 0.3) continue;
        if (!this.level.los(p.x, this.eyeY(), p.z, f.x, f.cy, f.z)) continue;
      }
      const score = off / (size + 0.01) + d * 0.01;
      if (score < bestScore) {
        bestScore = score;
        best = f;
      }
    }
    this.target = best;
  }

  private onTarget(f: Foe) {
    const p = this.player;
    const dx = f.x - p.x;
    const dz = f.z - p.z;
    const d = Math.hypot(dx, dz);
    const off = Math.abs(wrapAngle(Math.atan2(-dx, -dz) - p.yaw));
    return off < Math.atan2(f.radius * 1.1, d) + 0.012;
  }

  private assistLook(inp: GameInput, dt: number) {
    const f = this.target;
    if (!f || inp.assist <= 0) return;
    const p = this.player;
    const dx = f.x - p.x;
    const dz = f.z - p.z;
    const d = Math.hypot(dx, dz);
    const yawTo = Math.atan2(-dx, -dz);
    const off = wrapAngle(yawTo - p.yaw);
    const size = Math.atan2(f.radius * 1.3, d);
    if (Math.abs(off) < size * 2.2) {
      const k = 1 - 0.45 * inp.assist;
      inp.dyaw *= k;
      inp.dpitch *= k;
    }
    const moving = Math.abs(inp.mx) + Math.abs(inp.my) > 0.2 || Math.abs(inp.dyaw) > 0.0005;
    if (moving && Math.abs(off) < 0.14) {
      const pull = Math.min(Math.abs(off), 1.1 * inp.assist * dt) * Math.sign(off);
      inp.dyaw -= pull;
    }
    const pitchTo = Math.atan2(f.cy - EYE, d);
    inp.dpitch -= (pitchTo - p.pitch) * Math.min(1, dt * 2.5) * inp.assist * 0.5;
  }

  private aimDir(assist: number, out: { x: number; y: number; z: number }) {
    const p = this.player;
    let yaw = p.yaw;
    let pitch = p.pitch;
    const f = this.target;
    if (f && f.alive) {
      const dx = f.x - p.x;
      const dz = f.z - p.z;
      const d = Math.hypot(dx, dz);
      const yawTo = Math.atan2(-dx, -dz);
      const off = wrapAngle(yawTo - yaw);
      const size = Math.atan2(f.radius * 1.15, d);
      if (this.td) {
        if (assist > 0 && Math.abs(off) < size + 0.16 + assist * 0.14 && Math.abs(off) > size * 0.6) yaw += off - Math.sign(off) * size * 0.5;
      } else if (Math.abs(off) < size + 0.02 + assist * 0.035) {
        pitch = Math.atan2(f.cy - EYE, d);
        if (assist > 0 && Math.abs(off) > size * 0.6) yaw += off - Math.sign(off) * size * 0.5;
      }
    }
    if (this.td) pitch = 0;
    out.x = -Math.sin(yaw) * Math.cos(pitch);
    out.y = Math.sin(pitch);
    out.z = -Math.cos(yaw) * Math.cos(pitch);
  }

  private inBurst = false;

  private tryFire(assist: number) {
    const p = this.player;
    const g = p.gun;
    const def = GUNS[g];
    this.shotGun = g;
    this.shotEff = 1;
    if (p.mag[g] <= 0) {
      if (p.reserve(g) > 0) {
        p.startReload((n, v) => this.sfx(n, undefined, undefined, v));
        return;
      }
      if (!p.dryClick) {
        this.sfx('empty');
        p.dryClick = true;
        const best = p.bestWithAmmo();
        if (best !== g) p.selectGun(best);
      }
      return;
    }
    if (this.boost !== 'pRapid') p.mag[g]--;
    p.fireCd = p.fireRate(g) * (this.boost === 'pRapid' ? 0.55 : 1);
    if (def.burst && !this.inBurst) {
      p.burstLeft = def.burst - 1;
      p.burstT = def.burstGap ?? 0.07;
    }
    p.fireT = 0;
    p.fireDur = def.fireAnim;
    p.kick = def.kick;
    p.muzzle = 1;
    this.stats.shots++;
    if (def.sndGap) {
      const t = this.sfxAt.get(def.sound);
      if (t === undefined || this.time - t >= def.sndGap) {
        this.sfxAt.set(def.sound, this.time);
        this.sfx(def.sound, undefined, undefined, def.vol ?? 1, def.pitch ?? 1);
      }
    } else this.sfx(def.sound, undefined, undefined, def.vol ?? 1, def.pitch ?? 1);
    const look = def.model;
    const dir = { x: 0, y: 0, z: 0 };
    this.aimDir(assist, dir);
    const td = !!this.td;
    if (td) {
      p.aimOff = wrapAngle(Math.atan2(-dir.x, -dir.z) - p.yaw);
      p.aimHold = 0.35;
    }
    const yaw = td ? p.shownYaw() : p.yaw;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);
    const mu = this.td ? this.td.muzzleAt(g, p.x, p.z, yaw, 0, _mu) : null;
    const mx = mu ? mu.x : p.x + fx * 0.55 + rx * 0.2;
    const my = mu ? mu.y : EYE - 0.2 + Math.sin(p.pitch) * 0.5;
    const mz = mu ? mu.z : p.z + fz * 0.55 + rz * 0.2;
    if (g === 'lance') this.fx.flash(mx, my, mz, 0.5, 1.6, 1.7, 7, 0.12);
    else this.fx.flash(mx, my, mz, 1.8, 1.05, 0.45, look === 'breaker' || def.proj || g === 'osprey' ? 8 : 6, 0.06);
    if (td) {
      this.fx.muzzle(g === 'osprey' || g === 'comet' ? 'breaker' : look, this.stats.shots * 0.618);
      if (g === 'lance') this.fx.sparks(mx, my, mz, fx, 0, fz, 3, 5, 1.0, [0.6, 1.7, 1.9]);
      else if (look === 'breaker' || def.proj || g === 'osprey') this.fx.sparks(mx, my, mz, fx, 0, fz, 5, 7, 1.2);
      else if (look === 'hornet' || this.stats.shots % 2 === 0) this.fx.sparks(mx, my, mz, fx, 0, fz, look === 'hornet' ? 2 : 1, 5, 0.9);
    }
    if (g === 'breaker') this.ejectT = 0.32;
    else if (g === 'comet') this.fx.puff(SMOKE, mx - fx * 0.9, my, mz - fz * 0.9, { vx: -fx * 2, vz: -fz * 2, vy: 0.6, size: 0.35, grow: 0.6, life: 0.7, buoy: 0.6 });
    else if (g !== 'lance' && g !== 'laser' && !def.proj) this.eject(false);
    if (def.proj) {
      this.launch(def, mx, my, mz, dir);
      this.wakeOnShot();
      return;
    }
    const dmgK = (1 + 0.18 * p.imp('target')) * p.dmgMul(g);
    let anyHit = false;
    let killed = false;
    const fan = this.boost === 'pSpread';
    const total = def.pellets + (fan ? (def.pellets > 1 ? Math.round(def.pellets * 0.5) : 2) : 0);
    for (let i = 0; i < total; i++) {
      let dx = dir.x;
      let dy = dir.y;
      let dz = dir.z;
      if (fan && def.pellets === 1 && i > 0) {
        const a = (i === 1 ? 1 : -1) * 0.15;
        const c = Math.cos(a);
        const sn = Math.sin(a);
        const nx = dx * c - dz * sn;
        dz = dx * sn + dz * c;
        dx = nx;
      }
      if (def.spread > 0) {
        const a = Math.random() * Math.PI * 2;
        const r = def.spread * Math.sqrt(Math.random()) * (def.pellets > 1 ? 1 : 0.6);
        const ux = rx;
        const uz = rz;
        const upx = -dir.x * dir.y;
        const upy = dir.x * dir.x + dir.z * dir.z;
        const upz = -dir.z * dir.y;
        const ul = Math.hypot(upx, upy, upz) || 1;
        dx += (ux * Math.cos(a) + (upx / ul) * Math.sin(a)) * r;
        dy += ((upy / ul) * Math.sin(a)) * r;
        dz += (uz * Math.cos(a) + (upz / ul) * Math.sin(a)) * r;
        const l = Math.hypot(dx, dy, dz);
        dx /= l;
        dy /= l;
        dz /= l;
      }
      const res = this.hitscan(p.x, td ? TD_GUN_Y : EYE, p.z, dx, dy, dz, def.damage * dmgK, !!def.pierce, mx, my, mz, def.tracer, g === 'osprey' || g === 'breaker' ? g : look, i);
      if (res.hit) anyHit = true;
      if (res.kill) killed = true;
    }
    if (anyHit) {
      this.stats.hits++;
      this.events.push({ type: 'hit', kill: killed, eff: this.shotEff });
      this.near(killed ? 'kill_confirm' : 'hit_tick', killed ? 0.9 : 0.8);
    }
    this.wakeOnShot();
  }

  /** A shot is loud: foes close by wake up. */
  private wakeOnShot() {
    const p = this.player;
    for (const f of this.foes) {
      if (f.awake || !f.alive) continue;
      const d = Math.hypot(f.x - p.x, f.z - p.z);
      if (d < 15 && this.flow.at(f.x, f.z) >= 0 && this.flow.at(f.x, f.z) < 8) f.wake(this, this.alertT > 0 ? true : ((this.alertT = 0.5), false));
    }
  }

  /** Show a matchup on a monster: gold sparks when the gun is strong against it, grey when it shrugs it off. */
  private matchupSpark(f: Foe, vs: number) {
    const y = this.td ? 0.9 : f.cy;
    if (vs > 1) this.fx.sparks(f.x, y, f.z, 0, 1, 0, 5, 4, 1.3, [2.4, 1.8, 0.3]);
    else this.fx.sparks(f.x, y, f.z, 0, 1, 0, 3, 2.5, 0.7, [0.5, 0.5, 0.55]);
  }

  /** Fire a projectile: lobbed (grenade, mortar) to the aim point, or straight (rocket, bolt, flame, paint). */
  private launch(def: GunDef, mx: number, my: number, mz: number, dir: { x: number; y: number; z: number }) {
    const p = this.player;
    const pr = def.proj!;
    const dmg = pr.dmg * (1 + 0.18 * p.imp('target')) * p.dmgMul(def.id);
    const base = { r: pr.r, dmg, t: 0, x: mx, y: my, z: mz, gun: def.id };
    if (pr.kind !== 'grenade' && pr.kind !== 'mortar') {
      let { x: dx, y: dy, z: dz } = dir;
      if (def.spread) {
        dx += (Math.random() - 0.5) * def.spread * 2;
        dz += (Math.random() - 0.5) * def.spread * 2;
        const l = Math.hypot(dx, dy, dz) || 1;
        dx /= l;
        dy /= l;
        dz /= l;
      }
      const sp = (pr.speed ?? 22) * (pr.kind === 'flame' ? 0.85 + Math.random() * 0.3 : 1);
      const life = pr.kind === 'flame' ? 0.42 : pr.kind === 'rocket' ? 3 : 1.6;
      this.rounds.push({
        ...base, kind: pr.kind, life, vx: dx * sp + (pr.kind === 'flame' ? p.vx * 0.6 : 0), vy: this.td ? 0 : dy * sp, vz: dz * sp + (pr.kind === 'flame' ? p.vz * 0.6 : 0),
        hit: pr.kind === 'flame' ? new Set() : undefined,
        col: pr.kind === 'paint' ? PAINT[(Math.random() * PAINT.length) | 0] : undefined,
      });
      return;
    }
    const mortar = pr.kind === 'mortar';
    const far = mortar ? 22 : 14;
    const hd = Math.hypot(dir.x, dir.z) || 1;
    let dx = this.td ? this.td.aimX - p.x : (dir.x / hd) * 10;
    let dz = this.td ? this.td.aimZ - p.z : (dir.z / hd) * 10;
    let d = Math.hypot(dx, dz);
    if (d > far) {
      dx *= far / d;
      dz *= far / d;
      d = far;
    } else if (d < 3) {
      dx = (dir.x / hd) * 3;
      dz = (dir.z / hd) * 3;
      d = 3;
    }
    const T = mortar ? 0.95 + d * 0.025 : 0.34 + d * 0.022;
    const g = 16;
    this.rounds.push({ ...base, kind: pr.kind, life: T + 1, vx: (p.x + dx - mx) / T, vy: (0.15 - my + 0.5 * g * T * T) / T, vz: (p.z + dz - mz) / T });
    if (mortar) this.fx.scar(p.x + dx, p.z + dz, pr.r * 0.5, CRACKS, [1.6, 0.25, 0.1], T, 0, T + 0.2);
  }

  private hits: { f: Foe; t: number }[] = [];
  private ejectT = 0;

  private eject(shell: boolean) {
    const p = this.player;
    const yaw = this.td ? p.shownYaw() : p.yaw;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    if (this.td) {
      const o = this.td.muzzleAt(p.gun, p.x, p.z, yaw, 1, _mu);
      this.fx.casing(o.x + Math.cos(yaw) * 0.06, o.y + 0.04, o.z - Math.sin(yaw) * 0.06, fx, fz, shell);
      return;
    }
    const x = p.x + fx * 0.35 + Math.cos(yaw) * 0.2;
    const y = EYE - 0.25;
    const z = p.z + fz * 0.35 - Math.sin(yaw) * 0.2;
    this.fx.casing(x, y, z, fx, fz, shell);
  }

  private boostHit(f: Foe, x: number, y: number, z: number, dmg: number) {
    if (this.boost === 'pVolt') {
      this.boostHitT = 0.1;
      let best: Foe | null = null;
      let bd = 5.5;
      for (const o of this.foes) {
        if (o === f || !o.alive || o.hidden) continue;
        const d = Math.hypot(o.x - f.x, o.z - f.z);
        if (d < bd) {
          bd = d;
          best = o;
        }
      }
      if (best) {
        this.fx.arc(x, y, z, best.x, best.cy, best.z, 0.16);
        if (best.damage(this, 12 + dmg * 0.5, 0, 0)) this.onKill(best, true);
        else best.stun(0.4);
        this.sfxGap('zap', best.x, best.z, 0.6, 0.08);
      }
    } else if (this.boost === 'pBlaze') {
      this.boostHitT = 0.12;
      this.blast(x, y, z, { r: 0.7, dmg: 18 + dmg * 0.4, props: 40, shake: 0, sound: 'explode_small' });
    }
  }

  private hitscan(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, dmg: number, pierce: boolean, mx: number, my: number, mz: number, col: [number, number, number], g: GunId, pellet: number) {
    const hit = this.level.ray(ox, oy, oz, dx, dy, dz, 90, rayHit);
    const end = hit.t;
    const hits = this.hits;
    hits.length = 0;
    for (const f of this.foes) {
      if (!f.alive || f.hidden) continue;
      const r = f.radius * 1.15;
      const cx = ox - f.x;
      const cz = oz - f.z;
      const a = dx * dx + dz * dz;
      if (a < 1e-8) continue;
      const b = 2 * (dx * cx + dz * cz);
      const c = cx * cx + cz * cz - r * r;
      const disc = b * b - 4 * a * c;
      if (disc < 0) continue;
      let t = (-b - Math.sqrt(disc)) / (2 * a);
      if (t < 0) t = c < 0 ? 0 : -1;
      if (t < 0 || t > end) continue;
      if (!this.td) {
        const y = oy + dy * t;
        const half = f.def.half * f.scale + 0.1;
        if (y < f.cy - half || y > f.cy + half) continue;
      }
      hits.push({ f, t });
    }
    hits.sort((p, q) => p.t - q.t);
    let tEnd = end;
    let killed = false;
    let struck = false;
    const n = pierce ? hits.length : Math.min(1, hits.length);
    for (let i = 0; i < n; i++) {
      const { f, t } = hits[i];
      struck = true;
      const hx = ox + dx * t;
      const hy = oy + dy * t;
      const hz = oz + dz * t;
      let d = dmg;
      if (g === 'breaker') d *= clamp(1.25 - t / 16, 0.45, 1);
      const vs = gunVs(this.shotGun, f.kind);
      d *= vs;
      if (Math.abs(vs - 1) > Math.abs(this.shotEff - 1)) this.shotEff = vs;
      if (vs !== 1 && pellet === 0 && Math.random() < 0.5) this.matchupSpark(f, vs);
      const shielded = !pierce && f.shields(dx, dz);
      if (shielded) {
        d *= 0.08;
        if (this.hitSoundT <= 0.02) this.sfx('hit_wall', hx, hz, 0.7);
      }
      if (f.damage(this, d, dx, dz)) {
        killed = true;
        this.onKill(f);
      }
      if (pellet === 0 && this.boost && this.boostHitT <= 0) this.boostHit(f, hx, hy, hz, d);
      const vy = this.td ? my : hy;
      this.fx.sparks(hx - dx * 0.25, vy, hz - dz * 0.25, -dx, -dy, -dz, pellet < 3 ? 4 : 1, g === 'breaker' ? 6 : 7.5);
      if (pellet === 0 || (pierce && i > 0)) this.fx.flash(hx - dx * 0.45, vy, hz - dz * 0.45, 1.3, 1.0, 0.7, 2.4, 0.07);
      if (pellet < 3 || Math.random() < 0.3) this.fx.spawn('fx_zap', hx - dx * 0.2, vy, hz - dz * 0.2, { scale: 0.55 + Math.random() * 0.3, rate: 1 + Math.random() * 0.3 });
      if (this.hitSoundT <= 0) {
        this.hitSoundT = 0.05;
        this.sfx(f.kind === 'matriarch' ? 'boss_hit' : 'hit_robot', hx, hz, 0.7);
      }
      if (!pierce) tEnd = t;
    }
    if (!struck || pierce) {
      if (hit.what !== 'none') {
        if (pellet < 4 || Math.random() < 0.35) {
          this.fx.spawn('fx_spark', hit.x + hit.nx * 0.06, (this.td ? my : hit.y) + hit.ny * 0.06, hit.z + hit.nz * 0.06, { scale: 0.45 + Math.random() * 0.25, rate: 1 + Math.random() * 0.4 });
        }
        if (pellet === 0 && Math.random() < 0.6) this.sfx('hit_wall', hit.x, hit.z, 0.5);
        if (hit.what !== 'ceil' && pellet < 2 && Math.random() < (g === 'kestrel' ? 0.5 : 1)) this.fx.chips(hit.x, hit.y, hit.z, hit.nx, hit.ny, hit.nz, hit.what);
        if (hit.what === 'prop' && hit.prop !== undefined) this.breakage.shot(hit.prop, g === 'breaker' ? dmg * 1.4 : dmg, hit.x, hit.y, hit.z, dx, dz);
        if (pellet === 0 && this.boost === 'pBlaze' && this.boostHitT <= 0) {
          this.boostHitT = 0.12;
          this.blast(hit.x + hit.nx * 0.2, Math.max(0.3, hit.y), hit.z + hit.nz * 0.2, { r: 0.7, dmg: 18 + dmg * 0.4, props: 40, shake: 0, sound: 'explode_small' });
        }
      }
    }
    const ex = ox + dx * tEnd;
    const ey = oy + dy * tEnd;
    const ez = oz + dz * tEnd;
    if (this.td) {
      const len = tEnd - ((mx - ox) * dx + (mz - oz) * dz);
      const hd = Math.hypot(dx, dz) || 1;
      const da = wrapAngle(Math.atan2(-dx, -dz) - this.player.shownYaw());
      if (g === 'lance') {
        if (len > 0.25) this.fx.gunTracer(mx, my, mz, dx / hd, dz / hd, len, da, col, 0.42, 1.0, 2.2);
        this.fx.flash(ex, my, ez, 0.4, 1.2, 1.3, 5, 0.25);
      } else if (len > 0.25 && pellet < 6) this.fx.gunTracer(mx, my, mz, dx / hd, dz / hd, len, da, col, 0.08, 0.8, 2.0);
    } else if (g === 'lance') {
      this.fx.tracer(mx, my, mz, ex, ey, ez, col, 0.42, 1.0, 2.2);
      this.fx.flash(ex, ey, ez, 0.4, 1.2, 1.3, 5, 0.25);
    } else if (pellet < 6 && Math.random() < (g === 'kestrel' ? 0.55 : 0.9)) {
      this.fx.tracer(mx + dx * 1.2, my + dy * 1.2, mz + dz * 1.2, ex, ey, ez, col, 0.06, 0.8, 1.2);
    }
    return { hit: struck, kill: killed };
  }

  /** Turn a monster into a lair boss: huge, named, painted, with a health bar. */
  private makeLord(f: Foe, i: number) {
    const b = LAIR_BOSSES[i];
    f.champion = true;
    f.title = b.title;
    f.tint = b.tint;
    f.maxHp = f.hp = f.def.hp * b.hp * (1 + 0.18 * (this.depth - 1));
    f.scale *= b.scale;
  }

  /** A lair boss is down: a pile of credits, a gun you don't have yet, and an implant cache. */
  private lordDown(f: Foe) {
    const p = this.player;
    const bonus = 250 + 75 * this.depth;
    p.credits += bonus;
    this.score += 2500;
    this.events.push({ type: 'banner', title: `${f.title} DEFEATED`, tone: 'ok', sub: `+¤${bonus}  ·  LOOT DROPPED` });
    const missing = GUN_ORDER.filter((g) => !p.guns.has(g));
    const gunPick = (Object.keys(PICK_GUN) as PickupKind[]).filter((k) => missing.includes(PICK_GUN[k]!));
    const drop = (kind: PickupKind, dx: number, dz: number) => {
      const x = f.x + dx;
      const z = f.z + dz;
      const ok = this.level.free(x, z, 0.3);
      this.pickups.push({ kind, x: ok ? x : f.x, z: ok ? z : f.z, taken: false, t: Math.random() * 6 });
    };
    drop('cache', 0, 0);
    if (gunPick.length) drop(gunPick[Math.floor(Math.random() * gunPick.length)], 1.3, 0.4);
    else drop('ammoBullets', 1.3, 0.4);
    this.dropBoost(f.x - 1.3, f.z - 0.4);
  }

  private onKill(f: Foe, chained = false) {
    this.stats.kills++;
    const p = this.player;
    if (f.title) this.lordDown(f);
    if (f.title) this.fx.shake(0.02, 0.8);
    const big = f.kind === 'ox' || f.kind === 'spindle' || f.kind === 'matriarch' || f.elite || f.champion;
    if (this.time - this.stopAt > 0.3) {
      this.hitStop = big ? 0.075 : 0.045;
      this.stopAt = this.time;
    }
    this.fx.sparks(f.x, f.cy, f.z, 0, 0.5, 0, big ? 18 : 10, 7);
    const away = Math.hypot(f.x - p.x, f.z - p.z) || 1;
    const n = Math.round(clamp(f.radius * 15, f.kind === 'gnat' ? 3 : 5, 14) * (big ? 1.5 : 1) * (this.td ? 0.45 : 1));
    this.fx.debris(f.x, f.cy, f.z, n, debrisCols(f.kind), clamp(f.radius * 0.42, 0.11, 0.34), (f.x - p.x) / away, (f.z - p.z) / away);
    this.mark('oil_splat', f.x, f.z, clamp(f.radius * 2.4, 0.6, 2.2));
    const leech = p.imp('leech');
    if (leech) p.heal(4 * leech);
    if (f.kind !== 'matriarch') {
      const [r0, d0, burn] = DEATH[f.kind];
      const strong = f.elite || f.champion;
      const r = r0 * (strong ? 1.3 : 1);
      const dmg = strong ? Math.max(35, d0) : d0;
      const x = f.x;
      const z = f.z;
      const y = Math.max(0.3, f.cy * 0.7);
      const go = () =>
        this.blast(x, y, z, {
          r,
          dmg,
          fire: true,
          burn,
          burnFoes: true,
          by: f,
          rin: f.kind === 'ox' || f.kind === 'mortar' ? 9 : f.kind === 'tick' ? 10 : 0,
          props: dmg > 0 ? dmg * 1.6 : 22,
          shake: r >= 1.3 ? undefined : 0,
          sound: r >= 1.3 ? 'explode_big' : 'explode_small',
        });
      if (chained) this.later(0.06 + Math.random() * 0.08, go);
      else go();
    }
    this.chain = this.chainT > 0 ? this.chain + 1 : 1;
    this.chainT = 2.8;
    this.stats.chain = Math.max(this.stats.chain, this.chain);
    this.score += Math.round(f.def.score * (1 + 0.1 * Math.min(30, this.chain - 1)) * (f.champion ? 3 : 1));
    p.credits += Math.max(2, Math.round(f.def.score / 10)) * (f.champion ? 3 : f.elite ? 2 : 1);
    this.stats.score = this.score;
    if (this.chain >= 2) this.events.push({ type: 'chain', n: this.chain });
    if (this.od < 1) {
      this.od = Math.min(1, this.od + (big ? 0.065 : 0.028) * (1 + Math.min(10, this.chain) * 0.05));
      if (this.od >= 1) this.near('od_ready', 0.9);
    }
    if (f.champion || f.elite || (f.kind !== 'matriarch' && Math.random() < 0.035)) this.dropBoost(f.x, f.z);
    if (f.courier) this.dropKey(f);
    if (f.kind === 'matriarch') this.bossDown(f);
  }

  private dropBoost(x: number, z: number) {
    const k = BOOSTS[Math.floor(Math.random() * BOOSTS.length)];
    if (!this.level.free(x, z, 0.3)) {
      x = this.player.x;
      z = this.player.z;
    }
    this.pickups.push({ kind: k, x, z, taken: false, t: Math.random() * 6 });
    this.fx.glitch(x, z, 0.9, BOOST_COL[k], 0.5);
  }

  private dropKey(f: Foe) {
    let x = f.x;
    let z = f.z;
    if (!this.level.free(x, z, 0.3)) {
      const room = this.plan.rooms[f.room];
      x = room.cx;
      z = room.cz;
    }
    this.pickups.push({ kind: 'keycard', x, z, taken: false, t: 0 });
    this.fx.glitch(x, z, 1.2, KEY_COL, 0.6);
    this.events.push({ type: 'banner', title: 'COURIER DOWN', tone: 'ok', sub: 'TAKE THE KEYCARD' });
    this.radio('key_drop', 0.6, 10, 0);
    this.objective = this.objectiveText();
  }

  private objectiveText(): string {
    if (this.liftOnline) return 'Take the lift down';
    if (isBossFloor(this.depth)) return 'Find the core chamber';
    if (this.goal === 'generators' && this.gens < this.gensNeed) return `Power the generators  ${this.gens}/${this.gensNeed}`;
    if (this.goal === 'keycard' && !this.keycard) return this.courier?.alive ? 'Hunt the courier for the keycard' : 'Pick up the keycard';
    return 'Find the lift down';
  }

  /** Bring the lift up, once its room is clear and whatever this floor asks for is done. */
  private tryLift(atExit = false) {
    const d = this.exitDoor;
    if (!d || this.liftOnline) return;
    const exit = this.plan.rooms[this.plan.exit.room];
    const ready = this.goal === 'generators' ? this.gens >= this.gensNeed : this.goal === 'keycard' ? this.keycard : true;
    if (exit.state !== 'clear' || !ready) {
      this.objective = this.objectiveText();
      if (atExit && !ready) {
        const sub = this.goal === 'generators' ? `POWER THE GENERATORS  ${this.gens}/${this.gensNeed}` : 'NEEDS THE KEYCARD';
        setTimeout(() => this.events.push({ type: 'banner', title: 'LIFT LOCKED', tone: 'alert', sub }), 1400);
        this.radio('lift_locked', 1.8, 15, 0);
      }
      return;
    }
    d.locked = false;
    this.liftOnline = true;
    this.doorStamp++;
    if (exit.kind === 'boss' && this.depth >= FLOORS) {
      this.wonT = 0;
      this.objective = 'The core is silent';
      this.radio('win', 1.4, undefined, 0);
    } else {
      this.objective = 'Take the lift down';
      this.radio('lift', 1.8, 20);
      setTimeout(() => this.events.push({ type: 'banner', title: 'LIFT ONLINE', tone: 'ok', sub: 'DESCEND WHEN READY' }), 1400);
    }
  }

  /** Whatever stands in the same water as a shocked point takes the current too. */
  private conduct(x: number, z: number, dmg: number, done: Set<Foe> | null, from?: Foe) {
    if (!this.isWater(x, z)) return;
    let n = 0;
    for (const f of this.foes) {
      if (!f.alive || f.hidden || f.def.fly || f === from || f.kind === 'matriarch' || done?.has(f)) continue;
      if (Math.hypot(f.x - x, f.z - z) > 7.5 || !this.isWater(f.x, f.z)) continue;
      done?.add(f);
      this.fx.arc(x, 0.14, z, f.x, 0.14, f.z, 0.3);
      if (f.damage(this, dmg, 0, 0)) this.onKill(f, true);
      else {
        f.stun(1.1);
        this.fx.crawl(f.x, 0, f.z, f.radius * 1.2, f.def.half * 2, 1.0, f);
      }
      if (++n >= 8) break;
    }
    this.fx.crawl(x, 0.02, z, 1.5, 0.25, 0.6);
    if (n) this.sfxGap('zap', x, z, 0.8, 0.15);
  }

  /** A prop that does something as it comes apart. */
  broke(p: PropSpot) {
    const near = (r: number, fn: (f: Foe) => void) => {
      for (const f of this.foes) if (f.alive && !f.hidden && f.kind !== 'matriarch' && Math.hypot(f.x - p.x, f.z - p.z) < r + f.radius) fn(f);
    };
    if (p.key === 'rack') {
      // the surge as a rack dies
      this.fx.flash(p.x, 1.1, p.z, 0.45, 0.9, 1.6, 5, 0.3);
      this.fx.crawl(p.x, 0.05, p.z, 1.3, 1.8, 0.7);
      this.sfxGap('zap', p.x, p.z, 0.9, 0.12);
      near(3.4, (f) => {
        f.stun(1.7);
        this.fx.arc(p.x, 1.1, p.z, f.x, f.cy, f.z, 0.3);
        this.fx.crawl(f.x, Math.max(0, f.cy - f.def.half), f.z, f.radius * 1.1, f.def.half * 2, 1.5, f);
      });
    } else if (p.key === 'cryo') {
      this.fx.steam(p.x, 0.8, p.z, 14, 0.5);
      this.fx.flash(p.x, 1, p.z, 0.7, 1.1, 1.4, 6, 0.4);
      near(3.8, (f) => {
        if (f.damage(this, 18, 0, 0)) this.onKill(f, true);
        else {
          f.stun(2.8);
          this.fx.steam(f.x, f.cy, f.z, 3, 0.35);
        }
      });
    } else if (p.key === 'tank') {
      this.fx.steam(p.x, 0.7, p.z, 8, 0.45);
      this.fx.flash(p.x, 0.9, p.z, 0.4, 1.3, 0.6, 5, 0.35);
      this.fx.glitch(p.x, p.z, 1.4, [0.5, 1.4, 0.7], 0.5);
      near(3.2, (f) => f.stun(1.5));
      const pl = this.player;
      if (pl.alive && Math.hypot(pl.x - p.x, pl.z - p.z) < 3.4) {
        const got = Math.round(pl.heal(10));
        if (got > 0) {
          this.events.push({ type: 'pickup', text: `+${got} NUTRIENT GEL` });
          this.sfx('pick_health');
        }
      }
    }
  }

  /** What the radar should point at: the things this floor wants done, and what is worth a detour. */
  markers(): Marker[] {
    const out: Marker[] = [];
    const plan = this.plan;
    for (const room of plan.rooms) {
      if (room.role === 'generator' && room.state !== 'clear' && room.hold) out.push({ x: room.hold.x, z: room.hold.z, col: '#ffb54d' });
      // optional boss lair: a red marker until its boss is beaten
      if (room.role === 'lair' && room.state !== 'clear' && this.foes.some((f) => f.title && f.alive && f.room === room.id)) out.push({ x: room.cx, z: room.cz, col: '#ff3b5c' });
    }
    const c = this.courier;
    if (c && c.alive && !this.keycard) out.push(c.awake ? { x: c.x, z: c.z, col: '#f070ff' } : { x: plan.rooms[c.room].cx, z: plan.rooms[c.room].cz, col: '#f070ff' });
    for (const pk of this.pickups) {
      if (pk.taken) continue;
      if (pk.kind === 'keycard') out.push({ x: pk.x, z: pk.z, col: '#f070ff' });
      else if (pk.kind === 'cache') out.push({ x: pk.x, z: pk.z, col: '#ffd24a' });
    }
    if (this.liftOnline && this.exitDoor) out.push({ x: (this.exitDoor.cx + 0.5) * CELL, z: (this.exitDoor.cz + 0.5) * CELL, col: '#86ffbe' });
    return out;
  }

  private bossDown(f: Foe) {
    this.beam.on = false;
    this.whiteFlash = 0.6;
    this.fx.shake(0.016, 1.2);
    this.warns.length = 0;
    this.quakes = [];
    for (let i = 0; i < 7; i++) {
      this.later(0.2 + i * 0.28, () => {
        const a = Math.random() * Math.PI * 2;
        const d = Math.random() * 2.2;
        this.blast(f.x + Math.cos(a) * d, 1 + Math.random() * 2, f.z + Math.sin(a) * d, { r: 1.6 + Math.random() * 0.8, dmg: 0, burn: i % 3 === 0 ? 3 : 0, props: 150, shake: 0.01, sound: 'explode_big' });
      });
    }
    this.later(2.3, () => {
      this.blast(f.x, 1.5, f.z, { r: 3.4, dmg: 0, burn: 5, props: 300, shake: 0.02, sound: 'explode_big' });
      this.whiteFlash = 0.5;
    });
    for (const o of this.foes) {
      if (o === f || !o.alive || o.room !== f.room) continue;
      o.die(this);
      this.later(0.1 + Math.random() * 0.6, () => this.fx.explode(o.x, 0.5, o.z, { r: 0.8 }));
    }
  }

  later(t: number, fn: () => void) {
    this.timers.push({ t, fn });
  }

  warn(x: number, z: number, r: number, life: number, kind: 'strike' | 'fire') {
    if (this.warns.length < 90) this.warns.push({ x, z, r, t: 0, life, kind });
  }

  opened() {
    this.doorStamp++;
  }

  boom(x: number, z: number) {
    this.blast(x, 0.5, z, { r: 2.0, dmg: 85, rin: 14, burn: 3.5, burnFoes: true, props: 140, sound: 'explode_big' });
  }

  private sfxAt = new Map<string, number>();
  private sfxGap(name: string, x: number, z: number, vol: number, gap: number) {
    const t = this.sfxAt.get(name);
    if (t !== undefined && this.time - t < gap) return;
    this.sfxAt.set(name, this.time);
    this.sfx(name, x, z, vol);
  }

  blast(x: number, y: number, z: number, o: BlastOpts) {
    const p = this.player;
    const near = Math.abs(x - p.x) + Math.abs(z - p.z) < 34;
    if (near) this.fx.explode(x, y, z, { r: o.r, fire: o.fire !== false, burn: o.burn, foes: o.burnFoes !== false, shake: o.shake, scar: o.scar });
    else if (o.burn) this.fx.burn(x, z, o.r * 0.75, o.burn, o.burnFoes !== false);
    if (o.sound !== '' && near) this.sfxGap(o.sound ?? (o.r >= 1.3 ? 'explode_big' : 'explode_small'), x, z, Math.min(1, 0.55 + o.r * 0.22), 0.06);
    if (o.dmg > 0) {
      for (const f of this.foes) {
        if (!f.alive || f === o.by || f.hidden) continue;
        if (f.kind === 'matriarch' && !o.boss) continue;
        const dx = f.x - x;
        const dz = f.z - z;
        const d = Math.hypot(dx, dz);
        const reach = o.r + f.radius * 0.6;
        if (d > reach) continue;
        const l = d || 1;
        const vs = o.gun ? gunVs(o.gun, f.kind) : 1;
        if (o.gun && vs !== 1) this.matchupSpark(f, vs);
        if (f.damage(this, o.dmg * vs * (1 - (d / reach) * 0.5), dx / l, dz / l)) this.onKill(f, true);
      }
    }
    if (o.rin && p.alive && Math.hypot(p.x - x, p.z - z) < o.r * 0.85) this.hurtPlayer(o.rin, x, z);
    this.breakage.blast(x, y, z, o.r * 1.1, o.props ?? Math.max(25, o.dmg), 5 + o.r * 2.5);
  }

  strike(x: number, z: number, rin: number, foes = 90, boss = false) {
    this.fx.strike(x, z);
    this.sfxGap('thunder', x, z, 1, 0.08);
    const p = this.player;
    if (rin > 0 && Math.hypot(p.x - x, p.z - z) < 1.35) this.hurtPlayer(rin, x, z);
    if (foes > 0) {
      for (const f of this.foes) {
        if (!f.alive || f.hidden || (f.kind === 'matriarch' && !boss)) continue;
        if (Math.hypot(f.x - x, f.z - z) > 1.4 + f.radius) continue;
        if (f.damage(this, foes, 0, 0)) this.onKill(f, true);
        else f.stun(0.9);
      }
      this.conduct(x, z, foes * 0.5, null);
    }
    this.breakage.blast(x, 0.5, z, 1.3, 130, 7);
  }

  erupt(x: number, z: number, dmg: number) {
    this.fx.explode(x, 0.1, z, { r: 0.8, burn: 2.4, foes: false, shake: 0 });
    this.sfxGap('fire_burst', x, z, 0.7, 0.1);
    const p = this.player;
    if (Math.hypot(p.x - x, p.z - z) < 1.0) this.hurtPlayer(dmg, x, z);
    this.breakage.blast(x, 0.4, z, 0.9, 70, 4);
  }

  slam(x: number, z: number, r: number, dmg: number) {
    this.fx.explode(x, 0.2, z, { r: 2.0, fire: false, shake: 0.018 });
    this.fx.scar(x, z, 3.0, CRATER, [1.3, 0.42, 1.05], 0.8, 0.25);
    this.sfx('quake', x, z, 1);
    const spokes: number[] = [];
    const n = 8;
    for (let i = 0; i < n; i++) spokes.push((i / n) * Math.PI * 2 + Math.random() * 0.5);
    this.quakes.push({ x, z, t: 0, max: r, dmg, hit: false, spokes, next: spokes.map(() => 2.6 + Math.random() * 0.6) });
  }

  private muzzlePoint() {
    const p = this.player;
    if (this.td) return this.td.muzzleAt(p.gun, p.x, p.z, p.shownYaw(), 0, { x: 0, y: 0, z: 0 });
    return { x: p.x - Math.sin(p.yaw) * 0.7, y: EYE - 0.25, z: p.z - Math.cos(p.yaw) * 0.7 };
  }

  private castArc() {
    const p = this.player;
    this.arcCd = ARC_CD * Math.pow(0.85, p.imp('cycler'));
    const mu = this.muzzlePoint();
    const dmgK = 1 + 0.18 * p.imp('target');
    let cx = mu.x;
    let cy = mu.y;
    let cz = mu.z;
    let dmg = 42 * dmgK;
    const hit = new Set<Foe>();
    const fx = -Math.sin(p.yaw);
    const fz = -Math.cos(p.yaw);
    for (let k = 0; k < 4; k++) {
      let best: Foe | null = null;
      let bs = Infinity;
      for (const f of this.foes) {
        if (!f.alive || f.hidden || hit.has(f)) continue;
        const dx = f.x - cx;
        const dz = f.z - cz;
        const d = Math.hypot(dx, dz);
        let score: number;
        if (k === 0) {
          if (d > 13) continue;
          const off = Math.acos(clamp((dx * fx + dz * fz) / (d || 1), -1, 1));
          if (off > 0.8 && d > 3.5) continue;
          score = off * 6 + d * 0.15;
        } else {
          if (d > 7) continue;
          score = d;
        }
        if (score >= bs || !this.level.los(cx, TD_GUN_Y, cz, f.x, TD_GUN_Y, f.z)) continue;
        bs = score;
        best = f;
      }
      if (!best) break;
      hit.add(best);
      const ty = best.cy;
      this.fx.arc(cx, cy, cz, best.x, ty, best.z, 0.26 + k * 0.03);
      const l = Math.hypot(best.x - cx, best.z - cz) || 1;
      if (best.damage(this, dmg, (best.x - cx) / l, (best.z - cz) / l)) this.onKill(best, true);
      else {
        best.stun(0.8);
        this.fx.crawl(best.x, Math.max(0, best.cy - best.def.half), best.z, best.radius * 1.1, best.def.half * 2, 0.8, best);
      }
      if (!best.def.fly) this.conduct(best.x, best.z, dmg * 0.75, hit, best);
      cx = best.x;
      cy = ty;
      cz = best.z;
      dmg *= 0.75;
    }
    const drums = this.breakage.drumsNear(cx, cz, 5);
    if (drums.length) {
      const pr = this.plan.props[drums[0]];
      this.fx.arc(cx, cy, cz, pr.x, 0.6, pr.z, 0.24);
      this.breakage.break(drums[0], cx, cy, cz, 5);
    }
    if (!hit.size && !drums.length) {
      const h = this.level.ray(p.x, TD_GUN_Y, p.z, fx, 0, fz, 6.5, rayHit);
      const L = Math.max(1.2, Math.min(6, h.t - 0.3));
      const tx = p.x + fx * L;
      const tz = p.z + fz * L;
      this.fx.arc(mu.x, mu.y, mu.z, tx, 0.02, tz, 0.24);
      this.fx.scar(tx, tz, 1.1, CRACKS, [0.6, 1.1, 1.6], 0.5, 0.1);
      this.fx.sparks(tx, 0.1, tz, 0, 1, 0, 8, 5);
      this.breakage.blast(tx, 0.3, tz, 0.8, 50, 3);
      this.conduct(tx, tz, 34 * dmgK, null);
    }
    this.sfx('arc', p.x, p.z, 1);
    this.fx.flash(mu.x, mu.y, mu.z, 0.5, 1.2, 1.6, 4, 0.12);
  }

  private throwFlare() {
    const p = this.player;
    this.flareCd = FLARE_CD * Math.pow(0.85, p.imp('cycler'));
    const mu = this.muzzlePoint();
    const fx = -Math.sin(p.yaw);
    const fz = -Math.cos(p.yaw);
    let dx = this.td ? this.td.aimX - p.x : fx * 9;
    let dz = this.td ? this.td.aimZ - p.z : fz * 9;
    let d = Math.hypot(dx, dz);
    if (d > 11) {
      dx *= 11 / d;
      dz *= 11 / d;
      d = 11;
    } else if (d < 2.5) {
      dx = fx * 2.5;
      dz = fz * 2.5;
      d = 2.5;
    }
    const T = 0.36 + d * 0.025;
    const g = 16;
    this.flares.push({ x: mu.x, y: mu.y, z: mu.z, vx: (p.x + dx - mu.x) / T, vy: (0.15 - mu.y + 0.5 * g * T * T) / T, vz: (p.z + dz - mu.z) / T, t: 0 });
    this.sfx('flare_throw', p.x, p.z, 0.9);
  }

  private overdrive() {
    this.od = 0;
    const p = this.player;
    p.ghostT = Math.max(p.ghostT, 1.8);
    this.whiteFlash = 0.12;
    this.sfx('overdrive', undefined, undefined, 1);
    this.events.push({ type: 'banner', title: 'OVERDRIVE', tone: 'ok' });
    for (const b of this.bullets.list) this.fx.sparks(b.x, b.y, b.z, 0, 1, 0, 2, 4);
    this.bullets.clear();
    this.fx.crawl(p.x, 0.05, p.z, 0.45, 1.7, 1.0, { get x() { return p.x; }, get z() { return p.z; }, alive: true });
    const mu = this.muzzlePoint();
    this.fx.flash(mu.x, mu.y, mu.z, 0.5, 0.9, 1.6, 5, 0.35);
    const left = this.foes.filter((f) => f.alive && !f.hidden && this.inView(f.x, f.z) && Math.hypot(f.x - p.x, f.z - p.z) < 26);
    let from: Foe | null = null;
    let cx = p.x;
    let cz = p.z;
    let t = 0.04;
    let hits = 0;
    const wet = new Set<Foe>();
    while (left.length && hits < OD_MAX) {
      let bi = -1;
      let bd = Infinity;
      for (let i = 0; i < left.length; i++) {
        const d = Math.hypot(left[i].x - cx, left[i].z - cz);
        if (d < bd && this.level.los(cx, TD_GUN_Y, cz, left[i].x, TD_GUN_Y, left[i].z)) {
          bd = d;
          bi = i;
        }
      }
      if (bi < 0) {
        if (!from) break;
        from = null;
        cx = p.x;
        cz = p.z;
        continue;
      }
      const f = left.splice(bi, 1)[0];
      const src = from;
      const k = Math.pow(0.88, hits++);
      this.later(t, () => this.zap(src, f, k, wet));
      from = f;
      cx = f.x;
      cz = f.z;
      t += 0.045;
    }
  }

  private zap(src: Foe | null, f: Foe, k: number, wet: Set<Foe>) {
    const a = src ? { x: src.x, y: src.cy, z: src.z } : this.muzzlePoint();
    this.fx.chain(a.x, a.y, a.z, f.x, f.cy, f.z);
    this.sfxGap('arc', f.x, f.z, 0.4, 0.12);
    if (!f.alive) return;
    if (!f.def.fly && !wet.has(f)) {
      wet.add(f);
      this.conduct(f.x, f.z, 50 * k, wet, f);
    }
    const l = Math.hypot(f.x - a.x, f.z - a.z) || 1;
    if (f.damage(this, (f.kind === 'matriarch' ? 150 : 95) * k, (f.x - a.x) / l, (f.z - a.z) / l)) this.onKill(f, true);
    else {
      f.stun(0.6);
      this.fx.crawl(f.x, Math.max(0, f.cy - f.def.half), f.z, f.radius * 1.1, f.def.half * 2, 0.9, f);
    }
  }

  private pickEvent(r: Room, last: RoomEvent): RoomEvent {
    if (r.kind === 'boss' || r.kind === 'start' || r.kind === 'corridor' || r.kind === 'loot' || r.role || !r.waves.length) return '';
    const R = new Rng(hashSeed(this.seed, this.depth, r.id * 977 + 13));
    const d = this.depth;
    const opts: RoomEvent[] = ['', 'swarm', 'blitz', 'storm', 'champion'];
    const w = [1.0, 0.55, 0.5, d >= 2 ? 0.55 : 0.3, d >= 2 ? 0.55 : 0.25].map((x, i) => (opts[i] && opts[i] === last ? x * 0.15 : x));
    return R.weighted(opts, w);
  }

  private spotIn(room: Room, away = 5): [number, number] | null {
    const p = this.player;
    for (let k = 0; k < 24; k++) {
      const q = room.cells[Math.floor(Math.random() * room.cells.length)];
      const x = ((q % this.plan.w) + 0.5) * CELL;
      const z = (Math.floor(q / this.plan.w) + 0.5) * CELL;
      if (this.level.cell[q] !== C.Open || Math.hypot(x - p.x, z - p.z) < away || !this.level.free(x, z, 0.6)) continue;
      return [x, z];
    }
    return null;
  }

  private startEvent(room: Room, ev: RoomEvent) {
    if (ev === 'storm') this.evT[room.id] = 1.6;
    else if (ev === 'blitz') this.evT[room.id] = 16 + room.waves.length * 9;
    else if (ev === 'champion') {
      let best: Foe | null = null;
      for (const f of this.foes) if (f.room === room.id && f.alive && f.kind !== 'gnat' && f.kind !== 'sentry' && f.kind !== 'tick' && (!best || f.maxHp > best.maxHp)) best = f;
      if (best) {
        best.champion = true;
        best.maxHp *= 3.2;
        best.hp = best.maxHp;
        best.scale *= 1.3;
      }
    } else if (ev === 'swarm') {
      const add = (kind: EnemyKind) => {
        const at = this.spotIn(room);
        if (!at) return;
        for (const [sx, sz] of this.swarmAt(kind, at[0], at[1])) {
          const f = new Foe(kind, sx, sz, room.id, false, this.depth);
          f.state = 'spawn';
          f.t = -Math.random() * 0.4;
          this.foes.push(f);
          this.fx.glitch(sx, sz, f.def.fly ? f.def.fly + 0.6 : f.def.cy * 2 + 0.2);
        }
      };
      add('gnat');
      add('skitter');
      add('skitter');
      if (this.depth >= 2) add('gnat');
      for (const w of room.waves.slice(1)) {
        for (let i = 0; i < 3; i++) {
          const at = this.spotIn(room, 0);
          if (at) w.push({ kind: i === 2 ? 'gnat' : 'skitter', x: at[0], z: at[1] });
        }
      }
      this.sfx('teleport', undefined, undefined, 0.8);
    }
  }

  private updateMayhem(dt: number, wdt: number) {
    const p = this.player;
    this.arcCd -= dt;
    this.flareCd -= dt;
    this.boostHitT -= dt;
    if (this.chainT > 0 && (this.chainT -= dt) <= 0) this.chain = 0;
    if (this.boost && (this.boostT -= dt) <= 0) this.boost = null;
    if (this.timers.length && wdt > 0) {
      const due: (() => void)[] = [];
      this.timers = this.timers.filter((x) => {
        x.t -= wdt;
        if (x.t > 0) return true;
        due.push(x.fn);
        return false;
      });
      for (const fn of due) fn();
    }
    let n = 0;
    for (const w of this.warns) {
      w.t += wdt;
      if (w.t < w.life) this.warns[n++] = w;
    }
    this.warns.length = n;
    const dmgK = 1 + 0.18 * p.imp('target');
    for (let i = this.flares.length - 1; i >= 0; i--) {
      const f = this.flares[i];
      if (wdt <= 0) break;
      f.t += wdt;
      f.vy -= 16 * wdt;
      const nx = f.x + f.vx * wdt;
      const ny = f.y + f.vy * wdt;
      const nz = f.z + f.vz * wdt;
      let boom = ny <= 0.15 || f.t > 2 || !this.level.free(nx, nz, 0.12);
      for (const fo of this.foes) if (fo.alive && !fo.hidden && Math.hypot(fo.x - nx, fo.z - nz) < fo.radius + 0.25 && (this.td || Math.abs(ny - fo.cy) < fo.def.half + 0.3)) boom = true;
      if (!boom) {
        f.x = nx;
        f.y = ny;
        f.z = nz;
      }
      this.fx.puff(FIRE, f.x, f.y, f.z, { size: 0.13, grow: 0.3, life: 0.18, heat: 0.95, drag: 3 });
      if (boom) {
        this.flares.splice(i, 1);
        this.blast(f.x, 0.35, f.z, { r: 2.1, dmg: 80 * dmgK, burn: 3, burnFoes: true, props: 220, shake: 0.012, sound: 'explode_big' });
      }
    }
    for (let i = this.rounds.length - 1; i >= 0; i--) {
      const b = this.rounds[i];
      if (wdt <= 0) break;
      b.t += wdt;
      const k = b.kind;
      const lobbed = k === 'grenade' || k === 'mortar';
      if (lobbed) b.vy -= 16 * wdt;
      if (k === 'flame') {
        const drag = Math.exp(-2.2 * wdt);
        b.vx *= drag;
        b.vz *= drag;
      }
      const nx = b.x + b.vx * wdt;
      const ny = b.y + b.vy * wdt;
      const nz = b.z + b.vz * wdt;
      // mortar shells fly over walls and enemies and only land at the target
      const wall = (k !== 'mortar' || ny < 1.2) && !this.level.free(nx, nz, k === 'flame' ? 0.05 : 0.12);
      let end = ny <= 0.15 || b.t > b.life || wall;
      let struck: Foe | null = null;
      const reach = k === 'flame' ? 0.3 + b.t * 1.6 : 0.25;
      if (k !== 'mortar') {
        for (const fo of this.foes) {
          if (!fo.alive || fo.hidden || b.hit?.has(fo)) continue;
          if (Math.hypot(fo.x - nx, fo.z - nz) < fo.radius + reach && (this.td || Math.abs(ny - fo.cy) < fo.def.half + 0.3)) {
            struck = fo;
            break;
          }
        }
      }
      if (struck && k === 'flame') {
        b.hit!.add(struck);
        const vs = gunVs(b.gun, struck.kind);
        if (vs !== 1 && Math.random() < 0.15) this.matchupSpark(struck, vs);
        if (struck.damage(this, b.dmg * vs, b.vx * 0.02, b.vz * 0.02)) this.onKill(struck, true);
        else if (Math.random() < 0.18) this.fx.burn(struck.x, struck.z, 0.7, 1.4, true);
        struck = null;
      }
      if (struck) end = true;
      if (!end) {
        b.x = nx;
        b.y = ny;
        b.z = nz;
      }
      if (k === 'rocket') {
        this.fx.puff(FIRE, b.x, b.y, b.z, { size: 0.16, grow: 0.25, life: 0.12, heat: 1, drag: 3 });
        this.fx.puff(SMOKE, b.x, b.y, b.z, { size: 0.14, grow: 0.5, life: 0.55, buoy: 0.4, drag: 2 });
      } else if (lobbed) this.fx.puff(FIRE, b.x, b.y, b.z, { size: k === 'mortar' ? 0.13 : 0.08, grow: 0.2, life: 0.12, heat: 0.8, drag: 3 });
      else if (k === 'flame') {
        const f = b.t / b.life;
        this.fx.puff(FIRE, b.x, b.y, b.z, { size: 0.18 + f * 0.5, grow: 0.8, life: 0.16, heat: 1.2 - f * 0.5, drag: 2, buoy: 0.8 });
        if (Math.random() < 0.15) this.fx.puff(SMOKE, b.x, b.y + 0.2, b.z, { size: 0.25, grow: 0.8, life: 0.5, buoy: 0.8, drag: 1 });
      }
      if (!end) continue;
      this.rounds.splice(i, 1);
      if (k === 'grenade' || k === 'mortar' || k === 'rocket') {
        const big = k !== 'grenade';
        this.blast(b.x, Math.max(0.35, Math.min(b.y, 1.2)), b.z, { gun: b.gun, r: b.r, dmg: b.dmg, burn: big ? 1.5 : 0, burnFoes: true, props: big ? 260 : 200, shake: big ? 0.02 : 0.012, sound: 'explode_big' });
      } else if (k === 'bolt') {
        if (struck) {
          const l = Math.hypot(b.vx, b.vz) || 1;
          const vs = gunVs(b.gun, struck.kind);
          if (vs !== 1) this.matchupSpark(struck, vs);
          if (struck.damage(this, b.dmg * vs, b.vx / l, b.vz / l)) this.onKill(struck, true);
          this.sfx('hit_robot', b.x, b.z, 0.8);
        } else this.sfx('hit_wall', b.x, b.z, 0.5);
        this.fx.sparks(b.x, b.y, b.z, -b.vx, 0, -b.vz, 4, 5, 1.2, [1.4, 1.6, 1.0]);
      } else if (k === 'paint') {
        const c = b.col!;
        if (struck) {
          if (struck.damage(this, b.dmg * gunVs(b.gun, struck.kind), 0, 0)) this.onKill(struck, true);
          else struck.stun(0.45);
        }
        this.fx.sparks(b.x, b.y, b.z, -b.vx, 0.3, -b.vz, 9, 4, 2.2, c);
        for (let j = 0; j < 3; j++) {
          this.fx.puff(SMOKE, b.x + (Math.random() - 0.5) * 0.3, 0.08 + j * 0.05, b.z + (Math.random() - 0.5) * 0.3, {
            size: 0.22, grow: 0.35, life: 1.6, drag: 12, buoy: 0, r: c[0] / 2.4, g: c[1] / 2.4, b: c[2] / 2.4, heat: 0,
          });
        }
        this.fx.flash(b.x, Math.max(0.3, b.y), b.z, c[0], c[1], c[2], 2.2, 0.12);
        this.sfxGap('splash', b.x, b.z, 0.35, 0.08);
      }
    }
    for (const f of this.fx.fires) {
      f.tick -= wdt;
      if (f.tick > 0) continue;
      f.tick = 0.3;
      if (f.foes) {
        for (const o of this.foes) {
          if (!o.alive || o.hidden || o.def.fly) continue;
          if (Math.hypot(o.x - f.x, o.z - f.z) < f.r + o.radius * 0.5 && o.damage(this, 6, 0, 0)) this.onKill(o, true);
        }
      } else if (Math.hypot(p.x - f.x, p.z - f.z) < f.r * 0.9) this.hurtPlayer(5, f.x, f.z);
    }
    for (let qi = this.quakes.length - 1; qi >= 0; qi--) {
      const q = this.quakes[qi];
      const r0 = 2 + q.t * 13;
      q.t += wdt;
      const r1 = 2 + q.t * 13;
      for (let i = 0; i < q.spokes.length; i++) {
        while (q.next[i] < r1 && q.next[i] < q.max) {
          const tx = q.x + Math.cos(q.spokes[i]) * q.next[i];
          const tz = q.z + Math.sin(q.spokes[i]) * q.next[i];
          if (!this.level.free(tx, tz, 0.05)) {
            q.next[i] = Infinity;
            break;
          }
          this.fx.scar(tx, tz, 1.2 + Math.random() * 0.4, CRACKS, [1.3, 0.42, 1.05], 0.6, 0.1, 30);
          const tone = this.fx.tones.floor ?? [0.34, 0.33, 0.31];
          this.fx.debris(tx, 0.05, tz, 2, [tone, [tone[0] * 0.6, tone[1] * 0.6, tone[2] * 0.6]], 0.11);
          this.fx.dust(tx, tz, 1, 0.3, 1.2);
          q.next[i] += 2.2 + Math.random() * 0.6;
        }
      }
      this.breakage.ring(q.x, q.z, r0, r1, 240, 7);
      const pd = Math.hypot(p.x - q.x, p.z - q.z);
      if (!q.hit && r1 < q.max && Math.abs(pd - r1) < 0.8) {
        q.hit = true;
        this.hurtPlayer(q.dmg, q.x, q.z);
      }
      if (r1 > q.max + 1) this.quakes.splice(qi, 1);
    }
    for (const f of this.foes) {
      if (!f.champion || !f.alive || f.hidden) continue;
      if (Math.random() < wdt * 2.5) this.fx.crawl(f.x, Math.max(0, f.cy - f.def.half), f.z, f.radius * 1.05, f.def.half * 2, 0.35, f);
    }
    for (const room of this.plan.rooms) {
      if (room.state !== 'locked') continue;
      const ev = this.roomEv[room.id];
      if (ev === 'storm') {
        if ((this.evT[room.id] -= wdt) > 0) continue;
        this.evT[room.id] = 2.0 + Math.random() * 0.7;
        const marks: [number, number, number][] = [];
        const a = Math.random() * Math.PI * 2;
        const d = 0.6 + Math.random() * 1.8;
        marks.push([p.x + p.vx * 0.5 + Math.cos(a) * d, p.z + p.vz * 0.5 + Math.sin(a) * d, 14]);
        const live = this.foes.filter((f) => f.alive && f.room === room.id && f.state !== 'spawn');
        for (let i = 0; i < 2 && live.length; i++) {
          const f = live[Math.floor(Math.random() * live.length)];
          marks.push([f.x + (Math.random() - 0.5) * 1.5, f.z + (Math.random() - 0.5) * 1.5, 0]);
        }
        for (const [x, z, rin] of marks) {
          if (!this.level.free(x, z, 0.1)) continue;
          this.warn(x, z, 1.3, 0.95, 'strike');
          this.later(0.95, () => this.strike(x, z, rin, 95));
        }
        this.sfxGap('storm_charge', p.x, p.z, 0.6, 0.5);
      } else if (ev === 'blitz' && this.evT[room.id] > 0) {
        this.evT[room.id] -= dt;
        if (this.evT[room.id] <= 0) {
          this.evT[room.id] = -1;
          this.events.push({ type: 'banner', title: 'TIME UP', tone: 'alert', sub: 'NO BONUS' });
        }
      }
    }
    this.breakage.update(wdt);
  }

  blitzLeft(): number {
    for (const room of this.plan.rooms) if (room.state === 'locked' && this.roomEv[room.id] === 'blitz' && this.evT[room.id] > 0) return this.evT[room.id];
    return -1;
  }

  private updateDoors(dt: number) {
    const p = this.player;
    for (const dd of this.plan.doors) {
      const d = dd as Door & { lift?: string };
      if (d.lift === 'start') {
        const sx = d.cx * CELL + CELL / 2;
        const sz = d.cz * CELL + CELL / 2;
        if (!this.startShut && this.floorT > 2.5 && Math.hypot(p.x - sx, p.z - sz) > 2.6) this.startShut = true;
        if (!this.startShut && this.floorT > 0.45) {
          if (d.open === 0) this.sfx('door_open', sx, sz, 0.8);
          d.open = Math.min(1, d.open + dt * 2.2);
        } else if (d.open > 0) {
          d.open = Math.max(0, d.open - dt * 2.8);
          if (d.open === 0) this.sfx('door_shut', sx, sz, 0.5);
        }
        continue;
      }
      const mx = d.cx * CELL + CELL / 2;
      const mz = d.cz * CELL + CELL / 2;
      let near = !d.locked && Math.hypot(p.x - mx, p.z - mz) < 3.0 && this.mode !== 'lift';
      if (!near && !d.locked) {
        for (const f of this.foes) {
          if (f.awake && f.alive && Math.abs(f.x - mx) < 2.2 && Math.abs(f.z - mz) < 2.2) {
            near = true;
            break;
          }
        }
      }
      if (near) d.idle = 0;
      else d.idle += dt;
      const want = near || (!d.locked && d.idle < 1.4 && d.open > 0) ? 1 : 0;
      if (want === 1 && d.open < 1) {
        if (d.open === 0) this.sfx('door_open', mx, mz, 0.8);
        d.open = Math.min(1, d.open + dt * 2.6);
      } else if (want === 0 && d.open > 0) {
        const blocked = Math.hypot(p.x - mx, p.z - mz) < 1.7 && !d.locked;
        if (!blocked) d.open = Math.max(0, d.open - dt * (d.locked ? 5 : 2.8));
      }
    }
  }

  private insideRoom(room: Room) {
    const p = this.player;
    const lv = this.level;
    const q = lv.idxAt(p.x, p.z);
    if (lv.cell[q] === C.Door) return false;
    for (const di of room.doors) {
      const d = this.plan.doors[di];
      if (Math.hypot(p.x - (d.cx + 0.5) * CELL, p.z - (d.cz + 0.5) * CELL) < 2.6) return false;
    }
    return true;
  }

  private roomAlive(id: number) {
    let n = 0;
    for (const f of this.foes) if (f.room === id && f.alive) n++;
    return n;
  }

  lockInfo(): { left: number; wave: number; waves: number; hold?: { label: string; k: number; inside: boolean } } | null {
    const rid = this.level.regionAt(this.player.x, this.player.z);
    for (const room of this.plan.rooms) {
      if (room.state !== 'locked') continue;
      if (room.id !== rid && rid >= 0 && this.plan.rooms[rid].kind !== 'corridor') continue;
      const info = { left: this.roomAlive(room.id), wave: this.roomWave[room.id] + 1, waves: room.waves.length };
      if (!room.hold) return info;
      const gen = room.role === 'generator';
      return { ...info, hold: { label: gen ? 'POWERING GENERATOR' : 'UPLINK CHARGING', k: clamp(this.holdT[room.id] / HOLD_TIME[gen ? 'generator' : 'holdout'], 0, 1), inside: this.inHold(room) } };
    }
    return null;
  }

  private inHold(room: Room) {
    const p = this.player;
    return !!room.hold && p.alive && Math.hypot(p.x - room.hold.x, p.z - room.hold.z) < HOLD_R;
  }

  /** A room held rather than cleared: it charges while the player stands by the machine, and more keep coming until it is done. */
  private updateHold(room: Room, dt: number) {
    const id = room.id;
    const need = HOLD_TIME[room.role === 'generator' ? 'generator' : 'holdout'];
    if (this.inHold(room) && this.mode === 'play') {
      const before = this.holdT[id];
      this.holdT[id] += dt;
      if (Math.floor(before / 2) !== Math.floor(this.holdT[id] / 2)) this.sfx('ui_tap', room.hold!.x, room.hold!.z, 0.5);
    }
    if (this.holdT[id] >= need) {
      this.finishHold(room);
      return;
    }
    const alive = this.roomAlive(id);
    this.roomTimer[id] += dt;
    if (this.roomTimer[id] > (alive === 0 ? 1.2 : 9) && alive < 11) {
      this.roomTimer[id] = 0;
      const next = this.roomWave[id] + 1;
      this.roomWave[id] = next;
      this.sendWave(room, next % room.waves.length, true);
    }
  }

  private finishHold(room: Room) {
    const h = room.hold!;
    this.whiteFlash = 0.18;
    this.fx.shake(0.012, 0.5);
    this.fx.strike(h.x, h.z, 1.3);
    this.sfx('thunder', h.x, h.z, 1);
    for (const b of this.bullets.list) this.fx.sparks(b.x, b.y, b.z, 0, 1, 0, 2, 4);
    this.bullets.clear();
    for (const f of this.foes) {
      if (!f.alive || f.room !== room.id) continue;
      if (f.state === 'spawn') {
        f.die(this);
        continue;
      }
      this.fx.chain(h.x, 1.4, h.z, f.x, f.cy, f.z);
      if (f.damage(this, 1e6, 0, 0)) this.onKill(f, true);
    }
    this.clearRoom(room);
  }

  private updateRooms(dt: number) {
    const p = this.player;
    const rid = this.level.regionAt(p.x, p.z);
    if (rid >= 0 && this.mode === 'play') {
      const room = this.plan.rooms[rid];
      if (room.state === 'idle' && room.kind !== 'corridor' && room.waves.length && this.insideRoom(room)) this.lockdown(room);
      if (room.kind === 'loot' && !room.waves.length && !this.greeted.has(rid) && this.insideRoom(room)) {
        this.greeted.add(rid);
        this.events.push({ type: 'banner', title: 'SAFE ROOM', tone: 'ok', sub: 'RESUPPLY' });
      }
    }
    for (const room of this.plan.rooms) {
      if (room.state !== 'locked') continue;
      this.bringStrays(room, dt);
      if (room.hold) {
        this.updateHold(room, dt);
        continue;
      }
      if (this.roomAlive(room.id) > 0) continue;
      const next = this.roomWave[room.id] + 1;
      this.roomTimer[room.id] += dt;
      if (next < room.waves.length) {
        if (this.roomTimer[room.id] > 0.75) {
          this.roomTimer[room.id] = 0;
          this.roomWave[room.id] = next;
          this.sendWave(room, next);
        }
      } else if (this.roomTimer[room.id] > 0.6) {
        this.clearRoom(room);
      }
    }
  }

  private bringStrays(room: Room, dt: number) {
    const p = this.player;
    for (const f of this.foes) {
      if (!f.alive || f.room !== room.id || f.state === 'spawn') continue;
      if (this.level.regionAt(f.x, f.z) === room.id) {
        f.strayT = 0;
        continue;
      }
      f.strayT += dt;
      if (f.strayT < 3) continue;
      for (let k = 0; k < 30; k++) {
        const q = room.cells[Math.floor(Math.random() * room.cells.length)];
        const nx = ((q % this.plan.w) + 0.5) * CELL;
        const nz = (Math.floor(q / this.plan.w) + 0.5) * CELL;
        if (this.level.cell[q] !== C.Open || Math.hypot(nx - p.x, nz - p.z) < 5 || !this.level.free(nx, nz, 0.7)) continue;
        const h = f.def.fly ? f.def.fly + 0.6 : f.def.cy * 2 + 0.2;
        this.fx.glitch(f.x, f.z, h);
        f.x = nx;
        f.z = nz;
        f.vx = f.vz = 0;
        f.state = 'spawn';
        f.t = 0;
        f.strayT = 0;
        this.fx.glitch(nx, nz, h);
        this.sfx('teleport', nx, nz, 0.6);
        break;
      }
    }
  }

  private lockdown(room: Room) {
    const alive = this.roomAlive(room.id);
    if (alive === 0 && room.waves.length <= 1) {
      this.clearRoom(room, true);
      return;
    }
    room.state = 'locked';
    this.roomTimer[room.id] = 0;
    for (const di of room.doors) this.plan.doors[di].locked = true;
    this.doorStamp++;
    for (const f of this.foes) if (f.room === room.id) f.wake(this, true);
    if (room.kind === 'boss') {
      this.events.push({ type: 'banner', title: 'CORE GUARDIAN', tone: 'alert', sub: this.depth >= 9 ? 'THE MATRIARCH' : 'MATRIARCH ECHO' });
      this.events.push({ type: 'boss', on: true });
      this.sfx('boss_wail', undefined, undefined, 0.9);
    } else {
      const ev = this.roomEv[room.id] ?? '';
      const waves = `${room.waves.length > 1 ? room.waves.length + ' WAVES' : 'HOSTILES'}`;
      const role = room.role ? ROLE_BANNER[room.role] : null;
      this.events.push({ type: 'banner', title: role ? role[0] : 'LOCKDOWN', tone: 'alert', sub: role ? role[1] : ev ? `${EVENT_SUB[ev]}  ·  ${waves}` : waves });
      this.sfx('lockdown', undefined, undefined, 0.8);
      this.startEvent(room, ev);
      if (room.role === 'holdout') this.radio('holdout', 0.8, 10, 0);
      else if (room.role === 'vault') this.radio('vault', 0.8, 10, 0);
      else if (room.role === 'gauntlet') this.radio('gauntlet', 0.8, 10, 0);
    }
    this.sfx('door_shut', undefined, undefined, 0.7);
  }

  private sendWave(room: Room, i: number, quiet = false) {
    const p = this.player;
    let made = 0;
    for (const s of room.waves[i]) {
      let x = s.x;
      let z = s.z;
      if (Math.hypot(x - p.x, z - p.z) < 4 || !this.level.free(x, z, 0.6)) {
        for (let k = 0; k < 20; k++) {
          const q = room.cells[Math.floor(Math.random() * room.cells.length)];
          const nx = ((q % this.plan.w) + 0.5) * CELL;
          const nz = (Math.floor(q / this.plan.w) + 0.5) * CELL;
          if (this.level.cell[q] !== C.Open || Math.hypot(nx - p.x, nz - p.z) < 5 || !this.level.free(nx, nz, 0.7)) continue;
          x = nx;
          z = nz;
          break;
        }
      }
      for (const [sx, sz] of this.swarmAt(s.kind, x, z)) {
        const f = new Foe(s.kind, sx, sz, room.id, !!s.elite, this.depth);
        if (s.lord !== undefined) this.makeLord(f, s.lord);
        f.state = 'spawn';
        f.t = -made * 0.12;
        this.foes.push(f);
        this.fx.glitch(sx, sz, f.def.fly ? f.def.fly + 0.6 : f.def.cy * 2 + 0.2);
        made++;
      }
    }
    this.sfx('teleport', undefined, undefined, 0.8);
    if (!quiet) this.events.push({ type: 'banner', title: `WAVE ${i + 1}`, tone: 'alert', sub: `${made} INBOUND` });
  }

  private swarmAt(kind: EnemyKind, x: number, z: number): [number, number][] {
    if (kind !== 'gnat') return [[x, z]];
    const n = 5 + tierOf(this.depth);
    const out: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.4;
      const r = 0.7 + Math.random() * 0.7;
      const sx = x + Math.cos(a) * r;
      const sz = z + Math.sin(a) * r;
      out.push(this.level.free(sx, sz, 0.3) ? [sx, sz] : [x, z]);
    }
    return out;
  }

  private clearRoom(room: Room, quiet = false) {
    room.state = 'clear';
    for (const di of room.doors) this.plan.doors[di].locked = false;
    this.doorStamp++;
    if (room.kind === 'boss') this.events.push({ type: 'boss', on: false });
    const ev = this.roomEv[room.id] ?? '';
    const blitz = ev === 'blitz' && this.evT[room.id] > 0;
    if (room.role === 'generator') this.gens++;
    if (!quiet) {
      this.sfx('clear', undefined, undefined, 0.8);
      const done = this.gens >= this.gensNeed;
      if (room.role === 'generator') this.events.push({ type: 'banner', title: 'GENERATOR ONLINE', tone: 'ok', sub: done ? 'LIFT HAS POWER' : `${this.gens} OF ${this.gensNeed}` });
      else if (room.role === 'holdout') this.events.push({ type: 'banner', title: 'UPLINK SECURED', tone: 'ok', sub: 'ROOM PURGED' });
      else if (room.role === 'vault') this.events.push({ type: 'banner', title: 'VAULT OPEN', tone: 'ok', sub: 'TAKE THE CACHE' });
      else this.events.push({ type: 'banner', title: blitz ? 'BLITZ BONUS' : 'SECTOR CLEAR', tone: 'ok', sub: blitz ? `${Math.ceil(this.evT[room.id])} S TO SPARE` : undefined });
      if (room.role === 'generator' && !done) this.radio('gen_one', 1, 10, 0);
    }
    if (!quiet) this.player.credits += room.kind === 'boss' ? 150 : 15;
    if (room.role === 'holdout') {
      this.score += 750;
      this.dropBoost(room.cx - 1.2, room.cz);
    }
    if (blitz) {
      this.score += 1000;
      this.dropBoost(room.cx, room.cz);
    } else if (!quiet && room.kind !== 'boss' && Math.random() < 0.25) this.dropBoost(room.cx + 1.2, room.cz);
    this.evT[room.id] = 0;
    this.drops(room);
    this.tryLift(room.id === this.plan.exit.room);
  }

  /** What a gun sells for: half its price, plus a bit back for upgrades bought on it. */
  private sellValue(g: GunId) {
    let paid = GUN_PRICE[g];
    for (let l = 0; l < this.player.gunLvl[g]; l++) paid += upgradePrice(g, l);
    return Math.floor(paid / 2);
  }

  /** What the black market offers right now, by tab. */
  marketOffers(): { buy: MarketOffer[]; sell: MarketOffer[]; upgrade: MarketOffer[]; style: MarketOffer[] } {
    const p = this.player;
    const buy: MarketOffer[] = [];
    const sell: MarketOffer[] = [];
    const upgrade: MarketOffer[] = [];
    const style: MarketOffer[] = [];
    const ammoKinds = new Set<Exclude<AmmoKind, 'none'>>();
    const vsText = (g: GunId) => 'STRONG VS ' + STRONG_VS[g].map((c) => FOE_CLASS_NAME[c]).join(', ');
    for (const g of GUN_ORDER) {
      const d = GUNS[g];
      if (d.ammo !== 'none' && p.guns.has(g)) ammoKinds.add(d.ammo);
      const lvl = p.gunLvl[g];
      if (p.guns.has(g)) {
        if (lvl < MAX_UPGRADE) {
          const price = upgradePrice(g, lvl);
          upgrade.push({ id: 'up:' + g, name: `${d.name} → ${UPGRADE_NAME[lvl + 1]}`, kind: '+20% DAMAGE · +20% MAG · FASTER RELOAD', price, ok: p.credits >= price });
        } else upgrade.push({ id: 'up:' + g, name: `${d.name} ${UPGRADE_NAME[lvl]}`, kind: 'FULLY UPGRADED', price: 0, ok: false, tag: 'MAX' });
      }
      if (g === 'hornet') continue;
      const price = GUN_PRICE[g];
      if (!p.guns.has(g)) buy.push({ id: 'gun:' + g, name: d.name, kind: `${d.type} · ${vsText(g)}`, price, ok: p.credits >= price, sec: buy.length ? undefined : 'GUNS' });
      else sell.push({ id: 'gun:' + g, name: d.name + (lvl ? ' ' + UPGRADE_NAME[lvl] : ''), kind: d.type, price: this.sellValue(g), ok: true });
    }
    buy.push({ id: 'heal', name: 'MED KIT', kind: '+40 HEALTH', price: 35, ok: p.credits >= 35 && p.hp < p.maxHp, sec: 'GEAR' });
    buy.push({ id: 'armor', name: 'ARMOR PLATE', kind: '+40 ARMOR', price: 40, ok: p.credits >= 40 && p.armor < 100 });
    for (const k of ammoKinds) {
      const pack = AMMO_PACK[k];
      const max = Math.max(...GUN_ORDER.filter((g) => GUNS[g].ammo === k).map((g) => GUNS[g].maxAmmo));
      buy.push({ id: 'ammo:' + k, name: pack.name, kind: `AMMO ×${pack.n}`, price: pack.price, ok: p.credits >= pack.price && p.ammo[k] < max });
    }
    for (const k of Object.keys(AMMO_PACK) as Exclude<AmmoKind, 'none'>[]) {
      const pack = AMMO_PACK[k];
      if (p.ammo[k] >= pack.n) sell.push({ id: 'ammo:' + k, name: pack.name, kind: `AMMO ×${pack.n} · YOU HAVE ${p.ammo[k]}`, price: Math.floor(pack.price / 2), ok: true });
    }
    const skinRows = (slot: SkinSlot, list: typeof GUN_SKINS, sec: string) =>
      list.forEach((s, i) => {
        const owned = skins.owns(slot, s.id);
        const on = skins.equipped(slot).id === s.id;
        style.push({
          id: `skin:${slot}:${s.id}`, name: s.name, kind: on ? 'EQUIPPED' : owned ? 'OWNED · PICK TO WEAR' : slot === 'gun' ? 'GUN SKIN · ALL GUNS' : 'OUTFIT FOR RIN',
          price: owned ? 0 : s.price, ok: !on && (owned || p.credits >= s.price), tag: on ? 'ON' : owned ? 'OWNED' : undefined, sec: i ? undefined : sec, sw: s.rainbow ? 'rainbow' : s.id === 'none' ? undefined : s.col,
        });
      });
    skinRows('gun', GUN_SKINS, 'GUN SKINS · KEPT FOREVER');
    skinRows('body', BODY_SKINS, 'RIN OUTFITS · KEPT FOREVER');
    return { buy, sell, upgrade, style };
  }

  /** Buy (sell = false) or sell an offer; returns the line to show (starting with '!' when it could not be done). */
  marketDeal(id: string, sell: boolean): string {
    const poor = '!NOT ENOUGH CREDITS';
    const p = this.player;
    const [what, arg] = id.split(':');
    if (what === 'gun') {
      const g = arg as GunId;
      const d = GUNS[g];
      if (sell) {
        if (!p.guns.has(g) || g === 'hornet') return "!CAN'T SELL THAT";
        p.guns.delete(g);
        p.mag[g] = 0;
        if (p.gun === g || p.switchTo === g) {
          p.switchTo = null;
          p.gun = p.bestWithAmmo();
          p.gunState = 'ready';
        }
        p.credits += this.sellValue(g);
        p.gunLvl[g] = 0;
        return `SOLD ${d.name}`;
      }
      if (p.guns.has(g)) return '!YOU ALREADY HAVE IT';
      if (p.credits < GUN_PRICE[g]) return poor;
      p.credits -= GUN_PRICE[g];
      p.guns.add(g);
      p.mag[g] = p.magSize(g);
      if (d.ammo !== 'none') p.ammo[d.ammo] = Math.min(d.maxAmmo, p.ammo[d.ammo] + d.mag * 2);
      p.selectGun(g);
      return `BOUGHT ${d.name} · KEY ${GUN_KEYS[GUN_ORDER.indexOf(g)].label}`;
    }
    if (what === 'ammo') {
      const k = arg as Exclude<AmmoKind, 'none'>;
      const pack = AMMO_PACK[k];
      if (sell) {
        if (p.ammo[k] < pack.n) return '!NOT ENOUGH TO SELL';
        p.ammo[k] -= pack.n;
        p.credits += Math.floor(pack.price / 2);
        return `SOLD ${pack.n} ${pack.name}`;
      }
      const max = Math.max(...GUN_ORDER.filter((g) => GUNS[g].ammo === k).map((g) => GUNS[g].maxAmmo));
      if (p.ammo[k] >= max) return '!AMMO IS FULL';
      if (p.credits < pack.price) return poor;
      p.credits -= pack.price;
      p.ammo[k] = Math.min(max, p.ammo[k] + pack.n);
      return `BOUGHT ${pack.n} ${pack.name}`;
    }
    if (what === 'up' && !sell) {
      const g = arg as GunId;
      const lvl = p.gunLvl[g];
      if (!p.guns.has(g)) return '!BUY THE GUN FIRST';
      if (lvl >= MAX_UPGRADE) return '!FULLY UPGRADED';
      const price = upgradePrice(g, lvl);
      if (p.credits < price) return poor;
      p.credits -= price;
      p.gunLvl[g] = lvl + 1;
      p.mag[g] = p.magSize(g);
      return `${GUNS[g].name} IS NOW ${UPGRADE_NAME[lvl + 1]}`;
    }
    if (what === 'skin' && !sell) {
      const slot = arg as SkinSlot;
      const sid = id.split(':')[2];
      const def = (slot === 'gun' ? GUN_SKINS : BODY_SKINS).find((s) => s.id === sid);
      if (!def) return "!CAN'T DO THAT";
      if (skins.equipped(slot).id === sid) return '!ALREADY WEARING IT';
      if (!skins.owns(slot, sid)) {
        if (p.credits < def.price) return poor;
        p.credits -= def.price;
        skins.unlock(slot, sid);
      }
      skins.equip(slot, sid);
      return `${def.name} ON`;
    }
    if (sell) return "!CAN'T SELL THAT";
    if (what === 'heal') {
      if (p.hp >= p.maxHp) return '!HEALTH IS FULL';
      if (p.credits < 35) return poor;
      p.credits -= 35;
      p.heal(40);
      return 'PATCHED UP';
    }
    if (what === 'armor') {
      if (p.armor >= 100) return '!ARMOR IS FULL';
      if (p.credits < 40) return poor;
      p.credits -= 40;
      p.armor = Math.min(100, p.armor + 40);
      return 'ARMOR ON';
    }
    return "!CAN'T DO THAT";
  }

  private usesAmmo(k: AmmoKind) {
    for (const g of this.player.guns) if (GUNS[g].ammo === k) return true;
    return false;
  }

  private drops(room: Room) {
    const p = this.player;
    const n = room.kind === 'boss' ? 4 : room.cells.length > 40 ? 3 : 2;
    const kinds: PickupKind[] = [];
    for (let i = 0; i < n; i++) {
      const need: [PickupKind, number][] = [
        ['healthBig', p.hp < p.maxHp * 0.4 ? 3 : 0.3],
        ['health', p.hp < p.maxHp * 0.8 ? 1.5 : 0.2],
        ['armor', p.armor < 40 ? 1.2 : 0.3],
        ['ammoBullets', this.usesAmmo('bullets') && p.ammo.bullets < 120 ? 1.4 : 0.2],
        ['ammoShells', p.guns.has('breaker') && p.ammo.shells < 20 ? 1.3 : 0.15],
        ['ammoCells', p.guns.has('lance') && p.ammo.cells < 12 ? 1.2 : 0.1],
        ['ammoGrenades', p.guns.has('thumper') || p.guns.has('mortar') ? (p.ammo.grenades < 8 ? 1.0 : 0.25) : 0],
        ['ammoRockets', p.guns.has('comet') ? (p.ammo.rockets < 4 ? 0.9 : 0.2) : 0],
        ['ammoBolts', p.guns.has('crossbow') ? (p.ammo.bolts < 10 ? 1.0 : 0.2) : 0],
        ['ammoFuel', p.guns.has('flamer') ? (p.ammo.fuel < 100 ? 1.0 : 0.2) : 0],
      ];
      kinds.push(this.rng.weighted(need.map((x) => x[0]), need.map((x) => x[1])));
    }
    kinds.forEach((k, i) => {
      const a = (i / kinds.length) * Math.PI * 2 + Math.random();
      let x = room.cx + Math.cos(a) * 1.1;
      let z = room.cz + Math.sin(a) * 1.1;
      if (!this.level.free(x, z, 0.3)) {
        x = room.cx;
        z = room.cz;
      }
      this.pickups.push({ kind: k, x, z, taken: false, t: Math.random() * 6 });
      this.fx.glitch(x, z, 0.8, [0.6, 1.0, 0.7], 0.5);
    });
  }

  private checkLift() {
    const d = this.exitDoor;
    if (!d || d.locked || this.mode !== 'play') return;
    const p = this.player;
    const ax = (d.cx + 0.5) * CELL;
    const az = (d.cz + 0.5) * CELL;
    const into = (p.x - ax) * this.exitN.x + (p.z - az) * this.exitN.z;
    if (Math.abs(p.x - ax) < 1.5 && Math.abs(p.z - az) < 1.5 && into < -0.85) {
      this.mode = 'lift';
      this.modeT = 0;
      d.locked = true;
      this.sfx('lift', undefined, undefined, 0.9);
      this.events.push({ type: 'lift' });
    }
  }

  private takePickups() {
    const p = this.player;
    const scav = 1 + 0.5 * p.imp('scav');
    for (const pk of this.pickups) {
      if (pk.taken) continue;
      if (Math.abs(pk.x - p.x) > 1.0 || Math.abs(pk.z - p.z) > 1.0) continue;
      if (Math.hypot(pk.x - p.x, pk.z - p.z) > 0.95) continue;
      let took = false;
      let sound = 'pick_ammo';
      let text = PICK_TEXT[pk.kind];
      const ammo = (k: AmmoKind, n: number, max: number) => {
        if (p.ammo[k] >= max) return false;
        p.ammo[k] = Math.min(max, p.ammo[k] + Math.round(n * scav));
        return true;
      };
      switch (pk.kind) {
        case 'health':
          took = p.heal(15 * scav) > 0;
          sound = 'pick_health';
          text = `+${Math.round(15 * scav)} ` + text;
          break;
        case 'healthBig':
          took = p.heal(40 * scav) > 0;
          sound = 'pick_health';
          text = `+${Math.round(40 * scav)} ` + text;
          break;
        case 'armor':
          if (p.armor < 100) {
            p.armor = Math.min(100, p.armor + 20);
            took = true;
          }
          sound = 'pick_armor';
          break;
        case 'armorBig':
          if (p.armor < 100) {
            p.armor = Math.min(100, p.armor + 60);
            took = true;
          }
          sound = 'pick_armor';
          break;
        case 'ammoBullets':
          took = ammo('bullets', 40, GUNS.kestrel.maxAmmo);
          break;
        case 'ammoShells':
          took = ammo('shells', 8, GUNS.breaker.maxAmmo);
          break;
        case 'ammoCells':
          took = ammo('cells', 4, GUNS.lance.maxAmmo);
          break;
        case 'ammoGrenades':
          took = ammo('grenades', 4, GUNS.thumper.maxAmmo);
          break;
        case 'ammoRockets':
          took = ammo('rockets', 2, GUNS.comet.maxAmmo);
          break;
        case 'ammoBolts':
          took = ammo('bolts', 6, GUNS.crossbow.maxAmmo);
          break;
        case 'ammoFuel':
          took = ammo('fuel', 80, GUNS.flamer.maxAmmo);
          break;
        case 'pRapid':
        case 'pSpread':
        case 'pVolt':
        case 'pBlaze':
          this.boost = pk.kind;
          this.boostT = BOOST_TIME;
          took = true;
          sound = 'pick_power';
          this.events.push({ type: 'banner', title: PICK_TEXT[pk.kind], tone: 'ok', sub: `${BOOST_TIME} S` });
          break;
        case 'keycard':
          this.keycard = true;
          took = true;
          sound = 'pick_power';
          this.events.push({ type: 'banner', title: 'LIFT KEYCARD', tone: 'ok', sub: this.plan.rooms[this.plan.exit.room].state === 'clear' ? undefined : 'NOW FIND THE LIFT' });
          this.tryLift();
          break;
        case 'cache': {
          // a vault's cache stays sealed until its guard is dead
          const rid = this.level.regionAt(pk.x, pk.z);
          if (rid >= 0 && this.plan.rooms[rid].role === 'vault' && this.plan.rooms[rid].state !== 'clear') break;
          const imp = this.implantChoices(1)[0];
          if (!imp) break;
          this.applyImplant(imp.id);
          took = true;
          sound = 'implant';
          text = imp.name;
          this.score += 500;
          this.whiteFlash = 0.1;
          this.fx.glitch(pk.x, pk.z, 1.6, GOLD, 0.7);
          this.events.push({ type: 'banner', title: imp.name, tone: 'ok', sub: imp.text.toUpperCase() });
          break;
        }
        case 'wKestrel':
        case 'wBreaker':
        case 'wLance':
        case 'wViper':
        case 'wWasp':
        case 'wHawk':
        case 'wOsprey':
        case 'wTempest':
        case 'wThumper':
        case 'wComet':
        case 'wUzi':
        case 'wBurst':
        case 'wCrossbow':
        case 'wLaser':
        case 'wFlamer':
        case 'wPaint':
        case 'wMortar': {
          const g = PICK_GUN[pk.kind]!;
          const def = GUNS[g];
          const extra = def.ammo === 'bullets' ? Math.max(40, def.mag * 2) : def.ammo === 'bolts' ? 10 : def.ammo === 'grenades' ? 8 : def.mag * 2;
          if (!p.guns.has(g)) {
            p.guns.add(g);
            p.mag[g] = p.magSize(g);
            if (def.ammo !== 'none') p.ammo[def.ammo] = Math.min(def.maxAmmo, p.ammo[def.ammo] + extra);
            p.selectGun(g);
            took = true;
            this.events.push({ type: 'banner', title: def.name, tone: 'ok', sub: `${def.type} ACQUIRED · KEY ${GUN_KEYS[GUN_ORDER.indexOf(g)].label}` });
          } else took = def.ammo !== 'none' && ammo(def.ammo, extra, def.maxAmmo);
          sound = 'pick_weapon';
          break;
        }
      }
      if (took) {
        pk.taken = true;
        this.sfx(sound);
        this.pickFlash = 0.18;
        this.events.push({ type: 'pickup', text });
      }
    }
  }

  private updateBullets(dt: number) {
    const p = this.player;
    const bw = this.bulletWorld;
    bw.level = this.level;
    bw.px = p.x;
    bw.pz = p.z;
    bw.hittable = p.alive && this.mode === 'play' && p.ghostT <= 0;
    this.graceT -= dt;
    this.impactsThisFrame = 0;
    this.bullets.update(dt, bw);
  }

  draw(r: Renderer) {
    const A = this.atlas.anims;
    const p = this.player;
    const td = this.td;
    const cam = r.camera.position;
    const cx = td ? cam.x : p.x;
    const cz = td ? cam.z : p.z;
    const cy = td ? cam.y : EYE;
    const fx = -Math.sin(p.yaw);
    const fz = -Math.cos(p.yaw);
    for (const m of this.marks) r.floorDecals.add(m.key, m.x, m.z, m.k);
    this.marks.length = 0;
    r.sprites.begin();
    r.shadows.begin();
    r.lines.begin();
    r.cast?.begin();
    const visible = (x: number, z: number, rad: number) => {
      if (td) return Math.abs(x - p.x) < 34 + rad && Math.abs(z - p.z) < 26 + rad;
      const dx = x - cx;
      const dz = z - cz;
      if (dx * fx + dz * fz < -rad - 1) return false;
      return dx * dx + dz * dz < 70 * 70;
    };
    const mk = this.market;
    if (mk && td && r.cast?.has('mk_kiosk') && visible(mk.x, mk.z, 1.5)) {
      const m = r.cast.take('mk_kiosk');
      m.group.position.set(mk.x, 0, mk.z);
      // face the top-down camera so its neon front shows; the roof sign is seen from any side
      m.group.rotation.set(0, this.td ? 0 : mk.yaw, 0);
      m.group.scale.setScalar(1.25);
      m.paint.uniforms.uFlash.value = this.nearMarket ? 0.12 + 0.06 * Math.sin(this.time * 5) : 0;
      if (m.xray) m.xray.visible = false;
      m.group.updateMatrixWorld(true);
      r.shadows.add(mk.x, mk.z, 0.75, 0.6);
      this.fx.flash(mk.x, 1.9, mk.z, 0.4, 1.6, 0.9, 3.2, 0.05);
    }
    for (const pk of this.pickups) {
      if (pk.taken || !visible(pk.x, pk.z, 1)) continue;
      if (pk.kind in BOOST_COL) {
        this.drawGem(r, pk);
        continue;
      }
      if (pk.kind === 'cache' || pk.kind === 'keycard') {
        this.drawPrize(r, pk);
        continue;
      }
      const lookAs = PK_LOOK[pk.kind] ?? pk.kind;
      // weapon pickups without a model of their own (first-person mode) fall back to a similar gun's sprite
      const spriteAs = PICK_GUN[pk.kind] && !A['pick_' + lookAs] ? (({ hornet: 'wKestrel', kestrel: 'wKestrel', breaker: 'wBreaker', lance: 'wLance' }) as Record<string, string>)[GUNS[PICK_GUN[pk.kind]!].model] : lookAs;
      if (td && r.cast?.has('pk_' + lookAs)) {
        pk.t += 0.016;
        const m = r.cast.take('pk_' + lookAs);
        m.group.position.set(pk.x, 0.1 + Math.sin(this.time * 2.2 + pk.t) * 0.05, pk.z);
        m.group.rotation.set(0, this.time * 0.8 + pk.x * 1.3, 0);
        m.group.scale.setScalar(1.15);
        m.paint.uniforms.uFlash.value = 0.05 + 0.05 * Math.sin(this.time * 3 + pk.t);
        if (m.xray) m.xray.visible = false;
        m.group.updateMatrixWorld(true);
        r.shadows.add(pk.x, pk.z, 0.42, 0.55);
        continue;
      }
      const a = A['pick_' + spriteAs];
      if (!a) continue;
      pk.t += 0.016;
      r.sprites.draw({ x: pk.x, y: 0.06 + Math.sin(this.time * 2.2 + pk.t) * 0.04, z: pk.z, frame: a.frames[0], flash: 0.08 + 0.08 * Math.sin(this.time * 4 + pk.t) });
      r.shadows.add(pk.x, pk.z, a.frames[0].w * 1.1, 0.55);
    }
    for (const f of this.foes) {
      if (!visible(f.x, f.z, 3)) continue;
      if (!td?.foe(r, f, this.time, this.openAt)) this.drawFoe(r, f, cx, cz);
    }
    td?.player(r, this);
    r.bullets.begin();
    for (const b of this.bullets.list) if (visible(b.x, b.z, 1)) r.bullets.add(b);
    r.bullets.end();
    this.drawWarnings(r, visible);
    this.drawRoles(r, visible);
    this.hazards.draw(r, visible);
    this.fx.draw(r, cx, cy, cz);
    const lc = r.camera.position;
    for (const f of this.flares) {
      r.lines.add(lc, f.x, f.y, f.z, f.x - f.vx * 0.035, f.y - f.vy * 0.035, f.z - f.vz * 0.035, 3.2, 1.5, 1.15, 0.6, 1);
    }
    for (const b of this.rounds) {
      if (b.kind === 'flame') continue;
      if (b.kind === 'rocket') r.lines.add(lc, b.x, b.y, b.z, b.x - b.vx * 0.03, b.y - b.vy * 0.03, b.z - b.vz * 0.03, 3.4, 2.2, 1.2, 0.9, 1);
      else if (b.kind === 'bolt') r.lines.add(lc, b.x, b.y, b.z, b.x - b.vx * 0.022, b.y - b.vy * 0.022, b.z - b.vz * 0.022, 0.9, 1.6, 1.3, 0.8, 1);
      else if (b.kind === 'paint') r.lines.add(lc, b.x, b.y, b.z, b.x - b.vx * 0.012, b.y - b.vy * 0.012, b.z - b.vz * 0.012, 4.5, b.col![0], b.col![1], b.col![2], 1);
      else r.lines.add(lc, b.x, b.y, b.z, b.x - b.vx * 0.025, b.y - b.vy * 0.025, b.z - b.vz * 0.025, b.kind === 'mortar' ? 2.2 : 1.4, 2.4, 0.9, 0.5, 1);
    }
    const b = this.beam;
    if (b.on) {
      const ex = b.x + Math.cos(b.a) * b.len;
      const ez = b.z + Math.sin(b.a) * b.len;
      const cam = r.camera.position;
      if (b.warn) r.lines.add(cam, b.x, b.y, b.z, ex, 0.95, ez, 1.0, 1.0, 0.3, 0.45, 0.25, 0.4);
      else {
        r.lines.add(cam, b.x, b.y, b.z, ex, 0.95, ez, 2.2, 1.6, 0.35, 0.5, 0.95, 0.95);
        this.beamSparkT -= 0.016;
        if (this.beamSparkT <= 0) {
          this.beamSparkT = 0.06;
          this.fx.spawn('fx_spark', ex - Math.cos(b.a) * 0.1, 0.95, ez - Math.sin(b.a) * 0.1, { scale: 0.5 });
        }
      }
    }
    r.sprites.end();
    r.shadows.end();
    r.cast?.end();
  }

  private drawGem(r: Renderer, pk: Pickup) {
    pk.t += 0.016;
    const k = pk.kind as BoostKind;
    const c = BOOST_COL[k];
    const cam = r.camera.position;
    const y0 = 0.78 + Math.sin(this.time * 2.4 + pk.t) * 0.08;
    const gem = (x: number, y: number, z: number, R: number, H: number, a: number, w: number) => {
      const top: [number, number, number] = [x, y + H, z];
      const bot: [number, number, number] = [x, y - H, z];
      for (let i = 0; i < 4; i++) {
        const a0 = a + (i * Math.PI) / 2;
        const a1 = a0 + Math.PI / 2;
        const qx = x + Math.cos(a0) * R;
        const qz = z + Math.sin(a0) * R;
        r.lines.add(cam, qx, y, qz, x + Math.cos(a1) * R, y, z + Math.sin(a1) * R, w, c[0], c[1], c[2], 0.95);
        r.lines.add(cam, qx, y, qz, top[0], top[1], top[2], w, c[0], c[1], c[2], 0.95);
        r.lines.add(cam, qx, y, qz, bot[0], bot[1], bot[2], w, c[0], c[1], c[2], 0.95);
      }
    };
    const a = this.time * 1.7 + pk.t;
    if (k === 'pSpread') {
      for (let i = -1; i <= 1; i++) gem(pk.x + i * 0.3, y0 + (i === 0 ? 0.06 : 0), pk.z, 0.12, 0.2, a + i, 1.4);
    } else if (k === 'pRapid') {
      gem(pk.x, y0 + 0.17, pk.z, 0.17, 0.2, a, 1.5);
      gem(pk.x, y0 - 0.17, pk.z, 0.17, 0.2, -a, 1.5);
    } else {
      gem(pk.x, y0, pk.z, 0.26, 0.36, a, 1.7);
      gem(pk.x, y0, pk.z, 0.12, 0.18, -a * 1.6, 1.2);
      if (k === 'pVolt' && Math.random() < 0.06) this.fx.crawl(pk.x, y0 - 0.3, pk.z, 0.3, 0.6, 0.12);
      if (k === 'pBlaze' && Math.random() < 0.25) this.fx.puff(FIRE, pk.x + (Math.random() - 0.5) * 0.2, y0 + 0.3, pk.z + (Math.random() - 0.5) * 0.2, { size: 0.08, grow: 0.1, vy: 1.2, life: 0.35, heat: 0.8 });
    }
    r.shadows.add(pk.x, pk.z, 0.5, 0.5);
  }

  /** The vault's cache and the lift keycard: bigger and slower than a boost, so they read as the prize. */
  private drawPrize(r: Renderer, pk: Pickup) {
    pk.t += 0.016;
    const cam = r.camera.position;
    const key = pk.kind === 'keycard';
    const rid = this.level.regionAt(pk.x, pk.z);
    const sealed = !key && rid >= 0 && this.plan.rooms[rid].role === 'vault' && this.plan.rooms[rid].state !== 'clear';
    const c = key ? KEY_COL : GOLD;
    const al = sealed ? 0.4 : 0.95;
    const y = 0.95 + Math.sin(this.time * 1.8 + pk.t) * 0.08;
    const a = this.time * (sealed ? 0.5 : 1.3) + pk.t;
    const L = r.lines;
    if (key) {
      // a card, turning
      const ux = Math.cos(a) * 0.34;
      const uz = Math.sin(a) * 0.34;
      const h = 0.22;
      L.add(cam, pk.x - ux, y - h, pk.z - uz, pk.x + ux, y - h, pk.z + uz, 2.2, c[0], c[1], c[2], al);
      L.add(cam, pk.x - ux, y + h, pk.z - uz, pk.x + ux, y + h, pk.z + uz, 2.2, c[0], c[1], c[2], al);
      L.add(cam, pk.x - ux, y - h, pk.z - uz, pk.x - ux, y + h, pk.z - uz, 2.2, c[0], c[1], c[2], al);
      L.add(cam, pk.x + ux, y - h, pk.z + uz, pk.x + ux, y + h, pk.z + uz, 2.2, c[0], c[1], c[2], al);
      L.add(cam, pk.x - ux * 0.6, y + 0.05, pk.z - uz * 0.6, pk.x + ux * 0.6, y + 0.05, pk.z + uz * 0.6, 1.4, c[0], c[1], c[2], al * 0.8);
      L.add(cam, pk.x - ux, y, pk.z - uz, pk.x + ux, y, pk.z + uz, 12, c[0], c[1], c[2], 0.22, 0.22, 12, 1);
    } else {
      for (const [R, H, dir, w] of [
        [0.34, 0.5, 1, 2.0],
        [0.17, 0.26, -1.7, 1.4],
      ]) {
        for (let i = 0; i < 4; i++) {
          const a0 = a * dir + (i * Math.PI) / 2;
          const a1 = a0 + Math.PI / 2;
          const qx = pk.x + Math.cos(a0) * R;
          const qz = pk.z + Math.sin(a0) * R;
          L.add(cam, qx, y, qz, pk.x + Math.cos(a1) * R, y, pk.z + Math.sin(a1) * R, w, c[0], c[1], c[2], al);
          L.add(cam, qx, y, qz, pk.x, y + H, pk.z, w, c[0], c[1], c[2], al);
          L.add(cam, qx, y, qz, pk.x, y - H, pk.z, w, c[0], c[1], c[2], al);
        }
      }
      L.add(cam, pk.x, y - 0.4, pk.z, pk.x, y + 0.4, pk.z, 16, c[0], c[1], c[2], sealed ? 0.1 : 0.25, sealed ? 0.1 : 0.25, 16, 1);
    }
    // a ring on the floor under it
    const n = 16;
    const rr = 0.75;
    const rc = sealed ? [1.5, 0.3, 0.3] : c;
    for (let i = 0; i < n; i++) {
      if (sealed && i % 2) continue;
      const a0 = (i / n) * Math.PI * 2 + (sealed ? 0 : this.time * 0.6);
      const a1 = a0 + (Math.PI * 2) / n;
      L.add(cam, pk.x + Math.cos(a0) * rr, 0.04, pk.z + Math.sin(a0) * rr, pk.x + Math.cos(a1) * rr, 0.04, pk.z + Math.sin(a1) * rr, 1.5, rc[0], rc[1], rc[2], 0.6);
    }
    r.shadows.add(pk.x, pk.z, 0.6, 0.5);
  }

  /** What marks a room as more than a fight: the ring to hold, and the courier's tag. */
  private drawRoles(r: Renderer, visible: (x: number, z: number, rad: number) => boolean) {
    const cam = r.camera.position;
    const L = r.lines;
    for (const room of this.plan.rooms) {
      const h = room.hold;
      if (!h || !visible(h.x, h.z, HOLD_R + 1)) continue;
      const gen = room.role === 'generator';
      const done = room.state === 'clear';
      const live = room.state === 'locked';
      const col = done ? [0.5, 1.6, 0.9] : gen ? [1.7, 0.95, 0.25] : [0.45, 1.2, 1.7];
      const k = done ? 1 : clamp(this.holdT[room.id] / HOLD_TIME[gen ? 'generator' : 'holdout'], 0, 1);
      const inside = live && this.inHold(room);
      const n = 40;
      const base = done ? 0.22 : live ? (inside ? 0.5 : 0.28 + 0.2 * Math.sin(this.time * 7)) : 0.3;
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI * 2 - Math.PI / 2;
        const a1 = a0 + (Math.PI * 2) / n;
        const lit = !done && i / n < k;
        if (!lit && !done && !live && i % 2) continue;
        const R = lit ? HOLD_R - 0.18 : HOLD_R;
        L.add(cam, h.x + Math.cos(a0) * HOLD_R, 0.04, h.z + Math.sin(a0) * HOLD_R, h.x + Math.cos(a1) * HOLD_R, 0.04, h.z + Math.sin(a1) * HOLD_R, 1.6, col[0], col[1], col[2], base);
        if (lit) L.add(cam, h.x + Math.cos(a0) * R, 0.05, h.z + Math.sin(a0) * R, h.x + Math.cos(a1) * R, 0.05, h.z + Math.sin(a1) * R, 5, col[0], col[1], col[2], 0.95, 0.95, 5, 0.5);
      }
      if (live) {
        // a beam off the machine that climbs as it charges
        const top = 0.4 + k * 3.2;
        L.add(cam, h.x, 1.2, h.z, h.x, 1.2 + top, h.z, 4, col[0], col[1], col[2], 0.7, 0.1, 4, 0.6);
      }
    }
    const c = this.courier;
    if (c && c.alive && !c.hidden && visible(c.x, c.z, 2)) {
      const y = c.cy + c.def.half + 0.75 + Math.sin(this.time * 5) * 0.06;
      const s = 0.2;
      const yaw = this.time * 2.5;
      const ux = Math.cos(yaw) * s;
      const uz = Math.sin(yaw) * s;
      for (const sg of [-1, 1]) {
        L.add(cam, c.x + ux * sg, y, c.z + uz * sg, c.x, y + s * 1.5, c.z, 2.2, KEY_COL[0], KEY_COL[1], KEY_COL[2], 0.95);
        L.add(cam, c.x + ux * sg, y, c.z + uz * sg, c.x, y - s * 1.5, c.z, 2.2, KEY_COL[0], KEY_COL[1], KEY_COL[2], 0.95);
      }
      L.add(cam, c.x, y - 0.3, c.z, c.x, y + 0.3, c.z, 10, KEY_COL[0], KEY_COL[1], KEY_COL[2], 0.25, 0.25, 10, 1);
    }
  }

  private drawWarnings(r: Renderer, visible: (x: number, z: number, rad: number) => boolean) {
    const cam = r.camera.position;
    for (const w of this.warns) {
      if (!visible(w.x, w.z, 2)) continue;
      const s = w.t / w.life;
      const col = w.kind === 'strike' ? [0.8, 0.95, 1.7] : [1.7, 0.5, 0.16];
      const r0 = w.r * (1 - 0.6 * s);
      const r1 = r0 + 0.28;
      const al = 0.35 + 0.6 * s;
      for (let i = 0; i < 4; i++) {
        const ang = (i * Math.PI) / 2 + Math.PI / 4 + s * 0.5;
        const ux = Math.cos(ang);
        const uz = Math.sin(ang);
        r.lines.add(cam, w.x + ux * r0, 0.04, w.z + uz * r0, w.x + ux * r1, 0.04, w.z + uz * r1, 1.8, col[0], col[1], col[2], al);
      }
      if (s > 0.6) {
        const k = 0.22;
        r.lines.add(cam, w.x - k, 0.04, w.z, w.x + k, 0.04, w.z, 1.4, col[0], col[1], col[2], al);
        r.lines.add(cam, w.x, 0.04, w.z - k, w.x, 0.04, w.z + k, 1.4, col[0], col[1], col[2], al);
      }
    }
    for (const b of this.bullets.list) {
      if (b.lob <= 0 || !visible(b.tx, b.tz, 1)) continue;
      const s = Math.min(1, b.age / b.burstAt);
      const c = BULLET_COLORS[b.color];
      const r0 = 0.7 - 0.4 * s;
      const r1 = r0 + 0.32;
      const a = 0.35 + 0.6 * s;
      for (let i = 0; i < 4; i++) {
        const ang = (i * Math.PI) / 2 + Math.PI / 4;
        const ux = Math.cos(ang);
        const uz = Math.sin(ang);
        r.lines.add(cam, b.tx + ux * r0, 0.05, b.tz + uz * r0, b.tx + ux * r1, 0.05, b.tz + uz * r1, 1.8, c[0], c[1], c[2], a);
      }
    }
    for (const f of this.foes) {
      if (f.kind !== 'lancer' || f.state !== 'attack' || f.t < 0.2 || f.t > 1.15 || !visible(f.x, f.z, 3)) continue;
      const ca = Math.cos(f.beamA);
      const sa = Math.sin(f.beamA);
      const [x0, z0, y0] = f.lancerMuzzle(this);
      let len = 0.4;
      while (len < 32 && !this.level.bulletBlocked(x0 + ca * len, LANE, z0 + sa * len)) len += 0.25;
      const locked = f.t >= 1.0;
      const w = locked ? 1.6 : 1.0;
      const a0 = locked ? 0.95 : 0.45;
      const a1 = locked ? 0.75 : 0.12;
      const near = clamp((this.player.x - x0) * ca + (this.player.z - z0) * sa, 1, len);
      const k = near / len;
      r.lines.add(cam, x0, y0, z0, x0 + ca * near, LANE, z0 + sa * near, w, 1.0, 0.22, 0.18, a0, a0 + (a1 - a0) * k);
      if (near < len) r.lines.add(cam, x0 + ca * near, LANE, z0 + sa * near, x0 + ca * len, LANE, z0 + sa * len, w, 1.0, 0.22, 0.18, a0 + (a1 - a0) * k, a1);
    }
    for (const f of this.foes) {
      if (f.kind !== 'ram' || f.state !== 'attack' || f.fired !== 0 || !visible(f.x, f.z, 4)) continue;
      const wind = 0.85 - tierOf(this.depth) * 0.08;
      const ca = Math.cos(f.beamA);
      const sa = Math.sin(f.beamA);
      const px = -sa;
      const pz = ca;
      let len = f.radius + 0.3;
      while (len < 20 && this.level.free(f.x + ca * len, f.z + sa * len, 0.3)) len += 0.3;
      const hw = f.radius + 0.3;
      const locked = f.t >= wind - 0.25;
      const a = locked ? 0.9 : 0.2 + 0.45 * clamp(f.t / wind, 0, 1);
      const x0 = f.x + ca * f.radius;
      const z0 = f.z + sa * f.radius;
      const x1 = f.x + ca * len;
      const z1 = f.z + sa * len;
      for (const sd of [-1, 1]) r.lines.add(cam, x0 + px * hw * sd, 0.05, z0 + pz * hw * sd, x1 + px * hw * sd, 0.05, z1 + pz * hw * sd, locked ? 2 : 1.4, 1.0, 0.3, 0.12, a, a * 0.35);
      for (let d = f.radius + 0.9 + ((f.t * 5) % 1.3); d < len - 0.3; d += 1.3) {
        const cx = f.x + ca * d;
        const cz = f.z + sa * d;
        const ka = a * (1 - (0.65 * d) / len);
        r.lines.add(cam, cx - px * hw * 0.55, 0.05, cz - pz * hw * 0.55, cx + px * hw * 0.55, 0.05, cz + pz * hw * 0.55, 1.4, 1.0, 0.3, 0.12, ka);
      }
    }
  }

  private drawFoe(r: Renderer, f: Foe, cx: number, cz: number) {
    const A = this.atlas.anims;
    const k: string = f.kind;
    let anim: Anim | undefined;
    let frameIdx = 0;
    let flip = false;
    const once = (key: string, t: number, dur: number) => {
      anim = A[key];
      if (anim) frameIdx = Math.min(anim.frames.length - 1, Math.floor((t / dur) * anim.frames.length));
    };
    const loop = (key: string, t: number, speed = 1, off = 0) => {
      anim = A[key];
      if (anim) frameIdx = Math.floor((t / anim.dur) * speed * anim.frames.length + off) % anim.frames.length;
    };
    if (k === 'matriarch') {
      if (f.state === 'dead') once('matriarch_death', f.deadT, 2.2);
      else if (f.state === 'attack') {
        const a = A.matriarch_attack;
        const n = a.frames.length;
        anim = a;
        const tt = f.t;
        frameIdx = tt < 0.5 ? Math.floor((tt / 0.5) * (n / 2)) : f.pattern === 'spiral' || f.pattern === 'flower' || f.pattern === 'wall' ? Math.floor(n / 2) + (Math.floor(tt * 6) % 2) : Math.min(n - 1, Math.floor((tt / 1.2) * n));
      } else if (f.state === 'hit') once('matriarch_hit', f.t, 0.6);
      else loop('matriarch_idle', this.time);
    } else if (f.state === 'dead') once(k + '_death', f.deadT, 1.0);
    else if (f.state === 'hit') once(k + '_hit', f.t, 0.36);
    else if (f.state === 'attack') {
      if (f.kind === 'spindle') loop(k + '_attack', f.t, 1.4);
      else once(k + '_attack', f.t, k === 'ox' ? 1.3 : k === 'skitter' ? 0.8 : k === 'doll' ? 0.75 : k === 'warden' ? 1.0 : 1.0);
    } else if (f.kind === 'spindle') {
      loop('spindle_idle', this.time, 1, f.homeX);
    } else {
      const tx = cx - f.x;
      const tz = cz - f.z;
      const toCam = Math.atan2(tz, tx);
      const off = Math.abs(wrapAngle(toCam - f.face));
      const walk = k === 'kite' ? 'fly' : 'walk';
      const E = Math.PI / 8;
      let vi = f.viewI;
      if (vi < 0 || Math.abs(off - vi * 2 * E) > E + 0.1) vi = Math.min(4, Math.floor((off + E) / (2 * E)));
      f.viewI = vi;
      let view = VIEWS[vi];
      if (!A[`${k}_${walk}_${view}`]) view = off < 2 * E ? 'front' : off < 6 * E ? 'side' : 'back';
      const across = Math.cos(f.face) * r.camRight.x + Math.sin(f.face) * r.camRight.z;
      if (Math.abs(across) > 0.12) f.flipS = across < 0;
      if (view !== 'front' && view !== 'back') flip = f.flipS;
      const key = `${k}_${walk}_${view}`;
      const still = !f.awake || !f.moving;
      if (k === 'kite') loop(key, this.time, 1, f.homeX);
      else if (still && (view === 'front' || view === 'front34') && A[k + '_idle']) {
        loop(k + '_idle', this.time, 1, f.homeX * 3);
        flip = false;
      } else {
        anim = A[key];
        if (anim) {
          const n = anim.frames.length;
          frameIdx = still ? standFrame(anim) : Math.floor(f.walkPh * n) % n;
        }
      }
    }
    if (!anim) return;
    const fr = anim.frames[Math.max(0, Math.min(anim.frames.length - 1, frameIdx))];
    const y = f.def.fly ? f.y : f.kind === 'matriarch' ? f.y : 0;
    const fl = f.flash;
    const d: SpriteDraw = { x: f.x, y, z: f.z, frame: fr, flip, scale: f.scale * (1 + f.punch * f.punch * 0.05), flash: fl * fl * 0.9, alpha: f.alpha };
    if (f.elite) d.tint = [1.12, 0.86, 0.84];
    r.sprites.draw(d);
    let rad = f.radius * (k === 'skitter' ? 3.0 : 2.45);
    let sk = 0.72;
    if (k === 'matriarch') {
      rad = 3.4;
      sk = 0.6;
    } else if (f.def.fly) {
      rad *= 0.95;
      sk = 0.45 * clamp(1.5 - f.y * 0.4, 0.3, 1);
    }
    if (f.state === 'dead') sk *= Math.max(0.4, 1 - f.deadT * 0.8);
    r.shadows.add(f.x, f.z, rad * f.scale, sk * f.alpha);
  }

  frameView(aspect: number): FrameView {
    const p = this.player;
    let eye = EYE + Math.sin(p.bobPhase * 2) * 0.028 * p.bobAmt;
    let roll = p.roll + p.punchR;
    if (this.mode === 'dead') {
      const k = Math.min(1, this.modeT / 0.9);
      const e = 1 - (1 - k) * (1 - k);
      eye = EYE - e * 1.25;
      roll += e * 0.45;
    }
    const lights: DynLight[] = [...this.fx.lights];
    for (const l of this.flickers) lights.push(l);
    let nb = 0;
    for (const b of this.bullets.list) {
      if (b.kind === 'needle' || Math.abs(b.x - p.x) + Math.abs(b.z - p.z) > 9) continue;
      const c = BULLET_COLORS[b.color];
      const k = b.kind === 'slug' ? 0.8 : 0.5;
      lights.push({ x: b.x, y: b.y, z: b.z, r: c[0] * k, g: c[1] * k, b: c[2] * k, radius: b.kind === 'slug' ? 3.5 : 2.4 });
      if (++nb >= 6) break;
    }
    const hfov = 96;
    let vfov = (2 * Math.atan(Math.tan((hfov * Math.PI) / 360) / aspect) * 180) / Math.PI;
    vfov = clamp(vfov, 58, 84);
    if (p.dashT > 0) vfov += 3;
    this.fov += (vfov - this.fov) * 0.25;
    const pose = this.viewPose();
    const lowHp = p.hp < p.maxHp * 0.3 && p.alive ? 0.25 + 0.15 * Math.sin(this.time * 4) : 0;
    const pf = this.pickFlash;
    const wf = this.whiteFlash;
    const flash: [number, number, number, number] = wf > 0 ? [1, 0.95, 0.95, wf] : [0.6, 1, 0.75, pf * 0.25];
    const v: FrameView = {
      x: p.x + this.fx.shakeX * 0.5,
      y: eye + this.fx.shakeY * 0.5,
      z: p.z,
      yaw: p.yaw + this.fx.shakeX + p.punchY,
      pitch: p.pitch + this.fx.shakeY + p.kick * 0.012 + p.punchP,
      roll,
      fov: this.fov,
      time: this.time,
      lights,
      hurt: Math.max(p.hurtT * 0.75 * p.hurtK, lowHp),
      hurtDir: [-Math.sin(p.hurtDir) * Math.min(1, p.hurtT * 1.5), Math.cos(p.hurtDir) * Math.min(1, p.hurtT * 1.5)],
      flash,
      fade: this.fade,
      pose,
    };
    this.td?.camera(this, v, aspect);
    return v;
  }

  private lightHere: [number, number, number] = [0, 0, 0];

  private viewPose() {
    const p = this.player;
    const view = this.views[GUNS[p.gun].model];
    const vp = p.viewPose();
    let frame = null;
    if (view) {
      const list = vp.set === 'idle' ? null : view[vp.set];
      frame = list?.length ? list[Math.min(list.length - 1, Math.max(0, Math.floor(vp.t * list.length)))] : view.fire[0];
    }
    const L = sampleLight(this.lm, p.x, p.z, this.lightHere);
    const amb = this.theme.ambient;
    let lr = L[0] * 0.8 + amb[0] * 1.4 + 0.32;
    let lg = L[1] * 0.8 + amb[1] * 1.4 + 0.32;
    let lb = L[2] * 0.8 + amb[2] * 1.4 + 0.32;
    const m = Math.max(lr, lg, lb);
    if (m > 1.15) {
      lr *= 1.15 / m;
      lg *= 1.15 / m;
      lb *= 1.15 / m;
    }
    const bob = p.bobAmt;
    const breath = Math.sin(this.time * 1.6) * 0.0035 * (1 - bob);
    const x = Math.sin(p.bobPhase) * 0.0055 * bob - p.swayX * 0.6 + p.kick * 0.008 + vp.dip * 0.12;
    let y = -Math.abs(Math.cos(p.bobPhase)) * 0.008 * bob + breath + p.swayY * 0.5 - p.kick * 0.025;
    y -= vp.dip * 0.55;
    let rot = vp.dip * 0.42 + p.swayX * 0.8;
    if (this.mode === 'dead') {
      const k = Math.min(1, this.modeT * 2);
      y -= k * 0.8;
      rot += k * 0.3;
    }
    return { frame, x, y, rot, light: [lr, lg, lb] as [number, number, number], flash: p.muzzle * (GUNS[p.gun].model === 'lance' ? 0.4 : 0.7) };
  }

  implantChoices(n = 3): ImplantDef[] {
    const pool = IMPLANTS.slice();
    const out: ImplantDef[] = [];
    while (out.length < n && pool.length) {
      const i = Math.floor(this.rng.next() * pool.length);
      out.push(pool.splice(i, 1)[0]);
    }
    return out;
  }

  applyImplant(id: string) {
    const p = this.player;
    p.implants[id] = (p.implants[id] ?? 0) + 1;
    if (id === 'frame') {
      p.maxHp += 25;
      p.heal(25);
    }
    if (id === 'weave') p.armor = Math.min(100, p.armor + 30);
  }
}

const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const debrisCache = new Map<EnemyKind, [number, number, number][]>();
function debrisCols(kind: EnemyKind): [number, number, number][] {
  let c = debrisCache.get(kind);
  if (!c) {
    c = DEBRIS[kind].map((h) => [lin(parseInt(h.slice(1, 3), 16) / 255), lin(parseInt(h.slice(3, 5), 16) / 255), lin(parseInt(h.slice(5, 7), 16) / 255)] as [number, number, number]);
    debrisCache.set(kind, c);
  }
  return c;
}

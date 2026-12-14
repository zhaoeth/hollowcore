import type { EnemyKind } from '../world/types';

export type GunId =
  | 'hornet' | 'viper' | 'wasp' | 'kestrel' | 'uzi' | 'hawk' | 'burst' | 'osprey' | 'crossbow' | 'breaker' | 'tempest'
  | 'lance' | 'laser' | 'flamer' | 'paint' | 'thumper' | 'mortar' | 'comet';
/** The four guns that have their own 3D model; every other gun borrows one of them. */
export type GunModel = 'hornet' | 'kestrel' | 'breaker' | 'lance';
export const GUN_MODELS: GunModel[] = ['hornet', 'kestrel', 'breaker', 'lance'];
export type AmmoKind = 'bullets' | 'shells' | 'cells' | 'grenades' | 'rockets' | 'bolts' | 'fuel' | 'none';

export interface ProjDef {
  /** grenade/mortar lob to the aim point and explode; rocket flies straight and explodes;
   *  bolt and paint fly straight and hit one enemy; flame is a short spray that sets enemies alight */
  kind: 'grenade' | 'mortar' | 'rocket' | 'bolt' | 'flame' | 'paint';
  /** blast radius (0 = no explosion) */
  r: number;
  /** damage: blast damage, or hit damage for bolt/flame/paint */
  dmg: number;
  /** straight-flying kinds: flight speed */
  speed?: number;
}

export interface GunDef {
  id: GunId;
  name: string;
  /** what kind of gun it is, shown in the banner when picked up */
  type: string;
  model: GunModel;
  ammo: AmmoKind;
  mag: number;
  rate: number;
  damage: number;
  pellets: number;
  spread: number;
  reload: number;
  pierce?: boolean;
  auto: boolean;
  kick: number;
  sound: string;
  /** playback speed of the shot sound (lower = deeper) */
  pitch?: number;
  vol?: number;
  reloadSound: string;
  fireAnim: number;
  tracer: [number, number, number];
  maxAmmo: number;
  /** fires a grenade or rocket instead of a bullet */
  proj?: ProjDef;
  /** seconds the barrels take to spin up before it fires (minigun) */
  spin?: number;
  /** play the shot sound at most this often (for very fast guns) */
  sndGap?: number;
  /** shots per trigger pull (burst rifle), fired burstGap seconds apart */
  burst?: number;
  burstGap?: number;
  /** number key (1–7) of the gun's group; pressing it again picks the next gun in the group */
  slot: number;
}

export const GUNS: Record<GunId, GunDef> = {
  hornet: {
    id: 'hornet', name: 'HORNET', type: 'PISTOL', model: 'hornet', slot: 1, ammo: 'none', mag: 12, rate: 0.26, damage: 16, pellets: 1, spread: 0.008, reload: 1.05,
    auto: true, kick: 0.6, sound: 'hornet', reloadSound: 'reload_mag', fireAnim: 0.3, tracer: [1.0, 0.78, 0.5], maxAmmo: 0,
  },
  viper: {
    id: 'viper', name: 'VIPER', type: 'MAGNUM HANDGUN', model: 'hornet', slot: 1, ammo: 'none', mag: 6, rate: 0.45, damage: 44, pellets: 1, spread: 0.004, reload: 1.6,
    auto: true, kick: 1.3, sound: 'hornet', pitch: 0.7, vol: 1, reloadSound: 'reload_mag', fireAnim: 0.4, tracer: [1.0, 0.88, 0.6], maxAmmo: 0,
  },
  wasp: {
    id: 'wasp', name: 'WASP', type: 'MACHINE PISTOL', model: 'hornet', slot: 1, ammo: 'bullets', mag: 24, rate: 0.058, damage: 7, pellets: 1, spread: 0.075, reload: 1.1,
    auto: true, kick: 0.3, sound: 'hornet', pitch: 1.35, vol: 0.7, reloadSound: 'reload_mag', fireAnim: 0.14, tracer: [1.0, 0.75, 0.45], maxAmmo: 320,
  },
  kestrel: {
    id: 'kestrel', name: 'KESTREL', type: 'SMG', model: 'kestrel', slot: 2, ammo: 'bullets', mag: 40, rate: 0.078, damage: 9, pellets: 1, spread: 0.03, reload: 1.45,
    auto: true, kick: 0.35, sound: 'kestrel', reloadSound: 'reload_big', fireAnim: 0.16, tracer: [1.0, 0.8, 0.52], maxAmmo: 320,
  },
  hawk: {
    id: 'hawk', name: 'HAWK', type: 'ASSAULT RIFLE', model: 'kestrel', slot: 3, ammo: 'bullets', mag: 30, rate: 0.11, damage: 16, pellets: 1, spread: 0.016, reload: 1.6,
    auto: true, kick: 0.6, sound: 'kestrel', pitch: 0.78, reloadSound: 'reload_big', fireAnim: 0.2, tracer: [1.0, 0.86, 0.55], maxAmmo: 320,
  },
  burst: {
    id: 'burst', name: 'TALON', type: 'BURST RIFLE', model: 'kestrel', slot: 3, ammo: 'bullets', mag: 24, rate: 0.4, damage: 19, pellets: 1, spread: 0.01, reload: 1.7,
    burst: 3, burstGap: 0.065, auto: true, kick: 0.5, sound: 'kestrel', pitch: 0.9, reloadSound: 'reload_big', fireAnim: 0.16, tracer: [0.6, 0.95, 1.0], maxAmmo: 320,
  },
  osprey: {
    id: 'osprey', name: 'OSPREY', type: 'SNIPER RIFLE', model: 'lance', slot: 3, ammo: 'bullets', mag: 5, rate: 1.1, damage: 110, pellets: 1, spread: 0, reload: 2.0, pierce: true,
    auto: true, kick: 2.2, sound: 'breaker', pitch: 1.25, reloadSound: 'reload_big', fireAnim: 0.55, tracer: [1.0, 0.95, 0.75], maxAmmo: 320,
  },
  breaker: {
    id: 'breaker', name: 'BREAKER', type: 'SHOTGUN', model: 'breaker', slot: 4, ammo: 'shells', mag: 6, rate: 0.82, damage: 10, pellets: 10, spread: 0.11, reload: 1.9,
    auto: true, kick: 1.6, sound: 'breaker', reloadSound: 'reload_drum', fireAnim: 0.5, tracer: [1.0, 0.72, 0.45], maxAmmo: 60,
  },
  tempest: {
    id: 'tempest', name: 'TEMPEST', type: 'MINIGUN', model: 'kestrel', slot: 4, ammo: 'bullets', mag: 150, rate: 0.038, damage: 6.5, pellets: 1, spread: 0.065, reload: 2.8, spin: 0.45,
    auto: true, kick: 0.25, sound: 'kestrel', pitch: 1.2, vol: 0.6, reloadSound: 'reload_drum', fireAnim: 0.1, tracer: [1.0, 0.7, 0.4], maxAmmo: 320,
  },
  lance: {
    id: 'lance', name: 'LANCE', type: 'RAIL RIFLE', model: 'lance', slot: 5, ammo: 'cells', mag: 4, rate: 1.05, damage: 150, pellets: 1, spread: 0, reload: 1.7, pierce: true,
    auto: true, kick: 2.0, sound: 'lance', reloadSound: 'reload_cell', fireAnim: 0.6, tracer: [0.6, 1.0, 0.98], maxAmmo: 40,
  },
  uzi: {
    id: 'uzi', name: 'MAMBA', type: 'UZI', model: 'hornet', slot: 2, ammo: 'bullets', mag: 32, rate: 0.052, damage: 7.5, pellets: 1, spread: 0.06, reload: 1.2,
    auto: true, kick: 0.3, sound: 'kestrel', pitch: 1.3, vol: 0.65, reloadSound: 'reload_mag', fireAnim: 0.12, tracer: [1.0, 0.8, 0.5], maxAmmo: 320,
  },
  crossbow: {
    id: 'crossbow', name: 'QUILL', type: 'CROSSBOW', model: 'lance', slot: 3, ammo: 'bolts', mag: 1, rate: 0.7, damage: 0, pellets: 1, spread: 0, reload: 0.9,
    auto: true, kick: 0.8, sound: 'flare_throw', pitch: 1.6, vol: 0.8, reloadSound: 'reload_mag', fireAnim: 0.35, tracer: [0.9, 1.0, 0.7], maxAmmo: 40,
    proj: { kind: 'bolt', r: 0, dmg: 85, speed: 42 },
  },
  laser: {
    id: 'laser', name: 'PRISM', type: 'LASER', model: 'lance', slot: 5, ammo: 'none', mag: 60, rate: 0.045, damage: 4.6, pellets: 1, spread: 0, reload: 2.2,
    auto: true, kick: 0.05, sound: 'zap', pitch: 1.7, vol: 0.35, sndGap: 0.09, reloadSound: 'reload_cell', fireAnim: 0.05, tracer: [2.4, 0.3, 0.35], maxAmmo: 0,
  },
  flamer: {
    id: 'flamer', name: 'DRAGON', type: 'FLAMETHROWER', model: 'kestrel', slot: 6, ammo: 'fuel', mag: 100, rate: 0.04, damage: 0, pellets: 1, spread: 0.12, reload: 2.4,
    auto: true, kick: 0.05, sound: 'fire_burst', pitch: 1.2, vol: 0.45, sndGap: 0.22, reloadSound: 'reload_drum', fireAnim: 0.05, tracer: [1.0, 0.6, 0.2], maxAmmo: 300,
    proj: { kind: 'flame', r: 0, dmg: 5, speed: 13 },
  },
  paint: {
    id: 'paint', name: 'SPLAT', type: 'PAINTBALL GUN', model: 'kestrel', slot: 6, ammo: 'none', mag: 20, rate: 0.13, damage: 0, pellets: 1, spread: 0.03, reload: 1.4,
    auto: true, kick: 0.25, sound: 'flare_throw', pitch: 2.0, vol: 0.5, reloadSound: 'reload_mag', fireAnim: 0.14, tracer: [1, 1, 1], maxAmmo: 0,
    proj: { kind: 'paint', r: 0, dmg: 6, speed: 26 },
  },
  mortar: {
    id: 'mortar', name: 'ATLAS', type: 'MORTAR', model: 'breaker', slot: 7, ammo: 'grenades', mag: 3, rate: 1.0, damage: 0, pellets: 1, spread: 0, reload: 2.6,
    auto: true, kick: 2.0, sound: 'flare_throw', pitch: 0.45, reloadSound: 'reload_drum', fireAnim: 0.6, tracer: [1.0, 0.7, 0.4], maxAmmo: 30,
    proj: { kind: 'mortar', r: 3.3, dmg: 140 },
  },
  thumper: {
    id: 'thumper', name: 'THUMPER', type: 'GRENADE LAUNCHER', model: 'breaker', slot: 7, ammo: 'grenades', mag: 6, rate: 0.6, damage: 0, pellets: 1, spread: 0, reload: 2.2,
    auto: true, kick: 1.4, sound: 'flare_throw', pitch: 0.75, reloadSound: 'reload_drum', fireAnim: 0.45, tracer: [1.0, 0.7, 0.4], maxAmmo: 30,
    proj: { kind: 'grenade', r: 2.1, dmg: 80 },
  },
  comet: {
    id: 'comet', name: 'COMET', type: 'ROCKET LAUNCHER', model: 'lance', slot: 7, ammo: 'rockets', mag: 1, rate: 0.9, damage: 0, pellets: 1, spread: 0, reload: 1.5,
    auto: true, kick: 2.6, sound: 'flare_throw', pitch: 0.55, reloadSound: 'reload_cell', fireAnim: 0.6, tracer: [1.0, 0.6, 0.3], maxAmmo: 12,
    proj: { kind: 'rocket', r: 2.9, dmg: 170, speed: 24 },
  },
};
export const GUN_ORDER: GunId[] = [
  'hornet', 'viper', 'wasp', 'kestrel', 'uzi', 'hawk', 'burst', 'osprey', 'crossbow', 'breaker', 'tempest',
  'lance', 'laser', 'flamer', 'paint', 'thumper', 'mortar', 'comet',
];
/** Number key shown for each gun of GUN_ORDER: its group, 1–7. */
export const GUN_KEYS = GUN_ORDER.map((g) => ({ code: `Digit${GUNS[g].slot}`, label: String(GUNS[g].slot) }));
export const GUN_SLOTS = 7;

export interface FoeDef {
  hp: number;
  speed: number;
  radius: number;
  pain: number;
  cooldown: [number, number];
  range: [number, number];
  cy: number;
  half: number;
  fly?: number;
  deadY?: number;
  sight: number;
  alert: string;
  die: string;
  score: number;
}

export const DEBRIS: Record<EnemyKind, string[]> = {
  warden: ['#e4e0d5', '#2b2c32', '#e4e0d5', '#f2c11b'],
  skitter: ['#57623b', '#373e27', '#a3a7ae'],
  kite: ['#ece8df', '#2c2d32', '#ec741c'],
  ox: ['#dca424', '#1b1b1e', '#6e7179', '#dca424'],
  doll: ['#4a4c54', '#e8dccb', '#8f7546'],
  spindle: ['#ddd3c1', '#3d3f46', '#767981'],
  matriarch: ['#eee6da', '#3b3c43', '#c99331', '#eee6da'],
  sentry: ['#d4682a', '#e4e0d5', '#34363c'],
  bulwark: ['#5f6879', '#818b9d', '#3d4350', '#ec741c'],
  mortar: ['#a8946a', '#7b6b4c', '#4a5236'],
  gnat: ['#f2c11b', '#19191d', '#c4c9d1'],
  lancer: ['#4d3c5a', '#e4e0d5', '#6f5c7e', '#ec741c'],
  tick: ['#2b2c32', '#f2c11b', '#19191d', '#ff2e2e'],
  ram: ['#9e3a2c', '#2b2c32', '#e4e0d5', '#f2c11b'],
  auger: ['#3d5154', '#567174', '#b4692e', '#2b2c32'],
  brood: ['#34363c', '#c99331', '#19191d', '#ffb54d'],
};

export const FOES: Record<EnemyKind, FoeDef> = {
  warden: { hp: 60, speed: 2.6, radius: 0.42, pain: 0.55, cooldown: [1.6, 2.8], range: [5, 13], cy: 1.15, half: 0.95, sight: 26, alert: 'warden_alert', die: 'robot_die', score: 100 },
  skitter: { hp: 26, speed: 6.4, radius: 0.4, pain: 0.35, cooldown: [0.9, 1.4], range: [0, 3.4], cy: 0.42, half: 0.4, sight: 20, alert: 'skitter_chitter', die: 'robot_die', score: 60 },
  kite: { hp: 38, speed: 3.6, radius: 0.4, pain: 0.6, cooldown: [1.4, 2.4], range: [6, 15], cy: 0, half: 0.45, fly: 2.3, sight: 28, alert: 'warden_alert', die: 'drone_die', score: 90 },
  doll: { hp: 95, speed: 3.4, radius: 0.38, pain: 0.3, cooldown: [1.3, 2.0], range: [0, 2.3], cy: 1.0, half: 0.88, sight: 24, alert: 'doll_alert', die: 'robot_die', score: 160 },
  spindle: { hp: 150, speed: 1.3, radius: 0.5, pain: 0.2, cooldown: [1.8, 2.9], range: [7, 16], cy: 0, half: 0.8, fly: 1.75, deadY: 0.92, sight: 28, alert: 'spindle_alert', die: 'drone_die', score: 220 },
  ox: { hp: 420, speed: 1.9, radius: 0.85, pain: 0.12, cooldown: [2.4, 3.6], range: [6, 18], cy: 1.5, half: 1.45, sight: 30, alert: 'ox_step', die: 'boom', score: 400 },
  matriarch: { hp: 3200, speed: 0, radius: 1.1, pain: 0, cooldown: [1.6, 2.6], range: [0, 60], cy: 2.8, half: 2.6, sight: 80, alert: 'boss_wail', die: 'boss_die', score: 5000 },
  sentry: { hp: 140, speed: 0, radius: 0.55, pain: 0, cooldown: [2.0, 2.8], range: [0, 15], cy: 0.8, half: 0.6, sight: 24, alert: 'warden_alert', die: 'robot_die', score: 150 },
  bulwark: { hp: 230, speed: 1.7, radius: 0.6, pain: 0.1, cooldown: [2.0, 2.8], range: [3, 9], cy: 1.1, half: 1.0, sight: 24, alert: 'warden_alert', die: 'robot_die', score: 260 },
  mortar: { hp: 120, speed: 1.6, radius: 0.7, pain: 0.25, cooldown: [2.6, 3.4], range: [7, 18], cy: 0.7, half: 0.62, sight: 28, alert: 'ox_step', die: 'boom', score: 200 },
  gnat: { hp: 9, speed: 5.2, radius: 0.24, pain: 0.8, cooldown: [1.2, 2.0], range: [2, 8], cy: 0, half: 0.2, fly: 1.5, deadY: 0.1, sight: 24, alert: 'skitter_chitter', die: 'drone_die', score: 25 },
  lancer: { hp: 75, speed: 2.5, radius: 0.4, pain: 0.45, cooldown: [2.8, 3.8], range: [9, 22], cy: 1.25, half: 1.05, sight: 32, alert: 'warden_alert', die: 'robot_die', score: 180 },
  tick: { hp: 30, speed: 4.4, radius: 0.38, pain: 0.2, cooldown: [0.5, 0.9], range: [0, 2.4], cy: 0.42, half: 0.4, sight: 22, alert: 'skitter_chitter', die: 'drone_die', score: 70 },
  ram: { hp: 170, speed: 2.6, radius: 0.6, pain: 0.12, cooldown: [2.0, 3.0], range: [3, 15], cy: 0.85, half: 0.85, sight: 28, alert: 'ram_rev', die: 'robot_die', score: 240 },
  auger: { hp: 120, speed: 2.2, radius: 0.5, pain: 0.3, cooldown: [1.2, 2.0], range: [0, 15], cy: 0.6, half: 0.6, sight: 26, alert: 'auger_dig', die: 'robot_die', score: 220 },
  brood: { hp: 360, speed: 1.4, radius: 0.9, pain: 0.08, cooldown: [3.2, 4.2], range: [6, 16], cy: 0.9, half: 0.9, sight: 26, alert: 'warden_alert', die: 'boom', score: 380 },
};

export interface ImplantDef {
  id: string;
  name: string;
  text: string;
}

export const IMPLANTS: ImplantDef[] = [
  { id: 'reflex', name: 'REFLEX BOOSTER', text: 'Roll recharges 35% faster.' },
  { id: 'frame', name: 'TITANIUM FRAME', text: '+25 maximum health, and heals 25.' },
  { id: 'weave', name: 'WEAVE PLATING', text: 'Armor soaks 80% of damage instead of 60%. +30 armor.' },
  { id: 'target', name: 'TARGETING SUITE', text: 'All guns deal 18% more damage.' },
  { id: 'cycler', name: 'RAPID CYCLER', text: 'Guns fire 15% faster and reload 20% faster. ARC and FLARE recharge 15% faster.' },
  { id: 'mags', name: 'EXTENDED MAGS', text: 'Magazines hold 40% more.' },
  { id: 'nanite', name: 'NANITE MESH', text: 'Slowly repairs you back up to half health.' },
  { id: 'leech', name: 'LEECH ROUTINE', text: 'Every kill restores 4 health.' },
  { id: 'servo', name: 'KINETIC SERVOS', text: 'Move 12% faster. Rolls go farther.' },
  { id: 'scav', name: 'SCAVENGER', text: 'Ammo and health pickups give 50% more.' },
];

/** Black-market prices in credits (¤). Guns sell back for half. */
export const GUN_PRICE: Record<GunId, number> = {
  hornet: 0, viper: 80, wasp: 100, kestrel: 120, uzi: 130, hawk: 200, burst: 220, osprey: 260, crossbow: 180, breaker: 180,
  tempest: 380, lance: 320, laser: 280, flamer: 240, paint: 60, thumper: 300, mortar: 360, comet: 420,
};
/** One ammo pack on the black market: how many rounds and what it costs. */
export const AMMO_PACK: Record<Exclude<AmmoKind, 'none'>, { n: number; price: number; name: string }> = {
  bullets: { n: 60, price: 20, name: 'BULLETS' },
  shells: { n: 12, price: 25, name: 'SHELLS' },
  cells: { n: 8, price: 35, name: 'CELLS' },
  grenades: { n: 6, price: 40, name: 'GRENADES' },
  rockets: { n: 3, price: 45, name: 'ROCKETS' },
  bolts: { n: 10, price: 25, name: 'BOLTS' },
  fuel: { n: 100, price: 25, name: 'FUEL' },
};

// ---- Which guns work best on which monsters ------------------------------

export type FoeClass = 'swarm' | 'flyer' | 'soldier' | 'armored' | 'boss';
export const FOE_CLASS: Record<EnemyKind, FoeClass> = {
  skitter: 'swarm', tick: 'swarm', gnat: 'flyer', kite: 'flyer',
  warden: 'soldier', doll: 'soldier', lancer: 'soldier', auger: 'soldier',
  sentry: 'armored', bulwark: 'armored', ox: 'armored', ram: 'armored', spindle: 'armored', mortar: 'armored',
  matriarch: 'boss', brood: 'boss',
};
export const FOE_CLASS_NAME: Record<FoeClass, string> = { swarm: 'SWARMERS', flyer: 'FLYERS', soldier: 'SOLDIERS', armored: 'ARMORED', boss: 'BOSSES' };
/** Damage ×1.5 against these. */
export const STRONG_VS: Record<GunId, FoeClass[]> = {
  hornet: ['soldier'], viper: ['soldier', 'armored'], wasp: ['swarm'], kestrel: ['soldier', 'swarm'], uzi: ['swarm'],
  hawk: ['soldier', 'flyer'], burst: ['flyer', 'soldier'], osprey: ['armored', 'flyer'], crossbow: ['flyer', 'boss'],
  breaker: ['swarm', 'soldier'], tempest: ['swarm', 'flyer'], lance: ['armored', 'boss'], laser: ['flyer', 'armored'],
  flamer: ['swarm', 'soldier'], paint: ['flyer'], thumper: ['swarm', 'armored'], mortar: ['armored', 'swarm'], comet: ['boss', 'armored'],
};
/** Damage ×0.65 against these. */
export const WEAK_VS: Partial<Record<GunId, FoeClass[]>> = {
  hornet: ['armored'], wasp: ['armored'], kestrel: ['armored'], uzi: ['armored'], tempest: ['armored'], flamer: ['armored', 'flyer'],
  paint: ['armored', 'boss'], breaker: ['flyer'], mortar: ['flyer'], thumper: ['flyer'], osprey: ['swarm'],
};
/** Damage multiplier of a gun against a monster: 1.5 strong, 0.65 weak, 1 otherwise. */
export function gunVs(g: GunId, kind: EnemyKind): number {
  const c = FOE_CLASS[kind];
  if (STRONG_VS[g].includes(c)) return 1.5;
  if (WEAK_VS[g]?.includes(c)) return 0.65;
  return 1;
}

// ---- Weapon upgrades ----------------------------------------------------

/** Each level: +20% damage, +20% magazine, 10% faster reload. */
export const MAX_UPGRADE = 3;
export const UPGRADE_NAME = ['', 'MK II', 'MK III', 'MK IV'];
export function upgradePrice(g: GunId, lvl: number): number {
  const base = Math.max(80, GUN_PRICE[g]);
  return Math.round((base * [0.5, 0.8, 1.2][lvl]) / 5) * 5;
}

// ---- Skins ----------------------------------------------------------------

export interface SkinDef {
  id: string;
  name: string;
  price: number;
  /** colour (linear-ish 0–1) */
  col: [number, number, number];
  /** player skins: hair colour */
  hair?: [number, number, number];
  /** gun skins: shiny metal finish */
  metal?: boolean;
  /** gun skins: colours cycle */
  rainbow?: boolean;
}
export const GUN_SKINS: SkinDef[] = [
  { id: 'none', name: 'FACTORY', price: 0, col: [0, 0, 0] },
  { id: 'pink', name: 'BUBBLEGUM', price: 100, col: [1.0, 0.42, 0.72] },
  { id: 'toxic', name: 'TOXIC', price: 120, col: [0.45, 1.0, 0.12] },
  { id: 'ice', name: 'ICE', price: 140, col: [0.55, 0.88, 1.0], metal: true },
  { id: 'dragon', name: 'DRAGON RED', price: 160, col: [0.95, 0.1, 0.06] },
  { id: 'chrome', name: 'CHROME', price: 220, col: [0.85, 0.88, 0.92], metal: true },
  { id: 'gold', name: 'SOLID GOLD', price: 320, col: [1.0, 0.74, 0.22], metal: true },
  { id: 'rainbow', name: 'RAINBOW', price: 450, col: [1, 1, 1], rainbow: true },
];
export const BODY_SKINS: SkinDef[] = [
  { id: 'none', name: 'STANDARD ISSUE', price: 0, col: [0, 0, 0] },
  { id: 'jungle', name: 'JUNGLE CAMO', price: 150, col: [0.22, 0.42, 0.12] },
  { id: 'crimson', name: 'CRIMSON', price: 180, col: [0.62, 0.05, 0.08], hair: [0.95, 0.25, 0.2] },
  { id: 'arctic', name: 'ARCTIC', price: 200, col: [0.78, 0.86, 0.95], hair: [0.6, 0.85, 1.0] },
  { id: 'royal', name: 'ROYAL', price: 240, col: [0.36, 0.1, 0.62], hair: [1.0, 0.82, 0.3] },
  { id: 'neon', name: 'NEON RUNNER', price: 260, col: [0.0, 0.62, 0.56], hair: [1.0, 0.42, 0.82] },
  { id: 'shadow', name: 'SHADOW', price: 300, col: [0.05, 0.05, 0.08], hair: [0.12, 0.12, 0.15] },
];

// ---- Optional bosses ------------------------------------------------------

/** A lair boss: a side room off the main path guarded by one huge, named monster. Never needed to finish a floor. */
export interface LairBoss {
  kind: EnemyKind;
  title: string;
  /** health multiplier over the normal monster */
  hp: number;
  scale: number;
  /** colour it is painted (multiplies its own colours) */
  tint: [number, number, number];
  minDepth: number;
}
export const LAIR_BOSSES: LairBoss[] = [
  { kind: 'ox', title: 'IRON TITAN', hp: 6, scale: 1.5, tint: [1.25, 0.62, 0.25], minDepth: 1 },
  { kind: 'bulwark', title: 'WARLORD VEX', hp: 7, scale: 1.6, tint: [1.3, 0.3, 0.28], minDepth: 1 },
  { kind: 'kite', title: 'SKY TYRANT', hp: 16, scale: 2.0, tint: [0.55, 0.8, 1.4], minDepth: 1 },
  { kind: 'doll', title: 'THE PUPPETEER', hp: 11, scale: 1.8, tint: [1.35, 0.6, 1.1], minDepth: 2 },
  { kind: 'ram', title: 'GOLIATH', hp: 8, scale: 1.55, tint: [0.75, 1.3, 0.35], minDepth: 2 },
  { kind: 'spindle', title: 'THE HIVEMIND', hp: 7, scale: 1.6, tint: [1.2, 0.45, 1.3], minDepth: 2 },
  { kind: 'auger', title: 'THE DRILL KING', hp: 9, scale: 1.7, tint: [1.35, 1.1, 0.35], minDepth: 3 },
  { kind: 'brood', title: 'QUEEN OF THE NEST', hp: 5, scale: 1.4, tint: [0.65, 1.35, 0.7], minDepth: 3 },
];

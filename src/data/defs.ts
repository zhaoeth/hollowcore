import type { EnemyKind } from '../world/types';

export type GunId = 'hornet' | 'viper' | 'wasp' | 'kestrel' | 'hawk' | 'osprey' | 'breaker' | 'tempest' | 'lance' | 'thumper' | 'comet';
/** The four guns that have their own 3D model; every other gun borrows one of them. */
export type GunModel = 'hornet' | 'kestrel' | 'breaker' | 'lance';
export const GUN_MODELS: GunModel[] = ['hornet', 'kestrel', 'breaker', 'lance'];
export type AmmoKind = 'bullets' | 'shells' | 'cells' | 'grenades' | 'rockets' | 'none';

export interface ProjDef {
  kind: 'grenade' | 'rocket';
  /** blast radius */
  r: number;
  /** blast damage */
  dmg: number;
  /** rockets only: flight speed */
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
}

export const GUNS: Record<GunId, GunDef> = {
  hornet: {
    id: 'hornet', name: 'HORNET', type: 'PISTOL', model: 'hornet', ammo: 'none', mag: 12, rate: 0.26, damage: 16, pellets: 1, spread: 0.008, reload: 1.05,
    auto: true, kick: 0.6, sound: 'hornet', reloadSound: 'reload_mag', fireAnim: 0.3, tracer: [1.0, 0.78, 0.5], maxAmmo: 0,
  },
  viper: {
    id: 'viper', name: 'VIPER', type: 'MAGNUM HANDGUN', model: 'hornet', ammo: 'none', mag: 6, rate: 0.45, damage: 44, pellets: 1, spread: 0.004, reload: 1.6,
    auto: true, kick: 1.3, sound: 'hornet', pitch: 0.7, vol: 1, reloadSound: 'reload_mag', fireAnim: 0.4, tracer: [1.0, 0.88, 0.6], maxAmmo: 0,
  },
  wasp: {
    id: 'wasp', name: 'WASP', type: 'MACHINE PISTOL', model: 'hornet', ammo: 'bullets', mag: 24, rate: 0.058, damage: 7, pellets: 1, spread: 0.075, reload: 1.1,
    auto: true, kick: 0.3, sound: 'hornet', pitch: 1.35, vol: 0.7, reloadSound: 'reload_mag', fireAnim: 0.14, tracer: [1.0, 0.75, 0.45], maxAmmo: 320,
  },
  kestrel: {
    id: 'kestrel', name: 'KESTREL', type: 'SMG', model: 'kestrel', ammo: 'bullets', mag: 40, rate: 0.078, damage: 9, pellets: 1, spread: 0.03, reload: 1.45,
    auto: true, kick: 0.35, sound: 'kestrel', reloadSound: 'reload_big', fireAnim: 0.16, tracer: [1.0, 0.8, 0.52], maxAmmo: 320,
  },
  hawk: {
    id: 'hawk', name: 'HAWK', type: 'ASSAULT RIFLE', model: 'kestrel', ammo: 'bullets', mag: 30, rate: 0.11, damage: 16, pellets: 1, spread: 0.016, reload: 1.6,
    auto: true, kick: 0.6, sound: 'kestrel', pitch: 0.78, reloadSound: 'reload_big', fireAnim: 0.2, tracer: [1.0, 0.86, 0.55], maxAmmo: 320,
  },
  osprey: {
    id: 'osprey', name: 'OSPREY', type: 'SNIPER RIFLE', model: 'lance', ammo: 'bullets', mag: 5, rate: 1.1, damage: 110, pellets: 1, spread: 0, reload: 2.0, pierce: true,
    auto: true, kick: 2.2, sound: 'breaker', pitch: 1.25, reloadSound: 'reload_big', fireAnim: 0.55, tracer: [1.0, 0.95, 0.75], maxAmmo: 320,
  },
  breaker: {
    id: 'breaker', name: 'BREAKER', type: 'SHOTGUN', model: 'breaker', ammo: 'shells', mag: 6, rate: 0.82, damage: 10, pellets: 10, spread: 0.11, reload: 1.9,
    auto: true, kick: 1.6, sound: 'breaker', reloadSound: 'reload_drum', fireAnim: 0.5, tracer: [1.0, 0.72, 0.45], maxAmmo: 60,
  },
  tempest: {
    id: 'tempest', name: 'TEMPEST', type: 'MINIGUN', model: 'kestrel', ammo: 'bullets', mag: 150, rate: 0.038, damage: 6.5, pellets: 1, spread: 0.065, reload: 2.8, spin: 0.45,
    auto: true, kick: 0.25, sound: 'kestrel', pitch: 1.2, vol: 0.6, reloadSound: 'reload_drum', fireAnim: 0.1, tracer: [1.0, 0.7, 0.4], maxAmmo: 320,
  },
  lance: {
    id: 'lance', name: 'LANCE', type: 'RAIL RIFLE', model: 'lance', ammo: 'cells', mag: 4, rate: 1.05, damage: 150, pellets: 1, spread: 0, reload: 1.7, pierce: true,
    auto: true, kick: 2.0, sound: 'lance', reloadSound: 'reload_cell', fireAnim: 0.6, tracer: [0.6, 1.0, 0.98], maxAmmo: 40,
  },
  thumper: {
    id: 'thumper', name: 'THUMPER', type: 'GRENADE LAUNCHER', model: 'breaker', ammo: 'grenades', mag: 6, rate: 0.6, damage: 0, pellets: 1, spread: 0, reload: 2.2,
    auto: true, kick: 1.4, sound: 'flare_throw', pitch: 0.75, reloadSound: 'reload_drum', fireAnim: 0.45, tracer: [1.0, 0.7, 0.4], maxAmmo: 30,
    proj: { kind: 'grenade', r: 2.1, dmg: 80 },
  },
  comet: {
    id: 'comet', name: 'COMET', type: 'ROCKET LAUNCHER', model: 'lance', ammo: 'rockets', mag: 1, rate: 0.9, damage: 0, pellets: 1, spread: 0, reload: 1.5,
    auto: true, kick: 2.6, sound: 'flare_throw', pitch: 0.55, reloadSound: 'reload_cell', fireAnim: 0.6, tracer: [1.0, 0.6, 0.3], maxAmmo: 12,
    proj: { kind: 'rocket', r: 2.9, dmg: 170, speed: 24 },
  },
};
export const GUN_ORDER: GunId[] = ['hornet', 'viper', 'wasp', 'kestrel', 'hawk', 'osprey', 'breaker', 'tempest', 'lance', 'thumper', 'comet'];
/** Number-row key for each slot of GUN_ORDER: 1–9, 0, then minus. */
export const GUN_KEYS = GUN_ORDER.map((_, i) => (i < 9 ? { code: `Digit${i + 1}`, label: String(i + 1) } : i === 9 ? { code: 'Digit0', label: '0' } : { code: 'Minus', label: '-' }));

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

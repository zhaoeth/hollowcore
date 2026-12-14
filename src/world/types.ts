export const CELL = 3;
export const CORRIDOR_H = 3.2;
export const DOOR_H = 3.2;

export const enum C {
  Solid = 0,
  Open = 1,
  Block = 2,
  Door = 3,
}

export type RoomKind = 'start' | 'combat' | 'hall' | 'loot' | 'exit' | 'boss' | 'corridor';

/**
 * What a fighting room asks of the player, beyond clearing it:
 * holdout: stand by the uplink until it finishes, while they keep coming;
 * generator: the same, and it powers the lift;
 * vault: an optional, harder fight off the main path with an implant inside;
 * gauntlet: a long room lined with sentry guns;
 * courier: one of them carries the lift keycard, and runs.
 */
export type RoomRole = 'holdout' | 'generator' | 'vault' | 'gauntlet' | 'courier' | 'lair';

/** What unlocks the lift on a floor, besides clearing the room it is in. */
export type FloorObjective = 'lift' | 'generators' | 'keycard' | 'boss';

export type EnemyKind = 'warden' | 'skitter' | 'kite' | 'ox' | 'doll' | 'spindle' | 'matriarch' | 'sentry' | 'bulwark' | 'mortar' | 'gnat' | 'lancer' | 'tick' | 'ram' | 'auger' | 'brood';

export interface Spawn {
  kind: EnemyKind;
  x: number;
  z: number;
  elite?: boolean;
  /** carries the lift keycard, and runs rather than fights */
  courier?: boolean;
  /** a lair boss: index into LAIR_BOSSES */
  lord?: number;
}

export interface Room {
  id: number;
  kind: RoomKind;
  x: number;
  z: number;
  w: number;
  h: number;
  ceil: number;
  style: number;
  doors: number[];
  waves: Spawn[][];
  state: 'idle' | 'locked' | 'clear';
  seen: boolean;
  cells: number[];
  cx: number;
  cz: number;
  role?: RoomRole;
  /** where the uplink or generator stands, for the rooms that have one */
  hold?: { x: number; z: number };
}

/** A lane a train runs down: `fixed` is the lane's centre across it, `a0`..`a1` its ends along it. */
export interface Track {
  room: number;
  axis: 'x' | 'z';
  fixed: number;
  a0: number;
  a1: number;
}

/** A floor vent that erupts on a cycle while its room is fought in. */
export interface Vent {
  room: number;
  x: number;
  z: number;
  phase: number;
}

export interface Door {
  id: number;
  cx: number;
  cz: number;
  axis: 'x' | 'z';
  rooms: number[];
  open: number;
  locked: boolean;
  idle: number;
}

export interface Light {
  x: number;
  y: number;
  z: number;
  r: number;
  g: number;
  b: number;
  radius: number;
  flicker?: number;
  pool?: boolean;
}

export type PickupKind = 'health' | 'healthBig' | 'armor' | 'armorBig' | 'ammoBullets' | 'ammoShells' | 'ammoCells' | 'ammoGrenades' | 'ammoRockets' | 'ammoBolts' | 'ammoFuel' | 'wUzi' | 'wBurst' | 'wCrossbow' | 'wLaser' | 'wFlamer' | 'wPaint' | 'wMortar' | 'wKestrel' | 'wBreaker' | 'wLance' | 'wViper' | 'wWasp' | 'wHawk' | 'wOsprey' | 'wTempest' | 'wThumper' | 'wComet' | 'pRapid' | 'pSpread' | 'pVolt' | 'pBlaze' | 'keycard' | 'cache';

export interface PickupSpot {
  kind: PickupKind;
  x: number;
  z: number;
}

export interface PropSpot {
  key: string;
  x: number;
  z: number;
  solid: number;
  h: number;
  hang?: number;
  box?: [number, number, number];
  rot?: number;
  v?: number;
  wall?: boolean;
  /** cannot be broken: an uplink, a generator */
  fixed?: boolean;
}

export interface Decal {
  key: string;
  x: number;
  y: number;
  z: number;
  nx: number;
  nz: number;
  w: number;
  h: number;
  glow: number;
}

export interface Fixture {
  x: number;
  y: number;
  z: number;
  axis: 'x' | 'z';
  len: number;
  r: number;
  g: number;
  b: number;
}

export interface FloorPlan {
  seed: number;
  depth: number;
  w: number;
  h: number;
  cell: Uint8Array;
  region: Int16Array;
  ceil: Float32Array;
  blockH: Float32Array;
  floorTex: Uint8Array;
  water: Uint8Array;
  rooms: Room[];
  doors: Door[];
  lights: Light[];
  fixtures: Fixture[];
  decals: Decal[];
  props: PropSpot[];
  pickups: PickupSpot[];
  /** black-market kiosk near the arrival lift: position and facing */
  market?: { x: number; z: number; yaw: number };
  start: { x: number; z: number; yaw: number };
  exit: { x: number; z: number; room: number };
  boss: boolean;
  objective: FloorObjective;
  tracks: Track[];
  vents: Vent[];
}

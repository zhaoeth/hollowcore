import { clamp } from '../core/math';
import { GUN_ORDER, GUNS, type AmmoKind, type GunId } from '../data/defs';
import type { Level } from '../world/level';

export const EYE = 1.62;
export const RADIUS = 0.32;
export const ROLL = 0.36;

export interface MoveInput {
  mx: number;
  my: number;
  dyaw: number;
  dpitch: number;
  dash: boolean;
}

export type GunState = 'ready' | 'reload' | 'lower' | 'raise';

const tmp = { x: 0, z: 0 };

export class Player {
  x = 0;
  z = 0;
  yaw = 0;
  pitch = 0;
  vx = 0;
  vz = 0;
  hp = 100;
  maxHp = 100;
  armor = 0;
  dashT = 0;
  dashCd = 0;
  dashX = 0;
  dashZ = 0;
  ghostT = 0;
  rolled = false;
  get rollU() {
    return this.dashT > 0 ? Math.min(1, 1 - this.dashT / ROLL) : -1;
  }
  hurtT = 0;
  hurtDir = 0;
  lastHurt = 0;
  bobPhase = 0;
  bobAmt = 0;
  stepDist = 0;
  roll = 0;
  alive = true;

  guns = new Set<GunId>(['hornet']);
  gun: GunId = 'hornet';
  lastGun: GunId = 'hornet';
  mag = Object.fromEntries(GUN_ORDER.map((g) => [g, g === 'hornet' ? 12 : 0])) as Record<GunId, number>;
  ammo: Record<AmmoKind, number> = { none: 0, bullets: 0, shells: 0, cells: 0, grenades: 0, rockets: 0, bolts: 0, fuel: 0 };
  /** minigun barrel spin, 0..1 */
  spin = 0;
  /** black-market money (¤) */
  credits = 0;
  /** upgrade level of each gun, 0–3 (bought at the black market) */
  gunLvl = Object.fromEntries(GUN_ORDER.map((g) => [g, 0])) as Record<GunId, number>;
  /** burst rifle: shots still to fire in this burst, and time to the next */
  burstLeft = 0;
  burstT = 0;
  gunState: GunState = 'ready';
  gunT = 0;
  fireCd = 0;
  switchTo: GunId | null = null;
  fireT = 99;
  fireDur = 0.3;
  kick = 0;
  punchP = 0;
  punchY = 0;
  punchR = 0;
  hurtK = 1;
  swayX = 0;
  swayY = 0;
  muzzle = 0;
  aimOff = 0;
  aimHold = 0;
  triggerHeld = false;
  dryClick = false;

  implants: Record<string, number> = {};

  imp(id: string) {
    return this.implants[id] ?? 0;
  }

  shownYaw() {
    return this.yaw + this.aimOff * Math.min(1, this.aimHold / 0.12);
  }

  get speed() {
    return 6.2 * (1 + 0.12 * this.imp('servo'));
  }

  magSize(g: GunId) {
    return Math.round(GUNS[g].mag * (1 + 0.4 * this.imp('mags')) * (1 + 0.2 * this.gunLvl[g]));
  }

  reloadTime(g: GunId) {
    return GUNS[g].reload * Math.pow(0.8, this.imp('cycler')) * Math.pow(0.9, this.gunLvl[g]);
  }

  /** damage multiplier from upgrades */
  dmgMul(g: GunId) {
    return 1 + 0.2 * this.gunLvl[g];
  }

  fireRate(g: GunId) {
    return GUNS[g].rate * Math.pow(0.87, this.imp('cycler'));
  }

  reserve(g: GunId) {
    const k = GUNS[g].ammo;
    return k === 'none' ? Infinity : this.ammo[k];
  }

  hasAmmo(g: GunId) {
    return this.mag[g] > 0 || this.reserve(g) > 0;
  }

  move(level: Level, inp: MoveInput, dt: number, sfx: (name: string, vol?: number) => void, water: (x: number, z: number) => boolean, flat = false) {
    if (!flat) {
      this.yaw -= inp.dyaw;
      this.pitch = clamp(this.pitch - inp.dpitch, -0.95, 0.95);
      this.swayX = clamp(this.swayX * Math.pow(0.0005, dt) + inp.dyaw * 0.6, -0.06, 0.06);
      this.swayY = clamp(this.swayY * Math.pow(0.0005, dt) - inp.dpitch * 0.6, -0.05, 0.05);
    }
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    const rx = flat ? 1 : Math.cos(this.yaw);
    const rz = flat ? 0 : -Math.sin(this.yaw);
    let wx = flat ? inp.mx : fx * inp.my + rx * inp.mx;
    let wz = flat ? -inp.my : fz * inp.my + rz * inp.mx;
    const wl = Math.hypot(wx, wz);
    if (wl > 1) {
      wx /= wl;
      wz /= wl;
    }
    this.dashCd -= dt;
    this.ghostT -= dt;
    if (inp.dash && this.dashCd <= 0 && this.alive) {
      const l = Math.hypot(wx, wz);
      this.dashX = l > 0.2 ? wx / l : fx;
      this.dashZ = l > 0.2 ? wz / l : fz;
      this.dashT = ROLL;
      this.dashCd = 0.8 * Math.pow(0.65, this.imp('reflex'));
      this.ghostT = 0.3;
      this.rolled = true;
      sfx('roll', 0.9);
    }
    const speed = this.speed;
    if (this.dashT > 0) {
      this.dashT -= dt;
      const u = 1 - Math.max(0, this.dashT) / ROLL;
      const ds = (14.5 - 9 * u) * (1 + 0.15 * this.imp('servo'));
      this.vx = this.dashX * ds;
      this.vz = this.dashZ * ds;
    } else {
      const k = 1 - Math.exp(-12 * dt);
      this.vx += (wx * speed - this.vx) * k;
      this.vz += (wz * speed - this.vz) * k;
    }
    level.move(this.x, this.z, this.vx * dt, this.vz * dt, RADIUS, tmp, true);
    const moved = Math.hypot(tmp.x - this.x, tmp.z - this.z);
    if (dt > 0) {
      const ax = (tmp.x - this.x) / dt;
      const az = (tmp.z - this.z) / dt;
      if (this.dashT <= 0) {
        this.vx = ax;
        this.vz = az;
      }
    }
    this.x = tmp.x;
    this.z = tmp.z;
    const hs = moved / Math.max(dt, 1e-4);
    this.bobAmt += (Math.min(1, hs / speed) - this.bobAmt) * Math.min(1, dt * 8);
    this.bobPhase += hs * dt * 1.35;
    this.stepDist += moved;
    if (this.stepDist > 2.3 && this.dashT <= 0) {
      this.stepDist = 0;
      sfx(water(this.x, this.z) ? 'splash' : 'step', 0.55);
    }
    const side = (this.vx * rx + this.vz * rz) / speed;
    this.roll += (-side * 0.018 - this.roll) * Math.min(1, dt * 6);
  }

  heal(n: number) {
    const before = this.hp;
    this.hp = Math.min(this.maxHp, this.hp + n);
    return this.hp - before;
  }

  hurt(dmg: number) {
    if (!this.alive) return 0;
    const soak = this.imp('weave') ? 0.8 : 0.6;
    const toArmor = Math.min(this.armor, dmg * soak);
    this.armor -= toArmor;
    const toHp = dmg - toArmor;
    this.hp -= toHp;
    this.hurtT = 1;
    if (this.hp <= 0) {
      this.hp = 0;
      this.alive = false;
    }
    return toHp;
  }

  punch(rel: number, k: number) {
    this.punchP = clamp(this.punchP + Math.cos(rel) * 0.016 * k, -0.04, 0.04);
    this.punchY = clamp(this.punchY - Math.sin(rel) * 0.011 * k, -0.04, 0.04);
    this.punchR = clamp(this.punchR - Math.sin(rel) * 0.02 * k, -0.05, 0.05);
  }

  selectGun(g: GunId) {
    if (!this.guns.has(g) || (g === this.gun && !this.switchTo) || this.switchTo === g) return;
    this.switchTo = g;
    this.burstLeft = 0;
    if (this.gunState !== 'lower') {
      this.gunState = 'lower';
      this.gunT = 0;
    }
  }

  /** Number key n: the first gun owned in group n, or the next one if a gun from that group is already out. */
  selectSlot(n: number) {
    const owned = GUN_ORDER.filter((g) => this.guns.has(g) && GUNS[g].slot === n);
    if (!owned.length) return;
    const cur = owned.indexOf(this.switchTo ?? this.gun);
    this.selectGun(owned[(cur + 1) % owned.length]);
  }

  cycleGun(dir: number) {
    const owned = GUN_ORDER.filter((g) => this.guns.has(g));
    if (owned.length < 2) return;
    const cur = owned.indexOf(this.switchTo ?? this.gun);
    this.selectGun(owned[(cur + dir + owned.length) % owned.length]);
  }

  bestWithAmmo(): GunId {
    const pref: GunId[] = ['lance', 'osprey', 'tempest', 'breaker', 'crossbow', 'hawk', 'flamer', 'uzi', 'kestrel', 'wasp', 'laser', 'viper', 'hornet'];
    for (const g of pref) if (this.guns.has(g) && this.hasAmmo(g) && g !== this.gun) return g;
    return 'hornet';
  }

  startReload(sfx: (name: string, vol?: number) => void) {
    const g = this.gun;
    if (this.gunState !== 'ready' || this.mag[g] >= this.magSize(g) || this.reserve(g) <= 0) return false;
    this.gunState = 'reload';
    this.gunT = 0;
    sfx(GUNS[g].reloadSound, 0.85);
    return true;
  }

  updateGun(dt: number, sfx: (name: string, vol?: number) => void): boolean {
    this.fireCd -= dt;
    this.fireT += dt;
    this.gunT += dt;
    this.kick = Math.max(0, this.kick - dt * 6);
    this.muzzle = Math.max(0, this.muzzle - dt * 18);
    this.aimHold = Math.max(0, this.aimHold - dt);
    const pd = Math.pow(0.0005, dt);
    this.punchP *= pd;
    this.punchY *= pd;
    this.punchR *= pd;
    const g = this.gun;
    switch (this.gunState) {
      case 'lower':
        if (this.gunT >= 0.16) {
          if (this.switchTo) {
            this.lastGun = this.gun;
            this.gun = this.switchTo;
            this.switchTo = null;
            sfx('swap', 0.7);
          }
          this.gunState = 'raise';
          this.gunT = 0;
          this.fireT = 99;
        }
        return false;
      case 'raise':
        if (this.gunT >= 0.22) {
          this.gunState = 'ready';
          this.gunT = 0;
          if (this.mag[this.gun] <= 0 && this.reserve(this.gun) > 0) this.startReload(sfx);
        }
        return false;
      case 'reload': {
        const rt = this.reloadTime(g);
        if (this.gunT >= rt) {
          const want = this.magSize(g) - this.mag[g];
          const k = GUNS[g].ammo;
          const take = k === 'none' ? want : Math.min(want, this.ammo[k]);
          this.mag[g] += take;
          if (k !== 'none') this.ammo[k] -= take;
          this.gunState = 'ready';
          this.gunT = 0;
          this.fireT = 99;
        }
        return false;
      }
      case 'ready':
        return this.fireCd <= 0;
    }
  }

  viewPose(): { set: 'fire' | 'reload' | 'idle'; t: number; dip: number } {
    const g = this.gun;
    const rest = (): { set: 'idle'; t: number } => ({ set: 'idle', t: 0 });
    if (this.gunState === 'reload') {
      const rt = this.reloadTime(g);
      const p = this.gunT / rt;
      const edge = 0.1 / rt;
      if (p < edge) return { set: 'idle', t: 0, dip: (p / edge) * 0.6 };
      if (p > 1 - edge) return { set: 'idle', t: 0, dip: ((1 - p) / edge) * 0.6 };
      return { set: 'reload', t: clamp((p - edge) / (1 - edge * 2), 0, 0.999), dip: 0 };
    }
    if (this.gunState === 'lower') return { set: 'idle', t: 0, dip: Math.min(1, this.gunT / 0.16) };
    if (this.gunState === 'raise') {
      const k = 1 - Math.min(1, this.gunT / 0.22);
      return { set: 'idle', t: 0, dip: k * k };
    }
    if (this.fireT < this.fireDur) return { set: 'fire', t: this.fireT / this.fireDur, dip: 0 };
    return { ...rest(), dip: 0 };
  }
}

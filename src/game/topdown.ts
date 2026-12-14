import * as THREE from 'three';
import { type Actor, reach, setWorldQuat } from '../render/cast';
import type { FrameView, Renderer } from '../render/renderer';
import type { Anim, Frame } from '../render/sprites';
import { GUN_MODELS, GUN_ORDER, GUNS, type GunId, type GunModel } from '../data/defs';
import { GUN_LOOKS } from '../render/gunkit';
import { skins } from './skins';

const GUN_BONES: string[] = [...new Set<string>([...GUN_MODELS, ...GUN_ORDER])];
/** Muzzle point of a gun in hand space: its own model's, or the original model's it is held like. */
const muzzleOf = (g: GunId) => GUN_LOOKS[g]?.muzzle ?? HOLD[GUNS[g].model].m;
import { type Foe, STRIDE, tierOf } from './foes';
import type { Game } from './game';
import { poseExtra } from './pose_extra';
import { poseMore } from './pose_more';
import { WRECK_HOLD, Wreck, partCentre } from './wreck';

export const TD_WALL_H = 3.0;
export const TD_GUN_Y = 1.15;
export const TD_COVER = 1.9;
export const TD_REACH = 0.62;
export const TD_SHOT_K = 0.72;

const HOLD: Record<GunModel, { r: V3; s: V3; m: V3; port: number; twist: number; pr: V3; pl: V3 }> = {
  hornet: { r: [-0.04, 1.19, 0.36], s: [0.06, -0.035, -0.005], m: [0, 0.0757, 0.2718], port: 0.157, twist: -0.12, pr: [-0.5, -0.85, 0], pl: [0.5, -0.85, 0] },
  kestrel: { r: [-0.09, 1.1, 0.12], s: [0.0438, -0.0535, 0.1645], m: [0, 0.0925, 0.5687], port: 0.369, twist: -0.55, pr: [-0.6, -0.6, -0.5], pl: [0.6, -0.8, 0] },
  breaker: { r: [-0.1, 1.06, 0.08], s: [0.0816, 0.056, 0.266], m: [0, 0.1, 0.56], port: 0.426, twist: -0.55, pr: [-0.6, -0.6, -0.5], pl: [0.7, -0.7, 0] },
  lance: { r: [-0.1, 1.14, 0.12], s: [0, 0.0064, 0.1812], m: [0, 0.0864, 0.6772], port: 0.4, twist: -0.5, pr: [-0.6, -0.6, -0.5], pl: [0.6, -0.8, 0] },
};

const openFloor = () => true;
const _pc = new THREE.Vector3();
const _p = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _qp = new THREE.Quaternion();
const _qg = new THREE.Quaternion();
const _q = new THREE.Vector3();
const _m = new THREE.Vector3();
const _qi = new THREE.Quaternion();
const _qr = new THREE.Quaternion();
const RUN_STRIDE = 2.8;
const WALK_STRIDE = 1.3;
const _qf = new THREE.Quaternion();
const _feet: V3[] = [
  [0, 0, 0],
  [0, 0, 0],
];
const _tilt = [0, 0];

function at(a: Actor, x: number, y: number, z: number) {
  return new THREE.Vector3(x, y, z).applyMatrix4(a.group.matrixWorld);
}

function pole(a: Actor, x: number, y: number, z: number) {
  return _pole.set(x, y, z).applyQuaternion(a.group.quaternion).normalize();
}

function stance(a: Actor, sink: number, l: [number, number, number], r: [number, number, number], turnL = 0, turnR = 0) {
  a.bone.hips.position.y -= sink;
  a.group.updateMatrixWorld(true);
  const q = a.group.quaternion;
  for (const [sd, f, turn] of [['L', l, turnL], ['R', r, turnR]] as const) {
    reach(a, 'thigh_' + sd, 'shin_' + sd, 'foot_' + sd, at(a, f[0], f[1], f[2]), pole(a, sd === 'L' ? 0.25 : -0.25, 0, 1));
    setWorldQuat(a.bone['foot_' + sd], new THREE.Quaternion().setFromAxisAngle(_p.set(0, 1, 0), turn).premultiply(q));
  }
}

const SW_T = [0, 0.22, 0.45, 0.7, 0.88, 1];
const SW_Z = [-0.5, -0.62, -0.34, 0.38, 0.56, 0.5];
const SW_Y = [0.09, 0.3, 0.38, 0.12, 0.06, 0];

function spline(P: number[], t: number, m0: number, m1: number) {
  let i = 0;
  while (i < SW_T.length - 2 && t > SW_T[i + 1]) i++;
  const h = SW_T[i + 1] - SW_T[i];
  const u = (t - SW_T[i]) / h;
  const n = SW_T.length - 1;
  const tan = (j: number) => (j === 0 ? m0 : j === n ? m1 : (P[j + 1] - P[j - 1]) / (SW_T[j + 1] - SW_T[j - 1]));
  const u2 = u * u;
  const u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * P[i] + (u3 - 2 * u2 + u) * tan(i) * h + (-2 * u3 + 3 * u2) * P[i + 1] + (u3 - u2) * tan(i + 1) * h;
}

function runFoot(u: number, beta: number, D: number, H: number): V3 {
  if (u < beta) {
    const t = u / beta;
    const p = t < 0.55 ? lerp(-0.2, 0, t / 0.55) : lerp(0, 0.65, (t - 0.55) / 0.45);
    return [D * (0.5 - t), p > 0 ? 0.14 * Math.sin(p) : 0, p];
  }
  const t = (u - beta) / (1 - beta);
  const v = (-0.5 * (1 - beta)) / beta;
  const z = D * spline(SW_Z, t, v, v);
  const y = (H / 0.38) * spline(SW_Y, t, 1, -0.3);
  const p = t < 0.3 ? lerp(0.65, 1.2, t / 0.3) : lerp(1.2, -0.2, ease((t - 0.3) / 0.6));
  return [z, Math.max(0, y), p];
}

function runLegs(a: Actor, sink: number, feet: V3[], turnL: number, turnR: number, tilt: number[], hy: number) {
  a.bone.hips.position.y -= sink;
  a.group.updateMatrixWorld(true);
  const q = a.group.quaternion;
  const c = Math.cos(hy);
  const s = Math.sin(hy);
  for (let i = 0; i < 2; i++) {
    const sd = i === 0 ? 'L' : 'R';
    const f = feet[i];
    const px = i === 0 ? 0.25 : -0.25;
    reach(a, 'thigh_' + sd, 'shin_' + sd, 'foot_' + sd, at(a, f[0], f[1], f[2]), pole(a, px * c + s, 0, -px * s + c));
    _qb.setFromAxisAngle(AY, i === 0 ? turnL : turnR).premultiply(q).multiply(_qf.setFromAxisAngle(AX, tilt[i]));
    setWorldQuat(a.bone['foot_' + sd], _qb);
  }
}

type V3 = [number, number, number];
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const AX = new THREE.Vector3(1, 0, 0);
const AY = new THREE.Vector3(0, 1, 0);
const TAU = Math.PI * 2;
const _d = new THREE.Vector3();
const _e = new THREE.Vector3();
const lerp = THREE.MathUtils.lerp;
const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const wrap = (x: number) => x - Math.round(x / (Math.PI * 2)) * Math.PI * 2;

const GAIT: Record<string, { duty: number; lift: number; half: number }> = {
  warden: { duty: 0.45, lift: 0.12, half: 0.1 },
  doll: { duty: 0.38, lift: 0.15, half: 0.075 },
  ox: { duty: 0.52, lift: 0.17, half: 0.3 },
};
const SHADOW_K: Record<string, number> = { skitter: 3.0, ox: 1.8, matriarch: 1.3, gnat: 1.5, tick: 2.6, ram: 2.0, auger: 2.3, brood: 1.7 };

function walkK(f: Foe) {
  const v = f.def.speed || 1;
  return ease((f.moveSp - v * 0.12) / (v * 0.3));
}

function stepAt(p: number, duty: number): [number, number] {
  if (p < duty) return [duty / 2 - p, 0];
  const q = (p - duty) / (1 - duty);
  return [-duty / 2 + q * q * (3 - 2 * q) - (1 - duty) * q, Math.sin(Math.PI * q) ** 2];
}

function plant(a: Actor, sink: number, l: V3, r: V3, turnL = 0, turnR = 0) {
  a.bone.hips.position.y -= sink;
  a.group.updateMatrixWorld(true);
  const q = a.group.quaternion;
  for (const [sd, f, turn] of [['L', l, turnL], ['R', r, turnR]] as const) {
    reach(a, 'thigh_' + sd, 'shin_' + sd, 'foot_' + sd, at(a, f[0], f[1], f[2]), pole(a, sd === 'L' ? 0.25 : -0.25, 0, 1));
    setWorldQuat(a.bone['foot_' + sd], _qb.setFromAxisAngle(AY, turn).premultiply(q));
  }
}

function walk(a: Actor, f: Foe, k: number, sink: number, l: V3, r: V3, turnL = 0, turnR = 0) {
  const g = GAIT[f.kind];
  const sp = Math.hypot(f.vx, f.vz);
  if (sp > 0.05) _m.set(f.vx / sp, 0, f.vz / sp).applyQuaternion(_qi.copy(a.group.quaternion).invert());
  else _m.set(0, 0, 1);
  const C = (STRIDE[f.kind] ?? 2.2) / a.group.scale.x;
  const hip = a.restOf('thigh_L');
  const hipY = a.restOf('hips').y + hip.y;
  const ankle = hipY + a.restOf('shin_L').y + a.restOf('foot_L').y;
  const legs = (a.restOf('shin_L').length() + a.restOf('foot_L').length()) * 0.985;
  const feet: V3[] = [];
  for (const [ph, st, side] of [[f.walkPh, l, 1], [f.walkPh + 0.5, r, -1]] as const) {
    const [s, h] = stepAt(ph % 1, g.duty);
    const foot: V3 = [st[0] + (side * g.half + _m.x * s * C - st[0]) * k, st[1] + (ankle + h * g.lift - st[1]) * k, st[2] + (_m.z * s * C - st[2]) * k];
    const dh = Math.hypot(foot[0] - side * Math.abs(hip.x), foot[2] - hip.z);
    sink = Math.max(sink, hipY - foot[1] - Math.sqrt(Math.max(0, legs * legs - dh * dh)));
    feet.push(foot);
  }
  plant(a, sink, feet[0], feet[1], turnL * (1 - k), turnR * (1 - k));
  return sink;
}

interface Carry {
  t: number;
  dt: number;
  atk: number;
  ang: number;
  last: number;
  turn: number;
  off: number;
  w: Record<string, number>;
  shots: number;
  shotT: number;
}
const carried = new WeakMap<Foe, Carry>();

function carry(f: Foe, t: number): Carry {
  let c = carried.get(f);
  if (!c) {
    c = { t, dt: 0, atk: -1, ang: f.x * 1.7, last: f.spin, turn: f.face, off: 0, w: {}, shots: 0, shotT: -99 };
    carried.set(f, c);
  }
  c.dt = Math.min(0.1, Math.max(0, t - c.t));
  c.t = t;
  const n = f.state === 'attack' ? f.fired : 0;
  if (n > c.shots) c.shotT = t;
  c.shots = n;
  return c;
}

function weigh(c: Carry, names: readonly string[], on: string, rate: number) {
  const k = Math.min(1, c.dt * rate);
  let sum = 0;
  for (const n of names) {
    const w = (c.w[n] ??= n === on ? 1 : 0);
    sum += c.w[n] = w + ((n === on ? 1 : 0) - w) * k;
  }
  for (const n of names) c.w[n] /= sum || 1;
  return c.w;
}

function beamAngle(f: Foe) {
  const hard = f.depth >= 9 ? 1 : f.depth >= 6 ? 0.6 : 0.25;
  const dir = f.strafe;
  return f.beamA + (f.t > 0.8 ? Math.min(1, (f.t - 0.8) / (2.2 - hard * 0.4)) * 1.8 * dir : 0);
}

function written(f: Foe): number | null {
  if (f.state === 'spawn') return ease((f.t - 0.08) / 0.47);
  if (f.state === 'blink') return f.t < 0.28 ? 1 - ease(f.t / 0.28) : ease((f.t - 0.28) / 0.2);
  if (f.kind === 'matriarch' && f.state === 'attack' && f.pattern === 'blink') return f.t < 0.45 ? 1 - ease(f.t / 0.45) : ease((f.t - 0.45) / 0.3);
  return null;
}

function onBone(a: Actor, name: string, x: number, y: number, z: number, out = new THREE.Vector3()) {
  out.set(x, y, z);
  for (let b: THREE.Object3D | null = a.bone[name]; b && (b as THREE.Bone).isBone; b = b.parent) out.sub(a.restOf(b.name));
  return a.bone[name].localToWorld(out);
}

function dirOf(a: Actor, x: number, y: number, z: number, out = new THREE.Vector3()) {
  return out.set(x, y, z).applyQuaternion(a.group.quaternion).normalize();
}

function point(a: Actor, bone: string, rest: THREE.Vector3, to: THREE.Vector3) {
  _qa.setFromUnitVectors(_b.copy(rest).normalize(), _c.copy(to).normalize()).premultiply(a.group.quaternion);
  setWorldQuat(a.bone[bone], _qa);
}

function swingOut(b: THREE.Bone, ox: number, oz: number, th: number) {
  const l = Math.hypot(ox, oz) || 1;
  b.quaternion.setFromAxisAngle(_p.set(oz / l, 0, -ox / l), -th);
}

function twitch(t: number, i: number, seed: number, rate = 9) {
  const s = Math.sin(Math.floor(t * rate + i * 0.37) * 12.9898 + i * 78.233 + seed) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
}

const LR = ['L', 'R'] as const;

const STRIPS: [string, number, number][] = [
  ['skirt_F', 0, 0.219],
  ['skirt_FL', Math.PI / 3, 0.234],
  ['skirt_BL', (2 * Math.PI) / 3, 0.231],
  ['skirt_B', Math.PI, 0.205],
  ['skirt_BR', (-2 * Math.PI) / 3, 0.231],
  ['skirt_FR', -Math.PI / 3, 0.234],
];

function dollSkirt(a: Actor, t: number, flutter: number) {
  const B = a.bone;
  const legs = LR.map((sd) => {
    const hip = a.restOf('thigh_' + sd);
    const knee = B.hips.worldToLocal(B['shin_' + sd].getWorldPosition(new THREE.Vector3())).sub(hip);
    return { hx: hip.x, hz: hip.z, kx: knee.x, ky: Math.max(0.05, -knee.y), kz: knee.z };
  });
  const th = STRIPS.map(([name, ang, r1]) => {
    const ox = Math.sin(ang);
    const oz = Math.cos(ang);
    const rest = a.restOf(name);
    const r0 = rest.x * ox + rest.z * oz;
    let need = 0;
    for (const l of legs) {
      const slope = (l.kx * ox + l.kz * oz) / l.ky;
      need = Math.max(need, l.hx * ox + l.hz * oz + 0.35 * slope + 0.085 * Math.sqrt(1 + slope * slope) - r0);
    }
    const h0 = r1 - r0;
    return need <= h0 ? 0 : Math.asin(Math.min(1, need / Math.hypot(h0, 0.5))) - Math.atan2(h0, 0.5);
  });
  th[0] = Math.max(th[0], 0.9 * Math.max(th[1], th[5]));
  th[3] = Math.max(th[3], 0.9 * Math.max(th[2], th[4]));
  th[1] = Math.max(th[1], 0.9 * th[2]);
  th[5] = Math.max(th[5], 0.9 * th[4]);
  th[0] = Math.max(th[0], 0.9 * Math.max(th[1], th[5]));
  STRIPS.forEach(([name, ang], i) => {
    swingOut(B[name], Math.sin(ang), Math.cos(ang), th[i] + flutter * (0.5 + 0.5 * Math.sin(t * 13 + i * 2.1)));
  });
}

const POSES = ['crown', 'aim', 'ring', 'spiral', 'up', 'wall', 'sweep', 'fold', 'wail'] as const;
const MAT_POD: Record<string, [V3, V3][]> = {
  crown: [[[1.38, 4.77, -0.43], [0.8, 0.6, -0.2]], [[1.61, 3.85, -0.55], [0.95, 0.15, -0.3]], [[1.36, 2.91, -0.66], [0.85, -0.25, -0.45]]],
  aim: [[[0.55, 4.3, 0.95], [0.12, -0.05, 1]], [[0.95, 3.85, 0.8], [0.36, -0.05, 0.93]], [[1.05, 3.3, 0.55], [0.58, -0.08, 0.81]]],
  ring: [[[0.94, 4.02, 1.03], [0.5, 0, 0.866]], [[1.62, 3.78, -0.12], [1, 0, 0]], [[1.05, 3.5, -1.15], [0.55, 0, -0.835]]],
  spiral: [[[0.94, 4.22, 1.03], [0.5, 0.12, 0.866]], [[1.62, 3.98, -0.12], [1, 0.12, 0]], [[1.05, 3.62, -1.15], [0.55, 0.12, -0.835]]],
  up: [[[1.25, 4.8, 0.1], [0.45, 0.89, 0.1]], [[1.5, 4.35, 0.05], [0.7, 0.7, 0.1]], [[1.45, 3.85, -0.05], [0.85, 0.5, 0.1]]],
  wall: [[[0.62, 4.22, 1.0], [0, 0, 1]], [[0.92, 3.8, 0.88], [0, 0, 1]], [[1.38, 3.55, 0.55], [0, 0, 1]]],
  sweep: [[[0.6, 4.28, 1.0], [0, -0.03, 1]], [[1.0, 3.72, 0.8], [0.15, -0.03, 0.99]], [[1.25, 3.55, -0.75], [0.7, -0.1, -0.7]]],
  fold: [[[0.5, 4.3, -0.95], [0.2, 0.25, -0.95]], [[0.62, 3.78, -1.0], [0.3, -0.1, -0.95]], [[0.45, 3.05, -0.9], [0.2, -0.5, -0.84]]],
  wail: [[[1.35, 4.75, 0.25], [0.6, 0.75, 0.25]], [[1.62, 4.15, 0.15], [0.85, 0.45, 0.2]], [[1.5, 3.45, 0.25], [0.9, 0.05, 0.35]]],
};
const MAT_NEAR = 0.9;
const _mnt = new THREE.Vector3();
const _g = new THREE.Vector3();

export class TopDown {
  pitch = 0;
  dist = 21;
  fov = 30;
  private frames: Record<string, Frame> = {};
  private lookX = 0;
  private lookZ = 0;
  private placed = false;
  private faceLeft = false;
  hold: { x: number; z: number } | null = null;
  modelScale = 1.25;
  private wrecks = new WeakMap<Foe, Wreck>();
  muzzle: THREE.Vector3 | null = null;
  aimX = 0;
  aimZ = 0;
  cam: THREE.PerspectiveCamera | null = null;
  canvas: HTMLCanvasElement | null = null;
  private runPh = 0;
  private runK = 0;
  private hipYaw = 0;
  private backRun = false;
  private mvx = 0;
  private mvz = 1;
  private dt = 0;
  private gun: GunModel = 'hornet';
  /** bone of the gun model shown in Rin's hand */
  private gunBone = 'hornet';
  private muz: V3 = [0, 0, 0];
  private low = 0;
  private kickK = 0;
  private lastX = 0;
  private lastZ = 0;
  private lastT = -1;

  constructor(private anims: Record<string, Anim>) {
    this.setPitch(50);
  }

  setPitch(deg: number) {
    this.pitch = (deg * Math.PI) / 180;
    const k = 1 / Math.cos(this.pitch);
    for (const [key, a] of Object.entries(this.anims)) this.frames[key] = { ...a.frames[0], h: a.frames[0].h * k };
  }

  foe(r: Renderer, f: Foe, t: number, free?: (x: number, z: number) => boolean): boolean {
    if (r.cast?.has(f.kind)) {
      const k = written(f);
      if (k !== null) {
        if (k <= 0) return true;
        const a = this.posed(r, f, t);
        if (k < 1) {
          a.cut((f.def.fly ? f.y : 0) + (r.cast.height(f.kind) * a.group.scale.x + 0.05) * k);
          if (a.xray) a.xray.visible = false;
        }
        r.shadows.add(f.x, f.z, f.radius * (SHADOW_K[f.kind] ?? 2.45) * f.scale * k, 0.6 * k);
        return true;
      }
      if (f.alpha < 0.5) return true;
      if (f.state === 'dead') {
        this.wreck(r, f, t, free);
        return true;
      }
      this.posed(r, f, t);
      const rad = f.radius * (SHADOW_K[f.kind] ?? 2.45);
      r.shadows.add(f.x, f.z, rad * f.scale, (f.def.fly ? 0.45 : f.kind === 'matriarch' ? 0.6 : 0.72) * (1 - f.under));
      return true;
    }
    const fr = this.frames['td_' + f.kind];
    if (!fr) return false;
    if (f.state === 'dead') return true;
    const across = Math.cos(f.face);
    if (Math.abs(across) > 0.15) f.flipS = across > 0;
    const flip = f.kind !== 'kite' && f.flipS;
    const y = f.def.fly ? f.y : 0;
    r.sprites.draw({ x: f.x, y, z: f.z, frame: fr, flip, scale: f.scale * (1 + f.punch * f.punch * 0.05), flash: f.flash * f.flash * 0.9, alpha: f.alpha });
    const rad = f.radius * (f.kind === 'skitter' ? 3.0 : 2.45);
    r.shadows.add(f.x, f.z, rad * f.scale, (f.def.fly ? 0.45 : 0.72) * f.alpha);
    return true;
  }

  private posed(r: Renderer, f: Foe, t: number): Actor {
    const a = r.cast!.take(f.kind);
    a.group.position.set(f.x, f.def.fly ? f.y : 0, f.z);
    a.group.rotation.set(0, Math.PI / 2 - f.face, 0);
    a.group.scale.setScalar(this.modelScale * f.scale * (1 + f.punch * f.punch * 0.05));
    a.paint.uniforms.uFlash.value = f.flash * f.flash * (f.kind === 'matriarch' ? 0.32 : 0.9);
    if (f.tint) a.paint.uniforms.uTint.value.set(f.tint[0], f.tint[1], f.tint[2], 1);
    a.group.updateMatrixWorld(true);
    if (f.kind === 'warden') this.poseWarden(a, f, t);
    else if (f.kind === 'skitter') this.poseSkitter(a, t + f.x * 0.37);
    else if (f.kind === 'kite') this.poseKite(a, t + f.z * 0.53);
    else if (f.kind === 'doll') this.poseDoll(a, f, t);
    else if (f.kind === 'spindle') this.poseSpindle(a, f, t);
    else if (f.kind === 'ox') this.poseOx(a, f, t);
    else if (f.kind === 'matriarch') this.poseMatriarch(a, f, t);
    else if (!poseMore(a, f, t)) poseExtra(a, f, t);
    a.group.updateMatrixWorld(true);
    if (f.kind === 'matriarch') {
      const pods = (f.pods ??= []);
      let i = 0;
      for (const sd of LR) {
        for (let n = 1; n <= 3; n++) {
          partCentre(a, `pod${n}_${sd}`, _pc);
          pods[i++] = _pc.x;
          pods[i++] = _pc.y;
          pods[i++] = _pc.z;
        }
      }
    }
    return a;
  }

  private wreck(r: Renderer, f: Foe, t: number, free?: (x: number, z: number) => boolean) {
    let w = this.wrecks.get(f);
    let a: Actor | null = null;
    if (!w) {
      if (f.deadT > WRECK_HOLD) return;
      const state = f.state;
      const st = f.t;
      f.state = 'hit';
      f.t = Math.min(f.t, 0.05);
      a = this.posed(r, f, t);
      f.state = state;
      f.t = st;
      const ox = f.kind === 'ox';
      const heave = ox ? 1.35 : f.kind === 'matriarch' ? 0.7 : f.def.fly || f.radius < 0.45 ? 1 : 0.8;
      w = new Wreck(a, a.group.scale.x, f.kbx, f.kbz, heave, ox ? 2 : 0);
      this.wrecks.set(f, w);
    }
    w.advance(f.deadT, free ?? openFloor);
    if (w.done) {
      if (a) a.group.visible = false;
      return;
    }
    a ??= r.cast!.take(f.kind);
    a.reset();
    a.paint.uniforms.uDead.value = Math.min(1, f.deadT * 5);
    a.paint.uniforms.uFlash.value = f.flash * f.flash * 0.9;
    if (a.xray) a.xray.visible = false;
    w.apply(a);
  }

  player(r: Renderer, g: Game) {
    const p = g.player;
    if (r.cast?.has('rin')) {
      const dt = this.lastT < 0 ? 0 : Math.min(0.1, Math.max(0, g.time - this.lastT));
      const moved = Math.hypot(p.x - this.lastX, p.z - this.lastZ);
      const sp = dt > 0 && moved < 3 ? moved / dt : 0;
      this.lastX = p.x;
      this.lastZ = p.z;
      this.lastT = g.time;
      this.runK += (Math.min(1, sp / 5.5) - this.runK) * Math.min(1, dt * 10);
      this.dt = dt;
      if (p.dashT <= 0) this.runPh = (this.runPh + (moved < 3 ? moved : 0) / lerp(WALK_STRIDE, RUN_STRIDE, this.runK)) % 1;
      const a = r.cast.take('rin');
      const roll = p.alive ? p.rollU : -1;
      a.group.position.set(p.x, 0, p.z);
      a.group.rotation.set(0, (roll >= 0 ? Math.atan2(-p.dashX, -p.dashZ) : p.shownYaw()) + Math.PI, 0);
      a.group.scale.setScalar(this.modelScale);
      a.paint.uniforms.uFlash.value = p.hurtT > 0.8 ? 0.45 : 0;
      const shown = GUNS[p.gun].model;
      const bone = a.bone[p.gun] ? p.gun : shown;
      for (const k of GUN_BONES) a.bone[k]?.scale.setScalar(k === bone ? 1 : 0);
      this.gunBone = bone;
      const gs = skins.equipped('gun');
      const bs = skins.equipped('body');
      const u = a.paint.uniforms;
      u.uSkinGun.value.set(gs.col[0], gs.col[1], gs.col[2], gs.id === 'none' ? 0 : gs.rainbow ? 2 : 1);
      u.uSkinGun2.value.x = gs.metal ? 1 : 0;
      u.uSkinCloth.value.set(bs.col[0], bs.col[1], bs.col[2], bs.id === 'none' ? 0 : 1);
      const hair = bs.hair ?? [0, 0, 0];
      u.uSkinHair.value.set(hair[0], hair[1], hair[2], bs.hair ? 1 : 0);
      u.uSkinT.value = performance.now() / 1000;
      this.muz = a.bone[p.gun] ? muzzleOf(p.gun) : HOLD[shown].m;
      a.group.updateMatrixWorld(true);
      const vp = p.viewPose();
      this.gun = shown;
      this.low = vp.set === 'reload' ? 0.6 : vp.dip;
      this.kickK = p.kick;
      if (!p.alive) this.poseFallen(a, g.mode === 'dead' ? g.modeT : 1);
      else if (roll >= 0) this.poseRoll(a, roll);
      else this.poseRin(a, p.vx, p.vz);
      const G = g.fx.gun;
      G.on = p.alive && !!this.muzzle;
      if (G.on && this.muzzle) {
        a.bone[bone].getWorldQuaternion(_qg);
        _d.set(0, 0, 1).applyQuaternion(_qg);
        G.x = this.muzzle.x;
        G.y = this.muzzle.y;
        G.z = this.muzzle.z;
        G.dx = _d.x;
        G.dy = _d.y;
        G.dz = _d.z;
      }
      r.shadows.add(p.x, p.z, 0.8, 0.72);
      return;
    }
    if (!p.alive) return;
    const fr = this.frames.td_rin;
    if (!fr) return;
    const ax = -Math.sin(p.yaw);
    if (Math.abs(ax) > 0.15) this.faceLeft = ax < 0;
    r.sprites.draw({ x: p.x, y: 0, z: p.z, frame: fr, flip: this.faceLeft, flash: p.hurtT > 0.8 ? 0.45 : 0 });
    r.shadows.add(p.x, p.z, 1.0, 0.72);
  }

  private poseRin(a: Actor, vx = 0, vz = 0) {
    const B = a.bone;
    const k = this.runK;
    const sp = Math.hypot(vx, vz);
    if (sp > 0.3) {
      this.mvx = vx / sp;
      this.mvz = vz / sp;
    }
    _m.set(this.mvx, 0, this.mvz).applyQuaternion(_qi.copy(a.group.quaternion).invert());
    const ang = Math.atan2(_m.x, _m.z);
    if (Math.cos(ang) < -0.4) this.backRun = true;
    else if (Math.cos(ang) > -0.2) this.backRun = false;
    const want = k * 0.8 * THREE.MathUtils.clamp(this.backRun ? wrap(ang + Math.PI) : ang, -1.2, 1.2);
    this.hipYaw += (want - this.hipYaw) * Math.min(1, this.dt * 9);
    const hy = this.hipYaw;
    const fwd = THREE.MathUtils.clamp(Math.cos(ang - hy) * 2, -1, 1);
    const beta = lerp(0.56, 0.26, k);
    const D = (beta * lerp(WALK_STRIDE, RUN_STRIDE, k)) / a.group.scale.x;
    const H = lerp(0.08, 0.38, k) * (fwd < 0 ? 0.6 : 1);
    const ch = Math.cos(hy);
    const sh = Math.sin(hy);
    const ph = this.runPh;
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? 1 : -1;
      const [fz, fy, fp] = runFoot((ph + i * 0.5) % 1, beta, D, H);
      const w = side * (0.11 - 0.03 * k);
      const f = _feet[i];
      f[0] = lerp(side * 0.11, w * ch + _m.x * fz, k);
      f[1] = 0.085 + fy * k;
      f[2] = lerp(i === 0 ? 0.15 : -0.17, -w * sh + _m.z * fz, k);
      _tilt[i] = fp * k * (fwd < 0 ? -0.5 : 1);
    }
    const sink = 0.045 + k * (0.012 + 0.035 * (0.5 + 0.5 * Math.cos(4 * Math.PI * (ph - beta / 2))));
    const swing = -0.13 * k * fwd * Math.cos(2 * Math.PI * ph);
    B.hips.rotation.y = hy + swing;
    runLegs(a, sink, _feet, lerp(0.15, hy, k), lerp(-0.45, hy, k), _tilt, hy);
    const tw = HOLD[this.gun].twist * (1 - this.low * 0.5);
    const lean = 0.07 + k * 0.11 * fwd;
    B.chest.rotation.set(lean, tw - hy - swing, 0);
    B.head.rotation.set(0.1 - lean * 0.5, -tw * 0.8, 0);
    a.group.updateMatrixWorld(true);
    this.arms(a, sink - 0.045);
  }

  private arms(a: Actor, bob = 0) {
    const B = a.bone;
    const h = HOLD[this.gun];
    const low = this.low;
    const pitch = low * 0.9;
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const rx = h.r[0];
    const ry = h.r[1] - low * 0.2 + this.kickK * 0.012 - bob * 0.9;
    const rz = h.r[2] - low * 0.06 - this.kickK * 0.03;
    const [ox, oy, oz] = h.s;
    _qp.copy(a.group.quaternion).multiply(_qr.setFromAxisAngle(AX, pitch));
    reach(a, 'upperarm_R', 'forearm_R', 'hand_R', at(a, rx, ry, rz), pole(a, h.pr[0], h.pr[1], h.pr[2]));
    setWorldQuat(B.hand_R, _qp);
    reach(a, 'upperarm_L', 'forearm_L', 'hand_L', at(a, rx + ox, ry + oy * cp - oz * sp, rz + oy * sp + oz * cp), pole(a, h.pl[0], h.pl[1], h.pl[2]));
    setWorldQuat(B.hand_L, _qp);
    this.muzzle = B[this.gunBone].localToWorld((this.muzzle ?? new THREE.Vector3()).set(this.muz[0], this.muz[1], this.muz[2]));
  }

  muzzleAt(gun: GunId, x: number, z: number, yaw: number, back: number, out: { x: number; y: number; z: number }) {
    const h = HOLD[GUNS[gun].model];
    const mz = muzzleOf(gun);
    const s = this.modelScale;
    const lx = (h.r[0] + mz[0]) * s;
    const lz = (h.r[2] + mz[2] - back * h.port) * s;
    const c = -Math.cos(yaw);
    const sn = -Math.sin(yaw);
    out.x = x + lx * c + lz * sn;
    out.y = (h.r[1] + mz[1]) * s;
    out.z = z - lx * sn + lz * c;
    return out;
  }

  private poseRoll(a: Actor, u: number) {
    const B = a.bone;
    const tuck = Math.sin(Math.min(1, u * 1.12) * Math.PI);
    stance(a, 0.045 + 0.4 * tuck, [0.11, 0.085 + 0.42 * tuck, 0.1 + 0.14 * tuck], [-0.11, 0.085 + 0.38 * tuck, 0.02 + 0.12 * tuck], 0, 0);
    B.chest.rotation.set(0.07 + 0.85 * tuck, 0, 0);
    B.head.rotation.set(0.1 + 0.55 * tuck, 0, 0);
    a.group.updateMatrixWorld(true);
    const q = a.group.quaternion;
    reach(a, 'upperarm_R', 'forearm_R', 'hand_R', at(a, -0.05, 1.12 - 0.3 * tuck, 0.3 - 0.05 * tuck), pole(a, -0.7, -0.7, 0));
    setWorldQuat(B.hand_R, q);
    reach(a, 'upperarm_L', 'forearm_L', 'hand_L', at(a, 0.04, 1.1 - 0.3 * tuck, 0.28 - 0.05 * tuck), pole(a, 0.7, -0.7, 0));
    setWorldQuat(B.hand_L, q);
    const e = u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u);
    const s = a.group.scale.x;
    const pv = (0.55 - 0.08 * tuck) * s;
    _qr.setFromAxisAngle(AX, e * Math.PI * 2);
    a.group.quaternion.multiply(_qr);
    _m.set(0, pv, 0).applyQuaternion(a.group.quaternion);
    a.group.position.y += pv - _m.y;
    a.group.position.x -= _m.x;
    a.group.position.z -= _m.z;
    a.group.updateMatrixWorld(true);
    const m = this.muz;
    this.muzzle = B[this.gunBone].localToWorld((this.muzzle ?? new THREE.Vector3()).set(m[0], m[1], m[2]));
  }

  private poseFallen(a: Actor, t: number) {
    const k = Math.min(1, t / 0.55);
    const e = k * k * (3 - 2 * k);
    a.group.rotateX(-e * 1.42);
    a.group.position.y += e * 0.12;
    a.group.updateMatrixWorld(true);
    const B = a.bone;
    B.head.rotation.set(-0.3 * e, 0.4 * e, 0);
    B.upperarm_L.rotation.set(-0.4 * e, 0, 0.5 * e);
    B.upperarm_R.rotation.set(-0.3 * e, 0, -0.7 * e);
    B.forearm_L.rotation.set(-0.5 * e, 0, 0);
    B.forearm_R.rotation.set(-0.2 * e, 0, 0);
    B.thigh_L.rotation.set(0.25 * e, 0, 0.08 * e);
    B.shin_L.rotation.set(-0.5 * e, 0, 0);
  }

  private poseWarden(a: Actor, f: Foe, t: number) {
    const B = a.bone;
    const c = carry(f, t);
    const k = walkK(f);
    const kick = f.state === 'attack' ? Math.max(0, 1 - (t - c.shotT) / 0.16) ** 2 : 0;
    const sw = Math.cos(f.walkPh * TAU) * k;
    walk(a, f, k, 0.035 + 0.015 * k, [0.13, 0.09, 0.14], [-0.13, 0.09, -0.17], 0.1, -0.35);
    B.chest.rotation.set(0.1 * k - 0.05 * kick, 0.1 * sw, 0);
    B.head.rotation.set(0.06 - 0.04 * k + 0.03 * kick, -0.1 * sw, 0);
    a.group.updateMatrixWorld(true);
    const dip = 0.5 * k - 0.1 * kick;
    const q = B.chest.getWorldQuaternion(_qa).multiply(_qb.setFromAxisAngle(AX, dip));
    const w = onBone(a, 'chest', -0.13 - 0.03 * k, 1.365 - 0.17 * k, 0.24 - 0.02 * k - 0.04 * kick);
    reach(a, 'upperarm_R', 'forearm_R', 'hand_R', w, pole(a, -0.9, -0.35, -0.2));
    setWorldQuat(B.hand_R, q);
    const g = onBone(a, 'chest', 0, 0.046 * Math.cos(dip) - 0.25 * Math.sin(dip), 0.046 * Math.sin(dip) + 0.25 * Math.cos(dip), _p).sub(onBone(a, 'chest', 0, 0, 0, _q));
    reach(a, 'upperarm_L', 'forearm_L', 'hand_L', w.add(g), pole(a, 0.6, -0.8, 0));
    setWorldQuat(B.hand_L, q);
  }

  private poseDoll(a: Actor, f: Foe, t: number) {
    const B = a.bone;
    carry(f, t);
    const k = walkK(f);
    const at = f.state === 'attack' ? f.t : -1;
    const up = at < 0 ? 0 : ease(at / 0.16) * (1 - ease((at - 0.2) / 0.12));
    const cut = at < 0 ? 0 : ease((at - 0.2) / 0.16) * (1 - ease((at - 0.5) / 0.25));
    const low = at < 0 ? 0 : ease(at / 0.12) * (1 - ease((at - 0.48) / 0.27));
    const hurt = f.state === 'hit' ? Math.sin(Math.min(1, f.t / 0.36) * Math.PI) : 0;
    const bl = f.state === 'blink' ? 1 - ease((f.t - 0.3) / 0.2) : 0;
    const land = f.state === 'blink' && f.t > 0.28 ? Math.sin(Math.min(1, (f.t - 0.28) / 0.22) * Math.PI) : 0;
    const tw = (i: number) => twitch(t, i, f.x) * bl;
    const quiet = (1 - k) * (1 - Math.max(up, cut, hurt, bl));
    const wide = Math.max(low, land);
    walk(a, f, k, 0.03 + 0.1 * low + 0.14 * land + 0.04 * bl, [0.1 + 0.03 * wide, 0.075, 0.04 + 0.14 * wide], [-0.1 - 0.03 * wide, 0.075, -0.03 - 0.2 * wide], -0.15, 0.15);
    B.chest.rotation.set(0.3 * k + 0.34 * cut - 0.12 * up - 0.38 * hurt + 0.2 * land + 0.15 * tw(1), 0.25 * tw(2) + 0.1 * hurt, 0.12 * tw(3) - 0.04 * quiet);
    B.head.rotation.set(0.1 + 0.06 * k + 0.22 * cut - 0.1 * up - 0.4 * hurt + 0.4 * tw(4), 0.5 * tw(5), 0.3 * quiet + 0.5 * tw(6) - 0.25 * hurt);
    B.hair.quaternion.copy(B.head.quaternion).invert().multiply(_qb.setFromAxisAngle(AX, 0.1 + 0.32 * k + 0.25 * cut + 0.2 * hurt));
    a.group.updateMatrixWorld(true);
    for (const sd of LR) {
      const s = sd === 'L' ? 1 : -1;
      const x = lerp(lerp(lerp(lerp(lerp(s * 0.275, s * 0.3, k), s * 0.34, up), s > 0 ? -0.04 : 0.03, cut), s * 0.42, hurt), s * 0.36, bl);
      const y = lerp(lerp(lerp(lerp(lerp(0.97, 1.1, k), 1.74, up), s > 0 ? 1.22 : 1.08, cut), 1.22, hurt), 1.06 + 0.12 * tw(7 + s), bl);
      const z = lerp(lerp(lerp(lerp(lerp(0.06, -0.3, k), -0.02, up), s > 0 ? 0.36 : 0.31, cut), -0.08, hurt), 0.16, bl);
      const py = lerp(lerp(-0.2, -0.8, k), -0.5, Math.max(up, cut));
      reach(a, 'upperarm_' + sd, 'forearm_' + sd, 'hand_' + sd, onBone(a, 'chest', x, y, z), pole(a, s, py, lerp(-0.4, 0.1, k)));
    }
    dollSkirt(a, t, 0.05 * k + 0.08 * Math.max(cut, hurt, land));
  }

  private poseSpindle(a: Actor, f: Foe, t: number) {
    const B = a.bone;
    const c = carry(f, t);
    const atk = f.state === 'attack';
    const fresh = atk && (c.atk < 0 || f.t < c.atk);
    c.atk = atk ? f.t : -1;
    const tier = tierOf(f.depth);
    const dur = 2.4 + tier * 0.4;
    const on = atk ? ease(f.t / 0.3) * (1 - ease((f.t - dur + 0.35) / 0.3)) : 0;
    const hurt = f.state === 'hit' ? Math.sin(Math.min(1, f.t / 0.36) * Math.PI) : 0;
    if (fresh) c.last = f.spin;
    if (atk) {
      const e = f.spin - c.ang;
      const step = TAU / 3;
      c.ang += wrap(f.spin - c.last) + (e - Math.round(e / step) * step) * Math.min(1, c.dt * 8);
    } else c.ang += c.dt * 0.45;
    c.last = f.spin;
    B.collar.rotation.y = f.face - c.ang;
    const sp = f.def.speed;
    _m.set(f.vx, 0, f.vz).applyQuaternion(_qi.copy(a.group.quaternion).invert());
    const lx = THREE.MathUtils.clamp(_m.z / sp, -1, 1) * 0.16 * (1 - on);
    const lz = THREE.MathUtils.clamp(_m.x / sp, -1, 1) * 0.16 * (1 - on);
    B.body.rotation.set(lx - 0.25 * hurt, 0, -lz + 0.12 * hurt * (Math.sin(f.x * 7.1) > 0 ? 1 : -1));
    const beat = 0.13 - tier * 0.015;
    const u = atk && f.t > 0.35 && f.t < dur - 0.3 ? ((f.t - 0.35) / beat) % 1 : 1;
    const ext = (0.07 - 0.035 * (1 - u) ** 3) * on;
    for (let i = 0; i < 3; i++) {
      const r = a.restOf('arm_' + i);
      B['arm_' + i].position.copy(r).multiplyScalar(1 + ext / r.length());
      const cl = a.restOf('claw_' + i);
      swingOut(B['claw_' + i], cl.x, cl.z, 0.12 + 0.07 * Math.sin(t * 1.6 + i * 2.1) * (1 - on) + 0.42 * on - 0.25 * hurt);
    }
  }

  private poseOx(a: Actor, f: Foe, t: number) {
    const B = a.bone;
    const c = carry(f, t);
    const k = walkK(f);
    const at = f.state === 'attack' ? f.t : -1;
    const tier = tierOf(f.depth);
    const dur = (tier === 0 ? 0.5 : tier === 1 ? 0.95 : 1.2) + 0.5;
    const aim = at < 0 ? 0 : ease(at / 0.38) * (1 - ease((at - dur + 0.32) / 0.3));
    const kick = at < 0 || t < c.shotT ? 0 : Math.exp(-(t - c.shotT) * 13);
    const hurt = f.state === 'hit' ? Math.sin(Math.min(1, f.t / 0.36) * Math.PI) : 0;
    const st = at < 0 ? 0 : ease((at - 0.04) / 0.24) * (1 - ease((at - dur + 0.3) / 0.3));
    const lift = at < 0 ? 0 : Math.sin(THREE.MathUtils.clamp((at - 0.04) / 0.24, 0, 1) * Math.PI) * 0.13;
    const ph = f.walkPh * TAU;
    B.hips.position.x += Math.sin(ph) * 0.035 * k;
    walk(a, f, k, 0.1 + 0.04 * st, [0.32, 0.22, 0.06 + 0.06 * st], [-0.32 - 0.06 * st, 0.22 + lift, -0.06 - 0.22 * st], 0.08, -0.08 - 0.25 * st);
    B.body.rotation.set(0.06 * k - 0.07 * kick - 0.16 * hurt + 0.04 * aim, 0.12 * aim, -Math.sin(ph) * 0.045 * k + 0.05 * hurt);
    const swing = Math.cos(ph) * 0.2 * k * (1 - aim);
    B.upperarm_R.rotation.set(-swing - 0.35 * aim + 0.2 * hurt, 0, 0);
    B.forearm_R.rotation.set(-0.12 * (1 - aim) + (0.39 - Math.PI / 2) * aim - 0.22 * kick, 0, 0);
    B.cannon.position.y += 0.1 * kick;
    B.upperarm_L.rotation.set(swing - 0.3 * aim + 0.25 * hurt, 0, 0.04 * aim);
    B.forearm_L.rotation.set(-0.15 - 0.55 * aim, 0, 0);
    const jaw = 0.08 + 0.1 * k * (0.5 + 0.5 * Math.sin(ph * 2)) + 0.3 * aim - 0.08 * hurt;
    B.jaw_O.rotation.z = jaw;
    B.jaw_I.rotation.z = -jaw;
  }

  private poseMatriarch(a: Actor, f: Foe, t: number) {
    const B = a.bone;
    const c = carry(f, t);
    const atk = f.state === 'attack';
    const fresh = atk && (c.atk < 0 || f.t < c.atk);
    c.atk = atk ? f.t : -1;
    const ft = f.t;
    const pat = atk ? f.pattern : '';
    const hard = f.depth >= 9 ? 1 : f.depth >= 6 ? 0.6 : 0.25;
    let pose = 'crown';
    if (f.state === 'hit') pose = 'wail';
    else if (pat === 'fan') pose = ft < (f.phase >= 1 || hard > 0.5 ? 1.05 : 0.85) + 0.2 ? 'aim' : 'crown';
    else if (pat === 'ring' || pat === 'flower') pose = ft < (pat === 'flower' ? 1.85 : f.phase >= 1 ? 1.5 : 1.25) ? 'ring' : 'crown';
    else if (pat === 'spiral') pose = ft < 2.55 ? 'spiral' : 'crown';
    else if (pat === 'wall') pose = ft < 1.9 ? 'wall' : 'crown';
    else if (pat === 'homing') pose = ft < 0.75 ? 'up' : ft < 1.25 ? 'aim' : 'crown';
    else if (pat === 'sweep') pose = ft < 3.0 - hard * 0.4 ? 'sweep' : 'crown';
    else if (pat === 'blink') pose = ft < 0.45 ? 'fold' : 'ring';
    const w = weigh(c, POSES, pose, 7);
    let want = f.face;
    if (pat === 'spiral') {
      if (fresh) c.off = wrap(c.turn - f.spin);
      want = f.spin + c.off;
    } else if (pat === 'sweep') want = beamAngle(f);
    c.turn += wrap(want - c.turn) * (pat === 'spiral' ? 1 : Math.min(1, c.dt * 6));
    a.group.position.y = f.y - 0.12 * w.fold;
    a.group.rotation.set(0, Math.PI / 2 - c.turn, 0);
    a.group.updateMatrixWorld(true);
    B.chest.rotation.set(0.04 - 0.22 * w.wail + 0.08 * w.fold + 0.02 * Math.sin(t * 0.8), 0, 0);
    const look = THREE.MathUtils.clamp(wrap(c.turn - f.face), -1.2, 1.2) * (1 - w.wail);
    B.head.rotation.set(0.08 - 0.45 * w.wail + 0.15 * w.fold, look, 0.05 * Math.sin(t * 0.5), 'YXZ');
    B.hair.rotation.set(-0.04 + 0.04 * Math.sin(t * 0.7) - 0.2 * w.wail, 0, 0.05 * Math.sin(t * 0.55 + 1));
    a.group.updateMatrixWorld(true);
    const fwd = w.aim + w.wall + w.sweep;
    for (const sd of LR) {
      const s = sd === 'L' ? 1 : -1;
      const x = lerp(lerp(s * 0.17, s * 0.18, fwd), s * 0.6, w.wail);
      const y = lerp(lerp(3.3, 3.72, fwd), 4.05, w.wail);
      const z = lerp(lerp(0.27, 0.55, fwd), 0.4, w.wail);
      reach(a, 'upperarm_' + sd, 'forearm_' + sd, 'hand_' + sd, onBone(a, 'chest', x, y, z), pole(a, s, -0.3, -0.5));
    }
    const kick = t < c.shotT ? 0 : Math.exp(-(t - c.shotT) * 12);
    const beat = pat === 'spiral' && ft > 0.4 && ft < 2.5 ? (1 - (((ft - 0.4) / 0.1) % 1)) ** 3 : 0;
    const push = Math.max(kick, beat * 0.6);
    for (const sd of LR) {
      const s = sd === 'L' ? 1 : -1;
      for (let n = 1; n <= 3; n++) {
        _d.set(0, 0, 0);
        _e.set(0, 0, 0);
        for (const p of POSES) {
          const wt = w[p];
          if (!wt) continue;
          const [tg, dir] = MAT_POD[p][n - 1];
          _d.x += s * tg[0] * wt;
          _d.y += tg[1] * wt;
          _d.z += tg[2] * wt;
          _e.x += s * dir[0] * wt;
          _e.y += dir[1] * wt;
          _e.z += dir[2] * wt;
        }
        _d.y += 0.06 * Math.sin(t * 0.9 + n * 1.7 + s) * w.crown;
        _d.z += 0.06 * Math.sin(t * 0.7 + n * 2.3 - s) * w.crown;
        const id = `${n}_${sd}`;
        _mnt.set(0, 0, 0);
        for (let b: THREE.Object3D | null = B['arm' + id]; b && (b as THREE.Bone).isBone; b = b.parent) _mnt.add(a.restOf(b.name));
        const near = _g.copy(_d).sub(_mnt).length();
        if (near < MAT_NEAR) _d.copy(_mnt).addScaledVector(_g, MAT_NEAR / Math.max(near, 1e-3));
        reach(a, 'arm' + id, 'fore' + id, 'pod' + id, onBone(a, 'chest', _d.x, _d.y, _d.z),
          pole(a, lerp(s * 0.35, s, w.fold), lerp(1, 0.6 * (2 - n), w.fold), lerp(-0.55, -0.2, w.fold)));
        point(a, 'pod' + id, a.restOf('pod' + id), _e);
        if (push > 0.01) {
          const pod = B['pod' + id];
          pod.position.addScaledVector(dirOf(a, _e.x, _e.y, _e.z, _q).applyQuaternion(pod.parent!.getWorldQuaternion(_qa).invert()), -0.1 * push);
        }
      }
    }
    const flare = 0.22 * w.spiral + 0.08 * w.ring + 0.15 * w.wail;
    B.cables.rotation.set(0.03 * Math.sin(t * 0.8) - 0.03 * w.wail, 0, 0.025 * Math.sin(t * 0.6 + 1.1));
    for (let i = 0; i < 8; i++) {
      const r = a.restOf('cable_' + i);
      swingOut(B['cable_' + i], r.x, r.z, 0.025 + 0.015 * Math.sin(t * 1.1) + 0.3 * flare);
      swingOut(B['tail_' + i], r.x, r.z, 0.03 + 0.02 * Math.sin(t * 1.1 - 0.9) + 1.1 * flare);
    }
  }

  private poseSkitter(a: Actor, t: number) {
    const B = a.bone;
    const ph = t * 9;
    for (const [leg, off, s] of [['FL', 0, 1], ['BR', 0, -1], ['FR', Math.PI, -1], ['BL', Math.PI, 1]] as const) {
      const sw = Math.sin(ph + off);
      const lift = Math.max(0, Math.cos(ph + off));
      B['leg_' + leg].rotation.set(0, -s * sw * 0.3, s * lift * 0.28);
      B['shin_' + leg].rotation.set(0, 0, -s * lift * 0.18);
    }
    B.body.position.y += Math.abs(Math.sin(ph)) * 0.014;
    B.saw.rotation.x = t * 24;
  }

  private poseKite(a: Actor, t: number) {
    const B = a.bone;
    B.body.position.y += Math.sin(t * 2.1) * 0.03;
    B.body.rotation.set(0.12, 0, Math.sin(t * 1.3) * 0.05);
    B.rotor_L.rotation.y = t * 31;
    B.rotor_R.rotation.y = -t * 31;
  }

  camera(g: Game, v: FrameView, aspect = 16 / 9) {
    const p = g.player;
    const ax = this.aimX - p.x;
    const az = this.aimZ - p.z;
    const wide = Math.min(1, aspect / 1.6);
    let lx = Math.max(-3 * wide, Math.min(3 * wide, ax * 0.3 * wide));
    let lz = az < 0 ? Math.max(-1.5, az * 0.15) : Math.min(3.2, az * 0.35);
    if (!p.alive) lx = lz = 0;
    const tx = this.hold ? this.hold.x : p.x + lx;
    const tz = this.hold ? this.hold.z : p.z + lz;
    const dist = Math.min(this.dist * 1.45, this.dist * Math.max(1, Math.sqrt(1.6 / Math.max(0.5, aspect))));
    if (!this.placed || this.hold) {
      this.lookX = tx;
      this.lookZ = tz;
      this.placed = true;
    }
    const k = 1 - Math.exp(-7.5 * Math.min(0.1, g.frameDt));
    this.lookX += (tx - this.lookX) * k;
    this.lookZ += (tz - this.lookZ) * k;
    v.x = this.lookX + g.fx.shakeX * 4;
    v.y = 0.9 + Math.sin(this.pitch) * dist;
    v.z = this.lookZ + Math.cos(this.pitch) * dist + g.fx.shakeY * 4;
    v.yaw = 0;
    v.pitch = -this.pitch;
    v.roll = 0;
    v.fov = this.fov;
  }

  inView(x: number, z: number, m = 1): boolean {
    const cam = this.cam;
    if (!cam) return true;
    _q.set(x, 1, z).project(cam);
    const mx = m / 10;
    const my = m / 7;
    return _q.z < 1 && Math.abs(_q.x) < 1 - mx && _q.y < 1 - my && _q.y > -1 + my + 0.1;
  }

  snap() {
    this.placed = false;
  }

  groundAt(clientX: number, clientY: number, y: number): { x: number; z: number } | null {
    const cam = this.cam;
    const cv = this.canvas;
    if (!cam || !cv) return null;
    const r = cv.getBoundingClientRect();
    const nx = ((clientX - r.left) / r.width) * 2 - 1;
    const ny = -(((clientY - r.top) / r.height) * 2 - 1);
    _q.set(nx, ny, 0.5).unproject(cam);
    const o = cam.position;
    const dx = _q.x - o.x;
    const dy = _q.y - o.y;
    const dz = _q.z - o.z;
    if (dy > -1e-4) return null;
    const t = (y - o.y) / dy;
    return { x: o.x + dx * t, z: o.z + dz * t };
  }

  screenOf(x: number, y: number, z: number): { x: number; y: number } | null {
    const cam = this.cam;
    const cv = this.canvas;
    if (!cam || !cv) return null;
    const r = cv.getBoundingClientRect();
    _q.set(x, y, z).project(cam);
    return { x: r.left + ((_q.x + 1) / 2) * r.width, y: r.top + ((1 - _q.y) / 2) * r.height };
  }
}

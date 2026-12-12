import { readPad, type PadKind } from './pad';
import { GUN_SLOTS, type GunId } from '../data/defs';
import type { Aim, GameInput } from '../game/game';
import { abilityIcon, type Ability } from '../ui/art';

export interface Settings {
  sens: number;
  touchSens: number;
  padSens: number;
  invertY: boolean;
  assist: boolean;
  autoFire: boolean;
  quality: 'auto' | 'low' | 'high';
  music: number;
  sfx: number;
  voice: number;
}

export const DEFAULTS: Settings = { sens: 1, touchSens: 1, padSens: 1, invertY: false, assist: true, autoFire: true, quality: 'auto', music: 0.7, sfx: 1, voice: 1 };

export function loadSettings(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem('hollowcore.settings') || '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}
export function saveSettings(s: Settings) {
  try {
    localStorage.setItem('hollowcore.settings', JSON.stringify(s));
  } catch {
  }
}

export type Device = 'mouse' | 'touch' | 'pad';

interface Stick {
  id: number;
  ox: number;
  oy: number;
  x: number;
  y: number;
  lx: number;
  ly: number;
}

export class Input {
  device: Device;
  enabled = false;
  private keys = new Set<string>();
  private mdx = 0;
  private mdy = 0;
  private mouseFire = false;
  private edges = new Set<string>();
  private wheel = 0;
  private stick: Stick | null = null;
  private looks = new Map<number, { x: number; y: number }>();
  private fireId = -1;
  private fireLast = { x: 0, y: 0 };
  private tdx = 0;
  private tdy = 0;
  private padPrev: boolean[] = [];
  /** layout of the last controller used, for button names on screen */
  padKind: PadKind = 'xbox';
  readonly touchLayer: HTMLDivElement;
  readonly deck: HTMLDivElement;
  upright = false;
  private stickBase: HTMLDivElement;
  private stickKnob: HTMLDivElement;
  private fireBtn: HTMLDivElement;
  readonly dashBtn: HTMLDivElement;
  readonly spellBtns: Record<'Arc' | 'Flare' | 'Over', HTMLDivElement>;
  topdown = false;
  private cursor = { x: 0, y: 0, seen: false };
  private aimStick: Stick | null = null;
  private aimBase: HTMLDivElement;
  private aimKnob: HTMLDivElement;
  onPause: () => void = () => {};
  onAny: () => void = () => {};

  constructor(
    private canvas: HTMLCanvasElement,
    public settings: Settings,
  ) {
    this.device = matchMedia('(pointer: coarse)').matches ? 'touch' : 'mouse';
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      this.edges.add(e.code);
      this.device = 'mouse';
      this.onAny();
      if (['Space', 'ArrowUp', 'ArrowDown', 'Tab'].includes(e.code)) e.preventDefault();
      if (e.code === 'Escape' || e.code === 'KeyP') this.onPause();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.mouseFire = false;
    });
    canvas.addEventListener('mousedown', (e) => {
      this.device = 'mouse';
      this.onAny();
      if (!this.enabled) return;
      this.cursor = { x: e.clientX, y: e.clientY, seen: true };
      if (!this.topdown && document.pointerLockElement !== canvas) this.lock();
      if (e.button === 0) this.mouseFire = true;
      if (e.button === 2) this.edges.add('Dash');
      if (e.button === 1) {
        e.preventDefault();
        this.edges.add('Flare');
      }
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseFire = false;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mousemove', (e) => {
      if (this.topdown) {
        this.cursor = { x: e.clientX, y: e.clientY, seen: true };
        return;
      }
      const locked = document.pointerLockElement === canvas;
      if (!locked && !(this.enabled && e.buttons !== 0)) return;
      if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
      this.mdx += e.movementX;
      this.mdy += e.movementY;
    });
    window.addEventListener('wheel', (e) => {
      if (document.pointerLockElement === canvas || (this.topdown && this.enabled)) this.wheel += Math.sign(e.deltaY);
    });
    document.addEventListener('pointerlockchange', () => {
      if (!this.topdown && document.pointerLockElement !== canvas && this.enabled && this.device === 'mouse') this.onPause();
    });

    const deck = document.createElement('div');
    deck.className = 'deck';
    deck.innerHTML = '<div class="well wmove"><i></i><span>MOVE</span></div><div class="well waim"><i></i><span>AIM</span></div>';
    document.body.appendChild(deck);
    this.deck = deck;
    const layer = document.createElement('div');
    layer.className = 'touch-layer';
    const base = document.createElement('div');
    base.className = 'stick-base';
    const knob = document.createElement('div');
    knob.className = 'stick-knob';
    base.appendChild(knob);
    const fire = document.createElement('div');
    fire.className = 'tbtn tfire';
    fire.innerHTML = '<span>FIRE</span>';
    const dash = document.createElement('div');
    dash.className = 'tbtn tdash';
    dash.setAttribute('aria-label', 'ROLL');
    dash.innerHTML = abilityIcon('roll');
    const spell = (cls: string, label: string, art: Ability) => {
      const b = document.createElement('div');
      b.className = 'tbtn tspell ' + cls;
      b.setAttribute('aria-label', label);
      b.innerHTML = abilityIcon(art);
      return b;
    };
    this.spellBtns = { Arc: spell('tarc', 'ARC', 'arc'), Flare: spell('tflare', 'FLARE', 'flare'), Over: spell('tover', 'OVERDRIVE', 'od') };
    const aimBase = document.createElement('div');
    aimBase.className = 'stick-base aim';
    const aimKnob = document.createElement('div');
    aimKnob.className = 'stick-knob';
    aimBase.appendChild(aimKnob);
    layer.append(base, aimBase, fire, dash, this.spellBtns.Arc, this.spellBtns.Flare, this.spellBtns.Over);
    document.body.appendChild(layer);
    this.aimBase = aimBase;
    this.aimKnob = aimKnob;
    this.touchLayer = layer;
    this.stickBase = base;
    this.stickKnob = knob;
    this.fireBtn = fire;
    this.dashBtn = dash;
    layer.addEventListener('pointerdown', (e) => this.tDown(e));
    layer.addEventListener('pointermove', (e) => this.tMove(e));
    layer.addEventListener('pointerup', (e) => this.tUp(e));
    layer.addEventListener('pointercancel', (e) => this.tUp(e));
  }

  lock() {
    if (this.device !== 'mouse' || this.topdown) return;
    const p = this.canvas.requestPointerLock?.({ unadjustedMovement: true } as never) as unknown as Promise<void> | undefined;
    if (p && typeof p.catch === 'function') p.catch(() => this.canvas.requestPointerLock?.());
  }

  unlock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    this.touchLayer.classList.toggle('on', on && this.device === 'touch');
    if (!on) {
      this.release();
      this.mouseFire = false;
    }
  }

  setUpright(on: boolean) {
    if (on === this.upright) return;
    this.upright = on;
    this.release();
  }

  private release() {
    this.stick = null;
    this.looks.clear();
    this.fireId = -1;
    this.fireBtn.classList.remove('down');
    this.stickBase.classList.remove('on');
    this.aimStick = null;
    this.aimBase.classList.remove('on');
    this.deck.classList.remove('move', 'aim');
  }

  private grab(e: PointerEvent, base: HTMLDivElement, knob: HTMLDivElement): Stick {
    const r = this.touchLayer.getBoundingClientRect();
    base.style.transform = `translate(${e.clientX - r.left}px, ${e.clientY - r.top}px)`;
    knob.style.transform = 'translate(0px, 0px)';
    base.classList.add('on');
    return { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: e.clientX, y: e.clientY, lx: r.left, ly: r.top };
  }

  private tDown(e: PointerEvent) {
    if (e.pointerType === 'mouse') return;
    e.preventDefault();
    if (this.device !== 'touch') {
      this.device = 'touch';
      this.touchLayer.classList.add('on');
    }
    this.onAny();
    const t = e.target as HTMLElement;
    this.touchLayer.setPointerCapture?.(e.pointerId);
    if (t.closest('.tfire')) {
      this.fireId = e.pointerId;
      this.fireLast = { x: e.clientX, y: e.clientY };
      this.fireBtn.classList.add('down');
      return;
    }
    if (t.closest('.tdash')) {
      this.edges.add('Dash');
      this.dashBtn.classList.add('down');
      setTimeout(() => this.dashBtn.classList.remove('down'), 140);
      return;
    }
    for (const k of ['Arc', 'Flare', 'Over'] as const) {
      const b = this.spellBtns[k];
      if (!t.closest('.t' + k.toLowerCase())) continue;
      this.edges.add(k);
      b.classList.add('down');
      setTimeout(() => b.classList.remove('down'), 140);
      return;
    }
    const w = window.innerWidth;
    if (e.clientX < w * (this.upright ? 0.5 : 0.42) && !this.stick) {
      this.stick = this.grab(e, this.stickBase, this.stickKnob);
      this.deck.classList.add('move');
    } else if (this.topdown) {
      if (!this.aimStick) {
        this.aimStick = this.grab(e, this.aimBase, this.aimKnob);
        this.deck.classList.add('aim');
      }
    } else {
      this.looks.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
  }

  private tMove(e: PointerEvent) {
    if (e.pointerType === 'mouse') return;
    if (this.stick && e.pointerId === this.stick.id) {
      const R = 56;
      let dx = e.clientX - this.stick.ox;
      let dy = e.clientY - this.stick.oy;
      const l = Math.hypot(dx, dy);
      if (l > R * 1.6) {
        const k = (l - R * 1.6) / l;
        this.stick.ox += dx * k;
        this.stick.oy += dy * k;
        this.stickBase.style.transform = `translate(${this.stick.ox - this.stick.lx}px, ${this.stick.oy - this.stick.ly}px)`;
        dx = e.clientX - this.stick.ox;
        dy = e.clientY - this.stick.oy;
      }
      this.stick.x = e.clientX;
      this.stick.y = e.clientY;
      const kl = Math.min(1, Math.hypot(dx, dy) / R);
      const a = Math.atan2(dy, dx);
      this.stickKnob.style.transform = `translate(${Math.cos(a) * kl * R}px, ${Math.sin(a) * kl * R}px)`;
      return;
    }
    if (this.aimStick && e.pointerId === this.aimStick.id) {
      const R = 56;
      const st = this.aimStick;
      let dx = e.clientX - st.ox;
      let dy = e.clientY - st.oy;
      const l = Math.hypot(dx, dy);
      if (l > R * 1.6) {
        const k = (l - R * 1.6) / l;
        st.ox += dx * k;
        st.oy += dy * k;
        this.aimBase.style.transform = `translate(${st.ox - st.lx}px, ${st.oy - st.ly}px)`;
        dx = e.clientX - st.ox;
        dy = e.clientY - st.oy;
      }
      st.x = e.clientX;
      st.y = e.clientY;
      const kl = Math.min(1, Math.hypot(dx, dy) / R);
      const a = Math.atan2(dy, dx);
      this.aimKnob.style.transform = `translate(${Math.cos(a) * kl * R}px, ${Math.sin(a) * kl * R}px)`;
      return;
    }
    if (e.pointerId === this.fireId) {
      this.tdx += e.clientX - this.fireLast.x;
      this.tdy += e.clientY - this.fireLast.y;
      this.fireLast = { x: e.clientX, y: e.clientY };
      return;
    }
    const l = this.looks.get(e.pointerId);
    if (l) {
      this.tdx += e.clientX - l.x;
      this.tdy += e.clientY - l.y;
      l.x = e.clientX;
      l.y = e.clientY;
    }
  }

  private tUp(e: PointerEvent) {
    if (this.stick && e.pointerId === this.stick.id) {
      this.stick = null;
      this.stickBase.classList.remove('on');
      this.deck.classList.remove('move');
    }
    if (this.aimStick && e.pointerId === this.aimStick.id) {
      this.aimStick = null;
      this.aimBase.classList.remove('on');
      this.deck.classList.remove('aim');
    }
    if (e.pointerId === this.fireId) {
      this.fireId = -1;
      this.fireBtn.classList.remove('down');
    }
    this.looks.delete(e.pointerId);
  }

  private took(code: string) {
    if (this.edges.has(code)) {
      this.edges.delete(code);
      return true;
    }
    return false;
  }

  pressed(code: string) {
    return this.took(code);
  }

  frame(dt: number): GameInput {
    const s = this.settings;
    const k = this.keys;
    let mx = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    let my = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const inv = s.invertY ? -1 : 1;
    const ms = 0.0021 * s.sens;
    let dyaw = this.mdx * ms;
    let dpitch = this.mdy * ms * inv;
    this.mdx = this.mdy = 0;
    let fire = this.mouseFire;
    let dash = this.took('ShiftLeft') || this.took('ShiftRight') || this.took('Space') || this.took('Dash');
    let reload = this.took('KeyR');
    let weapon: GunId | null = this.pickedGun;
    this.pickedGun = null;
    let slot = 0;
    for (let n = 1; n <= GUN_SLOTS; n++) if (this.took(`Digit${n}`) || this.took(`Numpad${n}`)) slot = n;
    let cycle = this.wheel !== 0 ? Math.sign(this.wheel) : 0;
    this.wheel = 0;
    let arc = this.took('KeyQ') || this.took('Arc');
    let flare = this.took('KeyE') || this.took('Flare');
    let over = this.took('KeyF') || this.took('Over');
    let market = this.took('KeyB') || this.took('Market');

    if (this.stick) {
      const R = 56;
      const dx = (this.stick.x - this.stick.ox) / R;
      const dy = (this.stick.y - this.stick.oy) / R;
      const l = Math.hypot(dx, dy);
      if (l > 0.12) {
        const kk = Math.min(1, (l - 0.12) / 0.78) / l;
        mx += dx * kk;
        my -= dy * kk;
      }
    }
    if (this.tdx || this.tdy) {
      const v = Math.hypot(this.tdx, this.tdy) / Math.max(dt, 1 / 120) / 1000;
      const acc = 1 + Math.min(1.6, v * 0.9);
      const ts = 0.0052 * s.touchSens * acc;
      dyaw += this.tdx * ts;
      dpitch += this.tdy * ts * 0.85 * inv;
      this.tdx = this.tdy = 0;
    }
    if (this.fireId >= 0) fire = true;
    let aim: Aim | null = null;
    if (this.topdown) {
      dyaw = dpitch = 0;
      if (this.device === 'mouse' && this.cursor.seen) aim = { kind: 'point', x: this.cursor.x, y: this.cursor.y };
      if (this.aimStick) {
        const st = this.aimStick;
        const dx = (st.x - st.ox) / 56;
        const dy = (st.y - st.oy) / 56;
        if (Math.hypot(dx, dy) > 0.25) {
          aim = { kind: 'dir', x: dx, y: -dy };
          fire = true;
        }
      }
    }

    let padUsed = false;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const gp of pads) {
      if (!gp || !gp.connected) continue;
      const pad = readPad(gp);
      const ax = (i: number) => {
        const v = pad.a[i] ?? 0;
        return Math.abs(v) < 0.14 ? 0 : (v - Math.sign(v) * 0.14) / 0.86;
      };
      const btn = (i: number) => !!pad.b[i];
      const edge = (i: number) => btn(i) && !this.padPrev[i];
      const lx = ax(0);
      const ly = ax(1);
      const rx = ax(2);
      const ry = ax(3);
      if (lx || ly || rx || ry || pad.b.some((b) => b)) {
        padUsed = true;
        this.padKind = pad.kind;
      }
      mx += lx;
      my -= ly;
      if (this.topdown) {
        if (Math.hypot(rx, ry) > 0.3) aim = { kind: 'dir', x: rx, y: -ry };
      } else {
        const curve = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), 1.8);
        const ps = 3.2 * s.padSens * dt;
        dyaw += curve(rx) * ps;
        dpitch += curve(ry) * ps * 0.75 * inv;
      }
      if (btn(7)) fire = true;
      if (edge(0) || edge(6) || edge(10)) dash = true;
      if (edge(2)) reload = true;
      if (edge(3) || edge(15)) cycle = 1;
      if (edge(14)) cycle = -1;
      if (edge(4)) arc = true;
      if (edge(5)) flare = true;
      if (edge(1)) over = true;
      if (edge(12) || edge(8)) market = true;
      if (edge(9)) this.onPause();
      this.padPrev = pad.b.slice();
      break;
    }
    if (padUsed) {
      if (this.device !== 'pad') this.onAny();
      this.device = 'pad';
      this.touchLayer.classList.remove('on');
    }
    const l = Math.hypot(mx, my);
    if (l > 1) {
      mx /= l;
      my /= l;
    }
    const assist = !s.assist ? 0 : this.device === 'touch' ? 1 : this.device === 'pad' ? 0.75 : 0;
    return {
      mx,
      my,
      dyaw,
      dpitch,
      dash,
      fire,
      reload,
      weapon,
      cycle,
      slot,
      arc,
      flare,
      over,
      market,
      assist,
      autoFire: this.device === 'touch' && s.autoFire && !this.topdown,
      aim,
    };
  }

  cursorAt(): { x: number; y: number } | null {
    return this.cursor.seen ? { x: this.cursor.x, y: this.cursor.y } : null;
  }

  queue(code: string) {
    this.edges.add(code);
  }

  private pickedGun: GunId | null = null;
  /** Select one exact gun (tapping its chip on the HUD). */
  pickGun(g: GunId) {
    this.pickedGun = g;
  }

  reset() {
    this.edges.clear();
    this.mdx = this.mdy = 0;
    this.tdx = this.tdy = 0;
    this.wheel = 0;
  }
}

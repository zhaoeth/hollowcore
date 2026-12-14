import { FOE_CLASS, FOE_CLASS_NAME, GUN_KEYS, GUN_ORDER, GUNS, STRONG_VS, UPGRADE_NAME, gunVs } from '../data/defs';
import { FLOORS } from '../data/themes';
import { ARC_CD, FLARE_CD, PICK_TEXT, type Game, type GameEvent } from '../game/game';
import type { Faces } from '../render/assets';
import { C, CELL } from '../world/types';
import { abilityIcon } from './art';

const h = (html: string) => {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild as HTMLElement;
};

const SHORT: Record<string, string> = {
  hornet: 'HRN', viper: 'VPR', wasp: 'WSP', kestrel: 'KST', uzi: 'UZI', hawk: 'HWK', burst: 'TLN', osprey: 'OSP', crossbow: 'XBW', breaker: 'BRK',
  tempest: 'TMP', lance: 'LNC', laser: 'LSR', flamer: 'FLM', paint: 'PNT', thumper: 'THM', mortar: 'MRT', comet: 'CMT',
};
const BOOST_CSS: Record<string, string> = { pRapid: '#ffc14d', pSpread: '#7dff9a', pVolt: '#7fd8ff', pBlaze: '#ff6a3d' };

type Banner = Extract<GameEvent, { type: 'banner' }>;
type Slot = { root: HTMLElement; key: HTMLElement; cdn: HTMLElement; k: number };

export class Hud {
  readonly root: HTMLElement;
  private el: Record<string, HTMLElement> = {};
  private slots: Slot[] = [];
  private face: CanvasRenderingContext2D;
  private faceAnim = 'idle';
  private faceT = 0;
  private faceHold = 0;
  private radar: CanvasRenderingContext2D;
  private radarSize = 0;
  private lastHp = 100;
  private banners: Banner[] = [];
  private bannerT = 0;
  private radioT = 0;
  private hitT = 0;
  device: 'mouse' | 'touch' | 'pad' = 'mouse';
  padKind: 'xbox' | 'ps' = 'xbox';
  onReload: () => void = () => {};
  onGun: (i: number) => void = () => {};
  onMarket: () => void = () => {};
  onPause: () => void = () => {};

  constructor(private faces: Faces | null) {
    const root = h(`
      <div class="hud">
        <div class="where">
          <div class="floor num">B1</div>
          <div class="zone"><span class="tag zname">DROWNED MARKET</span><span class="obj">FIND THE LIFT DOWN</span><span class="scoreline"><span class="tag">SCORE</span><span class="num score">000000</span><span class="tag">¤</span><span class="num credits">0</span></span></div>
        </div>
        <div class="panel radar"><canvas></canvas><span class="north">N</span></div>
        <div class="mprompt"><span class="mk">B</span><span>BLACK MARKET</span></div>
        <div class="panel pausebtn"><i></i><i></i></div>
        <div class="lockinfo panel"></div>
        <div class="bossbar"><div class="nm"><span class="tag bname">MATRIARCH ECHO</span><span class="tag bpct"></span></div><div class="track"><i></i></div></div>
        <div class="vitals">
          <div class="panel portrait"><canvas width="160" height="160"></canvas></div>
          <div class="panel bars">
            <div class="bar-row hpr"><span class="tag">HP</span><div class="bar hp"><b></b><i></i></div><span class="num hpn">100</span></div>
            <div class="bar-row arr"><span class="tag">AR</span><div class="bar armor"><i></i></div><span class="num arn">0</span></div>
            <div class="dashline"><span></span><span></span><span></span><span></span><span></span><span></span></div>
          </div>
          <div class="skills">
            <div class="skill arc"><div class="ico">${abilityIcon('arc')}<b class="cdn"></b><span class="key">Q</span></div><span class="nm">ARC</span></div>
            <div class="skill flare"><div class="ico">${abilityIcon('flare')}<b class="cdn"></b><span class="key">E</span></div><span class="nm">FLARE</span></div>
            <div class="skill od"><div class="ico">${abilityIcon('od')}<b class="cdn"></b><span class="key">F</span></div><span class="nm">OVERDRIVE</span></div>
          </div>
        </div>
        <div class="chainbox"><span class="num cn">×2</span><span class="tag">CHAIN</span><div class="ct"><i></i></div></div>
        <div class="panel arms">
          <div class="boost"><span class="tag bn"></span><div class="bt"><i></i></div></div>
          <div class="gun"><span class="idx">01</span><span class="name">HORNET</span></div>
          <div class="vs"></div>
          <div class="ammo"><span class="num mag">12</span><span class="num res">∞</span></div>
          <div class="reloading"></div>
          <div class="chips"></div>
        </div>
        <div class="dock"></div>
        <div class="radio panel"><span class="who">OPERATOR</span><span class="line"></span></div>
        <div class="cross"><i></i><i></i><i></i><i></i></div>
        <div class="hitmark"><i></i><i></i><i></i><i></i></div>
        <div class="dmgdir"><i></i></div>
        <div class="banner"><span class="title"></span><span class="sub"></span><span class="rule"></span></div>
        <div class="feed"></div>
      </div>`);
    document.body.appendChild(root);
    this.root = root;
    const q = (s: string) => root.querySelector(s) as HTMLElement;
    this.el = {
      floor: q('.where .floor'),
      zone: q('.where .zname'),
      obj: q('.where .obj'),
      lock: q('.lockinfo'),
      boss: q('.bossbar'),
      bossName: q('.bossbar .bname'),
      bossPct: q('.bossbar .bpct'),
      bossFill: q('.bossbar .track i'),
      vitals: q('.vitals'),
      portrait: q('.portrait'),
      hpFill: q('.bar.hp i'),
      hpLag: q('.bar.hp b'),
      hpNum: q('.hpn'),
      arFill: q('.bar.armor i'),
      arNum: q('.arn'),
      dash: q('.dashline'),
      arms: q('.arms'),
      gunIdx: q('.arms .gun .idx'),
      gunName: q('.arms .gun .name'),
      vs: q('.arms .vs'),
      mag: q('.arms .mag'),
      res: q('.arms .res'),
      reloading: q('.arms .reloading'),
      chips: q('.chips'),
      dock: q('.dock'),
      radio: q('.radio'),
      radioWho: q('.radio .who'),
      radioLine: q('.radio .line'),
      cross: q('.cross'),
      hit: q('.hitmark'),
      dmg: q('.dmgdir'),
      banner: q('.banner'),
      feed: q('.feed'),
      north: q('.radar .north'),
      score: q('.where .score'),
      credits: q('.where .credits'),
      mprompt: q('.mprompt'),
      mkey: q('.mprompt .mk'),
      chain: q('.chainbox'),
      chainN: q('.chainbox .cn'),
      chainBar: q('.chainbox .ct i'),
      boost: q('.arms .boost'),
      boostName: q('.arms .boost .bn'),
      boostBar: q('.arms .boost .bt i'),
    };
    this.slots = ['arc', 'flare', 'od'].map((s) => {
      const root = q(`.skill.${s}`);
      return { root, key: root.querySelector('.key') as HTMLElement, cdn: root.querySelector('.cdn') as HTMLElement, k: -1 };
    });
    this.face = (q('.portrait canvas') as HTMLCanvasElement).getContext('2d')!;
    this.radar = (q('.radar canvas') as HTMLCanvasElement).getContext('2d')!;
    GUN_ORDER.forEach((g, i) => {
      const c = document.createElement('span');
      c.className = 'chip';
      c.dataset.gun = g;
      c.textContent = `${GUN_KEYS[i].label} ${SHORT[g]}`;
      c.title = `${GUNS[g].name} · ${GUNS[g].type}`;
      c.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        this.onGun(i);
      });
      this.el.chips.appendChild(c);
    });
    this.el.mprompt.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      this.onMarket();
    });
    q('.arms').addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('.chip')) return;
      this.onReload();
    });
    q('.pausebtn').addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      this.onPause();
    });
  }

  reticle(at: { x: number; y: number } | null, on: boolean) {
    const el = this.el;
    const vis = on && !!at;
    el.cross.style.visibility = vis ? 'visible' : 'hidden';
    if (!at) return;
    for (const e of [el.cross, el.hit]) {
      e.style.left = `${at.x.toFixed(1)}px`;
      e.style.top = `${at.y.toFixed(1)}px`;
    }
  }

  show(on: boolean) {
    this.root.classList.toggle('on', on);
  }

  setUpright(on: boolean) {
    const home = on ? this.el.dock : this.el.arms;
    if (this.el.chips.parentElement !== home) home.appendChild(this.el.chips);
  }

  radio(who: string, text: string, dur: number) {
    this.el.radioWho.textContent = who;
    this.el.radioLine.textContent = text;
    this.el.radio.classList.toggle('self', who !== 'OPERATOR');
    this.el.radio.classList.add('on');
    this.radioT = dur + 0.5;
  }

  radioOff() {
    this.radioT = 0;
    this.el.radio.classList.remove('on');
  }

  event(e: GameEvent) {
    switch (e.type) {
      case 'banner':
        this.banners.push(e);
        break;
      case 'hit': {
        const m = this.el.hit;
        m.classList.remove('show', 'kill');
        void m.offsetWidth;
        m.classList.add('show');
        if (e.kill) {
          m.classList.add('kill');
          if (Math.random() < 0.3 && this.faceAnim !== 'hurt') this.setFace('grin', 0.9);
        }
        break;
      }
      case 'hurt': {
        const d = this.el.dmg;
        d.style.transform = `rotate(${-e.dir}rad)`;
        d.classList.remove('show');
        void d.offsetWidth;
        d.classList.add('show');
        this.setFace('hurt', 0.55);
        this.el.portrait.classList.add('hit');
        this.hitT = 0.16;
        break;
      }
      case 'chain': {
        const c = this.el.chain;
        c.classList.remove('bump');
        void c.offsetWidth;
        c.classList.add('bump');
        break;
      }
      case 'pickup': {
        const div = document.createElement('div');
        div.textContent = e.text;
        this.el.feed.appendChild(div);
        setTimeout(() => div.remove(), 2300);
        break;
      }
    }
  }

  private setFace(a: string, hold: number) {
    this.faceAnim = a;
    this.faceT = 0;
    this.faceHold = hold;
  }

  update(g: Game, dt: number, target: boolean) {
    const p = g.player;
    const el = this.el;
    el.floor.textContent = `B${g.depth}`;
    el.zone.textContent = `${g.theme.name}  ${g.depth}/${FLOORS}`;
    el.obj.textContent = g.objective.toUpperCase();
    const hpk = Math.max(0, p.hp / p.maxHp);
    el.hpFill.style.width = `${hpk * 100}%`;
    el.hpLag.style.width = `${Math.max(0, this.lastHp / p.maxHp) * 100}%`;
    this.lastHp = p.hp;
    el.hpNum.textContent = String(Math.ceil(p.hp));
    el.arFill.style.width = `${Math.min(100, p.armor)}%`;
    el.arNum.textContent = String(Math.ceil(p.armor));
    el.vitals.classList.toggle('low', hpk < 0.3);
    el.dash.classList.toggle('ready', p.dashCd <= 0);
    const keys = this.device !== 'pad' ? ['Q', 'E', 'F'] : this.padKind === 'ps' ? ['L1', 'R1', '○'] : ['LB', 'RB', 'B'];
    const cds = [Math.max(0, g.arcCd), Math.max(0, g.flareCd), 0];
    const ks = [1 - cds[0] / ARC_CD, 1 - cds[1] / FLARE_CD, g.od];
    this.slots.forEach((s, i) => {
      if (s.key.textContent !== keys[i]) s.key.textContent = keys[i];
      const t = cds[i] > 0 ? String(Math.ceil(cds[i])) : '';
      if (s.cdn.textContent !== t) s.cdn.textContent = t;
      const k = ks[i] >= 1 ? 1 : Math.floor(Math.max(0, ks[i]) * 400) / 400;
      if (k === s.k) return;
      s.k = k;
      s.root.style.setProperty('--k', String(k));
      s.root.classList.toggle('ready', k >= 1);
    });
    el.score.textContent = String(g.score).padStart(6, '0');
    const cr = String(p.credits);
    if (el.credits.textContent !== cr) {
      el.credits.textContent = cr;
      el.credits.classList.remove('pop');
      void el.credits.offsetWidth;
      el.credits.classList.add('pop');
    }
    el.mprompt.classList.toggle('on', g.nearMarket && p.alive);
    const mk = this.device === 'touch' ? 'TAP' : this.device === 'pad' ? (this.padKind === 'ps' ? 'D-PAD ▲' : 'D-PAD ▲') : 'B';
    if (el.mkey.textContent !== mk) el.mkey.textContent = mk;
    const chainOn = g.chain >= 2 && g.chainT > 0;
    el.chain.classList.toggle('on', chainOn);
    if (chainOn) {
      el.chainN.textContent = `×${g.chain}`;
      el.chainBar.style.width = `${(g.chainT / 2.8) * 100}%`;
    }
    el.boost.classList.toggle('on', !!g.boost);
    if (g.boost) {
      el.boostName.textContent = PICK_TEXT[g.boost];
      el.boostBar.style.width = `${(g.boostT / 12) * 100}%`;
      el.boost.style.setProperty('--bc', BOOST_CSS[g.boost]);
    }
    if (this.hitT > 0) {
      this.hitT -= dt;
      if (this.hitT <= 0) el.portrait.classList.remove('hit');
    }
    const gd = GUNS[p.gun];
    el.gunIdx.textContent = String(GUN_ORDER.indexOf(p.gun) + 1).padStart(2, '0');
    const gname = gd.name + (p.gunLvl[p.gun] ? ' ' + UPGRADE_NAME[p.gunLvl[p.gun]] : '');
    if (el.gunName.textContent !== gname) el.gunName.textContent = gname;
    // matchup: against the monster being aimed at, or what this gun is good against
    const aimed = g.target && g.target.alive ? g.target : null;
    const vs = aimed ? gunVs(p.gun, aimed.kind) : 1;
    const vsText = aimed && vs > 1 ? `▲ EFFECTIVE VS ${FOE_CLASS_NAME[FOE_CLASS[aimed.kind]]}` : aimed && vs < 1 ? `▼ WEAK VS ${FOE_CLASS_NAME[FOE_CLASS[aimed.kind]]}` : 'STRONG VS ' + STRONG_VS[p.gun].map((c) => FOE_CLASS_NAME[c]).join(' · ');
    if (el.vs.textContent !== vsText) el.vs.textContent = vsText;
    el.vs.classList.toggle('good', vs > 1);
    el.vs.classList.toggle('bad', vs < 1);
    el.mag.textContent = String(p.mag[p.gun]);
    const res = p.reserve(p.gun);
    el.res.textContent = res === Infinity ? '∞' : String(res);
    el.arms.classList.toggle('empty', p.mag[p.gun] === 0);
    el.reloading.textContent = p.gunState === 'reload' ? 'RELOADING' : p.mag[p.gun] === 0 && res === 0 ? 'NO AMMO' : '';
    for (const c of Array.from(el.chips.children) as HTMLElement[]) {
      const gid = c.dataset.gun as keyof typeof GUNS;
      c.classList.toggle('own', p.guns.has(gid));
      c.classList.toggle('none', !p.guns.has(gid));
      c.classList.toggle('on', p.gun === gid);
    }
    el.cross.classList.toggle('target', target);
    const lock = g.lockInfo();
    if (lock && !g.boss?.alive) {
      el.lock.classList.add('on');
      const blitz = g.blitzLeft();
      const foes = `${lock.left} HOSTILE${lock.left === 1 ? '' : 'S'}`;
      if (lock.hold) el.lock.textContent = `${lock.hold.label}  ·  ${Math.floor(lock.hold.k * 100)}%  ·  ${lock.hold.inside ? foes : 'GET BACK IN THE RING'}`;
      else el.lock.textContent = `LOCKDOWN  ·  WAVE ${lock.wave}/${lock.waves}  ·  ${foes}${blitz > 0 ? `  ·  BLITZ ${Math.ceil(blitz)} S` : ''}`;
      el.lock.classList.toggle('hurry', lock.hold ? !lock.hold.inside : blitz > 0 && blitz < 8);
    } else el.lock.classList.remove('on');
    const b = g.boss;
    const bossOn = !!b && b.alive && b.awake;
    const champ = bossOn ? null : g.foes.find((f) => f.champion && f.alive && f.state !== 'spawn' && f.awake);
    el.boss.classList.toggle('on', bossOn || !!champ);
    const big = bossOn ? b : champ;
    if (big) {
      const k = Math.max(0, big.hp / big.maxHp);
      el.bossFill.style.width = `${k * 100}%`;
      el.bossName.textContent = bossOn ? (g.depth >= FLOORS ? 'THE MATRIARCH' : 'MATRIARCH ECHO') : big.title || `CHAMPION  ${big.kind.toUpperCase()}`;
      el.bossPct.textContent = `${Math.ceil(k * 100)}%`;
    }
    if (this.radioT > 0) {
      this.radioT -= dt;
      if (this.radioT <= 0) el.radio.classList.remove('on');
    }
    this.bannerT -= dt;
    if (this.bannerT <= 0 && this.banners.length) {
      const e = this.banners.shift()!;
      const bn = el.banner;
      (bn.querySelector('.title') as HTMLElement).textContent = e.title;
      (bn.querySelector('.sub') as HTMLElement).textContent = e.sub ?? '';
      bn.className = 'banner ' + e.tone;
      void bn.offsetWidth;
      bn.classList.add('show');
      this.bannerT = this.banners.length ? 1.4 : 2.0;
    }
    this.drawFace(g, dt);
    this.drawRadar(g);
  }

  private drawFace(g: Game, dt: number) {
    const F = this.faces;
    if (!F) return;
    const p = g.player;
    this.faceT += dt;
    this.faceHold -= dt;
    if (this.faceHold <= 0) {
      const want = p.hp < p.maxHp * 0.3 ? 'low' : 'idle';
      if (this.faceAnim !== want) this.setFace(want, 0);
    }
    const frames = F.anims[this.faceAnim] ?? F.anims.idle;
    let i: number;
    if (this.faceAnim === 'idle' || this.faceAnim === 'low') {
      const cyc = this.faceT * (this.faceAnim === 'low' ? 3 : 1.6);
      i = Math.floor(cyc) % frames.length;
    } else i = Math.min(frames.length - 1, Math.floor(this.faceT * 12));
    const idx = frames[i];
    const c = this.face;
    const s = F.cell;
    c.clearRect(0, 0, 160, 160);
    c.drawImage(F.image, (idx % F.cols) * s, Math.floor(idx / F.cols) * s, s, s, 0, 0, 160, 160);
    if (!p.alive) {
      c.fillStyle = 'rgba(255,60,80,0.35)';
      c.fillRect(0, 0, 160, 160);
    }
  }

  private drawRadar(g: Game) {
    const cv = this.radar.canvas;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const size = Math.round(cv.clientWidth * dpr);
    if (size !== this.radarSize && size > 0) {
      cv.width = cv.height = size;
      this.radarSize = size;
    }
    const c = this.radar;
    const S = this.radarSize;
    if (!S) return;
    const lv = g.level;
    const p = g.player;
    const range = 22;
    const k = S / 2 / range;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, S, S);
    c.save();
    c.translate(S / 2, S / 2);
    c.rotate(p.yaw);
    c.scale(k, k);
    c.translate(-p.x, -p.z);
    const cx0 = Math.floor((p.x - range * 1.5) / CELL);
    const cx1 = Math.floor((p.x + range * 1.5) / CELL);
    const cz0 = Math.floor((p.z - range * 1.5) / CELL);
    const cz1 = Math.floor((p.z + range * 1.5) / CELL);
    c.fillStyle = 'rgba(134,255,190,0.10)';
    for (let z = cz0; z <= cz1; z++) {
      for (let x = cx0; x <= cx1; x++) {
        if (!lv.inBounds(x, z)) continue;
        const q = lv.idx(x, z);
        if (!lv.seen[q]) continue;
        const cl = lv.cell[q];
        if (cl === C.Open || cl === C.Door) c.fillRect(x * CELL, z * CELL, CELL + 0.05, CELL + 0.05);
        else if (cl === C.Block) {
          c.fillStyle = 'rgba(134,255,190,0.22)';
          c.fillRect(x * CELL + 0.3, z * CELL + 0.3, CELL - 0.6, CELL - 0.6);
          c.fillStyle = 'rgba(134,255,190,0.10)';
        }
      }
    }
    c.strokeStyle = 'rgba(134,255,190,0.75)';
    c.lineWidth = 1.2 / k;
    c.beginPath();
    const solid = (xx: number, zz: number) => !lv.inBounds(xx, zz) || lv.cell[lv.idx(xx, zz)] === C.Solid;
    for (let z = cz0; z <= cz1; z++) {
      for (let x = cx0; x <= cx1; x++) {
        if (!lv.inBounds(x, z)) continue;
        const q = lv.idx(x, z);
        if (!lv.seen[q] || !(lv.cell[q] === C.Open || lv.cell[q] === C.Door)) continue;
        if (solid(x - 1, z)) {
          c.moveTo(x * CELL, z * CELL);
          c.lineTo(x * CELL, (z + 1) * CELL);
        }
        if (solid(x + 1, z)) {
          c.moveTo((x + 1) * CELL, z * CELL);
          c.lineTo((x + 1) * CELL, (z + 1) * CELL);
        }
        if (solid(x, z - 1)) {
          c.moveTo(x * CELL, z * CELL);
          c.lineTo((x + 1) * CELL, z * CELL);
        }
        if (solid(x, z + 1)) {
          c.moveTo(x * CELL, (z + 1) * CELL);
          c.lineTo((x + 1) * CELL, (z + 1) * CELL);
        }
      }
    }
    c.stroke();
    for (const d of g.plan.doors) {
      if (!lv.seen[lv.idx(d.cx, d.cz)]) continue;
      const lift = (d as { lift?: string }).lift;
      c.fillStyle = lift === 'exit' ? (d.locked ? 'rgba(255,84,104,0.9)' : '#86ffbe') : d.locked ? '#ff5468' : d.open > 0.5 ? 'rgba(255,181,77,0.4)' : '#ffb54d';
      const mx = (d.cx + 0.5) * CELL;
      const mz = (d.cz + 0.5) * CELL;
      if (d.axis === 'x') c.fillRect(d.cx * CELL, mz - 0.25, CELL, 0.5);
      else c.fillRect(mx - 0.25, d.cz * CELL, 0.5, CELL);
    }
    for (const f of g.foes) {
      if (!f.alive || f.state === 'spawn') continue;
      if (!f.awake && !lv.seen[lv.idxAt(f.x, f.z)]) continue;
      if (Math.abs(f.x - p.x) > range * 1.5 || Math.abs(f.z - p.z) > range * 1.5) continue;
      c.fillStyle = f.awake ? (f.kind === 'matriarch' ? '#ff5468' : '#ff6a7a') : 'rgba(255,106,122,0.45)';
      const r = f.kind === 'matriarch' ? 1.4 : f.kind === 'ox' ? 0.9 : 0.6;
      c.beginPath();
      c.arc(f.x, f.z, r, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
    // objectives: a diamond where they are, or a pip on the rim pointing the way when they are off the map
    const cs = Math.cos(p.yaw);
    const sn = Math.sin(p.yaw);
    const rim = S * 0.455;
    const pulse = 0.75 + 0.25 * Math.sin(performance.now() / 180);
    for (const m of g.markers()) {
      const dx = (m.x - p.x) * k;
      const dz = (m.z - p.z) * k;
      let sx = dx * cs - dz * sn;
      let sy = dx * sn + dz * cs;
      const d = Math.hypot(sx, sy);
      const off = d > rim;
      if (off) {
        sx *= rim / d;
        sy *= rim / d;
      }
      c.save();
      c.translate(S / 2 + sx, S / 2 + sy);
      c.fillStyle = m.col;
      c.globalAlpha = pulse;
      const u = (off ? 3.2 : 4.2) * dpr;
      c.beginPath();
      if (off) {
        c.rotate(Math.atan2(sy, sx));
        c.moveTo(u * 1.5, 0);
        c.lineTo(-u, u);
        c.lineTo(-u, -u);
      } else {
        c.moveTo(0, -u);
        c.lineTo(u, 0);
        c.lineTo(0, u);
        c.lineTo(-u, 0);
      }
      c.closePath();
      c.fill();
      c.restore();
    }
    c.fillStyle = '#e9f4ec';
    c.beginPath();
    c.moveTo(S / 2, S / 2 - 6 * dpr);
    c.lineTo(S / 2 + 4.5 * dpr, S / 2 + 5 * dpr);
    c.lineTo(S / 2, S / 2 + 2.5 * dpr);
    c.lineTo(S / 2 - 4.5 * dpr, S / 2 + 5 * dpr);
    c.closePath();
    c.fill();
    const n = this.el.north.style;
    n.left = `${50 + 41 * Math.sin(p.yaw)}%`;
    n.top = `${50 - 41 * Math.cos(p.yaw)}%`;
    n.bottom = 'auto';
    n.transform = 'translate(-50%, -50%)';
    c.strokeStyle = 'rgba(134,255,190,0.12)';
    c.lineWidth = 1;
    c.beginPath();
    c.arc(S / 2, S / 2, S * 0.25, 0, Math.PI * 2);
    c.stroke();
  }
}

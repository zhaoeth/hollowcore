import { readPad } from '../input/pad';
import type { ImplantDef } from '../data/defs';
import { saveSettings, type Settings } from '../input/input';

export type ScreenId = 'loading' | 'title' | 'pause' | 'settings' | 'howto' | 'implant' | 'dead' | 'won' | 'market';

export interface MarketRow {
  id: string;
  name: string;
  kind: string;
  price: number;
  ok: boolean;
  tag?: string;
  sec?: string;
  sw?: [number, number, number] | 'rainbow';
}
export type MarketTab = 'buy' | 'sell' | 'upgrade' | 'style';
export interface MarketView {
  credits: number;
  buy: MarketRow[];
  sell: MarketRow[];
  upgrade: MarketRow[];
  style: MarketRow[];
}

const h = (html: string) => {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild as HTMLElement;
};

const btn = (label: string, act: string) => `<div class="btn" data-act="${act}"><span>${label}</span><i></i></div>`;

const MARK = `<svg class="emblem" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 3h28l9 9v33H15l-9-9z"/><path d="M24 11v19"/><path d="M19 25l5 5 5-5"/><path d="M15 38h18"/></svg>`;
const WORD = `<div class="wordmark">${MARK}<span>HOLLOWCORE</span></div>`;

const ICONS: Record<string, string> = {
  reflex: '<path d="M4 6l6 6-6 6"/><path d="M11 6l6 6-6 6"/><path d="M20 5v14"/>',
  frame: '<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/><path d="M12 8.5v7"/><path d="M8.5 12h7"/>',
  weave: '<path d="M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9z"/><path d="M12 3v18"/><path d="M4.2 7.5l15.6 9"/><path d="M19.8 7.5l-15.6 9"/>',
  target: '<circle cx="12" cy="12" r="6.5"/><path d="M12 2v5"/><path d="M12 17v5"/><path d="M2 12h5"/><path d="M17 12h5"/><path d="M12 11.2v1.6"/>',
  cycler: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 3.5v4h-4"/><path d="M12 8v4l3 2"/>',
  mags: '<path d="M8 3h7l2 18h-8z"/><path d="M9 7.5h7"/><path d="M9.3 11.5h7"/><path d="M9.6 15.5h7"/>',
  nanite: '<path d="M2 13h5l2.2-5 3.6 10 2.2-5H22"/>',
  leech: '<path d="M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z"/><path d="M12 11v6"/><path d="M9 14h6"/>',
  servo: '<path d="M3 8h8"/><path d="M1.5 12h9.5"/><path d="M3 16h8"/><path d="M14 6l6 6-6 6"/>',
  scav: '<path d="M4 8l8-4 8 4v8.5l-8 4-8-4z"/><path d="M4 8l8 4 8-4"/><path d="M12 12v8.5"/>',
};
const icon = (id: string) => `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square">${ICONS[id] ?? ICONS.target}</svg>`;

interface Row {
  label: HTMLElement;
  adjust: (dir: number) => void;
}

export interface RunStats {
  kills: number;
  shots: number;
  hits: number;
  time: number;
  damage: number;
  floors: number;
}

export class Screens {
  current: ScreenId | null = null;
  private els = new Map<ScreenId, HTMLElement>();
  private focus = 0;
  private back: ScreenId | null = null;
  private rows: Row[] = [];
  private padPrev: boolean[] = [];
  private padRepeat = 0;
  private shownAt = 0;
  onAct: (act: string) => void = () => {};
  onSettings: (s: Settings) => void = () => {};
  onSound: (name: string) => void = () => {};
  private implantPick: ((id: string) => void) | null = null;

  constructor(
    private settings: Settings,
    titleArt: string,
    private readonly topdown = true,
  ) {
    this.add(
      'loading',
      `<div class="screen" id="loading">${WORD}<div class="bar panel"><i style="width:0%"></i></div><div class="what">LOADING</div></div>`,
    );
    this.add(
      'title',
      `<div class="screen" id="title">
        <div class="art" style="background-image:url('${titleArt}')"></div><div class="shade"></div><div class="grain"></div>
        <div class="logo">${WORD}<div class="line">NINE FLOORS DOWN · ONE CORE · NO WAY BACK UP</div></div>
        <div class="menu">${btn('DESCEND', 'start')}${btn('SETTINGS', 'settings')}${btn('HOW TO PLAY', 'howto')}</div>
        <div class="hint">Clear the lockdowns, find the lift, go deeper. Every floor is new.</div>
      </div>`,
    );
    this.add(
      'pause',
      `<div class="screen" id="pause"><div class="eyebrow">RUN HELD</div><h2 class="head">PAUSED</h2>
        <div class="menu">${btn('RESUME', 'resume')}${btn('SETTINGS', 'settings')}${btn('HOW TO PLAY', 'howto')}${btn('QUIT TO TITLE', 'quit')}</div></div>`,
    );
    this.add(
      'market',
      `<div class="screen" id="market"><h2 class="head">BLACK MARKET</h2><div class="mkwallet">¤ <b>0</b></div>
        <div class="mktabs"></div><div class="mklist"></div>
        <div class="mkmsg"></div><div class="menu">${btn('LEAVE', 'mk_leave')}</div></div>`,
    );
    this.add('settings', `<div class="screen" id="settings"><h2 class="head">SETTINGS</h2><div class="settings"></div><div class="menu">${btn('BACK', 'back')}</div></div>`);
    const controls = this.topdown
      ? `<span>TOUCH</span><span>Left thumb: move. Right thumb: drag to aim and fire.</span>
          <span></span><span>ROLL dodges · ARC, FLARE and OD cast · tap the gun panel to reload, its numbers to swap guns</span>
          <span class="kb">KEYBOARD</span><span class="kb">WASD move · aim with the mouse · click fire · Shift, Space or right click roll</span>
          <span class="kb"></span><span class="kb">Q arc · E flare · F overdrive · R reload · 1–7 pick a gun group (press again for the next gun in it) or wheel swaps guns · Esc pause · B black market (at the kiosk)</span>
          <span class="kb">XBOX PAD</span><span class="kb">Left stick move · right stick aim · RT fire · A or LT roll · X reload · Y or D-pad ◀ ▶ swap guns</span>
          <span class="kb"></span><span class="kb">LB arc · RB flare · B overdrive · Start pause · D-pad ▲ black market</span>
          <span class="kb">PS5 PAD</span><span class="kb">Left stick move · right stick aim · R2 fire · ✕ or L2 roll · □ reload · △ or D-pad ◀ ▶ swap guns</span>
          <span class="kb"></span><span class="kb">L1 arc · R1 flare · ○ overdrive · Options pause · D-pad ▲ black market</span>`
      : `<span>TOUCH</span><span>Left thumb: move. Right side: drag to look. FIRE: hold to shoot.</span>
          <span></span><span>ROLL dodges · ARC, FLARE and OD cast · tap the gun panel to reload, its numbers to swap guns</span>
          <span class="kb">KEYBOARD</span><span class="kb">WASD move · mouse look · click fire · Shift or Space roll</span>
          <span class="kb"></span><span class="kb">Q arc · E flare · F overdrive · R reload · 1–7 pick a gun group (press again for the next gun in it) or wheel swaps guns · Esc pause · B black market (at the kiosk)</span>
          <span class="kb">XBOX PAD</span><span class="kb">Sticks move and look · RT fire · A or LT roll · X reload · Y or D-pad ◀ ▶ swap guns</span>
          <span class="kb"></span><span class="kb">LB arc · RB flare · B overdrive · Start pause · D-pad ▲ black market</span>
          <span class="kb">PS5 PAD</span><span class="kb">Sticks move and look · R2 fire · ✕ or L2 roll · □ reload · △ or D-pad ◀ ▶ swap guns</span>
          <span class="kb"></span><span class="kb">L1 arc · R1 flare · ○ overdrive · Options pause · D-pad ▲ black market</span>`;
    this.add(
      'howto',
      `<div class="screen" id="howto"><h2 class="head">HOW TO PLAY</h2>
        <div class="howto">
          ${controls}
          <span>FIGHT</span><span>Enemy rounds are slow and bright: move through the gaps in a pattern.</span>
          <span></span><span>Roll through what you cannot dodge. Nothing touches you mid-roll.</span>
          <span></span><span>Pillars stop rounds, yours and theirs. Crates and racks do too, until they break. Red drums go up.</span>
          <span>SPELLS</span><span>ARC chains lightning through a pack. FLARE sets the floor alight where it lands.</span>
          <span></span><span>Kills fill OVERDRIVE, quick chains of kills faster. Let it go to clear every round and chain lightning through up to eight foes.</span>
          <span>THE DESCENT</span><span>Nine floors, new every descent. A sealed room opens when its waves are down.</span>
          <span></span><span>Clear the lift's room to bring it online. Some floors want more first: two generators powered, or the keycard a courier runs off with. The radar points the way.</span>
          <span></span><span>Stand in the ring to power a generator or charge an uplink. A vault's cache is an implant, if you can take its guard.</span>
          <span></span><span>Every zone bites: water carries your arc, trains still run the rails, racks surge, tanks heal, cryo pods freeze, vents flare. It all hurts them too.</span>
          <span></span><span>Floors 3, 6 and 9 hold a core guardian.</span>
          <span></span><span>Between floors, choose one implant.</span>
        </div>
        <div class="menu">${btn('BACK', 'back')}</div></div>`,
    );
    this.add(
      'implant',
      `<div class="screen" id="implant"><div class="eyebrow what"></div><h2 class="head">CHOOSE AN IMPLANT</h2>
        <div class="cards"></div></div>`,
    );
    this.add(
      'dead',
      `<div class="screen" id="dead"><div class="eyebrow red">OPERATIVE DOWN</div><h2 class="head big red">SIGNAL LOST</h2>
        <div class="stats"></div>
        <div class="menu">${btn('RETRY THIS FLOOR', 'retry')}${btn('NEW DESCENT', 'new')}${btn('TITLE', 'title')}</div></div>`,
    );
    this.add(
      'won',
      `<div class="screen" id="won"><div class="eyebrow">B9 · THE HOLLOW CORE</div><h2 class="head big">CORE SILENCED</h2>
        <div class="stats"></div>
        <div class="menu">${btn('NEW DESCENT', 'new')}${btn('TITLE', 'title')}</div></div>`,
    );
    this.buildSettings();

    window.addEventListener('keydown', (e) => {
      if (!this.current || this.current === 'loading') return;
      const k = e.code;
      if (k === 'ArrowDown' || k === 'KeyS') this.move(1, 0);
      else if (k === 'ArrowUp' || k === 'KeyW') this.move(-1, 0);
      else if (k === 'ArrowLeft' || k === 'KeyA') this.move(0, -1);
      else if (k === 'ArrowRight' || k === 'KeyD') this.move(0, 1);
      else if (k === 'Enter' || k === 'Space' || k === 'NumpadEnter') this.activate();
      else if (k === 'Escape' || k === 'Backspace') this.cancel();
      else if (this.current === 'implant' && /^Digit[1-3]$/.test(k)) this.pickCard(Number(k.slice(5)) - 1);
      else return;
      e.preventDefault();
    });
  }

  private add(id: ScreenId, html: string) {
    const el = h(html);
    document.body.appendChild(el);
    this.els.set(id, el);
    el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
      if (!b || !el.contains(b)) return;
      this.choose(b);
    });
    el.addEventListener('pointermove', (e) => {
      const b = (e.target as HTMLElement).closest('.btn, .card') as HTMLElement | null;
      if (!b) return;
      const i = this.items().indexOf(b);
      if (i >= 0 && i !== this.focus) {
        this.focus = i;
        this.paint();
      }
    });
  }

  get(id: ScreenId) {
    return this.els.get(id)!;
  }

  show(id: ScreenId | null, back: ScreenId | null = null) {
    for (const [k, el] of this.els) el.classList.toggle('on', k === id);
    this.current = id;
    this.back = back;
    this.focus = 0;
    this.shownAt = performance.now();
    this.paint();
  }

  loading(p: number, what: string) {
    const el = this.get('loading');
    (el.querySelector('.bar i') as HTMLElement).style.width = `${Math.round(p * 100)}%`;
    (el.querySelector('.what') as HTMLElement).textContent = what;
  }

  implant(choices: ImplantDef[], levels: Record<string, number>, floor: number, pick: (id: string) => void) {
    const el = this.get('implant');
    (el.querySelector('.what') as HTMLElement).textContent = `BEFORE FLOOR B${floor}`;
    const cards = el.querySelector('.cards') as HTMLElement;
    cards.innerHTML = '';
    choices.forEach((c, i) => {
      const lv = levels[c.id] ?? 0;
      const card = h(
        `<div class="card" data-act="implant:${c.id}"><span class="key">${i + 1}</span>${icon(c.id)}<span class="nm">${c.name}</span><span class="tx">${c.text}</span><span class="lv">${lv ? `MK ${lv} → MK ${lv + 1}` : 'NEW'}</span></div>`,
      );
      cards.appendChild(card);
    });
    this.implantPick = pick;
    this.show('implant');
  }

  stats(id: 'dead' | 'won', s: RunStats) {
    const el = this.get(id).querySelector('.stats') as HTMLElement;
    const m = Math.floor(s.time / 60);
    const sec = Math.floor(s.time % 60);
    const acc = s.shots ? Math.round((s.hits / s.shots) * 100) : 0;
    const rows: [string, string][] = [
      ['DEEPEST FLOOR', `B${s.floors}`],
      ['HOSTILES DOWN', String(s.kills)],
      ['ACCURACY', `${acc}%`],
      ['DAMAGE TAKEN', String(Math.round(s.damage))],
      ['TIME', `${m}:${String(sec).padStart(2, '0')}`],
    ];
    el.innerHTML = rows.map(([a, b]) => `<span>${a}</span><span>${b}</span>`).join('');
  }

  poll(dt: number) {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let gp: Gamepad | null = null;
    for (const p of pads) if (p && p.connected) gp = p;
    if (!gp) return;
    const pad = readPad(gp);
    if (!this.current || this.current === 'loading') {
      this.padPrev = pad.b.slice();
      return;
    }
    const b = (i: number) => !!pad.b[i];
    const edge = (i: number) => b(i) && !this.padPrev[i];
    const ly = pad.a[1] ?? 0;
    const lx = pad.a[0] ?? 0;
    const up = b(12) || ly < -0.6;
    const down = b(13) || ly > 0.6;
    const left = b(14) || lx < -0.6;
    const right = b(15) || lx > 0.6;
    this.padRepeat -= dt;
    if ((up || down || left || right) && this.padRepeat <= 0) {
      this.padRepeat = this.padRepeat < -0.5 ? 0.28 : 0.16;
      if (up) this.move(-1, 0);
      else if (down) this.move(1, 0);
      else if (left) this.move(0, -1);
      else this.move(0, 1);
    }
    if (!(up || down || left || right)) this.padRepeat = -1;
    if (edge(0)) this.activate();
    if (edge(1)) this.cancel();
    if (edge(9) && this.current === 'pause') this.onAct('resume');
    this.padPrev = pad.b.slice();
  }

  private items(): HTMLElement[] {
    if (!this.current) return [];
    const el = this.get(this.current);
    const list: HTMLElement[] = [];
    if (this.current === 'settings') for (const r of this.rows) list.push(r.label);
    list.push(...(Array.from(el.querySelectorAll('.btn, .card')) as HTMLElement[]));
    return list;
  }

  private paint() {
    const items = this.items();
    if (!this.current) return;
    const el = this.get(this.current);
    for (const x of Array.from(el.querySelectorAll('.focus'))) x.classList.remove('focus');
    const f = items[this.focus];
    if (f) f.classList.add('focus');
    if (f && this.current === 'market') f.scrollIntoView({ block: 'nearest' });
  }

  private move(dy: number, dx: number) {
    const items = this.items();
    if (!items.length) return;
    if (this.current === 'market' && dx) {
      const order: MarketTab[] = ['buy', 'sell', 'upgrade', 'style'];
      this.onSound('ui_tap');
      this.setTab(order[(order.indexOf(this.mkTab) + (dx > 0 ? 1 : 3)) % 4]);
      return;
    } else if (this.current === 'implant') {
      const d = dx || dy;
      this.focus = (this.focus + d + items.length) % items.length;
    } else if (dx && this.current === 'settings' && this.focus < this.rows.length) {
      this.rows[this.focus].adjust(dx);
      return;
    } else if (dy) {
      this.focus = (this.focus + dy + items.length) % items.length;
    } else return;
    this.onSound('ui_tap');
    this.paint();
  }

  private activate() {
    if (performance.now() - this.shownAt < 250) return;
    const items = this.items();
    const f = items[this.focus];
    if (!f) return;
    if (this.current === 'settings' && this.focus < this.rows.length) {
      this.rows[this.focus].adjust(1);
      return;
    }
    this.choose(f);
  }

  private cancel() {
    if (performance.now() - this.shownAt < 250) return;
    if (this.current === 'settings' || this.current === 'howto') this.onAct('back');
    else if (this.current === 'pause') this.onAct('resume');
    else if (this.current === 'market') this.mkLeave?.();
  }

  private mkDeal: ((id: string, sell: boolean) => void) | null = null;
  private mkLeave: (() => void) | null = null;
  private mkTab: MarketTab = 'buy';
  private mkView: MarketView | null = null;

  /** Open the black market. */
  market(v: MarketView, deal: (id: string, sell: boolean) => void, leave: () => void) {
    this.mkDeal = deal;
    this.mkLeave = leave;
    this.mkTab = 'buy';
    this.fillMarket(v, '');
    this.show('market');
    this.focusFirstRow();
  }

  /** Redraw the black market after a deal, keeping the highlighted row. */
  refreshMarket(v: MarketView, msg: string, good: boolean) {
    const keep = this.focus;
    this.fillMarket(v, msg, good);
    this.focus = Math.min(keep, this.items().length - 1);
    this.paint();
  }

  private focusFirstRow() {
    const items = this.items();
    const first = items.findIndex((e) => e.classList.contains('mkrow'));
    this.focus = first >= 0 ? first : 0;
    this.paint();
  }

  private setTab(t: MarketTab) {
    if (!this.mkView || t === this.mkTab) return;
    this.mkTab = t;
    this.fillMarket(this.mkView, '');
    this.focusFirstRow();
  }

  private fillMarket(v: MarketView, msg: string, good = true) {
    this.mkView = v;
    const el = this.get('market');
    (el.querySelector('.mkwallet b') as HTMLElement).textContent = String(v.credits);
    const tabs: [MarketTab, string][] = [
      ['buy', 'BUY'],
      ['sell', 'SELL'],
      ['upgrade', 'UPGRADE'],
      ['style', 'SKINS'],
    ];
    (el.querySelector('.mktabs') as HTMLElement).innerHTML = tabs.map(([t, n]) => `<div class="btn mktab${t === this.mkTab ? ' on' : ''}" data-act="mktab:${t}">${n}</div>`).join('');
    const side = this.mkTab === 'sell' ? 'sell' : 'buy';
    const sw = (r: MarketRow) =>
      !r.sw ? '' : r.sw === 'rainbow' ? '<b class="mksw rainbow"></b>' : `<b class="mksw" style="background:rgb(${r.sw.map((c) => Math.round(Math.min(1, c) * 255)).join(',')})"></b>`;
    const row = (r: MarketRow) =>
      (r.sec ? `<div class="mksec">${r.sec}</div>` : '') +
      `<div class="btn mkrow${r.ok ? '' : ' no'}" data-act="mk:${side}:${r.id}">${sw(r)}<span class="mkn">${r.name}<small>${r.kind}</small></span><span class="mkp">${
        r.tag ? `<em>${r.tag}</em>` : `${side === 'sell' ? '+' : ''}¤${r.price}`
      }</span></div>`;
    const rows = v[this.mkTab];
    const empty = { buy: 'SOLD OUT', sell: 'NOTHING TO SELL', upgrade: 'NO GUNS TO UPGRADE', style: '' }[this.mkTab];
    (el.querySelector('.mklist') as HTMLElement).innerHTML = rows.map(row).join('') || `<div class="mkempty">${empty}</div>`;
    const m = el.querySelector('.mkmsg') as HTMLElement;
    m.textContent = msg || (this.mkTab === 'sell' ? 'GUNS SELL FOR HALF WHAT YOU PAID' : this.mkTab === 'upgrade' ? 'EACH LEVEL: +20% DAMAGE, +20% MAGAZINE, 10% FASTER RELOAD' : this.mkTab === 'style' ? 'SKINS STAY UNLOCKED ON THIS DEVICE' : '');
    m.classList.toggle('bad', !good);
    m.classList.toggle('hint', !msg);
  }

  private pickCard(i: number) {
    const cards = this.items();
    if (cards[i]) this.choose(cards[i]);
  }

  private choose(b: HTMLElement) {
    const act = b.dataset.act;
    if (!act) return;
    if (act.startsWith('mktab:')) {
      this.onSound('ui_tap');
      this.setTab(act.slice(6) as MarketTab);
      return;
    }
    if (act.startsWith('mk:')) {
      const [, side, ...rest] = act.split(':');
      this.mkDeal?.(rest.join(':'), side === 'sell');
      return;
    }
    if (act === 'mk_leave') {
      this.onSound('ui_ok');
      this.mkLeave?.();
      return;
    }
    this.onSound('ui_ok');
    if (act.startsWith('implant:')) {
      const pick = this.implantPick;
      this.implantPick = null;
      if (pick) pick(act.slice(8));
      return;
    }
    this.onAct(act);
  }

  get backTo() {
    return this.back;
  }

  private buildSettings() {
    const grid = this.get('settings').querySelector('.settings') as HTMLElement;
    const s = this.settings;
    const save = () => {
      saveSettings(s);
      this.onSettings(s);
    };
    const range = (label: string, key: 'sens' | 'touchSens' | 'padSens' | 'music' | 'sfx' | 'voice', min: number, max: number, step: number, fmt: (v: number) => string) => {
      const lab = h(`<label>${label}</label>`);
      const inp = h(`<input type="range" min="${min}" max="${max}" step="${step}">`) as HTMLInputElement;
      const val = h(`<span class="val"></span>`);
      inp.value = String(s[key]);
      val.textContent = fmt(s[key]);
      inp.addEventListener('input', () => {
        s[key] = Number(inp.value);
        val.textContent = fmt(s[key]);
        save();
      });
      grid.append(lab, inp, val);
      this.rows.push({
        label: lab,
        adjust: (d) => {
          s[key] = Math.min(max, Math.max(min, Math.round((s[key] + d * step) / step) * step));
          inp.value = String(s[key]);
          val.textContent = fmt(s[key]);
          save();
        },
      });
    };
    const toggle = (label: string, key: 'invertY' | 'assist' | 'autoFire') => {
      const lab = h(`<label>${label}</label>`);
      const inp = h(`<input type="checkbox">`) as HTMLInputElement;
      const val = h(`<span class="val"></span>`);
      const show = () => {
        inp.checked = s[key];
        val.textContent = s[key] ? 'ON' : 'OFF';
      };
      show();
      inp.addEventListener('change', () => {
        s[key] = inp.checked;
        show();
        save();
      });
      const wrap = h(`<div></div>`);
      wrap.appendChild(inp);
      grid.append(lab, wrap, val);
      this.rows.push({
        label: lab,
        adjust: () => {
          s[key] = !s[key];
          show();
          save();
        },
      });
    };
    const pct = (v: number) => `${Math.round(v * 100)}%`;
    const mul = (v: number) => `${v.toFixed(2)}×`;
    if (!this.topdown) {
      range('LOOK · MOUSE', 'sens', 0.2, 3, 0.05, mul);
      range('LOOK · TOUCH', 'touchSens', 0.3, 2.5, 0.05, mul);
      range('LOOK · GAMEPAD', 'padSens', 0.3, 2.5, 0.05, mul);
      toggle('INVERT LOOK', 'invertY');
    }
    toggle('AIM HELP · TOUCH & PAD', 'assist');
    if (!this.topdown) toggle('AUTO-FIRE ON TARGET · TOUCH', 'autoFire');
    {
      const lab = h(`<label>PICTURE</label>`);
      const sel = h(`<select><option value="auto">AUTO</option><option value="low">FAST</option><option value="high">SHARP</option></select>`) as HTMLSelectElement;
      const val = h(`<span class="val"></span>`);
      const opts: Settings['quality'][] = ['auto', 'low', 'high'];
      sel.value = s.quality;
      sel.addEventListener('change', () => {
        s.quality = sel.value as Settings['quality'];
        save();
      });
      grid.append(lab, sel, val);
      this.rows.push({
        label: lab,
        adjust: (d) => {
          const i = (opts.indexOf(s.quality) + d + opts.length) % opts.length;
          s.quality = opts[i];
          sel.value = s.quality;
          save();
        },
      });
    }
    range('MUSIC', 'music', 0, 1, 0.05, pct);
    range('EFFECTS', 'sfx', 0, 1, 0.05, pct);
    range('RADIO', 'voice', 0, 1, 0.05, pct);
  }
}

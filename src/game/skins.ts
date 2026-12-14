// Skins bought at the black market stay unlocked on this device, across runs.

import { BODY_SKINS, GUN_SKINS, type SkinDef } from '../data/defs';

const KEY = 'hollowcore.skins.v1';

interface Saved {
  owned: string[];
  gun: string;
  body: string;
}

function load(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null;
    if (s && Array.isArray(s.owned)) return { owned: s.owned, gun: s.gun ?? 'none', body: s.body ?? 'none' };
  } catch {
    /* storage blocked or corrupt: start fresh */
  }
  return { owned: [], gun: 'none', body: 'none' };
}

const state = load();

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* storage blocked: skins last for this visit only */
  }
}

export type SkinSlot = 'gun' | 'body';
const list = (slot: SkinSlot) => (slot === 'gun' ? GUN_SKINS : BODY_SKINS);

export const skins = {
  owns(slot: SkinSlot, id: string) {
    return id === 'none' || state.owned.includes(`${slot}:${id}`);
  },
  equipped(slot: SkinSlot): SkinDef {
    return list(slot).find((s) => s.id === state[slot]) ?? list(slot)[0];
  },
  unlock(slot: SkinSlot, id: string) {
    if (!this.owns(slot, id)) state.owned.push(`${slot}:${id}`);
    save();
  },
  equip(slot: SkinSlot, id: string) {
    state[slot] = id;
    save();
  },
};

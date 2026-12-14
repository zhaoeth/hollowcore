import { Rng, hashSeed } from '../core/rng';
import { LAIR_BOSSES } from '../data/defs';
import { isBossFloor, themeFor, type RoomStyle, type Theme } from '../data/themes';
import { propFoot, propKit, propLight, type Foot } from '../world/props';
import { TEMPLATES, variants } from './templates';
import {
  C,
  CELL,
  CORRIDOR_H,
  type Decal,
  type Door,
  type EnemyKind,
  type Fixture,
  type FloorObjective,
  type FloorPlan,
  type Light,
  type PickupKind,
  type PickupSpot,
  type PropSpot,
  type Room,
  type Spawn,
  type Track,
  type Vent,
} from '../world/types';

const W = 64;
const H = 64;

const COST: Record<EnemyKind, number> = { skitter: 1, kite: 1.5, warden: 2, doll: 3, spindle: 3.5, ox: 6, matriarch: 99, sentry: 2.5, bulwark: 4, mortar: 3.5, gnat: 2.5, lancer: 3, tick: 1.5, ram: 4, auger: 3.5, brood: 6.5 };

export const SIGN_LIGHT: Record<string, [number, number, number] | null> = {
  neon_ramen: [1.0, 0.5, 0.18],
  neon_tea: [1.0, 0.25, 0.62],
  neon_night: [1.0, 0.45, 0.15],
  neon_pharm: [0.25, 0.95, 0.75],
  neon_game: [1.0, 0.3, 0.7],
  screen_ad: [0.5, 0.8, 1.0],
  screen_code: [0.35, 1.0, 0.55],
  screen_map: [0.35, 1.0, 0.6],
  screen_core: [1.0, 0.3, 0.6],
  banner_a: null,
  banner_b: null,
  poster_a: null,
  poster_b: null,
  stencil: null,
  hazard: null,
  transit_name: [0.45, 0.65, 1.0],
  transit_exit: [0.3, 1.0, 0.5],
  transit_map: null,
  transit_platform: null,
  hydro_tank: null,
  hydro_grow: [0.35, 0.9, 0.45],
  lab_bio: null,
  lab_clean: null,
  lab_screen: [0.5, 0.88, 1.0],
};

const SIGN_SIZE: Record<string, [number, number, number]> = {
  neon_ramen: [2.2, 1.1, 3.2],
  neon_tea: [1.0, 1.9, 3.0],
  neon_night: [1.0, 1.9, 3.1],
  neon_pharm: [1.0, 1.6, 2.9],
  neon_game: [1.0, 1.6, 2.8],
  screen_ad: [2.0, 1.2, 2.6],
  screen_code: [1.4, 1.0, 1.9],
  screen_map: [1.6, 1.1, 2.0],
  screen_core: [1.8, 1.2, 2.6],
  banner_a: [1.1, 2.6, 3.2],
  banner_b: [1.1, 2.6, 3.2],
  poster_a: [1.0, 1.4, 1.7],
  poster_b: [1.0, 1.4, 1.7],
  stencil: [1.8, 1.4, 2.1],
  hazard: [2.4, 0.6, 1.0],
  transit_name: [3.0, 1.0, 2.9],
  transit_exit: [1.4, 0.7, 2.7],
  transit_map: [1.6, 1.1, 1.7],
  transit_platform: [1.5, 1.0, 2.9],
  hydro_tank: [1.2, 0.8, 1.6],
  hydro_grow: [1.4, 0.9, 1.6],
  lab_bio: [0.9, 1.17, 1.8],
  lab_clean: [1.6, 0.8, 2.3],
  lab_screen: [1.5, 1.03, 1.9],
};

interface Edge {
  a: number;
  b: number;
}

/** how many attempts the generator has made, and how many floors it has built (for measuring it) */
export const genStats = { tries: 0, floors: 0 };

/**
 * What unlocks the lift on a floor. The first floor is plain and every third is a boss; the other five are dealt
 * two generator floors, two keycard floors and one plain one, in an order the run's seed decides.
 */
export function objectiveFor(seed: number, depth: number): FloorObjective {
  if (isBossFloor(depth)) return 'boss';
  if (depth <= 1) return 'lift';
  const deck: FloorObjective[] = ['generators', 'keycard', 'generators', 'keycard', 'lift'];
  new Rng(hashSeed(seed, 0x0b1ec7)).shuffle(deck);
  let i = 0;
  for (let k = 2; k < depth; k++) if (!isBossFloor(k)) i++;
  return deck[i % deck.length];
}

export function generateFloor(seed: number, depth: number): FloorPlan {
  genStats.floors++;
  for (let attempt = 0; attempt < 8; attempt++) {
    genStats.tries++;
    const plan = tryFloor(hashSeed(seed, depth, attempt), seed, depth);
    if (plan) return plan;
  }
  throw new Error('could not build a floor');
}

function tryFloor(s: number, seed: number, depth: number): FloorPlan | null {
  const rng = new Rng(s);
  const theme = themeFor(depth, seed);
  const boss = isBossFloor(depth);
  const cell = new Uint8Array(W * H);
  const region = new Int16Array(W * H).fill(-1);
  const ceil = new Float32Array(W * H).fill(CORRIDOR_H);
  const blockH = new Float32Array(W * H);
  const floorTex = new Uint8Array(W * H);
  const water = new Uint8Array(W * H);
  const idx = (x: number, z: number) => z * W + x;
  const inside = (x: number, z: number) => x >= 0 && z >= 0 && x < W && z < H;

  const rooms: Room[] = [];
  /** the hand-made interior a room was sized for, or -1 */
  const tplOf: number[] = [];
  const objectiveWanted = boss ? 'boss' : objectiveFor(seed, depth);
  const wantVault = rng.chance(depth === 1 ? 0.6 : 0.85);
  // an optional boss lair on every floor that has no boss of its own
  const wantLair = !isBossFloor(depth);
  const target = Math.min(13, 7 + Math.ceil(depth * 0.8));
  // two of a floor's rooms are side rooms hung off the rest afterwards: somewhere to rest, and a vault
  const mainTarget = target - 1 - (wantVault ? 1 : 0) - (wantLair ? 1 : 0);
  const fits = (x: number, z: number, w: number, h: number) => {
    if (x < 2 || z < 2 || x + w > W - 2 || z + h > H - 2) return false;
    for (const r of rooms) {
      if (x < r.x + r.w + 3 && x + w + 3 > r.x && z < r.z + r.h + 3 && z + h + 3 > r.z) return false;
    }
    return true;
  };
  const addRoom = (x: number, z: number, w: number, h: number, kind: Room['kind'], tpl = -1) => {
    const r: Room = { id: rooms.length, kind, x, z, w, h, ceil: CORRIDOR_H, style: 0, doors: [], waves: [], state: 'idle', seen: false, cells: [], cx: (x + w / 2) * CELL, cz: (z + h / 2) * CELL };
    rooms.push(r);
    tplOf.push(tpl);
    return r;
  };
  const tplWeights = TEMPLATES.map((t) => {
    const a = t.length * t[0].length;
    return a <= 36 ? 3 : a <= 64 ? 2.6 : 1;
  });
  /** A room's size, and the hand-made interior it was sized for (if any). */
  const slot = (): [number, number, number] => {
    let w: number;
    let h: number;
    let t = -1;
    if (rng.chance(0.6)) {
      t = rng.weighted(
        TEMPLATES.map((_, i) => i),
        tplWeights,
      );
      w = TEMPLATES[t][0].length;
      h = TEMPLATES[t].length;
    } else {
      const k = rng.next();
      if (k < 0.34) {
        w = rng.int(5, 6);
        h = rng.int(5, 6);
      } else if (k < 0.84) {
        w = rng.int(6, 9);
        h = rng.int(5, 9);
      } else {
        w = rng.int(9, 12);
        h = rng.int(8, 11);
      }
    }
    if (rng.chance(0.5)) [w, h] = [h, w];
    return [w, h, t];
  };
  /** Somewhere for a room right beside another: a short gap away, and overlapping it enough for a straight way through. */
  const beside = (a: Room, w: number, h: number): [number, number] | null => {
    for (let t = 0; t < 12; t++) {
      const gap = rng.weighted([3, 4, 5, 6, 8], [2.2, 3, 2, 1.2, 0.6]);
      const side = rng.int(0, 3);
      let x: number;
      let z: number;
      if (side < 2) {
        x = side === 0 ? a.x + a.w + gap : a.x - gap - w;
        z = rng.int(a.z - h + 3, a.z + a.h - 3);
      } else {
        z = side === 2 ? a.z + a.h + gap : a.z - gap - h;
        x = rng.int(a.x - w + 3, a.x + a.w - 3);
      }
      if (fits(x, z, w, h)) return [x, z];
    }
    return null;
  };
  if (boss) {
    // the arena goes against one edge of the map, and the rest of the floor grows away from it
    const bw = rng.int(14, 16);
    const bh = rng.int(14, 16);
    const side = rng.int(0, 3);
    const mid = (len: number) => Math.floor((W - len) / 2) + rng.int(-6, 6);
    const bx = side === 0 ? 3 + rng.int(0, 3) : side === 1 ? W - 3 - bw - rng.int(0, 3) : mid(bw);
    const bz = side === 2 ? 3 + rng.int(0, 3) : side === 3 ? H - 3 - bh - rng.int(0, 3) : mid(bh);
    addRoom(bx, bz, bw, bh, 'boss');
  }
  // how strung out the floor is: high makes a chain of rooms, low a clump
  const chain = rng.range(0.2, 0.7);
  const mainCount = () => rooms.length - (boss ? 1 : 0);
  for (let tries = 0; tries < 500 && mainCount() < mainTarget; tries++) {
    const [w, h, t] = slot();
    let at: [number, number] | null = null;
    if (!rooms.length) {
      const x = Math.floor((W - w) / 2) + rng.int(-5, 5);
      const z = Math.floor((H - h) / 2) + rng.int(-5, 5);
      if (fits(x, z, w, h)) at = [x, z];
    } else {
      const anchors = rooms.filter((r) => r.kind !== 'boss');
      at = beside(!anchors.length ? rooms[0] : rng.chance(chain) ? anchors[anchors.length - 1] : rng.pick(anchors), w, h);
    }
    if (at) addRoom(at[0], at[1], w, h, 'combat', t);
  }
  if (mainCount() < 5) return null;

  const cx = (r: Room) => r.x + r.w / 2;
  const cz = (r: Room) => r.z + r.h / 2;
  const d = (a: Room, b: Room) => Math.hypot(cx(a) - cx(b), cz(a) - cz(b));
  /** How far apart two rooms' walls are, along each axis. */
  const apart = (a: Room, b: Room): [number, number] => [Math.max(0, a.x - (b.x + b.w), b.x - (a.x + a.w)), Math.max(0, a.z - (b.z + b.h), b.z - (a.z + a.h))];
  const linkCost = (a: Room, b: Room) => {
    const [gx, gz] = apart(a, b);
    return gx + gz + d(a, b) * 0.05;
  };
  // a spanning tree over the rooms, nearest walls first; the boss arena hangs off it by one door
  const edges: Edge[] = [];
  const linked = (a: number, b: number) => edges.some((e) => (e.a === a && e.b === b) || (e.b === a && e.a === b));
  {
    const first = boss ? 1 : 0;
    const inTree = rooms.map(() => false);
    inTree[first] = true;
    for (let k = first + 1; k < rooms.length; k++) {
      let best = Infinity;
      let ba = -1;
      let bb = -1;
      for (let a = first; a < rooms.length; a++) {
        if (!inTree[a]) continue;
        for (let b = first; b < rooms.length; b++) {
          if (inTree[b]) continue;
          const dd = linkCost(rooms[a], rooms[b]);
          if (dd < best) {
            best = dd;
            ba = a;
            bb = b;
          }
        }
      }
      inTree[bb] = true;
      edges.push({ a: ba, b: bb });
    }
    if (boss) {
      let near = 1;
      for (let a = 2; a < rooms.length; a++) if (linkCost(rooms[a], rooms[0]) < linkCost(rooms[near], rooms[0])) near = a;
      edges.push({ a: near, b: 0 });
    }
  }
  const hopsFrom = (from: number) => {
    const dist: number[] = rooms.map(() => Infinity);
    dist[from] = 0;
    const qu = [from];
    while (qu.length) {
      const a = qu.shift()!;
      for (const e of edges) {
        const b = e.a === a ? e.b : e.b === a ? e.a : -1;
        if (b >= 0 && dist[b] === Infinity) {
          dist[b] = dist[a] + 1;
          qu.push(b);
        }
      }
    }
    return dist;
  };
  const degree = (i: number) => edges.reduce((s, e) => s + (e.a === i || e.b === i ? 1 : 0), 0);

  // where the floor starts and ends: as far apart as the tree allows, and starting in a dead end if there is one
  let startRoom: Room;
  let exitRoom: Room;
  if (boss) {
    exitRoom = rooms[0];
    const dist = hopsFrom(0);
    const cands = rooms.filter((r) => r.id !== 0 && r.w * r.h <= 64);
    cands.sort((p, q) => dist[q.id] - dist[p.id] || degree(p.id) - degree(q.id) || d(q, exitRoom) - d(p, exitRoom));
    startRoom = cands[0] ?? rooms[1];
  } else {
    const leaves = rooms.filter((r) => degree(r.id) === 1 && r.w * r.h <= 64);
    const pool = leaves.length ? leaves : rooms;
    let best = -1;
    startRoom = pool[0];
    for (const r of pool) {
      const dist = hopsFrom(r.id);
      const far = Math.max(...rooms.map((o) => (dist[o.id] === Infinity ? 0 : dist[o.id] * 100 + d(r, o))));
      if (far > best) {
        best = far;
        startRoom = r;
      }
    }
    const dist = hopsFrom(startRoom.id);
    exitRoom = rooms.filter((r) => r !== startRoom).sort((p, q) => dist[q.id] * 100 + d(q, startRoom) - (dist[p.id] * 100 + d(p, startRoom)))[0];
    exitRoom.kind = 'exit';
  }
  startRoom.kind = 'start';

  // the side rooms: each hangs off one room by one door, so going in is the player's choice
  const mainRooms = rooms.slice();
  const annex = (far: boolean, big = false): Room | null => {
    const dist = hopsFrom(startRoom.id);
    const hosts = mainRooms.filter((r) => r.kind === 'combat' && (!far || dist[r.id] >= 2));
    rng.shuffle(hosts);
    for (const host of hosts) {
      const w = big ? rng.int(7, 8) : rng.int(5, 6);
      const h = big ? rng.int(7, 8) : rng.int(5, 6);
      const at = beside(host, w, h);
      if (!at) continue;
      const r = addRoom(at[0], at[1], w, h, 'combat');
      edges.push({ a: host.id, b: r.id });
      return r;
    }
    return null;
  };
  const restRoom = annex(false);
  if (restRoom) restRoom.kind = 'loot';
  const vaultRoom = wantVault ? annex(true) : null;
  if (vaultRoom) vaultRoom.role = 'vault';
  const lairRoom = wantLair ? (annex(true, true) ?? annex(false, true) ?? annex(true, false) ?? annex(false, false)) : null;
  if (lairRoom) lairRoom.role = 'lair';

  for (const r of rooms) {
    for (let z = r.z; z < r.z + r.h; z++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        cell[idx(x, z)] = C.Open;
        region[idx(x, z)] = r.id;
      }
    }
  }
  const nearRoom = new Int16Array(W * H).fill(-1);
  for (const r of rooms) {
    for (let z = r.z - 1; z <= r.z + r.h; z++) {
      for (let x = r.x - 1; x <= r.x + r.w; x++) {
        if (inside(x, z)) nearRoom[idx(x, z)] = r.id;
      }
    }
  }
  const n = rooms.length;

  /** Where two rooms face each other squarely: the side of `a` that faces `b`, and the cells along it both can open a door at. */
  const facing = (a: Room, b: Room): { side: number; lo: number; hi: number } | null => {
    const [gx, gz] = apart(a, b);
    if (gx > 0 && gz === 0) {
      const lo = Math.max(a.z, b.z) + 1;
      const hi = Math.min(a.z + a.h, b.z + b.h) - 2;
      return hi >= lo ? { side: b.x > a.x ? 0 : 1, lo, hi } : null;
    }
    if (gz > 0 && gx === 0) {
      const lo = Math.max(a.x, b.x) + 1;
      const hi = Math.min(a.x + a.w, b.x + b.w) - 2;
      return hi >= lo ? { side: b.z > a.z ? 2 : 3, lo, hi } : null;
    }
    return null;
  };

  const doors: Door[] = [];
  const doorAt = new Map<number, number>();
  const corridorRooms: Room[] = [];
  /** the cells each corridor was dug through, in the order it was dug */
  const dug = new Map<number, number[]>();

  /** Whether `r` can have a door at (x, z) on `side`: clear of other rooms and other doors, and opening onto free ground. */
  const doorOk = (r: Room, x: number, z: number, side: number): boolean => {
    if (!inside(x, z) || x < 1 || z < 1 || x > W - 2 || z > H - 2) return false;
    for (let oz = -1; oz <= 1; oz++) {
      for (let ox = -1; ox <= 1; ox++) {
        const q = idx(x + ox, z + oz);
        if (region[q] >= 0 && region[q] !== r.id && rooms[region[q]].kind !== 'corridor') return false;
        if (cell[q] === C.Door && (ox !== 0 || oz !== 0)) return false;
      }
    }
    const ox = side === 0 ? 1 : side === 1 ? -1 : 0;
    const oz = side === 2 ? 1 : side === 3 ? -1 : 0;
    const out = idx(x + ox, z + oz);
    return !(nearRoom[out] >= 0 && nearRoom[out] !== r.id);
  };
  const sideCell = (r: Room, side: number, at: number): [number, number] => (side === 0 ? [r.x + r.w, at] : side === 1 ? [r.x - 1, at] : side === 2 ? [at, r.z + r.h] : [at, r.z - 1]);

  const pickDoor = (r: Room, toward: Room): [number, number] | null => {
    const dx = cx(toward) - cx(r);
    const dz = cz(toward) - cz(r);
    const sides: number[] = Math.abs(dx) >= Math.abs(dz) ? [dx > 0 ? 0 : 1, dz > 0 ? 2 : 3] : [dz > 0 ? 2 : 3, dx > 0 ? 0 : 1];
    for (const side of sides) {
      for (const di of r.doors) {
        const dr = doors[di];
        const s = dr.cx >= r.x + r.w ? 0 : dr.cx < r.x ? 1 : dr.cz >= r.z + r.h ? 2 : 3;
        if (s === side && rng.chance(0.6)) return [dr.cx, dr.cz];
      }
      for (let t = 0; t < 12; t++) {
        const at = side < 2 ? (r.h > 2 ? rng.int(r.z + 1, r.z + r.h - 2) : r.z) : r.w > 2 ? rng.int(r.x + 1, r.x + r.w - 2) : r.x;
        const [x, z] = sideCell(r, side, at);
        if (doorOk(r, x, z, side)) return [x, z];
      }
    }
    return null;
  };

  /** Two doors straight across from each other, with nothing but rock (or another corridor) between them. */
  const straight = (a: Room, b: Room): [[number, number], [number, number]] | null => {
    const f = facing(a, b);
    if (!f) return null;
    const back = f.side ^ 1;
    const spots: number[] = [];
    for (let at = f.lo; at <= f.hi; at++) spots.push(at);
    rng.shuffle(spots);
    // a door either room already has on that side is the first choice: fewer doors, and corridors that meet
    const had = (r: Room, side: number) =>
      r.doors
        .map((di) => doors[di])
        .filter((dr) => (side === 0 ? dr.cx === r.x + r.w : side === 1 ? dr.cx === r.x - 1 : side === 2 ? dr.cz === r.z + r.h : dr.cz === r.z - 1))
        .map((dr) => (side < 2 ? dr.cz : dr.cx));
    const first = [...had(a, f.side), ...had(b, back)].filter((at) => at >= f.lo && at <= f.hi);
    for (const at of [...first, ...spots]) {
      const da = sideCell(a, f.side, at);
      const db = sideCell(b, back, at);
      if (!doorOk(a, da[0], da[1], f.side) || !doorOk(b, db[0], db[1], back)) continue;
      let clear = true;
      const sx = Math.sign(db[0] - da[0]);
      const sz = Math.sign(db[1] - da[1]);
      for (let x = da[0] + sx, z = da[1] + sz; (x !== db[0] || z !== db[1]) && clear; x += sx, z += sz) {
        const q = idx(x, z);
        if (cell[q] === C.Door || nearRoom[q] >= 0) clear = false;
        else if (region[q] >= 0 && rooms[region[q]].kind !== 'corridor') clear = false;
      }
      if (clear) return [da, db];
    }
    return null;
  };

  const carve = (a: Room, b: Room, maxLen: number): boolean => {
    let ends = straight(a, b);
    if (!ends) {
      const da = pickDoor(a, b);
      const db = pickDoor(b, a);
      if (!da || !db) return false;
      ends = [da, db];
    }
    const [da, db] = ends;
    const path = astar(da, db);
    if (!path || path.length > maxLen) return false;
    let corr: Room | null = null;
    for (const q of path) {
      if (cell[q] === C.Open && region[q] >= 0 && rooms[region[q]].kind === 'corridor') continue;
      if (cell[q] === C.Door) continue;
      if (!corr) {
        corr = addRoom(q % W, Math.floor(q / W), 1, 1, 'corridor');
        corridorRooms.push(corr);
        dug.set(corr.id, []);
      }
      cell[q] = C.Open;
      region[q] = corr.id;
      ceil[q] = CORRIDOR_H;
      dug.get(corr.id)!.push(q);
    }
    for (const [door, room] of [[da, a], [db, b]] as const) {
      const q = idx(door[0], door[1]);
      if (doorAt.has(q)) {
        if (!room.doors.includes(doorAt.get(q)!)) room.doors.push(doorAt.get(q)!);
        continue;
      }
      const vertical = door[0] >= room.x && door[0] < room.x + room.w;
      const dr: Door = { id: doors.length, cx: door[0], cz: door[1], axis: vertical ? 'x' : 'z', rooms: [room.id], open: 0, locked: false, idle: 0 };
      doors.push(dr);
      doorAt.set(q, dr.id);
      room.doors.push(dr.id);
      cell[q] = C.Door;
      ceil[q] = CORRIDOR_H;
      if (region[q] < 0 && corr) region[q] = corr.id;
    }
    return true;
  };

  const astar = (from: [number, number], to: [number, number]): number[] | null => {
    const start = idx(from[0], from[1]);
    const goal = idx(to[0], to[1]);
    const N = W * H * 4;
    const g = new Float32Array(N).fill(Infinity);
    const came = new Int32Array(N).fill(-1);
    const closed = new Uint8Array(N);
    const heap = new Heap();
    const DX = [1, -1, 0, 0];
    const DZ = [0, 0, 1, -1];
    const hx = to[0];
    const hz = to[1];
    for (let dir = 0; dir < 4; dir++) {
      g[start * 4 + dir] = 0;
      heap.push(start * 4 + dir, 0);
    }
    while (heap.size) {
      const s = heap.pop();
      if (closed[s]) continue;
      closed[s] = 1;
      const q = s >> 2;
      const dir = s & 3;
      if (q === goal) {
        const path: number[] = [];
        let k = s;
        while (k >= 0) {
          path.push(k >> 2);
          k = came[k];
        }
        return path.reverse();
      }
      const x = q % W;
      const z = (q - x) / W;
      for (let nd = 0; nd < 4; nd++) {
        const nx = x + DX[nd];
        const nz = z + DZ[nd];
        if (nx < 1 || nz < 1 || nx > W - 2 || nz > H - 2) continue;
        const nq = idx(nx, nz);
        let c: number;
        if (nq === goal) c = 1;
        else if (cell[nq] === C.Door) continue;
        else if (region[nq] >= 0 && rooms[region[nq]].kind !== 'corridor') continue;
        else if (nearRoom[nq] >= 0) continue;
        else if (cell[nq] === C.Open) c = 0.35;
        else c = 1;
        if (nd !== dir && q !== start) c += 0.7;
        const ns = nq * 4 + nd;
        const ng = g[s] + c;
        if (ng < g[ns]) {
          g[ns] = ng;
          came[ns] = s;
          heap.push(ns, ng + (Math.abs(nx - hx) + Math.abs(nz - hz)) * 0.35);
        }
      }
    }
    return null;
  };

  const carved: Edge[] = [];
  for (const e of edges) {
    if (!carve(rooms[e.a], rooms[e.b], Infinity)) return null;
    carved.push(e);
  }
  // more ways round: a dead-end fighting room gets a second door to a neighbour, and a few more pairs of
  // neighbours are joined besides, so the floor has loops and little of it is walked twice. These are only
  // worth having short, so one that would have to wind is left out.
  {
    const special = (r: Room) => r.kind === 'boss' || r === restRoom || r === vaultRoom || r === lairRoom || (r === startRoom && degree(r.id) === 1);
    const pairs: { a: number; b: number; g: number }[] = [];
    for (let a = 0; a < n; a++) {
      for (let b = a + 1; b < n; b++) {
        if (special(rooms[a]) || special(rooms[b]) || linked(a, b)) continue;
        const [gx, gz] = apart(rooms[a], rooms[b]);
        if (gx + gz > 11) continue;
        pairs.push({ a, b, g: gx + gz + (facing(rooms[a], rooms[b]) ? 0 : 3) + rng.next() });
      }
    }
    pairs.sort((p, q) => p.g - q.g);
    const cap = Math.max(2, Math.floor(mainRooms.length * 0.6));
    let extra = 0;
    const join = (p: { a: number; b: number }) => {
      if (!carve(rooms[p.a], rooms[p.b], 13)) return;
      const e = { a: p.a, b: p.b };
      edges.push(e);
      carved.push(e);
      extra++;
    };
    for (const p of pairs) if (extra < cap && (degree(p.a) === 1 || degree(p.b) === 1)) join(p);
    for (const p of pairs) if (extra < cap && !linked(p.a, p.b) && rng.chance(0.75)) join(p);
  }
  for (const dr of doors) {
    if (region[idx(dr.cx, dr.cz)] < 0) return null;
  }

  // ---- corridors worth being in: the longer ones open out to two cells wide where the rock allows
  /** Whether rock at `q` can be opened into corridor `id` without touching a room's wall or another corridor. */
  const canOpen = (q: number, id: number): boolean => {
    const x = q % W;
    const z = (q - x) / W;
    if (x < 2 || z < 2 || x > W - 3 || z > H - 3 || cell[q] !== C.Solid || nearRoom[q] >= 0) return false;
    for (let oz = -1; oz <= 1; oz++) {
      for (let ox = -1; ox <= 1; ox++) {
        const nq = idx(x + ox, z + oz);
        if (cell[nq] === C.Door) return false;
        if (cell[nq] !== C.Solid && region[nq] !== id) return false;
      }
    }
    return true;
  };
  const openInto = (q: number, id: number) => {
    cell[q] = C.Open;
    region[q] = id;
    ceil[q] = CORRIDOR_H;
  };
  const wide = new Set<number>();
  for (const c of corridorRooms) {
    const path = dug.get(c.id) ?? [];
    if (path.length < 4 || !rng.chance(0.65)) continue;
    const flip = rng.chance(0.5) ? 1 : -1;
    let run: number[] = [];
    const flush = () => {
      if (run.length >= 3) {
        for (const q of run) openInto(q, c.id);
        wide.add(c.id);
      }
      run = [];
    };
    for (let i = 0; i < path.length; i++) {
      const q = path[i];
      const prev = path[i - 1] ?? -1;
      const next = path[i + 1] ?? -1;
      const alongX = Math.abs(prev - q) === 1 || Math.abs(next - q) === 1;
      const alongZ = Math.abs(prev - q) === W || Math.abs(next - q) === W;
      if (alongX === alongZ) {
        flush();
        continue;
      }
      const side = q + (alongX ? W : 1) * flip;
      if (canOpen(side, c.id) && (!run.length || Math.abs(run[run.length - 1] - side) === (alongX ? 1 : W))) run.push(side);
      else {
        flush();
        if (canOpen(side, c.id)) run.push(side);
      }
    }
    flush();
  }
  // ...and a few have a closet off them, with something in it
  const closets: number[] = [];
  {
    const spots: [number, number][] = [];
    for (const c of corridorRooms) {
      for (const q of dug.get(c.id) ?? []) {
        if (cell[q] !== C.Open) continue;
        for (const o of [1, -1, W, -W]) {
          const nq = q + o;
          if (!canOpen(nq, c.id)) continue;
          let open = 0;
          for (const o2 of [1, -1, W, -W]) if (cell[nq + o2] !== C.Solid) open++;
          if (open === 1) spots.push([nq, c.id]);
        }
      }
    }
    rng.shuffle(spots);
    const want = rng.int(1, 2) + (depth >= 5 ? 1 : 0);
    for (const [q, id] of spots) {
      if (closets.length >= want) break;
      if (!canOpen(q, id)) continue;
      let open = 0;
      for (const o2 of [1, -1, W, -W]) if (cell[q + o2] !== C.Solid) open++;
      if (open !== 1 || closets.some((o) => Math.abs((o % W) - (q % W)) + Math.abs(Math.floor(o / W) - Math.floor(q / W)) < 6)) continue;
      openInto(q, id);
      closets.push(q);
    }
  }

  const adj: number[][] = rooms.map(() => []);
  for (const e of carved) {
    adj[e.a].push(e.b);
    adj[e.b].push(e.a);
  }
  const bfs = (from: number) => {
    const dist = new Array(n).fill(Infinity);
    dist[from] = 0;
    const qu = [from];
    while (qu.length) {
      const a = qu.shift()!;
      for (const b of adj[a]) {
        if (dist[b] === Infinity) {
          dist[b] = dist[a] + 1;
          qu.push(b);
        }
      }
    }
    return dist;
  };
  const real = rooms.filter((r) => r.kind !== 'corridor');

  // ---- what each room is for
  for (const r of real) {
    if (r.kind === 'combat' && !r.role && r.w >= 9 && r.h >= 8) r.kind = 'hall';
  }
  const fromStart = bfs(startRoom.id);
  const plain = () => real.filter((r) => (r.kind === 'combat' || r.kind === 'hall') && !r.role);
  if (!restRoom) {
    // nowhere to hang a rest room: the smallest fighting room stands in for it
    const c = plain()
      .filter((r) => r.w * r.h <= 49)
      .sort((p, q) => p.w * p.h - q.w * q.h)[0];
    if (c) c.kind = 'loot';
  }
  let objective: FloorObjective = objectiveWanted;
  if (objective === 'generators') {
    const c = plain()
      .filter((r) => r.w * r.h >= 30)
      .sort((p, q) => fromStart[q.id] - fromStart[p.id] || d(q, startRoom) - d(p, startRoom));
    if (c.length >= 2) {
      const g1 = c[0];
      const g2 = c.slice(1).sort((p, q) => d(q, g1) + d(q, startRoom) * 0.5 - (d(p, g1) + d(p, startRoom) * 0.5))[0];
      g1.role = 'generator';
      g2.role = 'generator';
    } else objective = 'lift';
  } else if (objective === 'keycard') {
    const c = plain()
      .filter((r) => r.w * r.h >= 30)
      .sort((p, q) => fromStart[q.id] - fromStart[p.id] || d(q, exitRoom) - d(p, exitRoom));
    if (c.length) c[0].role = 'courier';
    else objective = 'lift';
  }
  if (objective !== 'generators' && rng.chance(0.55)) {
    const c = plain().filter((r) => r.w * r.h >= 36);
    if (c.length) rng.pick(c).role = 'holdout';
  }
  if (depth >= 2 && rng.chance(0.7)) {
    const c = plain()
      .filter((r) => Math.max(r.w, r.h) >= 8 && Math.max(r.w, r.h) / Math.min(r.w, r.h) >= 1.45)
      .sort((p, q) => Math.max(q.w, q.h) / Math.min(q.w, q.h) - Math.max(p.w, p.h) / Math.min(p.w, p.h));
    if (c.length) c[0].role = 'gauntlet';
  }

  const lights: Light[] = [];
  const fixtures: Fixture[] = [];
  const decals: Decal[] = [];
  const props: PropSpot[] = [];
  const pickups: PickupSpot[] = [];
  const taken = new Uint8Array(W * H);

  /** cells an interior must leave clear: train tracks */
  const lane = new Uint8Array(W * H);
  /** cells whose cover is a row of server racks: props that can be shot apart, not blocks */
  const rackAt = new Uint8Array(W * H);
  const racks: { q: number; alongX: boolean }[] = [];
  const tracks: Track[] = [];
  const vents: Vent[] = [];
  /** how many cells of built cover (blocks, pillars, racks) each room has */
  const coverOf: number[] = rooms.map(() => 0);
  /** Rivergate's line runs through most rooms long enough to take it, and always through some */
  const railed = new Set<number>();
  if (theme.key === 'transit') {
    const fit = real.filter((r) => !r.role && (r.kind === 'combat' || r.kind === 'hall') && Math.max(r.w, r.h) >= 6 && Math.min(r.w, r.h) >= 5);
    for (let i = fit.length - 1; i > 0; i--) {
      const j = rng.int(0, i);
      [fit[i], fit[j]] = [fit[j], fit[i]];
    }
    const n = Math.max(Math.min(3, fit.length), Math.round(fit.length * 0.6));
    for (const r of fit.slice(0, n)) railed.add(r.id);
  }

  for (const r of real) {
    const minSide = Math.min(r.w, r.h);
    const styles = theme.styles.filter((s) => s.minSize <= minSide);
    r.style = theme.styles.indexOf(styles.length ? rng.pick(styles) : theme.styles[0]);
    if (r.kind === 'boss') r.style = 0;
    const st = theme.styles[r.style];
    const area = r.w * r.h;
    const [c0, c1] = theme.ceil;
    r.ceil = r.kind === 'boss' ? c1 + 3 : Math.min(c1, c0 + (c1 - c0) * Math.min(1, area / 90) + rng.range(-0.4, 0.6));
    for (let z = r.z; z < r.z + r.h; z++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        const q = idx(x, z);
        ceil[q] = r.ceil;
        floorTex[q] = st.floor;
        if (st.water) water[q] = 1;
      }
    }
    if (r.kind !== 'start' && r.kind !== 'loot') furnish(r, st);
  }

  function doorInside(r: Room): number[] {
    const out: number[] = [];
    for (const di of r.doors) {
      const dr = doors[di];
      const x = Math.min(r.x + r.w - 1, Math.max(r.x, dr.cx));
      const z = Math.min(r.z + r.h - 1, Math.max(r.z, dr.cz));
      out.push(idx(x, z));
    }
    return out;
  }

  /** The cells just inside a room's doors, and those around them: an interior leaves these open. */
  function keepOf(r: Room): Set<number> {
    const keep = new Set<number>();
    for (const q of doorInside(r)) {
      const x = q % W;
      const z = (q - x) / W;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) keep.add(idx(x + dx, z + dz));
    }
    return keep;
  }

  function reachableOk(r: Room): boolean {
    const ins = doorInside(r);
    if (!ins.length) return true;
    const seen = new Uint8Array(W * H);
    const walk = (q: number) => cell[q] === C.Open && !rackAt[q];
    if (!walk(ins[0])) return false;
    const qu = [ins[0]];
    seen[ins[0]] = 1;
    while (qu.length) {
      const q = qu.pop()!;
      const x = q % W;
      const z = (q - x) / W;
      for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + ox;
        const nz = z + oz;
        if (nx < r.x || nz < r.z || nx >= r.x + r.w || nz >= r.z + r.h) continue;
        const nq = idx(nx, nz);
        if (!seen[nq] && walk(nq)) {
          seen[nq] = 1;
          qu.push(nq);
        }
      }
    }
    for (let z = r.z; z < r.z + r.h; z++) for (let x = r.x; x < r.x + r.w; x++) if (walk(idx(x, z)) && !seen[idx(x, z)]) return false;
    return true;
  }

  type Shape = 'box' | 'L' | 'T' | 'chamfer' | 'court' | 'pilasters' | 'plus' | 'notch' | 'split';

  function shape(r: Room, forced?: Shape) {
    const keep = keepOf(r);
    const cutq: number[] = [];
    const cut = (x: number, z: number) => {
      if (x < r.x || z < r.z || x >= r.x + r.w || z >= r.z + r.h) return;
      const q = idx(x, z);
      if (keep.has(q) || lane[q] || cell[q] !== C.Open) return;
      cell[q] = C.Solid;
      region[q] = -1;
      cutq.push(q);
    };
    const lo = Math.min(r.w, r.h);
    const hi = Math.max(r.w, r.h);
    const kind =
      forced ??
      rng.weighted(['box', 'L', 'T', 'chamfer', 'court', 'pilasters', 'plus', 'notch', 'split'] as const, [1.0, 1.6, 1.2, 0.9, lo >= 7 ? 1.4 : 0, 0.7, lo >= 6 ? 1.0 : 0, hi >= 7 ? 1.1 : 0, hi >= 8 && lo >= 5 ? 0.8 : 0]);
    if (kind === 'L') {
      const cw = Math.max(2, Math.floor(r.w * rng.range(0.34, 0.5)));
      const ch = Math.max(2, Math.floor(r.h * rng.range(0.34, 0.5)));
      const right = rng.chance(0.5);
      const down = rng.chance(0.5);
      const x0 = right ? r.x + r.w - cw : r.x;
      const z0 = down ? r.z + r.h - ch : r.z;
      for (let z = z0; z < z0 + ch; z++) for (let x = x0; x < x0 + cw; x++) cut(x, z);
    } else if (kind === 'T') {
      const alongX = rng.chance(0.5);
      const far = rng.chance(0.5);
      const L = alongX ? r.w : r.h;
      const a = Math.max(1, Math.floor(L / 3));
      const d = Math.max(2, Math.floor((alongX ? r.h : r.w) * rng.range(0.3, 0.42)));
      for (let i = 0; i < L; i++) {
        if (i >= a && i < L - a) continue;
        for (let j = 0; j < d; j++) {
          const e = far ? (alongX ? r.h : r.w) - 1 - j : j;
          if (alongX) cut(r.x + i, r.z + e);
          else cut(r.x + e, r.z + i);
        }
      }
    } else if (kind === 'notch') {
      // a bite out of the middle of one side: a U
      const alongX = r.w >= r.h;
      const far = rng.chance(0.5);
      const L = alongX ? r.w : r.h;
      const S = alongX ? r.h : r.w;
      const a = Math.max(2, Math.floor(L / 3));
      const d = Math.max(1, Math.floor(S * rng.range(0.3, 0.45)));
      for (let i = a; i < L - a; i++) {
        for (let j = 0; j < d; j++) {
          const e = far ? S - 1 - j : j;
          if (alongX) cut(r.x + i, r.z + e);
          else cut(r.x + e, r.z + i);
        }
      }
    } else if (kind === 'plus') {
      // all four corners gone: a cross
      const cw = Math.max(1, Math.floor(r.w * 0.27));
      const ch = Math.max(1, Math.floor(r.h * 0.27));
      for (let j = 0; j < ch; j++) {
        for (let i = 0; i < cw; i++) {
          cut(r.x + i, r.z + j);
          cut(r.x + r.w - 1 - i, r.z + j);
          cut(r.x + i, r.z + r.h - 1 - j);
          cut(r.x + r.w - 1 - i, r.z + r.h - 1 - j);
        }
      }
    } else if (kind === 'split') {
      // a wall across the middle with a gap or two in it: two chambers and a choke
      const alongX = r.w >= r.h;
      const L = alongX ? r.w : r.h;
      const S = alongX ? r.h : r.w;
      const m = Math.floor(L / 2) + (L % 2 === 0 && rng.chance(0.5) ? -1 : 0);
      const gaps = new Set<number>(S >= 7 ? [1, S - 2] : [rng.chance(0.5) ? 1 : S - 2]);
      if (S >= 9) gaps.add(Math.floor(S / 2));
      for (let j = 0; j < S; j++) {
        if (gaps.has(j)) continue;
        if (alongX) cut(r.x + m, r.z + j);
        else cut(r.x + j, r.z + m);
      }
    } else if (kind === 'chamfer') {
      const k = lo >= 8 ? 2 : 1;
      for (let j = 0; j < k; j++) {
        for (let i = 0; i < k - j; i++) {
          cut(r.x + i, r.z + j);
          cut(r.x + r.w - 1 - i, r.z + j);
          cut(r.x + i, r.z + r.h - 1 - j);
          cut(r.x + r.w - 1 - i, r.z + r.h - 1 - j);
        }
      }
    } else if (kind === 'court') {
      const iw = Math.max(1, Math.min(4, Math.round(r.w * 0.3)));
      const ih = Math.max(1, Math.min(4, Math.round(r.h * 0.3)));
      const x0 = r.x + Math.floor((r.w - iw) / 2);
      const z0 = r.z + Math.floor((r.h - ih) / 2);
      for (let z = z0; z < z0 + ih; z++) for (let x = x0; x < x0 + iw; x++) cut(x, z);
    } else if (kind === 'pilasters') {
      const step = rng.chance(0.5) ? 3 : 4;
      const o = rng.int(1, 2);
      for (let x = r.x + o; x < r.x + r.w - 1; x += step) {
        cut(x, r.z);
        cut(x, r.z + r.h - 1);
      }
      for (let z = r.z + o; z < r.z + r.h - 1; z += step) {
        cut(r.x, z);
        cut(r.x + r.w - 1, z);
      }
    }
    if (cutq.length && !reachableOk(r)) {
      for (const q of cutq) {
        cell[q] = C.Open;
        region[q] = r.id;
      }
    }
  }

  function put(x: number, z: number, kind: number, h: number, placed: number[]): boolean {
    const q = idx(x, z);
    if (cell[q] !== C.Open || lane[q] || rackAt[q]) return false;
    cell[q] = kind;
    if (kind === C.Block) blockH[q] = h;
    placed.push(q);
    return true;
  }
  function unput(placed: number[]) {
    for (const q of placed) {
      if (rackAt[q]) {
        rackAt[q] = 0;
        const i = racks.findIndex((k) => k.q === q);
        if (i >= 0) racks.splice(i, 1);
      } else {
        cell[q] = C.Open;
        blockH[q] = 0;
      }
    }
    placed.length = 0;
  }
  /** In the server halls, tall cover is a row of racks, which can be shot apart. */
  function racked(h: number) {
    return theme.key === 'servers' && h > 1.6;
  }
  function putRack(x: number, z: number, alongX: boolean, placed: number[]): boolean {
    const q = idx(x, z);
    if (cell[q] !== C.Open || lane[q] || rackAt[q]) return false;
    rackAt[q] = 1;
    racks.push({ q, alongX });
    placed.push(q);
    return true;
  }

  /** A hand-made interior, turned to suit the doors. False if none of its turns fits. */
  function stamp(r: Room, t: number, st: RoomStyle): boolean {
    const keep = keepOf(r);
    const opts = rng.shuffle(variants(t).filter((g) => g[0].length === r.w && g.length === r.h));
    let best: string[] | null = null;
    let bestBad = Infinity;
    for (const g of opts) {
      let bad = 0;
      for (let z = 0; z < r.h; z++) for (let x = 0; x < r.w; x++) if (g[z][x] !== '.' && keep.has(idx(r.x + x, r.z + z))) bad++;
      if (bad < bestBad) {
        bestBad = bad;
        best = g;
      }
    }
    if (!best || bestBad > 3) return false;
    const low = rng.range(1.0, 1.2);
    const tall = st.blockH && st.blockH[1] > 1.6 ? rng.range(st.blockH[0], st.blockH[1]) : rng.range(2.2, 2.6);
    const placed: number[] = [];
    for (let z = 0; z < r.h; z++) {
      for (let x = 0; x < r.w; x++) {
        const ch = best[z][x];
        if (ch === '.' || keep.has(idx(r.x + x, r.z + z))) continue;
        if (ch === '#') put(r.x + x, r.z + z, C.Solid, 0, placed);
        else if (ch === 'O' && racked(tall)) putRack(r.x + x, r.z + z, best[z][x - 1] === 'O' || best[z][x + 1] === 'O' || !(best[z - 1]?.[x] === 'O' || best[z + 1]?.[x] === 'O'), placed);
        else put(r.x + x, r.z + z, C.Block, ch === 'o' ? low : tall, placed);
      }
    }
    if (!reachableOk(r)) {
      unput(placed);
      return false;
    }
    coverOf[r.id] += placed.length;
    return true;
  }

  /** The pillars and blocks a room's style calls for, as before: grids, rows, islands and rings in the bigger rooms. */
  function dress(r: Room, st: RoomStyle) {
    const placed: number[] = [];
    const inset = 2;
    if (st.pillars && Math.min(r.w, r.h) >= 7) {
      const sp = rng.chance(0.5) ? 3 : 4;
      for (let z = r.z + inset; z < r.z + r.h - inset; z += sp) {
        for (let x = r.x + inset; x < r.x + r.w - inset; x += sp) {
          if (rng.chance(r.kind === 'boss' ? 0.55 : 0.8)) put(x, z, C.Solid, 0, placed);
        }
      }
    }
    if (st.blocks && Math.min(r.w, r.h) >= 6) {
      const [h0, h1] = st.blockH ?? [1, 1.2];
      const block = (x: number, z: number, hh: number, alongX: boolean) => (racked(hh) ? putRack(x, z, alongX, placed) : put(x, z, C.Block, hh, placed));
      if (st.blocks === 'rows') {
        const alongX = r.w >= r.h;
        const L1 = alongX ? r.w : r.h;
        const L2 = alongX ? r.h : r.w;
        const hh = rng.range(h0, h1);
        for (let b = inset; b < L2 - inset; b += 3) {
          for (let a = inset; a < L1 - inset; a++) {
            if ((a - inset) % 5 === 4) continue;
            const x = alongX ? r.x + a : r.x + b;
            const z = alongX ? r.z + b : r.z + a;
            block(x, z, hh, alongX);
          }
        }
      } else if (st.blocks === 'islands') {
        const count = Math.floor((r.w * r.h) / 22);
        for (let i = 0; i < count; i++) {
          const w = rng.int(1, 2);
          const h = rng.int(1, 2);
          const x = rng.int(r.x + inset, r.x + r.w - inset - w);
          const z = rng.int(r.z + inset, r.z + r.h - inset - h);
          let free = true;
          for (let zz = z - 1; zz <= z + h && free; zz++) for (let xx = x - 1; xx <= x + w && free; xx++) if (cell[idx(xx, zz)] !== C.Open || rackAt[idx(xx, zz)]) free = false;
          if (!free) continue;
          const hh = rng.range(h0, h1);
          for (let zz = z; zz < z + h; zz++) for (let xx = x; xx < x + w; xx++) block(xx, zz, hh, w >= h);
        }
      } else if (st.blocks === 'ring') {
        const x0 = r.x + inset;
        const z0 = r.z + inset;
        const x1 = r.x + r.w - inset - 1;
        const z1 = r.z + r.h - inset - 1;
        const hh = rng.range(h0, h1);
        for (let x = x0; x <= x1; x++) {
          if ((x - x0) % 4 !== 2) {
            block(x, z0, hh, true);
            block(x, z1, hh, true);
          }
        }
        for (let z = z0 + 1; z < z1; z++) {
          if ((z - z0) % 4 !== 2) {
            block(x0, z, hh, false);
            block(x1, z, hh, false);
          }
        }
      }
    }
    if (!reachableOk(r)) unput(placed);
    coverOf[r.id] += placed.length;
  }

  /**
   * Makes sure a fighting room has cover to fight around, whatever its size or style: if what it has falls short,
   * blocks (or pillars, or racks) go in to a simple mirrored pattern. `clear` keeps cells free; `only` forces a pattern.
   */
  function ensureCover(r: Room, st: RoomStyle, clear?: Set<number>, only?: string) {
    let open = 0;
    for (let z = r.z; z < r.z + r.h; z++) for (let x = r.x; x < r.x + r.w; x++) if (cell[idx(x, z)] === C.Open && !rackAt[idx(x, z)]) open++;
    const need = Math.max(r.w * r.h >= 30 ? 2 : 1, Math.round(open / 13));
    if (coverOf[r.id] >= need) return;
    const keep = keepOf(r);
    const long = r.w >= r.h;
    const LA = Math.max(r.w, r.h);
    const SH = Math.min(r.w, r.h);
    const at = (a: number, b: number): [number, number] => (long ? [r.x + a, r.z + b] : [r.x + b, r.z + a]);
    const qa = Math.max(1, Math.round(LA * 0.25));
    const qb = Math.max(1, Math.round(SH * 0.25));
    const ma = Math.floor((LA - 1) / 2);
    const mb = Math.floor((SH - 1) / 2);
    const quad: [number, number][] = [[qa, qb], [LA - 1 - qa, qb], [qa, SH - 1 - qb], [LA - 1 - qa, SH - 1 - qb]];
    const center: [number, number][] = [[ma, mb]];
    if (LA % 2 === 0) center.push([ma + 1, mb]);
    if (SH % 2 === 0 && SH >= 6) {
      center.push([ma, mb + 1]);
      if (LA % 2 === 0) center.push([ma + 1, mb + 1]);
    }
    const diag: [number, number][] = [[qa, qb], [LA - 1 - qa, SH - 1 - qb]];
    if (LA >= 7) diag.push([ma, mb]);
    const P: Record<string, [number, number][]> = {
      quad,
      pair: [[qa, mb], [LA - 1 - qa, SH - 1 - mb]],
      diag,
      center,
      bars: [],
      stagger: [],
      ring: LA >= 9 && SH >= 7 ? [...quad, [ma, qb], [ma, SH - 1 - qb], [qa, mb], [LA - 1 - qa, mb]] : [],
    };
    for (let b = SH >= 6 ? 2 : 1; b <= SH - (SH >= 6 ? 3 : 2); b++) P.bars.push([qa, b], [LA - 1 - qa, b]);
    for (let a = 1, i = 0; a <= LA - 2; a += 2, i++) P.stagger.push([a, i % 2 ? Math.max(1, mb - 1) : Math.min(SH - 2, mb + 1)]);
    const names = only ? [only] : rng.shuffle(Object.keys(P).filter((k) => P[k].length));
    const mat = theme.key === 'servers' ? 'rack' : st.pillars && rng.chance(0.4) ? 'pillar' : 'block';
    for (const name of names) {
      if (coverOf[r.id] >= need) break;
      const hh = mat !== 'block' ? 2.4 : st.blockH ? rng.range(st.blockH[0], st.blockH[1]) : rng.chance(0.55) ? rng.range(1.0, 1.25) : rng.range(2.0, 2.5);
      const mine = new Set<number>();
      for (const [a, b] of P[name]) {
        const [x, z] = at(a, b);
        if (x >= r.x + 1 && z >= r.z + 1 && x < r.x + r.w - 1 && z < r.z + r.h - 1) mine.add(idx(x, z));
      }
      const placed: number[] = [];
      for (const q of mine) {
        if (cell[q] !== C.Open || rackAt[q] || keep.has(q) || lane[q] || clear?.has(q)) continue;
        // nothing goes hard against cover that is already there: every lane stays a lane
        let crowded = false;
        for (const o of [1, -1, W, -W]) if (!mine.has(q + o) && (cell[q + o] !== C.Open || rackAt[q + o])) crowded = true;
        if (crowded) continue;
        const x = q % W;
        const z = (q - x) / W;
        if (mat === 'rack') putRack(x, z, name === 'bars' ? !long : long, placed);
        else put(x, z, mat === 'pillar' ? C.Solid : C.Block, hh, placed);
      }
      if (!placed.length) continue;
      if (!reachableOk(r)) {
        unput(placed);
        continue;
      }
      coverOf[r.id] += placed.length;
    }
  }

  /** A train line through a station room: one lane, wall to wall, that everything else keeps off. */
  function layTrack(r: Room): boolean {
    const alongX = r.w >= r.h;
    const LA = alongX ? r.w : r.h;
    const SH = alongX ? r.h : r.w;
    if (LA < 6 || SH < 5) return false;
    const rows: number[] = [];
    for (let i = 1; i <= SH - 2; i++) rows.push(i);
    const mid = (SH - 1) / 2;
    const order = rows.map((i) => ({ i, k: Math.abs(i - mid) + rng.next() * 1.5 })).sort((p, q) => p.k - q.k);
    for (const { i } of order) {
      const e0 = alongX ? idx(r.x - 1, r.z + i) : idx(r.x + i, r.z - 1);
      const e1 = alongX ? idx(r.x + r.w, r.z + i) : idx(r.x + i, r.z + r.h);
      if (cell[e0] !== C.Solid || cell[e1] !== C.Solid) continue;
      for (let a = 0; a < LA; a++) {
        const q = alongX ? idx(r.x + a, r.z + i) : idx(r.x + i, r.z + a);
        lane[q] = 1;
        taken[q] = 1;
        floorTex[q] = 254;
      }
      tracks.push({ room: r.id, axis: alongX ? 'x' : 'z', fixed: ((alongX ? r.z : r.x) + i + 0.5) * CELL, a0: (alongX ? r.x : r.z) * CELL, a1: (alongX ? r.x + r.w : r.z + r.h) * CELL });
      return true;
    }
    return false;
  }

  function furnish(r: Room, st: RoomStyle) {
    if (r.kind === 'boss') {
      dress(r, st);
      return;
    }
    if (r.role === 'holdout' || r.role === 'generator') {
      // an arena: the machine in the middle, clear ground round it to stand on, cover further out
      if (rng.chance(0.5)) shape(r, 'chamfer');
      const keep = keepOf(r);
      const mx = r.x + r.w / 2 - 0.5;
      const mz = r.z + r.h / 2 - 0.5;
      let best = -1;
      let bd = Infinity;
      for (let z = r.z + 1; z < r.z + r.h - 1; z++) {
        for (let x = r.x + 1; x < r.x + r.w - 1; x++) {
          const q = idx(x, z);
          if (cell[q] !== C.Open || keep.has(q)) continue;
          const dd = (x - mx) * (x - mx) + (z - mz) * (z - mz) + rng.next() * 0.01;
          if (dd < bd) {
            bd = dd;
            best = q;
          }
        }
      }
      if (best < 0) {
        r.role = undefined;
      } else {
        const hx = best % W;
        const hz = (best - hx) / W;
        r.hold = { x: (hx + 0.5) * CELL, z: (hz + 0.5) * CELL };
        taken[best] = 1;
        const clear = new Set<number>();
        for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) clear.add(idx(hx + dx, hz + dz));
        ensureCover(r, st, clear);
        return;
      }
    }
    if (r.role === 'gauntlet') {
      ensureCover(r, st, undefined, 'stagger');
      ensureCover(r, st);
      return;
    }
    if (railed.has(r.id) && layTrack(r)) {
      ensureCover(r, st);
      return;
    }
    if (!r.role && tplOf[r.id] >= 0 && stamp(r, tplOf[r.id], st)) return;
    shape(r, r.role === 'courier' && Math.min(r.w, r.h) >= 6 ? 'court' : undefined);
    if (!r.role) dress(r, st);
    ensureCover(r, st);
  }

  // Standing water. The flooded styles fill a room; in the wet zones it also pools at one end of others, so there is
  // always some to fight in: water carries a shock to everything standing in it.
  if (theme.key === 'market' || theme.key === 'hydro') {
    const dry = real.filter((r) => (r.kind === 'combat' || r.kind === 'hall' || r.kind === 'exit') && !theme.styles[r.style].water);
    for (let i = dry.length - 1; i > 0; i--) {
      const j = rng.int(0, i);
      [dry[i], dry[j]] = [dry[j], dry[i]];
    }
    const n = Math.max(Math.min(2, dry.length), Math.round(dry.length * (theme.key === 'market' ? 0.55 : 0.4)));
    for (const r of dry.slice(0, n)) {
      // a pool across one end of the room, or the whole of a small one
      const alongX = r.w >= r.h;
      const len = alongX ? r.w : r.h;
      const span = len <= 6 ? len : Math.max(4, Math.round(len * rng.range(0.45, 0.7)));
      const from = rng.chance(0.5) ? 0 : len - span;
      for (let z = r.z; z < r.z + r.h; z++) {
        for (let x = r.x; x < r.x + r.w; x++) {
          const a = alongX ? x - r.x : z - r.z;
          if (a >= from && a < from + span && region[idx(x, z)] === r.id) water[idx(x, z)] = 1;
        }
      }
    }
  }

  for (const k of racks) taken[k.q] = 1;
  for (const r of real) {
    // a room's centre is where its drops land: open floor, as near the middle as there is, with nothing put on it
    const mx = r.x + r.w / 2 - 0.5;
    const mz = r.z + r.h / 2 - 0.5;
    let best = -1;
    let bd = Infinity;
    for (let z = r.z; z < r.z + r.h; z++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        const q = idx(x, z);
        if (cell[q] !== C.Open || taken[q] || lane[q]) continue;
        const dd = (x - mx) * (x - mx) + (z - mz) * (z - mz);
        if (dd < bd) {
          bd = dd;
          best = q;
        }
      }
    }
    if (best < 0) continue;
    r.cx = ((best % W) + 0.5) * CELL;
    r.cz = (Math.floor(best / W) + 0.5) * CELL;
    taken[best] = 1;
  }
  for (let q = 0; q < W * H; q++) {
    if (region[q] >= 0 && (cell[q] === C.Open || cell[q] === C.Door)) rooms[region[q]].cells.push(q);
  }
  for (const c of corridorRooms) {
    let x0 = W;
    let z0 = H;
    let x1 = 0;
    let z1 = 0;
    for (const q of c.cells) {
      const x = q % W;
      const z = (q - x) / W;
      x0 = Math.min(x0, x);
      z0 = Math.min(z0, z);
      x1 = Math.max(x1, x);
      z1 = Math.max(z1, z);
    }
    Object.assign(c, { x: x0, z: z0, w: x1 - x0 + 1, h: z1 - z0 + 1 });
  }

  const carveAlcove = (r: Room): { q: number; door: Door; nx: number; nz: number } | null => {
    const cands: { x: number; z: number; ox: number; oz: number; score: number }[] = [];
    const ins = doorInside(r).map((q) => [q % W, Math.floor(q / W)]);
    for (let z = r.z; z < r.z + r.h; z++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        if (cell[idx(x, z)] !== C.Open) continue;
        for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const ax = x + ox;
          const az = z + oz;
          if (ax < r.x || ax >= r.x + r.w || az < r.z || az >= r.z + r.h) {
            if (!inside(ax, az) || ax < 2 || az < 2 || ax > W - 3 || az > H - 3) continue;
            let ok = cell[idx(ax, az)] === C.Solid;
            for (let k = -1; k <= 1 && ok; k++) {
              for (let j = 0; j <= 1 && ok; j++) {
                const bx = ax + ox * j + (oz !== 0 ? k : 0);
                const bz = az + oz * j + (ox !== 0 ? k : 0);
                if (cell[idx(bx, bz)] !== C.Solid) ok = false;
              }
            }
            if (ox !== 0 && (z === r.z || z === r.z + r.h - 1)) ok = false;
            if (oz !== 0 && (x === r.x || x === r.x + r.w - 1)) ok = false;
            if (!ok) continue;
            let score = 0;
            for (const [dx, dz] of ins) score += Math.hypot(dx - x, dz - z);
            cands.push({ x: ax, z: az, ox, oz, score: score + rng.next() });
          }
        }
      }
    }
    if (!cands.length) return null;
    cands.sort((p, q) => q.score - p.score);
    const c = cands[0];
    const q = idx(c.x, c.z);
    cell[q] = C.Open;
    region[q] = r.id;
    ceil[q] = CORRIDOR_H;
    floorTex[q] = 255;
    r.cells.push(q);
    cell[q] = C.Door;
    const dr: Door = { id: doors.length, cx: c.x, cz: c.z, axis: c.ox !== 0 ? 'z' : 'x', rooms: [r.id], open: 0, locked: true, idle: 0 };
    doors.push(dr);
    return { q, door: dr, nx: -c.ox, nz: -c.oz };
  };

  const exitLift = carveAlcove(exitRoom);
  const startLift = carveAlcove(startRoom);
  if (!exitLift || !startLift) return null;
  (exitLift.door as Door & { lift?: string }).locked = true;
  const exitDoor = exitLift.door as Door & { lift?: string };
  exitDoor.lift = 'exit';
  (startLift.door as Door & { lift?: string }).lift = 'start';

  const fx = theme.fixture;
  for (const r of real) {
    const big = r.w * r.h;
    const nx = Math.max(1, Math.round(r.w / 3));
    const nz = Math.max(1, Math.round(r.h / 3));
    const along: 'x' | 'z' = r.w >= r.h ? 'x' : 'z';
    const bright = r.kind === 'boss' ? 1.25 : 1.0;
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const x = (r.x + ((i + 0.5) * r.w) / nx) * CELL;
        const z = (r.z + ((j + 0.5) * r.h) / nz) * CELL;
        const broken = r.kind !== 'start' && rng.chance(big > 40 ? 0.22 : 0.12);
        if (broken || cell[idx(Math.floor(x / CELL), Math.floor(z / CELL))] === C.Solid) continue;
        const y = r.ceil - 0.25;
        fixtures.push({ x, y, z, axis: along, len: 2.6, r: fx[0], g: fx[1], b: fx[2] });
        lights.push({ x, y: y - 0.3, z, r: fx[0] * 1.5 * bright, g: fx[1] * 1.5 * bright, b: fx[2] * 1.5 * bright, radius: 9 + r.ceil * 0.8, pool: true });
      }
    }
    const st = theme.styles[r.style];
    const nSigns = r.kind === 'loot' ? 1 : Math.min(4, 1 + Math.floor(big / 25));
    const walls = wallSpots(r);
    rng.shuffle(walls);
    let used = 0;
    const usedSpots: [number, number][] = [];
    for (const w of walls) {
      if (used >= nSigns) break;
      if (usedSpots.some(([ux, uz]) => Math.hypot(ux - w.x, uz - w.z) < 3)) continue;
      const key = rng.pick(st.signs);
      const [sw, sh, sy] = SIGN_SIZE[key];
      if (sy + sh / 2 > r.ceil - 0.3) continue;
      const lc = SIGN_LIGHT[key];
      decals.push({ key, x: w.x, y: sy, z: w.z, nx: w.nx, nz: w.nz, w: sw, h: sh, glow: lc ? 1 : 0 });
      if (lc) lights.push({ x: w.x + w.nx * 0.9, y: sy, z: w.z + w.nz * 0.9, r: lc[0] * 1.3, g: lc[1] * 1.3, b: lc[2] * 1.3, radius: 7.5 });
      usedSpots.push([w.x, w.z]);
      used++;
    }
  }
  for (const c of corridorRooms) {
    const lit = c.cells.filter((q) => cell[q] !== C.Door && !closets.includes(q));
    let k = lit.length <= 3 ? 0 : rng.int(0, 2);
    for (const q of lit) {
      if (k++ % 4 !== 0) continue;
      const x = ((q % W) + 0.5) * CELL;
      const z = (Math.floor(q / W) + 0.5) * CELL;
      const emergency = rng.chance(0.18);
      const col = emergency ? theme.emergency : fx;
      const along: 'x' | 'z' = isOpenAt(q + 1) || isOpenAt(q - 1) ? 'x' : 'z';
      fixtures.push({ x, y: CORRIDOR_H - 0.12, z, axis: along, len: 1.6, r: col[0], g: col[1], b: col[2] });
      lights.push({ x, y: CORRIDOR_H - 0.4, z, r: col[0] * 1.15, g: col[1] * 1.15, b: col[2] * 1.15, radius: 8, flicker: emergency || rng.chance(0.08) ? rng.range(0.5, 1) : undefined });
    }
  }
  for (const q of closets) {
    const n0 = theme.neon[rng.int(0, theme.neon.length - 1)];
    lights.push({ x: ((q % W) + 0.5) * CELL, y: 2.2, z: (Math.floor(q / W) + 0.5) * CELL, r: n0[0] * 1.2, g: n0[1] * 1.2, b: n0[2] * 1.2, radius: 6 });
  }
  for (const [lift, col] of [[exitLift, [0.35, 1.0, 0.55]], [startLift, [0.8, 0.9, 1.0]]] as const) {
    const x = ((lift.q % W) + 0.5) * CELL;
    const z = (Math.floor(lift.q / W) + 0.5) * CELL;
    lights.push({ x: x + lift.nx * 1.6, y: 2.6, z: z + lift.nz * 1.6, r: col[0] * 1.2, g: col[1] * 1.2, b: col[2] * 1.2, radius: 7 });
  }

  function isOpenAt(q: number) {
    return q >= 0 && q < W * H && (cell[q] === C.Open || cell[q] === C.Door);
  }

  function wallSpots(r: Room) {
    const out: { x: number; z: number; nx: number; nz: number }[] = [];
    for (let z = r.z; z < r.z + r.h; z++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        if (cell[idx(x, z)] !== C.Open) continue;
        for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const ax = x + ox;
          const az = z + oz;
          if (ax >= r.x && ax < r.x + r.w && az >= r.z && az < r.z + r.h) continue;
          if (cell[idx(ax, az)] !== C.Solid) continue;
          const wx = (x + 0.5 + ox * 0.5) * CELL;
          const wz = (z + 0.5 + oz * 0.5) * CELL;
          let nearDoor = false;
          for (const di of r.doors) {
            const dr = doors[di];
            if (Math.abs(dr.cx - ax) + Math.abs(dr.cz - az) <= 1) nearDoor = true;
          }
          if (!nearDoor) out.push({ x: wx, z: wz, nx: -ox, nz: -oz });
        }
      }
    }
    return out;
  }

  const free = (r: Room, margin = 1): number[] => {
    const out: number[] = [];
    const ins = doorInside(r);
    for (let z = r.z + margin; z < r.z + r.h - margin; z++) {
      for (let x = r.x + margin; x < r.x + r.w - margin; x++) {
        const q = idx(x, z);
        if (cell[q] !== C.Open || taken[q]) continue;
        if (ins.some((iq) => Math.abs((iq % W) - x) + Math.abs(Math.floor(iq / W) - z) < 2)) continue;
        out.push(q);
      }
    }
    return rng.shuffle(out);
  };
  /** where a room's foes can appear: off the walls and doors if there is room for that, and never nowhere */
  const spawnable = (r: Room): number[] => {
    let out = free(r, 1);
    if (out.length < 3) out = free(r, 0);
    if (!out.length) out = [idx(Math.floor(r.cx / CELL), Math.floor(r.cz / CELL))];
    return out;
  };
  const center = (q: number, jitter = 0.6): [number, number] => [((q % W) + 0.5 + rng.range(-jitter, jitter) * 0.5) * CELL, (Math.floor(q / W) + 0.5 + rng.range(-jitter, jitter) * 0.5) * CELL];

  const corners = (x: number, z: number, rot: number, f: Foot, m: number): [number, number][] => {
    const c = Math.cos(rot);
    const sn = Math.sin(rot);
    const hw = (f.round ?? f.hw) + m;
    const hd = (f.round ?? f.hd) + m;
    return [
      [-hw, -hd],
      [hw, -hd],
      [hw, hd],
      [-hw, hd],
    ].map(([a, b]) => [x + a * c - b * sn, z + a * sn + b * c]);
  };
  const overlap = (A: [number, number][], B: [number, number][]) => {
    for (const P of [A, B]) {
      for (let i = 0; i < 4; i++) {
        const [x0, z0] = P[i];
        const [x1, z1] = P[(i + 1) % 4];
        const ax = -(z1 - z0);
        const az = x1 - x0;
        let a0 = Infinity;
        let a1 = -Infinity;
        let b0 = Infinity;
        let b1 = -Infinity;
        for (const [x, z] of A) {
          const d = x * ax + z * az;
          a0 = Math.min(a0, d);
          a1 = Math.max(a1, d);
        }
        for (const [x, z] of B) {
          const d = x * ax + z * az;
          b0 = Math.min(b0, d);
          b1 = Math.max(b1, d);
        }
        if (a1 < b0 || b1 < a0) return false;
      }
    }
    return true;
  };
  const roomBoxes: [number, number][][] = [];
  const footFits = (r: Room, x: number, z: number, rot: number, f: Foot, solid: boolean, margin = 0.08) => {
    const box = corners(x, z, rot, f, margin);
    const pts: [number, number][] = [...box, [x, z]];
    for (let i = 0; i < 4; i++) pts.push([(box[i][0] + box[(i + 1) % 4][0]) / 2, (box[i][1] + box[(i + 1) % 4][1]) / 2]);
    for (const [px, pz] of pts) {
      const cx = Math.floor(px / CELL);
      const cz = Math.floor(pz / CELL);
      if (!inside(cx, cz)) return false;
      const q = idx(cx, cz);
      if (cell[q] !== C.Open || region[q] !== r.id) return false;
    }
    if (solid) for (const o of roomBoxes) if (overlap(box, o)) return false;
    return true;
  };
  const addProp = (key: string, v: number, x: number, z: number, rot: number, wall: boolean) => {
    const kit = propKit(key);
    const f = propFoot(key, v);
    const spot: PropSpot = { key, v, x, z, rot, h: f.h, solid: 0, wall };
    if (!kit.clutter) {
      if (f.round) spot.solid = f.round;
      else {
        spot.solid = 1;
        spot.box = [f.hw, f.hd, rot];
      }
      roomBoxes.push(corners(x, z, rot, f, 0.05));
    }
    props.push(spot);
    const L = propLight(key, v);
    if (L) {
      const fx = -Math.sin(rot) * L.fwd;
      const fz = Math.cos(rot) * L.fwd;
      lights.push({ x: x + fx, y: L.y, z: z + fz, r: L.c[0], g: L.c[1], b: L.c[2], radius: L.r });
    }
  };
  const wallCells = (r: Room) => {
    const out: { q: number; x: number; z: number; nx: number; nz: number }[] = [];
    for (let z = r.z; z < r.z + r.h; z++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        const q = idx(x, z);
        if (cell[q] !== C.Open || taken[q]) continue;
        let nearDoor = false;
        for (const d of doors) if (Math.abs(d.cx - x) + Math.abs(d.cz - z) <= 1) nearDoor = true;
        if (nearDoor) continue;
        for (const [ox, oz] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const ax = x + ox;
          const az = z + oz;
          if (ax >= r.x && ax < r.x + r.w && az >= r.z && az < r.z + r.h) continue;
          if (!inside(ax, az) || cell[idx(ax, az)] !== C.Solid) continue;
          out.push({ q, x: (x + 0.5 + ox * 0.5) * CELL, z: (z + 0.5 + oz * 0.5) * CELL, nx: -ox, nz: -oz });
        }
      }
    }
    return rng.shuffle(out);
  };
  const underSign = (x: number, z: number, nx: number, nz: number, hw: number, h: number) => {
    for (const d of decals) {
      if (d.nx !== nx || d.nz !== nz) continue;
      const dx = d.x - x;
      const dz = d.z - z;
      if (Math.abs(dx * nx + dz * nz) > 0.3) continue;
      const along = Math.abs(dx * -nz + dz * nx);
      if (along < d.w / 2 + hw + 0.1 && d.y - d.h / 2 < h + 0.15) return true;
    }
    return false;
  };

  function placeProps(r: Room, st: RoomStyle, cells: number[]) {
    roomBoxes.length = 0;
    const area = r.cells.length;
    for (const k of racks) {
      if (region[k.q] !== r.id) continue;
      addProp('rack', 2, ((k.q % W) + 0.5) * CELL, (Math.floor(k.q / W) + 0.5) * CELL, k.alongX ? 0 : Math.PI / 2, false);
    }
    if (r.hold) {
      const gen = r.role === 'generator';
      addProp(gen ? 'pump' : 'console', gen ? 0 : 1, r.hold.x, r.hold.z, r.w >= r.h ? 0 : Math.PI / 2, false);
      props[props.length - 1].fixed = true;
    }
    // each zone's own piece of furniture goes in first, so every fight there has it to hand
    const fights = r.kind !== 'loot' && r.kind !== 'start';
    const own: string[] = !fights ? [] : theme.key === 'labs' ? ['cryo', 'cryo'] : theme.key === 'hydro' ? ['tank'] : [];
    const nWall = st.wallProps.length ? Math.min(4, 1 + Math.floor(area / 22)) : 0;
    let placedWall = 0;
    for (const w of wallCells(r)) {
      if (placedWall >= nWall) break;
      if (taken[w.q]) continue;
      const key = rng.pick(st.wallProps);
      const v = rng.int(0, propKit(key).n - 1);
      const f = propFoot(key, v);
      if (f.hw * 2 > CELL - 0.2) continue;
      const slide = rng.range(-1, 1) * (CELL / 2 - f.hw - 0.1);
      const tx = -w.nz;
      const tz = w.nx;
      const x = w.x + w.nx * (f.hd + 0.05) + tx * slide;
      const z = w.z + w.nz * (f.hd + 0.05) + tz * slide;
      const rot = Math.atan2(-w.nx, w.nz);
      if (underSign(x, z, w.nx, w.nz, f.hw, f.h)) continue;
      if (!footFits(r, x, z, rot, f, true, 0.02)) continue;
      addProp(key, v, x, z, rot, true);
      taken[w.q] = 1;
      placedWall++;
    }
    const nCover = r.kind === 'boss' ? 6 : Math.min(6, 1 + Math.floor(area / 13));
    let placed = 0;
    for (let i = cells.length - 1; i >= 0 && placed < nCover; i--) {
      const q = cells[i];
      if (taken[q]) continue;
      const key = own.pop() ?? rng.pick(st.props);
      const v = rng.int(0, propKit(key).n - 1);
      const f = propFoot(key, v);
      const rot = rng.int(0, 3) * (Math.PI / 2) + rng.range(-0.12, 0.12);
      let ok = false;
      for (let t = 0; t < 4 && !ok; t++) {
        const [x, z] = center(q, 0.5 - t * 0.15);
        if (footFits(r, x, z, rot, f, true)) {
          addProp(key, v, x, z, rot, false);
          ok = true;
        }
      }
      if (!ok) continue;
      taken[q] = 1;
      cells.splice(i, 1);
      placed++;
    }
    const nClutter = st.clutter.length ? rng.int(1, Math.min(4, 1 + Math.floor(area / 18))) : 0;
    for (let i = 0; i < nClutter; i++) {
      const q = rng.pick(r.cells);
      if (cell[q] !== C.Open || taken[q]) continue;
      const key = rng.pick(st.clutter);
      const kit = propKit(key);
      const v = rng.int(0, kit.n - 1);
      const f = propFoot(key, v);
      const [x, z] = center(q, 0.8);
      const rot = rng.range(0, Math.PI * 2);
      if (!footFits(r, x, z, rot, f, true)) continue;
      addProp(key, v, x, z, rot, false);
    }
  }

  const roster = (): EnemyKind[] => {
    const k: EnemyKind[] = ['skitter', 'warden'];
    if (depth >= 1) k.push('kite');
    if (depth >= 2) k.push('doll', 'spindle', 'gnat', 'sentry', 'tick');
    if (depth >= 3) k.push('ox', 'bulwark', 'ram', 'auger');
    if (depth >= 4) k.push('mortar', 'lancer', 'brood');
    return k;
  };
  const weights = (k: EnemyKind): number =>
    ({ skitter: 1.2, warden: 1.4, kite: 0.9, doll: depth >= 4 ? 1 : 0.6, spindle: depth >= 4 ? 0.8 : 0.45, ox: depth >= 5 ? 0.6 : 0.35, matriarch: 0, sentry: 0.5, bulwark: depth >= 5 ? 0.7 : 0.5, mortar: 0.5, gnat: 0.7, lancer: 0.45, tick: depth >= 5 ? 0.45 : 0.3, ram: depth >= 5 ? 0.6 : 0.45, auger: depth >= 5 ? 0.6 : 0.4, brood: depth >= 6 ? 0.4 : 0.3 })[k];

  const fillWave = (budget: number, cellsPool: number[], elite: number): Spawn[] => {
    const kinds = roster();
    const out: Spawn[] = [];
    let b = budget;
    let guard = 0;
    while (b > 0.9 && guard++ < 40) {
      const kind = rng.weighted(kinds, kinds.map(weights));
      if (COST[kind] > b + 0.5) continue;
      const q = cellsPool.length ? cellsPool[out.length % cellsPool.length] : -1;
      if (q < 0) break;
      const pack = kind === 'tick' ? Math.max(1, Math.min(rng.int(2, 3), Math.floor((b + 0.5) / COST.tick))) : 1;
      for (let j = 0; j < pack; j++) {
        const [x, z] = center(q, 0.8);
        out.push({ kind, x, z, elite: rng.chance(elite) });
        b -= COST[kind];
      }
    }
    return out;
  };

  for (const r of real) {
    if (r.kind === 'start') continue;
    const area = r.cells.length;
    const cells = free(r);
    placeProps(r, theme.styles[r.style], cells);
    if (theme.key === 'core' && r.kind !== 'loot' && r.kind !== 'boss') {
      const want = Math.max(2, Math.min(4, Math.round(area / 16)));
      const got: number[] = [];
      for (const q of free(r, 1)) {
        if (got.length >= want) break;
        const x = q % W;
        const z = (q - x) / W;
        if (r.hold && Math.hypot((x + 0.5) * CELL - r.hold.x, (z + 0.5) * CELL - r.hold.z) < CELL * 1.6) continue;
        if (got.some((o) => Math.abs((o % W) - x) + Math.abs(Math.floor(o / W) - z) < 3)) continue;
        got.push(q);
        taken[q] = 1;
        vents.push({ room: r.id, x: (x + 0.5) * CELL, z: (z + 0.5) * CELL, phase: got.length / want });
      }
    }
    if (r.kind === 'loot') {
      const loot: PickupKind[] = rng.shuffle(['armor', 'healthBig', 'ammoBullets', 'ammoShells', 'ammoCells', 'health'] as PickupKind[]).slice(0, 4);
      for (const k of loot) {
        const q = cells.pop();
        if (q === undefined) break;
        taken[q] = 1;
        const [x, z] = center(q, 0.3);
        pickups.push({ kind: k, x, z });
      }
      continue;
    }
    for (let i = 0; i < (area > 40 ? 2 : 1); i++) {
      const q = cells.pop();
      if (q === undefined) break;
      taken[q] = 1;
      const [x, z] = center(q, 0.3);
      pickups.push({ kind: rng.pick(['health', 'ammoBullets', 'ammoShells', 'armor'] as PickupKind[]), x, z });
    }
    const elite = depth >= 4 ? 0.06 + depth * 0.015 : 0;
    let budget = 3 + depth * 1.35 + area / 16;
    if (r.kind === 'hall') budget *= 1.3;
    if (r.kind === 'exit') budget *= 1.45;
    if (r.kind === 'boss') budget = 4 + depth;
    const nWaves = r.kind === 'boss' ? 1 : area < 26 ? 1 : area < 60 ? 2 : 3;
    const spawnCells = spawnable(r);
    /** the free cell farthest from every door: the back of the room */
    const back = (pool: number[]): number | undefined => {
      const ins = doorInside(r);
      let best: number | undefined;
      let bd = -1;
      for (const q of pool) {
        if (taken[q]) continue;
        let dd = Infinity;
        for (const iq of ins) dd = Math.min(dd, Math.hypot((iq % W) - (q % W), Math.floor(iq / W) - Math.floor(q / W)));
        if (dd > bd) {
          bd = dd;
          best = q;
        }
      }
      return best;
    };
    if (r.role === 'holdout' || r.role === 'generator') {
      // they keep coming until the machine is done: three packs, which the game sends round and round
      for (let w = 0; w < 3; w++) r.waves.push(fillWave(budget * 0.42 + depth * 0.2, rng.shuffle(spawnCells.slice()), elite));
      continue;
    }
    if (r.role === 'lair') {
      // one huge named monster in the middle, with a little company
      // bosses that only just became possible at this depth are likelier, so later floors bring new faces
      const pick = LAIR_BOSSES.map((b, i) => [b, i] as const).filter(([b]) => b.minDepth <= depth);
      const [, li] = rng.weighted(pick, pick.map(([b]) => 1 + b.minDepth * 0.8));
      const wave = fillWave(budget * 0.3 + depth * 0.15, rng.shuffle(spawnable(r).slice()), 0);
      wave.unshift({ kind: LAIR_BOSSES[li].kind, x: r.cx, z: r.cz, lord: li });
      r.waves.push(wave);
      continue;
    }
    if (r.role === 'vault') {
      // what it is all for sits in plain sight at the back; the guard is heavier than the room's size would earn
      const q = back(free(r, 0));
      if (q === undefined) r.role = undefined;
      else {
        taken[q] = 1;
        pickups.push({ kind: 'cache', x: ((q % W) + 0.5) * CELL, z: (Math.floor(q / W) + 0.5) * CELL });
        const e = Math.max(0.3, elite * 3);
        const cellsNow = spawnable(r);
        r.waves.push(fillWave(budget * 0.85, cellsNow, e));
        r.waves.push(fillWave(budget * 0.85 + depth * 0.4, rng.shuffle(cellsNow.slice()), e));
        continue;
      }
    }
    if (r.role === 'gauntlet') {
      // sentry guns down both long walls, and the room's usual company between them
      const alongX = r.w >= r.h;
      const LA = alongX ? r.w : r.h;
      const SH = alongX ? r.h : r.w;
      const keep = keepOf(r);
      const guns: Spawn[] = [];
      const want = Math.min(6, 3 + Math.floor(depth / 3));
      for (let i = 0; i < want; i++) {
        const a = Math.round(1 + ((LA - 3) * (i + 0.5)) / want);
        for (const b of i % 2 ? [SH - 1, 0] : [0, SH - 1]) {
          const q = alongX ? idx(r.x + a, r.z + b) : idx(r.x + b, r.z + a);
          if (cell[q] !== C.Open || taken[q] || keep.has(q)) continue;
          taken[q] = 1;
          guns.push({ kind: 'sentry', x: ((q % W) + 0.5) * CELL, z: (Math.floor(q / W) + 0.5) * CELL });
          break;
        }
      }
      if (guns.length < 2) r.role = undefined;
      else {
        const cellsNow = spawnable(r);
        r.waves.push([...guns, ...fillWave(budget * 0.3, cellsNow, elite)]);
        r.waves.push(fillWave(budget * 0.5 + depth * 0.4, rng.shuffle(cellsNow.slice()), elite));
        continue;
      }
    }
    const w0 = fillWave(budget * (nWaves === 1 ? 1 : 0.45), spawnCells, elite);
    r.waves.push(w0);
    for (let w = 1; w < nWaves; w++) r.waves.push(fillWave((budget * 0.55) / (nWaves - 1) + depth * 0.4, rng.shuffle(spawnCells.slice()), elite));
    if (r.kind === 'boss') {
      r.waves[0] = [{ kind: 'matriarch', x: r.cx, z: r.cz }];
    }
    if (r.role === 'courier') {
      const q = back(spawnCells);
      if (q === undefined) {
        r.role = undefined;
        if (objective === 'keycard') objective = 'lift';
      } else r.waves[0].push({ kind: 'skitter', x: ((q % W) + 0.5) * CELL, z: (Math.floor(q / W) + 0.5) * CELL, courier: true });
    }
  }
  // a generator floor needs both its generators: if a room could not take one, the lift just works
  if (objective === 'generators' && real.filter((r) => r.role === 'generator').length < 2) {
    objective = 'lift';
    for (const r of real) if (r.role === 'generator') r.role = 'holdout';
  }
  for (const c of corridorRooms) {
    const open = c.cells.filter((q) => cell[q] === C.Open && !closets.includes(q));
    if (open.length < 5 || !rng.chance(0.4 + depth * 0.04)) continue;
    const kinds = (depth >= 3 ? ['skitter', 'warden', 'kite', 'tick'] : ['skitter', 'warden', 'kite']) as EnemyKind[];
    const pack = 1 + (wide.has(c.id) ? 1 : 0) + (depth >= 4 && rng.chance(0.5) ? 1 : 0);
    const wave: Spawn[] = [];
    const mid = Math.floor(open.length / 2);
    for (let i = 0; i < pack; i++) {
      const [x, z] = center(open[(mid + i) % open.length], 0.4);
      wave.push({ kind: rng.pick(kinds), x, z });
    }
    c.waves.push(wave);
  }
  for (const q of closets) {
    pickups.push({ kind: rng.pick(['armor', 'healthBig', 'ammoBullets', 'ammoShells', 'ammoCells', 'armorBig'] as PickupKind[]), x: ((q % W) + 0.5) * CELL, z: (Math.floor(q / W) + 0.5) * CELL });
  }
  const putGun = (home: Room | undefined, kind: PickupKind, nearX?: number, nearZ?: number) => {
    if (!home) return;
    let cs = free(home, home === startRoom ? 0 : 1);
    if (nearX !== undefined && nearZ !== undefined) {
      const dist = (q: number) => Math.hypot((q % W) + 0.5 - nearX, Math.floor(q / W) + 0.5 - nearZ);
      cs = cs.sort((a, b) => dist(a) - dist(b));
    }
    const q = cs[0] ?? home.cells[0];
    const [x, z] = center(q, 0);
    pickups.push({ kind, x, z });
    taken[q] = 1;
  };
  const nearest = real.filter((r) => r.kind === 'combat' || r.kind === 'hall').sort((p, q) => d(p, startRoom) - d(q, startRoom))[0];
  const supply = real.find((r) => r.kind === 'loot') ?? nearest;
  const near = real.filter((r) => r.kind === 'combat' || r.kind === 'hall' || r.kind === 'loot').sort((p, q) => d(p, startRoom) - d(q, startRoom));
  const room = (i: number) => near[Math.min(i, near.length - 1)] ?? supply;
  if (depth === 1) {
    putGun(startRoom, 'wKestrel', (startLift.q % W) + 0.5 + startLift.nx * 2.5, Math.floor(startLift.q / W) + 0.5 + startLift.nz * 2.5);
    putGun(startRoom, 'wViper');
    putGun(nearest ?? supply, 'wBreaker');
    putGun(supply ?? room(1), 'wWasp');
    putGun(room(1), 'wUzi');
    putGun(room(2), 'wPaint');
  } else if (depth === 2) {
    putGun(supply, 'wLance');
    putGun(room(0), 'wHawk');
    putGun(room(2), 'wThumper');
    putGun(room(1), 'wCrossbow');
    putGun(room(0), 'wBurst');
    putGun(room(3), 'wFlamer');
  } else if (depth === 3) {
    putGun(supply, 'wLance');
    putGun(room(0), 'wOsprey');
    putGun(room(2), 'wTempest');
    putGun(room(1), 'wLaser');
  } else if (depth === 4) {
    putGun(supply, 'wComet');
    putGun(room(1), 'wThumper');
    putGun(room(2), 'wMortar');
  } else {
    putGun(supply, rng.pick(['wComet', 'wTempest', 'wOsprey', 'wThumper', 'wMortar', 'wFlamer', 'wCrossbow', 'wBurst'] as PickupKind[]));
  }
  // black-market kiosk in the arrival room, a few steps from the lift, facing into the room
  let market: FloorPlan['market'];
  {
    const lx = (startLift.q % W) + 0.5 + startLift.nx * 3;
    const lz = Math.floor(startLift.q / W) + 0.5 + startLift.nz * 3;
    const cs = free(startRoom, 0).sort((a, b) => Math.hypot((a % W) + 0.5 - lx, Math.floor(a / W) + 0.5 - lz) - Math.hypot((b % W) + 0.5 - lx, Math.floor(b / W) + 0.5 - lz));
    const q = cs.find((c) => Math.hypot((c % W) + 0.5 - lx, Math.floor(c / W) + 0.5 - lz) > 1.2) ?? cs[0];
    if (q !== undefined) {
      const [x, z] = center(q, 0);
      taken[q] = 1;
      market = { x, z, yaw: Math.atan2(startRoom.cx - x, startRoom.cz - z) };
    }
  }

  for (const lift of [exitLift, startLift]) {
    const x = ((lift.q % W) + 0.5) * CELL;
    const z = (Math.floor(lift.q / W) + 0.5) * CELL;
    const px = lift.nz !== 0 ? 1 : 0;
    const pz = lift.nx !== 0 ? 1 : 0;
    const side = rng.chance(0.5) ? 1 : -1;
    const wx = x + lift.nx * CELL * 0.5 + px * side * CELL;
    const wz = z + lift.nz * CELL * 0.5 + pz * side * CELL;
    const gx = Math.floor(wx / CELL - lift.nx * 0.5 + 0.001);
    const gz = Math.floor(wz / CELL - lift.nz * 0.5 + 0.001);
    if (inside(gx, gz) && cell[idx(gx, gz)] === C.Solid) {
      decals.push({ key: lift === exitLift ? 'lift_down' : 'lift_up', x: wx, y: 1.7, z: wz, nx: lift.nx, nz: lift.nz, w: 1.5, h: 1.5, glow: 0 });
    }
  }

  const sx = ((startLift.q % W) + 0.5) * CELL - startLift.nx * 0.85;
  const sz = (Math.floor(startLift.q / W) + 0.5) * CELL - startLift.nz * 0.85;
  const ex = ((exitLift.q % W) + 0.5) * CELL;
  const ez = (Math.floor(exitLift.q / W) + 0.5) * CELL;
  return {
    seed,
    depth,
    w: W,
    h: H,
    cell,
    region,
    ceil,
    blockH,
    floorTex,
    water,
    rooms,
    doors,
    lights,
    fixtures,
    decals,
    props,
    pickups,
    market,
    start: { x: sx, z: sz, yaw: Math.atan2(-startLift.nx, -startLift.nz) },
    exit: { x: ex, z: ez, room: exitRoom.id },
    boss,
    objective,
    tracks,
    vents,
  };
}

export type { Theme };

class Heap {
  private ids: number[] = [];
  private pr: number[] = [];
  get size() {
    return this.ids.length;
  }
  push(id: number, p: number) {
    const ids = this.ids;
    const pr = this.pr;
    ids.push(id);
    pr.push(p);
    let i = ids.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (pr[parent] <= pr[i]) break;
      [ids[parent], ids[i]] = [ids[i], ids[parent]];
      [pr[parent], pr[i]] = [pr[i], pr[parent]];
      i = parent;
    }
  }
  pop(): number {
    const ids = this.ids;
    const pr = this.pr;
    const top = ids[0];
    const lastId = ids.pop()!;
    const lastP = pr.pop()!;
    if (ids.length) {
      ids[0] = lastId;
      pr[0] = lastP;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < ids.length && pr[l] < pr[m]) m = l;
        if (r < ids.length && pr[r] < pr[m]) m = r;
        if (m === i) break;
        [ids[m], ids[i]] = [ids[i], ids[m]];
        [pr[m], pr[i]] = [pr[i], pr[m]];
        i = m;
      }
    }
    return top;
  }
}

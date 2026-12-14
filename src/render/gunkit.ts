// Builds a 3D look for every gun that has no hand-made model, out of boxes and
// cylinders, in the same space as the original gun parts of rin.glb:
// x = side, y = up, z = forward along the barrel, the grip at the origin (the hand).
//
// Vertex colours are linear RGB; alpha is the material flag the cast shader reads:
// 1 matte, 0.75 plastic (small shine), 0.5 metal (strong shine), 0 glowing (unlit).

import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GunId } from '../data/defs';

type V3 = [number, number, number];
type Mat = 'matte' | 'plastic' | 'metal' | 'glow';
const FLAG: Record<Mat, number> = { matte: 1, plastic: 0.75, metal: 0.5, glow: 0 };

interface Part {
  shape: 'box' | 'cyl' | 'cone';
  /** centre */
  at: V3;
  /** box: width, height, length; cyl/cone: radius, radius2 (cone tip), length */
  size: V3;
  col: V3;
  mat: Mat;
  /** cylinders: axis they run along (default z, along the barrel) */
  axis?: 'x' | 'y' | 'z';
  /** turn around the up axis (radians) */
  yaw?: number;
  /** turn around the side axis (radians) */
  pitch?: number;
  seg?: number;
}

const BLACK: V3 = [0.015, 0.018, 0.02];
const GRIP: V3 = [0.025, 0.03, 0.03];
const STEEL: V3 = [0.26, 0.28, 0.29];
const GUNMETAL: V3 = [0.045, 0.05, 0.06];
const CHROME: V3 = [0.55, 0.56, 0.6];
const BONE: V3 = [0.78, 0.75, 0.67];
const RUST: V3 = [0.76, 0.16, 0.03];
const OLIVE: V3 = [0.07, 0.1, 0.03];
const WOOD: V3 = [0.2, 0.07, 0.02];
const TAN: V3 = [0.42, 0.3, 0.15];

const box = (at: V3, size: V3, col: V3, mat: Mat = 'plastic', o: Partial<Part> = {}): Part => ({ shape: 'box', at, size, col, mat, ...o });
const cyl = (at: V3, r: number, len: number, col: V3, mat: Mat = 'metal', o: Partial<Part> = {}): Part => ({ shape: 'cyl', at, size: [r, r, len], col, mat, ...o });
const cone = (at: V3, r: number, len: number, col: V3, mat: Mat = 'plastic', o: Partial<Part> = {}): Part => ({ shape: 'cone', at, size: [r, 0.004, len], col, mat, ...o });

export interface GunLook {
  parts: Part[];
  /** muzzle point, in the same space */
  muzzle: V3;
}

export const GUN_LOOKS: Partial<Record<GunId, GunLook>> = {
  viper: {
    muzzle: [0, 0.07, 0.31],
    parts: [
      box([0, -0.045, -0.005], [0.034, 0.1, 0.046], WOOD, 'plastic', { pitch: -0.25 }),
      box([0, 0.035, 0.05], [0.036, 0.055, 0.11], CHROME, 'metal'),
      cyl([0, 0.045, 0.07], 0.03, 0.065, STEEL, 'metal', { seg: 6 }),
      cyl([0, 0.07, 0.2], 0.014, 0.21, CHROME, 'metal'),
      box([0, 0.088, 0.2], [0.012, 0.012, 0.2], GUNMETAL, 'metal'),
      box([0, 0.0, 0.035], [0.008, 0.03, 0.03], GUNMETAL, 'metal'),
    ],
  },
  wasp: {
    muzzle: [0, 0.06, 0.22],
    parts: [
      box([0, 0.05, 0.08], [0.036, 0.06, 0.2], BLACK),
      box([0, 0.083, 0.08], [0.038, 0.012, 0.2], [0.9, 0.62, 0.02], 'plastic'),
      box([0, -0.045, 0.0], [0.032, 0.1, 0.042], GRIP, 'matte', { pitch: -0.2 }),
      box([0, -0.15, 0.02], [0.026, 0.12, 0.03], STEEL, 'metal'),
      cyl([0, 0.06, 0.2], 0.011, 0.05, GUNMETAL),
    ],
  },
  uzi: {
    muzzle: [0, 0.05, 0.26],
    parts: [
      box([0, 0.05, 0.06], [0.046, 0.07, 0.26], GUNMETAL, 'metal'),
      box([0, -0.07, 0.03], [0.032, 0.17, 0.036], BLACK, 'plastic'),
      box([0, -0.17, 0.03], [0.028, 0.06, 0.032], STEEL, 'metal'),
      cyl([0, 0.05, 0.215], 0.013, 0.07, BLACK),
      box([0, 0.03, -0.11], [0.04, 0.014, 0.12], STEEL, 'metal'),
      box([0, 0.092, 0.02], [0.01, 0.016, 0.03], BLACK),
    ],
  },
  hawk: {
    muzzle: [0, 0.07, 0.58],
    parts: [
      box([0, 0.06, 0.16], [0.046, 0.08, 0.36], OLIVE),
      box([0, 0.04, -0.12], [0.04, 0.075, 0.18], BLACK),
      cyl([0, 0.07, 0.45], 0.014, 0.24, GUNMETAL),
      box([0, 0.07, 0.37], [0.04, 0.05, 0.12], BLACK, 'matte'),
      box([0, -0.08, 0.13], [0.03, 0.14, 0.055], BLACK, 'plastic', { pitch: 0.25 }),
      box([0, -0.04, 0.0], [0.03, 0.09, 0.04], GRIP, 'matte', { pitch: -0.25 }),
      box([0, 0.125, 0.12], [0.02, 0.035, 0.14], BLACK),
      box([0, 0.07, 0.575], [0.03, 0.025, 0.03], STEEL, 'metal'),
    ],
  },
  burst: {
    muzzle: [0, 0.065, 0.5],
    parts: [
      box([0, 0.06, 0.12], [0.05, 0.085, 0.46], [0.6, 0.62, 0.66], 'plastic'),
      box([0, 0.06, 0.12], [0.052, 0.02, 0.44], [0.03, 0.04, 0.05], 'plastic'),
      box([0.027, 0.075, 0.2], [0.004, 0.012, 0.22], [0.2, 0.9, 2.2], 'glow'),
      box([-0.027, 0.075, 0.2], [0.004, 0.012, 0.22], [0.2, 0.9, 2.2], 'glow'),
      cyl([0, 0.065, 0.42], 0.013, 0.12, GUNMETAL),
      cyl([0, 0.065, 0.48], 0.02, 0.03, BLACK),
      box([0, -0.07, -0.04], [0.03, 0.12, 0.05], BLACK, 'plastic', { pitch: 0.2 }),
      box([0, -0.04, 0.08], [0.03, 0.09, 0.04], GRIP, 'matte', { pitch: -0.25 }),
      box([0, 0.125, 0.1], [0.03, 0.03, 0.1], BLACK),
      box([0, 0.14, 0.1], [0.024, 0.006, 0.05], [0.2, 0.9, 2.2], 'glow'),
    ],
  },
  osprey: {
    muzzle: [0, 0.07, 0.74],
    parts: [
      box([0, 0.04, 0.04], [0.046, 0.08, 0.52], TAN),
      box([0, 0.02, -0.2], [0.05, 0.11, 0.1], TAN),
      cyl([0, 0.07, 0.5], 0.012, 0.46, GUNMETAL),
      cyl([0, 0.075, 0.72], 0.02, 0.05, BLACK),
      cyl([0, 0.145, 0.1], 0.026, 0.28, BLACK, 'metal'),
      cyl([0, 0.145, 0.245], 0.02, 0.01, [0.2, 0.9, 1.4], 'glow'),
      box([0, 0.11, 0.1], [0.02, 0.03, 0.06], BLACK),
      box([0.03, -0.03, 0.42], [0.008, 0.12, 0.008], STEEL, 'metal', { pitch: 0.4 }),
      box([-0.03, -0.03, 0.42], [0.008, 0.12, 0.008], STEEL, 'metal', { pitch: 0.4 }),
    ],
  },
  crossbow: {
    muzzle: [0, 0.075, 0.46],
    parts: [
      box([0, 0.04, 0.1], [0.04, 0.05, 0.42], WOOD),
      box([0, -0.04, -0.02], [0.03, 0.09, 0.04], WOOD, 'plastic', { pitch: -0.3 }),
      box([0.11, 0.065, 0.27], [0.2, 0.02, 0.026], BLACK, 'plastic', { yaw: 0.45 }),
      box([-0.11, 0.065, 0.27], [0.2, 0.02, 0.026], BLACK, 'plastic', { yaw: -0.45 }),
      box([0, 0.065, 0.31], [0.05, 0.03, 0.03], STEEL, 'metal'),
      box([0, 0.066, 0.13], [0.39, 0.004, 0.004], BONE, 'matte'),
      cyl([0, 0.075, 0.27], 0.006, 0.34, BONE, 'matte'),
      cone([0, 0.075, 0.455], 0.014, 0.035, [0.9, 0.08, 0.05], 'metal'),
    ],
  },
  tempest: {
    muzzle: [0, 0.06, 0.6],
    parts: [
      ...[0, 1, 2, 3, 4, 5].map((k) => cyl([Math.cos((k * Math.PI) / 3) * 0.03, 0.06 + Math.sin((k * Math.PI) / 3) * 0.03, 0.36], 0.01, 0.44, STEEL, 'metal', { seg: 6 })),
      cyl([0, 0.06, 0.52], 0.048, 0.025, GUNMETAL),
      cyl([0, 0.06, 0.24], 0.05, 0.03, GUNMETAL),
      box([0, 0.05, 0.05], [0.1, 0.1, 0.2], BLACK),
      box([0.09, -0.03, 0.05], [0.07, 0.11, 0.13], OLIVE, 'matte'),
      box([0.09, 0.03, 0.05], [0.074, 0.012, 0.135], RUST, 'plastic'),
      box([0, 0.12, 0.08], [0.02, 0.05, 0.12], BLACK),
      box([0, -0.05, -0.02], [0.03, 0.09, 0.04], GRIP, 'matte', { pitch: -0.25 }),
    ],
  },
  laser: {
    muzzle: [0, 0.06, 0.5],
    parts: [
      box([0, 0.06, 0.16], [0.052, 0.075, 0.4], [0.82, 0.83, 0.88]),
      box([0.028, 0.06, 0.16], [0.004, 0.02, 0.36], [2.2, 0.15, 0.2], 'glow'),
      box([-0.028, 0.06, 0.16], [0.004, 0.02, 0.36], [2.2, 0.15, 0.2], 'glow'),
      box([0, 0.03, -0.1], [0.044, 0.065, 0.14], [0.82, 0.83, 0.88]),
      cyl([0, 0.06, 0.4], 0.032, 0.06, BLACK),
      cone([0, 0.06, 0.46], 0.026, 0.06, [2.4, 0.2, 0.25], 'glow', { seg: 4 }),
      box([0, -0.04, 0.0], [0.03, 0.09, 0.04], BLACK, 'matte', { pitch: -0.25 }),
      box([0, 0.105, 0.12], [0.03, 0.02, 0.08], BLACK),
    ],
  },
  flamer: {
    muzzle: [0, 0.06, 0.47],
    parts: [
      box([0, 0.055, 0.12], [0.05, 0.07, 0.34], [0.35, 0.04, 0.02]),
      cyl([0, 0.06, 0.37], 0.02, 0.14, STEEL),
      cyl([0, 0.06, 0.445], 0.026, 0.02, GUNMETAL),
      box([0, 0.03, 0.455], [0.012, 0.012, 0.012], [2.4, 1.0, 0.2], 'glow'),
      cyl([0, -0.06, 0.13], 0.045, 0.24, RUST, 'plastic'),
      cyl([0, -0.06, 0.13], 0.047, 0.02, BLACK, 'plastic'),
      cyl([0, 0.0, 0.25], 0.008, 0.12, BLACK, 'matte', { pitch: 0.6 }),
      box([0, -0.03, -0.04], [0.03, 0.09, 0.04], GRIP, 'matte', { pitch: -0.25 }),
    ],
  },
  paint: {
    muzzle: [0, 0.06, 0.45],
    parts: [
      box([0, 0.05, 0.1], [0.046, 0.065, 0.3], [0.32, 0.04, 0.55]),
      cyl([0, 0.06, 0.34], 0.017, 0.2, BLACK, 'plastic'),
      cyl([0, 0.145, 0.07], 0.046, 0.09, [0.3, 0.75, 0.05], 'plastic', { axis: 'y' }),
      cyl([0, 0.195, 0.07], 0.04, 0.012, BLACK, 'plastic', { axis: 'y' }),
      cyl([0, 0.03, -0.13], 0.03, 0.17, STEEL, 'metal'),
      box([0, -0.04, 0.0], [0.03, 0.09, 0.04], BLACK, 'matte', { pitch: -0.25 }),
      box([0, 0.0, 0.08], [0.008, 0.04, 0.04], [0.9, 0.6, 0.05], 'plastic'),
    ],
  },
  thumper: {
    muzzle: [0, 0.065, 0.44],
    parts: [
      cyl([0, 0.035, 0.12], 0.068, 0.13, OLIVE, 'plastic', { seg: 6 }),
      cyl([0, 0.065, 0.3], 0.036, 0.26, GUNMETAL),
      cyl([0, 0.065, 0.43], 0.042, 0.02, BLACK),
      box([0, 0.03, -0.1], [0.045, 0.07, 0.16], BLACK),
      box([0, -0.05, -0.0], [0.03, 0.09, 0.04], GRIP, 'matte', { pitch: -0.25 }),
      box([0, 0.12, 0.2], [0.02, 0.03, 0.05], RUST),
    ],
  },
  mortar: {
    muzzle: [0, 0.09, 0.47],
    parts: [
      cyl([0, 0.09, 0.2], 0.052, 0.52, OLIVE, 'plastic'),
      cyl([0, 0.09, 0.46], 0.058, 0.03, BLACK),
      cyl([0, 0.09, 0.02], 0.058, 0.04, BLACK),
      box([0, 0.0, -0.06], [0.14, 0.02, 0.12], STEEL, 'metal'),
      box([0, 0.15, 0.18], [0.02, 0.035, 0.05], BONE, 'plastic'),
      box([0, -0.03, 0.12], [0.03, 0.09, 0.04], GRIP, 'matte', { pitch: -0.25 }),
      box([0, 0.09, 0.2], [0.11, 0.012, 0.02], RUST),
    ],
  },
  comet: {
    muzzle: [0, 0.1, 0.56],
    parts: [
      cyl([0, 0.1, 0.16], 0.052, 0.76, [0.1, 0.13, 0.04], 'plastic'),
      cyl([0, 0.1, 0.54], 0.06, 0.04, BLACK),
      cyl([0, 0.1, -0.2], 0.06, 0.04, BLACK),
      cone([0, 0.1, 0.59], 0.04, 0.07, [0.85, 0.08, 0.04], 'plastic'),
      box([-0.06, 0.13, 0.18], [0.03, 0.04, 0.08], BLACK),
      box([-0.06, 0.13, 0.225], [0.026, 0.026, 0.006], [0.3, 1.6, 0.6], 'glow'),
      box([0, 0.01, 0.0], [0.03, 0.09, 0.04], GRIP, 'matte', { pitch: -0.25 }),
      box([0, 0.02, 0.24], [0.03, 0.08, 0.04], GRIP, 'matte'),
      box([0, 0.1, 0.16], [0.106, 0.016, 0.03], [0.9, 0.65, 0.02], 'plastic'),
    ],
  },
};

function partGeometry(p: Part): THREE.BufferGeometry {
  let g: THREE.BufferGeometry;
  if (p.shape === 'box') g = new THREE.BoxGeometry(p.size[0], p.size[1], p.size[2]);
  else {
    const seg = p.seg ?? 10;
    g = new THREE.CylinderGeometry(p.shape === 'cone' ? p.size[1] : p.size[0], p.size[0], p.size[2], seg);
    // cylinders are made along y; turn them to their axis
    if ((p.axis ?? 'z') === 'z') g.rotateX(Math.PI / 2);
    else if (p.axis === 'x') g.rotateZ(Math.PI / 2);
  }
  if (p.pitch) g.rotateX(p.pitch);
  if (p.yaw) g.rotateY(p.yaw);
  g.translate(p.at[0], p.at[1], p.at[2]);
  const flat = g.index ? g.toNonIndexed() : g;
  flat.deleteAttribute('uv');
  const n = flat.getAttribute('position').count;
  const col = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) col.set([p.col[0], p.col[1], p.col[2], FLAG[p.mat]], i * 4);
  flat.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  return flat;
}

/** The gun's mesh in hand space (grip at the origin, barrel along +z). */
export function gunGeometry(id: GunId): THREE.BufferGeometry | null {
  const look = GUN_LOOKS[id];
  if (!look) return null;
  return mergeVertices(mergeGeometries(look.parts.map(partGeometry), false)!);
}

/** A mesh node for rin's model, hung on her right hand like the original guns. */
export function gunNode(id: GunId): THREE.Mesh | null {
  const g = gunGeometry(id);
  if (!g) return null;
  const m = new THREE.Mesh(g);
  m.name = 'rin_' + id;
  return m;
}

/** A floor pickup: the gun lying on its side, a bit bigger, like pk_wKestrel. */
export function gunPickup(kind: string, id: GunId): THREE.Object3D | null {
  const g = gunGeometry(id);
  if (!g) return null;
  g.rotateZ(Math.PI / 2);
  g.scale(1.35, 1.35, 1.35);
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  g.translate(-(bb.min.x + bb.max.x) / 2, 0.02 - bb.min.y, -(bb.min.z + bb.max.z) / 2);
  return wrap(kind, g);
}

/** The black-market kiosk: a dark vending cabinet with a green neon sign. */
export function kioskModel(kind: string): THREE.Object3D {
  const NEON: V3 = [0.3, 2.2, 1.0];
  const PINK: V3 = [2.2, 0.3, 1.4];
  const BODY: V3 = [0.006, 0.008, 0.01];
  const parts: Part[] = [
    box([0, 0.75, 0], [0.9, 1.5, 0.55], BODY, 'plastic'),
    box([0, 0.02, 0], [0.96, 0.04, 0.6], STEEL, 'metal'),
    box([0, 1.52, 0], [0.96, 0.05, 0.6], BODY, 'metal'),
    // neon sign on the roof (what the top-down camera sees most)
    box([0, 1.548, 0.0], [0.8, 0.006, 0.44], [0.004, 0.01, 0.008], 'matte'),
    box([0, 1.553, -0.15], [0.66, 0.006, 0.05], NEON, 'glow'),
    box([0, 1.553, 0.15], [0.66, 0.006, 0.05], NEON, 'glow'),
    box([-0.3, 1.553, 0], [0.05, 0.006, 0.26], NEON, 'glow'),
    box([0.3, 1.553, 0], [0.05, 0.006, 0.26], NEON, 'glow'),
    cyl([0, 1.552, 0], 0.11, 0.006, PINK, 'glow', { axis: 'y', seg: 16 }),
    cyl([0, 1.556, 0], 0.07, 0.006, [0.004, 0.01, 0.008], 'matte', { axis: 'y', seg: 16 }),
    box([0, 1.559, 0], [0.035, 0.006, 0.035], [2.2, 1.6, 0.2], 'glow'),
    // front: screen, coin slot, tray
    box([0, 1.25, 0.28], [0.8, 0.26, 0.02], [0.004, 0.006, 0.006], 'matte'),
    box([0, 1.25, 0.292], [0.72, 0.05, 0.006], NEON, 'glow'),
    box([0, 1.33, 0.292], [0.5, 0.025, 0.006], PINK, 'glow'),
    box([0, 1.17, 0.292], [0.5, 0.025, 0.006], PINK, 'glow'),
    box([-0.12, 0.75, 0.28], [0.5, 0.5, 0.02], [0.02, 0.06, 0.06], 'metal'),
    box([-0.12, 0.62, 0.292], [0.42, 0.012, 0.006], NEON, 'glow'),
    box([-0.12, 0.78, 0.292], [0.42, 0.012, 0.006], NEON, 'glow'),
    box([-0.12, 0.94, 0.292], [0.42, 0.012, 0.006], NEON, 'glow'),
    box([0.3, 0.8, 0.29], [0.14, 0.24, 0.02], BLACK, 'plastic'),
    box([0.3, 0.86, 0.302], [0.08, 0.05, 0.004], [2.2, 1.6, 0.2], 'glow'),
    box([0.3, 0.3, 0.29], [0.7, 0.14, 0.03], BLACK, 'plastic'),
    // neon edges down the corners
    ...[-1, 1].map((sx) => box([sx * 0.455, 0.75, 0.28], [0.02, 1.4, 0.02], PINK, 'glow')),
    // antenna and beacon
    box([0.32, 1.66, -0.18], [0.03, 0.22, 0.03], STEEL, 'metal'),
    box([0.32, 1.79, -0.18], [0.09, 0.06, 0.09], PINK, 'glow'),
  ];

  return wrap(kind, mergeVertices(mergeGeometries(parts.map(partGeometry), false)!));
}

function wrap(kind: string, g: THREE.BufferGeometry) {
  const root = new THREE.Group();
  root.name = kind;
  const body = new THREE.Mesh(g);
  body.name = kind + '_body';
  root.add(body);
  return root;
}

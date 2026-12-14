import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clone as cloneRig } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { CASTS, SHADOW_COMMON } from './keylight';
import { LIGHT_COMMON } from './shaders';

const CAST_VERT = `
#include <common>
#include <skinning_pars_vertex>
attribute vec3 inkNormal;
attribute float part;
uniform float uInkW;
varying float vPart;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec4 vCol;
void main() {
  #include <skinbase_vertex>
  #include <begin_vertex>
  #include <beginnormal_vertex>
  #include <skinnormal_vertex>
#ifdef INK
  transformed += normalize(inkNormal) * uInkW;
#endif
  #include <skinning_vertex>
  vec4 wp = modelMatrix * vec4(transformed, 1.0);
  vWorld = wp.xyz;
  vPart = part;
  vNormal = normalize(mat3(modelMatrix) * objectNormal);
#ifdef USE_COLOR_ALPHA
  vCol = color;
#else
  vCol = vec4(color, 1.0);
#endif
  vec4 vp = viewMatrix * wp;
#ifdef INK
  vp.xyz *= 1.0 + step(0.92, vCol.a) * step(vCol.a, 0.98) * 0.035 / max(0.1, -vp.z);
#endif
  gl_Position = projectionMatrix * vp;
}
`;

const PAINT_FRAG = `
precision highp float;
uniform vec3 uKey;
uniform float uFlash;
uniform float uMinLight;
uniform float uGain;
uniform float uDead;
uniform float uCut;
// skins: rgb + on (a > 0.5); gun a > 1.5 = rainbow; uSkinGun2.x > 0.5 = metal finish
uniform vec4 uSkinGun;
uniform vec4 uSkinGun2;
uniform vec4 uSkinCloth;
uniform vec4 uSkinHair;
uniform float uSkinT;
// lair bosses: colour multiplier (rgb) and how much (a)
uniform vec4 uTint;
varying float vPart;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec4 vCol;
${LIGHT_COMMON}
${SHADOW_COMMON}
void main() {
  if (vWorld.y < -0.004 || vWorld.y > uCut) discard;
  if (!gl_FrontFacing) {
    gl_FragColor = vec4(applyFog(mix(vec3(0.1, 0.26, 0.26), vec3(0.55, 1.15, 1.05), step(uCut - 0.03, vWorld.y)), vWorld), 1.0);
    return;
  }
  vec3 alb = vCol.rgb * (1.0 - 0.22 * uDead);
  float flag = vCol.a;
  // part: 0 head, 1 body, 2 gun (rin only; everything else is 0 and skins are off)
  if (flag > 0.25) {
    float lum = dot(vCol.rgb, vec3(0.3, 0.59, 0.11));
    float sat = max(vCol.r, max(vCol.g, vCol.b)) - min(vCol.r, min(vCol.g, vCol.b));
    if (vPart > 1.5 && uSkinGun.a > 0.5) {
      vec3 c = uSkinGun.rgb;
      if (uSkinGun.a > 1.5) c = 0.55 + 0.45 * cos(6.2832 * (uSkinT * 0.35 + (vWorld.x + vWorld.z) * 1.4 + vec3(0.0, 0.33, 0.67)));
      alb = c * (0.28 + lum * 2.1);
      if (uSkinGun2.x > 0.5) flag = 0.5;
    } else if (vPart > 0.5 && vPart < 1.5 && uSkinCloth.a > 0.5 && lum < 0.36 && sat < 0.08) {
      alb = uSkinCloth.rgb * (0.3 + lum * 2.6);
    } else if (vPart < 0.5 && uSkinHair.a > 0.5 && flag > 0.92 && flag < 0.98) {
      alb = uSkinHair.rgb * (0.35 + lum * 0.9);
    }
  }
  if (uTint.a > 0.0 && flag > 0.25) alb = mix(alb, alb * uTint.rgb * 1.6 + uTint.rgb * 0.06, uTint.a);
  vec3 col = alb;
  if (flag <= 0.25) col = mix(col, vec3(0.09, 0.085, 0.1), uDead * 0.85);
  else {
    vec3 N = normalize(vNormal);
    vec4 lm = texture(uLight, vWorld.xz / uLmSize);
    float sh = keyShadow(vWorld, N);
    vec3 light = max(band(lm.rgb * 1.15 * mix(uShadowK, 1.0, sh) + uAmbient * 1.2), vec3(uMinLight)) * uGain;
    float lit = smoothstep(-0.03, 0.05, dot(N, uKey)) * smoothstep(0.35, 0.65, sh);
    col = alb * light * mix(vec3(0.46, 0.46, 0.6), vec3(1.0), lit);
    if (flag < 0.9) {
      vec3 V = normalize(cameraPosition - vWorld);
      float sp = dot(N, normalize(uKey + V));
      bool metal = flag < 0.6;
      col += step(metal ? 0.955 : 0.985, sp) * lit * light * (metal ? 0.6 : 0.3);
    }
    col += alb * dynLight(vWorld, N, 0.0);
    vec3 Vr = normalize(cameraPosition - vWorld);
    float rim = step(0.6, 1.0 - max(dot(N, Vr), 0.0)) * smoothstep(-0.2, 0.3, N.y);
    col += rim * light * 0.3;
  }
  col = mix(col, vec3(1.0, 0.97, 0.92), uFlash);
  col = mix(col, vec3(0.55, 1.15, 1.05), step(uCut - 0.03, vWorld.y));
  gl_FragColor = vec4(applyFog(col, vWorld), 1.0);
}
`;

const XRAY_FRAG = `
precision highp float;
uniform vec3 uXrayCol;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec4 vCol;
void main() {
  if (vWorld.y < -0.004) discard;
  vec3 N = normalize(vNormal);
  vec3 V = normalize(cameraPosition - vWorld);
  float edge = 1.0 - abs(dot(N, V));
  gl_FragColor = vec4(uXrayCol, 0.16 + 0.42 * smoothstep(0.5, 0.85, edge));
}
`;

export const XRAY = 2;

const INK_FRAG = `
precision highp float;
uniform vec3 uInkCol;
uniform float uCut;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec4 vCol;
${LIGHT_COMMON}
void main() {
  if (vWorld.y < -0.02 || vWorld.y > uCut) discard;
  gl_FragColor = vec4(applyFog(uInkCol, vWorld), 1.0);
}
`;

const KEY = new THREE.Vector3(-0.42, 0.8, 0.43).normalize();

const toDisplay = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);

export class Actor {
  readonly bone: Record<string, THREE.Bone> = {};
  private readonly rest: Record<string, THREE.Vector3> = {};
  readonly paint: THREE.ShaderMaterial;
  xray: THREE.Object3D | null = null;

  constructor(
    readonly kind: string,
    readonly group: THREE.Object3D,
    paint: THREE.ShaderMaterial,
    readonly ink: THREE.ShaderMaterial,
  ) {
    this.paint = paint;
    group.traverse((o) => {
      if ((o as THREE.Bone).isBone) {
        this.bone[o.name] = o as THREE.Bone;
        this.rest[o.name] = o.position.clone();
      }
      const m = o as THREE.SkinnedMesh;
      if (m.isSkinnedMesh && m.name === 'paint') m.material = paint;
      if (m.isSkinnedMesh && m.name === 'ink') m.material = ink;
      if (m.isSkinnedMesh && m.name === 'xray') this.xray = m;
    });
  }

  cut(y: number) {
    this.paint.uniforms.uCut.value = this.ink.uniforms.uCut.value = Math.min(y, 1e4);
    this.paint.side = y < 1e4 ? THREE.DoubleSide : THREE.FrontSide;
  }

  reset() {
    for (const k in this.bone) {
      this.bone[k].quaternion.identity();
      this.bone[k].position.copy(this.rest[k]);
    }
  }

  restOf(name: string) {
    return this.rest[name];
  }
}

const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _e = new THREE.Vector3();
const _s = new THREE.Vector3();

export function aimBone(bone: THREE.Bone, rest: THREE.Vector3, dir: THREE.Vector3) {
  bone.parent!.getWorldQuaternion(_q).invert();
  _a.copy(dir).applyQuaternion(_q).normalize();
  bone.quaternion.setFromUnitVectors(_b.copy(rest).normalize(), _a);
  bone.updateMatrixWorld(true);
}

export function setWorldQuat(bone: THREE.Bone, q: THREE.Quaternion) {
  bone.parent!.getWorldQuaternion(_q2).invert();
  bone.quaternion.copy(_q2).multiply(q);
  bone.updateMatrixWorld(true);
}

export function reach(a: Actor, upper: string, lower: string, end: string, target: THREE.Vector3, pole: THREE.Vector3) {
  const U = a.bone[upper];
  const L = a.bone[lower];
  const la = a.restOf(lower);
  const lb = a.restOf(end);
  const s = U.getWorldScale(_s).x;
  const A = la.length() * s;
  const B = lb.length() * s;
  const S = U.getWorldPosition(_c);
  const dir = _d.copy(target).sub(S);
  const d = THREE.MathUtils.clamp(dir.length(), Math.abs(A - B) + 1e-3, A + B - 1e-3);
  dir.normalize();
  const x = (A * A - B * B + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(A * A - x * x, 0));
  const p = _e.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize();
  const E = new THREE.Vector3().copy(S).addScaledVector(dir, x).addScaledVector(p, h);
  aimBone(U, la, E.clone().sub(S));
  const T = new THREE.Vector3().copy(S).addScaledVector(dir, d);
  aimBone(L, lb, T.sub(E));
}

export class Cast {
  readonly group = new THREE.Group();
  private templates: Record<string, THREE.Object3D> = {};
  private pool: Record<string, Actor[]> = {};
  private used: Record<string, number> = {};
  private ink: THREE.ShaderMaterial;

  constructor(private U: Record<string, THREE.IUniform>) {
    this.ink = new THREE.ShaderMaterial({
      vertexShader: CAST_VERT,
      fragmentShader: INK_FRAG,
      uniforms: { ...U, uInkW: { value: 0.016 }, uInkCol: { value: new THREE.Vector3(0.035, 0.03, 0.045) }, uCut: { value: 1e4 } },
      defines: { INK: '' },
      vertexColors: true,
      side: THREE.BackSide,
    });
  }

  async load(base: string, kinds: string[]) {
    const loader = new GLTFLoader();
    await Promise.all(
      kinds.map(async (k) => {
        const gltf = await loader.loadAsync(`${base}${k}.glb`).catch(() => null);
        if (!gltf) return;
        const root = gltf.scene.getObjectByName(k) ?? gltf.scene.children[0];
        this.beforeRig?.(k, root);
        this.templates[k] = this.rig(k, root);
        this.pool[k] = [];
        this.used[k] = 0;
      }),
    );
  }

  /** Called on each loaded model before it is rigged, to add parts to it. */
  beforeRig: ((kind: string, root: THREE.Object3D) => void) | null = null;

  /** Register a model built in code (a group holding mesh nodes named `${kind}_part`). */
  addTemplate(kind: string, root: THREE.Object3D) {
    this.templates[kind] = this.rig(kind, root);
    this.pool[kind] = [];
    this.used[kind] = 0;
  }

  has(kind: string) {
    return !!this.templates[kind];
  }

  begin() {
    for (const k in this.used) this.used[k] = 0;
  }

  take(kind: string): Actor {
    const list = this.pool[kind];
    let a = list[this.used[kind]];
    if (!a) {
      const g = cloneRig(this.templates[kind]);
      a = new Actor(kind, g, this.paint(), this.inkOf());
      list.push(a);
      this.group.add(g);
    }
    this.used[kind]++;
    a.group.visible = true;
    a.reset();
    a.paint.uniforms.uFlash.value = 0;
    a.paint.uniforms.uTint.value.set(0, 0, 0, 0);
    a.paint.uniforms.uDead.value = 0;
    a.cut(Infinity);
    if (a.xray) a.xray.visible = true;
    return a;
  }

  end() {
    for (const k in this.pool) {
      const list = this.pool[k];
      for (let i = this.used[k]; i < list.length; i++) list[i].group.visible = false;
    }
  }

  private xrays: THREE.ShaderMaterial[] = [];

  private xray(hero: boolean) {
    const i = hero ? 0 : 1;
    this.xrays[i] ??= new THREE.ShaderMaterial({
      vertexShader: CAST_VERT,
      fragmentShader: XRAY_FRAG,
      uniforms: { uInkW: { value: 0 }, uXrayCol: { value: hero ? new THREE.Vector3(0.62, 0.86, 1.0) : new THREE.Vector3(1.0, 0.42, 0.32) } },
      vertexColors: true,
      depthFunc: THREE.GreaterDepth,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    return this.xrays[i];
  }

  private inkOf() {
    const u = this.ink.uniforms;
    return new THREE.ShaderMaterial({
      vertexShader: CAST_VERT,
      fragmentShader: INK_FRAG,
      uniforms: { ...this.U, uInkW: u.uInkW, uInkCol: u.uInkCol, uCut: { value: 1e4 } },
      defines: { INK: '' },
      vertexColors: true,
      side: THREE.BackSide,
    });
  }

  height(kind: string) {
    const t = this.templates[kind];
    const m = t?.getObjectByName('paint') as THREE.SkinnedMesh | undefined;
    if (!m) return 2;
    m.geometry.computeBoundingBox();
    return m.geometry.boundingBox!.max.y;
  }

  private paint() {
    return new THREE.ShaderMaterial({
      vertexShader: CAST_VERT,
      fragmentShader: PAINT_FRAG,
      uniforms: {
        ...this.U,
        uKey: { value: KEY },
        uFlash: { value: 0 },
        uDead: { value: 0 },
        uCut: { value: 1e4 },
        uMinLight: { value: 0.5 },
        uGain: { value: 1.05 },
        uInkW: { value: 0 },
        uSkinGun: { value: new THREE.Vector4() },
        uSkinGun2: { value: new THREE.Vector4() },
        uSkinCloth: { value: new THREE.Vector4() },
        uSkinHair: { value: new THREE.Vector4() },
        uSkinT: { value: 0 },
        uTint: { value: new THREE.Vector4() },
      },
      vertexColors: true,
    });
  }

  /** Bones of rin's model that are guns (for gun skins), filled in by the game. */
  gunBones = new Set<string>();

  private rig(kind: string, root: THREE.Object3D): THREE.Object3D {
    root.updateMatrixWorld(true);
    const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const bones: THREE.Bone[] = [];
    const geos: THREE.BufferGeometry[] = [];
    const prefix = kind + '_';
    const walk = (node: THREE.Object3D, parent: THREE.Bone | null) => {
      const bone = new THREE.Bone();
      bone.name = node === root ? 'root' : node.name.startsWith(prefix) ? node.name.slice(prefix.length) : node.name;
      if (node !== root) bone.position.copy(node.position);
      parent?.add(bone);
      const index = bones.length;
      bones.push(bone);
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh) {
        const g = mesh.geometry.clone();
        g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(toRoot, node.matrixWorld));
        const n = g.attributes.position.count;
        const si = new Uint16Array(n * 4);
        const sw = new Float32Array(n * 4);
        for (let i = 0; i < n; i++) {
          si[i * 4] = index;
          sw[i * 4] = 1;
        }
        g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
        g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
        const c = g.getAttribute('color');
        const rgba = new Float32Array(n * 4);
        for (let i = 0; i < n; i++) {
          rgba[i * 4] = toDisplay(c.getX(i));
          rgba[i * 4 + 1] = toDisplay(c.getY(i));
          rgba[i * 4 + 2] = toDisplay(c.getZ(i));
          rgba[i * 4 + 3] = c.itemSize > 3 ? c.getW(i) : 1;
        }
        g.setAttribute('color', new THREE.Float32BufferAttribute(rgba, 4));
        const part = kind !== 'rin' ? 0 : this.gunBones.has(bone.name) ? 2 : bone.name === 'head' ? 0 : 1;
        g.setAttribute('part', new THREE.Float32BufferAttribute(new Float32Array(n).fill(part), 1));
        for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color', 'skinIndex', 'skinWeight', 'part'].includes(k)) g.deleteAttribute(k);
        geos.push(g);
      }
      for (const ch of [...node.children]) walk(ch, bone);
    };
    walk(root, null);
    const geo = mergeGeometries(geos, false);
    if (!geo) throw new Error(`could not merge the parts of ${kind}`);
    geo.setAttribute('inkNormal', inkNormals(geo));

    const group = new THREE.Group();
    group.name = kind;
    group.add(bones[0]);
    const skeleton = new THREE.Skeleton(bones);
    const paint = new THREE.SkinnedMesh(geo, this.paint());
    paint.name = 'paint';
    paint.layers.enable(CASTS);
    const ink = new THREE.SkinnedMesh(geo, this.ink);
    ink.name = 'ink';
    const xray = new THREE.SkinnedMesh(geo, this.xray(kind === 'rin'));
    xray.name = 'xray';
    xray.layers.set(XRAY);
    xray.renderOrder = 1;
    paint.renderOrder = ink.renderOrder = 2;
    for (const m of [paint, ink, xray]) {
      m.frustumCulled = false;
      group.add(m);
    }
    group.updateMatrixWorld(true);
    paint.bind(skeleton);
    ink.bind(skeleton, paint.bindMatrix);
    xray.bind(skeleton, paint.bindMatrix);
    return group;
  }
}

function inkNormals(geo: THREE.BufferGeometry) {
  const pos = geo.getAttribute('position');
  const nor = geo.getAttribute('normal');
  const bone = geo.getAttribute('skinIndex');
  const n = pos.count;
  const key = (i: number) => `${bone.getX(i)}|${Math.round(pos.getX(i) * 2e4)}|${Math.round(pos.getY(i) * 2e4)}|${Math.round(pos.getZ(i) * 2e4)}`;
  const sum = new Map<string, THREE.Vector3>();
  for (let i = 0; i < n; i++) {
    const k = key(i);
    let s = sum.get(k);
    if (!s) sum.set(k, (s = new THREE.Vector3()));
    s.x += nor.getX(i);
    s.y += nor.getY(i);
    s.z += nor.getZ(i);
  }
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const s = sum.get(key(i))!;
    const l = s.length() || 1;
    out[i * 3] = s.x / l;
    out[i * 3 + 1] = s.y / l;
    out[i * 3 + 2] = s.z / l;
  }
  return new THREE.Float32BufferAttribute(out, 3);
}

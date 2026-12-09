// The 3D explorer engine. One continuous space from a moon's surface to the Local Group:
//  · positions are float64 kilometres in a heliocentric J2000 ecliptic frame (three: x, z=north, -y)
//  · everything is drawn camera-relative (floating origin), in two layers with their own units:
//      pc layer   – Milky Way panorama, procedural galaxy, nebulae, clusters, galaxies, 119k real stars
//      km layer   – Sun, planets, moons, rings, orbits, belts (logarithmic depth)
//  · HDR → bloom → filmic tone map (post.ts)
import * as THREE from 'three';
import { A } from '../astro/ephem';
import { EQ2ECL, GAL2EQ, M3, mulMM, mulMV, radec2vec, V3, bvToRgb, D2R, clamp, smooth } from '../astro/math';
import type { StarData, StarName } from '../data/catalog';
import { norm } from '../data/catalog';
import { BODIES, BODY, KEPLER, BodyDef } from './bodies';
import { COSMOS_TARGETS, CosmosTarget, NEBULAE, CLUSTERS, GALAXIES } from './targets';
import * as S from './shaders';
import { noise3D, noise2D } from './noise';
import { buildMilkyWay, buildGlobular, buildDwarf, pointsGeometry, SUN_GC, MW } from './galaxy';
import { Post } from './post';

export const PC_KM = 3.0856775814913673e13, AU_KM = 149597870.7, LY_KM = 9.4607304725808e12;
const ECL2W: M3 = [1, 0, 0, 0, 0, 1, 0, -1, 0];
export const EQ2W = mulMM(ECL2W, EQ2ECL);
export const GAL2W = mulMM(EQ2W, GAL2EQ);
const m4 = (m: M3) => new THREE.Matrix4().set(m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0, 0, 0, 0, 1);
const vadd = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const vsub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const vscale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const vlen = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const vnorm = (a: V3): V3 => { const l = vlen(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const vcross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const vdot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** great-circle interpolation between unit vectors (picks a sensible axis when they are opposite) */
function slerpV(a: V3, b: V3, t: number): V3 {
  const d = clamp(vdot(a, b), -1, 1);
  if (d > 0.9999) return vnorm(vadd(vscale(a, 1 - t), vscale(b, t)));
  let axis = vcross(a, b);
  if (vlen(axis) < 1e-6) axis = Math.abs(a[1]) < 0.9 ? vcross(a, [0, 1, 0]) : vcross(a, [1, 0, 0]);
  const ang = Math.acos(d) * t;
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...vnorm(axis)), ang);
  const v = new THREE.Vector3(...a).applyQuaternion(q);
  return [v.x, v.y, v.z];
}
const eqVecW = (v: { x: number; y: number; z: number }, k = 1): V3 => vscale(mulMV(EQ2W, [v.x, v.y, v.z]), k);
const radecW = (ra: number, dec: number) => mulMV(EQ2W, radec2vec(ra, dec));

/** Mean orbital elements (Standish, J2000 ecliptic) — orbit outlines only; positions come from astronomy-engine */
const ORBITS: Record<string, [number, number, number, number, number]> = { // a AU, e, i, ϖ, Ω
  Mercury: [0.38709927, 0.20563593, 7.00497902, 77.45779628, 48.33076593],
  Venus: [0.72333566, 0.00677672, 3.39467605, 131.60246718, 76.67984255],
  Earth: [1.00000261, 0.01671123, -0.00001531, 102.93768193, 0],
  Mars: [1.52371034, 0.0933941, 1.84969142, -23.94362959, 49.55953891],
  Jupiter: [5.202887, 0.04838624, 1.30439695, 14.72847983, 100.47390909],
  Saturn: [9.53667594, 0.05386179, 2.48599187, 92.59887831, 113.66242448],
  Uranus: [19.18916464, 0.04725744, 0.77263783, 170.9542763, 74.01692503],
  Neptune: [30.06992276, 0.00859048, 1.77004347, 44.96476227, 131.78422574],
  Pluto: [39.48211675, 0.2488273, 17.14001206, 224.06891629, 110.30393684],
};
function keplerToEcl(a: number, e: number, i: number, peri: number, node: number, E: number): V3 {
  const x = a * (Math.cos(E) - e), y = a * Math.sqrt(1 - e * e) * Math.sin(E);
  const w = (peri - node) * D2R, O = node * D2R, I = i * D2R;
  const cw = Math.cos(w), sw = Math.sin(w), cO = Math.cos(O), sO = Math.sin(O), cI = Math.cos(I), sI = Math.sin(I);
  return [
    (cw * cO - sw * sO * cI) * x + (-sw * cO - cw * sO * cI) * y,
    (cw * sO + sw * cO * cI) * x + (-sw * sO + cw * cO * cI) * y,
    (sw * sI) * x + (cw * sI) * y,
  ];
}
function keplerPos(id: string, date: Date): V3 {
  const k = KEPLER[id]; const jd = date.getTime() / 86400000 + 2440587.5;
  const n = 0.9856076686 / Math.pow(k.a, 1.5);
  const M = ((k.M0 + n * (jd - k.epoch)) % 360) * D2R;
  let E = M; for (let it = 0; it < 8; it++) E = E - (E - k.e * Math.sin(E) - M) / (1 - k.e * Math.cos(E));
  return vscale(mulMV(ECL2W, keplerToEcl(k.a, k.e, k.i, k.peri, k.node, E)), AU_KM);
}

const SPIN_BODIES = new Set(['Sun', 'Mercury', 'Venus', 'Earth', 'Moon', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto']);
const DOT_TINT: Record<string, [number, number, number]> = {
  Mercury: [0.8, 0.75, 0.7], Venus: [1, 0.93, 0.78], Earth: [0.6, 0.75, 1], Moon: [0.85, 0.85, 0.85], Mars: [1, 0.6, 0.42], Jupiter: [1, 0.88, 0.72],
  Saturn: [1, 0.9, 0.68], Uranus: [0.7, 0.92, 1], Neptune: [0.5, 0.65, 1], Pluto: [0.9, 0.82, 0.72],
};
const HAS4K = new Set(['earth', 'earth_night', 'earth_clouds', 'moon', 'mars', 'mercury', 'milkyway']);

interface BodyRT {
  def: BodyDef; mesh: THREE.Mesh; mat: THREE.ShaderMaterial; atmo?: THREE.Mesh; ring?: THREE.Mesh; dot: THREE.Mesh; dotMat: THREE.ShaderMaterial;
  pos: V3; basis: { X: V3; N: V3; Z: V3 }; hi: 0 | 1 | 2; occ: string[];
}
export interface Focus { key: string; name: string; sub: string; kind: string; radiusKm: number; minDist: number; defDist: number; frame: 'ecl' | 'gal'; pos: () => V3; blurb: string; facts?: Record<string, string>; target?: CosmosTarget; star?: StarName }
export interface Label { key: string; text: string; x: number; y: number; kind: string; alpha: number; r: number }

const texLoader = new THREE.TextureLoader();

export class Cosmos {
  renderer: THREE.WebGLRenderer;
  post: Post;
  camPc = new THREE.PerspectiveCamera(50, 1, 1e-7, 1e9);
  camKm = new THREE.PerspectiveCamera(50, 1, 1e-3, 1e14);
  pcScene = new THREE.Scene();
  kmScene = new THREE.Scene();
  // camera state (orbit around focus)
  focus!: Focus;
  dist = 4e8; yaw = 0.6; pitch = 0.35;
  frameQ = new THREE.Quaternion();
  camW: V3 = [0, 0, 0];
  date = new Date();
  fov = 50;
  /** a flight: turn to face the target from where you are, then glide in along the line of sight (log-distance),
   *  swinging gently onto the final viewing angle, with the target locked dead-centre for the whole approach */
  private flight: null | { t0: number; dur: number; P0: V3; look0: THREE.Quaternion; d0: number; dB: number; u0: V3; uB: V3; yawB: number; pB: number; qA: THREE.Quaternion; qB: THREE.Quaternion } = null;
  private lookQ = new THREE.Quaternion();
  private vel = { yaw: 0, pitch: 0, zoom: 0 };
  // layers
  private sky!: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private mw = new THREE.Group();
  private mwMats: THREE.ShaderMaterial[] = [];
  private discMat!: THREE.ShaderMaterial;
  private gcW: V3;
  private stars?: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private starW?: Float32Array; private starAbs?: Float32Array; private starCount = 0;
  starNames: StarName[] = [];
  private nebulae: { t: CosmosTarget; mesh: THREE.Mesh<THREE.BoxGeometry, THREE.ShaderMaterial>; w: V3 }[] = [];
  private extras: { t: CosmosTarget; obj: THREE.Object3D; w: V3; mats: THREE.ShaderMaterial[] }[] = [];
  private bodies = new Map<string, BodyRT>();
  private orbits: { id: string; line: THREE.LineLoop<THREE.BufferGeometry, THREE.ShaderMaterial>; parent: string | null; aKm: number }[] = [];
  private belts: THREE.Points[] = [];
  private sunGlow!: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private starMesh?: { mesh: THREE.Mesh; glow: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>; w: V3; R: number; i: number };
  private solar = new THREE.Group();
  private sphere = new THREE.SphereGeometry(1, 160, 96);
  private quad = new THREE.PlaneGeometry(2, 2);
  private maxTex: number;
  size = { w: 1, h: 1 }; dpr = 1;
  showOrbits = true; showLabels = true;
  labels: Label[] = [];
  private frameN = 0;
  private t0 = performance.now();
  private lastT = performance.now();

  constructor(public canvas: HTMLCanvasElement, quality: 'high' | 'low' = 'high') {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', logarithmicDepthBuffer: true, stencil: false });
    this.renderer.autoClear = false;
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.maxTex = this.renderer.capabilities.maxTextureSize;
    this.post = new Post(this.renderer, quality);
    this.gcW = mulMV(GAL2W, [-SUN_GC[0], -SUN_GC[1], -SUN_GC[2]]);
    this.buildSky();
    this.buildMilkyWay(quality);
    this.buildDeepSky();
    this.buildSolar();
    this.kmScene.add(this.solar);
    this.focus = this.focusFor('Earth')!;
    this.dist = 6371 * 3.4;
    this.frameQ.copy(this.frameFor('ecl'));
  }

  /* ------------------------------------------------------------------ building */
  private tex(name: string, srgb = true) {
    const t = texLoader.load(`/tex/${name}`);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    t.wrapS = THREE.RepeatWrapping;
    return t;
  }
  private buildSky() {
    const mwName = this.maxTex >= 8192 ? 'milkyway.webp' : 'milkyway_4k.webp';
    const toGal = new THREE.Matrix3().setFromMatrix4(m4(GAL2W).transpose());
    const mat = new THREE.ShaderMaterial({ vertexShader: S.SKY_VERT, fragmentShader: S.SKY_FRAG, side: THREE.BackSide, depthTest: false, depthWrite: false,
      uniforms: { uMW: { value: this.tex(mwName) }, uToGal: { value: toGal }, uI: { value: 0.3 } } });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32), mat);
    this.sky.frustumCulled = false; this.sky.renderOrder = -10;
    this.pcScene.add(this.sky);
  }
  private partMat(shape: number, maxPx: number, minPx = 1, dust = false) {
    const m = new THREE.ShaderMaterial({
      vertexShader: S.PART_VERT, fragmentShader: dust ? S.DUST_FRAG : S.PART_FRAG, depthTest: false, depthWrite: false, transparent: true,
      blending: dust ? THREE.NormalBlending : THREE.AdditiveBlending,
      uniforms: { uPxPerRad: { value: 1000 }, uDpr: { value: 1 }, uMaxPx: { value: maxPx }, uMinPx: { value: minPx }, uFade: { value: 1 }, uShape: { value: shape } },
    });
    this.mwMats.push(m);
    return m;
  }
  private discMaterial(o: Partial<{ K: number; R0: number; arms: number; armW: number[]; barLen: number; barAng: number; scaleLen: number; rMax: number; bulge: number; old: number[]; young: number[]; hii: number[]; I: number; flocc: number; dustK: number }>) {
    const m = new THREE.ShaderMaterial({
      vertexShader: S.DISC_VERT, fragmentShader: S.DISC_FRAG, depthTest: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: {
        uN2: { value: noise2D() }, uK: { value: o.K ?? MW.K }, uR0: { value: o.R0 ?? MW.R0 }, uArms: { value: o.arms ?? MW.arms }, uArmW: { value: new THREE.Vector4(...(o.armW ?? MW.armW) as [number, number, number, number]) },
        uBarLen: { value: o.barLen ?? MW.barLen }, uBarAng: { value: o.barAng ?? MW.barAng }, uScaleLen: { value: o.scaleLen ?? MW.scaleLen }, uRmax: { value: o.rMax ?? MW.rMax }, uBulge: { value: o.bulge ?? 1 },
        uOld: { value: new THREE.Vector3(...(o.old ?? [1.0, 0.8, 0.58]) as [number, number, number]) }, uYoung: { value: new THREE.Vector3(...(o.young ?? [0.62, 0.74, 1.0]) as [number, number, number]) },
        uHII: { value: new THREE.Vector3(...(o.hii ?? [1.0, 0.32, 0.5]) as [number, number, number]) }, uI: { value: o.I ?? 0.18 }, uFade: { value: 1 }, uFlocc: { value: o.flocc ?? 0 }, uDustK: { value: o.dustK ?? 3.2 },
      },
    });
    return m;
  }
  private buildMilkyWay(quality: string) {
    const g = buildMilkyWay(quality === 'low' ? 0.5 : 1);
    this.mw.quaternion.setFromRotationMatrix(m4(GAL2W));
    this.discMat = this.discMaterial({});
    const disc = new THREE.Mesh(new THREE.PlaneGeometry(2 * MW.rMax, 2 * MW.rMax), this.discMat);
    disc.scale.setScalar(1000); disc.frustumCulled = false; disc.renderOrder = 1;
    this.mwMats.push(this.discMat);
    const clouds = new THREE.Points(pointsGeometry(g.clouds), this.partMat(0, 16, 1.5));
    const hii = new THREE.Points(pointsGeometry(g.hii), this.partMat(0, 14, 1.5));
    const stars = new THREE.Points(pointsGeometry(g.stars), this.partMat(1, 3, 1.6));
    const dust = new THREE.Points(pointsGeometry(g.dust), this.partMat(0, 30, 1.2, true));
    clouds.renderOrder = 2; hii.renderOrder = 3; stars.renderOrder = 4; dust.renderOrder = 5;
    for (const o of [disc, clouds, hii, stars, dust]) { o.frustumCulled = false; this.mw.add(o); }
    this.pcScene.add(this.mw);
  }
  private buildDeepSky() {
    const n3 = noise3D();
    for (const t of NEBULAE) {
      const nb = t.nebula!;
      const mat = new THREE.ShaderMaterial({
        vertexShader: S.NEB_VERT, fragmentShader: S.NEB_FRAG, side: THREE.BackSide, depthTest: false, depthWrite: false, transparent: true,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
        uniforms: { uNoise: { value: n3 }, uCamO: { value: new THREE.Vector3() }, uType: { value: nb.type }, uAxes: { value: new THREE.Vector3(...nb.axes) }, uC1: { value: new THREE.Vector3(...nb.c1) }, uC2: { value: new THREE.Vector3(...nb.c2) },
          uDust: { value: nb.dust }, uBright: { value: nb.bright * 0.55 }, uSeed: { value: nb.seed }, uFrame: { value: 0 }, uFade: { value: 1 }, uSteps: { value: 40 } },
      });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), mat);
      mesh.scale.setScalar(nb.sizePc / 2);
      const r = nb.seed * 12.9898;
      mesh.quaternion.setFromEuler(new THREE.Euler(Math.sin(r) * 3.1, Math.cos(r * 1.3) * 3.1, Math.sin(r * 0.7) * 3.1));
      mesh.renderOrder = 8;
      this.pcScene.add(mesh);
      this.nebulae.push({ t, mesh, w: vscale(radecW(t.ra!, t.dec!), t.distPc!) });
    }
    for (const t of CLUSTERS) {
      const c = t.cluster!;
      const mat = this.partMat(1, 3, 1.4);
      const pts = new THREE.Points(pointsGeometry(buildGlobular(c.stars, c.rcPc, c.rtPc, Math.round(t.ra! * 100), c.tint)), mat);
      pts.renderOrder = 6;
      this.pcScene.add(pts);
      this.extras.push({ t, obj: pts, w: vscale(radecW(t.ra!, t.dec!), t.distPc!), mats: [mat] });
    }
    for (const t of GALAXIES) {
      const g = t.galaxy!, w = vscale(radecW(t.ra!, t.dec!), t.distPc!);
      const d = vnorm(w), north0: V3 = mulMV(EQ2W, [0, 0, 1]);
      const n = vnorm(vsub(north0, vscale(d, vdot(north0, d))));
      const east = vcross(n, d); // on the sky (seen from the Sun), east is to the left when north is up
      let obj: THREE.Object3D; const mats: THREE.ShaderMaterial[] = [];
      if (g.tex) {
        const mat = new THREE.ShaderMaterial({ vertexShader: S.SPRITE_VERT, fragmentShader: S.SPRITE_FRAG, side: THREE.DoubleSide, depthTest: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending,
          uniforms: { uTex: { value: this.tex(`galaxies/${g.tex}.webp`) }, uI: { value: 1.1 }, uFade: { value: 1 } } });
        const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
        m.scale.setScalar(g.diamKpc * 1000 * 1.45);
        // quad faces the Sun with north up: local X = west, Y = north, Z = toward the Sun
        const Z = vscale(d, -1), Y = n, X = vcross(Y, Z);
        m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(...X), new THREE.Vector3(...Y), new THREE.Vector3(...Z)));
        mats.push(mat); obj = m;
      } else if (g.procedural === 'smc') {
        const mat = this.partMat(0, 24, 1.4);
        obj = new THREE.Points(pointsGeometry(buildDwarf(5000, g.diamKpc * 1000, 3)), mat);
        mats.push(mat);
      } else {
        const m31 = g.procedural === 'm31';
        const mat = this.discMaterial(m31
          ? { K: Math.tan(14 * D2R), R0: 7, arms: 2, armW: [1, 0.85, 0, 0], barLen: 1.2, scaleLen: 5.5, rMax: g.diamKpc / 2, bulge: 1.6, I: 0.2, flocc: 0.75, dustK: 1.6, old: [1.0, 0.82, 0.62] }
          : { K: Math.tan(18 * D2R), R0: 3.2, arms: 2, armW: [1, 0.9, 0, 0], barLen: 0.4, scaleLen: 2.2, rMax: g.diamKpc / 2, bulge: 0.5, I: 0.2, flocc: 0.6, young: [0.55, 0.7, 1.0] });
        const m = new THREE.Mesh(new THREE.PlaneGeometry(g.diamKpc, g.diamKpc), mat);
        m.scale.setScalar(1000);
        const pa = (g.pa ?? 0) * D2R, inc = (g.incl ?? 0) * D2R;
        const major = vnorm(vadd(vscale(n, Math.cos(pa)), vscale(east, Math.sin(pa))));
        const b = vnorm(vcross(d, major));
        const N = vnorm(vadd(vscale(d, -Math.cos(inc)), vscale(b, Math.sin(inc))));
        const Y = vnorm(vcross(N, major));
        m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(...major), new THREE.Vector3(...Y), new THREE.Vector3(...N)));
        mats.push(mat); obj = m;
      }
      obj.renderOrder = 3; obj.frustumCulled = false;
      this.pcScene.add(obj);
      this.extras.push({ t, obj, w, mats });
    }
  }

  setStars(data: StarData, names: StarName[]) {
    const n = data.count + 1;
    const pos = new Float32Array(n * 3), abs = new Float32Array(n), col = new Float32Array(n * 3);
    for (let i = 0; i < data.count; i++) {
      let d = data.dist[i];
      if (!(d > 0) || d > 8000) d = 1500;
      const w = mulMV(EQ2W, [data.dir[i * 3], data.dir[i * 3 + 1], data.dir[i * 3 + 2]]);
      pos[i * 3] = w[0] * d; pos[i * 3 + 1] = w[1] * d; pos[i * 3 + 2] = w[2] * d;
      abs[i] = data.mag[i] - 5 * Math.log10(d / 10);
      const c = bvToRgb(data.ci[i]);
      col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
    }
    // the Sun itself, for when you leave home
    const s = data.count; abs[s] = 4.83; const sc = bvToRgb(0.65); col[s * 3] = sc[0]; col[s * 3 + 1] = sc[1]; col[s * 3 + 2] = sc[2];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aAbs', new THREE.BufferAttribute(abs, 1));
    g.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.ShaderMaterial({ vertexShader: S.STAR_VERT.replace('void main() {', 'uniform float uHideId;\nvoid main() {').replace('if (b < 0.006', 'if (abs(float(gl_VertexID) - uHideId) < 0.5 || b < 0.006'),
      fragmentShader: S.STAR_FRAG, depthTest: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending,
      uniforms: { uPxPerRad: { value: 1000 }, uMagRef: { value: 1.0 }, uDpr: { value: 1 }, uFade: { value: 1 }, uSkip: { value: 0.0015 }, uHideId: { value: -1 } } });
    this.stars = new THREE.Points(g, mat);
    this.stars.frustumCulled = false; this.stars.renderOrder = 10;
    this.pcScene.add(this.stars);
    this.starW = pos; this.starAbs = abs; this.starCount = data.count;
    this.starNames = names;
    this.starCI = data.ci;
  }

  private buildSolar() {
    const n3 = noise3D();
    const ringTex = texLoader.load('/tex/saturn_ring.png'); ringTex.colorSpace = THREE.SRGBColorSpace; ringTex.anisotropy = 8;
    for (const def of BODIES) {
      let mat: THREE.ShaderMaterial;
      if (def.id === 'Sun') {
        mat = new THREE.ShaderMaterial({ vertexShader: S.PLANET_VERT, fragmentShader: S.SUN_FRAG, uniforms: { uNoise: { value: n3 }, uTime: { value: 0 }, uI: { value: 26 } } });
      } else {
        mat = new THREE.ShaderMaterial({
          vertexShader: S.PLANET_VERT, fragmentShader: S.PLANET_FRAG,
          uniforms: {
            uDay: { value: this.tex(`${def.tex}_lo.webp`) }, uNight: { value: null }, uClouds: { value: null }, uRing: { value: ringTex },
            uHasNight: { value: 0 }, uHasClouds: { value: 0 }, uCloudShift: { value: 0 }, uGlint: { value: 1 },
            uSun: { value: new THREE.Vector3() }, uSunI: { value: 1 }, uAtmos: { value: new THREE.Vector4(...(def.atmos ?? [0, 0, 0, 0])) },
            uCenter: { value: new THREE.Vector3() }, uRadius: { value: def.radius }, uHasRing: { value: def.ring ? 1 : 0 }, uRingN: { value: new THREE.Vector3(0, 1, 0) }, uRingR: { value: new THREE.Vector2(74500, 140220) },
            uOcc: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] }, uSunR: { value: 695700 }, uMinLight: { value: 0.004 },
          },
        });
        if (def.night) { mat.uniforms.uNight.value = this.tex(`${def.tex}_night_lo.webp`); mat.uniforms.uHasNight.value = 1; }
        if (def.clouds) { mat.uniforms.uClouds.value = this.tex(`${def.tex}_clouds_lo.webp`, false); mat.uniforms.uHasClouds.value = 1; }
      }
      const mesh = new THREE.Mesh(this.sphere, mat);
      mesh.matrixAutoUpdate = false;
      this.solar.add(mesh);
      let atmo: THREE.Mesh | undefined, ring: THREE.Mesh | undefined;
      if (def.atmos && def.id !== 'Sun') {
        const am = new THREE.ShaderMaterial({ vertexShader: S.PLANET_VERT, fragmentShader: S.ATMO_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
          uniforms: { uSun: mat.uniforms.uSun, uAtmos: mat.uniforms.uAtmos, uCenter: mat.uniforms.uCenter, uSunI: mat.uniforms.uSunI } });
        atmo = new THREE.Mesh(this.sphere, am); atmo.matrixAutoUpdate = false; this.solar.add(atmo);
      }
      if (def.ring) {
        const rm = new THREE.ShaderMaterial({ vertexShader: S.RING_VERT, fragmentShader: S.RING_FRAG, side: THREE.DoubleSide, transparent: true, depthWrite: false,
          blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
          uniforms: { uRing: { value: ringTex }, uRingR: mat.uniforms.uRingR, uSun: mat.uniforms.uSun, uCenter: mat.uniforms.uCenter, uPlanetR: { value: def.radius }, uN: mat.uniforms.uRingN, uSunI: mat.uniforms.uSunI } });
        ring = new THREE.Mesh(new THREE.RingGeometry(74500, 140220, 256, 1), rm);
        ring.matrixAutoUpdate = false; ring.renderOrder = 2; this.solar.add(ring);
      }
      const dotMat = new THREE.ShaderMaterial({ vertexShader: S.GLOW_VERT, fragmentShader: S.GLOW_FRAG, transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending,
        uniforms: { uRes: { value: new THREE.Vector2(1, 1) }, uSizePx: { value: 8 }, uColor: { value: new THREE.Vector3(...(DOT_TINT[def.id] ?? [0.8, 0.8, 0.85])) }, uCore: { value: 30 }, uRays: { value: 0 }, uRot: { value: 0 } } });
      const dot = new THREE.Mesh(this.quad, dotMat); dot.frustumCulled = false; dot.renderOrder = 3;
      this.solar.add(dot);
      const occ = def.id === 'Earth' ? ['Moon'] : def.id === 'Moon' ? ['Earth'] : def.parent && def.parent !== 'Sun' ? [def.parent]
        : BODIES.filter((b) => b.parent === def.id).sort((a, b) => b.radius - a.radius).slice(0, 4).map((b) => b.id);
      this.bodies.set(def.id, { def, mesh, mat, atmo, ring, dot, dotMat, pos: [0, 0, 0], basis: { X: [1, 0, 0], N: [0, 1, 0], Z: [0, 0, 1] }, hi: 0, occ });
    }
    // Sun glow
    const gm = new THREE.ShaderMaterial({ vertexShader: S.GLOW_VERT, fragmentShader: S.GLOW_FRAG, transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending,
      uniforms: { uRes: { value: new THREE.Vector2(1, 1) }, uSizePx: { value: 400 }, uColor: { value: new THREE.Vector3(1.0, 0.86, 0.7) }, uCore: { value: 400 }, uRays: { value: 0.5 }, uRot: { value: 0.3 } } });
    this.sunGlow = new THREE.Mesh(this.quad, gm); this.sunGlow.frustumCulled = false; this.sunGlow.renderOrder = 5;
    this.solar.add(this.sunGlow);
    // orbits
    for (const [id, el] of Object.entries(ORBITS)) this.addOrbit(id, null, (E) => vscale(mulMV(ECL2W, keplerToEcl(el[0], el[1], el[2], el[3], el[4], E)), AU_KM), el[0] * AU_KM);
    for (const id of Object.keys(KEPLER)) { const k = KEPLER[id]; this.addOrbit(id, null, (E) => vscale(mulMV(ECL2W, keplerToEcl(k.a, k.e, k.i, k.peri, k.node, E)), AU_KM), k.a * AU_KM); }
    for (const b of BODIES) if (b.parent && b.parent !== 'Sun') this.addOrbit(b.id, b.parent, (E) => [Math.cos(E), 0, Math.sin(E)], b.a ?? 384400);
    // asteroid and Kuiper belts
    const belt = (n: number, a0: number, a1: number, h: number, size: number, col: number, seed: number) => {
      let s = seed; const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
      const p = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const a = (a0 + (a1 - a0) * Math.pow(r(), 0.8)) * AU_KM, th = r() * Math.PI * 2, z = (r() + r() + r() - 1.5) * h * a;
        p[i * 3] = a * Math.cos(th); p[i * 3 + 1] = z; p[i * 3 + 2] = a * Math.sin(th);
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
      const m = new THREE.PointsMaterial({ size, sizeAttenuation: false, color: col, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false });
      const pts = new THREE.Points(g, m); pts.frustumCulled = false; this.solar.add(pts); this.belts.push(pts);
    };
    belt(9000, 2.15, 3.3, 0.12, 1.4, 0x8c8478, 3);
    belt(7000, 30, 50, 0.14, 1.3, 0x6c7690, 9);
  }
  private addOrbit(id: string, parent: string | null, f: (E: number) => V3, aKm: number) {
    const N = parent ? 256 : 720, p = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { const v = f((i / N) * Math.PI * 2); p[i * 3] = v[0]; p[i * 3 + 1] = v[1]; p[i * 3 + 2] = v[2]; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    const kind = BODY[id]?.kind;
    const col = kind === 'dwarf' ? [0.7, 0.62, 0.5] : parent ? [0.55, 0.62, 0.85] : [0.62, 0.6, 1.0];
    const m = new THREE.ShaderMaterial({ vertexShader: S.ORBIT_VERT, fragmentShader: S.ORBIT_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uColor: { value: new THREE.Vector3(...col) }, uAlpha: { value: 0.35 }, uNear: { value: 1e6 } } });
    const line = new THREE.LineLoop(g, m); line.frustumCulled = false; line.matrixAutoUpdate = false;
    this.solar.add(line);
    this.orbits.push({ id, line, parent, aKm });
  }

  /* ------------------------------------------------------------------ ephemeris */
  private updateBodies(date: Date) {
    const jm = A.JupiterMoons(date);
    const GM: Record<string, { x: number; y: number; z: number }> = { Io: jm.io, Europa: jm.europa, Ganymede: jm.ganymede, Callisto: jm.callisto };
    const days = (date.getTime() - Date.UTC(2000, 0, 1, 12)) / 86400000;
    for (const def of BODIES) {
      const b = this.bodies.get(def.id)!;
      // orientation
      if (SPIN_BODIES.has(def.id)) {
        const ax = A.RotationAxis(def.id as A.Body, date);
        const N = eqVecW(ax.north);
        const ra = ax.ra * 15 * D2R;
        const Q = mulMV(EQ2W, [-Math.sin(ra), Math.cos(ra), 0]);
        const W = ax.spin * D2R, NxQ = vcross(N, Q);
        const X = vnorm(vadd(vscale(Q, Math.cos(W)), vscale(NxQ, Math.sin(W))));
        b.basis = { X, N, Z: vcross(X, N) };
      }
    }
    for (const def of BODIES) {
      const b = this.bodies.get(def.id)!;
      if (def.id === 'Sun') b.pos = [0, 0, 0];
      else if (def.id === 'Moon') b.pos = vadd(this.bodies.get('Earth')!.pos, eqVecW(A.GeoMoon(date), AU_KM));
      else if (KEPLER[def.id]) b.pos = keplerPos(def.id, date);
      else if (def.parent === 'Sun') b.pos = eqVecW(A.HelioVector(def.id as A.Body, date), AU_KM);
      else if (GM[def.id]) b.pos = vadd(this.bodies.get('Jupiter')!.pos, eqVecW(GM[def.id], AU_KM));
      else if (def.parent) {
        const p = this.bodies.get(def.parent)!;
        const Np = p.basis.N; const Q = vnorm(vcross([0, 1, 0], Np)); const R = vcross(Np, Q);
        const ang = ((def.phase0 ?? 0) + (def.retro ? -1 : 1) * 360 * days / def.period!) * D2R;
        b.pos = vadd(p.pos, vscale(vadd(vscale(Q, Math.cos(ang)), vscale(R, Math.sin(ang))), def.a!));
      }
      if (!SPIN_BODIES.has(def.id)) {
        if (def.parent && def.parent !== 'Sun') {
          // tidally locked: prime meridian faces the parent
          const p = this.bodies.get(def.parent)!;
          const N = p.basis.N; const toP = vnorm(vsub(p.pos, b.pos));
          const X = vnorm(vsub(toP, vscale(N, vdot(toP, N))));
          b.basis = { X, N, Z: vcross(X, N) };
        } else {
          const N = vnorm(mulMV(ECL2W, [Math.sin((def.tilt ?? 0) * D2R), 0, Math.cos((def.tilt ?? 0) * D2R)]));
          const W = (days * 24 / (def.rotHours ?? 24)) * Math.PI * 2;
          const Q = vnorm(vcross([0, 1, 0.0001], N)), R = vcross(N, Q);
          const X = vnorm(vadd(vscale(Q, Math.cos(W)), vscale(R, Math.sin(W))));
          b.basis = { X, N, Z: vcross(X, N) };
        }
      }
    }
  }
  bodyPos(id: string): V3 { return this.bodies.get(id)?.pos ?? [0, 0, 0]; }

  /* ------------------------------------------------------------------ targets */
  private frameFor(f: 'ecl' | 'gal') {
    if (f === 'ecl') return new THREE.Quaternion();
    // galactic frame: local Y = north galactic pole, local Z toward the Sun from the centre (so the default view shows us)
    const ngp = mulMV(GAL2W, [0, 0, 1]), x = mulMV(GAL2W, [-1, 0, 0]), z = vcross(x, ngp);
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(...x), new THREE.Vector3(...ngp), new THREE.Vector3(...z)));
  }
  starRadiusKm(s: StarName) {
    const L = s.L ?? 1; const i = s.i;
    const ci = this.starCI?.[i] ?? 0.6;
    const T = 4600 * (1 / (0.92 * ci + 1.7) + 1 / (0.92 * ci + 0.62));
    return Math.sqrt(L) * Math.pow(5772 / T, 2) * 695700;
  }
  starCI?: Float32Array;
  starWorldKm(i: number): V3 { const p = this.starW!; return [p[i * 3] * PC_KM, p[i * 3 + 1] * PC_KM, p[i * 3 + 2] * PC_KM]; }

  focusFor(key: string): Focus | null {
    const body = BODY[key] ?? BODIES.find((b) => b.id.toLowerCase() === key.toLowerCase());
    if (body) {
      const R = body.radius;
      return { key: body.id, name: body.name, sub: body.kind === 'moon' ? `Moon of ${body.parent}` : body.kind === 'star' ? 'Our star' : body.kind === 'dwarf' ? 'Dwarf planet' : 'Planet', kind: 'body', radiusKm: R,
        minDist: R * (body.kind === 'star' ? 1.4 : 1.02), defDist: R * (body.ring ? 5.2 : body.kind === 'star' ? 6 : 3.3), frame: 'ecl', pos: () => this.bodyPos(body.id), blurb: body.blurb, facts: body.facts };
    }
    if (key.startsWith('star:') && this.starW) {
      const i = +key.slice(5); const s = this.starNames.find((x) => x.i === i);
      if (!(i >= 0 && i < this.starCount)) return null;
      const R = s ? this.starRadiusKm(s) : 695700;
      const w = this.starWorldKm(i);
      return { key, name: s?.n || s?.b || `HIP ${s?.hip ?? i}`, sub: [s?.b && s?.n ? s.b : null, s?.sp].filter(Boolean).join(' · ') || 'Star', kind: 'star', radiusKm: R, minDist: R * 1.5, defDist: Math.max(R * 7, 3e7), frame: 'ecl', pos: () => w,
        blurb: s ? starBlurb(s, R) : 'A star from the Hipparcos catalogue.', facts: s ? starFacts(s, R) : undefined, star: s };
    }
    const t = COSMOS_TARGETS.find((c) => c.key === key);
    if (!t) return null;
    if (t.kind === 'view') {
      const gc = vscale(this.gcW, PC_KM);
      const v = {
        'view:solar': { pos: (): V3 => [0, 0, 0], d: 70 * AU_KM, frame: 'ecl' as const, min: 1e6 },
        'view:neighbourhood': { pos: (): V3 => [0, 0, 0], d: 22 * PC_KM, frame: 'gal' as const, min: 1e6 },
        'view:orion-arm': { pos: (): V3 => [0, 0, 0], d: 2600 * PC_KM, frame: 'gal' as const, min: 1e6 },
        'view:milkyway': { pos: (): V3 => gc, d: 46000 * PC_KM, frame: 'gal' as const, min: 100 * PC_KM },
        'view:galactic-centre': { pos: (): V3 => gc, d: 4200 * PC_KM, frame: 'gal' as const, min: 1 * PC_KM },
        'view:local-group': { pos: (): V3 => vscale(vadd(gc, vscale(radecW(10.6847, 41.2687), 765000 * PC_KM)), 0.5), d: 2.4e6 * PC_KM, frame: 'gal' as const, min: 1e4 * PC_KM },
      }[t.key]!;
      return { key: t.key, name: t.name, sub: t.sub, kind: 'view', radiusKm: 0, minDist: v.min, defDist: v.d, frame: v.frame, pos: v.pos, blurb: t.blurb, facts: t.facts, target: t };
    }
    const w = vscale(radecW(t.ra!, t.dec!), t.distPc! * PC_KM);
    const sizePc = t.nebula?.sizePc ?? (t.cluster ? t.cluster.rtPc * 2 : (t.galaxy?.diamKpc ?? 1) * 1000);
    return { key: t.key, name: t.name, sub: t.sub, kind: t.kind, radiusKm: 0, minDist: sizePc * PC_KM * 0.03, defDist: sizePc * PC_KM * (t.kind === 'galaxy' ? 1.25 : t.kind === 'cluster' ? 1.1 : 1.7), frame: t.kind === 'galaxy' ? 'ecl' : 'gal', pos: () => w, blurb: t.blurb, facts: t.facts, target: t };
  }

  /** Resolve free text ("mars", "M42", "Betelgeuse", "andromeda") to a focus key */
  resolve(q: string): string | null {
    const n = norm(q).replace(/^the /, '');
    if (!n) return null;
    const body = BODIES.find((b) => norm(b.name) === n || norm(b.id) === n);
    if (body) return body.id;
    if (/^star:\d+$/.test(q)) return q;
    const m = n.match(/^m ?(\d{1,3})$/); const mk = m ? `M${m[1]}` : null;
    for (const t of COSMOS_TARGETS) if ((mk && t.aliases.includes(mk)) || norm(t.name) === n || t.aliases.some((a) => norm(a) === n) || norm(t.key) === n) return t.key;
    const s = this.starNames.find((x) => (x.n && norm(x.n) === n) || (x.b && norm(x.b) === n) || (x.hip && `hip ${x.hip}` === n));
    if (s) return `star:${s.i}`;
    for (const t of COSMOS_TARGETS) if (norm(t.name).includes(n) || t.aliases.some((a) => norm(a).includes(n))) return t.key;
    const s2 = this.starNames.find((x) => x.n && norm(x.n).startsWith(n));
    return s2 ? `star:${s2.i}` : null;
  }

  flyTo(key: string, opts: { dist?: number; instant?: boolean } = {}) {
    const f = this.focusFor(key);
    if (!f) return false;
    const to = f.pos();
    const dB = clamp(opts.dist ?? f.defDist, f.minDist, 3e7 * PC_KM);
    const qB = this.frameFor(f.frame).slerp(this.frameFor('gal'), smooth(2, 400, dB / PC_KM));
    // a good viewing angle: from the lit side for bodies, from the Sun's side for deep-sky objects
    let dir: V3;
    if (f.kind === 'body' && key !== 'Sun') dir = vnorm(vscale(to, -1));
    else if (f.kind === 'view' || key === 'Sun') dir = [Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch)];
    else dir = vnorm(vscale(to, -1));
    const local = new THREE.Vector3(...dir).applyQuaternion(qB.clone().invert());
    let yawB = Math.atan2(local.x, local.z), pB = Math.asin(clamp(local.y, -1, 1));
    if (f.kind === 'body' && key !== 'Sun') { yawB += 0.75; pB = clamp(pB + 0.25, -1.2, 1.2); }
    else if (f.kind === 'view') { pB = key === 'view:solar' ? 0.55 : key === 'view:milkyway' ? 0.95 : key === 'view:galactic-centre' ? 0.32 : key === 'view:orion-arm' ? 0.75 : 0.4; if (key === 'view:milkyway' || key === 'view:galactic-centre') yawB = 0.15; }
    else { yawB += 0.12; pB = clamp(pB + 0.08, -1.3, 1.3); }
    if (opts.instant) {
      this.focus = f; this.dist = dB; this.yaw = yawB; this.pitch = pB; this.frameQ.copy(qB); this.flight = null; return true;
    }
    const P0: V3 = [...this.camW] as V3;
    const rel0 = vsub(P0, to), d0 = Math.max(vlen(rel0), f.minDist);
    const u0 = vlen(rel0) > 0 ? vnorm(rel0) : [0, 0, 1] as V3;
    const offB = new THREE.Vector3(Math.sin(yawB) * Math.cos(pB), Math.sin(pB), Math.cos(yawB) * Math.cos(pB)).applyQuaternion(qB);
    const uB: V3 = [offB.x, offB.y, offB.z];
    const turn = Math.acos(clamp(vdot(vnorm(vsub(to, P0)), this.lookDir()), -1, 1)); // how far we must turn first
    const span = Math.abs(Math.log10(d0 / dB));
    const dur = clamp(1300 + span * 300 + turn * 380, 1500, 7500);
    this.flight = { t0: performance.now(), dur, P0, look0: this.lookQ.clone(), d0, dB, u0, uB, yawB, pB, qA: this.frameQ.clone(), qB };
    this.focus = f;
    this.vel = { yaw: 0, pitch: 0, zoom: 0 };
    return true;
  }
  get flying() { return !!this.flight; }
  private lookDir(): V3 { const v = new THREE.Vector3(0, 0, -1).applyQuaternion(this.lookQ); return [v.x, v.y, v.z]; }
  private focusPos(): V3 {
    if (!this.flight) return this.focus.pos();
    return this.curFocus;
  }
  private curFocus: V3 = [0, 0, 0];

  /* ------------------------------------------------------------------ input */
  rotate(dx: number, dy: number) { if (this.flight) return; this.vel.yaw = -dx * 0.0042; this.vel.pitch = dy * 0.0042; this.yaw += this.vel.yaw; this.pitch = clamp(this.pitch + this.vel.pitch, -1.53, 1.53); }
  zoom(delta: number) { if (this.flight) return; this.vel.zoom = delta * 0.0016; this.applyZoom(this.vel.zoom); }
  private applyZoom(z: number) {
    const f = this.focus;
    // approach slows near surfaces: zoom in log(distance above the surface)
    const R = f.radiusKm, h = Math.max(this.dist - R, f.minDist - R + 1e-3);
    const nh = h * Math.exp(z);
    this.dist = clamp(R + nh, f.minDist, 3e7 * PC_KM);
  }
  release() { /* keep inertia */ }

  resize(w: number, h: number, dpr: number) {
    this.size = { w, h }; this.dpr = dpr;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.post.resize(Math.round(w * dpr), Math.round(h * dpr));
    for (const c of [this.camPc, this.camKm]) { c.aspect = w / h; c.updateProjectionMatrix(); }
  }

  /* ------------------------------------------------------------------ frame */
  frame(date: Date) {
    const now = performance.now(), dt = Math.min(0.1, (now - this.lastT) / 1000); this.lastT = now;
    this.frameN++;
    this.date = date;
    this.updateBodies(date);
    // inertia
    if (!this.flight) {
      const k = Math.exp(-dt * 7);
      this.vel.yaw *= k; this.vel.pitch *= k; this.vel.zoom *= Math.exp(-dt * 9);
      if (Math.abs(this.vel.yaw) > 1e-5) this.yaw += this.vel.yaw * dt * 30;
      if (Math.abs(this.vel.pitch) > 1e-5) this.pitch = clamp(this.pitch + this.vel.pitch * dt * 30, -1.53, 1.53);
      if (Math.abs(this.vel.zoom) > 1e-5) this.applyZoom(this.vel.zoom * dt * 30);
    }
    // camera
    const focusW = this.focus.pos();
    if (this.flight) {
      const fl = this.flight;
      const t = clamp((now - fl.t0) / fl.dur, 0, 1);
      const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
      // 1) the first part of the flight turns the camera to face the target, barely moving
      const aim = ease(smooth(0, Math.min(0.32, 0.12 + fl.dur / 25000), t));
      // 2) then the camera glides in; distance falls off on a log scale so huge leaps feel even
      const go = ease(smooth(0.1, 1, t));
      const swing = smooth(0.35, 1, t);
      const d = Math.exp(Math.log(fl.d0) + (Math.log(fl.dB) - Math.log(fl.d0)) * go);
      const u = slerpV(fl.u0, fl.uB, swing);
      // at t = 0 this is exactly where the camera already was (u0, d0 were measured from there)
      this.camW = vadd(focusW, vscale(u, d));
      this.dist = vlen(vsub(this.camW, focusW));
      const fq = fl.qA.clone().slerp(fl.qB, smooth(0.2, 1, t));
      this.frameQ.copy(fq);
      const toT = vnorm(vsub(focusW, this.camW));
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(fq);
      const qT = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(new THREE.Vector3(0, 0, 0), new THREE.Vector3(...toT), up));
      this.lookQ.copy(fl.look0).slerp(qT, aim);
      this.curFocus = focusW;
      if (t >= 1) { this.flight = null; this.yaw = fl.yawB; this.pitch = fl.pB; this.dist = fl.dB; this.frameQ.copy(fl.qB); }
    }
    if (!this.flight) {
      this.curFocus = focusW;
      // as you pull back past a few parsecs the orbit frame eases into the galactic plane
      const q = this.frameFor(this.focus.frame).slerp(this.frameFor('gal'), smooth(2, 400, this.dist / PC_KM));
      this.frameQ.copy(q);
      const off = new THREE.Vector3(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch)).applyQuaternion(q);
      this.camW = [focusW[0] + off.x * this.dist, focusW[1] + off.y * this.dist, focusW[2] + off.z * this.dist];
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
      this.lookQ.setFromRotationMatrix(new THREE.Matrix4().lookAt(new THREE.Vector3(0, 0, 0), new THREE.Vector3(-off.x, -off.y, -off.z), up));
    }
    for (const c of [this.camPc, this.camKm]) { c.quaternion.copy(this.lookQ); c.fov = this.fov; c.position.set(0, 0, 0); }
    const camPcW: V3 = vscale(this.camW, 1 / PC_KM);
    const dSun = vlen(camPcW);
    const pxPerRad = (this.size.h * this.dpr / 2) / Math.tan(this.fov * D2R / 2);

    // ---- pc layer
    const skyFade = 1 - smooth(250, 3000, dSun);
    this.sky.material.uniforms.uI.value = 0.3 * skyFade;
    this.sky.visible = skyFade > 0.003;
    const galFade = smooth(120, 1600, dSun);
    this.mw.visible = galFade > 0.003;
    this.mw.position.set(this.gcW[0] - camPcW[0], this.gcW[1] - camPcW[1], this.gcW[2] - camPcW[2]);
    for (const m of this.mwMats) {
      if (m.uniforms.uPxPerRad) { m.uniforms.uPxPerRad.value = pxPerRad; m.uniforms.uDpr.value = this.dpr; }
      if (m.uniforms.uFade && this.mw.children.some((c) => (c as THREE.Mesh).material === m)) m.uniforms.uFade.value = galFade;
    }
    if (this.stars) {
      this.stars.position.set(-camPcW[0], -camPcW[1], -camPcW[2]);
      const u = this.stars.material.uniforms;
      u.uPxPerRad.value = pxPerRad; u.uDpr.value = this.dpr;
      u.uFade.value = 1 - smooth(1500, 7000, dSun);
      // zoomed-in field of view shows fainter stars, like a telescope
      u.uMagRef.value = 0.6 + 2.2 * Math.log10(50 / this.fov);
      // the star you flew to is drawn by its own glow and disc (precise at any range), not by the catalogue point
      u.uHideId.value = this.starMesh ? this.starMesh.i : -1;
    }
    for (const n of this.nebulae) {
      const m = n.mesh; m.position.set(n.w[0] - camPcW[0], n.w[1] - camPcW[1], n.w[2] - camPcW[2]);
      m.updateMatrixWorld();
      const co = m.worldToLocal(new THREE.Vector3(0, 0, 0));
      const u = m.material.uniforms;
      u.uCamO.value.copy(co); u.uFrame.value = this.frameN % 64;
      const inside = Math.max(Math.abs(co.x), Math.abs(co.y), Math.abs(co.z)) < 1.2;
      u.uSteps.value = inside ? 56 : 40;
      // far outside the Galaxy these knots would read as noise; let the disc carry them
      u.uFade.value = 1 - smooth(25000, 60000, vlen(vsub(n.w, camPcW)));
    }
    for (const e of this.extras) {
      e.obj.position.set(e.w[0] - camPcW[0], e.w[1] - camPcW[1], e.w[2] - camPcW[2]);
      for (const m of e.mats) { if (m.uniforms.uPxPerRad) { m.uniforms.uPxPerRad.value = pxPerRad; m.uniforms.uDpr.value = this.dpr; } }
    }

    // ---- km layer
    const inSolar = dSun < 0.08;
    this.solar.visible = inSolar;
    let nearest = 1e14;
    if (inSolar) nearest = this.updateSolar(pxPerRad, dt);
    this.updateStarMesh(pxPerRad);
    if (this.starMesh) nearest = Math.min(nearest, vlen(vsub(this.starMesh.w, this.camW)) - this.starMesh.R);
    this.camKm.near = clamp(nearest * 0.25, 1e-3, 1e7);
    this.camKm.far = 1e15;
    this.camPc.updateProjectionMatrix(); this.camKm.updateProjectionMatrix();

    // ---- render
    const r = this.renderer;
    r.setRenderTarget(this.post.hdr);
    r.setClearColor(0x000000, 1);
    r.clear(true, true, false);
    r.render(this.pcScene, this.camPc);
    r.clearDepth();
    r.render(this.kmScene, this.camKm);
    this.post.render((now - this.t0) / 1000);
    this.computeLabels(pxPerRad, camPcW, dSun);
  }

  private updateSolar(pxPerRad: number, dt: number) {
    const cam = this.camW;
    const sun = this.bodies.get('Sun')!;
    const sunRel = vsub(sun.pos, cam);
    const res = new THREE.Vector2(this.size.w * this.dpr, this.size.h * this.dpr);
    let nearest = 1e14;
    const tmp = new THREE.Matrix4();
    for (const b of this.bodies.values()) {
      const rel = vsub(b.pos, cam);
      const d = vlen(rel);
      const R = b.def.radius;
      nearest = Math.min(nearest, Math.max(d - R * 1.05, R * 0.002));
      const ob = 1 - (b.def.oblate ?? 0);
      const { X, N, Z } = b.basis;
      tmp.set(X[0] * R, N[0] * R * ob, Z[0] * R, rel[0], X[1] * R, N[1] * R * ob, Z[1] * R, rel[1], X[2] * R, N[2] * R * ob, Z[2] * R, rel[2], 0, 0, 0, 1);
      b.mesh.matrix.copy(tmp); b.mesh.matrixWorldNeedsUpdate = true;
      const radPx = R / d * pxPerRad;
      const visible = radPx > 0.35;
      b.mesh.visible = visible;
      if (b.atmo) {
        const k = b.def.id === 'Earth' ? 1.018 : b.def.id === 'Titan' ? 1.08 : b.def.id === 'Venus' ? 1.03 : 1.025;
        b.atmo.matrix.copy(tmp).multiply(new THREE.Matrix4().makeScale(k, k, k)); b.atmo.matrixWorldNeedsUpdate = true; b.atmo.visible = visible && radPx > 2;
      }
      if (b.ring) {
        const Q = vnorm(vcross(N, [0.3, 0.1, 0.9]).map((x) => x) as V3); const P = vcross(N, Q);
        b.ring.matrix.set(Q[0], P[0], N[0], rel[0], Q[1], P[1], N[1], rel[1], Q[2], P[2], N[2], rel[2], 0, 0, 0, 1);
        b.ring.matrixWorldNeedsUpdate = true; b.ring.visible = R * 2.4 / d * pxPerRad > 0.5;
      }
      // dots for far bodies
      const showDot = b.def.id !== 'Sun' && radPx < 3 && (b.def.kind === 'planet' || b.def.kind === 'dwarf' || (b.def.parent && d < (b.def.a ?? 0) * 400));
      b.dot.visible = !!showDot;
      if (showDot) {
        b.dot.position.set(rel[0], rel[1], rel[2]);
        const u = b.dotMat.uniforms; u.uRes.value.copy(res);
        const fade = smooth(3, 1, radPx);
        u.uSizePx.value = (b.def.kind === 'planet' ? 9 : 6) * this.dpr;
        u.uColor.value.set(...(DOT_TINT[b.def.id] ?? [0.75, 0.75, 0.8])).multiplyScalar(0.45 * fade * (b.def.kind === 'moon' ? 0.6 : 1));
      }
      if (b.def.id === 'Sun') { (b.mat.uniforms.uTime.value as number) = (b.mat.uniforms.uTime.value as number) + dt * (1 + Math.abs(this.timeRate) / 3600); continue; }
      const u = b.mat.uniforms;
      u.uSun.value.set(sunRel[0], sunRel[1], sunRel[2]);
      u.uCenter.value.set(rel[0], rel[1], rel[2]);
      const dAU = vlen(b.pos) / AU_KM;
      u.uSunI.value = clamp(Math.pow(dAU, -0.35), 0.3, 1.5) * 1.15;
      if (b.ring) u.uRingN.value.set(N[0], N[1], N[2]);
      for (let i = 0; i < 4; i++) {
        const o = b.occ[i] ? this.bodies.get(b.occ[i]) : undefined;
        const v = u.uOcc.value[i] as THREE.Vector4;
        if (o) { const orl = vsub(o.pos, cam); v.set(orl[0], orl[1], orl[2], o.def.radius); } else v.set(0, 0, 0, 0);
      }
      if (b.def.clouds) u.uCloudShift.value = (this.date.getTime() / 86400000 * 0.002) % 1;
      // stream in full-resolution textures as you approach, release them as you leave
      if (b.hi === 0 && d < R * 60) this.loadHi(b);
      else if (b.hi === 2 && d > R * 400) this.dropHi(b);
    }
    // Sun glow sized from its apparent brightness
    const sd = vlen(sunRel);
    const sunPx = 695700 / sd * pxPerRad;
    this.sunGlow.position.set(sunRel[0], sunRel[1], sunRel[2]);
    const gu = this.sunGlow.material.uniforms;
    gu.uRes.value.copy(res);
    const au = sd / AU_KM;
    gu.uSizePx.value = clamp(Math.max(sunPx * 9, 900 / Math.pow(Math.max(au, 0.05), 0.55)), 30, 5000) * this.dpr;
    gu.uCore.value = 400;
    gu.uColor.value.set(1.0, 0.86, 0.7).multiplyScalar(clamp(1.8 / Math.pow(Math.max(au, 0.02), 0.7), 0.05, 6) * (1 - smooth(800, 6000, au)));
    // orbits
    const sunRelV = sunRel;
    // close to a planet or moon, the other worlds' orbits are edge-on lines slicing the view: let them go
    const fb = this.bodies.get(this.focus.key);
    const closeFade = fb && fb.def.id !== 'Sun' ? smooth(fb.def.radius * 60, fb.def.radius * 500, this.dist) : 1;
    for (const o of this.orbits) {
      const m = o.line.material;
      if (!this.showOrbits) { o.line.visible = false; continue; }
      let center: V3 = sunRelV, scale = 1, basis: { X: V3; N: V3; Z: V3 } | null = null;
      if (o.parent) {
        const p = this.bodies.get(o.parent)!; center = vsub(p.pos, cam); scale = o.aKm;
        if (o.id === 'Moon') {
          const me = this.bodies.get('Moon')!; const r = vsub(me.pos, p.pos); const v = eqVecW(A.GeoMoon(new Date(this.date.getTime() + 3600e3)), AU_KM);
          const n = vnorm(vcross(r, vsub(v, r))); const x = vnorm(r); basis = { X: x, N: n, Z: vcross(x, n) }; scale = vlen(r);
        } else {
          const Np = p.basis.N; const Q = vnorm(vcross([0, 1, 0], Np)); basis = { X: Q, N: Np, Z: vcross(Q, Np) };
          if (BODY[o.id] && ['Io', 'Europa', 'Ganymede', 'Callisto'].includes(o.id)) scale = vlen(vsub(this.bodies.get(o.id)!.pos, p.pos));
        }
      }
      const camToCenter = vlen(center);
      const size = o.aKm;
      // show an orbit when its scale is relevant to where you are
      const rel = size / Math.max(camToCenter, 1);
      const a = o.parent ? smooth(0.004, 0.03, rel) * (1 - smooth(8, 30, rel) * 0.5) : smooth(0.0015, 0.012, rel);
      o.line.visible = a > 0.01;
      if (!o.line.visible) continue;
      const own = o.id === this.focus.key || o.parent === this.focus.key;
      m.uniforms.uAlpha.value = a * (own ? (o.parent ? 0.12 + 0.88 * closeFade : 1) : closeFade) * (o.parent ? 0.3 : BODY[o.id]?.kind === 'dwarf' ? 0.25 : 0.32);
      const body = this.bodies.get(o.id)!;
      m.uniforms.uNear.value = Math.max(body.def.radius * 12, vlen(vsub(body.pos, cam)) * 0.35);
      if (basis) {
        const { X, N, Z } = basis;
        o.line.matrix.set(X[0] * scale, N[0] * scale, Z[0] * scale, center[0], X[1] * scale, N[1] * scale, Z[1] * scale, center[1], X[2] * scale, N[2] * scale, Z[2] * scale, center[2], 0, 0, 0, 1);
      } else o.line.matrix.makeTranslation(center[0], center[1], center[2]);
      o.line.matrixWorldNeedsUpdate = true;
    }
    for (const b of this.belts) { b.position.set(sunRelV[0], sunRelV[1], sunRelV[2]); b.visible = this.showOrbits; }
    return nearest;
  }
  timeRate = 0;

  private loadHi(b: BodyRT) {
    b.hi = 1;
    const name = b.def.hi ?? b.def.tex;
    const pick = (n: string) => (this.maxTex < 8192 && HAS4K.has(n) ? `${n}_4k` : n);
    const load = (n: string, srgb = true) => new Promise<THREE.Texture>((res) => {
      const t = texLoader.load(`/tex/${n}.webp`, () => res(t), undefined, () => res(t));
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy()); t.wrapS = THREE.RepeatWrapping;
    });
    const u = b.mat.uniforms;
    const jobs: Promise<unknown>[] = [load(pick(name)).then((t) => { const old = u.uDay.value; u.uDay.value = t; old?.dispose?.(); })];
    if (b.def.night) jobs.push(load(pick(`${b.def.tex}_night`)).then((t) => { const old = u.uNight.value; u.uNight.value = t; old?.dispose?.(); }));
    if (b.def.clouds) jobs.push(load(this.maxTex >= 8192 ? `${b.def.tex}_clouds` : `${b.def.tex}_clouds_4k`, false).then((t) => { const old = u.uClouds.value; u.uClouds.value = t; old?.dispose?.(); }));
    Promise.all(jobs).then(() => { b.hi = 2; });
  }
  private dropHi(b: BodyRT) {
    b.hi = 0;
    const u = b.mat.uniforms;
    const swap = (k: string, n: string, srgb = true) => { const old = u[k].value as THREE.Texture; u[k].value = this.tex(n, srgb); old?.dispose(); };
    swap('uDay', `${b.def.tex}_lo.webp`);
    if (b.def.night) swap('uNight', `${b.def.tex}_night_lo.webp`);
    if (b.def.clouds) swap('uClouds', `${b.def.tex}_clouds_lo.webp`, false);
  }

  /** a real-size, animated photosphere for whichever catalogue star you fly to */
  private updateStarMesh(pxPerRad: number) {
    const f = this.focus;
    const want = f.kind === 'star' && f.star ? f.star.i : -1;
    if (this.starMesh && this.starMesh.i !== want) {
      this.kmScene.remove(this.starMesh.mesh, this.starMesh.glow);
      (this.starMesh.mesh.material as THREE.Material).dispose(); this.starMesh.glow.material.dispose();
      this.starMesh = undefined;
    }
    if (want < 0 || !this.starW) return;
    if (!this.starMesh) {
      const s = f.star!; const R = f.radiusKm;
      const ci = this.starCI?.[s.i] ?? 0.6; const c = bvToRgb(ci);
      // the blackbody colour is sRGB-encoded; the surface shader works in linear light
      const lin = c.map((v) => Math.pow(v, 2.6)) as V3;
      const mat = new THREE.ShaderMaterial({ vertexShader: S.PLANET_VERT, fragmentShader: S.SUN_FRAG.replace('uniform float uTime;', 'uniform vec3 uTint; uniform float uTime;').replace('vec3 base = vec3(1.0, 0.82, 0.6);', 'vec3 base = uTint;')
        // supergiant-scale convection: a few giant cells instead of sunspots
        .replace('vec3 p = N * 9.0;', 'vec3 p = N * 3.2;').replace('(1.0 - 0.8 * spots)', '(1.0 - 0.12 * spots)'),
        uniforms: { uNoise: { value: noise3D() }, uTime: { value: 0 }, uI: { value: 0.75 }, uTint: { value: new THREE.Vector3(...lin) } } });
      const mesh = new THREE.Mesh(this.sphere, mat); mesh.matrixAutoUpdate = false;
      const gm = new THREE.ShaderMaterial({ vertexShader: S.GLOW_VERT, fragmentShader: S.GLOW_FRAG, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
        uniforms: { uRes: { value: new THREE.Vector2(1, 1) }, uSizePx: { value: 400 }, uColor: { value: new THREE.Vector3(...c) }, uCore: { value: 400 }, uRays: { value: 0.12 }, uRot: { value: 0.5 } } });
      const glow = new THREE.Mesh(this.quad, gm); glow.frustumCulled = false; glow.renderOrder = 5;
      this.kmScene.add(mesh, glow);
      this.starMesh = { mesh, glow, w: this.starWorldKm(s.i), R, i: s.i };
    }
    const sm = this.starMesh;
    const rel = vsub(sm.w, this.camW), d = vlen(rel), R = sm.R;
    sm.mesh.matrix.set(R, 0, 0, rel[0], 0, R, 0, rel[1], 0, 0, R, rel[2], 0, 0, 0, 1); sm.mesh.matrixWorldNeedsUpdate = true;
    (sm.mesh.material as THREE.ShaderMaterial).uniforms.uTime.value += 0.016;
    sm.glow.position.set(rel[0], rel[1], rel[2]);
    const px = R / d * pxPerRad;
    const gu = sm.glow.material.uniforms;
    gu.uRes.value.set(this.size.w * this.dpr, this.size.h * this.dpr);
    // photometry identical to the catalogue point, so brightness never jumps or drops as you close in:
    // the point's size and energy from its apparent magnitude, handing over to the resolved disc's glow
    const abs = (this.stars?.geometry.getAttribute('aAbs') as THREE.BufferAttribute | undefined)?.getX(sm.i) ?? 0;
    const magRef = this.stars?.material.uniforms.uMagRef.value ?? 1;
    const dPc = Math.max(d / PC_KM, 1e-12);
    const b = Math.pow(10, -0.4 * (abs + 5 * Math.log10(dPc) - 5 - magRef));
    const ptSize = clamp(2.1 * this.dpr * (1 + 0.55 * Math.log(Math.max(b, 1))), 2.1 * this.dpr, 30 * this.dpr);
    const energy = Math.min(b * 10 * this.dpr * this.dpr / (ptSize * ptSize * 0.35), 60);
    const resolved = smooth(1.5, 8, px);
    // glow size is a radius, the point's size a diameter; the core keeps the point's width in pixels
    const size = Math.max(ptSize / 2, clamp(px * 3.6, 8, 3000) * this.dpr);
    gu.uSizePx.value = size;
    gu.uCore.value = 7 * (size / (ptSize / 2)) ** 2;
    const near = smooth(R * 4000, R * 20, d);
    // the star's own light fades out only as its disc grows large enough to carry it
    const k = (0.08 + 0.14 * near) * resolved + (energy / 4) * (1 - smooth(2, 40, px));
    gu.uColor.value.copy(new THREE.Vector3(...bvToRgb(this.starCI?.[sm.i] ?? 0.6))).multiplyScalar(k);
    sm.mesh.visible = px > 0.3;
  }

  /* ------------------------------------------------------------------ labels & picking */
  project(rel: V3): { x: number; y: number; z: number } | null {
    const v = new THREE.Vector3(rel[0], rel[1], rel[2]).applyMatrix4(this.camKm.matrixWorldInverse);
    if (v.z > 0) return null;
    v.applyMatrix4(this.camKm.projectionMatrix);
    return { x: (v.x * 0.5 + 0.5) * this.size.w, y: (-v.y * 0.5 + 0.5) * this.size.h, z: v.z };
  }
  private computeLabels(pxPerRad: number, camPc: V3, dSun: number) {
    const out: Label[] = [];
    const cssPxPerRad = pxPerRad / this.dpr;
    this.camKm.updateMatrixWorld();
    const discs: { x: number; y: number; r: number; d: number }[] = [];
    if (this.solar.visible) for (const b of this.bodies.values()) {
      const rel = vsub(b.pos, this.camW), d = vlen(rel), r = b.def.radius / d * cssPxPerRad * (b.ring ? 2.3 : 1);
      if (r < 3) continue;
      const p = this.project(rel); if (p) discs.push({ x: p.x, y: p.y, r, d });
    }
    if (this.starMesh) {
      const rel = vsub(this.starMesh.w, this.camW), d = vlen(rel), r = this.starMesh.R / d * cssPxPerRad;
      const p = r > 3 ? this.project(rel) : null; if (p) discs.push({ x: p.x, y: p.y, r: r * 1.1, d });
    }
    const add = (key: string, text: string, relKm: V3, kind: string, alpha: number, rPx = 0) => {
      if (alpha <= 0.02) return;
      // a body that fills the view is introduced by the info card, not a label
      if (rPx > 48) return;
      const p = this.project(relKm); if (!p) return;
      if (p.x < -50 || p.y < -50 || p.x > this.size.w + 50 || p.y > this.size.h + 50) return;
      const d = vlen(relKm);
      if (discs.some((c) => c.d < d * 0.999 && Math.hypot(p.x - c.x, p.y - c.y) < c.r)) return;
      out.push({ key, text, x: p.x, y: p.y, kind, alpha, r: rPx });
    };
    if (this.solar.visible) {
      const cam = this.camW;
      for (const b of this.bodies.values()) {
        const rel = vsub(b.pos, cam), d = vlen(rel), rPx = b.def.radius / d * cssPxPerRad;
        let a = 0;
        if (b.def.id === 'Sun') a = 1;
        else if (b.def.kind === 'planet' || b.def.kind === 'dwarf') a = 1 - smooth(300 * AU_KM, 2000 * AU_KM, d);
        else if (b.def.parent) {
          const p = this.bodies.get(b.def.parent)!; const dp = vlen(vsub(p.pos, cam));
          const sep = b.def.a! / dp * cssPxPerRad;
          a = smooth(14, 40, sep);
        }
        if (b.def.kind === 'dwarf' && (b.def.id === 'Ceres' || b.def.id === 'Vesta')) a *= 0.8;
        add(b.def.id, b.def.name, rel, b.def.kind, a, rPx);
      }
    } else if (dSun > 0.05 && dSun < 30000) {
      add('Sun', dSun > 300 ? 'Sun · you are here' : 'Sun', vscale(camPc, -PC_KM), 'home', 1);
    }
    // bright named stars, by their apparent magnitude from where you are
    if (this.starW && this.starAbs && dSun < 3000) {
      const cand: { s: StarName; m: number; rel: V3 }[] = [];
      for (const s of this.starNames) {
        if (!s.n) continue;
        const i = s.i, p = this.starW;
        const rel: V3 = [p[i * 3] - camPc[0], p[i * 3 + 1] - camPc[1], p[i * 3 + 2] - camPc[2]];
        const d = vlen(rel); const m = this.starAbs[i] + 5 * Math.log10(Math.max(d, 1e-9) / 10);
        cand.push({ s, m, rel });
      }
      cand.sort((a, b) => a.m - b.m);
      const lim = 1.6 + 2.2 * Math.log10(50 / this.fov);
      for (const c of cand.slice(0, 40)) {
        if (c.m > lim) break;
        const own = this.starMesh && this.starMesh.i === c.s.i ? this.starMesh.R / vlen(vsub(this.starMesh.w, this.camW)) * cssPxPerRad * 2 : 0;
        add(`star:${c.s.i}`, c.s.n!, vscale(c.rel, PC_KM), 'star', 0.85 * smooth(lim + 0.2, lim - 1.2, c.m), own);
      }
    }
    // deep-sky objects
    for (const n of this.nebulae) {
      const rel = vsub(n.w, camPc), d = vlen(rel); const sizePx = n.t.nebula!.sizePc / d * cssPxPerRad;
      add(n.t.key, n.t.name, vscale(rel, PC_KM), 'nebula', smooth(3, 12, sizePx) * (1 - smooth(2000, 6000, sizePx)) * (1 - smooth(25000, 60000, d)));
    }
    for (const e of this.extras) {
      const rel = vsub(e.w, camPc), d = vlen(rel);
      const size = e.t.cluster ? e.t.cluster.rtPc : (e.t.galaxy?.diamKpc ?? 1) * 1000;
      const sizePx = size / d * cssPxPerRad;
      const a = e.t.kind === 'galaxy' ? smooth(2, 10, sizePx) * (1 - smooth(3000, 9000, sizePx)) : smooth(2.5, 9, sizePx) * (1 - smooth(1500, 5000, sizePx));
      add(e.t.key, e.t.name, vscale(rel, PC_KM), e.t.kind, a);
    }
    if (dSun > 3000) {
      const rel = vsub(this.gcW, camPc);
      add('view:galactic-centre', 'Galactic Centre', vscale(rel, PC_KM), 'view', smooth(3000, 8000, dSun) * (1 - smooth(4e5, 1.5e6, dSun)));
    }
    this.labels = out;
  }

  pick(x: number, y: number): string | null {
    let best: string | null = null, bd = 1e9;
    for (const l of this.labels) {
      const d = Math.hypot(l.x - x, l.y - y);
      const hit = Math.max(16, l.r + 6);
      if (d < hit && d < bd) { bd = d; best = l.key; }
    }
    return best;
  }

  /** human-readable summary for the info card and for Astro */
  info() {
    const f = this.focus, fp = this.focusPos();
    const camToFocus = vlen(vsub(fp, this.camW));
    return {
      key: f.key, name: f.name, sub: f.sub, kind: f.kind, blurb: f.blurb, facts: f.facts,
      altitudeKm: Math.max(0, camToFocus - f.radiusKm),
      fromSunKm: vlen(fp), fromEarthKm: vlen(vsub(fp, this.bodyPos('Earth'))),
      camFromSunKm: vlen(this.camW), flying: !!this.flight, fov: this.fov,
    };
  }

  dispose() {
    this.renderer.dispose();
    this.post.dispose();
  }
}

function starBlurb(s: StarName, R: number) {
  const r = R / 695700;
  const sp = (s.sp || '').trim();
  const cls = sp[0];
  const kind = /I(a|b|-)?/.test(sp.replace(/^[A-Z][0-9.]*/, '')) && /I[ab]/.test(sp) ? 'supergiant' : /III/.test(sp) ? 'giant' : /IV/.test(sp) ? 'subgiant' : 'main-sequence star';
  const color = cls === 'O' || cls === 'B' ? 'blue-white' : cls === 'A' ? 'white' : cls === 'F' ? 'yellow-white' : cls === 'G' ? 'yellow' : cls === 'K' ? 'orange' : cls === 'M' ? 'red' : '';
  const ly = s.d ? (s.d * 3.26156).toFixed(s.d * 3.26 < 100 ? 1 : 0) : '?';
  return `A ${color ? color + ' ' : ''}${kind} ${ly} light-years away, about ${r >= 10 ? Math.round(r) : r.toFixed(1)} times the Sun's radius and ${s.L ? (s.L >= 100 ? Math.round(s.L).toLocaleString() : s.L.toFixed(1)) : '?'} times its luminosity.`;
}
function starFacts(s: StarName, R: number): Record<string, string> {
  const f: Record<string, string> = {};
  if (s.b) f.Designation = s.b;
  if (s.sp) f.Spectrum = s.sp;
  if (s.d) f.Distance = `${(s.d * 3.26156).toLocaleString(undefined, { maximumFractionDigits: s.d < 30 ? 1 : 0 })} light-years`;
  f['Apparent magnitude'] = s.m.toFixed(2);
  if (s.L) f.Luminosity = `${s.L >= 100 ? Math.round(s.L).toLocaleString() : s.L.toFixed(2)} L☉`;
  f.Radius = `${(R / 695700).toLocaleString(undefined, { maximumFractionDigits: R / 695700 < 10 ? 2 : 0 })} R☉`;
  return f;
}

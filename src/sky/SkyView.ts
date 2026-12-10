// The planetarium: the real sky over the chosen site at the chosen time, rendered with physical sky brightness.
import * as THREE from 'three';
import { ATMOS_FRAG, ATMOS_VERT, DISC_FRAG, DISC_VERT, LINE_FRAG, LINE_VERT, STAR_FRAG, STAR_VERT } from './shaders';
import { EQ2GAL, M3, R2D, D2R, bvToRgb, clamp, mulMM, transpose, wrap360, radec2vec, V3 } from '../astro/math';
import type { StarData, Constellation, DSO } from '../data/catalog';
import { buildDSOMesh } from './dso';
import { sqmAt, type LPGrid } from '../data/lightpollution';
import { magToNL, twilightMag, NATURAL_SKY } from '../astro/skyquality';
import { A, Site, refraction } from '../astro/ephem';
import type { Snapshot } from '../astro/session';

/** world (three) frame: x = east, y = up, z = south. HOR (x=N, y=W, z=up) → world */
const P: M3 = [0, -1, 0, 0, 0, 1, -1, 0, 0];

export const horizonProfile = (azRad: number) => Math.max(0.25, 0.9 + 0.55 * Math.sin(3 * azRad + 1.3) + 0.4 * Math.sin(7 * azRad + 0.4) * Math.sin(2 * azRad) + 0.22 * Math.sin(23 * azRad + 2.1) + 0.12 * Math.sin(57 * azRad));

const texLoader = new THREE.TextureLoader();
function tex(url: string, onLoad?: () => void) {
  const t = texLoader.load(url, onLoad);
  t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

export interface ViewState { az: number; alt: number; fov: number }
export interface Marker { key: string; x: number; y: number; r: number; label: string; kind: string; grade?: number; pri: number; ellipse?: { rx: number; ry: number; rot: number } }

export class SkyView {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  view: ViewState = { az: 180, alt: 35, fov: 80 };
  target: ViewState | null = null;
  W = new THREE.Matrix4();
  Wm: M3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  atmos: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  stars?: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  starMag?: Float32Array;
  lines?: THREE.LineSegments<THREE.BufferGeometry, THREE.ShaderMaterial>;
  grid: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  moon: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  planetDisc: Map<string, THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>> = new Map();
  planetPts: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  dso?: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  domeTex: THREE.DataTexture;
  private domeKey = '';
  /** Galilean moons, apparent J2000 directions, for labels */
  jupMoons: { id: string; vec: V3 }[] = [];
  snap: Snapshot | null = null;
  limitMag = 6;
  showGrid = false; showConst = true; showMW = true; showGround = true; showClouds = true; showAtmos = true; showPlanets = true; showDSO = true;
  dpr = 1;
  private clock = new THREE.Clock();
  private size = { w: 1, h: 1 };
  private lastFrame = 0;

  constructor(public canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.camera = new THREE.PerspectiveCamera(80, 1, 0.01, 10);

    const atmosMat = new THREE.ShaderMaterial({
      vertexShader: ATMOS_VERT, fragmentShader: ATMOS_FRAG, side: THREE.BackSide, depthWrite: false, depthTest: false,
      uniforms: {
        uWorldToGal: { value: new THREE.Matrix3() }, uMW: { value: tex('/tex/milkyway_4k.webp') }, uMWnl: { value: 900 }, uMWon: { value: 1 },
        uSunDir: { value: new THREE.Vector3(0, -1, 0) }, uMoonDir: { value: new THREE.Vector3(0, -1, 0) }, uMoonPhase: { value: 90 }, uMoonUp: { value: 0 },
        uK: { value: 0.2 }, uNatNL: { value: 60 }, uArtNL: { value: 0 }, uTwNL: { value: 0 }, uSunAlt: { value: -30 }, uAdapt: { value: 6000 },
        uGround: { value: 1 }, uAtmos: { value: 1 }, uClouds: { value: 1 }, uCloud: { value: 0 }, uCloudTime: { value: 0 }, uWind: { value: new THREE.Vector2(0.004, 0.001) },
        uDome: { value: null }, uDomeNL: { value: 0 },
      },
    });
    this.domeTex = new THREE.DataTexture(new Uint8Array(128 * 32 * 4), 128, 32, THREE.RGBAFormat);
    this.domeTex.wrapS = THREE.RepeatWrapping; this.domeTex.magFilter = this.domeTex.minFilter = THREE.LinearFilter; this.domeTex.needsUpdate = true;
    atmosMat.uniforms.uDome.value = this.domeTex;
    this.atmos = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), atmosMat);
    this.atmos.renderOrder = -10; this.atmos.frustumCulled = false;
    this.scene.add(this.atmos);

    // alt-az grid (world frame, fixed)
    const g: number[] = [];
    for (let alt = 0; alt < 90; alt += 10) for (let az = 0; az < 360; az += 2) {
      const a = alt * D2R; const p1 = this.dirAltAz(alt, az), p2 = this.dirAltAz(alt, az + 2); void a;
      g.push(...p1, ...p2);
    }
    for (let az = 0; az < 360; az += 15) for (let alt = 0; alt < 88; alt += 2) g.push(...this.dirAltAz(alt, az), ...this.dirAltAz(alt + 2, az));
    const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.Float32BufferAttribute(g, 3));
    this.grid = new THREE.LineSegments(gg, new THREE.LineBasicMaterial({ color: new THREE.Color(0.4, 0.42, 0.5), transparent: true, opacity: 0.35, depthTest: false }));
    this.grid.visible = false; this.grid.frustumCulled = false;
    this.scene.add(this.grid);

    // planets as points (bright, coloured), discs appear when resolvable
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(12 * 3), 3));
    pg.setAttribute('aMag', new THREE.Float32BufferAttribute(new Float32Array(12).fill(99), 1));
    pg.setAttribute('aColor', new THREE.Float32BufferAttribute(new Float32Array(12 * 3), 3));
    this.planetPts = new THREE.Points(pg, this.starMaterial());
    this.planetPts.frustumCulled = false; this.planetPts.renderOrder = 2;
    this.scene.add(this.planetPts);

    this.moon = this.makeDisc('/tex/moon_4k.webp');
    this.moon.renderOrder = 3;
    this.scene.add(this.moon);
    for (const p of ['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune']) {
      const d = this.makeDisc(`/tex/${p === 'Venus' ? 'venus' : p.toLowerCase()}_lo.webp`);
      d.renderOrder = 3; this.planetDisc.set(p, d); this.scene.add(d);
    }
    const sat = this.planetDisc.get('Saturn')!.material.uniforms;
    const ring = texLoader.load('/tex/saturn_ring.png'); ring.colorSpace = THREE.NoColorSpace;
    sat.uRing.value = ring; sat.uHasRing.value = 1; sat.uQuad.value = 2.45;
  }

  private starMaterial() {
    return new THREE.ShaderMaterial({
      vertexShader: STAR_VERT, fragmentShader: STAR_FRAG, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
      uniforms: { uLimit: { value: 6 }, uBase: { value: 1.3 }, uK: { value: 0.2 }, uTime: { value: 0 }, uTwinkle: { value: 0.35 }, uMaxSize: { value: 16 }, uGround: { value: 1 }, uClouds: { value: 1 }, uCloud: { value: 0 }, uCloudTime: { value: 0 }, uWind: { value: new THREE.Vector2() }, uBright: { value: 1 } },
    });
  }

  private makeDisc(url: string) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      vertexShader: DISC_VERT, fragmentShader: DISC_FRAG, transparent: true, premultipliedAlpha: true, depthTest: false, depthWrite: false,
      uniforms: { uTex: { value: tex(url) }, uSunV: { value: new THREE.Vector3() }, uNorthV: { value: new THREE.Vector3(0, 1, 0) }, uToCamV: { value: new THREE.Vector3(0, 0, 1) }, uGain: { value: 2.2 }, uEarthshine: { value: 0 }, uAlpha: { value: 1 }, uTint: { value: new THREE.Vector3(1, 1, 1) }, uCloud: { value: 0 }, uCloudTime: { value: 0 }, uWind: { value: new THREE.Vector2() },
        uQuad: { value: 1 }, uOcc: { value: 1 }, uRing: { value: null }, uHasRing: { value: 0 }, uRingR: { value: new THREE.Vector2(74500 / 58232, 140220 / 58232) } },
    }));
    m.frustumCulled = false; m.visible = false;
    return m;
  }

  dirAltAz(alt: number, az: number): V3 {
    const a = alt * D2R, z = az * D2R;
    return [Math.sin(z) * Math.cos(a), Math.sin(a), -Math.cos(z) * Math.cos(a)];
  }
  altAzOfWorld(v: THREE.Vector3) { return { alt: Math.asin(clamp(v.y, -1, 1)) * R2D, az: wrap360(Math.atan2(v.x, -v.z) * R2D) }; }
  eqToWorld(v: V3): THREE.Vector3 {
    const m = this.Wm;
    return new THREE.Vector3(m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]);
  }
  /** apparent (refracted) world direction of an equatorial direction */
  eqToApp(v: V3): THREE.Vector3 {
    const w = this.eqToWorld(v);
    const alt = Math.asin(clamp(w.y, -1, 1)) * R2D;
    const a2 = (alt + refraction(alt)) * D2R;
    const h = Math.hypot(w.x, w.z) || 1e-9;
    return new THREE.Vector3(w.x / h * Math.cos(a2), Math.sin(a2), w.z / h * Math.cos(a2));
  }
  worldToEq(v: THREE.Vector3): V3 {
    const m = this.Wm; // orthonormal → transpose
    return [m[0] * v.x + m[3] * v.y + m[6] * v.z, m[1] * v.x + m[4] * v.y + m[7] * v.z, m[2] * v.x + m[5] * v.y + m[8] * v.z];
  }

  setStars(d: StarData) {
    const n = d.count;
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = d.dir[i * 3]; pos[i * 3 + 1] = d.dir[i * 3 + 1]; pos[i * 3 + 2] = d.dir[i * 3 + 2];
      const c = bvToRgb(d.ci[i]);
      col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aMag', new THREE.BufferAttribute(d.mag, 1));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    this.stars = new THREE.Points(geo, this.starMaterial());
    this.stars.matrixAutoUpdate = false; this.stars.frustumCulled = false; this.stars.renderOrder = 1;
    this.starMag = d.mag;
    this.scene.add(this.stars);
  }

  setConstellations(c: Record<string, Constellation>) {
    const pts: number[] = [];
    for (const k in c) for (const line of c[k].l) for (let i = 1; i < line.length; i++) {
      const a = radec2vec(line[i - 1][0], line[i - 1][1]), b = radec2vec(line[i][0], line[i][1]);
      // subdivide long segments so they follow the sphere
      const steps = Math.max(1, Math.ceil(Math.acos(clamp(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], -1, 1)) * R2D / 2));
      for (let s = 0; s < steps; s++) {
        const t0 = s / steps, t1 = (s + 1) / steps;
        const p0 = [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0, a[2] + (b[2] - a[2]) * t0];
        const p1 = [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1, a[2] + (b[2] - a[2]) * t1];
        pts.push(...p0, ...p1);
      }
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    this.lines = new THREE.LineSegments(geo, new THREE.ShaderMaterial({
      vertexShader: LINE_VERT, fragmentShader: LINE_FRAG, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
      uniforms: { uColor: { value: new THREE.Color(0.62, 0.66, 0.78) }, uAlpha: { value: 0.35 }, uGround: { value: 1 }, uCloud: { value: 0 }, uCloudTime: { value: 0 }, uWind: { value: new THREE.Vector2() } },
    }));
    this.lines.matrixAutoUpdate = false; this.lines.frustumCulled = false;
    this.scene.add(this.lines);
  }

  setDSO(list: DSO[]) {
    if (this.dso || !list.length) return;
    this.dso = buildDSOMesh(list);
    const u = this.dso.material.uniforms, a = this.atmos.material.uniforms;
    // share the sky's uniforms so each object is seen against exactly the sky behind it
    for (const k of ['uSunDir', 'uMoonDir', 'uMoonPhase', 'uMoonUp', 'uK', 'uNatNL', 'uArtNL', 'uTwNL', 'uSunAlt', 'uAdapt', 'uDome', 'uDomeNL', 'uCloud', 'uCloudTime', 'uWind']) u[k] = a[k];
    this.scene.add(this.dso);
  }

  /** Light domes: towns and cities around the site glow above the horizon in their direction. */
  setLightDomes(g: LPGrid | null, s: Site) {
    const key = g ? `${s.lat.toFixed(3)},${s.lon.toFixed(3)}` : '';
    if (key === this.domeKey) return;
    this.domeKey = key;
    const u = this.atmos.material.uniforms;
    if (!g) { u.uDomeNL.value = 0; return; }
    const NA = 128, NH = 32, ND = 36;
    const nat = 10 ** (-0.4 * 22.0);
    const Rkm = 6371, lat0 = s.lat * D2R, lon0 = s.lon * D2R;
    const dist: number[] = []; for (let k = 0; k < ND; k++) dist.push(4 * Math.pow(300 / 4, k / (ND - 1)));
    const D = new Float32Array(NA * NH);
    for (let i = 0; i < NA; i++) {
      const az = (i / NA) * 2 * Math.PI;
      for (let k = 0; k < ND; k++) {
        const d = dist[k], dl = d / Rkm;
        const la = Math.asin(Math.sin(lat0) * Math.cos(dl) + Math.cos(lat0) * Math.sin(dl) * Math.cos(az));
        const lo = lon0 + Math.atan2(Math.sin(az) * Math.sin(dl) * Math.cos(lat0), Math.cos(dl) - Math.sin(lat0) * Math.sin(la));
        const art = Math.max(0, 10 ** (-0.4 * sqmAt(g, la * R2D, lo * R2D, 0)) - nat) / nat;
        if (art < 0.02) continue;
        // a town's glow rises to an angle set by the height of the scattering air above it over its distance
        const th0 = Math.atan(7 / d) * R2D + 1.2;
        const w = art * Math.pow(d / 10, -0.9) * (d / ND);
        for (let j = 0; j < NH; j++) { const alt = (j / (NH - 1)) * 40; D[j * NA + i] += w * Math.exp(-alt / th0); }
      }
    }
    // scale against the site's own zenith light pollution so the domes sit on the same physical footing
    let mean0 = 0; for (let i = 0; i < NA; i++) mean0 += D[i]; mean0 /= NA;
    const artSite = Math.max(0, 10 ** (-0.4 * sqmAt(g, s.lat, s.lon, 0)) - nat) / nat;
    const natNL = magToNL(NATURAL_SKY);
    const scale = mean0 > 0 ? (Math.max(artSite, 0.02) * natNL * 5) / mean0 : 0;
    let max = 0; for (const v of D) max = Math.max(max, v);
    const px = this.domeTex.image.data as Uint8Array;
    for (let i = 0; i < NA * NH; i++) { const v = max > 0 ? Math.round(Math.sqrt(D[i] / max) * 255) : 0; px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = v; px[i * 4 + 3] = 255; }
    this.domeTex.needsUpdate = true;
    u.uDomeNL.value = max * scale;
  }

  resize(w: number, h: number, dpr: number) {
    this.size = { w, h }; this.dpr = dpr;
    this.renderer.setPixelRatio(dpr); this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  /** set the observer, time and conditions for this frame */
  update(snap: Snapshot, site: Site, cloudCover: number, windKmh: number) {
    this.snap = snap;
    const Wm = mulMM(P, snap.M);
    this.Wm = Wm;
    this.W.set(Wm[0], Wm[1], Wm[2], 0, Wm[3], Wm[4], Wm[5], 0, Wm[6], Wm[7], Wm[8], 0, 0, 0, 0, 1);
    if (this.stars) this.stars.matrix.copy(this.W), (this.stars.matrixWorldNeedsUpdate = true);
    if (this.lines) this.lines.matrix.copy(this.W), (this.lines.matrixWorldNeedsUpdate = true);
    if (this.dso) this.dso.matrix.copy(this.W), (this.dso.matrixWorldNeedsUpdate = true);
    const wToEq = transpose(Wm);
    const toGal = mulMM(EQ2GAL, wToEq);
    const u = this.atmos.material.uniforms;
    (u.uWorldToGal.value as THREE.Matrix3).set(toGal[0], toGal[1], toGal[2], toGal[3], toGal[4], toGal[5], toGal[6], toGal[7], toGal[8]);
    const sunW = this.eqToWorld(snap.sun.vec), moonW = this.eqToWorld(snap.moon.vec);
    u.uSunDir.value.copy(sunW); u.uMoonDir.value.copy(moonW);
    u.uSunAlt.value = snap.sun.alt; u.uMoonUp.value = snap.moon.alt > -0.5 ? 1 : 0; u.uMoonPhase.value = snap.moon.phaseAngle;
    u.uK.value = snap.ctx.k;
    const nat = magToNL(NATURAL_SKY);
    const tot = magToNL(snap.ctx.sqmSite);
    u.uNatNL.value = nat; u.uArtNL.value = Math.max(0, tot - nat);
    const tw = twilightMag(snap.sun.alt);
    u.uTwNL.value = tw > 90 ? 0 : magToNL(tw);
    // partial dark adaptation to the zenith brightness
    const zen = magToNL(snap.zenith);
    // by day the eye adapts fully to the sky, so the blue never burns out to white
    const dayNL = tw > 90 ? 0 : magToNL(tw);
    u.uAdapt.value = Math.max(12500 * Math.pow(Math.max(zen, 40) / 60, 0.62), dayNL * 1.35);
    u.uMWnl.value = 3000;
    u.uCloud.value = this.showClouds ? cloudCover : 0;
    const w = Math.max(2, windKmh) * 0.00035;
    u.uWind.value.set(w * 0.8, w * 0.35);
    u.uGround.value = this.showGround ? 1 : 0;
    u.uAtmos.value = this.showAtmos ? 1 : 0;
    u.uMWon.value = this.showMW ? 1 : 0;
    u.uClouds.value = this.showClouds ? 1 : 0;
    void site;

    // naked-eye limit from the zenith sky, extended as you zoom in (like using optics)
    const nelmZ = snap.nelm;
    this.limitMag = nelmZ;

    // moon & planet discs
    this.placeDisc(this.moon, snap.moon.vec, snap.moon.diamArcsec, snap.sun.vec, 'Moon', snap);
    const pp = this.planetPts.geometry.getAttribute('position') as THREE.BufferAttribute;
    const pm = this.planetPts.geometry.getAttribute('aMag') as THREE.BufferAttribute;
    const pc = this.planetPts.geometry.getAttribute('aColor') as THREE.BufferAttribute;
    const colors: Record<string, V3> = { Mercury: [1, 0.92, 0.84], Venus: [1, 0.97, 0.88], Mars: [1, 0.62, 0.42], Jupiter: [1, 0.93, 0.82], Saturn: [1, 0.9, 0.7], Uranus: [0.78, 0.95, 1], Neptune: [0.7, 0.8, 1] };
    snap.planets.forEach((p, i) => {
      const wv = this.eqToWorld(p.vec);
      pp.setXYZ(i, wv.x, wv.y, wv.z); pm.setX(i, this.showPlanets ? p.mag : 99);
      const c = colors[p.id]; pc.setXYZ(i, c[0], c[1], c[2]);
      this.placeDisc(this.planetDisc.get(p.id)!, p.vec, p.diamArcsec, snap.sun.vec, p.id, snap);
    });
    // Jupiter's four big moons, visible in binoculars and every telescope
    this.jupMoons = [];
    const jup = snap.planets.find((p) => p.id === 'Jupiter');
    let slot = 7;
    if (jup) {
      const jm = A.JupiterMoons(new Date(snap.t));
      const J: V3 = [jup.vec[0] * jup.distAU, jup.vec[1] * jup.distAU, jup.vec[2] * jup.distAU];
      const rJ = 69911 / 149597870.7;
      for (const [id, sv, m0] of [['Io', jm.io, 5.0], ['Europa', jm.europa, 5.3], ['Ganymede', jm.ganymede, 4.6], ['Callisto', jm.callisto, 5.7]] as [string, A.StateVector, number][]) {
        const P: V3 = [J[0] + sv.x, J[1] + sv.y, J[2] + sv.z];
        const dd = Math.hypot(P[0], P[1], P[2]);
        const v: V3 = [P[0] / dd, P[1] / dd, P[2] / dd];
        // hidden behind the globe?
        const along = sv.x * jup.vec[0] + sv.y * jup.vec[1] + sv.z * jup.vec[2];
        const perp = Math.sqrt(Math.max(0, sv.x * sv.x + sv.y * sv.y + sv.z * sv.z - along * along));
        const hidden = along > 0 && perp < rJ;
        this.jupMoons.push({ id, vec: v });
        const wv = this.eqToWorld(v);
        pp.setXYZ(slot, wv.x, wv.y, wv.z); pm.setX(slot, this.showPlanets && !hidden ? m0 + 5 * Math.log10(jup.distAU / 4.2) : 99); pc.setXYZ(slot, 1, 0.95, 0.88);
        slot++;
      }
    }
    for (; slot < 12; slot++) pm.setX(slot, 99);
    pp.needsUpdate = pm.needsUpdate = pc.needsUpdate = true;
  }

  private placeDisc(m: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>, eq: V3, diamArcsec: number, sunEq: V3, id: string, snap: Snapshot) {
    const w = this.eqToApp(eq);
    const r = 0.5;
    const angR = diamArcsec / 3600 * D2R;
    const pxPerRad = this.size.h / (this.view.fov * D2R);
    const px = angR * pxPerRad;
    const isMoon = id === 'Moon';
    m.visible = (isMoon || this.showPlanets) && (isMoon ? px > 1.2 : px > 3) && w.y > -0.02;
    if (!m.visible) return;
    m.position.copy(w).multiplyScalar(r);
    const s = 2 * Math.tan(angR / 2) * r * m.material.uniforms.uQuad.value;
    m.scale.setScalar(s);
    m.quaternion.copy(this.camera.quaternion);
    const u = m.material.uniforms;
    const view = this.camera.matrixWorldInverse;
    // direction to the Sun as seen from the body: Sun position minus body position (AU)
    const body = [snap.moon, ...snap.planets].find((b) => b.id === id);
    const sd = snap.sun.distAU, bd = body ? body.distAU : 0;
    const sunFromBody: V3 = [sunEq[0] * sd - eq[0] * bd, sunEq[1] * sd - eq[1] * bd, sunEq[2] * sd - eq[2] * bd];
    const sunW = this.eqToWorld(sunFromBody).normalize();
    u.uSunV.value.copy(sunW).transformDirection(view);
    // body north pole (J2000) → view
    let north: V3 = [0, 0, 1];
    try { const ax = A.RotationAxis(id as A.Body, new Date(snap.t)); north = [ax.north.x, ax.north.y, ax.north.z]; } catch { /* default */ }
    u.uNorthV.value.copy(this.eqToWorld(north)).transformDirection(view);
    u.uToCamV.value.copy(w).negate().transformDirection(view).normalize();
    u.uOcc.value = clamp((-snap.sun.alt - 2) / 6, 0, 1);
    u.uEarthshine.value = isMoon ? 0.012 * (1 - snap.moon.phase) : 0;
    u.uGain.value = isMoon ? 3.2 : 2.6;
    u.uAlpha.value = clamp((px - (isMoon ? 1.2 : 3)) / 3, 0, 1) * clamp((w.y + 0.02) / 0.03, 0, 1);
  }

  /** limiting magnitude for the current zoom */
  zoomLimit() { return Math.min(11.5, this.limitMag + 2.4 * Math.log10(Math.max(1, 60 / this.view.fov))); }

  render() {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastFrame) / 1000); this.lastFrame = now;
    // smooth slews
    if (this.target) {
      const k = 1 - Math.exp(-dt * 4.2);
      let dAz = ((this.target.az - this.view.az + 540) % 360) - 180;
      this.view.az = wrap360(this.view.az + dAz * k);
      this.view.alt += (this.target.alt - this.view.alt) * k;
      this.view.fov = Math.exp(Math.log(this.view.fov) + (Math.log(this.target.fov) - Math.log(this.view.fov)) * k);
      if (Math.abs(dAz) < 0.01 && Math.abs(this.target.alt - this.view.alt) < 0.01 && Math.abs(this.target.fov / this.view.fov - 1) < 0.002) this.target = null;
    }
    this.view.alt = clamp(this.view.alt, -20, 89.9);
    this.view.fov = clamp(this.view.fov, 0.15, 120);
    const cam = this.camera;
    cam.fov = this.view.fov; cam.updateProjectionMatrix();
    const d = this.dirAltAz(this.view.alt, this.view.az);
    cam.position.set(0, 0, 0); cam.up.set(0, 1, 0); cam.lookAt(d[0], d[1], d[2]);
    cam.updateMatrixWorld();

    const t = this.clock.getElapsedTime();
    const lim = this.zoomLimit();
    const sm = this.stars?.material.uniforms;
    const au = this.atmos.material.uniforms;
    au.uCloudTime.value = t;
    const sizeBoost = clamp(Math.pow(60 / this.view.fov, 0.12), 0.85, 1.6);
    for (const u of [sm, this.planetPts.material.uniforms]) {
      if (!u) continue;
      u.uLimit.value = lim; u.uK.value = au.uK.value; u.uTime.value = t; u.uCloud.value = au.uCloud.value; u.uCloudTime.value = t; u.uWind.value.copy(au.uWind.value);
      u.uBase.value = 1.05 * this.dpr * sizeBoost; u.uMaxSize.value = 14 * this.dpr; u.uGround.value = au.uGround.value; u.uClouds.value = au.uClouds.value;
      u.uTwinkle.value = this.view.fov > 20 ? 0.35 : 0.12;
    }
    this.planetPts.material.uniforms.uBright.value = 1.15;
    if (this.dso) {
      const du = this.dso.material.uniforms;
      this.dso.visible = this.showDSO;
      du.uPxPerDeg.value = this.pxPerDeg(); du.uGround.value = au.uGround.value; du.uClouds.value = au.uClouds.value;
      // a touch more contrast as the field narrows, as through binoculars or a telescope
      du.uGain.value = 1.6 * (1 + 0.5 * clamp(Math.log10(60 / this.view.fov), 0, 2.5));
    }
    if (this.stars && this.starMag) {
      // stars are sorted by magnitude: draw only what can show
      const mags = this.starMag; let lo = 0, hi = mags.length;
      const cut = lim + 0.6;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (mags[mid] < cut) lo = mid + 1; else hi = mid; }
      this.stars.geometry.setDrawRange(0, lo);
    }
    if (this.lines) {
      this.lines.visible = this.showConst;
      const day = clamp((au.uSunAlt.value + 8) / 10, 0, 1);
      this.lines.material.uniforms.uAlpha.value = 0.2 * (1 - day);
    }
    this.grid.visible = this.showGrid;
    for (const m of [this.moon, ...this.planetDisc.values()]) if (m.visible) m.quaternion.copy(cam.quaternion);
    this.renderer.render(this.scene, cam);
  }

  /** project an equatorial direction to CSS pixels; null if behind */
  project(eq: V3): { x: number; y: number; z: number } | null {
    const a = this.eqToApp(eq);
    const w = a.clone().project(this.camera);
    if (w.z > 1 || w.z < -1) return null;
    const v = a.applyMatrix4(this.camera.matrixWorldInverse);
    if (v.z > 0) return null;
    return { x: (w.x + 1) / 2 * this.size.w, y: (1 - w.y) / 2 * this.size.h, z: w.z };
  }
  projectWorld(v: V3) {
    const p = new THREE.Vector3(v[0], v[1], v[2]);
    const vv = p.clone().applyMatrix4(this.camera.matrixWorldInverse);
    if (vv.z > 0) return null;
    const w = p.project(this.camera);
    return { x: (w.x + 1) / 2 * this.size.w, y: (1 - w.y) / 2 * this.size.h };
  }
  /** screen point → world direction */
  unproject(x: number, y: number) {
    const v = new THREE.Vector3((x / this.size.w) * 2 - 1, -(y / this.size.h) * 2 + 1, 0.5).unproject(this.camera);
    return v.normalize();
  }
  pxPerDeg() { return this.size.h / this.view.fov; }
  aimAt(eq: V3, fov?: number) {
    const w = this.eqToWorld(eq);
    const h = this.altAzOfWorld(w);
    this.target = { az: h.az, alt: Math.max(h.alt, -5), fov: fov ?? this.view.fov };
  }
  dispose() { this.renderer.dispose(); }
}

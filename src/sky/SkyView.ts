// The planetarium: the real sky over the chosen site at the chosen time, rendered with physical sky brightness.
import * as THREE from 'three';
import { ATMOS_FRAG, ATMOS_VERT, DISC_FRAG, DISC_VERT, LINE_FRAG, LINE_VERT, STAR_FRAG, STAR_VERT } from './shaders';
import { EQ2GAL, M3, R2D, D2R, bvToRgb, clamp, mulMM, transpose, wrap360, radec2vec, V3 } from '../astro/math';
import type { StarData, Constellation } from '../data/catalog';
import { magToNL, twilightMag, NATURAL_SKY } from '../astro/skyquality';
import { A, Site } from '../astro/ephem';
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
  snap: Snapshot | null = null;
  limitMag = 6;
  showGrid = false; showConst = true; showMW = true; showGround = true; showClouds = true; showAtmos = true; showPlanets = true;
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
      },
    });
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
    this.grid = new THREE.LineSegments(gg, new THREE.LineBasicMaterial({ color: new THREE.Color(0.35, 0.33, 0.6), transparent: true, opacity: 0.35, depthTest: false }));
    this.grid.visible = false; this.grid.frustumCulled = false;
    this.scene.add(this.grid);

    // planets as points (bright, coloured), discs appear when resolvable
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(8 * 3), 3));
    pg.setAttribute('aMag', new THREE.Float32BufferAttribute(new Float32Array(8), 1));
    pg.setAttribute('aColor', new THREE.Float32BufferAttribute(new Float32Array(8 * 3), 3));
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
  }

  private starMaterial() {
    return new THREE.ShaderMaterial({
      vertexShader: STAR_VERT, fragmentShader: STAR_FRAG, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
      uniforms: { uLimit: { value: 6 }, uBase: { value: 1.3 }, uK: { value: 0.2 }, uTime: { value: 0 }, uTwinkle: { value: 0.35 }, uMaxSize: { value: 16 }, uGround: { value: 1 }, uClouds: { value: 1 }, uCloud: { value: 0 }, uCloudTime: { value: 0 }, uWind: { value: new THREE.Vector2() }, uBright: { value: 1 } },
    });
  }

  private makeDisc(url: string) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      vertexShader: DISC_VERT, fragmentShader: DISC_FRAG, transparent: true, depthTest: false, depthWrite: false,
      uniforms: { uTex: { value: tex(url) }, uSunV: { value: new THREE.Vector3() }, uNorthV: { value: new THREE.Vector3(0, 1, 0) }, uToCamV: { value: new THREE.Vector3(0, 0, 1) }, uGain: { value: 2.2 }, uEarthshine: { value: 0 }, uAlpha: { value: 1 }, uTint: { value: new THREE.Vector3(1, 1, 1) }, uCloud: { value: 0 }, uCloudTime: { value: 0 }, uWind: { value: new THREE.Vector2() } },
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
      uniforms: { uColor: { value: new THREE.Color(0.55, 0.52, 0.95) }, uAlpha: { value: 0.35 }, uGround: { value: 1 }, uCloud: { value: 0 }, uCloudTime: { value: 0 }, uWind: { value: new THREE.Vector2() } },
    }));
    this.lines.matrixAutoUpdate = false; this.lines.frustumCulled = false;
    this.scene.add(this.lines);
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
    u.uAdapt.value = 9000 * Math.pow(Math.max(zen, 40) / 60, 0.62);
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
    pm.setX(7, 99);
    pp.needsUpdate = pm.needsUpdate = pc.needsUpdate = true;
  }

  private placeDisc(m: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>, eq: V3, diamArcsec: number, sunEq: V3, id: string, snap: Snapshot) {
    const w = this.eqToWorld(eq);
    const r = 0.5;
    const angR = diamArcsec / 3600 * D2R;
    const pxPerRad = this.size.h / (this.camera.fov * D2R);
    const px = angR * pxPerRad;
    const isMoon = id === 'Moon';
    m.visible = (isMoon || this.showPlanets) && (isMoon ? px > 1.2 : px > 3) && w.y > -0.02;
    if (!m.visible) return;
    m.position.copy(w).multiplyScalar(r);
    const s = 2 * Math.tan(angR / 2) * r * (isMoon ? 1 : 1);
    m.scale.setScalar(s);
    m.quaternion.copy(this.camera.quaternion);
    const u = m.material.uniforms;
    const view = this.camera.matrixWorldInverse;
    const sunW = this.eqToWorld(sunEq).sub(w.clone().multiplyScalar(isMoon ? 0.0026 : 0)).normalize();
    u.uSunV.value.copy(sunW).transformDirection(view);
    // body north pole (J2000) → view
    let north: V3 = [0, 0, 1];
    try { const ax = A.RotationAxis(id as A.Body, new Date(snap.t)); north = [ax.north.x, ax.north.y, ax.north.z]; } catch { /* default */ }
    u.uNorthV.value.copy(this.eqToWorld(north)).transformDirection(view);
    u.uToCamV.value.copy(w).negate().transformDirection(view).normalize();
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
      this.lines.material.uniforms.uAlpha.value = 0.32 * (1 - day * 0.8);
    }
    this.grid.visible = this.showGrid;
    for (const m of [this.moon, ...this.planetDisc.values()]) if (m.visible) m.quaternion.copy(cam.quaternion);
    this.renderer.render(this.scene, cam);
  }

  /** project an equatorial direction to CSS pixels; null if behind */
  project(eq: V3): { x: number; y: number; z: number } | null {
    const w = this.eqToWorld(eq).project(this.camera);
    if (w.z > 1 || w.z < -1) return null;
    const v = this.eqToWorld(eq).applyMatrix4(this.camera.matrixWorldInverse);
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

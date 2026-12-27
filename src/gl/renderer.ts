// The real sky over the site, drawn in physical brightness. A twin of the Android app's SkyRenderer.kt, with its shaders.
import { HOR2WORLD, SkyCamera, altAzToWorld, refracted } from '../core/camera';
import { brighterThan, type Catalog } from '../core/catalog';
import { KM_PER_AU, jupiterMoons, type BodyState } from '../core/ephemeris';
import { D2R, EQ2GAL, R2D, V3, add, angSep, bvToRgb, clamp, dot, length, mul, mulMM, mulMV, normalize, transpose, type M3 } from '../core/math';
import type { OpenSky, SkyLight } from '../core/opensky';
import { zoomLimit, type Snapshot } from '../core/session';
import { NATURAL_SKY, magToNL, moonThrough, twilightMag, type Domes } from '../core/skyquality';
import { GLOW_LAYOUT, glowVertices, glows } from './deepsky';
import type { SkyPhoto } from './photos';
import { Program } from './program';

export interface Layers {
  constellations: boolean; labels: boolean; deepSky: boolean; planets: boolean; milkyWay: boolean; clouds: boolean; ground: boolean; grid: boolean; frame: boolean; light: SkyLight;
}
type GL = WebGL2RenderingContext;

/** Straight pieces of line, each as two triangles that the shader widens on screen */
class Pieces {
  private data: number[] = [];
  /** the last two say how far each end is from a star, in degrees */
  add(a: V3, b: V3, gapA = 90, gapB = 90) {
    const corner = (p: V3, o: V3, side: number, gap: number) => this.data.push(...p, ...o, side, gap);
    corner(a, b, 1, gapA); corner(a, b, -1, gapA); corner(b, a, -2, gapB); corner(b, a, -2, gapB); corner(a, b, -1, gapA); corner(b, a, 2, gapB);
  }
  done() { return new Float32Array(this.data); }
}

const MOON_NAMES = ['Io', 'Europa', 'Ganymede', 'Callisto'], MOON_MAGS = [5, 5.3, 4.6, 5.7];
export interface Disc { body: BodyState; dir: V3; sunDir: V3; north: V3 }
/** The sky at one instant */
export class SkyScene {
  readonly domes: Domes | null;
  readonly world: M3;
  /** where each body appears, with its own light and tilt, in world directions */ readonly discs: Disc[];
  /** Io, Europa, Ganymede and Callisto, when not behind Jupiter */ readonly moonlets: { name: string; vec: V3; mag: number }[];
  constructor(readonly snap: Snapshot, townLight: Domes | null, readonly light: SkyLight) {
    this.domes = light === 'real' ? townLight : null;
    const world = (this.world = mulMM(HOR2WORLD, snap.frame.toHor)), sun = mul(snap.sun.vec, snap.sun.distAU);
    this.discs = [snap.moon, ...snap.planets].map((b) => ({ body: b, dir: refracted(mulMV(world, b.vec)), sunDir: normalize(mulMV(world, add(sun, b.vec, -b.distAU))), north: mulMV(world, b.north) }));
    const j = snap.planets.find((p) => p.body === 'Jupiter')!;
    this.moonlets = jupiterMoons(snap.t).flatMap((m, i) => {
      const along = dot(m, j.vec);
      if (along > 0 && length(add(m, j.vec, -along)) < 69911 / KM_PER_AU) return [];
      return [{ name: MOON_NAMES[i], vec: normalize(add(mul(j.vec, j.distAU), m)), mag: MOON_MAGS[i] + 5 * Math.log10(j.distAU / 4.2) }];
    });
  }
}
/** What to draw this frame */
export interface SkyFrame { scene: SkyScene; camera: SkyCamera; layers: Layers; red: boolean; photos: SkyPhoto[]; open: OpenSky }

/** Interleaved floats with named attributes */
class Mesh {
  readonly count: number;
  private vao: WebGLVertexArrayObject; private vbo: WebGLBuffer;
  constructor(private gl: GL, p: Program, data: Float32Array, layout: [string, number][], dynamic = false) {
    const stride = layout.reduce((a, l) => a + l[1], 0);
    this.count = data.length / stride; this.vao = gl.createVertexArray()!; this.vbo = gl.createBuffer()!;
    gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data, dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    let o = 0;
    for (const [name, n] of layout) {
      const a = p.attribute(name);
      if (a >= 0) { gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, n, gl.FLOAT, false, stride * 4, o * 4); }
      o += n;
    }
    gl.bindVertexArray(null);
  }
  update(data: Float32Array) { const gl = this.gl; gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo); gl.bufferSubData(gl.ARRAY_BUFFER, 0, data); }
  draw(mode: number, n = this.count, first = 0) { if (n > 0) { const gl = this.gl; gl.bindVertexArray(this.vao); gl.drawArrays(mode, first, n); gl.bindVertexArray(null); } }
}

const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const TINTS = [[1, 0.92, 0.84], [1, 0.97, 0.88], [1, 0.62, 0.42], [1, 0.93, 0.82], [1, 0.9, 0.7], [0.78, 0.95, 1], [0.7, 0.8, 1]];
const STAR_LAYOUT: [string, number][] = [['position', 3], ['aMag', 1], ['aColor', 3]], LINE_LAYOUT: [string, number][] = [['position', 3], ['aOther', 3], ['aSide', 1], ['aEnd', 1]];

export class SkyRenderer {
  private gl: GL;
  private p!: Record<'atmos' | 'star' | 'line' | 'disc' | 'dso' | 'photo' | 'mask', Program>;
  private stars!: Mesh; private lines!: Mesh; private grid!: Mesh; private dsos!: Mesh; private planetMesh!: Mesh;
  private textures = new Map<string, WebGLTexture | null>();
  private photoTextures = new Map<SkyPhoto, WebGLTexture>();
  private view: WebGLTexture | null = null; private viewOf: OpenSky | null = null;
  private empty!: WebGLTexture;
  /** how far the clouds have moved */ private drift = 0;
  private last = 0;
  private dome: WebGLTexture | null = null; private domeOf: Domes | null = null;
  private lost = false;
  /** a picture has arrived since the last frame, or the graphics came back */ stale = true;

  constructor(private canvas: HTMLCanvasElement, private catalog: Catalog) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL 2 is not available');
    this.gl = gl; this.setUp();
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.setUp(); this.stale = true; });
  }
  private setUp() {
    const gl = this.gl;
    this.textures.clear(); this.photoTextures.clear(); this.domeOf = null; this.dome = null; this.viewOf = null; this.view = null;
    const one = (v: string, f = v) => new Program(gl, v, f);
    this.p = { atmos: one('atmos'), star: one('star'), line: one('line'), disc: one('disc'), dso: one('dso'), photo: one('photo'), mask: one('mask') };
    const s = this.catalog.stars, sd = new Float32Array(s.count * 7);
    for (let i = 0; i < s.count; i++) { for (let k = 0; k < 3; k++) sd[i * 7 + k] = s.dir[i * 3 + k]; sd[i * 7 + 3] = s.mag[i]; sd.set(bvToRgb(s.ci[i]), i * 7 + 4); }
    this.stars = new Mesh(gl, this.p.star, sd, STAR_LAYOUT);
    this.planetMesh = new Mesh(gl, this.p.star, new Float32Array(11 * 7), STAR_LAYOUT, true);
    this.lines = new Mesh(gl, this.p.line, this.constellationLines(), LINE_LAYOUT);
    this.grid = new Mesh(gl, this.p.line, gridLines(), LINE_LAYOUT);
    this.dsos = new Mesh(gl, this.p.dso, glowVertices(this.catalog.dsos.filter(glows)), GLOW_LAYOUT);
    this.empty = this.data(gl.RGBA8, 1, 1, gl.RGBA, new Uint8Array(4), gl.LINEAR);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
  }
  private constellationLines() {
    const out = new Pieces();
    for (const c of this.catalog.constellations.values()) for (const l of c.lines) for (let i = 1; i < l.length; i++) {
      // short pieces, so long lines follow the sphere
      const long = angSep(l[i - 1], l[i]), n = Math.max(1, Math.ceil(long / 2)), d = add(l[i], l[i - 1], -1);
      for (let k = 0; k < n; k++) { const a = k / n, b = (k + 1) / n; out.add(add(l[i - 1], d, a), add(l[i - 1], d, b), Math.min(a, 1 - a) * long, Math.min(b, 1 - b) * long); }
    }
    return out.done();
  }

  private bind(min: number) {
    const gl = this.gl, t = gl.TEXTURE_2D;
    gl.texParameteri(t, gl.TEXTURE_MIN_FILTER, min); gl.texParameteri(t, gl.TEXTURE_MAG_FILTER, min === gl.NEAREST ? gl.NEAREST : gl.LINEAR);
    gl.texParameteri(t, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(t, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }
  private data(format: number, w: number, h: number, layout: number, pixels: Uint8Array, filter: number, t = this.gl.createTexture()!) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, format, w, h, 0, layout, gl.UNSIGNED_BYTE, pixels); this.bind(filter);
    return t;
  }
  private image(source: TexImageSource, mips: boolean) {
    const gl = this.gl, t = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
    if (mips) gl.generateMipmap(gl.TEXTURE_2D);
    this.bind(mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    return t;
  }
  /** Fetched on first use, so a planet costs nothing until you zoom in on it; null until it is here */
  private texture(name: string, half = false, mips = true): WebGLTexture | null {
    const have = this.textures.get(name);
    if (have !== undefined) return have;
    this.textures.set(name, null);
    const gl = this.gl, img = new Image(); img.src = `/tex/${name}`;
    img.decode().then(() => {
      if (this.lost) { this.textures.delete(name); return; }
      const k = half || gl.getParameter(gl.MAX_TEXTURE_SIZE) < 4096 ? 0.5 : 1; let source: TexImageSource = img;
      if (k < 1) { const c = document.createElement('canvas'); c.width = Math.max(1, img.naturalWidth * k); c.height = Math.max(1, img.naturalHeight * k); c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height); source = c; }
      this.textures.set(name, this.image(source, mips)); this.stale = true;
    }).catch(() => { setTimeout(() => this.textures.delete(name), 15000); });
    return null;
  }
  private photoTexture(p: SkyPhoto) {
    let t = this.photoTextures.get(p);
    if (!t) this.photoTextures.set(p, (t = this.image(p.image, true)));
    return t;
  }
  /** The skyline as a strip of texels, one per degree of azimuth: the lowest and highest visible altitude */
  private viewTexture(o: OpenSky) {
    if (this.viewOf === o && this.view) return this.view;
    const b = new Uint8Array(720), byte = (v: number) => Math.round((clamp(v, 0, 90) / 90) * 255);
    for (let i = 0; i < 360; i++) { b[i * 2] = byte(o.lows[i]); b[i * 2 + 1] = byte(o.highs[i]); }
    this.view = this.data(this.gl.RG8, 360, 1, this.gl.RG, b, this.gl.NEAREST, this.view ?? undefined); this.viewOf = o;
    return this.view;
  }

  draw(f: SkyFrame) {
    const gl = this.gl;
    if (this.lost || gl.isContextLost()) return;
    this.stale = false;
    const { scene: s, camera: cam, layers: on } = f, snap = s.snap, width = this.canvas.width, height = this.canvas.height, p = this.p;
    gl.viewport(0, 0, width, height);
    // clouds drift and stars twinkle on a clock that stays small enough for float precision
    const time = (performance.now() % 3600000) / 1000;
    if (s.domes && this.domeOf !== s.domes) { this.domeOf = s.domes; this.dome = this.data(gl.R8, s.domes.width, s.domes.height, gl.RED, s.domes.pixels, gl.LINEAR, this.dome ?? undefined); }
    const vp = cam.viewProjection(), perfect = s.light === 'perfect', px = height / cam.height /* device pixels per CSS pixel */, pxPerDeg = cam.pxPerDeg * px;
    for (const [k, t] of this.photoTextures) if (!f.photos.includes(k)) { gl.deleteTexture(t); this.photoTextures.delete(k); }
    // zooming in is looking through the gear, so passing cloud no longer hides the target
    const near = clamp((cam.fov - 12) / 25, 0, 1), cloud = on.clouds ? snap.ctx.cloud * near : 0;
    // adds up as time passes, so moving to an hour with another wind doesn't make the clouds leap
    this.drift += Math.max(2, snap.hour?.wind ?? 8) * 0.00035 * clamp(time - this.last, 0, 1); this.last = time;

    const air = (q: Program) => {
      q.set('uK', snap.ctx.k); q.set('uCloud', cloud); q.set('uCloudTime', 1); q.set2('uWind', this.drift * 0.8, this.drift * 0.35);
      q.set('uGround', on.ground); q.set('uClouds', on.clouds); q.set('uRed', f.red);
    };
    const light = (q: Program) => {
      const nat = magToNL(NATURAL_SKY), tm = twilightMag(snap.sun.alt), tw = tm == null ? 0 : magToNL(tm);
      q.set3('uSunDir', mulMV(s.world, snap.sun.vec)); q.set3('uMoonDir', mulMV(s.world, snap.moon.vec));
      q.set('uMoonPhase', snap.moon.phaseAngle); q.set('uMoonThrough', perfect ? 0 : moonThrough(snap.moon.alt, snap.ctx.k)); q.set('uSunAlt', snap.sun.alt);
      q.set('uNatNL', nat); q.set('uArtNL', Math.max(0, magToNL(snap.sqm) - nat)); q.set('uTwNL', tw);
      // partial dark adaptation at night; by day the eye adapts fully, so the blue never burns out
      q.set('uAdapt', Math.max(12500 * (Math.max(magToNL(snap.ctx.zenith), 40) / 60) ** 0.8, tw * 1.35));
      q.set('uDomeNL', this.dome && s.domes ? s.domes.peakNL : 0);
      q.sampler('uDome', 1, this.dome ?? this.empty);
    };

    gl.disable(gl.BLEND);
    const at = p.atmos; at.use(); air(at); light(at);
    at.set3('uRight', cam.right); at.set3('uUp', cam.up); at.set3('uFwd', cam.fwd); at.set2('uTan', cam.tanX, cam.tanY);
    const way = on.milkyWay ? this.texture('milkyway_4k.webp', false, false) : null;
    at.matrix3('uWorldToGal', mulMM(EQ2GAL, transpose(s.world))); at.set('uMWnl', perfect ? 6500 : 4200); at.set('uMWon', !!way); at.set('uAtmos', true);
    at.sampler('uMW', 0, way ?? this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    if (on.deepSky) {
      const q = p.dso; q.use(); air(q); light(q);
      q.matrix3('uWorld', s.world); q.matrix4('uViewProj', vp); q.set('uPxPerDeg', pxPerDeg);
      const gain = 1.6 * (1 + 0.5 * clamp(Math.log10(60 / cam.fov), 0, 2.5));
      // where a photograph shows, the painted glow gives way to it
      const fades = new Map<number, number>();
      for (const h of f.photos) { const a = h.fade(cam, snap.sun.alt); if (a > 0) for (const i of h.covers) fades.set(i, Math.max(a, fades.get(i) ?? 0)); }
      q.set('uGain', gain);
      let from = 0;
      for (const i of [...fades.keys()].sort((a, b) => a - b)) { this.dsos.draw(gl.TRIANGLES, (i - from) * 6, from * 6); from = i + 1; }
      this.dsos.draw(gl.TRIANGLES, this.dsos.count - from * 6, from * 6);
      for (const [i, a] of fades) if (a < 1) { q.set('uGain', gain * (1 - a)); this.dsos.draw(gl.TRIANGLES, 6, i * 6); }

      const h = p.photo; h.use(); air(h); h.matrix3('uWorld', s.world); h.matrix4('uViewProj', vp);
      for (const x of f.photos) {
        const a = x.fade(cam, snap.sun.alt), c = x.target;
        if (a <= 0 || dot(refracted(mulMV(s.world, c.vec)), cam.fwd) < 0.1) continue;
        const tex = this.photoTexture(x);
        h.set3('uCenter', c.vec); h.set3('uEast', [-Math.sin(c.ra * D2R), Math.cos(c.ra * D2R), 0]); h.set('uSize', Math.tan((x.fov * D2R) / 2));
        h.set('uFade', a); h.set3('uFloor', x.floor); h.sampler('uTex', 0, tex);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }
    const l = p.line; l.use(); l.matrix4('uViewProj', vp); l.set('uGround', on.ground); l.set('uRed', f.red);
    l.set2('uViewport', width, height); l.set('uPx', px); l.set('uPxPerDeg', pxPerDeg);
    if (on.grid) { l.matrix3('uWorld', IDENTITY); l.set3('uColor', [0.4, 0.42, 0.5]); l.set('uAlpha', 0.16); this.grid.draw(gl.TRIANGLES); }
    if (on.constellations) { l.matrix3('uWorld', s.world); l.set3('uColor', [0.62, 0.68, 0.8]); l.set('uAlpha', 0.2 * (1 - clamp((snap.sun.alt + 8) / 10, 0, 1))); this.lines.draw(gl.TRIANGLES); }

    const limit = zoomLimit(snap.nelm, cam.fov), st = p.star; st.use(); air(st);
    st.matrix3('uWorld', s.world); st.matrix4('uViewProj', vp); st.set('uLimit', limit); st.set('uTime', time);
    st.set('uBase', 1.05 * px * clamp((60 / cam.fov) ** 0.12, 0.85, 1.6)); st.set('uMaxSize', 14 * px); st.set('uTwinkle', cam.fov > 20 ? 0.35 : 0.12); st.set('uBright', 1);
    this.stars.draw(gl.POINTS, brighterThan(this.catalog.stars, limit + 2.3));
    if (on.planets) { this.planetMesh.update(planetPoints(s)); st.set('uBright', 1.15); this.planetMesh.draw(gl.POINTS); }

    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    for (const d of s.discs) this.disc(f, d, vp, px, near);

    if (f.open.on) {
      const m = p.mask, v = this.viewTexture(f.open);
      m.use(); m.set3('uRight', cam.right); m.set3('uUp', cam.up); m.set3('uFwd', cam.fwd); m.set2('uTan', cam.tanX, cam.tanY);
      m.set('uGround', on.ground); m.set('uRed', f.red); m.set('uPx', px); m.sampler('uView', 0, v);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  }

  private disc(f: SkyFrame, d: Disc, vp: Float32Array, scale: number, near: number) {
    const gl = this.gl, b = d.body, cam = f.camera, moon = b.body === 'Moon', snap = f.scene.snap;
    if (!moon && !f.layers.planets) return;
    const radius = (b.diam / 7200) * D2R, px = radius * R2D * 2 * cam.pxPerDeg * scale, least = moon ? 1.2 : 3;
    if (px < least || d.dir[1] < -0.02 || dot(d.dir, cam.fwd) < 0) return;
    const ring = b.body === 'Saturn', quad = ring ? 2.45 : 1;
    const map = moon ? this.texture('moon_4k.webp', true) : this.texture(`${b.body.toLowerCase()}_lo.webp`), rings = ring ? this.texture('saturn_ring.png', true) : null;
    if (!map) return;
    const view = (v: V3): V3 => [dot(v, cam.right), dot(v, cam.up), -dot(v, cam.fwd)], q = this.p.disc;
    q.use(); q.matrix4('uViewProj', vp); q.set('uRed', f.red);
    q.set3('uCenter', d.dir); q.set3('uRight', cam.right); q.set3('uUp', cam.up); q.set('uSize', Math.tan(radius) * quad); q.set('uQuad', quad);
    q.set3('uSunV', view(d.sunDir)); q.set3('uNorthV', view(d.north)); q.set3('uToCamV', view(mul(d.dir, -1))); q.set3('uTint', [1, 1, 1]);
    q.set('uGain', moon ? 3.2 : 2.6); q.set('uEarthshine', moon ? 0.012 * (1 - b.phase) : 0);
    q.set('uOcc', clamp((-snap.sun.alt - 2) / 6, 0, 1)); q.set('uHasRing', !!rings); q.set2('uRingR', 74500 / 58232, 140220 / 58232);
    const veil = f.layers.clouds ? Math.max(0, snap.ctx.cloud - 0.5) * 2 * near : 0;
    q.set('uAlpha', clamp((px - least) / 3, 0, 1) * clamp((d.dir[1] + 0.02) / 0.03, 0, 1) * (1 - 0.85 * veil));
    q.sampler('uTex', 0, map); q.sampler('uRing', 1, rings ?? this.empty);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
function gridLines() {
  const out = new Pieces();
  for (let alt = 0; alt <= 80; alt += 10) for (let az = 0; az < 360; az += 2) out.add(altAzToWorld(alt, az), altAzToWorld(alt, az + 2));
  for (let az = 0; az < 360; az += 15) for (let alt = 0; alt <= 86; alt += 2) out.add(altAzToWorld(alt, az), altAzToWorld(alt + 2, az));
  return out.done();
}
function planetPoints(s: SkyScene) {
  const out = new Float32Array(11 * 7); for (let i = 0; i < 11; i++) out[i * 7 + 3] = 99;
  s.snap.planets.forEach((p, i) => out.set([...p.vec, p.mag, ...TINTS[i]], i * 7));
  s.moonlets.forEach((m, i) => out.set([...m.vec, m.mag, 1, 0.95, 0.88], (7 + i) * 7));
  return out;
}

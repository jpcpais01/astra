// Runs the live sky: draws it when something changes, and turns touches, the mouse and keys into movement.
import { refracted, worldToAltAz, type SkyCamera } from '../core/camera';
import type { Catalog, Target } from '../core/catalog';
import { mulMV } from '../core/math';
import { SkyPhotos, type SkyPhoto } from '../gl/photos';
import { SkyRenderer, SkyScene } from '../gl/renderer';
import * as m from './model';
import { SkyOverlay, type Box, type SkyState } from './overlay';
import { palette, red, typeReady } from './theme';

const MOST_PIXELS = 3.7e6;
export class SkyView {
  readonly renderer: SkyRenderer;
  private overlay = new SkyOverlay(); private photos: SkyPhotos;
  private w = 0; private h = 0; private quality = 1;
  private scene: SkyScene | null = null; private sceneOf: unknown[] = [];
  private camera: SkyCamera | null = null;
  private pictured: Target[] = []; private seen: SkyPhoto[] = [];
  private frame = 0; private last = 0; private n = 0; private moved = 0; private drawn: unknown[] = []; private slow = 0; private still = matchMedia('(prefers-reduced-motion: reduce)');
  /** areas of the view covered by controls */ taken: () => Box[] = () => [];
  /** told where the view points, when it changes */ onAim: (c: SkyCamera) => void = () => {};
  private stops: (() => void)[] = [];

  constructor(private gl: HTMLCanvasElement, private names: HTMLCanvasElement, private catalog: Catalog) {
    this.renderer = new SkyRenderer(gl, catalog); this.photos = new SkyPhotos(catalog);
    const o = new ResizeObserver(() => this.resize()); o.observe(names); this.resize();
    this.stops.push(() => o.disconnect(), typeReady.subscribe(() => { this.overlay.forget(); this.drawn = []; }), gestures(names, this));
  }
  dispose() { this.pause(); this.stops.forEach((f) => f()); }
  private resize() {
    const w = this.names.clientWidth, h = this.names.clientHeight; if (!w || !h) return;
    this.w = w; this.h = h; m.sky.resize(w / h); this.fit();
    const s = Math.min(devicePixelRatio || 1, 3); this.names.width = Math.round(w * s); this.names.height = Math.round(h * s);
    this.drawn = [];
    if (this.frame) this.paint(performance.now()); // no black flash between a new size and its first frame
  }
  private fit() {
    // more detail than this costs battery and shows nothing
    const d = Math.min(devicePixelRatio || 1, 2, Math.sqrt(MOST_PIXELS / (this.w * this.h))) * this.quality;
    this.gl.width = Math.max(1, Math.round(this.w * d)); this.gl.height = Math.max(1, Math.round(this.h * d));
  }
  play() { if (!this.frame) { this.last = 0; this.drawn = []; const f = (t: number) => { this.frame = requestAnimationFrame(f); this.paint(t); }; this.frame = requestAnimationFrame(f); } }
  pause() { cancelAnimationFrame(this.frame); this.frame = 0; }

  /** The sky follows the clock */
  private update() {
    const s = m.session.peek(), t = m.time.peek(), light = m.layers.peek().light, d = m.domes.peek(), of = [s, t, light, d];
    if (!s || (this.scene && of.every((x, i) => x === this.sceneOf[i]))) return;
    this.sceneOf = of; const n = (this.scene = new SkyScene(s.snapshot(t, light), d, light)), k = m.selected.peek(), o = k && s.find(k, n.snap);
    if (o) m.sky.track(worldToAltAz(refracted(mulMV(n.world, o.vec))));
  }
  private paint(t: number) {
    if (!this.w) return;
    const gap = this.last ? t - this.last : 16, dt = Math.min(Math.max(gap, 0) / 1000, 0.1); this.last = t;
    this.update(); const scene = this.scene; if (!scene) return;
    const moving = m.sky.moving; m.sky.step(dt); this.n++; if (moving) this.moved = t;
    const c = m.sky.camera(this.w, this.h), layers = m.layers.peek(), open = m.open.peek(), selected = m.selected.peek(), saved = m.saved.peek(), shaping = m.shaping.peek();
    if (!layers.deepSky) this.seen = []; else if (moving || this.n % 10 === 0) { const l = this.photos.choose(scene, c, selected, t - this.moved > 250); if (l.length !== this.seen.length || l.some((p, i) => p !== this.seen[i])) this.seen = l; }
    const state = [scene, layers, red.peek(), open, this.seen, selected, saved, m.gear.peek(), shaping, this.w, this.h], changed = moving || this.renderer.stale || state.some((x, i) => x !== this.drawn[i]);
    const arriving = this.seen.some((p) => p.arriving);
    // at rest only the twinkling and drifting clouds change, and 20 frames a second is plenty for those
    if (!changed && !arriving && (this.still.matches || this.n % 3)) return;
    this.renderer.draw({ scene, camera: c, layers, red: red.peek(), photos: this.seen, open });
    if (moving || scene !== this.drawn[0]) this.pace(gap);
    if (!changed && !arriving) return;
    this.drawn = state; this.camera = c; this.pictured = this.seen.filter((p) => p.fade(c, scene.snap.sun.alt) > 0.2).map((p) => p.target);
    this.write(); this.onAim(c);
  }
  /** On a slow machine a softer sky that moves smoothly beats a sharp one that stutters */
  private pace(gap: number) {
    this.slow = gap > 34 && gap < 400 ? this.slow + 1 : Math.max(0, this.slow - 1);
    if (this.slow > 14 && this.quality > 0.5) { this.slow = 0; this.quality *= 0.75; this.fit(); }
  }
  /** Draws the names again, after the controls over the sky have moved */
  write() {
    const s = this.state(), x = m.session.peek(); if (!s || !x) return;
    const c = this.names.getContext('2d')!, k = this.names.width / this.w, sel = m.selected.peek();
    c.setTransform(k, 0, 0, k, 0, 0); c.clearRect(0, 0, this.w, this.h);
    this.overlay.draw(c, s, { palette: palette.peek(), selected: (sel && x.find(sel, s.scene.snap)) || null, gear: m.gear.peek(), pictured: this.pictured, taken: this.taken() });
    if (m.shaping.peek()) { c.strokeStyle = c.fillStyle = palette.peek().sun; c.lineWidth = 1.8; c.beginPath(); c.arc(this.w / 2, this.h / 2, 13, 0, 7); c.stroke(); c.beginPath(); c.arc(this.w / 2, this.h / 2, 1.8, 0, 7); c.fill(); }
  }
  private state(): SkyState | null { return this.scene && this.camera ? { cat: this.catalog, scene: this.scene, cam: this.camera, layers: m.layers.peek(), open: m.open.peek(), saved: m.saved.peek() } : null; }

  // ---- what the hands do
  get height() { return this.h; }
  get width() { return this.w; }
  tap(x: number, y: number, reach: number) {
    const s = this.state(); if (!s || m.shaping.peek()) return;
    const key = this.overlay.pick(s, x, y, reach), figure = key?.startsWith('con:') ? this.catalog.constellations.get(key.slice(4)) : undefined;
    // a constellation's name brings it to the middle
    if (figure) m.sky.zoomTo(worldToAltAz(mulMV(s.scene.world, figure.vec)), Math.max(1, m.sky.fov / 50)); else m.selected.value = key;
  }
  /** the view was moved without a gesture that says so */ nudge() { this.drawn = []; this.moved = this.last; }
  double(x: number, y: number) { if (this.camera) m.sky.zoomTo(worldToAltAz(this.camera.unproject(x, y)), 2.5); }
  hover(x: number, y: number) { return !m.shaping.peek() && this.overlay.over(x, y); }
}

/** One finger or the mouse pans, two fingers pinch, the wheel zooms, a tap selects and a double tap zooms in */
function gestures(el: HTMLCanvasElement, v: SkyView): () => void {
  const sky = m.sky, fingers = new Map<number, { x: number; y: number }>(), stop = new AbortController(), on = { signal: stop.signal };
  let x = 0, y = 0, span = 0, travelled = 0, pinched = false, tapped = { t: -1e9, x: 0, y: 0 }, trail: { t: number; x: number; y: number }[] = [];
  const spot = (e: MouseEvent) => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const centre = () => {
    const l = [...fingers.values()], cx = l.reduce((a, p) => a + p.x, 0) / l.length, cy = l.reduce((a, p) => a + p.y, 0) / l.length;
    return { x: cx, y: cy, span: l.reduce((a, p) => a + Math.hypot(p.x - cx, p.y - cy), 0) / l.length };
  };
  const hold = () => { ({ x, y, span } = centre()); trail = []; };
  el.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    el.setPointerCapture(e.pointerId); fingers.set(e.pointerId, spot(e));
    if (fingers.size === 1) { sky.touch(true); travelled = 0; pinched = false; } else pinched = true;
    hold();
  }, on);
  el.addEventListener('pointermove', (e) => {
    if (!fingers.has(e.pointerId)) { if (e.pointerType === 'mouse') { const p = spot(e); el.style.cursor = v.hover(p.x, p.y) ? 'pointer' : ''; } return; }
    fingers.set(e.pointerId, spot(e)); const c = centre(), dx = c.x - x, dy = c.y - y; travelled += Math.hypot(dx, dy);
    trail.push({ t: e.timeStamp, x: c.x, y: c.y }); while (trail.length > 2 && e.timeStamp - trail[0].t > 100) trail.shift();
    if (travelled >= (e.pointerType === 'mouse' ? 4 : 9) || pinched) { el.style.cursor = 'grabbing'; sky.drag(dx, dy, v.height); if (fingers.size > 1 && span > 0 && c.span > 0) sky.zoom(c.span / span); }
    ({ x, y, span } = c);
  }, on);
  const end = (e: PointerEvent) => {
    if (!fingers.delete(e.pointerId)) return;
    if (fingers.size) { hold(); return; }
    sky.touch(false); el.style.cursor = '';
    if (e.type === 'pointercancel') return;
    const mouse = e.pointerType === 'mouse';
    if (!pinched && travelled < (mouse ? 4 : 9)) {
      const p = spot(e), again = e.timeStamp - tapped.t < 300 && Math.hypot(p.x - tapped.x, p.y - tapped.y) < 40; tapped = { t: again ? -1e9 : e.timeStamp, ...p };
      el.focus({ preventScroll: true }); if (again) v.double(p.x, p.y); else v.tap(p.x, p.y, mouse ? 18 : 30);
    } else if (trail.length > 1 && !pinched) {
      const a = trail[0], b = trail[trail.length - 1], dt = (b.t - a.t) / 1000;
      if (dt > 0.01 && e.timeStamp - b.t < 60) sky.fling((b.x - a.x) / dt, (b.y - a.y) / dt, v.height);
    }
  };
  el.addEventListener('pointerup', end, on); el.addEventListener('pointercancel', end, on);
  el.addEventListener('wheel', (e) => {
    e.preventDefault(); const p = spot(e), step = e.deltaY * (e.deltaMode === 1 ? 24 : 1);
    sky.zoomAt(Math.exp(-Math.max(-150, Math.min(150, step)) * (e.ctrlKey ? 0.01 : 0.0022)), p.x, p.y, v.width, v.height); v.nudge();
  }, { ...on, passive: false });
  el.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const go: Record<string, () => void> = {
      ArrowLeft: () => sky.nudge(-1, 0), ArrowRight: () => sky.nudge(1, 0), ArrowUp: () => sky.nudge(0, 1), ArrowDown: () => sky.nudge(0, -1),
      '+': () => sky.nudge(0, 0, 1.5), '=': () => sky.nudge(0, 0, 1.5), '-': () => sky.nudge(0, 0, 1 / 1.5), 0: () => sky.reset(),
    };
    if (go[e.key]) { e.preventDefault(); go[e.key](); }
  }, on);
  // iOS pinches the whole page otherwise
  el.addEventListener('gesturestart', (e) => e.preventDefault(), on);
  return () => stop.abort();
}

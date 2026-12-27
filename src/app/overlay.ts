// Names, markers and the gear's frame, drawn over the sky, and the hit-testing that goes with them.
import { type SkyCamera, altAzToWorld, refracted, worldToAltAz } from '../core/camera';
import { nearestStar, starVec, type Catalog, type Kind, type Target } from '../core/catalog';
import type { BodyState } from '../core/ephemeris';
import { fieldOf, isImaging, magnifications, type Gear } from '../core/gear';
import { D2R, V3, add, angSep, clamp, cross, dot, fmt, length, mulMV, normalize, transpose } from '../core/math';
import type { OpenSky } from '../core/opensky';
import { bodyTarget, zoomLimit } from '../core/session';
import { glows } from '../gl/deepsky';
import type { Layers, SkyScene } from '../gl/renderer';
import { FONT, alpha, gradeOf, type Palette } from './theme';

/** One thing on screen that can be named and tapped */
interface Mark { key: string; x: number; y: number; radius: number; name: string; kind: Kind; weight: number; dso?: Target; star?: boolean; saved?: boolean }
export interface Box { l: number; t: number; r: number; b: number }
const holds = (r: Box, x: number, y: number) => x >= r.l && x < r.r && y >= r.t && y < r.b;
const meets = (a: Box, b: Box) => a.r > b.l && b.r > a.l && a.b > b.t && b.b > a.t;
const grow = (r: Box, k: number): Box => ({ l: r.l - k, t: r.t - k, r: r.r + k, b: r.b + k });
type Pen = CanvasRenderingContext2D;

export interface SkyState { cat: Catalog; scene: SkyScene; cam: SkyCamera; layers: Layers; open: OpenSky; saved: ReadonlySet<string> }
export interface SkyExtras { palette: Palette; selected: Target | null; gear: Gear; /** objects whose photograph is showing */ pictured: Target[]; /** areas covered by controls */ taken: Box[] }

/** How notable a deep-sky object is, as a magnitude: the lower, the earlier it shows while zooming in */
const prominence = (t: Target) => (t.mag ?? 9) - (t.tier === 1 ? 3 : t.tier === 2 ? 1.5 : 0) - (t.messier != null ? 1 : 0) + (t.common ? 0 : 1.2);
const seen = (o: OpenSky, w: V3) => { const h = worldToAltAz(w); return o.sees(h.alt, h.az); };

function marks({ cat, scene, cam, layers, open, saved }: SkyState): Mark[] {
  const out: Mark[] = [], floor = layers.ground ? -0.002 : -1, world = scene.world, fwd = mulMV(transpose(world), cam.fwd), pad = 30;
  const edge = Math.max(Math.cos(Math.atan(Math.hypot(cam.tanX, cam.tanY)) + 1.5 * D2R), 0.03);
  const place = (eq: V3, anywhere = false) => {
    if (dot(eq, fwd) < edge) return null;
    const w = refracted(mulMV(world, eq));
    if (w[1] < floor || (!anywhere && open.on && !seen(open, w))) return null;
    const q = cam.project(w);
    return q && q.x > -pad && q.y > -pad && q.x < cam.width + pad && q.y < cam.height + pad ? q : null;
  };
  const snap = scene.snap, most = cam.width * 0.6;
  const body = (b: BodyState) => {
    const q = place(b.vec), moon = b.body === 'Moon';
    if (q) out.push({ key: `planet:${b.body}`, ...q, radius: Math.max((b.diam / 7200) * cam.pxPerDeg, 4), name: b.body, kind: moon ? 'moon' : 'planet', weight: moon ? -10 : -6 + b.mag * 0.3 });
  };
  body(snap.moon);
  if (layers.planets) for (const p of snap.planets) if (p.mag < zoomLimit(snap.nelm, cam.fov) + 1.5 || cam.fov < 40) body(p);
  if (snap.sun.alt <= -4) {
    const deeper = Math.log10(Math.max(1, 90 / cam.fov)), starLimit = Math.min(1.7 + 3.4 * deeper, 9);
    for (const n of cat.namedStars) { if (n.m > starLimit) continue; const q = place(starVec(cat.stars, n.i)); if (q) out.push({ key: `star:${n.i}`, ...q, radius: 3, name: n.n!, kind: 'star', weight: n.m, star: true }); }
    if (layers.deepSky && snap.sun.alt < -9) {
      // names fewer in a washed-out sky, unless zoomed in
      const limit = 3.2 + 6 * deeper - Math.max(0, 5.6 - snap.nelm) * 1.1 * clamp((cam.fov - 10) / 40, 0, 1);
      for (const t of cat.dsos) {
        const w = prominence(t); if (w > limit) continue;
        const q = place(t.vec); if (q) out.push({ key: t.key, ...q, radius: clamp(((t.a ?? 2) / 120) * cam.pxPerDeg, 4, most), name: cam.fov > 25 && t.common ? t.name.split(' (')[0] : t.name, kind: 'dso', weight: w + 2, dso: t });
      }
    }
  }
  // saved ones always show: at any zoom, by day, with their layer off or outside the open part of the sky
  for (const k of saved) {
    const m = out.find((x) => x.key === k); if (m) { m.weight -= 20; m.saved = true; continue; }
    const b = k.startsWith('planet:') ? [snap.moon, ...snap.planets].find((x) => `planet:${x.body}` === k) : undefined, t = b ? bodyTarget(b) : cat.fixed(k); if (!t) continue;
    const q = place(t.vec, true), size = b ? b.diam / 7200 : (t.a ?? 0) / 120;
    if (q) out.push({ key: k, ...q, radius: clamp(size * cam.pxPerDeg, 4, most), name: b?.body === 'Moon' ? 'Moon' : t.name, kind: t.kind, weight: -20, dso: t.kind === 'dso' ? t : undefined, star: t.kind === 'star', saved: true });
  }
  return out.sort((a, b) => a.weight - b.weight);
}

/** where a saved name goes when the places next to it are taken */
const NEARBY = [[0, 22], [0, -22], [15, 22], [15, -22], [0, 42], [0, -42], [0, 62], [0, -62]];
const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
type Look = 'label' | 'small' | 'strong' | 'name' | 'figure';
const HEIGHT: Record<Look, number> = { label: 16, small: 18, strong: 21, name: 24, figure: 16 };

export class SkyOverlay {
  /** the names now on screen and what they stand for; constellations as "con:" and their code */
  private names: { box: Box; key: string }[] = [];
  private widths = new Map<string, number>();
  /** a typeface has arrived */ forget() { this.widths.clear(); }

  /** What a tap at a point means: the nearest marked thing, else the nearest star. `reach` is a fingertip, less for a mouse. */
  pick(s: SkyState, x: number, y: number, reach = 30): string | null {
    // a name on screen stands for what it names, with a finger's width around it unless something is marked right there
    const named = this.nameAt(x, y), near = marks(s); if (named?.d === 0) return named.key;
    if (named && named.d < reach * 0.4 && !near.some((m) => Math.hypot(m.x - x, m.y - y) < 14)) return named.key;
    const score = (m: Mark) => {
      const d = Math.hypot(m.x - x, m.y - y);
      // inside a large object counts, but a small one under the finger wins
      return d > reach + m.radius * 0.8 ? 9 : d / reach + m.weight * 0.04 + (m.radius > reach ? 0.35 : 0);
    };
    let best: Mark | null = null, least = 1.6;
    for (const m of near) { const v = score(m); if (v < least) { least = v; best = m; } }
    if (best) return best.key;
    const { cat, scene, cam, layers, open } = s, w = cam.unproject(x, y); if (!seen(open, w)) return null;
    const eq = mulMV(transpose(scene.world), w), limit = 6 + 6 * Math.log10(Math.max(1, 90 / cam.fov));
    // glowing objects can be tapped even while too faint for a label
    if (layers.deepSky) {
      const l = cat.dsos.filter((t) => glows(t) && prominence(t) < limit && angSep(t.vec, eq) < Math.max((t.a ?? 1) / 120, (reach * 0.6) / cam.pxPerDeg)).sort((a, b) => prominence(a) - prominence(b));
      if (l.length) return l[0].key;
    }
    const i = nearestStar(cat.stars, eq, reach / cam.pxPerDeg, zoomLimit(scene.snap.nelm, cam.fov));
    return i == null ? null : `star:${i}`;
  }
  private nameAt(x: number, y: number) {
    let best: { key: string; d: number } | null = null;
    for (const { box: r, key } of this.names) { const d = Math.hypot(Math.max(r.l - x, x - r.r, 0), Math.max(r.t - y, y - r.b, 0)); if (!best || d < best.d) best = { key, d }; }
    return best;
  }
  /** whether there is a name right under the pointer */
  over(x: number, y: number) { return this.nameAt(x, y)?.d === 0; }

  draw(c: Pen, s: SkyState, e: SkyExtras) {
    const { cat, scene, cam, layers, open } = s, { palette: p, selected, gear, taken } = e, W = cam.width, H = cam.height, used = [...taken]; this.names = [];
    c.textBaseline = 'middle'; c.textAlign = 'left'; c.lineJoin = 'round';
    const label = (text: string, x: number, y: number, look: Look, color: string, o: { center?: boolean; force?: boolean; key?: string } = {}) => {
      const font = look === 'figure' ? FONT.label : FONT[look], id = look + text;
      let w = this.widths.get(id);
      if (c.font !== font) c.font = font;
      c.letterSpacing = look === 'figure' ? '1.7px' : '0px';
      if (w === undefined) { if (this.widths.size > 3000) this.widths.clear(); this.widths.set(id, (w = c.measureText(text).width)); }
      const h = HEIGHT[look], left = o.center ? x - w / 2 : x + w + 4 > W ? x - w - 22 : x, r: Box = { l: left - 3, t: y - h / 2 - 3, r: left + w + 3, b: y + h / 2 + 3 };
      if (!o.force && (r.l < 0 || r.r > W || r.t < 0 || r.b > H || used.some((u) => meets(u, r)))) return false;
      used.push(r); if (o.key) this.names.push({ box: r, key: o.key });
      // a dark halo keeps it readable over bright ground
      c.strokeStyle = 'rgb(0 0 0 / .45)'; c.lineWidth = 3; c.strokeText(text, left, y); c.fillStyle = color; c.fillText(text, left, y);
      return true;
    };
    // compass points along the horizon
    POINTS.forEach((n, i) => {
      const q = cam.project(altAzToWorld(-1.6 - cam.fov * 0.012, i * 45)), main = n.length === 1;
      if (q && (main || cam.fov < 95)) label(n, q.x, q.y, main ? 'name' : 'small', main ? p.ink : p.ink3, { center: true });
    });
    // every photograph sits in the gear's frame; the chosen object's is the bright one
    if (layers.frame) {
      // neighbours that share a frame, like the Orion and Running Man nebulae, get one between them
      const f = fieldOf(gear), side = isImaging(gear) && f ? Math.min(f.w, f.h) : magnifications(gear)[0].tfov, held: V3[] = selected ? [selected.vec] : [];
      for (const t of [...e.pictured].sort((a, b) => (b.a ?? 0) - (a.a ?? 0))) if (!held.some((v) => angSep(v, t.vec) < side / 2) && outline(c, s, t, gear, alpha(p.ink, 0.4), 1)) held.push(t.vec);
    }
    if (selected) this.frame(c, s, e, used, (text, x, y) => { if (!taken.some((r) => holds(grow(r, 8), x, y))) label(text, x, y, 'label', p.ink2, { center: true, force: true }); });

    const all = marks(s), dot2 = (x: number, y: number, r: number, color: string) => { c.fillStyle = color; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); };
    for (const m of all) if (m.saved) {
      // clear of the ring when it is the chosen one
      const r = m.key === selected?.key ? Math.max(18, Math.min(m.radius, 40)) : Math.min(m.radius, 40), x = m.x + r + 7, o = { key: m.key };
      if (m.radius < 26 && m.kind !== 'moon') { dot2(m.x, m.y, 4.5, 'rgb(0 0 0 / .5)'); dot2(m.x, m.y, 3, gradeOf(p, 4)); }
      // beside it, or wherever there is room around it, and on top of other names when there is none
      const placed = label(m.name, x, m.y, 'label', p.ink, o) || label(m.name, m.x, m.y + r + 12, 'label', p.ink, { ...o, center: true }) || label(m.name, m.x, m.y - r - 12, 'label', p.ink, { ...o, center: true })
        || NEARBY.some(([dx, dy]) => label(m.name, x + dx, m.y + dy, 'label', p.ink, o));
      if (!placed && !taken.some((t) => holds(t, m.x, m.y))) label(m.name, x, m.y, 'label', p.ink, { ...o, force: true });
    }
    for (const m of all) {
      if (m.saved || m.key === selected?.key || taken.some((t) => holds(t, m.x, m.y))) continue;
      const named = layers.labels && label(m.name, m.x + Math.min(m.radius, 40) + 7, m.y, m.star || m.dso ? 'label' : 'strong', m.star ? p.ink2 : m.dso ? gradeOf(p, 4) : p.sun, { key: m.key });
      // a small ring only where there is a name but nothing to see
      if ((named || !layers.labels) && m.dso && ((m.radius < 26 && !glows(m.dso)) || m.radius <= 5)) { c.strokeStyle = alpha(gradeOf(p, 4), 0.55); c.lineWidth = 1; c.beginPath(); c.arc(m.x, m.y, 3.5, 0, 7); c.stroke(); }
    }
    if (layers.labels && cam.fov < 3) for (const m of scene.moonlets) { const q = cam.project(refracted(mulMV(scene.world, m.vec))); if (q) label(m.name, q.x + 7, q.y, 'label', p.ink2); }
    if (layers.constellations && cam.fov > 22 && scene.snap.sun.alt < -4) for (const [code, k] of cat.constellations) {
      if (k.rank > (cam.fov > 60 ? 1 : 2)) continue;
      const w = mulMV(scene.world, k.vec); if (w[1] <= 0.02 || !seen(open, w)) continue;
      const q = cam.project(w); if (q) label(k.name.toUpperCase(), q.x, q.y, 'figure', p.ink4, { center: true, key: `con:${code}` });
    }
  }
  /** Ring around the selected object, and the camera frame or eyepiece circle at its true size */
  private frame(c: Pen, s: SkyState, e: SkyExtras, used: Box[], label: (text: string, x: number, y: number) => void) {
    const t = e.selected!, g = e.gear, cam = s.cam, q = cam.project(refracted(mulMV(s.scene.world, t.vec))); if (!q) return;
    const size = ((t.a ?? (t.diam ?? 0) / 60) / 120) * cam.pxPerDeg, r = Math.max(15, size + 7);
    // four short arcs, until it is large enough to speak for itself
    if (size < 44) { c.strokeStyle = e.palette.sun; c.lineWidth = 1.8; for (let i = 0; i < 4; i++) { const a = (45 + i * 90 - 22) * D2R; c.beginPath(); c.arc(q.x, q.y, r, a, a + 44 * D2R); c.stroke(); } }
    const k = Math.min(r, 24); used.push({ l: q.x - k, t: q.y - k, r: q.x + k, b: q.y + k });
    if (!s.layers.frame) return;
    const o = outline(c, s, t, g, alpha(e.palette.ink, 0.85), 1.3), f = fieldOf(g), m = magnifications(g)[0];
    if (o && o.width > 100 && o.low + 16 < cam.height) label(isImaging(g) && f ? `${fmt(f.w, 1)}° × ${fmt(f.h, 1)}°` : `${m.label}, ${fmt(m.tfov, 1)}°`, q.x, o.low + 13);
  }
}
/** The gear's field around a target at its true size. Returns its lowest point and width on screen, or null when it isn't worth drawing. */
function outline(c: Pen, { scene, cam }: SkyState, t: Target, g: Gear, color: string, line: number): { low: number; width: number } | null {
  const v = refracted(mulMV(scene.world, t.vec)), q = cam.project(v), f = fieldOf(g); if (!q) return null;
  c.strokeStyle = color; c.lineWidth = line;
  if (isImaging(g) && f) {
    // an equatorial mount keeps the frame level with the celestial equator, others with the horizon
    const pole: V3 = g.mount === 'eq' || g.mount === 'tracker' ? mulMV(scene.world, [0, 0, 1]) : [0, 1, 0], u = add(pole, v, -dot(pole, v)), up = length(u) < 1e-6 ? cam.up : normalize(u), right = cross(v, up);
    const hw = Math.tan((f.w * D2R) / 2), hh = Math.tan((f.h * D2R) / 2), width = f.w * cam.pxPerDeg; if (width < 26 || width > cam.width * 6) return null;
    const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => cam.project(add(add(v, right, hw * a), up, hh * b)));
    if (pts.some((x) => !x)) return null;
    c.beginPath(); pts.forEach((x) => c.lineTo(x!.x, x!.y)); c.closePath(); c.stroke();
    return { low: Math.max(...pts.map((x) => x!.y)), width };
  }
  const m = magnifications(g)[0], r = (m.tfov / 2) * cam.pxPerDeg;
  if (m.mag <= 1 || r < 16 || r > cam.height * 2) return null;
  c.beginPath(); c.arc(q.x, q.y, r, 0, 7); c.stroke();
  return { low: q.y + r, width: r * 2 };
}

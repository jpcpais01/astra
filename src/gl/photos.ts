// Survey photographs of the galaxies, nebulae and clusters in view, laid on the sky where they really are.
import { picture, surveyUrl } from '../app/net';
import type { SkyCamera } from '../core/camera';
import type { Catalog, Target } from '../core/catalog';
import { D2R, R2D, V3, angSep, clamp, mulMV, transpose } from '../core/math';
import { glows } from './deepsky';
import type { SkyScene } from './renderer';

/** longest side, degrees */
const across = (t: Target) => Math.max(t.a ?? 0, t.b ?? 0) / 60;
const field = (t: Target) => Math.max(across(t) * 1.9, 0.12);

/** One photograph: north up, `fov` degrees across */
export class SkyPhoto {
  private arrived = performance.now();
  constructor(readonly target: Target, readonly fov: number, readonly image: ImageBitmap | HTMLCanvasElement, /** the photograph's own background, taken away when it is added to the sky */ readonly floor: V3, /** painted glows it replaces, by drawing order */ readonly covers: number[]) {}
  get arriving() { return performance.now() - this.arrived < 600; }
  /** How strongly it shows: in as the object grows on screen, and only in a dark sky */
  fade(cam: SkyCamera, sunAlt: number) {
    return clamp((across(this.target) * cam.pxPerDeg - 26) / 44, 0, 1) * clamp((-8 - sunAlt) / 6, 0, 1) * clamp((performance.now() - this.arrived) / 600, 0, 1);
  }
}

/** Chooses, fetches and keeps the photographs */
export class SkyPhotos {
  private drawn: Target[]; private worth: Target[];
  private loaded = new Map<string, SkyPhoto>();
  private asked = new Set<string>();
  private failed = new Map<string, number>();
  constructor(catalog: Catalog) {
    this.drawn = catalog.dsos.filter(glows);
    // open clusters have no glow of their own, but a photograph shows the faint stars that no catalogue here holds
    this.worth = [...this.drawn, ...catalog.dsos.filter((t) => t.type === 'open' && t.a != null)].filter((t) => across(t) < 5);
  }
  /** Those to draw now, fetching any that are missing once the view `rests` */
  choose(scene: SkyScene, cam: SkyCamera, selected: string | null, rests: boolean): SkyPhoto[] {
    if (scene.snap.sun.alt > -8) return [];
    const fwd = mulMV(transpose(scene.world), cam.fwd), reach = Math.atan(Math.hypot(cam.tanX, cam.tanY)) * R2D;
    const near = this.worth.filter((t) => across(t) * cam.pxPerDeg > (t.key === selected ? 24 : 30) && angSep(t.vec, fwd) < reach + across(t));
    // the largest first, except that a chosen object that fills the view comes before its surroundings
    const rank = (t: Target) => across(t) + (t.key === selected && across(t) * cam.pxPerDeg > 90 ? 100 : 0), picked: Target[] = [];
    for (const t of near.sort((a, b) => rank(b) - rank(a))) {
      if (picked.length === 6) break;
      if (!picked.some((x) => angSep(x.vec, t.vec) < Math.max(field(x), field(t)) * 0.45)) picked.push(t);
    }
    if (rests) for (const t of picked) if (!this.loaded.has(t.key) && this.asked.size < 3 && !this.asked.has(t.key) && performance.now() - (this.failed.get(t.key) ?? -60000) > 30000) this.load(t);
    return picked.flatMap((t) => {
      const p = this.loaded.get(t.key); if (!p) return [];
      this.loaded.delete(t.key); this.loaded.set(t.key, p); // the last used stay
      return [p];
    });
  }
  private async load(t: Target) {
    this.asked.add(t.key);
    try {
      const fov = field(t), b = await picture(surveyUrl(t.ra, t.dec, fov, 768, 768));
      if (!b) throw 0;
      const image = await createImageBitmap(b), covers = this.drawn.flatMap((d, i) => (angSep(d.vec, t.vec) < fov * 0.42 ? [i] : []));
      this.loaded.set(t.key, new SkyPhoto(t, fov, image, background(image), covers));
      for (const k of this.loaded.keys()) { if (this.loaded.size <= 12) break; this.loaded.delete(k); }
    } catch { this.failed.set(t.key, performance.now()); }
    this.asked.delete(t.key);
  }
}
/** Median colour round the rim of the circle that is shown */
function background(b: ImageBitmap): V3 {
  const c = document.createElement('canvas'); c.width = b.width; c.height = b.height;
  const x = c.getContext('2d', { willReadFrequently: true })!; x.drawImage(b, 0, 0);
  const d = x.getImageData(0, 0, b.width, b.height).data, r = Math.min(b.width, b.height) * 0.46, rim: number[] = [];
  for (let a = 0; a < 360; a++) rim.push((Math.trunc(b.height / 2 + r * Math.sin(a * D2R)) * b.width + Math.trunc(b.width / 2 + r * Math.cos(a * D2R))) * 4);
  const median = (k: number) => Math.min(0.6, rim.map((o) => d[o + k]).sort((p, q) => p - q)[180] / 255 + 0.015);
  return [median(0), median(1), median(2)];
}

// Artificial sky brightness grid (2048×1024, 0.176°) from NASA Black Marble 2016, propagated with a Walker/Garstang
// kernel and calibrated to World Atlas 2015 reference sites (see scripts/build_data.py). Values are zenith SQM.
import { NATURAL_SKY } from '../astro/skyquality';

export interface LPGrid { w: number; h: number; q: Uint8Array }
let gridP: Promise<LPGrid> | null = null;
export function loadLP() {
  return (gridP ??= fetch('/data/lp.bin').then((r) => r.arrayBuffer()).then((buf) => {
    const dv = new DataView(buf);
    const w = dv.getUint16(4, true), h = dv.getUint16(6, true);
    return { w, h, q: new Uint8Array(buf, 8, w * h) };
  }));
}

/** Zenith sky brightness (mag/arcsec²) at a site, bilinear. Elevation lifts the site above part of the scattering layer. */
export function sqmAt(g: LPGrid, lat: number, lon: number, elevM = 0) {
  const fx = ((lon + 180) / 360) * g.w - 0.5, fy = ((90 - lat) / 180) * g.h - 0.5;
  const x0 = Math.floor(fx), y0 = Math.max(0, Math.min(g.h - 2, Math.floor(fy)));
  const tx = fx - x0, ty = Math.max(0, Math.min(1, fy - y0));
  const at = (x: number, y: number) => g.q[y * g.w + (((x % g.w) + g.w) % g.w)];
  const v = (at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx) * (1 - ty) + (at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx) * ty;
  const sqm = 22.0 - v / 40;
  // artificial component above the natural sky, reduced by elevation (≈ halves per 1.6 km of air above)
  const nat = 10 ** (-0.4 * 22.0);
  const art = Math.max(0, 10 ** (-0.4 * sqm) - nat) * Math.exp(-Math.max(0, elevM) / 2300);
  return -2.5 * Math.log10(art + 10 ** (-0.4 * NATURAL_SKY));
}

/** Search outward for darker skies within `radiusKm`. Returns the best few candidates. */
export function darkSites(g: LPGrid, lat: number, lon: number, radiusKm = 150, count = 4) {
  const res: { lat: number; lon: number; sqm: number; km: number }[] = [];
  const step = 0.18;
  const dLat = radiusKm / 111.32;
  for (let y = lat - dLat; y <= lat + dLat; y += step) {
    const dLon = radiusKm / (111.32 * Math.max(0.1, Math.cos((y * Math.PI) / 180)));
    for (let x = lon - dLon; x <= lon + dLon; x += step / Math.max(0.15, Math.cos((y * Math.PI) / 180))) {
      const km = haversineKm(lat, lon, y, x);
      if (km > radiusKm) continue;
      res.push({ lat: y, lon: ((x + 540) % 360) - 180, sqm: sqmAt(g, y, x), km });
    }
  }
  // prefer dark, then near; keep them apart
  res.sort((a, b) => b.sqm - a.sqm + (a.km - b.km) * 0.002);
  const out: typeof res = [];
  for (const r of res) {
    if (out.every((o) => haversineKm(o.lat, o.lon, r.lat, r.lon) > radiusKm / 4)) out.push(r);
    if (out.length >= count) break;
  }
  return out;
}

export function haversineKm(a1: number, o1: number, a2: number, o2: number) {
  const r = Math.PI / 180;
  const dA = (a2 - a1) * r, dO = (o2 - o1) * r;
  const h = Math.sin(dA / 2) ** 2 + Math.cos(a1 * r) * Math.cos(a2 * r) * Math.sin(dO / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

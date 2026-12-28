// Sky background: light pollution, twilight, moonlight and extinction, in V mag/arcsec².
// Moonlight follows Krisciunas & Schaefer (1991, PASP 103, 1033). Twilight is a fit to measured SQM curves.
import { D2R, R2D, clamp, lerp, wrap180, smooth } from './math';
import type { Site } from './time';

export const NATURAL_SKY = 21.9;
export const magToNL = (m: number) => 34.08 * Math.exp(20.7233 - 0.92104 * m);
export const nlToMag = (b: number) => (20.7233 - Math.log(b / 34.08)) / 0.92104;

export function bortle(sqm: number) { const i = [21.99, 21.89, 21.69, 20.49, 19.5, 18.94, 18.38, 17.8].findIndex((x) => sqm >= x); return i < 0 ? 9 : i + 1; }
export const BORTLE_NAMES = ['', 'Excellent dark site', 'Truly dark site', 'Rural sky', 'Rural to suburban', 'Suburban sky', 'Bright suburb', 'Suburban to urban', 'City sky', 'Inner-city sky'];

/** Naked-eye limiting magnitude at the zenith */
export const nelm = (sqm: number) => 7.93 - 5 * Math.log10(10 ** (4.316 - sqm / 5) + 1);
/** Airmass (Kasten & Young 1989) */
export function airmass(alt: number) {
  if (alt <= -1) return 40;
  const h = Math.max(alt, 0);
  return 1 / (Math.sin(h * D2R) + 0.50572 * (h + 6.07995) ** -1.6364);
}
/** V-band extinction (mag per airmass) from elevation, aerosols and humidity */
export function extinctionK(elev: number, aod?: number | null, rh?: number | null) {
  const aerosol = aod != null ? 1.0857 * aod * 0.8 : 0.12 * Math.exp(-elev / 1500);
  return 0.1451 * Math.exp(-elev / 7996) + 0.016 + aerosol + (rh != null ? Math.max(0, (rh - 60) / 40) * 0.05 : 0);
}

const TWILIGHT: [number, number][] = [[-18.5, 25], [-18, 23.6], [-16, 22], [-14, 20.6], [-12, 19], [-10, 17.2], [-8, 15.2], [-6, 13], [-4, 10.8], [-2, 8.8], [0, 7.3], [5, 5.5], [20, 3.8], [90, 3]];
/** Twilight at the zenith (mag/arcsec²), or null in full darkness */
export function twilightMag(sunAlt: number): number | null {
  if (sunAlt <= -18.5) return null;
  for (let i = 1; i < TWILIGHT.length; i++) if (sunAlt <= TWILIGHT[i][0]) { const [a0, m0] = TWILIGHT[i - 1], [a1, m1] = TWILIGHT[i]; return lerp(m0, m1, (sunAlt - a0) / (a1 - a0)); }
  return 3;
}
/**
 * How much of the Moon's light gets through the air, 0..1. Krisciunas & Schaefer's path stops at 5 airmasses, which would
 * switch a rising Moon on at once; the true path is near 40 at the horizon, so its light grows from nothing.
 */
export const moonThrough = (alt: number, k: number) => smooth(-0.8, 0.8, alt) * 10 ** (-0.4 * k * airmass(Math.max(alt, 0)));
export function moonlightNL(phaseAngle: number, rho: number, zTarget: number, moonAlt: number, k: number) {
  const through = moonThrough(moonAlt, k); if (through <= 0) return 0;
  const a = Math.abs(phaseAngle), i = 10 ** (-0.4 * (3.84 + 0.026 * a + 4e-9 * a ** 4)), r = Math.max(rho, 0.5);
  const f = 10 ** 5.36 * (1.06 + Math.cos(r * D2R) ** 2) + 10 ** (6.15 - r / 40);
  const x = (z: number) => 1 / Math.sqrt(1 - 0.96 * Math.sin(Math.min(z, 89.9) * D2R) ** 2);
  return f * i * through * (1 - 10 ** (-0.4 * k * x(zTarget)));
}

export class SkyContext {
  private z: number | null = null;
  constructor(
    /** moonless zenith brightness of the site */ readonly sqm: number, readonly sunAlt: number, readonly moonAlt: number, readonly moonAz: number, readonly moonPhaseAngle: number,
    readonly k: number, /** 0..1 */ readonly cloud: number,
  ) {}
  /** Sky surface brightness towards a direction */
  brightnessAt(alt: number, az: number) {
    const x = Math.min(airmass(Math.max(alt, 3)), 12);
    let nl = magToNL(this.sqm - 2.5 * Math.log10(lerp(1, x, 0.62)));
    const tw = twilightMag(this.sunAlt);
    if (tw != null) nl += magToNL(tw - 2.5 * Math.log10(lerp(1, x, 0.4)));
    if (this.moonAlt > -1) {
      const ma = this.moonAlt * D2R, ta = alt * D2R;
      const rho = Math.acos(clamp(Math.sin(ma) * Math.sin(ta) + Math.cos(ma) * Math.cos(ta) * Math.cos((this.moonAz - az) * D2R), -1, 1)) * R2D;
      nl += moonlightNL(this.moonPhaseAngle, rho, 90 - Math.max(alt, 0), this.moonAlt, this.k);
    }
    return nlToMag(nl);
  }
  get zenith() { return (this.z ??= this.brightnessAt(90, 0)); }
}

export const seeingWord = (s: number) => (s < 0.9 ? 'Excellent' : s < 1.4 ? 'Good' : s < 2 ? 'Average' : s < 3 ? 'Poor' : 'Bad');
export const transparencyWord = (k: number) => (k < 0.17 ? 'Excellent' : k < 0.22 ? 'Good' : k < 0.3 ? 'Average' : k < 0.4 ? 'Hazy' : 'Poor');

export interface DarkSite { lat: number; lon: number; sqm: number; km: number }
/** Glow of surrounding towns above the horizon: sqrt-encoded azimuth × altitude (0..40°) table and its peak in nL */
export interface Domes { width: number; height: number; pixels: Uint8Array; peakNL: number }

/** Zenith sky brightness grid (NASA Black Marble 2016 propagated and calibrated to the World Atlas, see scripts/build_data.py) */
export class LightPollution {
  private w: number; private h: number; private q: Uint8Array;
  constructor(b: ArrayBuffer) { const d = new DataView(b); this.w = d.getInt16(4, true); this.h = d.getInt16(6, true); this.q = new Uint8Array(b, 8); }
  private at(x: number, y: number) { return this.q[y * this.w + (((x % this.w) + this.w) % this.w)]; }
  sqm(lat: number, lon: number, elev = 0) {
    const fx = ((lon + 180) / 360) * this.w - 0.5, fy = ((90 - lat) / 180) * this.h - 0.5;
    const x0 = Math.floor(fx), y0 = clamp(Math.floor(fy), 0, this.h - 2), tx = fx - x0, ty = clamp(fy - y0, 0, 1);
    const v = lerp(lerp(this.at(x0, y0), this.at(x0 + 1, y0), tx), lerp(this.at(x0, y0 + 1), this.at(x0 + 1, y0 + 1), tx), ty);
    // artificial light above the natural sky, reduced by elevation
    const art = Math.max(0, 10 ** (-0.4 * (22 - v / 40)) - 10 ** (-0.4 * 22)) * Math.exp(-Math.max(0, elev) / 2300);
    return -2.5 * Math.log10(art + 10 ** (-0.4 * NATURAL_SKY));
  }
  /** The darkest few places within a radius, kept apart from each other */
  darkSites(lat: number, lon: number, radiusKm = 120, count = 4): DarkSite[] {
    const here = this.sqm(lat, lon), found: DarkSite[] = [], dLat = radiusKm / 111.32;
    for (let y = lat - dLat; y <= lat + dLat; y += 0.18) {
      const c = Math.max(0.1, Math.cos(y * D2R)), dLon = radiusKm / (111.32 * c);
      for (let x = lon - dLon; x <= lon + dLon; x += 0.18 / c) {
        const km = distanceKm(lat, lon, y, x);
        if (km <= radiusKm) { const v = this.sqm(y, x); if (v > here + 0.15) found.push({ lat: y, lon: wrap180(x), sqm: v, km }); }
      }
    }
    // each extra 50 km has to buy at least a tenth of a magnitude
    found.sort((a, b) => b.sqm - b.km * 0.002 - (a.sqm - a.km * 0.002));
    const out: DarkSite[] = [];
    for (const s of found) { if (out.length >= count) break; if (out.every((o) => distanceKm(o.lat, o.lon, s.lat, s.lon) > radiusKm / 4)) out.push(s); }
    return out;
  }
  domes(s: Site): Domes {
    const na = 128, nh = 32, nd = 36, nat = 10 ** (-0.4 * 22), d = new Float64Array(na * nh), la0 = s.lat * D2R;
    for (let i = 0; i < na; i++) {
      const az = (i * 2 * Math.PI) / na;
      for (let k = 0; k < nd; k++) {
        const dist = 4 * 75 ** (k / (nd - 1)), dl = dist / 6371;
        const la = Math.asin(Math.sin(la0) * Math.cos(dl) + Math.cos(la0) * Math.sin(dl) * Math.cos(az));
        const lo = s.lon * D2R + Math.atan2(Math.sin(az) * Math.sin(dl) * Math.cos(la0), Math.cos(dl) - Math.sin(la0) * Math.sin(la));
        const art = Math.max(0, 10 ** (-0.4 * this.sqm(la * R2D, lo * R2D)) - nat) / nat;
        if (art < 0.02) continue;
        const th0 = Math.atan(7 / dist) * R2D + 1.2, weight = art * (dist / 10) ** -0.9 * (dist / nd);
        for (let j = 0; j < nh; j++) d[j * na + i] += weight * Math.exp((-(j / (nh - 1)) * 40) / th0);
      }
    }
    let mean0 = 0, peak = 0;
    for (let i = 0; i < na; i++) mean0 += d[i] / na;
    for (const x of d) peak = Math.max(peak, x);
    const artSite = Math.max(0, 10 ** (-0.4 * this.sqm(s.lat, s.lon)) - nat) / nat;
    const scale = mean0 > 0 ? (Math.max(artSite, 0.02) * magToNL(NATURAL_SKY) * 5) / mean0 : 0;
    return { width: na, height: nh, pixels: Uint8Array.from(d, (x) => (peak > 0 ? Math.round(Math.sqrt(x / peak) * 255) : 0)), peakNL: peak * scale };
  }
}
export function distanceKm(la1: number, lo1: number, la2: number, lo2: number) {
  const h = Math.sin(((la2 - la1) * D2R) / 2) ** 2 + Math.cos(la1 * D2R) * Math.cos(la2 * D2R) * Math.sin(((lo2 - lo1) * D2R) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

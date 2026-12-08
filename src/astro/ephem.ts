// Ephemerides for the observer: Sun, Moon, planets, twilight and rise/set, all from astronomy-engine (VSOP87 / ELP).
import * as A from 'astronomy-engine';
import { D2R, R2D, clamp, M3, V3, radec2vec, wrap360 } from './math';

export interface Site { lat: number; lon: number; elev: number; name: string; country?: string; tz?: string; utcOffset?: number }

export const observer = (s: Site) => new A.Observer(s.lat, s.lon, s.elev || 0);

/** EQJ (J2000 equatorial) → local horizontal frame (x = north, y = west, z = zenith), row-major, incl. precession + nutation. */
export function horMatrix(date: Date, s: Site): M3 {
  const r = A.Rotation_EQJ_HOR(date, observer(s));
  const ex = A.RotateVector(r, new A.Vector(1, 0, 0, A.MakeTime(date)));
  const ey = A.RotateVector(r, new A.Vector(0, 1, 0, A.MakeTime(date)));
  const ez = A.RotateVector(r, new A.Vector(0, 0, 1, A.MakeTime(date)));
  // columns are the images of the basis vectors
  return [ex.x, ey.x, ez.x, ex.y, ey.y, ez.y, ex.z, ey.z, ez.z];
}
/** horizontal vector → altitude/azimuth (az from north through east) */
export function hor2altaz(h: V3) {
  return { alt: Math.asin(clamp(h[2], -1, 1)) * R2D, az: wrap360(Math.atan2(-h[1], h[0]) * R2D) };
}
export function altaz(M: M3, eq: V3) {
  const x = M[0] * eq[0] + M[1] * eq[1] + M[2] * eq[2];
  const y = M[3] * eq[0] + M[4] * eq[1] + M[5] * eq[2];
  const z = M[6] * eq[0] + M[7] * eq[1] + M[8] * eq[2];
  return { alt: Math.asin(clamp(z, -1, 1)) * R2D, az: wrap360(Math.atan2(-y, x) * R2D) };
}
/** Bennett refraction (deg) for an apparent altitude */
export const refraction = (alt: number) => (alt < -1.5 ? 0 : 1.02 / Math.tan((alt + 10.3 / (alt + 5.11)) * D2R) / 60);

export type PlanetId = 'Sun' | 'Moon' | 'Mercury' | 'Venus' | 'Mars' | 'Jupiter' | 'Saturn' | 'Uranus' | 'Neptune' | 'Pluto';
export const PLANETS: PlanetId[] = ['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune'];
export const RADIUS_KM: Record<PlanetId, number> = { Sun: 695700, Moon: 1737.4, Mercury: 2439.7, Venus: 6051.8, Mars: 3389.5, Jupiter: 69911, Saturn: 58232, Uranus: 25362, Neptune: 24622, Pluto: 1188.3 };
const AU_KM = 149597870.7;

export interface BodyState {
  id: PlanetId; ra: number; dec: number; vec: V3; alt: number; az: number; distAU: number; diamArcsec: number;
  mag: number; phase: number; phaseAngle: number; elong: number;
}
export function bodyState(id: PlanetId, date: Date, s: Site, M?: M3): BodyState {
  const obs = observer(s);
  const eq = A.Equator(id as A.Body, date, obs, false, true); // J2000, topocentric, with aberration
  const ra = eq.ra * 15, dec = eq.dec;
  const vec = radec2vec(ra, dec);
  const m = M || horMatrix(date, s);
  const h = altaz(m, vec);
  const distAU = eq.dist;
  const diamArcsec = 2 * Math.atan(RADIUS_KM[id] / (distAU * AU_KM)) * R2D * 3600;
  let mag = -26.74, phase = 1, phaseAngle = 0, elong = 0;
  if (id !== 'Sun') {
    const il = A.Illumination(id as A.Body, date);
    mag = il.mag; phase = il.phase_fraction; phaseAngle = il.phase_angle;
    elong = A.AngleFromSun(id as A.Body, date);
  }
  return { id, ra, dec, vec, alt: h.alt + refraction(h.alt), az: h.az, distAU, diamArcsec, mag, phase, phaseAngle, elong };
}

export function moonPhaseName(phaseDeg: number) {
  const p = wrap360(phaseDeg);
  if (p < 11.25 || p >= 348.75) return 'New Moon';
  if (p < 78.75) return 'Waxing Crescent';
  if (p < 101.25) return 'First Quarter';
  if (p < 168.75) return 'Waxing Gibbous';
  if (p < 191.25) return 'Full Moon';
  if (p < 258.75) return 'Waning Gibbous';
  if (p < 281.25) return 'Last Quarter';
  return 'Waning Crescent';
}

/** Hours offset of the site from UTC (from the weather service when known, else solar time). */
export const siteOffsetH = (s: Site) => (s.utcOffset != null ? s.utcOffset / 3600 : Math.round(s.lon / 15));

/** The local noon that starts the night containing `date`. */
export function nightStart(date: Date, s: Site): Date {
  const off = siteOffsetH(s) * 3600e3;
  const local = new Date(date.getTime() + off);
  let noon = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), 12) - off;
  if (date.getTime() < noon) noon -= 86400e3;
  return new Date(noon);
}

export interface Night {
  start: Date; end: Date;
  sunset: Date | null; sunrise: Date | null;
  civilDusk: Date | null; nauticalDusk: Date | null; astroDusk: Date | null;
  astroDawn: Date | null; nauticalDawn: Date | null; civilDawn: Date | null;
  moonrise: Date | null; moonset: Date | null;
  darkStart: Date | null; darkEnd: Date | null; // astronomical darkness (may be null at high latitude in summer)
  darkHours: number; moonFreeDarkHours: number;
  moonIllum: number; moonPhaseDeg: number; moonPhaseName: string;
  polar: 'none' | 'day' | 'night' | 'twilight';
}
const t2d = (t: A.AstroTime | null) => (t ? t.date : null);

export function computeNight(date: Date, s: Site): Night {
  const obs = observer(s);
  const start = nightStart(date, s);
  const end = new Date(start.getTime() + 86400e3);
  const find = (dir: number, alt: number) => {
    const t = A.SearchAltitude(A.Body.Sun, obs, dir, start, 1, alt);
    return t && t.date < end ? t.date : null;
  };
  const sunset = t2d(A.SearchRiseSet(A.Body.Sun, obs, -1, start, 1)); const sunrise = t2d(A.SearchRiseSet(A.Body.Sun, obs, +1, start, 1));
  const civilDusk = find(-1, -6), nauticalDusk = find(-1, -12), astroDusk = find(-1, -18);
  const astroDawn = find(+1, -18), nauticalDawn = find(+1, -12), civilDawn = find(+1, -6);
  const mr = A.SearchRiseSet(A.Body.Moon, obs, +1, start, 1), ms = A.SearchRiseSet(A.Body.Moon, obs, -1, start, 1);
  const midnight = new Date(start.getTime() + 12 * 3600e3);
  const sunMid = A.Horizon(midnight, obs, A.Equator(A.Body.Sun, midnight, obs, true, true).ra, A.Equator(A.Body.Sun, midnight, obs, true, true).dec).altitude;
  const sunNoon = A.Horizon(start, obs, A.Equator(A.Body.Sun, start, obs, true, true).ra, A.Equator(A.Body.Sun, start, obs, true, true).dec).altitude;
  let polar: Night['polar'] = 'none';
  if (sunMid > 0) polar = 'day'; else if (sunNoon < -18) polar = 'night'; else if (sunMid > -18 && !astroDusk) polar = 'twilight';

  // darkness window by sampling (robust for polar cases), plus moon-free darkness
  let darkStart: Date | null = null, darkEnd: Date | null = null, dark = 0, moonFree = 0;
  const step = 10 * 60e3;
  for (let t = start.getTime(); t < end.getTime(); t += step) {
    const d = new Date(t);
    const sun = A.Equator(A.Body.Sun, d, obs, true, false);
    const sa = A.Horizon(d, obs, sun.ra, sun.dec).altitude;
    if (sa < -18) {
      if (!darkStart) darkStart = d; darkEnd = new Date(t + step); dark += step;
      const mo = A.Equator(A.Body.Moon, d, obs, true, false);
      if (A.Horizon(d, obs, mo.ra, mo.dec).altitude < 0) moonFree += step;
    }
  }
  const ph = A.MoonPhase(midnight);
  const il = A.Illumination(A.Body.Moon, midnight);
  return {
    start, end, sunset, sunrise, civilDusk, nauticalDusk, astroDusk, astroDawn, nauticalDawn, civilDawn,
    moonrise: mr && mr.date < end ? mr.date : null, moonset: ms && ms.date < end ? ms.date : null,
    darkStart, darkEnd, darkHours: dark / 3600e3, moonFreeDarkHours: moonFree / 3600e3,
    moonIllum: il.phase_fraction, moonPhaseDeg: ph, moonPhaseName: moonPhaseName(ph), polar,
  };
}

/** Sun altitude (deg) — cheap path used by the sky renderer every frame */
export function sunAlt(date: Date, s: Site) {
  const obs = observer(s);
  const e = A.Equator(A.Body.Sun, date, obs, true, false);
  return A.Horizon(date, obs, e.ra, e.dec).altitude;
}

/** Local sidereal time in degrees */
export const lstDeg = (date: Date, s: Site) => wrap360(A.SiderealTime(date) * 15 + s.lon);

/** Rise / transit / set for a fixed J2000 position (precession ignored: < 0.4° error until 2050). */
export function fixedEvents(raDeg: number, decDeg: number, date: Date, s: Site, h0 = 0) {
  const start = nightStart(date, s);
  const lst0 = lstDeg(start, s);
  const sidRate = 360.98564736629 / 24; // deg per solar hour
  let ha0 = wrap360(lst0 - raDeg); // hour angle at start
  const toTransit = wrap360(360 - ha0) / sidRate; // hours
  const transit = new Date(start.getTime() + toTransit * 3600e3);
  const phi = s.lat * D2R, de = decDeg * D2R;
  const cosH = (Math.sin(h0 * D2R) - Math.sin(phi) * Math.sin(de)) / (Math.cos(phi) * Math.cos(de));
  const maxAlt = 90 - Math.abs(s.lat - decDeg);
  if (cosH < -1) return { transit, maxAlt, circumpolar: true, never: false, rise: null, set: null };
  if (cosH > 1) return { transit, maxAlt, circumpolar: false, never: true, rise: null, set: null };
  const H = Math.acos(cosH) * R2D / sidRate;
  return { transit, maxAlt, circumpolar: false, never: false, rise: new Date(transit.getTime() - H * 3600e3), set: new Date(transit.getTime() + H * 3600e3) };
}

export const constellationOf = (raDeg: number, decDeg: number) => A.Constellation(raDeg / 15, decDeg);

/** Heliocentric J2000 ecliptic position (AU) for the cosmos view */
export function helioEcl(id: PlanetId, date: Date): V3 {
  if (id === 'Sun') return [0, 0, 0];
  const v = id === 'Moon' ? (() => { const e = A.HelioVector(A.Body.Earth, date); const m = A.GeoMoon(date); return { x: e.x + m.x, y: e.y + m.y, z: e.z + m.z }; })() : A.HelioVector(id as A.Body, date);
  // EQJ → ECL
  const eps = 23.4392911 * D2R, c = Math.cos(eps), sn = Math.sin(eps);
  return [v.x, c * v.y + sn * v.z, -sn * v.y + c * v.z];
}
export function earthHelioEcl(date: Date): V3 {
  const v = A.HelioVector(A.Body.Earth, date);
  const eps = 23.4392911 * D2R, c = Math.cos(eps), sn = Math.sin(eps);
  return [v.x, c * v.y + sn * v.z, -sn * v.y + c * v.z];
}
export { A };

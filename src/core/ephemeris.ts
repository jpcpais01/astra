// Positions of the Sun, Moon and planets for an observer on Earth, from astronomy-engine (VSOP87 and ELP).
import * as A from 'astronomy-engine';
import { AltAz, D2R, M3, R2D, V3, asVec, clamp, horToAltAz, mul, mulMV, wrap360 } from './math';
import type { Site } from './time';

export { A };
export type Body = 'Sun' | 'Moon' | 'Mercury' | 'Venus' | 'Mars' | 'Jupiter' | 'Saturn' | 'Uranus' | 'Neptune';
export const PLANETS: Body[] = ['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune'];
export const RADIUS_KM: Record<Body, number> = { Sun: 695700, Moon: 1737.4, Mercury: 2439.7, Venus: 6051.8, Mars: 3389.5, Jupiter: 69911, Saturn: 58232, Uranus: 25362, Neptune: 24622 };
export const KM_PER_AU = 1.4959787069098932e8;

export interface BodyState {
  body: Body; ra: number; dec: number; vec: V3; alt: number; az: number; distAU: number;
  /** apparent diameter, arcsec */ diam: number; mag: number; /** lit fraction */ phase: number; phaseAngle: number; /** pole of rotation */ north: V3;
}

/** Bennett refraction, degrees, for a true altitude */
export const refraction = (alt: number) => (alt < -1.5 ? 0 : 1.02 / Math.tan((alt + 10.3 / (alt + 5.11)) * D2R) / 60);

/** The sky frame for one instant and place */
export class Frame {
  private time: A.AstroTime;
  private obs: A.Observer;
  /** local sidereal time, degrees */ readonly lst: number;
  /** J2000 equatorial to horizontal (x north, y west, z zenith), precession and nutation included */ readonly toHor: M3;
  constructor(readonly t: number, readonly site: Site) {
    this.time = A.MakeTime(new Date(t)); this.obs = new A.Observer(site.lat, site.lon, site.elev || 0);
    this.lst = wrap360(A.SiderealTime(this.time) * 15 + site.lon);
    const r = A.Rotation_EQJ_HOR(this.time, this.obs).rot; // the columns are stored first
    this.toHor = [r[0][0], r[1][0], r[2][0], r[0][1], r[1][1], r[2][1], r[0][2], r[1][2], r[2][2]];
  }
  altAz(eq: V3): AltAz { return horToAltAz(mulMV(this.toHor, eq)); }
  private place(b: Body) { const e = A.Equator(b as A.Body, this.time, this.obs, false, true); return { vec: mul(asVec(e.vec), 1 / e.dist), dist: e.dist }; }
  /** Direction from the site, J2000 */
  direction(b: Body): V3 { return this.place(b).vec; }
  /** Airless altitude of the body's centre */
  altitude(b: Body) { return this.altAz(this.direction(b)).alt; }
  body(b: Body): BodyState {
    const { vec, dist } = this.place(b), h = this.altAz(vec);
    let mag = -26.74, phase = 1, phaseAngle = 0;
    if (b !== 'Sun') { const i = A.Illumination(b as A.Body, this.time); mag = i.mag; phase = i.phase_fraction; phaseAngle = i.phase_angle; }
    return {
      body: b, ra: wrap360(Math.atan2(vec[1], vec[0]) * R2D), dec: Math.asin(clamp(vec[2], -1, 1)) * R2D, vec, alt: h.alt + refraction(h.alt), az: h.az, distAU: dist,
      diam: 2 * Math.atan(RADIUS_KM[b] / (dist * KM_PER_AU)) * R2D * 3600, mag, phase, phaseAngle, north: asVec(A.RotationAxis(b as A.Body, this.time).north),
    };
  }
}
/** The Moon's phase as the ecliptic longitude it leads the Sun by: 0 new, 90 first quarter, 180 full */
export const moonPhase = (t: number) => A.MoonPhase(new Date(t));
/** Io, Europa, Ganymede and Callisto relative to Jupiter's centre, J2000 equatorial, AU */
export function jupiterMoons(t: number): V3[] { const j = A.JupiterMoons(new Date(t)); return [j.io, j.europa, j.ganymede, j.callisto].map(asVec); }
/** First rise or set within a day */
export function crossing(b: Body, s: Site, from: number, up: boolean): number | null {
  const r = A.SearchRiseSet(b as A.Body, new A.Observer(s.lat, s.lon, s.elev || 0), up ? 1 : -1, new Date(from), 1);
  return r ? r.date.getTime() : null;
}

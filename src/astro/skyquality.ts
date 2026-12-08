// Sky background model: light pollution + twilight + moonlight + extinction, in V mag/arcsec².
// Moonlight follows Krisciunas & Schaefer (1991, PASP 103, 1033). Twilight is a fit to measured SQM twilight curves.
import { D2R, clamp, lerp } from './math';

export const NATURAL_SKY = 21.9; // airglow + zodiacal + starlight at zenith, solar-mean

export const magToNL = (m: number) => 34.08 * Math.exp(20.7233 - 0.92104 * m);
export const nlToMag = (b: number) => (20.7233 - Math.log(b / 34.08)) / 0.92104;
export const addMag = (a: number, b: number) => -2.5 * Math.log10(10 ** (-0.4 * a) + 10 ** (-0.4 * b));

/** Bortle class from a zenith SQM reading */
export function bortle(sqm: number) {
  if (sqm >= 21.99) return 1; if (sqm >= 21.89) return 2; if (sqm >= 21.69) return 3; if (sqm >= 20.49) return 4;
  if (sqm >= 19.5) return 5; if (sqm >= 18.94) return 6; if (sqm >= 18.38) return 7; if (sqm >= 17.8) return 8; return 9;
}
export const BORTLE_NAMES = ['', 'Excellent dark site', 'Truly dark site', 'Rural sky', 'Rural/suburban transition', 'Suburban sky', 'Bright suburban sky', 'Suburban/urban transition', 'City sky', 'Inner-city sky'];
/** Naked-eye limiting magnitude at zenith (Schaefer-style conversion, matches common SQM↔NELM tables) */
export const nelm = (sqm: number) => 7.93 - 5 * Math.log10(10 ** (4.316 - sqm / 5) + 1);

/** Airmass (Kasten & Young 1989) */
export function airmass(altDeg: number) {
  if (altDeg <= -1) return 40;
  const h = Math.max(altDeg, 0);
  return 1 / (Math.sin(h * D2R) + 0.50572 * Math.pow(h + 6.07995, -1.6364));
}

/** V-band extinction coefficient (mag/airmass) from elevation, aerosols and humidity */
export function extinctionK(elevM: number, aod?: number | null, rh?: number | null) {
  const rayleigh = 0.1451 * Math.exp(-elevM / 7996);
  const ozone = 0.016;
  const aer = aod != null ? 1.0857 * aod * 0.8 : 0.12 * Math.exp(-elevM / 1500);
  const wet = rh != null ? Math.max(0, (rh - 60) / 40) * 0.05 : 0;
  return rayleigh + ozone + aer + wet;
}

/** Twilight contribution at zenith (mag/arcsec²) for a solar altitude */
export function twilightMag(sunAlt: number) {
  if (sunAlt <= -18.5) return 99;
  // measured SQM twilight curve, sky brightness contributed by the Sun only
  const pts: [number, number][] = [[-18.5, 25], [-18, 23.6], [-16, 22.0], [-14, 20.6], [-12, 19.0], [-10, 17.2], [-8, 15.2], [-6, 13.0], [-4, 10.8], [-2, 8.8], [0, 7.3], [5, 5.5], [20, 3.8], [90, 3.0]];
  for (let i = 1; i < pts.length; i++) if (sunAlt <= pts[i][0]) {
    const [a0, m0] = pts[i - 1], [a1, m1] = pts[i];
    return lerp(m0, m1, (sunAlt - a0) / (a1 - a0));
  }
  return 3;
}

/** Moonlight at a sky position (nanoLamberts), Krisciunas & Schaefer 1991 */
export function moonlightNL(phaseAngleDeg: number, rhoDeg: number, zTargetDeg: number, zMoonDeg: number, k: number) {
  if (zMoonDeg > 90) return 0;
  const a = Math.abs(phaseAngleDeg);
  const I = 10 ** (-0.4 * (3.84 + 0.026 * a + 4e-9 * a ** 4));
  const rho = Math.max(rhoDeg, 0.5);
  const f = 10 ** 5.36 * (1.06 + Math.cos(rho * D2R) ** 2) + 10 ** (6.15 - rho / 40);
  const X = (z: number) => 1 / Math.sqrt(1 - 0.96 * Math.sin(Math.min(z, 89.9) * D2R) ** 2);
  return f * I * 10 ** (-0.4 * k * X(zMoonDeg)) * (1 - 10 ** (-0.4 * k * X(Math.min(zTargetDeg, 89.9))));
}

export interface SkyContext {
  sqmSite: number; // artificial + natural zenith, moonless, astronomical night (from the light-pollution grid)
  sunAlt: number;
  moonAlt: number; moonAz: number; moonPhaseAngle: number; moonIllum: number;
  k: number; // extinction coefficient
  cloud: number; // 0..1 total cover
  seeing: number; // arcsec
}

/** Sky surface brightness towards (alt, az), V mag/arcsec² */
export function skyBrightnessAt(ctx: SkyContext, alt: number, az: number) {
  const z = 90 - Math.max(alt, 0);
  // light pollution & airglow brighten toward the horizon (van Rhijn-ish gradient, ~1 mag at 15°)
  const X = Math.min(airmass(Math.max(alt, 3)), 12);
  const lp = ctx.sqmSite - 2.5 * Math.log10(lerp(1, X, 0.62));
  let nl = magToNL(lp);
  const tw = twilightMag(ctx.sunAlt);
  if (tw < 90) nl += magToNL(tw - 2.5 * Math.log10(lerp(1, X, 0.4)));
  if (ctx.moonAlt > -1) {
    const ma = ctx.moonAlt * D2R, ta = alt * D2R, dAz = (ctx.moonAz - az) * D2R;
    const cosR = Math.sin(ma) * Math.sin(ta) + Math.cos(ma) * Math.cos(ta) * Math.cos(dAz);
    const rho = Math.acos(clamp(cosR, -1, 1)) / D2R;
    nl += moonlightNL(ctx.moonPhaseAngle, rho, z, 90 - ctx.moonAlt, ctx.k);
  }
  return nlToMag(nl);
}
export const zenithSky = (ctx: SkyContext) => skyBrightnessAt(ctx, 90, 0);

/** Short words for a seeing value */
export function seeingWords(arcsec: number) {
  if (arcsec < 0.9) return 'Excellent'; if (arcsec < 1.4) return 'Good'; if (arcsec < 2.0) return 'Average'; if (arcsec < 3.0) return 'Poor'; return 'Bad';
}
export function transparencyWords(k: number) {
  if (k < 0.17) return 'Excellent'; if (k < 0.22) return 'Good'; if (k < 0.3) return 'Average'; if (k < 0.4) return 'Hazy'; return 'Poor';
}

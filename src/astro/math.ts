// Small numeric helpers shared by the sky and cosmos views. Angles in degrees unless named *Rad.
export const D2R = Math.PI / 180;
export const R2D = 180 / Math.PI;
export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const wrap360 = (x: number) => ((x % 360) + 360) % 360;
export const wrap180 = (x: number) => { const w = wrap360(x); return w > 180 ? w - 360 : w; };

export type V3 = [number, number, number];
/** unit vector for equatorial RA/Dec (deg) in the J2000 frame (x → RA 0h, z → north pole) */
export function radec2vec(raDeg: number, decDeg: number): V3 {
  const ra = raDeg * D2R, de = decDeg * D2R, c = Math.cos(de);
  return [c * Math.cos(ra), c * Math.sin(ra), Math.sin(de)];
}
export function vec2radec(v: V3): { ra: number; dec: number } {
  const r = Math.hypot(v[0], v[1], v[2]);
  return { ra: wrap360(Math.atan2(v[1], v[0]) * R2D), dec: Math.asin(clamp(v[2] / r, -1, 1)) * R2D };
}
/** 3x3 matrix stored row-major: out = M · v */
export type M3 = number[];
export function mulMV(m: M3, v: V3): V3 {
  return [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
}
export function transpose(m: M3): M3 { return [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]; }
export function mulMM(a: M3, b: M3): M3 {
  const o = new Array(9).fill(0);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
  return o;
}
/** J2000 equatorial → galactic (IAU 1958 / Hipparcos definition) */
export const EQ2GAL: M3 = [
  -0.0548755604162154, -0.8734370902348850, -0.4838350155487132,
  0.4941094278755837, -0.4448296299600112, 0.7469822444972189,
  -0.8676661490190047, -0.1980763734312015, 0.4559837761750669,
];
export const GAL2EQ = transpose(EQ2GAL);
/** J2000 equatorial → ecliptic (mean obliquity 23.4392911°) */
const EPS = 23.4392911 * D2R;
export const EQ2ECL: M3 = [1, 0, 0, 0, Math.cos(EPS), Math.sin(EPS), 0, -Math.sin(EPS), Math.cos(EPS)];
export const ECL2EQ = transpose(EQ2ECL);

export function angSep(a: V3, b: V3) { return Math.acos(clamp(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], -1, 1)) * R2D; }

/** B-V colour index → linear-ish sRGB, via Ballesteros' temperature and a blackbody fit */
export function bvToRgb(bv: number): V3 {
  const t = 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62));
  // Tanner Helland blackbody approximation, normalised so the brightest channel is 1
  const k = t / 100;
  let r: number, g: number, b: number;
  if (k <= 66) { r = 255; g = 99.4708025861 * Math.log(k) - 161.1195681661; b = k <= 19 ? 0 : 138.5177312231 * Math.log(k - 10) - 305.0447927307; }
  else { r = 329.698727446 * Math.pow(k - 60, -0.1332047592); g = 288.1221695283 * Math.pow(k - 60, -0.0755148492); b = 255; }
  r = clamp(r, 0, 255) / 255; g = clamp(g, 0, 255) / 255; b = clamp(b, 0, 255) / 255;
  const m = Math.max(r, g, b);
  return [r / m, g / m, b / m];
}

export function fmtAngle(deg: number, digits = 0) {
  const s = deg < 0 ? '−' : '';
  const a = Math.abs(deg);
  let d = Math.floor(a), m = Math.floor((a - d) * 60), sec = (a - d - m / 60) * 3600;
  if (+sec.toFixed(digits) >= 60) { sec = 0; m += 1; } if (m >= 60) { m = 0; d += 1; }
  return `${s}${d}° ${String(m).padStart(2, '0')}′ ${sec.toFixed(digits).padStart(digits ? 3 + digits : 2, '0')}″`;
}
export function fmtRA(deg: number) {
  const h = wrap360(deg) / 15;
  let hh = Math.floor(h), mm = Math.floor((h - hh) * 60), ss = (h - hh - mm / 60) * 3600;
  if (+ss.toFixed(1) >= 60) { ss = 0; mm += 1; } if (mm >= 60) { mm = 0; hh = (hh + 1) % 24; }
  return `${String(hh).padStart(2, '0')}h ${String(mm).padStart(2, '0')}m ${ss.toFixed(1).padStart(4, '0')}s`;
}
export function fmtSize(arcmin?: number) {
  if (!arcmin) return '—';
  if (arcmin >= 60) return `${(arcmin / 60).toFixed(arcmin >= 600 ? 0 : 1)}°`;
  if (arcmin >= 1) return `${arcmin.toFixed(arcmin >= 10 ? 0 : 1)}′`;
  return `${(arcmin * 60).toFixed(0)}″`;
}
export const AZ_NAMES = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
export const azName = (az: number) => AZ_NAMES[Math.round(wrap360(az) / 22.5) % 16];

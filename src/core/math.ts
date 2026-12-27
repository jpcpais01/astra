// Small numeric helpers shared by every part of the app. Angles in degrees unless named *Rad.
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

export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const asVec = (v: { x: number; y: number; z: number }): V3 => [v.x, v.y, v.z];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const length = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const normalize = (a: V3) => mul(a, 1 / length(a));

export interface AltAz { alt: number; az: number }
/** Horizontal vector (x north, y west, z zenith) to altitude and azimuth (north through east) */
export const horToAltAz = (h: V3): AltAz => ({ alt: Math.asin(clamp(h[2], -1, 1)) * R2D, az: wrap360(Math.atan2(-h[1], h[0]) * R2D) });

// ---- saying numbers
/** Fixed digits, and never "-0" */
export function fmt(x: number, digits = 0) { const s = x.toFixed(digits); return /^-0(\.0*)?$/.test(s) ? s.slice(1) : s; }
const two = (n: number) => String(n).padStart(2, '0');
export function fmtDec(deg: number) {
  const t = Math.round(Math.abs(deg) * 3600);
  return `${deg < 0 ? '−' : '+'}${Math.floor(t / 3600)}° ${two(Math.floor(t / 60) % 60)}′ ${two(t % 60)}″`;
}
export function fmtRa(deg: number) {
  const t = Math.round((wrap360(deg) / 15) * 36000) % (24 * 36000);
  return `${two(Math.floor(t / 36000))}h ${two(Math.floor(t / 600) % 60)}m ${two(Math.floor(t / 10) % 60)}.${t % 10}s`;
}
/** Angular size from arcminutes */
export function fmtSize(arcmin?: number | null) {
  if (arcmin == null || arcmin <= 0) return '—';
  if (arcmin >= 600) return `${fmt(arcmin / 60)}°`;
  if (arcmin >= 60) return `${fmt(arcmin / 60, 1)}°`;
  if (arcmin >= 10) return `${fmt(arcmin)}′`;
  if (arcmin >= 1) return `${fmt(arcmin, 1)}′`;
  return `${fmt(arcmin * 60)}″`;
}
export function fmtHours(h: number) {
  const m = Math.round(h * 60);
  return m <= 0 ? '0 h' : m < 60 ? `${m} min` : m % 60 === 0 ? `${m / 60} h` : `${Math.floor(m / 60)} h ${two(m % 60)}`;
}
export const AZ_NAMES = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
export const azName = (az: number) => AZ_NAMES[Math.round(wrap360(az) / 22.5) % 16];

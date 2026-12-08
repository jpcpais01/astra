// Procedural Milky Way: a barred spiral built on the measured layout (Reid et al. 2019 arm geometry, simplified to
// four log-spiral arms with ~12.5° pitch; bar ~5 kpc at 27° to the Sun–centre line; Sun 8.18 kpc out in the Orion spur).
// Coordinates are galactocentric parsecs with the axes of the heliocentric galactic frame: x toward the centre as seen
// from the Sun, y toward l = 90°, z toward the north galactic pole. The Sun sits at (-8178, 0, 21).
import * as THREE from 'three';
import { makeNoise2, rng } from './noise';

export const SUN_GC: [number, number, number] = [-8178, 0, 20.8];
export const MW = { K: Math.tan(12.5 * Math.PI / 180), R0: 7.0, arms: 4, armW: [0.65, 1.0, 0.6, 1.0], barLen: 4.2, barAng: Math.atan2(0.454, -0.891), scaleLen: 3.0, rMax: 16 };

/** arm proximity in kpc (same maths as DISC_FRAG) → {arm strength, core strength, dust strength} */
export function armField(x: number, y: number, g = MW) {
  const r = Math.hypot(x, y), th = Math.atan2(y, x);
  const lr = Math.log(Math.max(r, 0.05) / g.R0) / g.K;
  let arms = 0, core = 0, dust = 0;
  for (let j = 0; j < g.arms; j++) {
    const th0 = Math.PI + j * 2 * Math.PI / g.arms;
    const s = lr - (th - th0);
    const dth = s - 2 * Math.PI * Math.floor(s / (2 * Math.PI) + 0.5);
    const dist = dth * r * g.K * 0.97;
    const w = g.armW[j], wid = 0.38 + 0.03 * r;
    arms += w * Math.exp(-dist * dist / (wid * wid));
    core += w * Math.exp(-dist * dist / (wid * wid * 0.35));
    const dd = dist + wid * 0.55;
    dust += w * Math.exp(-dd * dd / (wid * wid * 0.18));
  }
  const start = smooth(g.barLen * 0.7, g.barLen * 1.3, r);
  // the local Orion spur: a short arm segment through the Sun
  const sx = x + 8.178, sy = y;
  const spurAlong = sx * -0.25 + sy * 0.97, spurAcross = sx * 0.97 + sy * 0.25;
  const spur = Math.exp(-(spurAcross * spurAcross) / 0.09 - (spurAlong * spurAlong) / 6) * 0.55;
  return { arms: arms * start + spur, core: core * start + spur * 0.6, dust: dust * start + spur * 0.4 };
}
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** radius for an exponential *surface* density (area-weighted: Gamma(2, L)), cut at the disc edge */
function discR(r: () => number, L: number) { for (;;) { const R = -L * Math.log(Math.max(r(), 1e-9) * Math.max(r(), 1e-9)); if (R < MW.rMax) return R; } }

function gauss(r: () => number) { let u = 0, v = 0; while (u === 0) u = r(); while (v === 0) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

export interface PointSet { pos: Float32Array; size: Float32Array; color: Float32Array; count: number }
function set(n: number): PointSet { return { pos: new Float32Array(n * 3), size: new Float32Array(n), color: new Float32Array(n * 3), count: 0 }; }
function push(s: PointSet, x: number, y: number, z: number, size: number, r: number, g: number, b: number) {
  const i = s.count++; s.pos[i * 3] = x; s.pos[i * 3 + 1] = y; s.pos[i * 3 + 2] = z; s.size[i] = size; s.color[i * 3] = r; s.color[i * 3 + 1] = g; s.color[i * 3 + 2] = b;
}

export function buildMilkyWay(scale = 1) {
  const r = rng(42), noise = makeNoise2(5);
  const clouds = set(Math.round(150000 * scale)), stars = set(Math.round(140000 * scale)), hii = set(3000), dust = set(Math.round(110000 * scale));
  const L = MW.scaleLen;
  // disc star clouds, biased into the arms
  while (clouds.count < clouds.pos.length / 3 - 22000 * scale) {
    const R = discR(r, L), th = r() * Math.PI * 2;
    const x = R * Math.cos(th), y = R * Math.sin(th);
    const f = armField(x, y);
    const clump = noise(x * 0.9 + 20, y * 0.9 + 20);
    if (r() > 0.14 + 0.86 * Math.min(1, f.arms * (0.5 + clump))) continue;
    const young = Math.min(1, f.core * 1.2);
    const h = 0.05 + 0.22 * (1 - young);
    const z = gauss(r) * h * (R > 9 ? 1 + (R - 9) * 0.12 : 1);
    const c = young;
    const I = 0.0105 * (0.7 + 0.6 * r());
    push(clouds, x * 1000, y * 1000, z * 1000, 110 + 160 * r(), I * (1.0 - 0.38 * c), I * (0.86 - 0.08 * c), I * (0.68 + 0.34 * c));
  }
  // bar + bulge (old, warm)
  const cb = Math.cos(MW.barAng), sb = Math.sin(MW.barAng);
  while (clouds.count < clouds.pos.length / 3) {
    let a: number, b: number, z: number;
    if (r() < 0.55) { a = gauss(r) * 1.55; b = gauss(r) * 0.52; z = gauss(r) * 0.36; }
    else { const rr = Math.abs(gauss(r)) * 0.55; const u = r() * 2 - 1, ph = r() * Math.PI * 2, s = Math.sqrt(1 - u * u); a = rr * s * Math.cos(ph); b = rr * s * Math.sin(ph); z = rr * u * 0.75; }
    const x = a * cb - b * sb, y = a * sb + b * cb;
    const I = 0.005 * (0.7 + 0.6 * r());
    push(clouds, x * 1000, y * 1000, z * 1000, 120 + 120 * r(), I * 1.0, I * 0.78, I * 0.52);
  }
  // resolved bright stars: give crisp sparkle when diving in
  while (stars.count < stars.pos.length / 3) {
    const R = discR(r, L), th = r() * Math.PI * 2;
    const x = R * Math.cos(th), y = R * Math.sin(th);
    const f = armField(x, y);
    if (r() > 0.1 + 0.9 * Math.min(1, f.arms)) continue;
    const z = gauss(r) * 0.12;
    const blue = f.core > 0.4 && r() < 0.7;
    const I = 0.5 + 2.5 * Math.pow(r(), 3);
    if (blue) push(stars, x * 1000, y * 1000, z * 1000, 4, I * 0.7, I * 0.82, I * 1.0);
    else push(stars, x * 1000, y * 1000, z * 1000, 4, I * 1.0, I * 0.82, I * 0.6);
  }
  // HII regions: pink knots strung along arm cores
  while (hii.count < hii.pos.length / 3) {
    const R = 3 + r() * 11, th = r() * Math.PI * 2;
    const x = R * Math.cos(th), y = R * Math.sin(th);
    const f = armField(x, y);
    if (r() > f.core * 0.9 || noise(x * 2.2, y * 2.2) < 0.45) continue;
    const I = 0.025 + 0.05 * r();
    push(hii, x * 1000, y * 1000, gauss(r) * 40, 40 + 90 * r(), I * 1.0, I * 0.3, I * 0.48);
  }
  // dust: dark lanes on the inner edges of the arms and a thin mid-plane layer
  while (dust.count < dust.pos.length / 3) {
    const R = 0.8 + discR(r, L) * 0.95, th = r() * Math.PI * 2;
    const x = R * Math.cos(th), y = R * Math.sin(th);
    const f = armField(x, y);
    if (r() > 0.12 + 0.88 * Math.min(1, f.dust * (0.4 + noise(x * 1.3 + 7, y * 1.3 + 7)))) continue;
    push(dust, x * 1000, y * 1000, gauss(r) * 45, 60 + 110 * r(), 0.075 + 0.06 * r(), 0, 0);
  }
  return { clouds, stars, hii, dust };
}

/** Plummer-sphere globular cluster, truncated at the tidal radius (pc) */
export function buildGlobular(n: number, rc: number, rt: number, seed: number, tint: [number, number, number]): PointSet {
  const r = rng(seed), s = set(n);
  while (s.count < n) {
    const u = Math.max(1e-6, r());
    const rad = rc / Math.sqrt(Math.pow(u, -2 / 3) - 1);
    if (rad > rt) continue;
    const z = r() * 2 - 1, ph = r() * Math.PI * 2, q = Math.sqrt(1 - z * z);
    const I = 0.25 + 1.6 * Math.pow(r(), 6);
    const red = r() < 0.25;
    push(s, rad * q * Math.cos(ph), rad * q * Math.sin(ph), rad * z, 0.5, I * tint[0], I * tint[1] * (red ? 0.8 : 1), I * tint[2] * (red ? 0.6 : 1));
  }
  return s;
}

/** irregular dwarf (SMC): clumpy bluish ellipsoid, kpc-scale, in pc */
export function buildDwarf(n: number, sizePc: number, seed: number): PointSet {
  const r = rng(seed), s = set(n);
  while (s.count < n) {
    const x = gauss(r) * sizePc * 0.28, y = gauss(r) * sizePc * 0.16, z = gauss(r) * sizePc * 0.12;
    const young = r() < 0.35;
    const I = young ? 0.03 : 0.018;
    push(s, x, y, z, young ? 60 : 110, I * (young ? 0.75 : 1), I * (young ? 0.85 : 0.86), I * (young ? 1 : 0.72));
  }
  return s;
}

export function pointsGeometry(s: PointSet) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(s.pos.subarray(0, s.count * 3), 3));
  g.setAttribute('aSize', new THREE.BufferAttribute(s.size.subarray(0, s.count), 1));
  g.setAttribute('aColor', new THREE.BufferAttribute(s.color.subarray(0, s.count * 3), 3));
  g.computeBoundingSphere();
  return g;
}

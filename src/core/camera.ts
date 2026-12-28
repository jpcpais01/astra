// A pinhole view of the sky dome. World frame: x east, y up, z south.
import { AltAz, D2R, R2D, V3, add, clamp, cross, dot, mul, normalize, wrap360 } from './math';
import { refraction } from './ephemeris';

/** Horizontal (x north, y west, z zenith) to the world frame */
export const HOR2WORLD = [0, -1, 0, 0, 0, 1, -1, 0, 0];
export const altAzToWorld = (alt: number, az: number): V3 => [Math.sin(az * D2R) * Math.cos(alt * D2R), Math.sin(alt * D2R), -Math.cos(az * D2R) * Math.cos(alt * D2R)];
export const worldToAltAz = (v: V3): AltAz => ({ alt: Math.asin(clamp(v[1], -1, 1)) * R2D, az: wrap360(Math.atan2(v[0], -v[2]) * R2D) });
/** Lifts a true direction to where refraction shows it */
export function refracted(w: V3): V3 {
  const alt = Math.asin(clamp(w[1], -1, 1)) * R2D, a = (alt + refraction(alt)) * D2R, h = Math.max(Math.hypot(w[0], w[2]), 1e-9);
  return [(w[0] / h) * Math.cos(a), Math.sin(a), (w[2] / h) * Math.cos(a)];
}

/** `fov` is vertical, in degrees; pixels run right and down from the top left */
export class SkyCamera {
  readonly tanY: number; readonly tanX: number; readonly pxPerDeg: number;
  constructor(readonly width: number, readonly height: number, readonly fov: number, readonly right: V3, readonly up: V3, readonly fwd: V3) {
    this.tanY = Math.tan((fov * D2R) / 2); this.tanX = (this.tanY * width) / height; this.pxPerDeg = (height / 2 / this.tanY) * D2R;
  }
  static looking(w: number, h: number, fov: number, alt: number, az: number) {
    const f = altAzToWorld(alt, az), r: V3 = [Math.cos(az * D2R), 0, Math.sin(az * D2R)];
    return new SkyCamera(w, h, fov, r, cross(r, f), f);
  }
  project(w: V3): { x: number; y: number } | null {
    const z = dot(w, this.fwd);
    if (z < 0.02) return null;
    return { x: ((1 + dot(w, this.right) / z / this.tanX) / 2) * this.width, y: ((1 - dot(w, this.up) / z / this.tanY) / 2) * this.height };
  }
  unproject(x: number, y: number): V3 { return normalize(add(add(this.fwd, mul(this.right, ((2 * x) / this.width - 1) * this.tanX)), mul(this.up, (1 - (2 * y) / this.height) * this.tanY))); }
  /** column-major view-projection for the GPU */
  viewProjection(): Float32Array {
    const n = 0.01, f = 10, a = -(f + n) / (f - n), b = (-2 * f * n) / (f - n), o = new Float32Array(16);
    for (let i = 0; i < 3; i++) { o[i * 4] = this.right[i] / this.tanX; o[i * 4 + 1] = this.up[i] / this.tanY; o[i * 4 + 2] = -a * this.fwd[i]; o[i * 4 + 3] = this.fwd[i]; }
    o[14] = b;
    return o;
  }
}

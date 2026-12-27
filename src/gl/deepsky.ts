// Deep-sky objects as patches of real surface brightness, built from catalogue magnitude, size and orientation.
import type { Target } from '../core/catalog';
import { D2R, V3, add, cross, mul } from '../core/math';

const TYPES: Record<string, number> = { galaxy: 0, 'galaxy-group': 0, globular: 1, nebula: 2, 'cluster+neb': 2, reflection: 3, planetary: 4, remnant: 5 };
// the profile's integral over the unit ellipse, so the patch carries the catalogue flux, and how far it is drawn
const NORM = [0.84, 0.12, 0.62, 0.62, 2, 0.3], EXTENT = [1.7, 1.25, 1.35, 1.35, 1.15, 1.25], DEFAULT_MAG = [null, 7.5, 7.5, 9, 11, 8];
const NL_PER_FLUX = 34.08 * Math.exp(20.7233);
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];

function magOf(t: Target, type: number): number | null {
  // a cluster's magnitude is mostly its stars, which are already drawn
  const v = t.mag ?? DEFAULT_MAG[type];
  return v == null ? null : v + (t.type === 'cluster+neb' && !/nebula/i.test(t.name) ? 3 : 0);
}
/** whether it is drawn as light in the sky, and so can be tapped there */
export function glows(t: Target): boolean {
  const type = TYPES[t.type]; if (type === undefined) return false;
  const v = magOf(t, type); if (v == null) return false;
  return t.a != null && v <= 12.5 && !(type === 0 && v > 11.5 && t.messier == null);
}
export const GLOW_LAYOUT: [string, number][] = [['position', 3], ['aUV', 2], ['aInfo', 3], ['aAxes', 2]];
/** Six corners for each of the `drawn` objects, in the same order */
export function glowVertices(drawn: Target[]): Float32Array {
  const out = new Float32Array(drawn.length * 60); let o = 0;
  drawn.forEach((t, n) => {
    const type = TYPES[t.type], a = Math.max(t.a!, 0.2) / 2, b = Math.max(t.b ?? t.a!, 0.2) / 2; // semi-axes, arcmin
    const peak = (NL_PER_FLUX * 10 ** (-0.4 * magOf(t, type)!)) / (a * 60 * b * 60 * NORM[type]);
    const c = t.vec, east: V3 = [-Math.sin(t.ra * D2R), Math.cos(t.ra * D2R), 0], north = cross(c, east), pa = (t.pa ?? 0) * D2R;
    const u = add(mul(north, Math.cos(pa)), east, Math.sin(pa)), w = add(mul(east, Math.cos(pa)), north, -Math.sin(pa));
    const e = EXTENT[type], ar = (a / 60) * D2R * e, br = (b / 60) * D2R * e, seed = (n * 0.6180339) % 1;
    for (const [x, y] of CORNERS) { out.set([...add(add(c, u, x * ar), w, y * br), x * e, y * e, peak, type, seed, a / 60, b / 60], o); o += 10; }
  });
  return out;
}

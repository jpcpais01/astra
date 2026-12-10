// Runtime catalogues built by scripts/build_data.py.
import { radec2vec } from '../astro/math';
import type { Target } from '../astro/quality';

export interface StarData {
  count: number;
  dir: Float32Array; // unit vectors, J2000 equatorial (x,y,z)
  dist: Float32Array; // parsecs, -1 unknown
  mag: Float32Array; ci: Float32Array;
}
export interface StarName { i: number; n?: string; b?: string; hip?: number; sp?: string; d?: number; m: number; M?: number; L?: number; c?: string }
export interface DSO { id: string; t: string; ra: number; de: number; c: string; m?: number; n?: string; v?: number; a?: number; b?: number; pa?: number; sb?: number; h?: string }
export interface Constellation { n: string; g: string; ra: number; de: number; r: number; l: [number, number][][] }
export type City = [string, string, number, number, number];

let starsP: Promise<StarData> | null = null;
export function loadStars() {
  return (starsP ??= fetch('/data/stars.bin').then((r) => r.arrayBuffer()).then((buf) => {
    const dv = new DataView(buf);
    const n = dv.getUint32(8, true);
    const dir = new Float32Array(n * 3), dist = new Float32Array(n), mag = new Float32Array(n), ci = new Float32Array(n);
    let o = 12;
    for (let i = 0; i < n; i++, o += 20) {
      dir[i * 3] = dv.getFloat32(o, true); dir[i * 3 + 1] = dv.getFloat32(o + 4, true); dir[i * 3 + 2] = dv.getFloat32(o + 8, true);
      dist[i] = dv.getFloat32(o + 12, true); mag[i] = dv.getInt16(o + 16, true) / 1000; ci[i] = dv.getInt16(o + 18, true) / 1000;
    }
    return { count: n, dir, dist, mag, ci };
  }));
}
let namesP: Promise<StarName[]> | null = null;
export const loadStarNames = () => (namesP ??= fetch('/data/stars.json').then((r) => r.json()));
let dsoP: Promise<DSO[]> | null = null;
export const loadDSO = () => (dsoP ??= fetch('/data/dso.json').then((r) => r.json()));
let constP: Promise<Record<string, Constellation>> | null = null;
export const loadConstellations = () => (constP ??= fetch('/data/const.json').then((r) => r.json()));
let citiesP: Promise<City[]> | null = null;
export const loadCities = () => (citiesP ??= fetch('/data/cities.json').then((r) => r.json()));

export const DSO_TYPE_NAMES: Record<string, string> = {
  galaxy: 'Galaxy', 'galaxy-group': 'Galaxy group', globular: 'Globular cluster', open: 'Open cluster', 'cluster+neb': 'Cluster with nebula',
  planetary: 'Planetary nebula', nebula: 'Emission nebula', reflection: 'Reflection nebula', remnant: 'Supernova remnant', dark: 'Dark nebula',
  asterism: 'Asterism', double: 'Double star', star: 'Star', nova: 'Nova', other: 'Object',
};

export function dsoTarget(d: DSO): Target {
  const title = d.m ? `M${d.m}` : d.id;
  return {
    key: `dso:${d.id}`, kind: 'dso', name: d.n ? d.n : title, sub: d.n ? (d.m ? `M${d.m} · ${d.id}` : d.id) : (d.m ? d.id : ''), type: d.t,
    ra: d.ra, dec: d.de, vec: radec2vec(d.ra, d.de), mag: d.v ?? null, a: d.a, b: d.b, pa: d.pa, sb: d.sb ?? null,
    messier: d.m, con: d.c, common: d.n, ngc: d.id,
  };
}

export function starTarget(s: StarName, data: StarData): Target {
  const i = s.i;
  const v: [number, number, number] = [data.dir[i * 3], data.dir[i * 3 + 1], data.dir[i * 3 + 2]];
  const ra = ((Math.atan2(v[1], v[0]) * 180) / Math.PI + 360) % 360, dec = (Math.asin(v[2]) * 180) / Math.PI;
  return { key: `star:${i}`, kind: 'star', name: s.n || s.b || `HIP ${s.hip}`, sub: [s.n ? s.b : null, s.sp].filter(Boolean).join(' · '), type: 'star', ra, dec, vec: v, mag: s.m, con: s.c };
}

/** Fold accents and case for search */
export const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

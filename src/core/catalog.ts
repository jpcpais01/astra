// The runtime catalogues built by scripts/build_data.py (shared with the Android app), and everything that can be observed.
import { AltAz, D2R, R2D, V3, angSep, clamp, fmt, radec2vec, wrap360 } from './math';
import type { Body } from './ephemeris';
import { EXTRA, HIDDEN, SHOWPIECES } from './showpieces';
export type { AltAz };

export interface StarData {
  count: number; /** x, y, z per star, J2000 */ dir: Float32Array; /** parsecs, -1 unknown */ dist: Float32Array; mag: Float32Array; ci: Float32Array;
}
export interface StarName { i: number; n?: string; b?: string; hip?: number; sp?: string; /** parsecs */ d?: number; m: number; M?: number; L?: number; c?: string }
interface DSO { id: string; t: string; ra: number; de: number; c: string; m?: number; n?: string; v?: number; a?: number; b?: number; pa?: number; sb?: number }
export interface Constellation { name: string; vec: V3; rank: number; lines: V3[][] }
export interface City { name: string; country: string; lat: number; lon: number; fold: string }

export type Kind = 'planet' | 'moon' | 'dso' | 'star';
export interface Target {
  key: string; kind: Kind; name: string; /** other designations */ alias: string; type: string; ra: number; dec: number; vec: V3; mag: number | null;
  /** arcmin */ a?: number; b?: number; pa?: number; sb?: number; /** planets, arcsec */ diam?: number; messier?: number; con?: string; common: boolean;
  body?: Body; star?: StarName; /** see showpieces.ts */ tier: number; fold: string;
}

export const TYPE_NAMES: Record<string, string> = {
  galaxy: 'Galaxy', 'galaxy-group': 'Galaxy group', globular: 'Globular cluster', open: 'Star cluster', 'cluster+neb': 'Nebula',
  planetary: 'Planetary nebula', nebula: 'Nebula', reflection: 'Nebula', remnant: 'Supernova remnant', dark: 'Dark nebula',
  asterism: 'Asterism', double: 'Double star', star: 'Star', planet: 'Planet', moon: 'Moon',
};
export const typeName = (t: Target) => TYPE_NAMES[t.type] ?? 'Object';
/** Folds accents, case and spacing for search */
export const fold = (s: string) => s.normalize('NFD').replace(/\p{Mn}+/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

export const starVec = (s: StarData, i: number): V3 => [s.dir[i * 3], s.dir[i * 3 + 1], s.dir[i * 3 + 2]];
/** Number of stars brighter than a magnitude (the list is sorted, brightest first) */
export function brighterThan(s: StarData, m: number) {
  let lo = 0, hi = s.count;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (s.mag[mid] < m) lo = mid + 1; else hi = mid; }
  return lo;
}
/** The best match for a tap: near the direction, favouring brighter stars */
export function nearestStar(s: StarData, eq: V3, radiusDeg: number, limit: number): number | null {
  let best: number | null = null, score = Infinity;
  const cosR = Math.cos(radiusDeg * D2R);
  for (let i = 0, n = brighterThan(s, limit); i < n; i++) {
    if (s.dir[i * 3] * eq[0] + s.dir[i * 3 + 1] * eq[1] + s.dir[i * 3 + 2] * eq[2] < cosR) continue;
    const v = (angSep(starVec(s, i), eq) / radiusDeg) * 2.5 + s.mag[i];
    if (v < score) { score = v; best = i; }
  }
  return best;
}

function parseStars(buf: ArrayBuffer): StarData {
  const v = new DataView(buf), n = v.getUint32(8, true);
  const s = { count: n, dir: new Float32Array(n * 3), dist: new Float32Array(n), mag: new Float32Array(n), ci: new Float32Array(n) };
  for (let i = 0, o = 12; i < n; i++, o += 20) {
    for (let k = 0; k < 3; k++) s.dir[i * 3 + k] = v.getFloat32(o + 4 * k, true);
    s.dist[i] = v.getFloat32(o + 12, true); s.mag[i] = v.getInt16(o + 16, true) / 1000; s.ci[i] = v.getInt16(o + 18, true) / 1000;
  }
  return s;
}
function parseDsos(list: DSO[]): Target[] {
  const main = list.filter((o) => !HIDDEN.has(o.id)).map((o): Target => {
    const e = SHOWPIECES.get(o.id), common = e?.name ?? o.n, title = common ?? (o.m ? `M${o.m}` : o.id), a = e?.a ?? o.a;
    return {
      key: `dso:${o.id}`, kind: 'dso', name: title, alias: [o.m && `M${o.m}`, o.m && o.id.startsWith('Mel') ? null : o.id.replace(/^(C|B|M|H|Mel)0+/, '$1')].filter((x) => x && x !== title).join(' · '), type: e?.type ?? o.t, ra: o.ra, dec: o.de, vec: radec2vec(o.ra, o.de),
      mag: e?.mag ?? o.v ?? null, a, b: e?.b ?? (o.b != null && (a == null || o.b <= a) ? o.b : undefined), pa: o.id === 'C014' ? 90 : o.pa ?? undefined, sb: o.sb ?? undefined,
      messier: o.m, con: o.c || undefined, common: common != null, tier: e?.tier ?? 0, fold: fold([common, o.n, o.m && `M${o.m} | Messier ${o.m}`, o.id].filter(Boolean).join(' | ')),
    };
  });
  const have = new Set(main.map((t) => t.key));
  for (const [id, name, ra, dec, mag, a, b, con] of EXTRA) if (!have.has(`dso:${id}`)) main.push({ key: `dso:${id}`, kind: 'dso', name, alias: id, type: 'nebula', ra, dec, vec: radec2vec(ra, dec), mag, a, b, con, common: true, tier: 2, fold: fold(`${name} | ${id}`) });
  return main;
}

export class Catalog {
  readonly namedStars: StarName[];
  /** Fixed objects worth planning for: every deep-sky object and the bright named stars */ readonly planned: Target[];
  private nameByIndex: Map<number, StarName>;
  private byKey: Map<string, Target>;
  constructor(readonly stars: StarData, readonly starNames: StarName[], readonly constellations: Map<string, Constellation>, readonly dsos: Target[]) {
    this.namedStars = starNames.filter((s) => s.n);
    this.nameByIndex = new Map(starNames.map((s) => [s.i, s]));
    const named = this.namedStars.map((s) => this.star(s.i));
    this.planned = [...dsos, ...named.filter((t) => t.star!.m < 3.2)];
    this.byKey = new Map([...dsos, ...named].map((t) => [t.key, t]));
  }
  star(i: number): Target {
    const v = starVec(this.stars, i), n = this.nameByIndex.get(i), name = n?.n || n?.b || `Star, ${fmt(this.stars.mag[i], 1)} mag`;
    return {
      key: `star:${i}`, kind: 'star', name, alias: n?.n ? n.b ?? '' : '', type: 'star', ra: wrap360(Math.atan2(v[1], v[0]) * R2D), dec: Math.asin(clamp(v[2], -1, 1)) * R2D, vec: v,
      mag: this.stars.mag[i], con: n?.c, common: !!n?.n, star: n, tier: 0, fold: fold(`${name} ${n?.b ?? ''}`),
    };
  }
  fixed(key: string): Target | undefined {
    const t = this.byKey.get(key); if (t) return t;
    const m = /^star:(\d+)$/.exec(key);
    return m && +m[1] < this.stars.count ? this.star(+m[1]) : undefined;
  }
  search(query: string, limit = 60): Target[] {
    const q = fold(query); if (!q) return [];
    const tight = q.replaceAll(' ', ''), found: [Target, number][] = [];
    for (const t of this.byKey.values()) {
      const f = t.fold;
      const s = f.split('|').some((x) => x.trim() === q || x.replaceAll(' ', '') === tight) ? 0 : f.startsWith(q) ? 1 : f.includes(` ${q}`) || f.includes(`| ${q}`) ? 2
        : q.length > 2 && f.includes(q) ? 3 : q.length > 3 && f.replaceAll(' ', '').includes(tight) ? 4 : -1;
      if (s >= 0) found.push([t, s * 100 + (t.mag ?? 15) - (t.messier ? 5 : 0)]);
    }
    return found.sort((a, b) => a[1] - b[1]).slice(0, limit).map((x) => x[0]);
  }
}

const json = (n: string) => fetch(`/data/${n}`).then((r) => r.json());
const bytes = (n: string) => fetch(`/data/${n}`).then((r) => r.arrayBuffer());
export async function loadCatalog(): Promise<Catalog> {
  const [stars, names, con, dso] = await Promise.all([bytes('stars.bin'), json('stars.json'), json('const.json'), json('dso.json')]);
  const figures = new Map<string, Constellation>(Object.entries<any>(con).map(([k, c]) => [k, { name: c.n, vec: radec2vec(c.ra, c.de), rank: +c.r || 3, lines: c.l.map((l: [number, number][]) => l.map((p) => radec2vec(p[0], p[1]))) }]));
  return new Catalog(parseStars(stars), names, figures, parseDsos(dso));
}
export const loadLightPollution = () => bytes('lp.bin');
/** Largest city first */
export const loadCities = (): Promise<City[]> => json('cities.json').then((l: any[]) => l.map((c) => ({ name: c[0], country: c[1], lat: c[2], lon: c[3], fold: fold(c[0]) })));

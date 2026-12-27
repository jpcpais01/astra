// Observing weather from Open-Meteo (free, no key). Seeing is estimated from the 250 hPa jet stream and surface gusts.
import { clamp, fmt, lerp } from './math';
import type { Site } from './time';

export interface Hour {
  t: number; /** percent */ cloud: number; low: number; mid: number; high: number; /** °C */ temp: number; humidity: number; dew: number;
  /** km/h */ wind: number; gust: number; jet: number | null; /** percent */ rain: number | null; aod: number | null;
}
/** Estimated seeing, FWHM arcsec */
export const seeingOf = (h: Hour) => clamp((0.75 + 0.0085 * (h.jet ?? 90) + 0.025 * Math.max(0, h.gust - 15)) * (h.temp - h.dew < 2 ? 0.95 : 1), 0.6, 5);

export class Weather {
  constructor(readonly hours: Hour[], readonly elevation: number, readonly tz: string, readonly fetched: number) {}
  at(t: number): Hour | null {
    const h = this.hours;
    if (h.length < 2 || t < h[0].t || t > h[h.length - 1].t) return null;
    // by time, not by position: an hour may be missing from the forecast
    let lo = 0, hi = h.length - 2;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (h[m].t <= t) lo = m; else hi = m - 1; }
    const a = h[lo], b = h[lo + 1], f = clamp((t - a.t) / (b.t - a.t), 0, 1);
    const out = { t } as Hour;
    for (const k of ['cloud', 'low', 'mid', 'high', 'temp', 'humidity', 'dew', 'wind', 'gust'] as const) out[k] = lerp(a[k], b[k], f);
    for (const k of ['jet', 'rain', 'aod'] as const) { const x = a[k], y = b[k]; out[k] = x == null || y == null ? x ?? y : lerp(x, y, f); }
    return out;
  }
}

const HOURLY = 'temperature_2m,relative_humidity_2m,dew_point_2m,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,wind_speed_10m,wind_gusts_10m,precipitation_probability,wind_speed_250hPa';
const place = (s: Site) => `latitude=${fmt(s.lat, 3)}&longitude=${fmt(s.lon, 3)}&timezone=auto&timeformat=unixtime`;

function parse(j: any, aerosol: any, fetched: number): Weather {
  const h = j.hourly, aod = new Map<number, number>();
  aerosol?.hourly?.time?.forEach((t: number, i: number) => { const v = aerosol.hourly.aerosol_optical_depth?.[i]; if (v != null) aod.set(t, v); });
  const hours: Hour[] = [];
  h.time.forEach((t: number, i: number) => {
    const c = (k: string): number | null => h[k]?.[i] ?? null, cloud = c('cloud_cover');
    if (cloud == null) return;
    hours.push({
      t: t * 1000, cloud, low: c('cloud_cover_low') ?? 0, mid: c('cloud_cover_mid') ?? 0, high: c('cloud_cover_high') ?? 0, temp: c('temperature_2m') ?? 10, humidity: c('relative_humidity_2m') ?? 60,
      dew: c('dew_point_2m') ?? 0, wind: c('wind_speed_10m') ?? 0, gust: c('wind_gusts_10m') ?? 0, jet: c('wind_speed_250hPa'), rain: c('precipitation_probability'), aod: aod.get(t) ?? null,
    });
  });
  return new Weather(hours, j.elevation || 0, j.timezone || '', fetched);
}

// the last forecast for the few places used most recently, so opening the app doesn't wait for the network
const KEY = 'astra.weather';
type Saved = { at: string; t: number; w: { hours: Hour[]; elevation: number; tz: string } }[];
const saved = (): Saved => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };
const where = (s: Site) => `${fmt(s.lat, 2)},${fmt(s.lon, 2)}`;
/** The last forecast saved for a place, if it is recent enough to mean anything */
export function cachedWeather(s: Site): Weather | null {
  const c = saved().find((x) => x.at === where(s));
  return c && Date.now() - c.t < 3 * 86400000 ? new Weather(c.w.hours, c.w.elevation, c.w.tz, c.t) : null;
}
async function get(url: string) { const r = await fetch(url, { signal: AbortSignal.timeout(25000) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }
export async function fetchWeather(s: Site): Promise<Weather> {
  const aq = get(`https://air-quality-api.open-meteo.com/v1/air-quality?${place(s)}&hourly=aerosol_optical_depth&past_days=1&forecast_days=5`).catch(() => null);
  const w = parse(await get(`https://api.open-meteo.com/v1/forecast?${place(s)}&hourly=${HOURLY}&past_days=1&forecast_days=16`), await aq, Date.now());
  try { localStorage.setItem(KEY, JSON.stringify([{ at: where(s), t: w.fetched, w: { hours: w.hours, elevation: w.elevation, tz: w.tz } }, ...saved().filter((x) => x.at !== where(s))].slice(0, 4))); } catch { /* storage full or private */ }
  return w;
}

export interface Place { name: string; country?: string; admin1?: string; latitude: number; longitude: number; elevation?: number; timezone?: string }
/** Any place by name, for Astro */
export const searchPlaces = (q: string): Promise<Place[]> => get(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=5&language=en&format=json`).then((j) => j.results ?? []);

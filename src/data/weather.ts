// Weather for observing, from Open-Meteo (free, no key): forecast (16 days), archive (past), climatology (beyond).
// Seeing is estimated from the jet-stream wind at 250 hPa and surface wind; transparency from aerosol optical depth.
export interface Hour {
  t: number; // epoch ms
  cloud: number; low: number; mid: number; high: number; // %
  temp: number; rh: number; dew: number; wind: number; gust: number; jet: number | null; precip: number | null; vis: number | null;
  aod: number | null;
}
export interface Weather {
  source: 'forecast' | 'archive' | 'climatology';
  hours: Hour[]; elevation: number; tz: string; utcOffset: number; fetched: number; note?: string;
}

const HOURLY = 'temperature_2m,relative_humidity_2m,dew_point_2m,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,visibility,wind_speed_10m,wind_gusts_10m,precipitation_probability,wind_speed_250hPa';
const ARCHIVE_HOURLY = 'temperature_2m,relative_humidity_2m,dew_point_2m,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,wind_speed_10m,wind_gusts_10m';

const cache = new Map<string, Promise<Weather>>();
const ymd = (d: Date) => d.toISOString().slice(0, 10);

function parse(j: any, source: Weather['source'], aq?: any): Weather {
  const h = j.hourly;
  const aodMap = new Map<number, number>();
  if (aq?.hourly?.time) aq.hourly.time.forEach((t: number, i: number) => aq.hourly.aerosol_optical_depth[i] != null && aodMap.set(t * 1000, aq.hourly.aerosol_optical_depth[i]));
  const hours: Hour[] = h.time.map((t: number, i: number) => ({
    t: t * 1000,
    cloud: h.cloud_cover?.[i] ?? 0, low: h.cloud_cover_low?.[i] ?? 0, mid: h.cloud_cover_mid?.[i] ?? 0, high: h.cloud_cover_high?.[i] ?? 0,
    temp: h.temperature_2m?.[i] ?? 10, rh: h.relative_humidity_2m?.[i] ?? 60, dew: h.dew_point_2m?.[i] ?? 0,
    wind: h.wind_speed_10m?.[i] ?? 0, gust: h.wind_gusts_10m?.[i] ?? 0, jet: h.wind_speed_250hPa?.[i] ?? null,
    precip: h.precipitation_probability?.[i] ?? null, vis: h.visibility?.[i] ?? null, aod: aodMap.get(t * 1000) ?? null,
  }));
  return { source, hours, elevation: j.elevation ?? 0, tz: j.timezone ?? 'UTC', utcOffset: j.utc_offset_seconds ?? 0, fetched: Date.now() };
}

export function getWeather(lat: number, lon: number, date: Date): Promise<Weather> {
  const now = Date.now();
  const days = (date.getTime() - now) / 86400e3;
  const la = lat.toFixed(3), lo = lon.toFixed(3);
  let key: string, run: () => Promise<Weather>;
  if (days > -60 && days < 15.5) {
    key = `f:${la}:${lo}:${Math.floor(now / 1800e3)}`;
    run = async () => {
      const base = `latitude=${la}&longitude=${lo}&timezone=auto&timeformat=unixtime`;
      const [fc, aq] = await Promise.all([
        fetch(`https://api.open-meteo.com/v1/forecast?${base}&hourly=${HOURLY}&past_days=${days < -1 ? Math.min(92, Math.ceil(-days) + 1) : 2}&forecast_days=16`).then(ok),
        fetch(`https://air-quality-api.open-meteo.com/v1/air-quality?${base}&hourly=aerosol_optical_depth&past_days=2&forecast_days=5`).then(ok).catch(() => null),
      ]);
      return parse(fc, 'forecast', aq);
    };
  } else if (days <= -60) {
    const d0 = new Date(date.getTime() - 86400e3), d1 = new Date(date.getTime() + 86400e3);
    key = `a:${la}:${lo}:${ymd(d0)}`;
    run = async () => parse(await fetch(`https://archive-api.open-meteo.com/v1/archive?latitude=${la}&longitude=${lo}&timezone=auto&timeformat=unixtime&start_date=${ymd(d0)}&end_date=${ymd(d1)}&hourly=${ARCHIVE_HOURLY}`).then(ok), 'archive');
  } else {
    key = `c:${la}:${lo}:${ymd(date)}`;
    run = () => climatology(la, lo, date);
  }
  if (!cache.has(key)) cache.set(key, run().catch((e) => { cache.delete(key); throw e; }));
  return cache.get(key)!;
}

async function ok(r: Response) { if (!r.ok) throw new Error(`weather ${r.status}`); return r.json(); }

/** Beyond the forecast horizon: average the same week over the last five years. */
async function climatology(la: string, lo: string, date: Date): Promise<Weather> {
  const yr = new Date().getUTCFullYear();
  const reqs = [];
  for (let y = yr - 5; y < yr; y++) {
    const d = new Date(date); d.setUTCFullYear(y);
    const d0 = new Date(d.getTime() - 3 * 86400e3), d1 = new Date(d.getTime() + 3 * 86400e3);
    reqs.push(fetch(`https://archive-api.open-meteo.com/v1/archive?latitude=${la}&longitude=${lo}&timezone=auto&timeformat=unixtime&start_date=${ymd(d0)}&end_date=${ymd(d1)}&hourly=${ARCHIVE_HOURLY}`).then(ok).catch(() => null));
  }
  const res = (await Promise.all(reqs)).filter(Boolean);
  if (!res.length) throw new Error('climatology unavailable');
  const meta = res[0];
  // average by hour-of-day across years and days, then lay out 3 days around the target date
  const acc = Array.from({ length: 24 }, () => ({ n: 0, cloud: 0, low: 0, mid: 0, high: 0, temp: 0, rh: 0, dew: 0, wind: 0, gust: 0 }));
  for (const j of res) {
    const h = j.hourly; const off = j.utc_offset_seconds || 0;
    h.time.forEach((t: number, i: number) => {
      if (h.cloud_cover[i] == null) return;
      const hr = new Date((t + off) * 1000).getUTCHours(); const a = acc[hr];
      a.n++; a.cloud += h.cloud_cover[i]; a.low += h.cloud_cover_low[i] ?? 0; a.mid += h.cloud_cover_mid[i] ?? 0; a.high += h.cloud_cover_high[i] ?? 0;
      a.temp += h.temperature_2m[i] ?? 0; a.rh += h.relative_humidity_2m[i] ?? 0; a.dew += h.dew_point_2m[i] ?? 0; a.wind += h.wind_speed_10m[i] ?? 0; a.gust += h.wind_gusts_10m[i] ?? 0;
    });
  }
  const off = meta.utc_offset_seconds || 0;
  const startLocal = new Date(date.getTime() + off * 1000); startLocal.setUTCHours(0, 0, 0, 0);
  const hours: Hour[] = [];
  for (let k = -24; k < 48; k++) {
    const t = startLocal.getTime() - off * 1000 + k * 3600e3;
    const a = acc[((k % 24) + 24) % 24]; const n = Math.max(1, a.n);
    hours.push({ t, cloud: a.cloud / n, low: a.low / n, mid: a.mid / n, high: a.high / n, temp: a.temp / n, rh: a.rh / n, dew: a.dew / n, wind: a.wind / n, gust: a.gust / n, jet: null, precip: null, vis: null, aod: null });
  }
  return { source: 'climatology', hours, elevation: meta.elevation ?? 0, tz: meta.timezone ?? 'UTC', utcOffset: off, fetched: Date.now(), note: `Average of ${res.length} past years for this week` };
}

export function hourAt(w: Weather | null, t: number): Hour | null {
  if (!w || !w.hours.length) return null;
  const hs = w.hours;
  if (t < hs[0].t - 3600e3 || t > hs[hs.length - 1].t + 3600e3) return null;
  let i = Math.max(0, Math.min(hs.length - 2, Math.floor((t - hs[0].t) / 3600e3)));
  while (i > 0 && hs[i].t > t) i--;
  while (i < hs.length - 2 && hs[i + 1].t <= t) i++;
  const a = hs[i], b = hs[i + 1] || a;
  const f = b.t > a.t ? Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))) : 0;
  const L = (x: number, y: number) => x + (y - x) * f;
  const Ln = (x: number | null, y: number | null) => (x == null || y == null ? x ?? y : L(x, y));
  return { t, cloud: L(a.cloud, b.cloud), low: L(a.low, b.low), mid: L(a.mid, b.mid), high: L(a.high, b.high), temp: L(a.temp, b.temp), rh: L(a.rh, b.rh), dew: L(a.dew, b.dew), wind: L(a.wind, b.wind), gust: L(a.gust, b.gust), jet: Ln(a.jet, b.jet), precip: Ln(a.precip, b.precip), vis: Ln(a.vis, b.vis), aod: Ln(a.aod, b.aod) };
}

/** Estimated seeing FWHM (arcsec) from jet-stream speed (km/h) and surface wind/gusts */
export function estimateSeeing(h: Hour | null) {
  if (!h) return 1.8;
  const jet = h.jet ?? 90;
  let s = 0.75 + 0.0085 * jet + 0.025 * Math.max(0, h.gust - 15);
  if (h.temp - h.dew < 2) s *= 0.95; // humid, stable boundary layer
  return Math.max(0.6, Math.min(5, s));
}

/** Geocoding: place search via Open-Meteo */
export interface Place { name: string; country?: string; admin1?: string; latitude: number; longitude: number; elevation?: number; timezone?: string; population?: number }
export async function searchPlaces(q: string): Promise<Place[]> {
  if (q.trim().length < 2) return [];
  const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=8&language=en&format=json`);
  if (!r.ok) return [];
  const j = await r.json();
  return j.results || [];
}

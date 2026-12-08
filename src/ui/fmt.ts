import type { Site } from '../astro/ephem';
import { siteOffsetH } from '../astro/ephem';

const cache = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string | undefined, opts: Intl.DateTimeFormatOptions) {
  const k = (tz || 'x') + JSON.stringify(opts);
  if (!cache.has(k)) {
    try { cache.set(k, new Intl.DateTimeFormat('en-GB', { ...opts, timeZone: tz })); }
    catch { cache.set(k, new Intl.DateTimeFormat('en-GB', { ...opts, timeZone: 'UTC' })); }
  }
  return cache.get(k)!;
}
/** Times are always shown in the site's local time */
const shift = (d: Date, s: Site) => (s.tz ? d : new Date(d.getTime() + siteOffsetH(s) * 3600e3));
const tzOf = (s: Site) => s.tz || 'UTC';
export const fTime = (d: Date | number | null | undefined, s: Site) => (d == null ? '—' : fmt(tzOf(s), { hour: '2-digit', minute: '2-digit', hour12: false }).format(shift(new Date(d), s)));
export const fDate = (d: Date | number, s: Site) => fmt(tzOf(s), { weekday: 'short', day: 'numeric', month: 'short' }).format(shift(new Date(d), s));
export const fDateLong = (d: Date | number, s: Site) => fmt(tzOf(s), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(shift(new Date(d), s));
export const fHour = (d: Date | number, s: Site) => fmt(tzOf(s), { hour: '2-digit', hour12: false }).format(shift(new Date(d), s));
/** yyyy-mm-ddThh:mm in site local time, for <input type=datetime-local> */
export function toLocalInput(d: Date, s: Site) {
  const parts = fmt(tzOf(s), { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(shift(d, s));
  const g = (t: string) => parts.find((p) => p.type === t)?.value || '00';
  return `${g('year')}-${g('month')}-${g('day')}T${g('hour') === '24' ? '00' : g('hour')}:${g('minute')}`;
}
/** inverse of toLocalInput: interpret a local wall time at the site */
export function fromLocalInput(v: string, s: Site) {
  const [date, time] = v.split('T');
  const [y, m, d] = date.split('-').map(Number); const [hh, mm] = (time || '00:00').split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  // find the offset at that instant for the zone
  const off = tzOffsetMin(new Date(guess), s);
  return new Date(guess - off * 60e3);
}
export function tzOffsetMin(d: Date, s: Site) {
  if (!s.tz) return siteOffsetH(s) * 60;
  try {
    const p = new Intl.DateTimeFormat('en-US', { timeZone: s.tz, timeZoneName: 'shortOffset' }).formatToParts(d).find((x) => x.type === 'timeZoneName')?.value || 'GMT';
    const m = p.match(/GMT([+-])(\d+)(?::(\d+))?/);
    if (!m) return 0;
    return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] || 0));
  } catch { return siteOffsetH(s) * 60; }
}
export const fDur = (h: number) => (h <= 0 ? '0 h' : h < 1 ? `${Math.round(h * 60)} min` : `${Math.floor(h)} h ${String(Math.round((h % 1) * 60)).padStart(2, '0')}`);
export const fNum = (x: number | null | undefined, d = 0) => (x == null || !isFinite(x) ? '—' : x.toFixed(d));
export const fCoord = (lat: number, lon: number) => `${Math.abs(lat).toFixed(3)}°${lat >= 0 ? 'N' : 'S'} ${Math.abs(lon).toFixed(3)}°${lon >= 0 ? 'E' : 'W'}`;

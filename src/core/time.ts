// The site's clock: which time zone a place is in, and local dates and times there, summer and winter time included.
// The zone table is tz-lookup's (CC0), shared with the Android app: a 48 by 24 grid of squares, each either one zone or
// split in four until it is, two characters per square.
import table from '../../android/core/src/main/resources/com/oazy/astra/core/timezones.txt?raw';
import { wrap180 } from './math';

export const HOUR = 3600000, DAY = 24 * HOUR;
export interface Site { lat: number; lon: number; elev: number; name: string; country?: string; tz?: string; gps?: boolean }
/** A calendar day, YYYY-MM-DD */
export type Day = string;

const [tree, list] = table.split('\n');
const names = list.trim().split(',');
/** IANA name, such as Europe/Lisbon */
export function zoneName(lat: number, lon: number): string {
  if (lat >= 90) return 'Etc/GMT';
  const at = (i: number) => 56 * tree.charCodeAt(i) + tree.charCodeAt(i + 1) - 1995;
  let x = (48 * (180 + wrap180(lon))) / 360.00000000000006, y = (24 * (90 - Math.max(lat, -90))) / 180.00000000000003;
  let i = Math.floor(x), j = Math.floor(y), v = at(96 * j + 2 * i), node = -1;
  while (v + names.length < 3136) {
    node += v + 1;
    x = (2 * (x - i)) % 2; y = (2 * (y - j)) % 2; i = Math.floor(x); j = Math.floor(y);
    v = at(8 * node + 4 * j + 2 * i + 2304);
  }
  return names[v + names.length - 3136];
}

// names newer than the time zone data in some older browsers, and one that keeps the same clock
const OLDER: Record<string, string> = {
  'Europe/Kyiv': 'Europe/Kiev', 'America/Nuuk': 'America/Godthab', 'Pacific/Kanton': 'Pacific/Enderbury', 'America/Ciudad_Juarez': 'America/Denver', 'Asia/Qostanay': 'Asia/Almaty',
};
const known = new Map<string, boolean>();
function knows(z: string) {
  if (!known.has(z)) { let ok = true; try { new Intl.DateTimeFormat('en', { timeZone: z }); } catch { ok = false; } known.set(z, ok); }
  return known.get(z)!;
}
/** The site's zone, or solar time if this browser knows no rules for it */
export function zoneOf(s: Site): string {
  const near = zoneName(s.lat, s.lon);
  for (const z of [s.tz, s.tz && OLDER[s.tz], near, OLDER[near]]) if (z && knows(z)) return z;
  const h = Math.max(-12, Math.min(14, Math.round(s.lon / 15)));
  return h === 0 ? 'Etc/GMT' : `Etc/GMT${h > 0 ? '-' : '+'}${Math.abs(h)}`; // the sign runs the other way in these names
}

const formats = new Map<string, Intl.DateTimeFormat>();
/** Milliseconds the zone is ahead of UTC at an instant */
export function offsetAt(zone: string, t: number): number {
  let f = formats.get(zone);
  if (!f) formats.set(zone, (f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })));
  const p: Record<string, number> = {};
  for (const x of f.formatToParts(t)) p[x.type] = +x.value;
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(t / 1000) * 1000;
}
/** An instant as if its local wall time were UTC, for reading its fields */
const local = (zone: string, t: number) => new Date(t + offsetAt(zone, t));
export const hourOf = (zone: string, t: number) => local(zone, t).getUTCHours();
/** The start of the local hour that holds an instant */
export function hourStart(zone: string, t: number) { const o = offsetAt(zone, t); return Math.floor((t + o) / HOUR) * HOUR - o; }
/** The instant of a local wall time; `minutes` after midnight */
export function instant(zone: string, day: Day, minutes: number): number {
  const wall = Date.parse(`${day}T00:00:00Z`) + minutes * 60000;
  const guess = wall - offsetAt(zone, wall);
  return wall - offsetAt(zone, guess);
}
export const dayOf = (zone: string, t: number): Day => local(zone, t).toISOString().slice(0, 10);
export const minutesOf = (zone: string, t: number) => { const d = local(zone, t); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
export const plusDays = (d: Day, n: number): Day => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const daysBetween = (a: Day, b: Day) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
/** The evening that the night around an instant belongs to */
export const nightDate = (s: Site, t: number): Day => dayOf(zoneOf(s), t - 12 * HOUR);

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function dayName(d: Day) { const x = new Date(`${d}T00:00:00Z`); return `${DAYS[x.getUTCDay()]} ${x.getUTCDate()} ${MONTHS[x.getUTCMonth()]}`; }

export type Span = [number, number];
/** Times in the site's own zone, in the 12 or 24 hour style of this device */
export class Clock {
  private h24: boolean;
  constructor(readonly zone: string) { this.h24 = !new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12; }
  time(t: number) {
    const d = local(this.zone, t), h = d.getUTCHours(), m = String(d.getUTCMinutes()).padStart(2, '0');
    return this.h24 ? `${String(h).padStart(2, '0')}:${m}` : `${h % 12 || 12}:${m} ${h < 12 ? 'AM' : 'PM'}`;
  }
  hour(t: number) { const h = hourOf(this.zone, t); return this.h24 ? String(h).padStart(2, '0') : `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`; }
  range(r: Span) { return `${this.time(r[0])} to ${this.time(r[1])}`; }
  /** whether this device is on a different time from the place */
  away(t: number) { return offsetAt(this.zone, t) !== -new Date(t).getTimezoneOffset() * 60000; }
}

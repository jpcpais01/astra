// An observing session: the night at a site, conditions at any instant, and every target ranked for the chosen gear.
import type { Catalog, Target } from './catalog';
import { Frame, PLANETS, crossing, moonPhase, type Body, type BodyState } from './ephemeris';
import { fieldOf, isImaging, magnifications, type Gear } from './gear';
import { AltAz, D2R, R2D, angSep, clamp, fmt, lerp, wrap180, wrap360 } from './math';
import { OpenSky, type SkyLight } from './opensky';
import { evaluate, verdict, type Conditions, type Verdict } from './quality';
import { NATURAL_SKY, SkyContext, extinctionK, nelm } from './skyquality';
import { HOUR, instant, zoneOf, type Day, type Site, type Span } from './time';
import { seeingOf, type Hour, type Weather } from './weather';

const MIN = 60000;
export interface Sample { t: number; sunAlt: number; moon: AltAz; lst: number }

/** One night, from local noon to the next noon */
export class Night {
  readonly start: number; readonly end: number;
  readonly sunset: number | null; readonly sunrise: number | null; readonly moonrise: number | null; readonly moonset: number | null;
  /** every 10 minutes through the 24 hours */ readonly samples: Sample[];
  /** when the Sun is lowest */ readonly middle: number;
  /** astronomical darkness, Sun below -18° */ readonly dusk: number | null; readonly dawn: number | null;
  /** The hours worth observing: full darkness, or the deepest twilight a summer night offers */ readonly window: Span;
  readonly darkHours: number; readonly moonFreeHours: number; readonly moonPhase: number; readonly moonLit: number;
  constructor(readonly site: Site, readonly date: Day) {
    const start = (this.start = instant(zoneOf(site), date, 12 * 60)); this.end = start + 24 * HOUR;
    this.sunset = crossing('Sun', site, start, false);
    const rise = crossing('Sun', site, this.sunset ?? start, true); this.sunrise = rise != null && rise < this.end ? rise : null;
    this.moonrise = crossing('Moon', site, start, true); this.moonset = crossing('Moon', site, start, false);
    this.samples = Array.from({ length: 145 }, (_, i) => { const t = start + i * 10 * MIN, f = new Frame(t, site); return { t, sunAlt: f.altitude('Sun'), moon: f.altAz(f.direction('Moon')), lst: f.lst }; });
    let mid = 0; this.samples.forEach((s, i) => { if (s.sunAlt < this.samples[mid].sunAlt) mid = i; });
    this.middle = this.samples[mid].t;
    const edge = (alt: number, dusk: boolean): number | null => {
      const s = this.samples;
      if (s[mid].sunAlt > alt) return null;
      let i = mid;
      if (dusk) { while (i >= 1 && s[i - 1].sunAlt <= alt) i--; if (i < 1) return start; } else { while (i < s.length - 1 && s[i + 1].sunAlt <= alt) i++; if (i === s.length - 1) return this.end; }
      const a = s[dusk ? i - 1 : i], b = s[dusk ? i : i + 1];
      return Math.trunc(a.t + ((alt - a.sunAlt) / (b.sunAlt - a.sunAlt)) * (b.t - a.t));
    };
    this.dusk = edge(-18, true); this.dawn = edge(-18, false);
    this.window = [this.middle - HOUR, this.middle + HOUR];
    for (const alt of [-18, -12, -6]) { const a = edge(alt, true), b = edge(alt, false); if (a != null && b != null) { this.window = [a, b]; break; } }
    this.darkHours = this.dusk != null && this.dawn != null ? (this.dawn - this.dusk) / HOUR : 0;
    this.moonFreeHours = this.samples.filter((s) => s.sunAlt < -18 && s.moon.alt < 0).length / 6;
    this.moonPhase = moonPhase(this.middle); this.moonLit = (1 - Math.cos(this.moonPhase * D2R)) / 2;
  }
  get hasDarkness() { return this.dusk != null; }
  /** The part of the night worth showing: a little before sunset to a little after sunrise */
  get span(): Span {
    const a = this.sunset ?? this.start, b = this.sunrise ?? this.end;
    return b - a < 4 * HOUR ? [this.middle - 5 * HOUR, this.middle + 5 * HOUR] : [Math.max(this.start, a - 45 * MIN), Math.min(this.end, b + 45 * MIN)];
  }
}
export const within = (t: number, s: Span) => t >= s[0] && t <= s[1];

export function moonPhaseName(p: number) {
  if (p < 11.25 || p >= 348.75) return 'New Moon';
  return p < 78.75 ? 'Waxing crescent' : p < 101.25 ? 'First quarter' : p < 168.75 ? 'Waxing gibbous' : p < 191.25 ? 'Full Moon' : p < 258.75 ? 'Waning gibbous' : p < 281.25 ? 'Last quarter' : 'Waning crescent';
}

/** Sky state at one instant */
export class Snapshot {
  readonly frame: Frame; readonly sun: BodyState; readonly moon: BodyState; readonly hour: Hour | null; readonly seeing: number; readonly ctx: SkyContext; readonly sqm: number;
  private p: BodyState[] | null = null;
  constructor(readonly t: number, readonly site: Site, weather: Weather | null, siteSqm: number, light: SkyLight = 'real') {
    this.sqm = light === 'real' ? siteSqm : NATURAL_SKY;
    const perfect = light === 'perfect', h = (this.hour = weather?.at(t) ?? null);
    this.frame = new Frame(t, site); this.sun = this.frame.body('Sun'); this.moon = this.frame.body('Moon');
    this.seeing = h ? seeingOf(h) : 1.8;
    this.ctx = new SkyContext(this.sqm, this.sun.alt, perfect ? -90 : this.moon.alt, this.moon.az, this.moon.phaseAngle, perfect ? extinctionK(site.elev, 0.03) : extinctionK(site.elev, h?.aod, h?.humidity), perfect ? 0 : (h?.cloud ?? 0) / 100);
  }
  get planets() { return (this.p ??= PLANETS.map((b) => this.frame.body(b))); }
  get nelm() { return nelm(this.ctx.zenith); }
  body(b: Body) { return b === 'Moon' ? this.moon : this.planets.find((p) => p.body === b)!; }
  conditions(h: AltAz): Conditions { return { skySB: this.ctx.brightnessAt(h.alt, h.az), k: this.ctx.k, seeing: this.seeing, alt: h.alt, az: h.az, sunAlt: this.sun.alt, lat: this.site.lat }; }
  solarTargets(): Target[] { return [this.moon, ...this.planets].map(bodyTarget); }
}

export function bodyTarget(b: BodyState): Target {
  const moon = b.body === 'Moon';
  return {
    key: `planet:${b.body}`, kind: moon ? 'moon' : 'planet', name: moon ? 'The Moon' : b.body, alias: moon ? `${Math.round(b.phase * 100)}% lit` : `${fmt(b.diam, 1)}″ disk`, type: moon ? 'moon' : 'planet',
    ra: b.ra, dec: b.dec, vec: b.vec, mag: b.mag, diam: b.diam, common: true, body: b.body, tier: 0, fold: b.body.toLowerCase(),
  };
}

export interface Moment { t: number; alt: number; az: number; verdict: Verdict; /** 0..1 or null without a forecast */ cloud: number | null }
export interface Ranked { target: Target; now: Moment; best: Moment | null; /** ordering for tonight's list */ pick: number; /** minutes it spends in the open part of the sky, when that is limited */ minutes: number | null }

export interface Outlook { date: Day; score: number; cloud: number | null; moonPhase: number; /** longest clear run in the dark hours */ clear: Span | null; word: string; grade: number }
export function outlook(night: Night, weather: Weather | null): Outlook {
  let dark = night.samples.filter((s) => within(s.t, night.window)); if (!dark.length) dark = [night.samples[night.samples.length >> 1]];
  const hours = dark.map((s) => weather?.at(s.t) ?? null), known = hours.filter((h): h is Hour => !!h), mean = (f: (h: Hour) => number) => known.reduce((a, h) => a + f(h), 0) / known.length;
  const cloud = !known.length || known.length < Math.floor(dark.length / 2) ? null : mean((h) => h.cloud / 100);
  let s = 100 * (1 - (cloud ?? 0)) ** 1.15 - (24 * night.moonLit * dark.filter((d) => d.moon.alt > 0).length) / dark.length;
  if (known.length) s -= clamp((mean(seeingOf) - 1.8) * 6, 0, 12);
  if (!night.hasDarkness) s = Math.min(s, 45);
  // longest run under 30% cloud
  let run = -1, best: Span | null = null;
  for (let i = 0; i <= dark.length; i++) {
    const ok = i < dark.length && (hours[i]?.cloud ?? 100) < 30;
    if (ok && run < 0) run = i;
    if (!ok && run >= 0) { if (!best || i - 1 - run > best[1] - best[0]) best = [run, i - 1]; run = -1; }
  }
  const score = Math.round(clamp(s, 0, 100));
  return {
    date: night.date, score, cloud, moonPhase: night.moonPhase, clear: best && best[1] - best[0] >= 4 ? [dark[best[0]].t, dark[best[1]].t] : null,
    word: score >= 80 ? 'Excellent' : score >= 62 ? 'Good' : score >= 42 ? 'Mixed' : score < 22 && (cloud ?? 0) > 0.6 ? 'Clouded out' : 'Poor',
    grade: score >= 80 ? 5 : score >= 62 ? 4 : score >= 42 ? 2 : score >= 22 ? 1 : 0,
  };
}

const STEP = 15 * MIN;
export class Session {
  private s: Snapshot[] | null = null;
  private gears = new Map<number, Gear>();
  constructor(readonly site: Site, readonly gear: Gear, readonly weather: Weather | null, readonly sqm: number, readonly night: Night, private catalog: Catalog, /** what can be seen from the spot */ readonly open = new OpenSky()) {}
  /** Instants spread over the observing window, with the full sky state at each: closer together when a target may only cross a gap */
  private get steps() {
    if (!this.s) {
      const [a, b] = this.night.window, span = Math.max(b - a, 1), n = this.open.on ? clamp(Math.trunc(span / STEP), 2, 96) : clamp(Math.trunc(span / (45 * MIN)), 2, 16);
      this.s = Array.from({ length: n + 1 }, (_, i) => new Snapshot(Math.trunc(a + (span * i) / n), this.site, this.weather, this.sqm));
    }
    return this.s;
  }
  snapshot(t: number, light: SkyLight = 'real') { return new Snapshot(t, this.site, this.weather, this.sqm, light); }
  /** the same kit, with no more exposure time than the target spends in view */
  private kit(minutes: number | null) {
    if (minutes == null || !isImaging(this.gear) || minutes >= this.gear.minutes) return this.gear;
    let g = this.gears.get(minutes); if (!g) this.gears.set(minutes, (g = { ...this.gear, minutes: Math.max(minutes, 1) }));
    return g;
  }
  private moment(t: Target, s: Snapshot, minutes: number | null): Moment {
    // the Moon and planets move against the stars, so take their place at that instant
    const live = t.body ? bodyTarget(s.body(t.body)) : t, h = s.frame.altAz(live.vec), v = evaluate(live, this.kit(minutes), s.conditions(h));
    return { t: s.t, alt: h.alt, az: h.az, verdict: h.alt < 0 || this.open.sees(h.alt, h.az) ? v : verdict(0, ['Outside your view'], v.detail), cloud: s.hour ? s.hour.cloud / 100 : null };
  }
  rank(t: Target, now: Snapshot): Ranked {
    let best: Moment | null = null, bestValue = 0;
    const up: { s: Snapshot; alt: number }[] = [];
    for (const s of this.steps) { const h = s.frame.altAz(t.body === 'Moon' ? s.moon.vec : t.vec); if (h.alt >= 8 && this.open.sees(h.alt, h.az)) up.push({ s, alt: h.alt }); }
    // for the thousands of minor objects, only the most promising moment is judged in full
    const minor = t.kind === 'dso' && t.tier === 0 && !t.messier && !t.common, minutes = this.open.on ? (up.length * STEP) / MIN : null;
    let tries = up;
    if (minor && up.length) {
      const hope = (u: (typeof up)[0]) => (Math.min(u.alt, 60) + 20) * (1 - 0.7 * u.s.ctx.cloud) * (u.s.moon.alt > 0 ? 1 - 0.3 * u.s.moon.phase : 1);
      tries = [up.reduce((a, b) => (hope(b) > hope(a) ? b : a))];
    } else if (up.length > 17) tries = Array.from({ length: 17 }, (_, i) => up[Math.floor((i * (up.length - 1)) / 16)]);
    for (const { s, alt } of tries) {
      const m = this.moment(t, s, minutes);
      // prefer clear and high: the same grade is worth more nearer the zenith
      const value = (m.verdict.score + alt * 0.06) * (1 - 0.7 * (m.cloud ?? 0)) + 0.01;
      if (value > bestValue) { bestValue = value; best = m; }
    }
    return { target: t, now: this.moment(t, now, minutes), best, pick: best ? this.pick(t, best) : -1, minutes };
  }
  /** A show-piece ordering: how good it will look, how sought-after it is and how well it fits the frame */
  private pick(t: Target, m: Moment) {
    const eye = this.gear.optic.kind === 'eye';
    let p = Math.min(m.verdict.score, 88) + Math.min(m.alt, 60) * 0.1;
    if (t.kind === 'moon') p += 14; else if (t.kind === 'planet') p += (t.mag ?? 9) < 2.5 ? 18 : -10; else if (t.kind === 'star') p += eye ? -14 : -45;
    else {
      p += t.tier === 1 ? 30 : t.tier === 2 ? 17 : t.type === 'double' || t.type === 'asterism' ? -25 : t.messier ? 6 : t.common ? 0 : -12;
      const fill = (t.a ?? 1) / 60 / (isImaging(this.gear) ? fieldOf(this.gear)!.w : magnifications(this.gear)[0].tfov);
      p += fill > 2 ? -14 : fill > 1.05 ? -4 : fill > 0.15 ? 6 : fill > 0.06 || eye ? 0 : -10;
    }
    return p;
  }
  /** Re-judges the current moment only; the night's best times stay as they are */
  refresh(r: Ranked, now: Snapshot): Ranked { return { ...r, now: this.moment(r.target, now, r.minutes) }; }
  /** The best few, kept varied: no more than three of a type, and never two in the same patch of sky */
  highlights(all: Ranked[], count: number): Ranked[] {
    const out: Ranked[] = [];
    for (const r of all) {
      if (out.length >= count) break;
      if (!r.best || r.best.verdict.grade < 2 || r.target.kind === 'star') continue;
      if (out.filter((o) => o.target.type === r.target.type).length >= 3 || out.some((o) => angSep(o.target.vec, r.target.vec) < 1.5)) continue;
      out.push(r);
    }
    return out;
  }
  find(key: string, at: Snapshot): Target | undefined { return key.startsWith('planet:') ? at.solarTargets().find((t) => t.key === key) : this.catalog.fixed(key); }

  /** Where it goes through the night, one point per night sample */
  path(t: Target): AltAz[] {
    if (t.body === 'Moon') return this.night.samples.map((s) => s.moon);
    // to of-date coordinates once, then rotate by sidereal time
    const f = new Frame(this.night.middle, this.site), h = f.altAz(t.vec), phi = this.site.lat * D2R, alt = h.alt * D2R, az = h.az * D2R, { sin, cos, asin, atan2 } = Math;
    const sinDec = clamp(sin(phi) * sin(alt) + cos(phi) * cos(alt) * cos(az), -1, 1), dec = asin(sinDec);
    const ha0 = atan2(-sin(az) * cos(alt), sin(alt) * cos(phi) - cos(alt) * cos(az) * sin(phi)) * R2D;
    return this.night.samples.map((x) => {
      const ha = (ha0 + wrap180(x.lst - f.lst)) * D2R;
      return { alt: asin(clamp(sin(phi) * sinDec + cos(phi) * cos(dec) * cos(ha), -1, 1)) * R2D, az: wrap360(atan2(-sin(ha) * cos(dec), sinDec * cos(phi) - cos(dec) * cos(ha) * sin(phi)) * R2D) };
    });
  }
  /** When a target on this path is in the open part of the sky during the observing hours, to the minute */
  inView(path: AltAz[]): Span[] {
    const out: Span[] = []; let from: number | null = null;
    for (let k = 0; k <= (path.length - 1) * 10; k++) {
      const i = Math.min(Math.floor(k / 10), path.length - 2), f = k / 10 - i, t = this.night.start + k * MIN;
      const alt = lerp(path[i].alt, path[i + 1].alt, f), az = path[i].az + wrap180(path[i + 1].az - path[i].az) * f;
      const seen = within(t, this.night.window) && alt >= 8 && this.open.sees(alt, az);
      if (seen && from == null) from = t;
      if (!seen && from != null) { out.push([from, t]); from = null; }
    }
    if (from != null) out.push([from, this.night.end]);
    return out;
  }
}
/** Limiting magnitude of the sky view at a field of view: the naked eye, reaching deeper as you zoom in */
export const zoomLimit = (limit: number, fov: number) => Math.min(11.5, limit + 3.4 * Math.log10(Math.max(1, 60 / fov)));

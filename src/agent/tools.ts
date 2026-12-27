// Astro's hands: each tool runs in the browser against Astra's live state and returns compact JSON for the model.
import { batch } from '@preact/signals';
import * as m from '../app/model';
import { red } from '../app/theme';
import { compass } from '../app/words';
import { fold, typeName, type Target } from '../core/catalog';
import { distanceOf, fmtDistance } from '../core/distances';
import { CAMERAS, GEAR_PRESETS, OPTICS, fieldOf, gearName, isImaging, magnifications } from '../core/gear';
import { fmtSize } from '../core/math';
import { GRADES, type Verdict } from '../core/quality';
import { moonPhaseName, type Ranked, type Session } from '../core/session';
import { BORTLE_NAMES, bortle, seeingWord, transparencyWord } from '../core/skyquality';
import { HOUR, dayName, dayOf, instant, nightDate, plusDays, zoneOf, type Site } from '../core/time';
import { searchPlaces, seeingOf } from '../core/weather';
import { BODIES } from '../cosmos/bodies';
import { cosmosAim, cosmosInfo, getCosmos, goLive, live, setTime, simTime, timeRate } from '../cosmos/state';
import { COSMOS_TARGETS } from '../cosmos/targets';

const r1 = (x: number | null | undefined, d = 1) => (x == null || !isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
const when = (t: number | null | undefined) => (t == null ? null : m.clock.value.time(t));
const NO_SITE = { error: 'No observing place is set yet. Ask the person where they are, then use set_location.' };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Waits for work that follows a change, such as re-judging every target */
async function until(done: () => boolean, ms = 6000) { for (let t = 0; t < ms && !done(); t += 50) await sleep(50); }
const judged = () => !!m.session.value && m.session.value.site === m.site.value && m.session.value.gear === m.gear.value && m.session.value.night.date === m.date.value && m.ranked.value.length > 0;

/** Short state digest sent with every request (and returned by get_app_state) */
export const appContext = () => JSON.stringify(appState());
function appState() {
  const s = m.site.value, x = m.session.value, g = m.gear.value;
  const cosmos = { focus: cosmosInfo.value?.name ?? null, time_utc: simTime.value.toISOString(), live: live.value, rate: timeRate.value };
  if (!s || !x) return { view: m.tab.value, site: null, cosmos };
  const t = m.time.value, now = x.snapshot(t), n = x.night, h = now.hour, sel = m.opened.value ?? m.selected.value;
  return {
    view: m.tab.value,
    site: { name: s.name, country: s.country, lat: r1(s.lat, 4), lon: r1(s.lon, 4), elevation_m: Math.round(s.elev || 0), timezone: zoneOf(s) },
    time: { local: `${dayName(dayOf(zoneOf(s), t))} ${when(t)}`, iso_utc: new Date(t).toISOString(), live: m.live.value, night_of: n.date },
    gear: { name: gearName(g), imaging: isImaging(g), optic: g.optic.name, aperture_mm: g.optic.aperture, focal_mm: g.optic.focal, camera: isImaging(g) ? g.camera!.name : null, mount: g.mount, planned_exposure_min: isImaging(g) ? g.minutes : undefined },
    sky: {
      site_darkness_sqm: r1(x.sqm, 2), bortle: bortle(x.sqm), bortle_name: BORTLE_NAMES[bortle(x.sqm)], zenith_now_sqm: r1(now.ctx.zenith, 2), naked_eye_limit_mag: r1(now.nelm, 1),
      clouds_pct: h && Math.round(h.cloud), humidity_pct: h && Math.round(h.humidity), temp_c: h && r1(h.temp), dew_point_c: h && r1(h.dew), wind_kmh: h && Math.round(h.wind),
      seeing_arcsec: r1(now.seeing), seeing: seeingWord(now.seeing), transparency: transparencyWord(now.ctx.k), sun_alt: r1(now.sun.alt),
      moon: { illuminated_pct: Math.round(n.moonLit * 100), alt: r1(now.moon.alt), phase: moonPhaseName(n.moonPhase), rise: when(n.moonrise), set: when(n.moonset) },
      forecast: m.weatherState.value,
    },
    night: { sunset: when(n.sunset), astronomical_dark: n.dusk != null && n.dawn != null ? m.clock.value.range([n.dusk, n.dawn]) : 'no full darkness', dark_hours: r1(n.darkHours), moon_free_dark_hours: r1(n.moonFreeHours), sunrise: when(n.sunrise) },
    only_part_of_the_sky_visible: x.open.on, selected: sel ? m.rankedOf(sel)?.target.name ?? null : null, saved_targets: m.saved.value.size, cosmos,
  };
}

function findTarget(q: string): Target | null {
  const x = m.session.value, c = m.catalog.value; if (!x || !c) return null;
  const n = fold(q).replace(/^(the|messier) /, (w) => (w === 'messier ' ? 'm ' : '')), solar = x.snapshot(m.time.value).solarTargets().find((t) => t.fold === n || fold(t.name) === n);
  return solar ?? c.search(n, 1)[0] ?? null;
}
const grade = (v: Verdict) => GRADES[v.grade];
function row(r: Ranked) {
  const t = r.target;
  return {
    name: t.name, also: t.alias || undefined, type: typeName(t), rating_now: grade(r.now.verdict), why: r.now.verdict.notes, alt_now: r1(r.now.alt, 0), direction: compass(r.now.az),
    best_tonight: r.best && { time: when(r.best.t), alt: r1(r.best.alt, 0), direction: compass(r.best.az), rating: grade(r.best.verdict), why: r.best.verdict.notes, cloud_pct: r.best.cloud == null ? null : Math.round(r.best.cloud * 100) },
    mag: r1(t.mag), size: t.a ? `${fmtSize(t.a)}${t.b ? ` × ${fmtSize(t.b)}` : ''}` : t.diam ? `${r1(t.diam)}″` : undefined,
  };
}
const CATEGORIES: Record<string, (t: Target) => boolean> = {
  planets: (t) => t.kind === 'planet' || t.kind === 'moon', galaxies: (t) => t.type.startsWith('galaxy'), nebulae: (t) => ['nebula', 'planetary', 'reflection', 'remnant', 'cluster+neb', 'dark'].includes(t.type),
  clusters: (t) => ['open', 'globular', 'cluster+neb', 'asterism'].includes(t.type), stars: (t) => t.kind === 'star' || t.type === 'double',
};

/** "dusk", "midnight" or a wall-clock time at the place */
function moment(text: string, x: Session, s: Site): number | null {
  const w = text.trim().toLowerCase(), n = x.night, z = zoneOf(s);
  if (w === 'dusk' || w === 'tonight') return n.window[0];
  if (w === 'dawn') return n.window[1];
  if (w === 'best') return (n.window[0] + n.window[1]) / 2;
  if (w === 'midnight') return instant(z, plusDays(n.date, 1), 0);
  const d = w.match(/^(\d{4}-\d{2}-\d{2})(?:[t ](\d{2}):(\d{2}))?/);
  return d ? instant(z, d[1], d[2] ? +d[2] * 60 + +d[3] : 21 * 60) : null;
}

export async function runTool(name: string, input: any): Promise<unknown> {
  const s = m.site.value, x = m.session.value;
  switch (name) {
    case 'get_app_state': return appState();

    case 'set_location': {
      if (input.place) {
        const p = (await searchPlaces(input.place))[0]; if (!p) return { error: `No place found for "${input.place}".` };
        m.moveTo({ lat: p.latitude, lon: p.longitude, elev: p.elevation ?? 0, name: p.name, country: p.country, tz: p.timezone });
      } else if (input.lat != null && input.lon != null) {
        m.moveToPoint(input.lat, input.lon);
        if (input.label) m.moveTo({ ...m.site.value!, name: input.label });
      } else return { error: 'Give a place name or both lat and lon.' };
      const at = m.site.value!, sqm = m.lightPollution.value?.sqm(at.lat, at.lon, at.elev);
      return { ok: true, site: at.name, country: at.country, lat: r1(at.lat, 3), lon: r1(at.lon, 3), sky_sqm: r1(sqm, 2), bortle: sqm && bortle(sqm) };
    }

    case 'set_time': {
      if (input.when.trim().toLowerCase() === 'now') { m.goLive(); goLive(); }
      else if (!s || !x) return NO_SITE;
      else {
        const t = moment(input.when, x, s); if (t == null) return { error: `Could not understand "${input.when}". Use now, dusk, midnight, dawn, best or YYYY-MM-DDTHH:MM.` };
        batch(() => { m.date.value = nightDate(s, t); m.choose(t); setTime(new Date(t)); });
      }
      if (typeof input.rate === 'number') { live.value = false; timeRate.value = input.rate; }
      return { ok: true, sky_time: s ? `${dayName(dayOf(zoneOf(s), m.time.value))} ${when(m.time.value)}` : undefined, cosmos_time_utc: simTime.value.toISOString(), cosmos_rate: timeRate.value };
    }

    case 'set_gear': {
      let g = { ...m.gear.value };
      const find = <T extends { id: string; name: string }>(list: T[], q: string) => list.find((o) => o.id === q) ?? list.find((o) => fold(o.name).includes(fold(q)));
      if (input.preset) { const p = GEAR_PRESETS.find((o) => o.id === input.preset); if (!p) return { error: 'Unknown preset.' }; g = { ...p.gear }; }
      if (input.optic) { const o = find(OPTICS, input.optic); if (!o) return { error: `Unknown optic "${input.optic}".` }; g = { ...g, optic: o, preset: undefined }; }
      if (input.camera) {
        const none = fold(input.camera) === 'none', c = none ? null : find(CAMERAS, input.camera); if (c === undefined) return { error: `Unknown camera "${input.camera}".` };
        g = { ...g, camera: c, imaging: !none, preset: undefined };
      }
      if (input.mode) g.imaging = input.mode === 'imaging';
      if (g.imaging && !g.camera) g.camera = CAMERAS.find((c) => c.id === 'apsc')!;
      if (input.exposure_min) g.minutes = input.exposure_min;
      if (input.barlow) g.barlow = input.barlow;
      m.setGear(g);
      const f = fieldOf(g);
      return {
        ok: true, gear: gearName(g), imaging: isImaging(g),
        magnifications: !isImaging(g) && g.optic.kind === 'telescope' ? magnifications(g).map((a) => `${a.label}: ${Math.round(a.mag)}× (${r1(a.tfov, 2)}° field, ${r1(a.exitPupil)} mm exit pupil)`) : undefined,
        framing: isImaging(g) && f ? `${r1(f.w, 2)}° × ${r1(f.h, 2)}° at ${r1(f.scale, 2)}″/px` : undefined,
      };
    }

    case 'list_targets': {
      if (!s) return NO_SITE;
      await until(judged); if (!judged()) return { error: 'Targets are still being worked out. Try again in a moment.' };
      const min = input.min_grade ?? 2, now = input.rank_by === 'now', of = (r: Ranked) => (now ? r.now : r.best)?.verdict, fits = CATEGORIES[input.category] ?? (() => true);
      const l = m.ranked.value.filter((r) => fits(r.target) && (of(r)?.grade ?? 0) >= min); if (now) l.sort((a, b) => b.now.verdict.score - a.now.verdict.score);
      return { site: s.name, gear: gearName(m.gear.value), ranked_by: now ? 'now' : 'tonight', count: l.length, targets: l.slice(0, input.limit ?? 15).map(row) };
    }

    case 'get_object': {
      const n = fold(input.name), a = COSMOS_TARGETS.find((c) => fold(c.name) === n || c.aliases.some((o) => fold(o) === n)) ?? BODIES.find((b) => fold(b.name) === n), t = findTarget(input.name), r = t && m.rankedOf(t.key);
      if (!t || !r || !x) return a ? { name: a.name, note: 'Not among the sky targets here; facts from the 3D atlas.', about: a.blurb, facts: a.facts } : { error: `"${input.name}" is not in Astra's catalogues.` };
      const path = x.path(t), top = path.reduce((i, p, j) => (p.alt > path[i].alt ? j : i), 0), d = distanceOf(m.distances.value, t);
      const cross = (up: boolean) => { const i = path.findIndex((p, j) => j > 0 && (up ? path[j - 1].alt < 0 && p.alt >= 0 : path[j - 1].alt >= 0 && p.alt < 0)); return i < 0 ? null : when(x.night.samples[i].t); };
      return {
        ...row(r), ra_deg: r1(t.ra, 3), dec_deg: r1(t.dec, 3), constellation: t.con && m.catalog.value?.constellations.get(t.con)?.name, distance: d && fmtDistance(d),
        rises: cross(true), sets: cross(false), highest: { time: when(x.night.samples[top].t), alt: r1(path[top].alt, 0) }, details: Object.fromEntries((r.best ?? r.now).verdict.detail), about: a?.blurb, facts: a?.facts,
      };
    }

    case 'show_in_sky': {
      if (!s) return NO_SITE;
      await until(() => !!x || !!m.session.value);
      if (input.name) {
        const t = findTarget(input.name); if (!t) return { error: `Could not find "${input.name}" in the sky catalogue.` };
        m.showInSky(t.key); if (input.fov) m.sky.aim({ alt: m.rankedOf(t.key)?.now.alt ?? 30, az: m.rankedOf(t.key)?.now.az ?? 180 }, input.fov);
        const at = m.session.value!.snapshot(m.time.value), now = at.frame.altAz((m.session.value!.find(t.key, at) ?? t).vec);
        return { ok: true, showing: t.name, at: when(m.time.value), alt: r1(now.alt, 0), direction: compass(now.az), above_horizon: now.alt > 0 };
      }
      if (input.alt == null && input.az == null) return { error: 'Give a name, or alt and az.' };
      batch(() => { m.opened.value = null; m.tab.value = 'sky'; m.sky.follow.value = false; m.sky.aim({ alt: input.alt ?? 30, az: input.az ?? 180 }, input.fov ?? 60); });
      return { ok: true };
    }

    case 'fly_to': {
      m.tab.value = 'cosmos';
      // the 3D engine may still be loading on first open
      await until(() => !!getCosmos());
      const c = getCosmos(), key = c?.resolve(input.target);
      if (c && !key) return { error: `The 3D atlas has no "${input.target}".` };
      if (c && key) { c.flyTo(key, input.distance_km ? { dist: input.distance_km } : {}); const f = c.focusFor(key)!; return { ok: true, flying_to: f.name, about: f.blurb }; }
      cosmosAim.value = { target: input.target, n: Date.now() };
      return { ok: true, flying_to: input.target };
    }

    case 'set_layers': {
      const { red_light, ...rest } = input;
      if (red_light != null) m.nightVision(red_light);
      m.setLayers(rest);
      return { ok: true, layers: m.layers.value, red_light: red.value };
    }

    case 'get_forecast': {
      if (!s || !x) return NO_SITE;
      const w = x.weather, n = x.night; if (!w) return { error: 'The forecast is still loading or unavailable (offline?).' };
      const start = n.sunset ?? n.window[0], end = input.hours ? start + input.hours * HOUR : n.sunrise ?? start + 12 * HOUR, rows = [];
      for (let t = Math.ceil(start / HOUR) * HOUR; t <= end && rows.length < 48; t += HOUR) {
        const h = w.at(t); if (!h) continue;
        rows.push({ time: when(t), cloud: Math.round(h.cloud), low: Math.round(h.low), mid: Math.round(h.mid), high: Math.round(h.high), rh: Math.round(h.humidity), temp: r1(h.temp, 0), dew: r1(h.dew, 0), wind: r1(h.wind, 0), seeing: r1(seeingOf(h)), precip_prob: h.rain });
      }
      return { site: s.name, night_of: n.date, moon: `${moonPhaseName(n.moonPhase)}, ${Math.round(n.moonLit * 100)}% lit, rises ${when(n.moonrise)}, sets ${when(n.moonset)}`, darkness: n.dusk != null && n.dawn != null ? m.clock.value.range([n.dusk, n.dawn]) : 'no astronomical darkness', hours: rows, note: rows.length ? undefined : 'The forecast does not reach this night.' };
    }

    case 'find_dark_sites': {
      const l = m.lightPollution.value; if (!s) return NO_SITE; if (!l) return { error: 'The light-pollution map is still loading.' };
      const found = l.darkSites(s.lat, s.lon, input.radius_km ?? 150, input.count ?? 4);
      const sites = found.map((d) => ({ near: m.nearest(d.lat, d.lon)?.city.name, lat: r1(d.lat, 3), lon: r1(d.lon, 3), sqm: r1(d.sqm, 2), bortle: bortle(d.sqm), km: Math.round(d.km) }));
      if (input.move_to_best && found[0]) m.moveToPoint(found[0].lat, found[0].lon);
      return { from: s.name, here_sqm: r1(l.sqm(s.lat, s.lon, s.elev), 2), sites, moved: !!(input.move_to_best && found[0]) };
    }
  }
  return { error: `Unknown tool ${name}` };
}

/** a few words for the chat UI while a tool runs */
export function toolLabel(name: string, input: any): string {
  switch (name) {
    case 'get_app_state': return 'Reading the sky';
    case 'set_location': return `Moving to ${input?.place ?? input?.label ?? 'a new site'}`;
    case 'set_time': return `Setting time: ${input?.when ?? ''}`;
    case 'set_gear': return `Switching gear${input?.preset ? `: ${input.preset}` : ''}`;
    case 'list_targets': return 'Ranking targets';
    case 'get_object': return `Looking up ${input?.name ?? ''}`;
    case 'show_in_sky': return `Pointing at ${input?.name ?? 'the sky'}`;
    case 'fly_to': return `Flying to ${input?.target ?? ''}`;
    case 'set_layers': return 'Adjusting layers';
    case 'get_forecast': return 'Reading the forecast';
    case 'find_dark_sites': return 'Searching for dark skies';
    case 'web_search': return 'Searching the web';
  }
  return name;
}

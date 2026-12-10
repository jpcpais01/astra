// Astro's hands: each tool runs in the browser against Astra's live state and returns compact JSON for the model.
import { site, simTime, setTime, goLive, live, timeRate, gear, view, selected, skyAim, cosmosAim, layers, redLight, lpGrid, weather, type Layers } from '../state';
import { snapshot, ranked, stableNight, siteSQM, conditionsSummary, allTargets, evaluateTarget, starNames } from '../astro/session';
import { GEAR_PRESETS, OPTICS, CAMERAS, gearSummary, magnifications, sensorFov, type Gear } from '../astro/gear';
import { BORTLE_NAMES, bortle, seeingWords, transparencyWords } from '../astro/skyquality';
import { fixedEvents } from '../astro/ephem';
import { searchPlaces, hourAt, estimateSeeing } from '../data/weather';
import { darkSites } from '../data/lightpollution';
import { setSiteAt } from '../controller';
import { norm, DSO_TYPE_NAMES } from '../data/catalog';
import { fTime, fDateLong, fromLocalInput } from '../ui/fmt';
import { azName, fmtSize } from '../astro/math';
import { GRADES, type Target } from '../astro/quality';
import { COSMOS_TARGETS } from '../cosmos/targets';
import { BODIES } from '../cosmos/bodies';
import { getCosmos, cosmosInfo } from '../cosmos/state';

const r1 = (x: number | null | undefined, d = 1) => (x == null || !isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
const when = (t: number | Date | null | undefined) => (t == null ? null : fTime(t, site.value));

/** Short state digest sent with every request (and returned by get_app_state) */
export function appContext(): string {
  return JSON.stringify(appState());
}
function appState() {
  const s = site.value, snap = snapshot.value, n = stableNight.value, c = conditionsSummary.value, g = gear.value;
  const sel = selected.value ? allTargets(snap).find((t) => t.key === selected.value) : null;
  const ci = cosmosInfo.value;
  return {
    view: view.value,
    site: { name: s.name, country: s.country, lat: r1(s.lat, 4), lon: r1(s.lon, 4), elevation_m: Math.round(s.elev || 0), timezone: s.tz },
    time: { local: `${fDateLong(simTime.value, s)} ${when(simTime.value)}`, iso_utc: simTime.value.toISOString(), live: live.value, rate: timeRate.value },
    gear: { summary: gearSummary(g), mode: g.mode, optic: g.optic.name, aperture_mm: g.optic.aperture, focal_mm: g.optic.focal, camera: g.camera?.name ?? null, mount: g.mount, planned_exposure_min: g.mode === 'imaging' ? g.exposure : undefined },
    sky: {
      site_darkness_sqm: r1(c.sqm, 2), bortle: bortle(c.sqm), bortle_name: BORTLE_NAMES[bortle(c.sqm)], zenith_now_sqm: r1(c.zenith, 2), naked_eye_limit_mag: r1(c.nelm, 1),
      clouds_pct: c.cloud, humidity_pct: c.rh, temp_c: c.temp, dew_point_c: c.dew, wind_kmh: c.wind,
      seeing_arcsec: r1(c.seeing, 1), seeing: seeingWords(c.seeing), transparency: transparencyWords(c.k), sun_alt: r1(c.sunAlt, 1),
      moon: { illuminated_pct: Math.round(c.moonIllum * 100), alt: r1(c.moonAlt, 1), phase: n.moonPhaseName, rise: when(n.moonrise), set: when(n.moonset) },
      weather_source: weather.value?.source ?? 'loading',
    },
    night: { sunset: when(n.sunset), astronomical_dark: n.darkStart ? `${when(n.darkStart)}–${when(n.darkEnd)}` : 'no full darkness', dark_hours: r1(n.darkHours, 1), moon_free_dark_hours: r1(n.moonFreeDarkHours, 1), sunrise: when(n.sunrise) },
    selected: sel ? sel.name : null,
    cosmos_focus: view.value === 'cosmos' && ci ? ci.name : undefined,
  };
}

function findTargetByName(q: string): Target | null {
  const n = norm(q).replace(/^the /, '');
  const list = allTargets(snapshot.value);
  const mm = n.match(/^(?:m|messier) ?(\d{1,3})$/);
  if (mm) return list.find((t) => t.messier === +mm[1]) ?? null;
  const ngc = n.replace(/^(ngc|ic) ?(\d+)/, (_, a, b) => `${a} ${b}`);
  return list.find((t) => norm(t.name) === n || (t.ngc && norm(t.ngc) === ngc) || (t.common && norm(t.common) === n))
    ?? list.find((t) => norm(t.name).startsWith(n) || (t.common && norm(t.common).includes(n)))
    ?? (() => { // fainter named stars that the planner doesn't rank
      const s = starNames.value.find((x) => (x.n && norm(x.n) === n) || (x.b && norm(x.b) === n));
      return s ? list.find((t) => t.key === `star:${s.i}`) ?? null : null;
    })();
}

function rankedRow(r: ReturnType<typeof evaluateTarget> & { best?: any }) {
  const s = site.value;
  return {
    name: r.t.name, also: r.t.sub || undefined, type: r.t.kind === 'dso' ? DSO_TYPE_NAMES[r.t.type] : r.t.kind,
    grade: `${r.v.grade} ${GRADES[r.v.grade]}`, why: r.v.why,
    alt_now: r1(r.alt, 0), direction: azName(r.az),
    best_tonight: r.best ? { time: fTime(r.best.time, s), alt: r1(r.best.alt, 0), grade: `${r.best.v.grade} ${GRADES[r.best.v.grade]}` } : null,
    mag: r1(r.t.mag ?? null, 1), size: r.t.a ? `${fmtSize(r.t.a)}${r.t.b ? ` × ${fmtSize(r.t.b)}` : ''}` : r.t.diam ? `${r1(r.t.diam, 1)}″` : undefined,
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function runTool(name: string, input: any): Promise<unknown> {
  switch (name) {
    case 'get_app_state': return appState();

    case 'set_location': {
      if (input.place) {
        const res = await searchPlaces(input.place);
        if (!res.length) return { error: `No place found for "${input.place}".` };
        const p = res[0];
        await setSiteAt(p.latitude, p.longitude, p.name, { country: p.country, elev: p.elevation ?? 0, tz: p.timezone });
        await sleep(50);
        return { ok: true, site: `${p.name}${p.admin1 ? ', ' + p.admin1 : ''}${p.country ? ', ' + p.country : ''}`, lat: r1(p.latitude, 3), lon: r1(p.longitude, 3), elevation_m: p.elevation, sky_sqm: r1(siteSQM.value, 2), bortle: bortle(siteSQM.value) };
      }
      if (input.lat == null || input.lon == null) return { error: 'Give a place name or both lat and lon.' };
      await setSiteAt(input.lat, input.lon, input.label);
      return { ok: true, site: site.value.name, sky_sqm: r1(siteSQM.value, 2), bortle: bortle(siteSQM.value) };
    }

    case 'set_time': {
      const w = String(input.when).trim().toLowerCase();
      const n = stableNight.value, s = site.value;
      let d: Date | null = null;
      if (w === 'now') goLive();
      else if (w === 'dusk' || w === 'tonight') d = n.darkStart ?? n.nauticalDusk ?? n.sunset;
      else if (w === 'dawn') d = n.darkEnd ?? n.nauticalDawn ?? n.sunrise;
      else if (w === 'midnight') { const base = n.darkStart ?? n.sunset ?? new Date(); d = fromLocalInput(`${new Date(base.getTime() + 12 * 3600e3).toISOString().slice(0, 10)}T00:00`, s); if (n.sunset && d < n.sunset) d = new Date(d.getTime() + 86400e3); }
      else if (w === 'best') { const a = n.darkStart ?? n.sunset, b = n.darkEnd ?? n.sunrise; if (a && b) d = new Date((a.getTime() + b.getTime()) / 2); }
      else if (/^\d{4}-\d{2}-\d{2}(t\d{2}:\d{2})?/.test(w)) d = fromLocalInput(input.when.length === 10 ? `${input.when}T21:00` : input.when.slice(0, 16), s);
      else { const t = Date.parse(input.when); if (!isNaN(t)) d = new Date(t); }
      if (w !== 'now' && !d) return { error: `Could not understand "${input.when}". Use now, dusk, midnight, dawn, best or YYYY-MM-DDTHH:MM.` };
      if (d) setTime(d);
      if (typeof input.rate === 'number') { live.value = false; timeRate.value = input.rate; }
      return { ok: true, local_time: `${fDateLong(simTime.value, s)} ${when(simTime.value)}`, live: live.value, rate: timeRate.value };
    }

    case 'set_gear': {
      let g: Gear = { ...gear.value };
      if (input.preset) { const p = GEAR_PRESETS.find((x) => x.id === input.preset); if (!p) return { error: 'Unknown preset.' }; g = { ...p.gear }; }
      const find = <T extends { id: string; name: string }>(list: T[], q: string) => list.find((x) => x.id === q) ?? list.find((x) => norm(x.name).includes(norm(q)));
      if (input.optic) { const o = find(OPTICS, input.optic); if (!o) return { error: `Unknown optic "${input.optic}".` }; g.optic = o; }
      if (input.camera) {
        if (norm(input.camera) === 'none') { g.camera = null; g.mode = 'visual'; }
        else { const c = find(CAMERAS, input.camera); if (!c) return { error: `Unknown camera "${input.camera}".` }; g.camera = c; g.mode = 'imaging'; }
      }
      if (input.mode) g.mode = input.mode;
      if (g.mode === 'imaging' && !g.camera) g.camera = CAMERAS[1];
      if (input.exposure_min) g.exposure = input.exposure_min;
      if (input.barlow) g.barlow = input.barlow;
      gear.value = g;
      const info: Record<string, unknown> = { ok: true, gear: gearSummary(g), mode: g.mode };
      if (g.mode === 'visual' && g.optic.kind === 'telescope') info.magnifications = magnifications(g).map((m) => `${m.label}: ${Math.round(m.mag)}× (${r1(m.tfov, 2)}° field, ${r1(m.exitPupil, 1)} mm exit pupil)`);
      if (g.mode === 'imaging' && g.camera) { const f = sensorFov(g); if (f) info.framing = `${r1(f.w, 2)}° × ${r1(f.h, 2)}° at ${r1(f.scale, 2)}″/px`; }
      return info;
    }

    case 'list_targets': {
      const cat = input.category ?? 'all', min = input.min_grade ?? 2, limit = input.limit ?? 15, by = input.rank_by ?? 'tonight';
      const match = (t: Target) => {
        switch (cat) {
          case 'planets': return t.kind === 'planet' || t.kind === 'moon';
          case 'galaxies': return t.type === 'galaxy' || t.type === 'galaxy-group';
          case 'nebulae': return ['nebula', 'planetary', 'reflection', 'remnant', 'cluster+neb', 'dark'].includes(t.type);
          case 'clusters': return ['open', 'globular', 'cluster+neb', 'asterism'].includes(t.type);
          case 'stars': return t.kind === 'star' || t.type === 'double';
          default: return true;
        }
      };
      let l = ranked.value.filter((r) => match(r.t));
      if (by === 'tonight') l = l.filter((r) => (r.best?.v.grade ?? r.v.grade) >= min).sort((a, b) => (b.best?.v.score ?? b.v.score) - (a.best?.v.score ?? a.v.score));
      else l = l.filter((r) => r.v.grade >= min);
      return { site: site.value.name, gear: gearSummary(gear.value), ranked_by: by, count: l.length, targets: l.slice(0, limit).map(rankedRow) };
    }

    case 'get_object': {
      const t = findTargetByName(input.name);
      const ct = COSMOS_TARGETS.find((c) => norm(c.name) === norm(input.name) || c.aliases.some((a) => norm(a) === norm(input.name)));
      const body = BODIES.find((b) => norm(b.name) === norm(input.name));
      if (!t) {
        if (ct || body) return { name: (ct ?? body)!.name, note: 'Not in the observing catalogue from here (or not a sky target); facts from the 3D atlas.', about: (ct ?? body)!.blurb, facts: (ct ?? body)!.facts };
        return { error: `"${input.name}" is not in Astra's catalogues.` };
      }
      const r = ranked.value.find((x) => x.t.key === t.key) ?? evaluateTarget(t, snapshot.value);
      const ev = fixedEvents(t.ra, t.dec, simTime.value, site.value);
      return {
        ...rankedRow(r as any),
        ra_deg: r1(t.ra, 3), dec_deg: r1(t.dec, 3), constellation: t.con,
        rise: ev.circumpolar ? 'never sets' : ev.never ? 'never rises here' : when(ev.rise), transit: when(ev.transit), set: ev.circumpolar || ev.never ? undefined : when(ev.set), max_alt: r1(ev.maxAlt, 0),
        surface_brightness: t.sb ?? undefined, advice: r.v.best, details: r.v.detail,
        about: ct?.blurb ?? body?.blurb, facts: ct?.facts ?? body?.facts,
      };
    }

    case 'show_in_sky': {
      view.value = 'sky';
      if (input.name) {
        const t = findTargetByName(input.name);
        if (!t) return { error: `Could not find "${input.name}" in the sky catalogue.` };
        selected.value = t.key;
        skyAim.value = { ra: t.ra, dec: t.dec, fov: input.fov ?? (t.a ? Math.min(60, Math.max(1, (t.a / 60) * 4)) : t.kind === 'planet' ? 2 : 40), n: Date.now() };
        const r = evaluateTarget(t, snapshot.value);
        return { ok: true, showing: t.name, alt: r1(r.alt, 0), direction: azName(r.az), above_horizon: r.alt > 0 };
      }
      if (input.alt != null || input.az != null) { skyAim.value = { alt: input.alt ?? 30, az: input.az ?? 180, fov: input.fov, n: Date.now() }; return { ok: true }; }
      if (input.fov) { skyAim.value = { ...(skyAim.value ?? {}), fov: input.fov, n: Date.now() }; return { ok: true }; }
      return { error: 'Give a name or alt/az.' };
    }

    case 'fly_to': {
      view.value = 'cosmos';
      // the 3D engine may still be loading on first open
      for (let i = 0; i < 60 && !getCosmos(); i++) await sleep(100);
      const c = getCosmos();
      const key = c?.resolve(input.target);
      if (c && !key) return { error: `The 3D atlas has no "${input.target}".` };
      if (c && key) { c.flyTo(key, input.distance_km ? { dist: input.distance_km } : {}); const f = c.focusFor(key)!; return { ok: true, flying_to: f.name, about: f.blurb }; }
      cosmosAim.value = { target: input.target, n: Date.now() };
      return { ok: true, flying_to: input.target };
    }

    case 'set_layers': {
      const L = { ...layers.value } as Layers;
      for (const [k, v] of Object.entries(input)) { if (k === 'red_light') redLight.value = !!v; else if (k in L) (L as any)[k] = v; }
      layers.value = L;
      return { ok: true, layers: L, red_light: redLight.value };
    }

    case 'get_forecast': {
      const w = weather.value; const n = stableNight.value; const s = site.value;
      if (!w) return { error: 'Weather is still loading or unavailable (offline?).' };
      const start = (n.sunset ?? n.darkStart ?? simTime.value).getTime();
      const end = input.hours ? start + input.hours * 3600e3 : (n.sunrise ?? new Date(start + 12 * 3600e3)).getTime();
      const rows = [];
      for (let t = Math.ceil(start / 3600e3) * 3600e3; t <= end && rows.length < 48; t += 3600e3) {
        const h = hourAt(w, t); if (!h) continue;
        rows.push({ time: fTime(t, s), cloud: h.cloud, low: h.low, mid: h.mid, high: h.high, rh: h.rh, temp: r1(h.temp, 0), dew: r1(h.dew, 0), wind: r1(h.wind, 0), seeing: r1(estimateSeeing(h), 1), precip_prob: h.precip });
      }
      return { source: w.source, note: w.note, site: s.name, moon: `${n.moonPhaseName}, ${Math.round(n.moonIllum * 100)}% lit, rises ${when(n.moonrise)}, sets ${when(n.moonset)}`, darkness: n.darkStart ? `${when(n.darkStart)}–${when(n.darkEnd)}` : 'no astronomical darkness', hours: rows };
    }

    case 'find_dark_sites': {
      const g = lpGrid.value; if (!g) return { error: 'Light-pollution map still loading.' };
      const s = site.value;
      const list = darkSites(g, s.lat, s.lon, input.radius_km ?? 150, input.count ?? 4);
      const out = list.map((d) => ({ lat: r1(d.lat, 3), lon: r1(d.lon, 3), sqm: r1(d.sqm, 2), bortle: bortle(d.sqm), km: Math.round(d.km) }));
      if (input.move_to_best && list[0]) await setSiteAt(list[0].lat, list[0].lon);
      return { from: s.name, here_sqm: r1(siteSQM.value, 2), sites: out, moved: !!(input.move_to_best && list[0]) };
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

// What the person chose, where they are in the app, and everything that follows from it.
import { batch, computed, effect, signal } from '@preact/signals';
import { HOR2WORLD, refracted, worldToAltAz } from '../core/camera';
import { loadCatalog, loadCities, loadLightPollution, type Catalog, type City, type Target } from '../core/catalog';
import { loadDistances, type Distances } from '../core/distances';
import { Frame } from '../core/ephemeris';
import { CAMERAS, GEAR_PRESETS, OPTICS, customOptic, type Gear, type Mount } from '../core/gear';
import { clamp, fmt, mulMV } from '../core/math';
import { OpenSky, type Opening } from '../core/opensky';
import { Night, Session, outlook as outlookOf, type Outlook, type Ranked } from '../core/session';
import { LightPollution, distanceKm, type Domes } from '../core/skyquality';
import { Clock, dayOf, instant, nightDate, plusDays, zoneOf, type Day, type Site } from '../core/time';
import { Weather, cachedWeather, fetchWeather } from '../core/weather';
import type { Layers } from '../gl/renderer';
import { SkyControl } from './control';
import { red } from './theme';

export type Tab = 'tonight' | 'sky' | 'targets' | 'gear' | 'cosmos';

// ---- remembered between visits
const read = <T,>(key: string, or: T): T => { try { const s = localStorage.getItem(`astra.${key}`); return s == null ? or : JSON.parse(s); } catch { return or; } };
const keep = (key: string, v: unknown) => { try { localStorage.setItem(`astra.${key}`, JSON.stringify(v)); } catch { /* private window */ } };
const SHOWN = { deepSky: true, planets: true, milkyWay: true, ground: true };
const LAYERS: Layers = { constellations: true, labels: true, deepSky: true, planets: true, milkyWay: true, clouds: true, ground: true, grid: false, frame: true, light: 'real' };
interface SavedGear { preset?: string; optic: string; aperture: number; focal: number; camera?: string; mount: Mount; barlow: number; imaging: boolean }
function readGear(): Gear {
  const first = GEAR_PRESETS[0].gear, j = read<SavedGear | null>('gear', null); if (!j) return first;
  const preset = GEAR_PRESETS.find((p) => p.id === j.preset), optic = j.optic === 'custom' ? customOptic(j.aperture, j.focal) : OPTICS.find((o) => o.id === j.optic);
  return optic ? { ...(preset?.gear ?? first), optic, camera: CAMERAS.find((c) => c.id === j.camera) ?? null, mount: j.mount, barlow: j.barlow, imaging: j.imaging, preset: preset?.id } : first;
}
interface SavedView { lat: number; lon: number; on: boolean; areas: Opening[] }
// a new fix of the same garden lands a few metres off
const nearView = (v: SavedView, s: Site) => distanceKm(v.lat, v.lon, s.lat, s.lon) < 0.3;
function readView(s: Site | null) { const v = s && read<SavedView[]>('views', []).find((x) => nearView(x, s)); return v?.areas?.length ? new OpenSky(v.on, v.areas) : null; }

export const site = signal<Site | null>(read<Site | null>('site', null));
export const gear = signal(readGear());
export const layers = signal<Layers>({ ...LAYERS, ...read<Partial<Layers>>('layers', {}), ...SHOWN });
export const saved = signal<ReadonlySet<string>>(new Set(read<string[]>('saved', [])));
red.value = read('red', false);
/** the part of the sky that can be seen from this place; null until it has been set up here */
export const myView = signal<OpenSky | null>(readView(site.value));
const NO_VIEW = new OpenSky();
export const open = computed(() => myView.value ?? NO_VIEW);

// ---- where they are in the app
export const tab = signal<Tab>('tonight');
/** target page on top of the current tab */ export const opened = signal<string | null>(null);
export const picking = signal(false);
export const about = signal(false);
/** over the sky */ export const searching = signal(false); export const showing = signal(false);
/** the sky view is showing the editor for My view */ export const shaping = signal(false);
/** selected object in the sky view */ export const selected = signal<string | null>(null);
export const sky = new SkyControl();

// ---- time. `now` is the real time, and what every screen shows. Only the slider under the live sky moves `time` away
// from it, and only for that sky: leaving it lets the time go back.
export const now = signal(Date.now());
export const live = signal(true);
export const time = signal(now.value);
export const today = signal<Day>(site.value ? planningDate(site.value) : dayOf('UTC', Date.now()));
/** the evening being planned */ export const date = signal<Day>(today.value);
const zone = computed(() => (site.value ? zoneOf(site.value) : Intl.DateTimeFormat().resolvedOptions().timeZone));
export const clock = computed(() => new Clock(zone.value));

// ---- what follows from it
export const catalog = signal<Catalog | null>(null);
export const cities = signal<City[]>([]);
export const lightPollution = signal<LightPollution | null>(null);
export const distances = signal<Distances | null>(null);
export const weather = signal<Weather | null>(null);
export const weatherState = signal<'loading' | 'ok' | 'stale' | 'offline'>('loading');
export const session = signal<Session | null>(null);
/** the moment to judge "at the moment" by: now, or the middle of another night when one is being planned */
export const moment = computed(() => (date.value === today.value ? now.value : session.value?.night.date === date.value ? session.value.night.middle : now.value));
const minute = computed(() => Math.floor(moment.value / 60000));
export const ranked = signal<Ranked[]>([]);
export const highlights = signal<Ranked[]>([]);
export const outlooks = signal<Outlook[]>([]);
export const outlook = signal<Outlook | null>(null);
export const domes = signal<Domes | null>(null);
export const locating = signal(false);
/** the catalogues could not be fetched */ export const broken = signal(false);

const breathe = () => new Promise<void>((r) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });
/** Works through a list in short turns so the page stays smooth; null once the answer is no longer wanted */
async function through<A, B>(list: readonly A[], f: (a: A) => B, wanted: () => boolean): Promise<B[] | null> {
  const out: B[] = []; let t = performance.now();
  for (const a of list) { out.push(f(a)); if (performance.now() - t > 12) { await breathe(); if (!wanted()) return null; t = performance.now(); } }
  return out;
}

let started = false;
export function load() {
  broken.value = false;
  loadLightPollution().then((b) => { lightPollution.value = new LightPollution(b); }).catch(() => { broken.value = true; });
  loadCatalog().then((c) => { catalog.value = c; }).catch(() => { broken.value = true; });
  loadCities().then((c) => { cities.value = c; }).catch(() => {});
  loadDistances().then((d) => { distances.value = d; }).catch(() => {});
}
export function start() {
  if (started) return; started = true;
  load();
  effect(() => { if (spot.value) void loadWeather(); });
  effect(() => { const s = site.value, l = lightPollution.value; domes.value = s && l ? l.domes(s) : null; });
  effect(() => { const s = site.value, c = catalog.value, l = lightPollution.value, o = shaping.value ? session.peek()?.open : open.value, g = gear.value, w = weather.value, d = date.value; if (s && c && l) void compute(s, g, w, d, c, l, o?.on ? o : NO_VIEW); });
  effect(() => { const s = site.value, w = weather.value, d = today.value; if (s) void week(s, w, d); });
  // re-judge "now" when the clock moves on
  effect(() => { if (tab.value !== 'sky') leaveSky(); });
  effect(() => { minute.value; const s = session.value; const t = setTimeout(() => void rejudge(s), 200); return () => clearTimeout(t); });
  setInterval(tick, 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) resume(); });
}
const spot = computed(() => (site.value ? `${site.value.lat},${site.value.lon}` : null));

let night: Night | null = null, job = 0;
async function compute(s: Site, g: Gear, w: Weather | null, d: Day, c: Catalog, l: LightPollution, o: OpenSky) {
  const old = session.peek();
  if (old && old.site === s && old.gear === g && old.weather === w && old.night.date === d && old.open === o) return;
  const mine = ++job, n = night?.date === d && night.site === s ? night : (night = new Night(s, d));
  const x = new Session(s, g, w, l.sqm(s.lat, s.lon, s.elev), n, c, o);
  batch(() => {
    // the curves and times can show straight away; the ranking follows
    if (old?.night !== n) { ranked.value = []; highlights.value = []; }
    session.value = x; outlook.value = outlookOf(n, w);
  });
  await breathe(); if (mine !== job) return;
  const at = x.snapshot(moment.peek()), all = await through([...at.solarTargets(), ...c.planned], (t) => x.rank(t, at), () => mine === job);
  if (!all) return;
  all.sort((a, b) => b.pick - a.pick);
  batch(() => { ranked.value = all; highlights.value = x.highlights(all, 8); });
}
let judging = 0;
async function rejudge(s: Session | null) {
  const list = ranked.peek(), mine = ++judging, same = () => mine === judging && session.peek() === s && ranked.peek() === list;
  if (!s || !list.length || document.hidden) return;
  const at = s.snapshot(moment.peek()), n = await through(list, (r) => s.refresh(r, at), same);
  if (n && same()) ranked.value = n;
}
let weeks = 0;
async function week(s: Site, w: Weather | null, from: Day) {
  const mine = ++weeks; await breathe();
  const l = await through([0, 1, 2, 3, 4, 5, 6], (i) => outlookOf(new Night(s, plusDays(from, i)), w), () => mine === weeks);
  if (l && mine === weeks) outlooks.value = l;
}

// ---- weather
async function loadWeather() {
  const s = site.peek(); if (!s) return;
  weather.value = null; weatherState.value = 'loading';
  const c = cachedWeather(s);
  if (c) { adopt(c); if (Date.now() - c.fetched < 45 * 60000) { weatherState.value = 'ok'; return; } }
  await refreshWeather();
}
let asking = 0;
export async function refreshWeather() {
  const s = site.peek(); if (!s) return;
  const mine = ++asking, at = spot.peek(), same = () => mine === asking && spot.peek() === at;
  weatherState.value = 'loading';
  try { const w = await fetchWeather(s); if (same()) { adopt(w); weatherState.value = 'ok'; } } catch { if (same()) weatherState.value = weather.peek() ? 'stale' : 'offline'; }
}
/** a forecast also tells us the place's time zone and height */
function adopt(w: Weather) {
  const s = site.peek(); if (!s) return;
  const t: Site = { ...s, tz: w.tz || s.tz, elev: s.elev || w.elevation };
  batch(() => { if (t.tz !== s.tz || t.elev !== s.elev) { site.value = t; keep('site', t); retime(); } weather.value = w; });
}
/** Called when the page comes back to the front */
function resume() {
  const away = Date.now() - now.peek(); now.value = Date.now();
  // after a while away, the app opens on the present
  if (live.peek() || away > 30 * 60000) goLive();
  const w = weather.peek();
  if (site.peek() && ((!w && weatherState.peek() !== 'loading') || (w && Date.now() - w.fetched > 90 * 60000))) void refreshWeather();
}

// ---- time
/** Tonight: the night under way, or after sunrise the one to come */
function planningDate(s: Site): Day {
  const now = Date.now(), d = nightDate(s, now), sunUp = new Frame(now, s).altitude('Sun') > -0.8;
  return dayOf(zoneOf(s), now) !== d && sunUp ? plusDays(d, 1) : d;
}
function retime() { const s = site.peek(); if (!s) return; const was = date.peek() === today.peek(); today.value = planningDate(s); if (was || live.peek()) date.value = today.value; }
function tick() { if (document.hidden) return; batch(() => { now.value = Date.now(); if (live.peek()) { time.value = now.peek(); if (Math.floor(now.peek() / 60000) % 5 === 0) retime(); } }); }
export function choose(t: number) { batch(() => { live.value = false; time.value = Math.round(t); }); }
export function goLive() {
  const s = site.peek();
  batch(() => { live.value = true; time.value = now.value = Date.now(); if (s) today.value = planningDate(s); date.value = today.value; });
}
const evening = (d: Day) => instant(zoneOf(site.peek()!), d, 22 * 60);
/** The sky is no longer in front: its slider goes back to where it started */
export function leaveSky() { if (date.peek() === today.peek()) goLive(); else choose(evening(date.peek())); }
export function plan(d: Day) {
  if (d === date.peek() || !site.peek()) return;
  if (d === today.peek()) goLive(); else batch(() => { choose(evening(d)); date.value = d; });
}

// ---- choices
export function setGear(g: Gear) {
  gear.value = g;
  keep('gear', { preset: g.preset, optic: g.optic.id, aperture: g.optic.aperture, focal: g.optic.focal, camera: g.camera?.id, mount: g.mount, barlow: g.barlow, imaging: g.imaging } satisfies SavedGear);
}
export function setLayers(l: Partial<Layers>) { layers.value = { ...layers.peek(), ...l }; keep('layers', layers.peek()); }
/** While its edges are being dragged; `keepView` saves it */
export function shape(o: OpenSky) { myView.value = o; }
export function keepView() {
  const s = site.peek(), o = myView.peek(); if (!s || !o) return;
  keep('views', [{ lat: s.lat, lon: s.lon, on: o.on, areas: o.areas }, ...read<SavedView[]>('views', []).filter((v) => !nearView(v, s)).slice(0, 29)]);
}
export function useView(on: boolean) { shape(open.peek().turned(on)); keepView(); }
export function editView() { batch(() => { useView(true); selected.value = null; shaping.value = true; }); }
export function doneShaping() { keepView(); shaping.value = false; sky.follow.value = false; sky.reset(); }
export function nightVision(on: boolean) { red.value = on; keep('red', on); }
export function toggleSaved(key: string) { const n = new Set(saved.peek()); if (!n.delete(key)) n.add(key); saved.value = n; keep('saved', [...n]); }

export function moveTo(s: Site) {
  batch(() => {
    site.value = s; keep('site', s); myView.value = readView(s); shaping.value = false; selected.value = null; live.value = true; time.value = now.value = Date.now();
    today.value = planningDate(s); date.value = today.value; picking.value = false;
  });
}
export const moveToCity = (c: City) => moveTo({ lat: c.lat, lon: c.lon, elev: 0, name: c.name, country: c.country });
export function moveToPoint(lat: number, lon: number, elev = 0, gps = false) {
  const n = nearest(lat, lon), name = n ? (n.km < 8 ? n.city.name : `${Math.floor(n.km)} km from ${n.city.name}`) : `${fmt(lat, 2)}°, ${fmt(lon, 2)}°`;
  moveTo({ lat, lon, elev, name, country: n?.city.country, tz: gps ? Intl.DateTimeFormat().resolvedOptions().timeZone : undefined, gps });
}
export function nearest(lat: number, lon: number): { city: City; km: number } | null {
  let best: { city: City; km: number } | null = null;
  for (const c of cities.peek()) if (Math.abs(c.lat - lat) < 3) { const km = distanceKm(lat, lon, c.lat, c.lon); if (!best || km < best.km) best = { city: c, km }; }
  return best;
}
/** Asks the browser where we are. Answers why not, or null when it worked. */
export function locate(): Promise<'denied' | 'unknown' | null> {
  if (!navigator.geolocation) return Promise.resolve('unknown');
  locating.value = true;
  return new Promise((done) => navigator.geolocation.getCurrentPosition(
    (p) => { locating.value = false; moveToPoint(p.coords.latitude, p.coords.longitude, Math.max(0, p.coords.altitude ?? 0), true); done(null); },
    (e) => { locating.value = false; done(e.code === e.PERMISSION_DENIED ? 'denied' : 'unknown'); },
    { timeout: 15000, maximumAge: 30 * 60000 },
  ));
}

// ---- looking things up
export function rankedOf(key: string): Ranked | null {
  const r = ranked.peek().find((x) => x.target.key === key), s = session.peek(); if (r || !s) return r ?? null;
  const at = s.snapshot(moment.peek()), t = s.find(key, at);
  return t ? s.rank(t, at) : null;
}
export function showInSky(key: string) {
  const s = session.peek(), at = s?.snapshot(time.peek()), found = at && s!.find(key, at); if (!s || !at || !found) return;
  batch(() => {
    // the sky opens on the time it already shows; when the target can't be seen then, on when it's best
    const h = at.frame.altAz(found.vec), best = rankedOf(key)?.best;
    if (best && (at.sun.alt > -8 || h.alt < 5 || !s.open.sees(h.alt, h.az))) choose(best.t);
    selected.value = key; opened.value = null; shaping.value = false; searching.value = false; tab.value = 'sky';
    const n = s.snapshot(time.peek()), t = s.find(key, n)!;
    sky.follow.value = false; sky.aim(worldToAltAz(refracted(mulMV(HOR2WORLD, mulMV(n.frame.toHor, t.vec)))), aimFov(t));
  });
}
const aimFov = (t: Target) => (t.kind === 'moon' ? 12 : t.kind === 'dso' ? clamp(((t.a ?? 5) / 60) * 6, 8, 40) : 40);

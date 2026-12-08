// Side effects that keep data in step with the site and time: light-pollution grid, weather, time zone, place names.
import { effect } from '@preact/signals';
import { lpGrid, simTime, site, weather, weatherState } from './state';
import { loadLP, haversineKm } from './data/lightpollution';
import { getWeather } from './data/weather';
import { loadCities, type City } from './data/catalog';
import type { Site } from './astro/ephem';

loadLP().then((g) => (lpGrid.value = g)).catch(() => {});

let reqId = 0;
let lastKey = '';
effect(() => {
  const s = site.value;
  const day = Math.floor(simTime.value.getTime() / (6 * 3600e3)); // refetch when the chosen time moves by a quarter day
  const key = `${s.lat.toFixed(3)},${s.lon.toFixed(3)},${day}`;
  if (key === lastKey) return;
  lastKey = key;
  const id = ++reqId;
  weatherState.value = 'loading';
  getWeather(s.lat, s.lon, simTime.peek()).then((w) => {
    if (id !== reqId) return;
    weather.value = w; weatherState.value = 'ok';
    const cur = site.peek();
    const patch: Partial<Site> = {};
    if (w.tz && cur.tz !== w.tz) patch.tz = w.tz;
    if (cur.utcOffset !== w.utcOffset) patch.utcOffset = w.utcOffset;
    if ((!cur.elev || cur.elev === 0) && w.elevation) patch.elev = w.elevation;
    if (Object.keys(patch).length) site.value = { ...cur, ...patch };
  }).catch(() => { if (id === reqId) { weatherState.value = 'error'; } });
});

let cities: City[] | null = null;
loadCities().then((c) => (cities = c));
/** Nearest populated place, for naming a picked point */
export async function nearestPlace(lat: number, lon: number) {
  const list = cities || (cities = await loadCities());
  let best: City | null = null, bd = 1e9;
  for (const c of list) {
    if (Math.abs(c[2] - lat) > 3) continue;
    const d = haversineKm(lat, lon, c[2], c[3]);
    if (d < bd) { bd = d; best = c; }
  }
  return best ? { name: best[0], country: best[1], km: bd, pop: best[4] } : null;
}

export async function setSiteAt(lat: number, lon: number, name?: string, extra: Partial<Site> = {}) {
  let label = name;
  let country = extra.country;
  if (!label) {
    const p = await nearestPlace(lat, lon);
    if (p) { label = p.km < 8 ? p.name : `${Math.round(p.km)} km from ${p.name}`; country = p.country; }
    else label = `${lat.toFixed(2)}°, ${lon.toFixed(2)}°`;
  }
  site.value = { lat, lon, elev: extra.elev ?? 0, name: label!, country, tz: extra.tz, utcOffset: undefined };
}

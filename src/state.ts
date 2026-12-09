// App state: Preact signals, persisted where it helps (site, gear, layers).
import { signal, effect } from '@preact/signals';
import type { Site } from './astro/ephem';
import { GEAR_PRESETS, type Gear } from './astro/gear';
import type { Weather } from './data/weather';
import type { LPGrid } from './data/lightpollution';

const load = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem('astra:' + k); return v ? { ...d, ...JSON.parse(v) } : d; } catch { return d; } };
const save = (k: string, v: unknown) => { try { localStorage.setItem('astra:' + k, JSON.stringify(v)); } catch { /* private mode */ } };

export const DEFAULT_SITE: Site = { lat: 38.7223, lon: -9.1393, elev: 50, name: 'Lisbon', country: 'PT', tz: 'Europe/Lisbon' };
export const site = signal<Site>(load('site', DEFAULT_SITE));
export const simTime = signal<Date>(new Date());
export const live = signal(true);
export const timeRate = signal(0); // sim seconds per real second when playing (0 = paused / live)
export const gear = signal<Gear>(load('gear', GEAR_PRESETS[2].gear));
export const view = signal<'sky' | 'cosmos'>((new URLSearchParams(location.search).get('view') as 'cosmos') || 'sky');
export const weather = signal<Weather | null>(null);
export const weatherState = signal<'idle' | 'loading' | 'ok' | 'error'>('idle');
export const lpGrid = signal<LPGrid | null>(null);
export const selected = signal<string | null>(null);
export const hovered = signal<string | null>(null);
export const sitePicker = signal(false);
export const gearOpen = signal(false);
export const chatOpen = signal(false);
export const creditsOpen = signal(false);
export const redLight = signal(false);
/** hide the side panels so only the sky remains */
export const focusMode = signal(false);
export const lowFx = signal(load('fx', { low: false }).low);

export interface Layers { constellations: boolean; labels: boolean; dso: boolean; grid: boolean; milkyway: boolean; clouds: boolean; ground: boolean; atmosphere: boolean; planets: boolean }
export const layers = signal<Layers>(load('layers', { constellations: true, labels: true, dso: true, grid: false, milkyway: true, clouds: true, ground: true, atmosphere: true, planets: true }));

export type TargetFilter = 'all' | 'planets' | 'galaxies' | 'nebulae' | 'clusters' | 'stars';
export const targetFilter = signal<TargetFilter>('all');
export const targetQuery = signal('');
export const minGrade = signal(1);

/** Requests from the agent or the UI to point a view somewhere */
export const skyAim = signal<{ key?: string; ra?: number; dec?: number; alt?: number; az?: number; fov?: number; n: number } | null>(null);
export const cosmosAim = signal<{ target: string; n: number } | null>(null);

effect(() => save('site', site.value));
effect(() => save('gear', gear.value));
effect(() => save('layers', layers.value));
effect(() => save('fx', { low: lowFx.value }));
effect(() => { document.documentElement.classList.toggle('redlight', redLight.value); });
effect(() => { document.documentElement.classList.toggle('lowfx', lowFx.value); });

// live clock
let last = performance.now();
function tick() {
  const now = performance.now();
  const dt = (now - last) / 1000; last = now;
  if (live.value) {
    if (Math.abs(simTime.value.getTime() - Date.now()) > 1000) simTime.value = new Date();
    else if (Math.floor(simTime.value.getTime() / 1000) !== Math.floor(Date.now() / 1000)) simTime.value = new Date();
  } else if (timeRate.value !== 0) {
    simTime.value = new Date(simTime.value.getTime() + dt * timeRate.value * 1000);
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

export function setTime(d: Date) { live.value = false; timeRate.value = 0; simTime.value = d; }
export function goLive() { live.value = true; timeRate.value = 0; simTime.value = new Date(); }

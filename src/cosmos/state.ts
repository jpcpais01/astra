// What the 3D atlas is showing and its own clock, which can run fast or backwards without touching the sky's.
import { signal } from '@preact/signals';
import type { Cosmos } from './Cosmos';

export interface CosmosInfo {
  key: string; name: string; sub: string; kind: string; blurb: string; facts?: Record<string, string>;
  altitudeKm: number; fromSunKm: number; fromEarthKm: number; camFromSunKm: number; flying: boolean; fov: number;
}
export const cosmosInfo = signal<CosmosInfo | null>(null);
export const cosmosOrbits = signal(true);
export const cosmosLabels = signal(true);
export const chatOpen = signal(false);
/** no blur and fewer pixels, for slower machines */ export const lowFx = signal(false);
/** where to fly next, from the list or from Astro */ export const cosmosAim = signal<{ target: string; n: number } | null>(null);
let engine: Cosmos | null = null;
export const setEngine = (c: Cosmos | null) => { engine = c; };
export const getCosmos = () => engine;

export const simTime = signal(new Date());
export const live = signal(true);
/** seconds of simulated time per real second when not live */ export const timeRate = signal(0);
export function setTime(d: Date) { live.value = false; timeRate.value = 0; simTime.value = d; }
export function goLive() { live.value = true; timeRate.value = 0; simTime.value = new Date(); }
/** Keeps the clock going while the atlas is open */
export function runClock() {
  let last = performance.now(), raf = 0;
  const tick = () => {
    const now = performance.now(), dt = now - last; last = now;
    if (live.peek()) { if (Date.now() - simTime.peek().getTime() >= 1000) simTime.value = new Date(); } else if (timeRate.peek()) simTime.value = new Date(simTime.peek().getTime() + dt * timeRate.peek());
    raf = requestAnimationFrame(tick);
  };
  tick();
  return () => cancelAnimationFrame(raf);
}

/** the highlight in the glass follows the pointer */
export function glassTrack(e: PointerEvent) {
  const el = e.currentTarget as HTMLElement, r = el.getBoundingClientRect();
  el.style.setProperty('--mx', `${e.clientX - r.left}px`); el.style.setProperty('--my', `${e.clientY - r.top}px`);
}

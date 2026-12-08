// Shared state for the 3D explorer (also driven by Astro).
import { signal } from '@preact/signals';
import type { Cosmos } from './Cosmos';

export interface CosmosInfo {
  key: string; name: string; sub: string; kind: string; blurb: string; facts?: Record<string, string>;
  altitudeKm: number; fromSunKm: number; fromEarthKm: number; camFromSunKm: number; flying: boolean; fov: number;
}
export const cosmosInfo = signal<CosmosInfo | null>(null);
export const cosmosOrbits = signal(true);
export const cosmosLabels = signal(true);
export const cosmosReady = signal(false);
let engine: Cosmos | null = null;
export const setEngine = (c: Cosmos | null) => { engine = c; cosmosReady.value = !!c; };
export const getCosmos = () => engine;

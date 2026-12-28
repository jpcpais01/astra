// The part of the sky an observer can really see from their spot: a balcony, a garden between houses, one side of a hill.
import { clamp, wrap180, wrap360 } from './math';

/** One open area, clockwise from one compass direction to another and between two heights, in degrees */
export interface Opening { from: number; to: number; low: number; high: number }
/** degrees of azimuth covered; the same start and end means all the way round */
export const widthOf = (a: Opening) => { const w = wrap360(a.to - a.from); return w < 0.5 ? 360 : w; };
export const covers = (a: Opening, az: number) => widthOf(a) >= 360 || wrap360(az - a.from) <= widthOf(a);

const SNAP = 4;
/** Several openings joined into one skyline. Where two meet or overlap there is no line between them. */
export class OpenSky {
  static readonly MAX = 6;
  /** lowest and highest visible height for each whole degree of azimuth; low above high means nothing is visible that way */
  readonly lows = new Float32Array(360).fill(91);
  readonly highs = new Float32Array(360).fill(-1);
  constructor(readonly on = false, readonly areas: Opening[] = [{ from: 90, to: 270, low: 15, high: 90 }]) {
    for (let i = 0; i < 360; i++) for (const a of areas) if (covers(a, i + 0.5)) { this.lows[i] = Math.min(this.lows[i], a.low); this.highs[i] = Math.max(this.highs[i], a.high); }
  }
  sees(alt: number, az: number) {
    if (!this.on) return true;
    const i = clamp(Math.floor(wrap360(az)), 0, 359);
    return alt >= this.lows[i] && alt <= this.highs[i];
  }
  turned(on: boolean) { return new OpenSky(on, this.areas); }
  with(index: number, a: Opening) { return new OpenSky(this.on, this.areas.map((x, i) => (i === index ? a : x))); }
  /** Another area that carries on where one ends, with the same heights to start from */
  extended(index: number): OpenSky {
    const a = this.areas[index];
    // as far as the next area, or a hand's width when there is room
    const room = Math.min(...this.areas.map((x) => { const d = wrap360(x.from - a.to); return d < 5 ? 360 : d; }));
    if (widthOf(a) >= 355 || this.areas.length >= OpenSky.MAX) return this;
    return new OpenSky(this.on, [...this.areas, { ...a, from: a.to, to: wrap360(a.to + Math.min(45, room, 360 - widthOf(a))) }]);
  }
  without(index: number): OpenSky { return this.areas.length === 1 ? this : new OpenSky(this.on, this.areas.filter((_, i) => i !== index)); }
  /** Moves one edge to a direction, clicking onto a neighbour's edge when close so the two areas join */
  turn(index: number, start: boolean, az: number): OpenSky {
    let z = wrap360(az);
    this.areas.forEach((b, i) => { if (i !== index) for (const e of [b.from, b.to]) if (Math.abs(wrap180(e - z)) < SNAP) z = e; });
    const n = { ...this.areas[index], [start ? 'from' : 'to']: z };
    return widthOf(n) < 5 || widthOf(n) >= 360 ? this : this.with(index, n);
  }
  raise(index: number, bottom: boolean, alt: number): OpenSky {
    const a = this.areas[index];
    if (bottom) return this.with(index, { ...a, low: clamp(alt, 0, a.high - 5) });
    const h = clamp(alt, a.low + 5, 90);
    return this.with(index, { ...a, high: h > 88 ? 90 : h });
  }
}
/** How the sky is lit: as it really is, without town light, or without Moon, haze and cloud too */
export type SkyLight = 'real' | 'no-city' | 'perfect';

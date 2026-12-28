import { fmt, wrap360 } from '../core/math';
const WINDS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
export const compass = (az: number) => WINDS[Math.round(wrap360(az) / 45) % 8];
/** A target's place in words: "71° up in the south" */
export const place = (alt: number, az: number) => (alt < 0 ? 'below the horizon' : alt > 80 ? 'almost overhead' : `${fmt(alt)}° up in the ${compass(az)}`);
export const magnitude = (m: number | null | undefined) => (m == null ? null : fmt(m, 1).replace('-', '−'));
export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

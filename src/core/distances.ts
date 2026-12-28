// How far things are, and how to say it. The table is built by scripts/build_distances.py and shared with the Android app.
import url from '../../android/core/src/main/resources/com/oazy/astra/core/distances.txt?url';
import type { Target } from './catalog';
import { fmt } from './math';

/** `rough`: read off a galaxy's redshift or a faint parallax, good to a fifth or so */
export interface Distance { ly: number; rough: boolean }
export type Distances = Map<string, Distance>;
export const loadDistances = (): Promise<Distances> => fetch(url).then((r) => r.text()).then((s) => new Map(s.split('\n').filter((l) => l.includes('|')).map((l) => {
  const [id, d] = l.trim().split('|');
  return [id, { ly: +d.replace('~', ''), rough: d[0] === '~' }];
})));
export const distanceOf = (d: Distances | null, t: Target): Distance | undefined =>
  t.kind === 'dso' ? d?.get(t.key.slice(4)) : t.kind === 'star' && t.star?.d ? { ly: t.star.d * 3.26156, rough: false } : undefined;

const short = (x: number) => String(+x.toFixed(2));
/** "8.6 light-years", "1,340 light-years", "About 62 million light-years" */
export function fmtDistance(d: Distance) {
  const x = +d.ly.toPrecision(d.rough ? 2 : 3);
  const s = x >= 1e9 ? `${short(x / 1e9)} billion` : x >= 1e6 ? `${short(x / 1e6)} million` : x < 100 ? short(x) : Math.round(x).toLocaleString('en-US');
  return `${d.rough ? 'About ' : ''}${s} light-years`;
}
/** How long light takes to cross a distance in the solar system: "36 light-minutes" */
export function fmtLightTime(au: number) {
  const s = au * 499.004784;
  return s < 90 ? `${fmt(s, 1)} light-seconds` : s < 5400 ? `${fmt(s / 60)} light-minutes` : `${fmt(s / 3600, 1)} light-hours`;
}

// How well can this observer see or image this object, from here, at this moment?
// Visual: contrast against the local sky vs the eye's threshold (a compact fit to Blackwell 1946 / Clark 1990), stellar
// limiting magnitude for points, resolution vs seeing for planets. Imaging: per-pixel SNR after an hour, and the exposure that follows from it.
import type { Target } from './catalog';
import { areaM2, dawes, fieldOf, isImaging, magnifications, maxSub, mountOf, smartOf, type Field, type Filter, type Gear, type Magnification, type Optic, type SmartScope } from './gear';
import { clamp, fmt, fmtSize } from './math';
import { NATURAL_SKY, airmass, nelm } from './skyquality';

export interface Conditions { skySB: number; k: number; seeing: number; alt: number; az: number; sunAlt: number; lat: number }
/** How much a target asks of you: the one judgement the app shows */
export type Effort = 'easy' | 'medium' | 'hard' | 'out';
export interface Verdict {
  score: number; notes: string[]; detail: [string, string][]; /** exposure that makes a good picture of a deep-sky object */ minutes?: number; /** the same under a natural sky, without light pollution or the Moon */ darkMinutes?: number;
  effort: Effort; /** "20 min" of exposure, or how easy it is to see */ label: string;
}
/** The most exposure worth suggesting for one night */
export const LONGEST = 300;
const STEPS = [5, 10, 15, 20, 25, 30, 40, 50, 60, 90, 120, 150, 180, 240, 300];
export const fmtMinutes = (m: number) => (m < 60 ? `${m} min` : `${fmt(m / 60, m % 60 ? 1 : 0)} h`);
/** exposure the signal is judged at; what a target needs follows from it */
const JUDGED = 60;

const BOOST: Record<string, number> = { galaxy: 1, 'galaxy-group': 0.6, globular: 1.6, open: 1.8, 'cluster+neb': 1.2, planetary: 0.4, nebula: 0.4, reflection: 0.3, remnant: 0.2, asterism: 1.6, double: 2, star: 2, dark: -2 };
/** Objects that shine in H-alpha and O III, where a dual-band filter wins */
export const isEmission = (type: string) => type === 'nebula' || type === 'cluster+neb' || type === 'planetary' || type === 'remnant';

/** Mean surface brightness, V mag/arcsec² */
export function surfaceBrightness(t: Target) {
  if (t.sb != null) return t.sb - 0.7; // OpenNGC gives B-band
  const a = t.a ?? 0.5, b = t.b ?? a * 0.75;
  return (t.mag ?? 13.5) + 2.5 * Math.log10((Math.PI / 4) * a * b * 3600);
}
const thresholdContrast = (theta: number, bg: number) => 10 ** (-1.35 + 0.12 * (clamp(bg, 14, 27) - 18)) * Math.sqrt(1 + ((25 + 8 * Math.max(0, bg - 21)) / Math.max(theta, 0.05)) ** 2);
const light = (o: Optic) => o.transmission * (1 - o.obstruction * o.obstruction);
function pointLimit(g: Gear, m: Magnification, sky: number) {
  const n = nelm(sky);
  return g.optic.kind === 'eye' ? n : n + 5 * Math.log10(g.optic.aperture / 7) + 2.5 * Math.log10(light(g.optic)) + 1.28 * Math.log10(7 / clamp(m.exitPupil, 0.5, 7));
}
const toScore = (logMargin: number) => clamp(50 + 40 * logMargin, 0, 100);
const seeingAt = (c: Conditions) => c.seeing * airmass(Math.max(c.alt, 5)) ** 0.6;

export const verdict = (score: number, notes: string[], detail: [string, string][], minutes?: number, darkMinutes?: number): Verdict => {
  const effort: Effort = minutes != null ? (score <= 0 || minutes > LONGEST ? 'out' : minutes <= 30 ? 'easy' : minutes <= 120 ? 'medium' : 'hard') : score >= 65 ? 'easy' : score >= 48 ? 'medium' : score >= 30 ? 'hard' : 'out';
  const label = effort === 'out' ? (score <= 0 ? 'Not up' : minutes != null ? `Over ${fmtMinutes(LONGEST)}` : 'Too faint') : minutes != null ? fmtMinutes(minutes) : { easy: 'Easy', medium: 'Visible', hard: 'Hard' }[effort];
  return { score, notes, detail, minutes, darkMinutes, effort, label };
};
function finish(score: number, c: Conditions, notes: string[], detail: [string, string][], need?: number, needDark?: number) {
  const round = (x?: number) => (x == null ? undefined : STEPS.find((s) => s >= x * 0.9) ?? Infinity), minutes = round(need), dark = round(needDark);
  if (c.alt < 0) return verdict(0, ['Below the horizon'], detail, minutes, dark);
  if (c.alt < 15) { score *= 0.55 + 0.03 * c.alt; notes.unshift(`Low in the sky at ${fmt(c.alt)}°`); }
  return verdict(Math.round(score), notes, detail, minutes, dark);
}

/** Judges the view through clear air. Clouds are reported separately, so a cloudy forecast doesn't hide what is up. */
export const evaluate = (t: Target, g: Gear, c: Conditions): Verdict => (isImaging(g) ? evalImaging(t, g, c) : evalVisual(t, g, c));

function evalVisual(t: Target, g: Gear, c: Conditions): Verdict {
  const notes: string[] = [], detail: [string, string][] = [], x = airmass(Math.max(c.alt, 1)), eye = g.optic.kind === 'eye', powers = magnifications(g);
  if (t.body) {
    const mag = (t.mag ?? 0) + c.k * x, see = seeingAt(c), diam = t.diam ?? 1;
    let best = -1;
    for (const o of powers) {
      const vis = pointLimit(g, o, c.skySB) - mag, res = Math.max(dawes(g), see, 60 / o.mag);
      let s = vis < 0 ? toScore(vis / 1.5 - 0.6) : eye ? 62 + Math.min(vis, 6) * 2 : toScore(Math.log10(Math.max(diam / res, 0.05) / 3));
      if (t.kind === 'moon') s = Math.max(s, eye ? 78 : 92);
      best = Math.max(best, s);
    }
    if (!eye) detail.push(['Finest detail', `${fmt(Math.max(dawes(g), see), 1)}"`]);
    if (see > 2.5 && t.kind === 'planet' && !eye) notes.push('Unsteady air will blur detail');
    if (c.sunAlt > -6 && (t.mag ?? 0) > -3) notes.push('The sky is still bright');
    return finish(best, c, notes, detail);
  }
  const a = t.a ?? (t.kind === 'star' ? 0 : 0.5), b = t.b ?? a * 0.75, mag = (t.mag ?? 13.5) + c.k * x;
  const contrast = 10 ** (-0.4 * (surfaceBrightness(t) - (BOOST[t.type] ?? 0.5) + c.k * x - c.skySB));
  let margin = -1, best = powers[0];
  for (const o of powers) {
    let m: number;
    if (t.kind === 'star' || a < 0.6 || t.type === 'double') m = 10 ** (0.4 * (pointLimit(g, o, c.skySB) - mag));
    else {
      const dim = (Math.min(o.exitPupil, 7) / 7) ** 2 * (eye ? 1 : light(g.optic));
      m = contrast / thresholdContrast(Math.sqrt(a * b) * o.mag, c.skySB - 2.5 * Math.log10(dim));
      // its total light still has to clear the stellar limit
      const lm = pointLimit(g, o, c.skySB) + (eye ? 0 : 1);
      if (mag > lm) m *= 10 ** (-0.8 * (mag - lm));
      if (a > o.tfov * 57) m *= 0.75;
    }
    if (m > margin) { margin = m; best = o; }
  }
  const lm = Math.log10(margin);
  if (a > best.tfov * 57 && !eye) notes.push(`Larger than the ${fmtSize(best.tfov * 60)} field`);
  if (lm < 0.15 && lm > -0.2) notes.push('Needs averted vision');
  if (c.skySB < 19.5 && t.kind === 'dso' && lm < 0.4) notes.push('Washed out by the bright sky');
  if (!eye) detail.push(['Best view', `${best.label}, ${fmtSize(best.tfov * 60)} field`]);
  detail.push(['Contrast', `${fmt(margin, 1)}× the eye's limit`]);
  return finish(toScore(lm), c, notes, detail);
}

/** photons/s/m² for V = 0 across a broadband (~300 nm) filter */
const F0 = 1e10;
function evalImaging(t: Target, g: Gear, c: Conditions): Verdict {
  const notes: string[] = [], detail: [string, string][] = [], cam = g.camera!, f = fieldOf(g)!;
  if (t.body) {
    const res = Math.max(dawes(g), seeingAt(c) * 0.55, 2.2 * f.scale), diam = t.diam ?? 1, px = diam / f.scale;
    let s = toScore(Math.log10(Math.max(diam / res, 0.05) / 3));
    detail.push(['Disk on sensor', `${fmt(px)} px`], ['Finest detail', `${fmt(res, 1)}"`]);
    if (t.kind === 'moon') { s = Math.max(s, 80); if (diam / 3600 > f.h) notes.push('Needs a mosaic for the full disk'); }
    else if (px < 25) notes.push(`Small: only ${fmt(px)} pixels across`);
    return finish(s, c, notes, detail);
  }
  const x = airmass(Math.max(c.alt, 1)), [sub, limit] = maxSub(g, c.lat, c.alt, c.az), n = Math.max(1, Math.floor((JUDGED * 60) / sub));
  // a dual-band filter keeps an emission nebula's light and drops most of the sky's
  const narrow = !!smartOf(g)?.filters.some((q) => q.narrow) && isEmission(t.type);
  const area = areaM2(g) * g.optic.transmission * (cam.mono ? 1 : 0.6);
  const sb = surfaceBrightness(t) - (BOOST[t.type] ?? 0.5) * 0.6 + c.k * x, bin = Math.max(1, Math.round(1.5 / f.scale)), px = (f.scale * bin) ** 2;
  const obj = F0 * 10 ** (-0.4 * sb) * px * area * cam.qe * (narrow ? 0.6 : 1), glow = (sb: number) => F0 * 10 ** (-0.4 * sb) * px * area * cam.qe * (narrow ? 0.12 : 1);
  const sky = glow(c.skySB), natural = Math.min(glow(NATURAL_SKY), sky);
  const exposure = n * sub, snrUnder = (back: number) => (obj * exposure) / Math.sqrt((obj + back) * exposure + n * (cam.rn * bin) ** 2 + 0.002 * exposure * bin * bin), snr = snrUnder(sky);
  // structure shows at lower signal when it spans many pixels
  let lm = Math.log10(Math.max(snr, 0.01) / 3.5) + 0.3 * Math.log10(clamp((t.a ?? 1) / 5, 0.5, 12));
  if (t.kind === 'star') return finish(toScore(Math.max(lm, 0.6)), c, notes, detail);
  const fill = (t.a ?? 1) / (f.w * 60);
  if (fill > 1.05) { const [w, h] = mosaic(t, f); notes.push(`Needs a ${w} × ${h} mosaic`); lm -= 0.15; }
  else if (fill < 0.04) { notes.push('Tiny in this field'); lm -= 0.25 * Math.log10(0.04 / Math.max(fill, 0.002)); }
  if (c.skySB < 19.5 && !narrow) notes.push(isEmission(t.type) ? 'Bright sky: a narrowband filter helps' : 'Bright sky: give it more time');
  if (!mountOf(g).tracks) notes.push('Untracked: short exposures only');
  detail.push(['Signal to noise', `${fmt(snr, snr < 10 ? 1 : 0)} per pixel`], ['Exposures', `${fmt(n)} × ${fmt(sub, sub < 5 ? 1 : 0)} s`], ['Exposure limit', limit], ['Fills', `${Math.round(Math.min(fill, 9.99) * 100)}% of the frame`]);
  const dark = exposureFor(lm + Math.log10(snrUnder(natural) / snr));
  return finish(toScore(lm), c, notes, detail, dark * ((obj + sky) / (obj + natural)) ** 0.75, dark);
}
/**
 * Minutes that make a picture worth keeping under a natural sky; light pollution then multiplies them. Signal over noise grows with the square root of time, but the judgement is of
 * an object's average surface: a faint one shows its bright heart sooner, and even a bright one gains from a proper stack.
 */
const exposureFor = (lm: number) => Math.max(10, JUDGED * (10 ** (2 * (0.2 - lm))) ** 0.6);

/** Panels needed to cover a target, with 15% overlap */
export function mosaic(t: Target, f: Field): [number, number] {
  const n = (size: number, field: number) => (size <= field ? 1 : Math.ceil((size - field) / (field * 0.85)) + 1);
  return [n((t.a ?? 1) / 60, f.w), n((t.b ?? t.a ?? 1) / 60, f.h)];
}
/** Which built-in filter to use, for smart telescopes that have them */
export function filterFor(t: Target, s: SmartScope): Filter | undefined {
  if (t.kind !== 'dso') return s.filters[0];
  return isEmission(t.type) ? s.filters.find((f) => f.narrow) ?? s.filters.at(-1) : s.filters[1] ?? s.filters[0];
}

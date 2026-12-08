// How well can *this* observer see or image *this* object right now?
// Visual: contrast against the local sky vs the eye's threshold contrast (a compact fit to Blackwell 1946 / Clark 1990),
// stellar limiting magnitude for point-like targets, resolving power vs seeing for planets.
// Imaging: per-pixel SNR after the planned integration, plus framing and sampling checks.
import { Gear, Magnification, areaM2, dawes, effFocal, magnifications, sensorFov, tracking } from './gear';
import { airmass, nelm } from './skyquality';
import { clamp, fmtSize } from './math';

export type TargetKind = 'planet' | 'moon' | 'sun' | 'dso' | 'star';
export interface Target {
  key: string; kind: TargetKind; name: string; sub: string; type: string;
  ra: number; dec: number; vec: [number, number, number];
  mag: number | null; a?: number; b?: number; pa?: number; sb?: number | null; diam?: number; // diam in arcsec (planets)
  messier?: number; con?: string; common?: string; ngc?: string;
}

export interface Conditions { skySB: number; k: number; seeing: number; cloud: number; alt: number; sunAlt: number }
export interface Verdict {
  score: number; grade: 0 | 1 | 2 | 3 | 4 | 5; label: string; why: string;
  best?: string; detail: Record<string, string>; margin: number;
}
export const GRADES = ['Not visible', 'Marginal', 'Fair', 'Good', 'Great', 'Superb'] as const;
export const gradeOf = (s: number): Verdict['grade'] => (s >= 85 ? 5 : s >= 70 ? 4 : s >= 55 ? 3 : s >= 42 ? 2 : s >= 28 ? 1 : 0);

const TYPE_BOOST: Record<string, number> = { galaxy: 1.0, 'galaxy-group': 0.6, globular: 1.6, open: 1.8, 'cluster+neb': 1.2, planetary: 0.4, nebula: 0.4, reflection: 0.3, remnant: 0.2, asterism: 1.6, double: 2, star: 2, dark: -2, other: 0.5 };

/** Mean surface brightness (V mag/arcsec²) of a target */
export function surfaceBrightness(t: Target) {
  const a = t.a || 0.5, b = t.b || a * 0.75;
  if (t.sb) return t.sb - 0.7; // OpenNGC gives B-band SB
  const m = t.mag ?? 13.5;
  return m + 2.5 * Math.log10(Math.PI / 4 * a * b * 3600);
}

/** Eye threshold contrast for a target of apparent size theta (arcmin) on background B (mag/arcsec² at the eye) */
function thresholdContrast(thetaArcmin: number, bgEye: number) {
  const cinf = 10 ** (-1.35 + 0.12 * (clamp(bgEye, 14, 27) - 18));
  const thc = 25 + 8 * Math.max(0, bgEye - 21);
  return cinf * Math.sqrt(1 + (thc / Math.max(thetaArcmin, 0.05)) ** 2);
}

function pointLimit(g: Gear, m: Magnification, skySB: number) {
  const n = nelm(skySB);
  if (g.optic.kind === 'eye') return n;
  const D = g.optic.aperture;
  const T = g.optic.transmission * (1 - g.optic.obstruction ** 2);
  const pupil = Math.min(m.exitPupil, 7);
  // light grasp over a 7 mm pupil, plus darkening of the background at higher power
  return n + 5 * Math.log10(D / 7) + 2.5 * Math.log10(T) + 1.6 * Math.log10(7 / Math.max(pupil, 0.5)) * 0.8;
}

const toScore = (logMargin: number) => clamp(50 + 40 * logMargin, 0, 100);

function finish(score: number, c: Conditions, notes: string[], detail: Record<string, string>, margin: number, best?: string): Verdict {
  let s = score;
  if (c.alt < 0) return { score: 0, grade: 0, label: 'Below horizon', why: 'Below the horizon at this time', detail, margin, best };
  if (c.alt < 15) { s *= 0.55 + 0.03 * c.alt; notes.unshift(`Low in the sky (${c.alt.toFixed(0)}°)`); }
  if (c.cloud > 0.15) { s *= 1 - 0.95 * clamp((c.cloud - 0.1) / 0.85, 0, 1); notes.unshift(`${Math.round(c.cloud * 100)}% cloud`); }
  const grade = gradeOf(s);
  return { score: Math.round(s), grade, label: GRADES[grade], why: notes[0] || (grade >= 4 ? 'Clear view' : ''), detail, margin, best };
}

export function evaluate(t: Target, g: Gear, c: Conditions): Verdict {
  if (t.kind === 'sun') return { score: 0, grade: 0, label: 'Never look', why: 'Solar observing needs a certified filter', detail: {}, margin: 0 };
  return g.mode === 'imaging' && g.camera ? evalImaging(t, g, c) : evalVisual(t, g, c);
}

function seeingAt(c: Conditions) { return c.seeing * Math.pow(airmass(Math.max(c.alt, 5)), 0.6); }

function evalVisual(t: Target, g: Gear, c: Conditions): Verdict {
  const notes: string[] = [];
  const detail: Record<string, string> = {};
  const X = airmass(Math.max(c.alt, 1));
  const opts = magnifications(g);
  if (t.kind === 'planet' || t.kind === 'moon') {
    const mag = (t.mag ?? 0) + c.k * X;
    const see = seeingAt(c);
    // brightness against the (possibly twilit) sky
    let best: { s: number; o: Magnification; lm: number } | null = null;
    for (const o of opts) {
      const lm = pointLimit(g, o, c.skySB);
      const vis = lm - mag;
      const res = Math.max(dawes(g), see, 60 / o.mag);
      const ratio = (t.diam || 1) / res;
      let s = vis < 0 ? toScore(vis / 1.5 - 0.6) : g.optic.kind === 'eye' ? 62 + Math.min(vis, 6) * 2 : toScore(Math.log10(Math.max(ratio, 0.05) / 3));
      if (t.kind === 'moon') s = Math.max(s, g.optic.kind === 'eye' ? 78 : 92);
      if (!best || s > best.s) best = { s, o, lm };
    }
    if (!best) return finish(0, c, notes, detail, 0);
    detail['Apparent size'] = t.diam ? `${t.diam.toFixed(t.diam > 100 ? 0 : 1)}″` : '—';
    detail['Resolution'] = `${Math.max(dawes(g), see).toFixed(2)}″ (optics ${dawes(g).toFixed(2)}″, seeing ${see.toFixed(1)}″)`;
    if (see > 2.5 && t.kind === 'planet') notes.push('Turbulent air will blur detail');
    if (c.sunAlt > -6 && t.kind === 'planet' && (t.mag ?? 0) > -3) notes.push('Bright twilight sky');
    return finish(best.s, c, notes, detail, best.lm - mag, g.optic.kind === 'telescope' ? best.o.label : undefined);
  }

  const a = t.a || (t.kind === 'star' ? 0 : 0.5), b = t.b || a * 0.75;
  const magExt = (t.mag ?? 13.5) + c.k * X;
  const sbObj = surfaceBrightness(t) - (TYPE_BOOST[t.type] ?? 0.5) + c.k * X;
  const contrast = 10 ** (-0.4 * (sbObj - c.skySB));
  detail['Sky background'] = `${c.skySB.toFixed(2)} mag/″²`;
  if (t.kind !== 'star') detail['Object brightness'] = `${(sbObj).toFixed(1)} mag/″² (effective)`;
  let best: { lm: number; o: Magnification; margin: number } | null = null;
  for (const o of opts) {
    let margin: number;
    if (t.kind === 'star' || a < 0.6 || t.type === 'double') {
      margin = 10 ** (0.4 * (pointLimit(g, o, c.skySB) - magExt));
    } else {
      const T = g.optic.kind === 'eye' ? 1 : g.optic.transmission * (1 - g.optic.obstruction ** 2);
      const dim = (Math.min(o.exitPupil, 7) / 7) ** 2 * T;
      const bgEye = c.skySB - 2.5 * Math.log10(dim);
      const theta = Math.sqrt(a * b) * o.mag;
      margin = contrast / thresholdContrast(theta, bgEye);
      // integrated light still has to clear the stellar limit for compact faint things
      const lm = pointLimit(g, o, c.skySB) + 1.2;
      if (magExt > lm) margin *= 10 ** (-0.4 * (magExt - lm));
      if (a > o.tfov * 60 * 0.95) margin *= 0.75; // only part of it fits
    }
    if (!best || margin > best.margin) best = { lm: pointLimit(g, o, c.skySB), o, margin };
  }
  if (!best) return finish(0, c, notes, detail, 0);
  const lmar = Math.log10(best.margin);
  if (a > best.o.tfov * 60 * 0.95 && g.optic.kind !== 'eye') notes.push(`Larger than the ${fmtSize(best.o.tfov * 60)} field`);
  if (lmar < 0.15 && lmar > -0.2) notes.push('Averted vision needed');
  if (c.skySB < 19.5 && t.kind === 'dso' && lmar < 0.4) notes.push('Washed out by bright sky');
  detail['Contrast margin'] = `${best.margin.toFixed(2)}×`;
  if (g.optic.kind !== 'eye') detail['Best view'] = `${best.o.label}, ${fmtSize(best.o.tfov * 60)} field, ${best.o.exitPupil.toFixed(1)} mm exit pupil`;
  return finish(toScore(lmar), c, notes, detail, best.margin, g.optic.kind === 'telescope' ? best.o.label : undefined);
}

/** photons/s/m² for V = 0 across a ~300 nm broadband (RGB) filter */
const F0 = 1.0e10;

function evalImaging(t: Target, g: Gear, c: Conditions): Verdict {
  const notes: string[] = [];
  const detail: Record<string, string> = {};
  const cam = g.camera!;
  const fov = sensorFov(g)!;
  const X = airmass(Math.max(c.alt, 1));
  const area = areaM2(g) * g.optic.transmission * (cam.mono ? 1 : 0.6);
  const qe = cam.qe;
  const scale = fov.scale;
  detail['Image scale'] = `${scale.toFixed(2)}″/px`;
  detail['Field'] = `${fmtSize(fov.w * 60)} × ${fmtSize(fov.h * 60)}`;
  if (t.kind === 'planet' || t.kind === 'moon') {
    const lucky = seeingAt(c) * 0.55;
    const res = Math.max(dawes(g), lucky, 2.2 * scale);
    const ratio = (t.diam || 1) / res;
    let s = toScore(Math.log10(Math.max(ratio, 0.05) / 3));
    const px = (t.diam || 1) / scale;
    detail['Disk on sensor'] = `${px.toFixed(0)} px`;
    detail['Resolution'] = `${res.toFixed(2)}″`;
    if (2.2 * scale > Math.max(dawes(g), lucky)) notes.push(`Undersampled: a ${(effFocal(g) * 2.2 * scale / Math.max(dawes(g), lucky) / g.optic.focal).toFixed(1)}× Barlow would help`);
    if (t.kind === 'moon') { s = Math.max(s, 80); if ((t.diam || 1800) / 60 > fov.w * 60) notes.push('Mosaic needed for the full disk'); }
    if (px > cam.w) notes.push('Larger than the sensor');
    return finish(s, c, notes, detail, ratio);
  }
  const minutes = g.exposure || 60;
  const sub = tracking(g) ? Math.min(300, minutes * 60) : Math.min(30, 300 / (effFocal(g) / 50)); // untracked: NPF-ish limit
  if (!tracking(g)) notes.push(`Untracked: ${sub.toFixed(sub < 3 ? 1 : 0)} s subs only`);
  const nSub = Math.max(1, Math.floor(minutes * 60 / sub));
  const T = nSub * sub;
  const sbObj = surfaceBrightness(t) - (TYPE_BOOST[t.type] ?? 0.5) * 0.6 + c.k * X;
  const pxSolid = scale * scale;
  // bin to ~1.5" if heavily oversampled (common practice)
  const bin = Math.max(1, Math.round(1.5 / scale));
  const pxA = pxSolid * bin * bin;
  const So = F0 * 10 ** (-0.4 * sbObj) * pxA * area * qe;
  const Ss = F0 * 10 ** (-0.4 * c.skySB) * pxA * area * qe;
  const snr = (So * T) / Math.sqrt((So + Ss) * T + nSub * (cam.rn ** 2) * bin * bin + 0.002 * T * bin * bin);
  let lm = Math.log10(Math.max(snr, 0.01) / 12);
  const size = t.a || 1;
  const fill = size / (Math.max(fov.w, fov.h) * 60);
  if (fill > 1.05) { notes.push('Mosaic needed to fit it'); lm -= 0.15; }
  else if (fill < 0.04 && size < 3) { notes.push('Tiny in this field'); lm -= 0.25 * Math.log10(0.04 / Math.max(fill, 0.002)); }
  detail['SNR'] = `${snr.toFixed(snr < 10 ? 1 : 0)} per pixel after ${minutes} min`;
  detail['Sub-exposures'] = `${nSub} × ${sub < 10 ? sub.toFixed(1) : Math.round(sub)} s${bin > 1 ? `, bin ${bin}×${bin}` : ''}`;
  detail['Frame fill'] = `${Math.round(Math.min(fill, 9.99) * 100)}% of the long side`;
  if (c.skySB < 19.5) notes.push('Bright sky: consider a narrowband filter');
  return finish(toScore(lm), c, notes, detail, snr);
}

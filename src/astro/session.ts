// The observing session: conditions at the chosen instant and a ranked list of targets for the chosen gear.
import { computed, signal } from '@preact/signals';
import { gear, lpGrid, simTime, site, weather } from '../state';
import { BodyState, Night, PLANETS, PlanetId, Site, altaz, bodyState, computeNight, horMatrix, lstDeg, nightStart } from './ephem';
import { NATURAL_SKY, SkyContext, bortle, extinctionK, skyBrightnessAt, zenithSky } from './skyquality';
import { estimateSeeing, hourAt, type Hour } from '../data/weather';
import { sqmAt } from '../data/lightpollution';
import { evaluate, Target, Verdict } from './quality';
import { DSO, StarData, StarName, dsoTarget, loadDSO, loadStarNames, loadStars, starTarget } from '../data/catalog';
import { D2R, radec2vec } from './math';

export const dsoList = signal<DSO[]>([]);
export const starNames = signal<StarName[]>([]);
export const starData = signal<StarData | null>(null);
loadDSO().then((d) => (dsoList.value = d));
loadStarNames().then((d) => (starNames.value = d));
loadStars().then((d) => (starData.value = d));

/** minute-resolution time so heavy derived values don't recompute every frame */
export const minuteTime = computed(() => Math.floor(simTime.value.getTime() / 60000) * 60000);

export const siteSQM = computed(() => (lpGrid.value ? sqmAt(lpGrid.value, site.value.lat, site.value.lon, site.value.elev) : 21.0));

export const night = computed<Night>(() => computeNight(new Date(minuteTime.value), site.value));
// keep the night stable while scrubbing within it
let nightKey = '';
let nightVal: Night | null = null;
export const stableNight = computed(() => {
  const s = site.value;
  const k = `${s.lat},${s.lon},${nightStart(new Date(minuteTime.value), s).getTime()}`;
  if (k !== nightKey || !nightVal) { nightKey = k; nightVal = computeNight(new Date(minuteTime.value), s); }
  return nightVal;
});

export interface Snapshot {
  t: number; site: Site; M: number[]; sun: BodyState; moon: BodyState; planets: BodyState[];
  hour: Hour | null; ctx: SkyContext; zenith: number; bortle: number; seeing: number; nelm: number;
}
export function snapshotAt(t: number, s: Site = site.value): Snapshot {
  const d = new Date(t);
  const M = horMatrix(d, s);
  const sun = bodyState('Sun', d, s, M);
  const moon = bodyState('Moon', d, s, M);
  const planets = PLANETS.map((p) => bodyState(p, d, s, M));
  const hour = hourAt(weather.value, t);
  const seeing = estimateSeeing(hour);
  const k = extinctionK(s.elev || weather.value?.elevation || 0, hour?.aod, hour?.rh);
  const ctx: SkyContext = {
    sqmSite: siteSQM.value, sunAlt: sun.alt, moonAlt: moon.alt, moonAz: moon.az, moonPhaseAngle: moon.phaseAngle, moonIllum: moon.phase,
    k, cloud: hour ? hour.cloud / 100 : 0, seeing,
  };
  const zenith = zenithSky(ctx);
  return { t, site: s, M, sun, moon, planets, hour, ctx, zenith, bortle: bortle(siteSQM.value), seeing, nelm: 7.93 - 5 * Math.log10(10 ** (4.316 - zenith / 5) + 1) };
}
export const snapshot = computed(() => snapshotAt(minuteTime.value, site.value));

export interface Ranked { t: Target; v: Verdict; alt: number; az: number; best?: { time: number; alt: number; v: Verdict }; hoursUp: number }

function planetTarget(b: BodyState): Target {
  const names: Record<string, string> = { Moon: 'The Moon' };
  const sub = b.id === 'Moon' ? `${Math.round(b.phase * 100)}% lit` : `${b.mag.toFixed(1)} mag · ${b.diamArcsec.toFixed(1)}″`;
  return { key: `planet:${b.id}`, kind: b.id === 'Moon' ? 'moon' : 'planet', name: names[b.id] || b.id, sub, type: b.id === 'Moon' ? 'moon' : 'planet', ra: b.ra, dec: b.dec, vec: b.vec, mag: b.mag, diam: b.diamArcsec };
}

/** Every target we consider, with fixed objects cached */
let fixedCache: Target[] | null = null; let fixedFor: unknown = null;
export function allTargets(snap: Snapshot): Target[] {
  const d = dsoList.value, sn = starNames.value, sd = starData.value;
  if (fixedFor !== d || !fixedCache || (sd && fixedCache.every((t) => t.kind !== 'star') && sn.length)) {
    fixedFor = d;
    const stars = sd ? sn.filter((s) => s.n && s.m < 3.2).map((s) => starTarget(s, sd)) : [];
    fixedCache = [...d.map(dsoTarget), ...stars];
  }
  return [...[snap.moon, ...snap.planets].map(planetTarget), ...fixedCache];
}

function condFor(snap: Snapshot, alt: number, az: number) {
  return { skySB: skyBrightnessAt(snap.ctx, alt, az), k: snap.ctx.k, seeing: snap.seeing, cloud: snap.ctx.cloud, alt, sunAlt: snap.sun.alt };
}

export function evaluateTarget(t: Target, snap: Snapshot): Ranked {
  const h = altaz(snap.M, t.vec);
  const v = evaluate(t, gear.value, condFor(snap, h.alt, h.az));
  return { t, v, alt: h.alt, az: h.az, hoursUp: 0 };
}

/** Sample the dark window and find when each object is best placed; returns sampled snapshots for reuse. */
export function nightSamples(n: Night, s: Site) {
  const a = (n.darkStart ?? n.nauticalDusk ?? n.civilDusk ?? n.sunset ?? new Date(n.start.getTime() + 6 * 3600e3)).getTime();
  const b = (n.darkEnd ?? n.nauticalDawn ?? n.civilDawn ?? n.sunrise ?? new Date(n.start.getTime() + 18 * 3600e3)).getTime();
  const steps = Math.max(2, Math.min(36, Math.ceil((b - a) / (30 * 60e3))));
  const out: { t: number; lst: number }[] = [];
  for (let i = 0; i <= steps; i++) { const t = a + ((b - a) * i) / steps; out.push({ t, lst: lstDeg(new Date(t), s) }); }
  return out;
}

/** Ranking at the selected instant, plus each object's best moment of the night */
export const ranked = computed<Ranked[]>(() => {
  const snap = snapshot.value; const s = site.value; const g = gear.value; void g;
  const list = allTargets(snap);
  const n = stableNight.value;
  const samples = nightSamples(n, s);
  const sinPhi = Math.sin(s.lat * D2R), cosPhi = Math.cos(s.lat * D2R);
  // a few full snapshots across the night for sky brightness (moon/twilight) — reuse per sample
  const sampleSnaps = samples.filter((_, i) => i % 3 === 0).map((x) => snapshotAt(x.t, s));
  const out: Ranked[] = [];
  for (const t of list) {
    const r = evaluateTarget(t, snap);
    // altitude through the night via hour angle (fast)
    const sd = Math.sin(t.dec * D2R), cd = Math.cos(t.dec * D2R);
    let bestAlt = -90, bestT = samples[0].t, up = 0;
    const stepH = samples.length > 1 ? (samples[1].t - samples[0].t) / 3600e3 : 0;
    for (const x of samples) {
      const H = (x.lst - t.ra) * D2R;
      const alt = Math.asin(sinPhi * sd + cosPhi * cd * Math.cos(H)) / D2R;
      if (alt > bestAlt) { bestAlt = alt; bestT = x.t; }
      if (alt > 30) up += stepH;
    }
    r.hoursUp = up;
    if (bestAlt > 0) {
      const ss = sampleSnaps.reduce((p, c) => (Math.abs(c.t - bestT) < Math.abs(p.t - bestT) ? c : p), sampleSnaps[0]);
      const h = altaz(ss.M, t.vec);
      r.best = { time: bestT, alt: bestAlt, v: evaluate(t, g, condFor(ss, h.alt, h.az)) };
    }
    out.push(r);
  }
  out.sort((a, b) => b.v.score - a.v.score || (b.best?.v.score ?? 0) - (a.best?.v.score ?? 0));
  return out;
});

export const conditionsSummary = computed(() => {
  const s = snapshot.value;
  return {
    sqm: siteSQM.value, zenith: s.zenith, bortle: s.bortle, nelm: s.nelm, seeing: s.seeing, k: s.ctx.k,
    cloud: s.hour?.cloud ?? null, rh: s.hour?.rh ?? null, temp: s.hour?.temp ?? null, dew: s.hour?.dew ?? null, wind: s.hour?.wind ?? null,
    moonIllum: s.moon.phase, moonAlt: s.moon.alt, sunAlt: s.sun.alt, natural: NATURAL_SKY,
  };
});

export const findTarget = (key: string) => {
  const snap = snapshot.value;
  return allTargets(snap).find((t) => t.key === key) || null;
};

export function planetVec(id: PlanetId, t: number, s: Site) { return bodyState(id, new Date(t), s).vec; }
export { radec2vec };

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { typeName, type Target } from '../core/catalog';
import { distanceOf, fmtDistance, fmtLightTime } from '../core/distances';
import { KM_PER_AU } from '../core/ephemeris';
import { fieldOf, gearName, isImaging, maxSub, smartOf } from '../core/gear';
import { fmt, fmtSize } from '../core/math';
import { LONGEST, filterFor, fmtMinutes, mosaic } from '../core/quality';
import { moonPhaseName, within, type Ranked, type Session, type Snapshot } from '../core/session';
import { bortle } from '../core/skyquality';
import type { Span } from '../core/time';
import * as m from './model';
import { Keys, NightChart } from './night';
import { Facts, Heading, Loading, Panel, RoundButton, SolidButton, T } from './parts';
import { CloseUp, FramedPicture, framing } from './pictures';
import { effortInk } from './rows';
import { capital, magnitude, place } from './words';

export function TargetScreen({ id }: { id: string }) {
  const s = m.session.value, ranked = m.ranked.value, minute = Math.floor(m.moment.value / 60000), box = useRef<HTMLDivElement>(null);
  const r = useMemo(() => m.rankedOf(id), [id, s, ranked]), snap = useMemo(() => s?.snapshot(m.moment.peek()), [s, minute]);
  useEffect(() => { box.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !m.about.peek() && !m.picking.peek()) { e.preventDefault(); m.opened.value = null; } };
    addEventListener('keydown', key, true); return () => removeEventListener('keydown', key, true);
  }, []);
  const back = <RoundButton i="back" label="Back" glass class="d-back" onClick={() => { m.opened.value = null; }} />;
  if (!s || !r || !snap) return <div class="d-page" ref={box} tabIndex={-1}>{back}<Loading>{s && m.catalog.value && !m.rankedOf(id) ? 'There is no such object in the catalogue.' : 'Reading the sky'}</Loading></div>;
  return <div class="d-page" ref={box} tabIndex={-1} aria-label={r.target.name}><Page s={s} r={r} snap={snap} back={back} /></div>;
}

function Page({ s, r, snap, back }: { s: Session; r: Ranked; snap: Snapshot; back: preact.JSX.Element }) {
  const t = r.target, best = r.best, v = best?.verdict, clock = m.clock.value, saved = m.saved.value.has(t.key), imaging = isImaging(s.gear), con = t.con && m.catalog.value?.constellations.get(t.con)?.name;
  const path = useMemo(() => s.path(t), [s, t.key]), seen = useMemo(() => (s.open.on ? s.inView(path).filter((x) => x[1] - x[0] >= 5 * 60000) : null), [s, path]);
  const asks = !v ? (s.open.on ? 'Not in your view' : 'Not up tonight') : v.minutes != null ? `${v.label} to shoot` : t.kind === 'moon' ? 'Easy, just a snapshot'
    : imaging && t.kind === 'planet' ? (v.notes.some((n) => n.startsWith('Small')) ? 'Easy, but tiny' : 'Easy') : { easy: 'Easy to see', medium: 'Visible', hard: 'Hard to see', out: v.label }[v.effort];
  return <>
    <div class="d-scroll">
      <Preview s={s} t={t} snap={snap}>{back}</Preview>
      <div class="d-body">
        <T s="title" as="h1">{t.name}</T>
        <T s="small" c="ink3" style={{ paddingTop: '4px' }}>{t.kind === 'moon' ? moonPhaseName(s.night.moonPhase) : [typeName(t), con && `in ${con}`, t.alias].filter(Boolean).join(' · ')}</T>
        <T s="heading" c={effortInk(v?.effort ?? 'out')} style={{ paddingTop: '18px' }}>{asks}</T>
        <T c="ink2" as="p" style={{ paddingTop: '4px' }}>{best ? `Best at ${clock.time(best.t)}, ${place(best.alt, best.az)}.${(best.cloud ?? 0) > 0.5 ? ' Clouds are likely then.' : ''}` : s.open.on ? "It doesn't cross the sky you marked as your view this night." : 'It stays too low to see from here this night.'}</T>
        {best && !!seen?.length && <T c="ink2" as="p" style={{ paddingTop: '4px' }}>{`In your view ${seen.map((x) => `from ${clock.range(x)}`).join(' and ')}.`}</T>}
        <Height s={s} r={r} path={path} />
        {t.kind !== 'star' && best && v!.score > 0 && <How s={s} r={r} seen={seen} />}
        <Heading top={18}>Details</Heading>
        <Facts rows={facts(t, r, snap)} />
      </div>
    </div>
    <div class="d-foot"><SolidButton i="save" fill={saved} quiet onClick={() => m.toggleSaved(t.key)}>{saved ? 'Saved' : 'Save'}</SolidButton><SolidButton i="aim" class="wide" onClick={() => m.showInSky(t.key)}>Show in the sky</SolidButton></div>
  </>;
}

/** What the gear sees: the target at its true size in the sensor's or eyepiece's field, and a close look when that is tiny */
function Preview({ s, t, snap, children }: { s: Session; t: Target; snap: Snapshot; children: preact.JSX.Element }) {
  const g = s.gear, f = framing(t, g), [photo, setPhoto] = useState(false), small = f.size > 0 && f.size / f.fov < 0.09;
  const field = f.w == null || f.h == null ? `${fmtSize(f.fov * 60)} across` : f.circle ? `What you see, ${fmtSize(f.w * 60)} across` : `One ${gearName(g)} frame, ${fmt(f.w, 1)}° × ${fmt(f.h, 1)}°`;
  return (
    <div class="d-preview">
      <FramedPicture t={t} snap={snap} gear={g} size={720} onPhoto={setPhoto} />
      <div class="d-caption"><T s="label" c="ink2">{field + (photo && !t.body ? '. Photo: DSS2' : '')}</T>{small && <span class="d-close"><T s="label" c="ink3" as="span">Close-up</T><CloseUp t={t} snap={snap} /></span>}</div>
      {children}
    </div>
  );
}

function Height({ s, r, path }: { s: Session; r: Ranked; path: { alt: number; az: number }[] }) {
  const n = s.night, now = m.date.value === m.today.value && within(m.now.value, n.span) ? m.now.value : null;
  return (
    <Panel pad={14} class="d-height">
      <T s="small" c="ink3" style={{ padding: '0 4px 10px' }}>Height through the night</T>
      <NightChart night={n} weather={m.weather.value} now={now} altitudes={path.map((p) => p.alt)} visible={s.open.on ? (i) => s.open.sees(path[i].alt, path[i].az) : undefined} best={r.best?.t} label={`Height of ${r.target.name} through the night`} />
      <Keys of={[...(r.best ? [['good', 'Best time'] as ['good', string]] : []), ...(now != null ? [['sun', 'Now'] as ['sun', string]] : []), ['ink4', 'Moon']]} />
    </Panel>
  );
}

function How({ s, r, seen }: { s: Session; r: Ranked; seen: Span[] | null }) {
  const g = s.gear, t = r.target, at = r.best!, smart = smartOf(g), rows: [string, string][] = [];
  if (isImaging(g)) {
    const [sub] = maxSub(g, s.site.lat, at.alt, at.az), need = at.verdict.minutes, filter = smart && filterFor(t, smart);
    if (filter) rows.push(['Filter', filter.name]);
    if (need == null) rows.push(['Method', t.kind === 'moon' ? 'Very short exposures' : 'A short video, stacked']);
    else {
      const total = Math.min(need, LONGEST), open = seen ? Math.floor(seen.reduce((a, x) => a + x[1] - x[0], 0) / 60000) : Infinity, [w, h] = mosaic(t, fieldOf(g)!);
      rows.push(['Exposures', `${Math.max(1, Math.floor((total * 60) / sub))} × ${fmt(sub, sub < 5 ? 1 : 0)} s${smart && g.mount === 'eq' ? ' in EQ mode' : ''}`]);
      const b = `Bortle ${bortle(s.sqm)}`, dark = at.verdict.darkMinutes;
      rows.push(['Light pollution', dark != null && dark < need ? `${b}. Only ${fmtMinutes(dark)} in a dark sky` : b]);
      if (open < total) rows.push(['In your view for', `${fmtMinutes(open)}, so spread it over several nights`]);
      if (w * h > 1) rows.push(['Framing', `${w} × ${h} mosaic`]);
    }
  } else {
    const view = at.verdict.detail.find(([a]) => a === 'Best view');
    if (view) rows.push(['Eyepiece', view[1]]);
    if (t.kind === 'dso' && g.optic.kind !== 'eye') rows.push(['Tip', 'Give your eyes 20 minutes in the dark, and look slightly to the side of it.']);
  }
  return rows.length ? <><Heading top={18}>{isImaging(g) ? 'How to shoot it' : 'How to see it'}</Heading><Facts rows={rows} /></> : null;
}

function facts(t: Target, r: Ranked, snap: Snapshot): [string, string][] {
  const out: [string, string][] = [], b = t.body && snap.body(t.body), d = distanceOf(m.distances.value, t), mag = magnitude(t.mag);
  if (m.date.value === m.today.value) out.push(['Right now', capital(place(r.now.alt, r.now.az)) + (r.now.alt > 0 && !m.open.value.sees(r.now.alt, r.now.az) ? ', outside your view' : '')]);
  if (b) out.push(['Distance', `${t.body === 'Moon' ? `${Math.round(b.distAU * KM_PER_AU).toLocaleString('en-US')} km` : `${fmt(b.distAU, 2)} AU`}, ${fmtLightTime(b.distAU)}`]); else if (d) out.push(['Distance', fmtDistance(d)]);
  if (mag) out.push(['Magnitude', mag]);
  if (t.a != null) out.push(['Size', t.b != null && t.b !== t.a ? `${fmtSize(t.a)} × ${fmtSize(t.b)}` : fmtSize(t.a)]);
  return out;
}

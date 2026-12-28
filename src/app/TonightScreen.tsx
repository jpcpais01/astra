import { useMemo } from 'preact/hooks';
import { gearName, isImaging } from '../core/gear';
import { fmt } from '../core/math';
import { moonPhaseName, within, type Session } from '../core/session';
import { bortle } from '../core/skyquality';
import { dayName } from '../core/time';
import { Glyph } from './icons';
import * as m from './model';
import { Keys, MoonIcon, NightChart } from './night';
import { Heading, Loading, Panel, RoundButton, SolidButton, T } from './parts';
import { TargetRow } from './rows';
import { red } from './theme';

export function TonightScreen() {
  const s = m.session.value, ready = s && s.night.date === m.date.value;
  return (
    <div class="t-page">
      <header class="t-top">
        <button class="t-place" title="Change place" onClick={() => { m.picking.value = true; }}><Glyph i="pin" size={20} c="ink3" /><T s="strong" as="span" one>{m.site.value!.name}</T><Glyph i="down" size={16} c="ink3" /></button>
        <RoundButton i="night" label="Night vision" on={red.value} toggles onClick={() => m.nightVision(!red.value)} />
        <RoundButton i="info" label="About Astra" onClick={() => { m.about.value = true; }} />
      </header>
      <Week />
      {!ready ? <Loading>Reading the sky</Loading> : (
        <div class="t-columns">
          <div class="t-night"><Hero s={s} /><NightCard s={s} /></div>
          <Highlights s={s} />
          <Tiles s={s} />
        </div>
      )}
    </div>
  );
}

/** Seven nights to choose from, each with how clear it will be */
function Week() {
  const l = m.outlooks.value; if (l.length < 2) return null;
  return (
    <div class="t-week" role="radiogroup" aria-label="Night">
      {l.map((o) => {
        const clear = o.cloud == null ? null : 1 - o.cloud, today = o.date === m.today.value, on = o.date === m.date.value;
        return (
          <button key={o.date} role="radio" aria-checked={on} aria-label={dayName(o.date) + (clear == null ? '' : `, ${fmt(clear * 100)}% clear`)} title={dayName(o.date)} onClick={() => m.plan(o.date)}>
            <T s="label" as="span" class="t-day">{today ? 'Today' : dayName(o.date).slice(0, 3)}<small>{+o.date.slice(8)}</small></T><i>{clear != null && clear > 0.05 && <b style={{ width: `${clear * 100}%` }} />}</i>
          </button>
        );
      })}
    </div>
  );
}

function Hero({ s }: { s: Session }) {
  const o = m.outlook.value; if (!o) return null;
  const n = s.night, { clear, cloud } = o, clock = m.clock.value, state = m.weatherState.value, today = m.date.value === m.today.value;
  const word = cloud == null ? (today ? 'Tonight' : dayName(m.date.value)) : cloud < 0.15 ? 'Clear' : cloud < 0.4 ? 'Mostly clear' : cloud < 0.7 ? 'Partly cloudy' : 'Cloudy';
  const sky = cloud == null ? (state === 'loading' ? 'Fetching the forecast.' : !m.weather.value ? "No forecast right now, so clouds aren't counted." : 'Too far ahead for a cloud forecast.')
    : clear && clear[1] - clear[0] > (n.window[1] - n.window[0]) * 0.9 ? 'Clear all night.' : clear ? `Clear from ${clock.range(clear)}.` : cloud > 0.6 ? 'Cloudy most of the night.' : 'Clouds come and go.';
  return (
    <div class="t-sky">
      <T s="hero" as="h1">{word}</T>
      <T c="ink2" as="p">{sky}<br />{n.hasDarkness ? `Dark from ${clock.range(n.window)}.` : `It never gets fully dark. Darkest around ${clock.time(n.middle)}.`}</T>
      {(state === 'offline' || state === 'stale') && <SolidButton i="refresh" quiet onClick={m.refreshWeather}>{m.weather.value ? 'Update the forecast' : 'Try the forecast again'}</SolidButton>}
      {/* only worth saying when this device's own clock disagrees */}
      {clock.away(m.now.value) && <T s="small" c="ink3">Times are local to {s.site.name}.</T>}
    </div>
  );
}

function NightCard({ s }: { s: Session }) {
  const n = s.night, now = m.date.value === m.today.value && within(m.now.value, n.span) ? m.now.value : null, w = m.weather.value, h = w?.at(now ?? n.middle);
  return (
    <Panel pad={14}>
      <NightChart night={n} weather={w} now={now} label="Clouds and the Moon's height through the night" />
      <Keys of={[...(w ? [['cloud', 'Clouds'] as ['cloud', string]] : []), ['moon', 'Moon'], ...(now != null ? [['sun', 'Now'] as ['sun', string]] : [])]} />
      {h && <T s="small" c="ink2" style={{ padding: '8px 4px 0' }}>{`${fmt(h.temp)}°, wind ${fmt(h.wind)} km/h.${h.temp - h.dew < 2.5 ? ' Dew is likely, so warm your optics.' : ''}`}</T>}
    </Panel>
  );
}

function Highlights({ s }: { s: Session }) {
  const l = m.highlights.value, at = Math.floor(m.moment.value / 600000), snap = useMemo(() => s.snapshot(m.moment.peek()), [s, at]);
  return (
    <section class="t-best">
      <Heading action="See all" onAction={() => { m.tab.value = 'targets'; }}>{m.date.value === m.today.value ? 'Best tonight' : 'Best that night'}</Heading>
      <button class="t-gear" onClick={() => { m.tab.value = 'gear'; }}><Glyph i="scope" size={18} c="ink3" /><T s="small" c="ink2" as="span" one>{isImaging(s.gear) ? 'How long to shoot with ' : 'With '}{gearName(s.gear)}</T><T s="small" c="ink3" as="span">Change</T></button>
      {l.length ? <Panel pad={0} class="r-list">{l.slice(0, 6).map((r) => <TargetRow key={r.target.key} r={r} snap={snap} />)}</Panel>
        : <Panel><T c="ink2">{!m.ranked.value.length ? "Working out what's up." : s.open.on ? 'Nothing stands out in your view with this gear. Try another night, or widen My view in Sky.' : 'Nothing stands out with this gear. Try another night, or see all targets.'}</T></Panel>}
    </section>
  );
}

function Tiles({ s }: { s: Session }) {
  const n = s.night, { moonrise: rise, moonset: set } = n, time = (t: number) => m.clock.value.time(t), b = bortle(s.sqm);
  const moon = rise != null && (set == null || rise < set) ? `Rises at ${time(rise)}` : set != null ? `Sets at ${time(set)}` : moonPhaseName(n.moonPhase);
  return (
    <div class="t-tiles">
      <Panel pad={16}><div class="t-tile"><T s="small" c="ink3">Moon</T><MoonIcon phase={n.moonPhase} size={22} south={s.site.lat < 0} /></div><T s="figure" one>{fmt(n.moonLit * 100)}% lit</T><T s="small" c="ink2">{moon}</T></Panel>
      <Panel pad={16}><div class="t-tile"><T s="small" c="ink3">Light pollution</T><Glyph i="stars" c="ink3" /></div><T s="figure" one>{b <= 3 ? 'Very low' : b === 4 ? 'Low' : b <= 6 ? 'Medium' : b <= 7 ? 'High' : 'Very high'}</T><T s="small" c="ink2">Bortle {b} of 9</T></Panel>
    </div>
  );
}

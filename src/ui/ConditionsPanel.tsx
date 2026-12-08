import { useState } from 'preact/hooks';
import { conditionsSummary, snapshot, stableNight } from '../astro/session';
import { BORTLE_NAMES, seeingWords, transparencyWords } from '../astro/skyquality';
import { site, simTime, weather, weatherState, sitePicker } from '../state';
import { fTime, fDur, fNum } from './fmt';
import { I, MoonGlyph } from './icons';
import { glassTrack } from './TopBar';
import { azName } from '../astro/math';

export function ConditionsPanel() {
  const [open, setOpen] = useState(true);
  const c = conditionsSummary.value;
  const snap = snapshot.value;
  const n = stableNight.value;
  const s = site.value;
  const w = weather.value;
  const ws = weatherState.value;
  const dewRisk = c.temp != null && c.dew != null ? c.temp - c.dew : null;
  const sunState = c.sunAlt > 0 ? 'Daytime' : c.sunAlt > -6 ? 'Civil twilight' : c.sunAlt > -12 ? 'Nautical twilight' : c.sunAlt > -18 ? 'Astronomical twilight' : 'Dark';
  return (
    <aside class={`panel left glass hi${open ? '' : ' collapsed'}`} onPointerMove={glassTrack}>
      <button class="panel-head" onClick={() => setOpen(!open)}>
        <span class="caps">Conditions · {fTime(simTime.value, s)}</span>
        <span class={`twi t${c.sunAlt > -18 ? (c.sunAlt > -6 ? 3 : 2) : 1}`}>{sunState}</span>
        <span class="chev"><I.chevD /></span>
      </button>
      {open && <div class="panel-body">
        <div class="hero-row">
          <div>
            <div class="hero-num"><span class="gt">{c.zenith.toFixed(2)}</span><small>mag/″²</small></div>
            <div class="dim">Sky brightness at zenith now</div>
          </div>
          <div class="bortle-ring" style={{ '--b': c.bortle } as any}>
            <b class="serif">{c.bortle}</b><span>Bortle</span>
          </div>
        </div>
        <div class="muted small">{BORTLE_NAMES[c.bortle]} · moonless {c.sqm.toFixed(2)} · naked eye to mag {c.nelm.toFixed(1)}</div>

        <div class="stat-grid">
          <Stat icon={<I.cloud />} label="Clouds" value={c.cloud == null ? (ws === 'loading' ? '…' : '—') : `${Math.round(c.cloud)}%`} sub={snap.hour ? `L ${Math.round(snap.hour.low)} · M ${Math.round(snap.hour.mid)} · H ${Math.round(snap.hour.high)}` : ws === 'error' ? 'Weather unavailable' : ''} q={c.cloud == null ? 0 : c.cloud < 15 ? 5 : c.cloud < 35 ? 3 : c.cloud < 65 ? 2 : 1} />
          <Stat icon={<I.eye />} label="Seeing" value={`${c.seeing.toFixed(1)}″`} sub={seeingWords(c.seeing) + (snap.hour?.jet != null ? ` · jet ${Math.round(snap.hour.jet)} km/h` : '')} q={c.seeing < 1.2 ? 5 : c.seeing < 1.8 ? 4 : c.seeing < 2.5 ? 3 : 2} />
          <Stat icon={<I.gauge />} label="Transparency" value={transparencyWords(c.k)} sub={`k = ${c.k.toFixed(2)} mag/airmass${snap.hour?.aod != null ? ` · AOD ${snap.hour.aod.toFixed(2)}` : ''}`} q={c.k < 0.2 ? 5 : c.k < 0.26 ? 4 : c.k < 0.34 ? 3 : 2} />
          <Stat icon={<MoonGlyph phaseDeg={n.moonPhaseDeg} size={16} />} label="Moon" value={`${Math.round(snap.moon.phase * 100)}%`} sub={`${n.moonPhaseName} · ${snap.moon.alt > 0 ? `up ${snap.moon.alt.toFixed(0)}° ${azName(snap.moon.az)}` : 'below horizon'}`} q={snap.moon.alt < 0 || snap.moon.phase < 0.15 ? 5 : snap.moon.phase < 0.5 ? 3 : 2} />
          <Stat icon={<I.drop />} label="Humidity" value={c.rh == null ? '—' : `${Math.round(c.rh)}%`} sub={dewRisk == null ? '' : dewRisk < 2.5 ? 'Dew likely: use a heater' : `Dew point ${fNum(c.dew, 0)}°C`} q={dewRisk == null ? 0 : dewRisk < 2.5 ? 2 : dewRisk < 5 ? 3 : 5} />
          <Stat icon={<I.wind />} label="Wind" value={c.wind == null ? '—' : `${Math.round(c.wind)} km/h`} sub={c.temp == null ? '' : `${fNum(c.temp, 0)}°C${snap.hour ? ` · gusts ${Math.round(snap.hour.gust)}` : ''}`} q={c.wind == null ? 0 : c.wind < 12 ? 5 : c.wind < 25 ? 3 : 2} />
        </div>

        <div class="sep" />
        <div class="night-grid">
          <div><span class="caps">Sunset</span><b class="num">{fTime(n.sunset, s)}</b></div>
          <div><span class="caps">Dark from</span><b class="num">{fTime(n.astroDusk ?? n.darkStart, s)}</b></div>
          <div><span class="caps">Dark until</span><b class="num">{fTime(n.astroDawn ?? n.darkEnd, s)}</b></div>
          <div><span class="caps">Sunrise</span><b class="num">{fTime(n.sunrise, s)}</b></div>
          <div><span class="caps">Moonrise</span><b class="num">{fTime(n.moonrise, s)}</b></div>
          <div><span class="caps">Moonset</span><b class="num">{fTime(n.moonset, s)}</b></div>
        </div>
        <div class="dark-summary">
          {n.polar === 'day' ? 'Midnight sun: no darkness tonight.' : n.darkHours < 0.1 ? 'No astronomical darkness tonight (twilight all night).' :
            <>{fDur(n.darkHours)} of darkness, <b>{fDur(n.moonFreeDarkHours)}</b> of it moon-free.</>}
        </div>
        <div class="src-row">
          <span class="muted small">{w ? (w.source === 'forecast' ? 'Open-Meteo forecast' : w.source === 'archive' ? 'Open-Meteo historical record' : `Climatology · ${w.note}`) : ws === 'loading' ? 'Loading weather…' : ws === 'error' ? 'Weather offline · sky model only' : ''}</span>
          <button class="btn sm" onClick={() => (sitePicker.value = true)}><I.locate /> Darker skies</button>
        </div>
      </div>}
    </aside>
  );
}

function Stat({ icon, label, value, sub, q }: { icon: any; label: string; value: string; sub: string; q: number }) {
  return (
    <div class={`stat q${q}`}>
      <div class="stat-top"><span class="ico">{icon}</span><span class="caps">{label}</span></div>
      <b class="stat-val">{value}</b>
      <span class="stat-sub">{sub}</span>
    </div>
  );
}

import { useState } from 'preact/hooks';
import { conditionsSummary, snapshot, stableNight } from '../astro/session';
import { BORTLE_NAMES, seeingWords, transparencyWords } from '../astro/skyquality';
import { site, simTime, weather, weatherState, sitePicker } from '../state';
import { fTime, fDur, fNum } from './fmt';
import { I, MoonGlyph } from './icons';
import { glassTrack } from './TopBar';

export function ConditionsPanel() {
  const [open, setOpen] = useState(true);
  const [more, setMore] = useState(false);
  const c = conditionsSummary.value;
  const snap = snapshot.value;
  const n = stableNight.value;
  const s = site.value;
  const w = weather.value;
  const ws = weatherState.value;
  const dewRisk = c.temp != null && c.dew != null ? c.temp - c.dew : null;
  const sunState = c.sunAlt > 0 ? 'Daytime' : c.sunAlt > -6 ? 'Civil twilight' : c.sunAlt > -12 ? 'Nautical twilight' : c.sunAlt > -18 ? 'Astro twilight' : 'Dark';
  const cloudQ = c.cloud == null ? 0 : c.cloud < 15 ? 5 : c.cloud < 35 ? 3 : c.cloud < 65 ? 2 : 1;
  const seeQ = c.seeing < 1.2 ? 5 : c.seeing < 1.8 ? 4 : c.seeing < 2.5 ? 3 : 2;
  const moonQ = snap.moon.alt < 0 || snap.moon.phase < 0.15 ? 5 : snap.moon.phase < 0.5 ? 3 : 2;
  return (
    <aside class={`panel left glass hi${open ? '' : ' collapsed'}`} onPointerMove={glassTrack}>
      <button class="panel-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span class="caps">Sky at {fTime(simTime.value, s)}</span>
        <span class={`twi t${c.sunAlt > -18 ? (c.sunAlt > -6 ? 3 : 2) : 1}`}>{sunState}</span>
        <span class="chev"><I.chevD /></span>
      </button>
      {open && <div class="panel-body">
        <div class="hero-row">
          <div>
            <div class="hero-num"><span class="gt">{c.zenith.toFixed(2)}</span><small>mag/″²</small></div>
            <div class="dim hero-sub">{c.sunAlt > -6 ? 'Sky too bright for stars' : `Stars to magnitude ${c.nelm.toFixed(1)}`}</div>
          </div>
          <div class="bortle-ring" style={{ '--b': c.bortle } as any} title={`${BORTLE_NAMES[c.bortle]} · moonless ${c.sqm.toFixed(2)} mag/″²`}>
            <b class="serif">{c.bortle}</b><span>Bortle</span>
          </div>
        </div>

        <div class="keys">
          <Key icon={<I.cloud />} label="Clouds" value={c.cloud == null ? (ws === 'loading' ? '…' : '—') : `${Math.round(c.cloud)}%`} q={cloudQ} />
          <Key icon={<I.eye />} label="Seeing" value={`${c.seeing.toFixed(1)}″`} q={seeQ} />
          <Key icon={<MoonGlyph phaseDeg={n.moonPhaseDeg} size={15} />} label={snap.moon.alt > 0 ? 'Moon up' : 'Moon down'} value={`${Math.round(snap.moon.phase * 100)}%`} q={moonQ} />
        </div>

        <div class="dark-summary" title={`Sunset ${fTime(n.sunset, s)} · sunrise ${fTime(n.sunrise, s)}`}>
          {n.polar === 'day' ? 'Midnight sun: no darkness tonight.' : n.darkHours < 0.1 ? 'Twilight all night.' :
            <>Dark <b class="num plain">{fTime(n.astroDusk ?? n.darkStart, s)}–{fTime(n.astroDawn ?? n.darkEnd, s)}</b> · <b>{fDur(n.moonFreeDarkHours)}</b> moon-free</>}
        </div>

        {more && <div class="more rise">
          <div class="stat-list">
            <Stat icon={<I.cloud />} label="Cloud layers" value={c.cloud == null ? '—' : `${Math.round(c.cloud)}%`} sub={snap.hour ? `Low ${Math.round(snap.hour.low)} · mid ${Math.round(snap.hour.mid)} · high ${Math.round(snap.hour.high)}` : ws === 'error' ? 'Weather offline' : ''} q={cloudQ} />
            <Stat icon={<I.gauge />} label="Transparency" value={transparencyWords(c.k)} sub={`k ${c.k.toFixed(2)}${snap.hour?.aod != null ? ` · AOD ${snap.hour.aod.toFixed(2)}` : ''}`} q={c.k < 0.2 ? 5 : c.k < 0.26 ? 4 : c.k < 0.34 ? 3 : 2} />
            <Stat icon={<I.eye />} label="Seeing" value={seeingWords(c.seeing)} sub="" q={seeQ} />
            <Stat icon={<I.drop />} label="Humidity" value={c.rh == null ? '—' : `${Math.round(c.rh)}%`} sub={dewRisk == null ? '' : dewRisk < 2.5 ? 'Dew likely' : `Dew point ${fNum(c.dew, 0)}°C`} q={dewRisk == null ? 0 : dewRisk < 2.5 ? 2 : dewRisk < 5 ? 3 : 5} />
            <Stat icon={<I.wind />} label="Wind" value={c.wind == null ? '—' : `${Math.round(c.wind)} km/h`} sub={c.temp == null ? '' : `${fNum(c.temp, 0)}°C${snap.hour ? ` · gusts ${Math.round(snap.hour.gust)}` : ''}`} q={c.wind == null ? 0 : c.wind < 12 ? 5 : c.wind < 25 ? 3 : 2} />
          </div>
          <div class="night-grid">
            <div><span class="caps">Sunset</span><b class="num">{fTime(n.sunset, s)}</b></div>
            <div><span class="caps">Sunrise</span><b class="num">{fTime(n.sunrise, s)}</b></div>
            <div><span class="caps">Moonrise</span><b class="num">{fTime(n.moonrise, s)}</b></div>
            <div><span class="caps">Moonset</span><b class="num">{fTime(n.moonset, s)}</b></div>
          </div>
          <div class="src-row">
            <span class="fine muted">{w ? (w.source === 'forecast' ? 'Forecast: Open-Meteo' : w.source === 'archive' ? 'Record: Open-Meteo' : 'Climate averages') : ws === 'error' ? 'Weather offline · sky model only' : 'Loading weather…'}</span>
            <button class="btn sm" onClick={() => (sitePicker.value = true)}><I.locate /> Darker skies</button>
          </div>
        </div>}
        <button class="more-toggle" onClick={() => setMore(!more)} aria-expanded={more}>{more ? 'Less' : 'Weather, Moon and twilight details'}<I.chevD /></button>
      </div>}
    </aside>
  );
}

function Key({ icon, label, value, q }: { icon: any; label: string; value: string; q: number }) {
  return (
    <div class={`key q${q}`}>
      <span class="ico">{icon}</span>
      <b class="key-val">{value}</b>
      <span class="key-label">{label}</span>
    </div>
  );
}

function Stat({ icon, label, value, sub, q }: { icon: any; label: string; value: string; sub: string; q: number }) {
  return (
    <div class={`stat q${q}`} title={sub ? `${label}: ${value} · ${sub}` : undefined}>
      <span class="ico">{icon}</span>
      <span class="stat-label">{label}</span>
      <span class="stat-sub">{sub}</span>
      <b class="stat-val">{value}</b>
    </div>
  );
}

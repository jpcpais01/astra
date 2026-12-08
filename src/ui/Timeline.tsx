import { useMemo, useRef } from 'preact/hooks';
import { stableNight, findTarget } from '../astro/session';
import { site, simTime, live, timeRate, weather, setTime, goLive, selected } from '../state';
import { fTime, fHour, toLocalInput, fromLocalInput, fDateLong } from './fmt';
import { I } from './icons';
import { glassTrack } from './TopBar';
import { LayersMenu } from './LayerBar';
import { observer, A, lstDeg } from '../astro/ephem';
import { D2R, clamp } from '../astro/math';

const RATES = [60, 600, 3600];

export function Timeline() {
  const n = stableNight.value;
  const s = site.value;
  const t0 = n.start.getTime(), t1 = n.end.getTime();
  const bar = useRef<HTMLDivElement>(null);
  const w = weather.value;
  const sel = selected.value ? findTarget(selected.value) : null;

  const sky = useMemo(() => {
    const obs = observer(s);
    const stops: string[] = []; const moon: { x: number; up: boolean }[] = [];
    for (let i = 0; i <= 48; i++) {
      const tt = new Date(t0 + (i / 48) * (t1 - t0));
      const se = A.Equator(A.Body.Sun, tt, obs, true, false);
      const a = A.Horizon(tt, obs, se.ra, se.dec).altitude;
      const me = A.Equator(A.Body.Moon, tt, obs, true, false);
      moon.push({ x: i / 48, up: A.Horizon(tt, obs, me.ra, me.dec).altitude > 0 });
      const c = a > 0 ? 'rgba(120,150,230,.55)' : a > -6 ? 'rgba(120,110,200,.42)' : a > -12 ? 'rgba(70,60,150,.36)' : a > -18 ? 'rgba(40,34,100,.32)' : 'rgba(10,9,30,.2)';
      stops.push(`${c} ${((i / 48) * 100).toFixed(1)}%`);
    }
    return { grad: `linear-gradient(90deg, ${stops.join(',')})`, moon };
  }, [t0, s.lat, s.lon]);

  const clouds = useMemo(() => (w ? w.hours.filter((h) => h.t >= t0 - 3600e3 && h.t <= t1).map((h) => ({ x: (h.t - t0) / (t1 - t0), c: h.cloud, lo: h.low })) : []), [w, t0]);
  const curve = useMemo(() => {
    if (!sel) return '';
    const sinP = Math.sin(s.lat * D2R), cosP = Math.cos(s.lat * D2R), sd = Math.sin(sel.dec * D2R), cd = Math.cos(sel.dec * D2R);
    const pts: string[] = [];
    for (let i = 0; i <= 96; i++) {
      const tt = t0 + (i / 96) * (t1 - t0);
      const H = (lstDeg(new Date(tt), s) - sel.ra) * D2R;
      const alt = Math.asin(sinP * sd + cosP * cd * Math.cos(H)) / D2R;
      pts.push(`${(i / 96) * 1000},${100 - clamp(alt, 0, 90) / 90 * 100}`);
    }
    return pts.join(' ');
  }, [sel?.key, t0, s.lat]);

  const pos = clamp((simTime.value.getTime() - t0) / (t1 - t0), 0, 1);
  const setFromX = (clientX: number) => {
    const r = bar.current!.getBoundingClientRect();
    const f = clamp((clientX - r.left) / r.width, 0, 1);
    setTime(new Date(t0 + f * (t1 - t0)));
  };
  const onDown = (e: PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setFromX(e.clientX);
    const move = (ev: PointerEvent) => setFromX(ev.clientX);
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  const shiftNight = (d: number) => setTime(new Date(simTime.value.getTime() + d * 86400e3));
  const playing = !live.value && timeRate.value !== 0;
  const ticks = [];
  for (let h = 0; h <= 24; h += 2) ticks.push(t0 + h * 3600e3);

  return (
    <footer class="timeline glass hi" onPointerMove={glassTrack}>
      <div class="tl-controls">
        <button class="btn sm icon" title="Previous night" onClick={() => shiftNight(-1)}><I.chevL /></button>
        <label class="tl-date" title={fDateLong(simTime.value, s)}>
          <I.calendar />
          <input id="timeline-date" type="datetime-local" class="bare mono" value={toLocalInput(simTime.value, s)} onChange={(e) => { const v = (e.target as HTMLInputElement).value; if (v) setTime(fromLocalInput(v, s)); }} />
        </label>
        <button class="btn sm icon" title="Next night" onClick={() => shiftNight(1)}><I.chevR /></button>
        <span class="vsep" />
        <button class={`btn sm${live.value ? ' on' : ''}`} onClick={goLive}><I.live /> Now</button>
        <button class={`btn sm icon${playing ? ' on' : ''}`} title={playing ? 'Pause' : 'Play time'} onClick={() => { if (playing) timeRate.value = 0; else { live.value = false; timeRate.value = timeRate.peek() || 600; } }}>{playing ? <I.pause /> : <I.play />}</button>
        <div class="seg small">
          {RATES.map((r) => <button class={playing && timeRate.value === r ? 'on' : ''} onClick={() => { live.value = false; timeRate.value = r; }}>{r === 60 ? '1m/s' : r === 600 ? '10m/s' : '1h/s'}</button>)}
        </div>
        <div class="tl-legend">
          <span><i class="lg-dark" />Darkness</span><span><i class="lg-cloud" />Clouds</span><span><i class="lg-moon" />Moon up</span>{sel && <span class="lg-sel"><i class="lg-alt" />{sel.name}</span>}
        </div>
        <LayersMenu />
      </div>
      <div class="tl-track" ref={bar} onPointerDown={onDown}>
        <div class="tl-sky" style={{ background: sky.grad }} />
        <div class="tl-clouds">
          {clouds.map((c) => <i style={{ left: `${c.x * 100}%`, height: `${c.c}%`, opacity: 0.25 + (c.c / 100) * 0.55 }} />)}
        </div>
        <div class="tl-moon">{sky.moon.map((m, i) => i < sky.moon.length - 1 && m.up ? <i style={{ left: `${m.x * 100}%`, width: `${100 / 48}%` }} /> : null)}</div>
        {curve && <svg class="tl-curve" viewBox="0 0 1000 100" preserveAspectRatio="none"><polyline points={curve} fill="none" stroke="#b7b2ff" stroke-width="1.5" vector-effect="non-scaling-stroke" /></svg>}
        <div class="tl-ticks">{ticks.map((tt) => <span style={{ left: `${((tt - t0) / (t1 - t0)) * 100}%` }}>{fHour(tt, s)}</span>)}</div>
        <div class="tl-cursor" style={{ left: `${pos * 100}%` }}><span class="num">{fTime(simTime.value, s)}</span></div>
      </div>

    </footer>
  );
}

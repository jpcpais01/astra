import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { HOR2WORLD, refracted, worldToAltAz } from '../core/camera';
import { fold, typeName, type Target } from '../core/catalog';
import { fieldOf, isImaging, magnifications } from '../core/gear';
import { AltAz, azName, clamp, fmt, mulMV, wrap360 } from '../core/math';
import type { SkyLight } from '../core/opensky';
import type { Session } from '../core/session';
import { Glyph, type Icon } from './icons';
import { Choice, Field, RoundButton, Rule, Segments, Sheet, SolidButton, Switch, T, useLater, useTrap } from './parts';
import * as m from './model';
import { SelectedCard, TimeBar } from './SkyDock';
import { SkyView } from './skyview';
import { red } from './theme';
import { ViewEditor, middle } from './ViewEditor';

/** Whether this is something you can hold up to the sky */
const handheld = matchMedia('(pointer: coarse)').matches && 'DeviceOrientationEvent' in window;
async function point() {
  if (m.sky.follow.value) { m.sky.follow.value = false; return; }
  const ask = (DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> }).requestPermission;
  if (ask && (await ask().catch(() => 'denied')) !== 'granted') return;
  m.sky.follow.value = true;
}

/** The live sky. Stays in the page while other tabs cover it, so coming back is instant; `active` says it is in front. */
export function SkyScreen({ active }: { active: boolean }) {
  const cat = m.catalog.value, s = m.session.value, ready = !!cat && !!s;
  const gl = useRef<HTMLCanvasElement>(null), names = useRef<HTMLCanvasElement>(null), view = useRef<SkyView | null>(null), top = useRef<HTMLDivElement>(null), tags = useRef<HTMLDivElement>(null), dock = useRef<HTMLDivElement>(null);
  const [aim, setAim] = useState<(AltAz & { fov: number }) | null>(null), [failed, fail] = useState(false);
  const shaping = m.shaping.value, open = m.open.value, light = m.layers.value.light, follow = m.sky.follow.value, selected = m.selected.value;

  useEffect(() => {
    if (!cat || !s) return;
    try {
      const v = (view.current = new SkyView(gl.current!, names.current!, cat));
      let said = '';
      v.onAim = (c) => { const a = worldToAltAz(c.fwd), k = `${fmt(a.az)} ${fmt(a.alt)} ${fmt(c.fov, c.fov < 10 ? 1 : 0)}`; if (k !== said) { said = k; setAim({ ...a, fov: c.fov }); } };
      v.taken = () => {
        const o = names.current!.getBoundingClientRect(), boxes = [...(top.current?.children ?? []), ...(tags.current?.children ?? []), ...(dock.current?.children ?? [])];
        const l = boxes.map((e) => { const r = e.getBoundingClientRect(); return { l: r.left - o.left, t: r.top - o.top, r: r.right - o.left, b: r.bottom - o.top }; }).filter((r) => r.r > r.l && r.b > r.t);
        if (m.shaping.peek()) l.push({ l: o.width / 2 - 16, t: o.height / 2 - 16, r: o.width / 2 + 16, b: o.height / 2 + 16 });
        return l;
      };
      return () => { v.dispose(); view.current = null; };
    } catch (e) { console.error(e); fail(true); }
  }, [ready]);
  useEffect(() => { const v = view.current; if (active) v?.play(); else v?.pause(); return () => v?.pause(); }, [active, ready]);
  // the names keep clear of the controls, whatever those are now
  useEffect(() => { view.current?.write(); }, [selected, light, open.on, shaping, m.live.value]);
  useEffect(() => {
    if (!follow || !active || !m.site.value) return;
    const stop = m.sky.listen(m.site.value), t = setTimeout(() => { if (!m.sky.listening) m.sky.follow.value = false; }, 2500);
    return () => { clearTimeout(t); stop(); };
  }, [follow, active, m.site.value]);
  useEffect(() => { if (shaping) { m.sky.follow.value = false; m.sky.aim({ alt: 35, az: middle(m.open.peek().areas[0]) }, 85); } }, [shaping]);
  // the screen stays on while you look at the sky or point the phone at it
  useEffect(() => {
    if (!active || !handheld || !navigator.wakeLock) return;
    let lock: WakeLockSentinel | null = null, over = false;
    const hold = () => { if (!document.hidden) navigator.wakeLock.request('screen').then((l) => { if (over) void l.release(); else lock = l; }).catch(() => {}); };
    hold(); document.addEventListener('visibilitychange', hold);
    return () => { over = true; document.removeEventListener('visibilitychange', hold); void lock?.release(); };
  }, [active]);
  useEffect(() => {
    if (!active) return;
    const key = (e: KeyboardEvent) => { if (e.key !== 'Escape' || e.defaultPrevented) return; if (m.shaping.peek()) m.doneShaping(); else m.selected.value = null; };
    addEventListener('keydown', key); return () => removeEventListener('keydown', key);
  }, [active]);

  return (
    <section class={`p-sky${active ? '' : ' away'}${shaping ? ' shaping' : ''}`} aria-label="Sky" inert={!active}>
      <div class="k-view">
        <canvas ref={gl} aria-hidden="true" />
        <canvas ref={names} class="k-names" tabIndex={0} role="application" aria-label="Live sky. Drag or use the arrow keys to look around, pinch, scroll or press plus and minus to zoom, tap an object to select it." />
        {failed && <div class="k-failed"><T c="ink2">This browser can't draw the sky, because WebGL 2 is off or missing. Everything else in Astra still works.</T></div>}
        {shaping ? (
          <div class="k-top"><div class="k-row" ref={top}>
            <div class="k-pill"><T s="strong" one>{aim ? `${fmt(wrap360(aim.az)) === '360' ? 0 : fmt(aim.az)}° ${azName(aim.az)}, ${fmt(aim.alt)}° up` : ' '}</T></div>
            {handheld && <RoundButton i="phone" label="Point the phone at the sky" on={follow} toggles glass onClick={point} />}
          </div></div>
        ) : (
          <div class="k-top">
            <div class="k-row" ref={top}>
              <RoundButton i="search" label="Search" glass onClick={() => { m.searching.value = true; }} />
              <RoundButton i="layers" label="What to show" glass onClick={() => { m.showing.value = true; }} />
              <button class="k-aim" title="Zoom out" onClick={() => m.sky.reset()}>{aim && <><T s="strong" as="span" one>{`${azName(aim.az)}, ${fmt(aim.alt)}°`}<span class="k-up"> up</span></T><T s="label" c="ink2" as="span" one>{fmt(aim.fov, aim.fov < 10 ? 1 : 0)}° view</T></>}</button>
              <RoundButton i="night" label="Night vision" on={red.value} toggles glass onClick={() => m.nightVision(!red.value)} />
              {handheld && <RoundButton i="phone" label="Point the phone at the sky" on={follow} toggles glass onClick={point} />}
            </div>
            {/* what makes this sky differ from the real one, each a tap away from changing back */}
            {(open.on || light !== 'real') && <div class="k-tags" ref={tags}>
              {light !== 'real' && <Tag i="close" action="Back to the real sky" onClick={() => m.setLayers({ light: 'real' })}>{LIGHTS[light]}</Tag>}
              {open.on && <Tag i="skyline" action="Change my view" onClick={m.editView}>My view</Tag>}
            </div>}
          </div>
        )}
        {!shaping && s && <div class="k-dock" ref={dock}>{selected && <SelectedCard key={selected} s={s} id={selected} />}<TimeBar s={s} /></div>}
      </div>
      {shaping && <ViewEditor aim={aim} />}
      {active && m.showing.value && <LayerSheet />}
      {active && m.searching.value && s && <SkySearch s={s} />}
    </section>
  );
}
const LIGHTS: Record<SkyLight, string> = { real: 'Real sky', 'no-city': 'No city light', perfect: 'Perfect sky' };
const Tag = ({ i, action, onClick, children }: { i: Icon; action: string; onClick: () => void; children: string }) => <button class="k-tag" title={action} onClick={onClick}><span class="t-label">{children}<Glyph i={i} size={14} c="ink2" /></span></button>;

/** Centres the object with the gear's frame filling most of the view; a second tap goes in close on the object itself */
export function centreOn(s: Session, key: string) {
  const n = s.snapshot(m.time.peek()), t = s.find(key, n), g = m.gear.peek(), sky = m.sky; if (!t) return;
  const f = fieldOf(g), field = isImaging(g) && f ? f.h * 3.2 : g.optic.kind === 'eye' ? 40 : magnifications(g)[0].tfov * 2.4, wide = clamp(Math.max(field, ((t.a ?? 0) / 60) * 2.5), 0.5, 60);
  const size = t.a != null ? t.a / 60 : t.body ? (t.diam ?? 0) / 3600 : 0, close = clamp(size * 3.2, 0.4, wide);
  sky.follow.value = false;
  sky.aim(worldToAltAz(refracted(mulMV(HOR2WORLD, mulMV(n.frame.toHor, t.vec)))), size > 0 && sky.locked && Math.abs(sky.fov / wide - 1) < 0.05 ? close : wide);
}

function LayerSheet() {
  const l = m.layers.value, close = () => { m.showing.value = false; }, edit = () => { close(); m.editView(); };
  return (
    <Sheet title="What to show" onClose={close}><div class="a-sheet-pad">
      <Segments label="How the sky is lit" options={[['real', 'Real sky'], ['no-city', 'No city light'], ['perfect', 'Perfect']]} value={l.light} onChange={(light) => m.setLayers({ light })} />
      <T s="small" c="ink3" style={{ padding: '8px 4px' }}>{l.light === 'real' ? 'As it looks from your place.' : l.light === 'no-city' ? 'As if every town light were off.' : 'No town light, moonlight, haze or cloud.'}</T>
      <Switch title="My view" note="Grays out what you can't see" on={m.open.value.on} onChange={(on) => { if (on && !m.myView.peek()) edit(); else m.useView(on); }} />
      {m.open.value.on && <SolidButton i="skyline" quiet class="wide" onClick={edit}>Edit my view</SolidButton>}
      <Rule style={{ margin: '6px 0' }} />
      <Switch title="Constellations" on={l.constellations} onChange={(constellations) => m.setLayers({ constellations })} />
      <Switch title="Names" on={l.labels} onChange={(labels) => m.setLayers({ labels })} />
      <Switch title="Deep-sky objects" on={l.deepSky} onChange={(deepSky) => m.setLayers({ deepSky })} />
      <Switch title="Planets" on={l.planets} onChange={(planets) => m.setLayers({ planets })} />
      <Switch title="Milky Way" on={l.milkyWay} onChange={(milkyWay) => m.setLayers({ milkyWay })} />
      <Switch title="Clouds" note="As forecast for the chosen time" on={l.clouds} onChange={(clouds) => m.setLayers({ clouds })} />
      <Switch title="Ground" on={l.ground} onChange={(ground) => m.setLayers({ ground })} />
      <Switch title="My gear's frame" note="Around photos and the selected object, at true size" on={l.frame} onChange={(frame) => m.setLayers({ frame })} />
      <Switch title="Height and compass grid" on={l.grid} onChange={(grid) => m.setLayers({ grid })} />
    </div></Sheet>
  );
}

function SkySearch({ s }: { s: Session }) {
  const [query, setQuery] = useState(''), box = useRef<HTMLDivElement>(null), close = () => { m.searching.value = false; };
  useTrap(box, close);
  const now = useMemo(() => s.snapshot(m.time.peek()), [s]);
  const find = () => {
    const f = fold(query), solar = now.solarTargets();
    const l = f ? [...solar.filter((t) => t.fold.includes(f)), ...(m.catalog.peek()?.search(query, 30) ?? [])] : [...solar.filter((t) => (t.mag ?? 9) < 2.5), ...m.highlights.peek().map((r) => r.target).filter((t) => !t.body)];
    return l.map((t) => ({ t, h: now.frame.altAz(t.vec) }));
  };
  const found = useLater<{ t: Target; h: AltAz }[]>([], find, [query, s], 60);
  const go = (t: Target) => { m.searching.value = false; m.showInSky(t.key); };
  return (
    <div class="k-search" ref={box} role="dialog" aria-label="Search the sky" tabIndex={-1}>
      <form class="k-search-top" onSubmit={(e) => { e.preventDefault(); const first = find()[0]; if (first) go(first.t); }}><RoundButton i="back" label="Back" onClick={close} /><Field value={query} hint="Find in the sky" i="search" focus onChange={setQuery} /></form>
      <div class="k-found">{found.map(({ t, h }) => <Choice key={t.key} title={t.name} note={`${typeName(t)} · ${h.alt > 0 ? `${fmt(h.alt)}° up now${m.open.value.sees(h.alt, h.az) ? '' : ', outside your view'}` : 'below the horizon now'}`} onClick={() => go(t)} />)}</div>
    </div>
  );
}

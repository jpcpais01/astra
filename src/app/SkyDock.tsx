// What sits at the foot of the sky: the selected object, and the time slider.
import { useMemo, useRef } from 'preact/hooks';
import { typeName } from '../core/catalog';
import { clamp, fmt, fmtSize } from '../core/math';
import type { Session } from '../core/session';
import { dayName } from '../core/time';
import { Glyph } from './icons';
import * as m from './model';
import { nightGradient } from './night';
import { alpha } from './theme';
import { Drawing, RoundButton, T } from './parts';
import { EffortMark } from './rows';
import { centreOn } from './SkyScreen';
import { capital, magnitude, place } from './words';

export function SelectedCard({ s, id }: { s: Session; id: string }) {
  const minute = Math.floor(m.time.value / 60000), clock = m.clock.value, open = m.open.value;
  const r = useMemo(() => { const n = s.snapshot(m.time.peek()), t = s.find(id, n); return t ? s.rank(t, n) : null; }, [s, id, minute]);
  if (!r) return null;
  const t = r.target, { alt, az, cloud } = r.now;
  return (
    <div class="k-card" onClick={(e) => { const b = (e.target as Element).closest('button'); if (!b || b.classList.contains('k-card-name')) m.opened.value = id; }}>
      <div class="k-card-top"><button class="k-card-name" aria-label={`${t.name}, open details`}><T s="heading" as="span" one>{t.name}</T></button>
        <RoundButton i="aim" label="Centre it" onClick={() => centreOn(s, id)} /><RoundButton i="close" label="Close" onClick={() => { m.selected.value = null; }} /></div>
      <T s="small" c="ink3" one>{[t.kind !== 'moon' && typeName(t), t.mag != null && `mag ${magnitude(t.mag)}`, t.a && fmtSize(t.a)].filter(Boolean).join(' · ')}</T>
      <div class="k-card-foot"><div>
        <T s="small" c="ink2" one>{capital(place(alt, az)) + (alt > 0 && !open.sees(alt, az) ? ', outside your view' : alt > 0 && (cloud ?? 0) > 0.4 ? `, ${fmt(cloud! * 100)}% cloud` : '')}</T>
        {r.best && <T s="small" c="ink2" one>{`Best at ${clock.time(r.best.t)}, ${fmt(r.best.alt)}° up`}</T>}
      </div>{r.best && <EffortMark v={r.best.verdict} />}<Glyph i="next" size={18} c="ink3" /></div>
    </div>
  );
}

/** The night from sunset to sunrise: the one place where the time can be changed */
export function TimeBar({ s }: { s: Session }) {
  const n = s.night, [a, b] = n.span, t = m.time.value, live = m.live.value, clock = m.clock.value, held = useRef(false);
  const day = live ? 'Now' : m.date.value === m.today.value ? 'Tonight' : dayName(m.date.value);
  const at = (e: PointerEvent) => { const r = (e.currentTarget as Element).getBoundingClientRect(); m.choose(a + (b - a) * clamp((e.clientX - r.left - 9) / (r.width - 18), 0, 1)); };
  const key = (e: KeyboardEvent) => {
    const step = { ArrowRight: 10, ArrowUp: 10, ArrowLeft: -10, ArrowDown: -10, PageUp: 60, PageDown: -60 }[e.key], to = e.key === 'Home' ? a : e.key === 'End' ? b : step ? t + step * 60000 : null;
    if (to != null) { e.preventDefault(); m.choose(clamp(to, a, b)); }
  };
  return (
    <div class="k-time">
      <div class="k-time-now"><T s="strong" one>{clock.time(t)}</T><T s="label" c="ink3" one>{day}</T></div>
      <div class="k-slider" role="slider" tabIndex={0} aria-label="Time of night" aria-valuemin={a} aria-valuemax={b} aria-valuenow={clamp(t, a, b)} aria-valuetext={clock.time(t)} onKeyDown={key}
        onPointerDown={(e) => { held.current = true; e.currentTarget.setPointerCapture(e.pointerId); at(e); }} onPointerMove={(e) => { if (held.current) at(e); }} onPointerUp={() => { held.current = false; }} onPointerCancel={() => { held.current = false; }}>
        <Drawing draw={(c, w, h, p) => {
          const y = h / 2, x = (q: number) => 9 + clamp((q - a) / (b - a), 0, 1) * (w - 18), bar = (x0: number, x1: number, fill: string | CanvasGradient) => { c.fillStyle = fill; c.beginPath(); c.roundRect(x0, y - 4, x1 - x0, 8, 4); c.fill(); };
          bar(0, w, nightGradient(c, n, p, w)); bar(0, w, p.line); bar(x(n.window[0]), x(n.window[1]), alpha(p.ink, 0.16));
          c.fillStyle = p.ink; c.beginPath(); c.arc(x(t), y, 9, 0, 7); c.fill();
        }} />
      </div>
      {!live && m.date.value === m.today.value && <button class="k-now t-small" onClick={m.goLive}>Back to now</button>}
    </div>
  );
}

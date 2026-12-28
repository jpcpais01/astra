// What sits at the foot of the sky: the selected object, and the time slider.
import { useEffect, useMemo, useRef } from 'preact/hooks';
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

const WEIGHT = 24, SETTLE = 70, TAP = 4, EDGE = 9;
/** Dragging the time: it moves with the finger from the first pixel, heavy at first and then one to one, and glides to rest.
 *  Pressing alone changes nothing, and a tap glides to that spot. */
function useGlide(a: number, b: number) {
  const g = useRef({ id: -1, x: 0, from: 0, goal: 0, shown: 0, far: 0, frame: 0, last: 0 }).current;
  const stop = () => { cancelAnimationFrame(g.frame); g.frame = 0; g.id = -1; };
  useEffect(() => stop, [a, b]);
  const step = (now: number) => {
    g.shown += (g.goal - g.shown) * (1 - Math.exp(-Math.min(now - g.last, 100) / SETTLE)); g.last = now;
    // within half a minute there is nothing left to see
    if (Math.abs(g.goal - g.shown) < 30000) { g.shown = g.goal; g.frame = 0; } else g.frame = requestAnimationFrame(step);
    m.choose(g.shown);
  };
  const go = (to: number) => { g.goal = clamp(to, a, b); if (!g.frame && g.goal !== g.shown) { g.last = performance.now(); g.frame = requestAnimationFrame(step); } };
  const width = (e: PointerEvent) => (e.currentTarget as Element).getBoundingClientRect().width - 2 * EDGE;
  return {
    stop,
    press: (e: PointerEvent) => {
      if (g.id >= 0 || e.button) return;
      (e.currentTarget as Element).setPointerCapture(e.pointerId); cancelAnimationFrame(g.frame); g.frame = 0;
      g.id = e.pointerId; g.x = e.clientX; g.far = 0; g.from = g.goal = g.shown = clamp(m.time.peek(), a, b);
    },
    move: (e: PointerEvent) => {
      if (e.pointerId !== g.id) return;
      const d = e.clientX - g.x, far = Math.abs(d); g.far = Math.max(g.far, far);
      go(g.from + Math.sign(d) * (far - WEIGHT * (1 - Math.exp(-far / WEIGHT))) * ((b - a) / width(e)));
    },
    release: (e: PointerEvent) => {
      if (e.pointerId !== g.id) return; g.id = -1;
      if (e.type === 'pointerup' && g.far < TAP) go(a + (b - a) * clamp((e.clientX - (e.currentTarget as Element).getBoundingClientRect().left - EDGE) / width(e), 0, 1));
    },
  };
}

/** The night from sunset to sunrise: the one place where the time can be changed */
export function TimeBar({ s }: { s: Session }) {
  const n = s.night, [a, b] = n.span, t = m.time.value, live = m.live.value, clock = m.clock.value;
  const day = live ? 'Now' : m.date.value === m.today.value ? 'Tonight' : dayName(m.date.value);
  const glide = useGlide(a, b);
  const back = !live && m.date.value === m.today.value;
  const key = (e: KeyboardEvent) => {
    const step = { ArrowRight: 10, ArrowUp: 10, ArrowLeft: -10, ArrowDown: -10, PageUp: 60, PageDown: -60 }[e.key], to = e.key === 'Home' ? a : e.key === 'End' ? b : step ? t + step * 60000 : null;
    if (to != null) { e.preventDefault(); glide.stop(); m.choose(clamp(to, a, b)); }
  };
  return (
    <div class="k-time">
      {back ? <button class="k-time-now" title="Back to now" onClick={() => { glide.stop(); m.goLive(); }}><T s="strong" as="span" one>{clock.time(t)}</T><T s="label" c="sun" as="span" one>Back to now</T></button>
        : <div class="k-time-now"><T s="strong" one>{clock.time(t)}</T><T s="label" c="ink3" one>{day}</T></div>}
      <div class="k-slider" role="slider" tabIndex={0} aria-label="Time of night" aria-valuemin={a} aria-valuemax={b} aria-valuenow={clamp(t, a, b)} aria-valuetext={clock.time(t)} onKeyDown={key}
        onPointerDown={glide.press} onPointerMove={glide.move} onPointerUp={glide.release} onPointerCancel={glide.release}>
        <Drawing draw={(c, w, h, p) => {
          const y = h / 2, x = (q: number) => 9 + clamp((q - a) / (b - a), 0, 1) * (w - 18), bar = (x0: number, x1: number, fill: string | CanvasGradient) => { c.fillStyle = fill; c.beginPath(); c.roundRect(x0, y - 4, x1 - x0, 8, 4); c.fill(); };
          bar(0, w, nightGradient(c, n, p, w)); bar(0, w, p.line); bar(x(n.window[0]), x(n.window[1]), alpha(p.ink, 0.16));
          c.fillStyle = p.ink; c.beginPath(); c.arc(x(t), y, 9, 0, 7); c.fill();
        }} />
      </div>
    </div>
  );
}

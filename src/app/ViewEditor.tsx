// Marks out the part of the sky that can be seen from the spot: several areas side by side, each with its own heights.
import { useRef, useState } from 'preact/hooks';
import { AltAz, azName, clamp, fmt, wrap180, wrap360 } from '../core/math';
import { OpenSky, covers, widthOf, type Opening } from '../core/opensky';
import { Drawing, RoundButton, Rule, SolidButton, T, type Draw } from './parts';
import * as m from './model';
import { FONT } from './theme';

type Edge = 'left' | 'right' | 'bottom' | 'top';
const EDGES: [Edge, string][] = [['left', 'Left'], ['right', 'Right'], ['bottom', 'Bottom'], ['top', 'Top']];
const move = (o: OpenSky, i: number, e: Edge, to: AltAz) => (e === 'left' || e === 'right' ? o.turn(i, e === 'left', to.az) : o.raise(i, e === 'bottom', to.alt));
export const middle = (a: Opening) => wrap360(a.from + widthOf(a) / 2);
const centre = (a: Opening): AltAz => ({ alt: (a.low + a.high) / 2, az: middle(a) });
const at = (a: Opening, e: Edge): AltAz => (e === 'left' || e === 'right' ? { alt: (a.low + a.high) / 2, az: e === 'left' ? a.from : a.to } : { alt: e === 'bottom' ? a.low : a.high, az: middle(a) });

/** The panel under the live sky. `aim` is where the ring in the middle of the sky points. */
export function ViewEditor({ aim }: { aim: AltAz | null }) {
  const [index, setIndex] = useState(0), o = m.open.value, i = clamp(index, 0, o.areas.length - 1), a = o.areas[i];
  const look = (to: AltAz) => { if (!m.sky.follow.peek()) m.sky.aim({ alt: clamp(to.alt, 5, 80), az: to.az }); };
  const set = (n: OpenSky) => { m.shape(n); m.keepView(); };
  const add = () => { const n = o.extended(i); if (n.areas.length > o.areas.length) { set(n); setIndex(n.areas.length - 1); look(centre(n.areas[n.areas.length - 1])); } };
  return (
    <div class="k-editor">
      <Rule />
      <div class="k-editor-top"><div><T s="heading" as="h2" one>My view</T><T s="small" c="ink3">Drag an edge, or aim the ring at it and tap its button.</T></div><SolidButton onClick={m.doneShaping}>Done</SolidButton></div>
      <Panorama index={i} aim={aim} onSelect={setIndex} onLook={look} />
      {/* the four edges of the chosen area; a tap sets one to where the ring points */}
      <div class="k-edges">{EDGES.map(([e, name]) => {
        const v = at(a, e);
        return <button key={e} disabled={!aim} title="Set to where the ring points" onClick={() => aim && set(move(o, i, e, aim))}><T s="label" c="ink3" as="span">{name}</T><T s="small" as="span">{e === 'left' || e === 'right' ? `${fmt(v.az)}° ${azName(v.az)}` : `${fmt(v.alt)}°`}</T></button>;
      })}</div>
      <div class="k-areas">
        <div class="a-segments" role="radiogroup" aria-label="Area">{o.areas.map((x, k) => <button key={k} role="radio" aria-checked={k === i} aria-label={`Area ${k + 1}`} class="t-small" onClick={() => { setIndex(k); look(centre(x)); }}>{o.areas.length === 1 ? 'Area 1' : k + 1}</button>)}</div>
        {o.areas.length > 1 && <RoundButton i="remove" label="Remove this area" glass onClick={() => { set(o.without(i)); setIndex(Math.max(0, i - 1)); }} />}
        {o.areas.length < OpenSky.MAX && (o.areas.length === 1 ? <SolidButton i="add" quiet onClick={add}>Add area</SolidButton> : <RoundButton i="add" label="Add an area next to this one" glass onClick={add} />)}
      </div>
    </div>
  );
}

const FOOT = 20;
/** The whole horizon unrolled, with the open sky lit */
function Panorama({ index, aim, onSelect, onLook }: { index: number; aim: AltAz | null; onSelect: (i: number) => void; onLook: (a: AltAz) => void }) {
  const o = m.open.value, held = useRef<{ edge: Edge | null; dAz: number; dAlt: number; az: number } | null>(null);
  // the side where the planets pass sits in the middle
  const start = (m.site.value?.lat ?? 0) < 0 ? 180 : 0;
  const read = (e: PointerEvent) => {
    const r = (e.currentTarget as Element).getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, h = r.height - FOOT, w = r.width;
    return { x, y, w, h, to: { alt: clamp((1 - y / h) * 90, 0, 90), az: wrap360(start + clamp(x / w, 0, 0.9999) * 360) } };
  };
  const edgeAt = ({ x, y, w, h, to }: ReturnType<typeof read>, r: number): Edge | null => {
    const a = o.areas[index], Y = (alt: number) => h * (1 - alt / 90), inside = y > Y(a.high) - r / 2 && y < Y(a.low) + r / 2, over = covers(a, to.az);
    const side = (az: number) => { const d = Math.abs((wrap360(az - start) / 360) * w - x); return Math.min(d, w - d); };
    const near: [Edge, number][] = [['left', inside ? side(a.from) : 1e9], ['right', inside ? side(a.to) : 1e9], ['bottom', over ? Math.abs(Y(a.low) - y) : 1e9], ['top', over ? Math.abs(Y(a.high) - y) : 1e9]];
    const best = near.reduce((p, q) => (q[1] < p[1] ? q : p));
    return best[1] < r ? best[0] : null;
  };
  const down = (e: PointerEvent) => {
    if (e.button) return;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const p = read(e), a = o.areas[index], edge = edgeAt(p, e.pointerType === 'mouse' ? 12 : 24), inside = (x: Opening) => covers(x, p.to.az) && p.to.alt >= x.low && p.to.alt <= x.high;
    if (edge) { const v = at(a, edge); held.current = { edge, dAz: wrap180(v.az - p.to.az), dAlt: v.alt - p.to.alt, az: p.to.az }; return; } // keeps its distance from the finger, so it doesn't jump
    const other = o.areas.findIndex(inside); if (other >= 0 && !inside(a)) onSelect(other);
    held.current = { edge: null, dAz: 0, dAlt: 0, az: 0 }; onLook(p.to);
  };
  const drag = (e: PointerEvent) => {
    const g = held.current, p = read(e);
    if (!g) { const k = edgeAt(p, 12); (e.currentTarget as HTMLElement).style.cursor = !k ? '' : k === 'left' || k === 'right' ? 'ew-resize' : 'ns-resize'; return; }
    if (!g.edge) { onLook(p.to); return; }
    m.shape(move(m.open.peek(), index, g.edge, { alt: clamp(Math.round(p.to.alt + g.dAlt), 0, 90), az: Math.round(wrap360(p.to.az + g.dAz)) }));
    const v = at(m.open.peek().areas[index], g.edge); onLook(g.edge === 'left' || g.edge === 'right' ? v : { alt: v.alt, az: g.az });
  };
  const up = () => { if (held.current?.edge) m.keepView(); held.current = null; };
  const draw: Draw = (c, w, H, p) => {
    const h = H - FOOT, one = w / 360, x = (az: number) => (wrap360(az - start) / 360) * w, y = (alt: number) => h * (1 - alt / 90), box = new Path2D(); box.roundRect(0.5, 0.5, w - 1, h - 1, 12);
    c.save(); c.clip(box); c.fillStyle = p.card; c.fillRect(0, 0, w, h); c.fillStyle = p.line; for (const alt of [30, 60]) c.fillRect(0, y(alt), w, 1);
    c.fillStyle = p.twilight;
    const cell = (k: number) => (start + k) % 360;
    for (let d = 0; d < 360;) {
      let e = d; while (e < 360 && o.lows[cell(e)] === o.lows[cell(d)] && o.highs[cell(e)] === o.highs[cell(d)]) e++;
      const lo = o.lows[cell(d)], hi = o.highs[cell(d)]; if (hi > lo) c.fillRect(d * one, y(hi), (e - d) * one, y(lo) - y(hi));
      d = e;
    }
    const a = o.areas[index], l = x(a.from), wide = widthOf(a) * one, s = 1.6;
    // drawn twice when it runs over the ends of the strip
    for (const left of [l, l - w]) {
      const t = y(a.high) + s / 2, b = y(a.low) - s / 2, grip = (gx: number, gy: number, gw: number, gh: number) => { c.beginPath(); c.roundRect(gx - gw / 2, gy - gh / 2, gw, gh, 2.5); c.fill(); };
      c.strokeStyle = c.fillStyle = p.ink; c.lineWidth = s; c.beginPath(); c.roundRect(left, t, wide, b - t, 4); c.stroke();
      if (widthOf(a) < 360) for (const gx of [left, left + wide]) grip(gx, (t + b) / 2, 5, 18);
      for (const gy of [t, b]) grip(left + wide / 2, gy, 18, 5);
    }
    if (aim && aim.alt > -2) { c.strokeStyle = p.sun; c.beginPath(); c.arc(x(aim.az), y(clamp(aim.alt, 0, 90)), 4, 0, 7); c.stroke(); }
    c.restore(); c.strokeStyle = p.line; c.lineWidth = 1; c.stroke(box);
    c.font = FONT.label; c.textBaseline = 'middle';
    ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'].forEach((n, k) => { const t = c.measureText(n).width; c.fillStyle = n.length === 1 ? p.ink2 : p.ink4; c.fillText(n, clamp(x(k * 45) - t / 2, 0, w - t), h + 12); });
  };
  return <div class="k-panorama" onPointerDown={down} onPointerMove={drag} onPointerUp={up} onPointerCancel={up}><Drawing draw={draw} label={`Your view all around, ${o.areas.length} areas. Drag an edge to move it.`} /></div>;
}

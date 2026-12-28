// One night drawn: the sky from dusk to dawn, clouds, the Moon and a target's height.
import { clamp, D2R } from '../core/math';
import { within, type Night } from '../core/session';
import { HOUR, hourOf, hourStart } from '../core/time';
import type { Weather } from '../core/weather';
import * as m from './model';
import { Drawing, T } from './parts';
import { FONT, alpha, mix, type Palette } from './theme';

/** The colour of the sky through the night, from dusk to dawn */
export function nightGradient(c: CanvasRenderingContext2D, n: Night, p: Palette, width: number) {
  const g = c.createLinearGradient(0, 0, width, 0), s = n.span;
  for (const x of n.samples) if (within(x.t, s)) g.addColorStop((x.t - s[0]) / (s[1] - s[0]), mix(p.card, p.twilight, clamp((x.sunAlt + 18) / 17, 0, 1)));
  return g;
}

/** Clouds, the Moon and, on a target's page, its height through one night */
export function NightChart({ night: n, weather, now, height = 150, altitudes: alts, visible, best, label }: {
  night: Night; weather: Weather | null; now: number | null; height?: number; altitudes?: number[]; /** whether each sample is in the open part of the sky */ visible?: (i: number) => boolean; best?: number; label: string;
}) {
  const clock = m.clock.value, span = n.span, hours: [number, number | undefined][] = [];
  for (let t = hourStart(clock.zone, span[0]); t < span[1]; t += HOUR) hours.push([t, weather?.at(t + HOUR / 2)?.cloud]);
  return <Drawing style={{ height: `${height}px` }} label={label} draw={(c, w, full, p) => {
    const h = full - 20, x = (t: number) => ((t - span[0]) / (span[1] - span[0])) * w, y = (alt: number) => (h - 6) * (1 - clamp(alt, 0, 90) / 90) + 6;
    const curve = (color: string, width: number, alt: (i: number) => number, dash: number[] = [], shown?: (i: number) => boolean) => {
      let pen = false; c.beginPath();
      n.samples.forEach((s, i) => {
        const a = alt(i);
        if (s.t < span[0] - 600000 || s.t > span[1] + 600000 || a < -2 || shown?.(i) === false) { pen = false; return; }
        const yy = y(a) + (a < 0 ? 3 : 0); if (pen) c.lineTo(x(s.t), yy); else c.moveTo(x(s.t), yy); pen = true;
      });
      c.strokeStyle = color; c.lineWidth = width; c.lineCap = 'round'; c.setLineDash(dash); c.stroke(); c.setLineDash([]);
    };
    const dot = (px: number, py: number, r: number, color: string) => { c.fillStyle = color; c.beginPath(); c.arc(px, py, r, 0, 7); c.fill(); };
    c.save(); c.beginPath(); c.roundRect(0, 0, w, h, 12); c.clip();
    c.fillStyle = nightGradient(c, n, p, w); c.fillRect(0, 0, w, h);
    // cloud cover hangs from the top, hour by hour
    c.fillStyle = alpha(p.cloud, alts ? 0.28 : 0.5);
    for (const [t, k] of hours) {
      const x0 = clamp(x(t), 0, w) + 1, x1 = clamp(x(t + HOUR), 0, w) - 1;
      if (k != null && k >= 3 && x1 > x0) { c.beginPath(); c.roundRect(x0, 0, x1 - x0, (h * k) / 100, 3); c.fill(); }
    }
    curve(alpha(p.moon, alts ? 0.45 : 0.95), alts ? 1.2 : 1.8, (i) => n.samples[i].moon.alt, alts ? [3, 5] : []);
    if (alts) { if (visible) curve(p.ink4, 1.6, (i) => alts[i]); curve(p.ink, 2.4, (i) => alts[i], [], visible); }
    c.restore();
    if (best != null && alts && within(best, span)) { const a = alts[clamp(Math.floor((best - n.start) / 600000), 0, alts.length - 1)]; dot(x(best), y(a), 7, p.card); dot(x(best), y(a), 4.5, p.good); }
    // hour labels, as many as fit
    const step = span[1] - span[0] > 13 * HOUR && w < 560 ? 3 : w < 560 ? 2 : 1; let last = -1e9;
    c.font = FONT.label; c.fillStyle = p.ink3; c.textBaseline = 'top';
    for (const [t] of hours) {
      if (hourOf(clock.zone, t) % step || t < span[0]) continue;
      const text = clock.hour(t), tw = c.measureText(text).width, lx = x(t) - tw / 2;
      if (lx < 0 || lx + tw > w || lx < last + 8) continue;
      c.fillText(text, lx, h + 6); last = lx + tw;
    }
    if (now != null && within(now, span)) { c.fillStyle = p.sun; c.fillRect(x(now) - 0.75, 0, 1.5, h); dot(x(now), h, 3, p.sun); }
  }} />;
}
export const Keys = ({ of }: { of: [keyof Palette, string][] }) => <div class="n-keys">{of.map(([c, text]) => <T key={text} s="label" c="ink3" as="span"><i style={{ background: `var(--${c})` }} />{text}</T>)}</div>;

/** The Moon as it looks: lit fraction and side */
export const MoonIcon = ({ phase, size, south }: { phase: number; size: number; south?: boolean }) => (
  <Drawing style={{ width: `${size}px`, height: `${size}px`, flex: 'none' }} draw={(c, w, _, p) => {
    const r = w / 2, k = Math.cos(phase * D2R), s = phase < 180 !== !!south ? 1 : -1;
    c.fillStyle = p.raised; c.beginPath(); c.arc(r, r, r, 0, 7); c.fill();
    c.beginPath();
    for (let i = 0; i <= 40; i++) { const a = Math.PI * (i / 40 - 0.5); c.lineTo(r + s * r * Math.cos(a), r + r * Math.sin(a)); }
    for (let i = 40; i >= 0; i--) { const a = Math.PI * (i / 40 - 0.5); c.lineTo(r + s * r * k * Math.cos(a), r + r * Math.sin(a)); }
    c.fillStyle = p.moon; c.fill();
  }} />
);

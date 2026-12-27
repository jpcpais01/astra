// Pictures of targets: survey photographs, planets lit as they are now, and a drawn star field until those arrive.
import { useEffect, useRef, useState } from 'preact/hooks';
import { brighterThan, type Catalog, type Target } from '../core/catalog';
import type { Body, BodyState } from '../core/ephemeris';
import { fieldOf, isImaging, magnifications, type Gear } from '../core/gear';
import { D2R, V3, bvToRgb, clamp, cross, wrap360 } from '../core/math';
import type { Snapshot } from '../core/session';
import * as m from './model';
import { picture, surveyUrl } from './net';
import { Drawing } from './parts';
import { alpha, palette, red } from './theme';

type Pen = CanvasRenderingContext2D;
/** Stars around a point as the catalogue has them: north up, east left */
export function starField(c: Pen, w: number, h: number, cat: Catalog, t: Target, fov: number, night: boolean) {
  const v = t.vec, e: V3 = [-Math.sin(t.ra * D2R), Math.cos(t.ra * D2R), 0], n = cross(v, e), px = w / 2 / Math.tan((fov * D2R) / 2), near = Math.cos(Math.min(fov, 89) * D2R);
  const s = cat.stars, d = s.dir, limit = clamp(6.5 + 2.4 * Math.log10(40 / fov), 6.5, 12), small = clamp(w / 200, 0.45, 1); // finer stars in a list
  for (let i = 0, k = brighterThan(s, limit); i < k; i++) {
    const X = d[i * 3], Y = d[i * 3 + 1], Z = d[i * 3 + 2], z = X * v[0] + Y * v[1] + Z * v[2];
    if (z < near) continue;
    const x = w / 2 - ((X * e[0] + Y * e[1]) / z) * px, y = h / 2 - ((X * n[0] + Y * n[1] + Z * n[2]) / z) * px;
    if (x < 0 || y < 0 || x > w || y > h) continue;
    const r = (0.5 + (limit - s.mag[i]) * 0.36) * small, b = bvToRgb(s.ci[i]), col = night ? '204 31 20' : b.map((q) => Math.round(q * 255)).join(' ');
    const g = c.createRadialGradient(x, y, 0, x, y, r * 3); g.addColorStop(0, `rgb(${col} / .35)`); g.addColorStop(1, `rgb(${col} / 0)`);
    c.fillStyle = g; c.fillRect(x - r * 3, y - r * 3, r * 6, r * 6);
    c.fillStyle = `rgb(${col})`; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
  }
  if (t.a == null) return;
  const ra = (t.a / 120) * D2R * px, rb = ((t.b ?? t.a) / 120) * D2R * px, glow = night ? '128 20 13' : '159 176 208';
  if (ra <= 0) return;
  c.save(); c.translate(w / 2, h / 2); c.rotate(-(t.pa ?? 0) * D2R); c.beginPath(); c.ellipse(0, 0, rb, ra, 0, 0, 7);
  if (!['open', 'asterism', 'double', 'star'].includes(t.type)) { const g = c.createRadialGradient(0, 0, 0, 0, 0, ra); g.addColorStop(0, `rgb(${glow} / .35)`); g.addColorStop(1, `rgb(${glow} / .04)`); c.fillStyle = g; c.fill(); }
  c.strokeStyle = `rgb(${glow} / .35)`; c.lineWidth = 1; c.setLineDash([3, 3]); c.stroke(); c.restore();
}

// ---- finished pictures, ready to draw: brightened, and red under red light
const done = new Map<string, HTMLCanvasElement>();
function keep(key: string, c: HTMLCanvasElement) { done.set(key, c); let n = 0; for (const x of done.values()) n += x.width * x.height; for (const [k, x] of done) { if (n < 8e6) break; done.delete(k); n -= x.width * x.height; } return c; }
function blank(w: number, h = w) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
/** Under red light every picture turns red too */
function redden(d: Uint8ClampedArray) { for (let i = 0; i < d.length; i += 4) { const r = d[i], g = d[i + 1], b = d[i + 2]; d[i] = r * 0.3 + g * 0.45 + b * 0.15; d[i + 1] = r * 0.03 + g * 0.05 + b * 0.02; d[i + 2] = r * 0.02 + g * 0.03 + b * 0.01; } }
async function photograph(url: string, night: boolean, wanted: () => boolean): Promise<HTMLCanvasElement | null> {
  const key = `${url}|${night}`, have = done.get(key); if (have) return have;
  const b = await picture(url, wanted); if (!b) return null;
  const i = await createImageBitmap(b), c = blank(i.width, i.height), x = c.getContext('2d', { willReadFrequently: true })!; x.drawImage(i, 0, 0); i.close();
  const im = x.getImageData(0, 0, c.width, c.height), d = im.data;
  if (night) redden(d);
  else {
    // star fields come out of the survey nearly black: lift the dim ones, and leave bright nebulae alone
    let sum = 0; for (let k = 0; k < d.length; k += 4) sum += d[k] + d[k + 1] + d[k + 2];
    const gain = clamp(0.11 / Math.max(sum / 765 / (d.length / 4), 0.001), 1, 2.4);
    if (gain > 1.05) for (let k = 0; k < d.length; k += 4) { d[k] *= gain; d[k + 1] *= gain; d[k + 2] *= gain; }
  }
  x.putImageData(im, 0, 0);
  return keep(key, c);
}
const maps = new Map<string, Promise<ImageData>>();
function pixels(name: string, width?: number) {
  let p = maps.get(name + width);
  if (!p) {
    maps.set(name + width, (p = (async () => { const i = new Image(); i.src = `/tex/${name}`; await i.decode(); const w = width ?? i.naturalWidth, h = Math.round((i.naturalHeight * w) / i.naturalWidth), c = blank(w, h), x = c.getContext('2d', { willReadFrequently: true })!; x.imageSmoothingQuality = 'high'; x.drawImage(i, 0, 0, w, h); return x.getImageData(0, 0, w, h); })()));
    p.catch(() => maps.delete(name + width));
  }
  return p;
}
/** A planet or the Moon as a globe with its real phase, worked out once from the surface map */
async function globe(body: Body, phaseAngle: number, waxing: boolean, n: number, night: boolean): Promise<HTMLCanvasElement> {
  const key = `${body}-${Math.trunc(phaseAngle)}-${waxing}-${n}-${night}`, have = done.get(key); if (have) return have;
  const ringed = body === 'Saturn', map = await (body === 'Moon' ? pixels('moon_4k.webp', n > 300 ? 2048 : 1024) : pixels(`${body.toLowerCase()}_lo.webp`)), ring = ringed ? await pixels('saturn_ring.png') : null;
  const { width: w, height: h, data: s } = map, c = blank(n), x2 = c.getContext('2d')!, im = x2.createImageData(n, n), d = im.data, R = ringed ? n / 2 / 2.42 : n / 2 - 1;
  const sx = Math.sin(phaseAngle * D2R) * (waxing ? 1 : -1), sz = Math.cos(phaseAngle * D2R), tilt = 0.32; // the rings' opening, for the picture
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const px = (x + 0.5 - n / 2) / R, py = (n / 2 - y - 0.5) / R, r = Math.hypot(px, py), o = (y * n + x) * 4;
    let cr = 0, cg = 0, cb = 0, ca = 0;
    if (r < 1) {
      const pz = Math.sqrt(1 - r * r), lon = Math.atan2(px, pz), lat = Math.asin(clamp(py, -1, 1));
      const q = (clamp(Math.trunc((0.5 - lat / Math.PI) * h), 0, h - 1) * w + clamp(Math.trunc((0.5 + lon / (2 * Math.PI)) * w), 0, w - 1)) * 4;
      const light = clamp(px * sx + pz * sz, 0, 1) ** 0.7 * (0.6 + 0.4 * pz) * 1.25 + 0.015;
      ca = clamp((1 - r) * R, 0, 1); cr = s[q] * light; cg = s[q + 1] * light; cb = s[q + 2] * light;
    }
    if (ring) {
      const rr = Math.hypot(px, py / tilt), u = (rr - 74500 / 58232) / ((140220 - 74500) / 58232);
      if (u > 0 && u < 1 && (r >= 1 || py < 0)) {
        const q = ((ring.height >> 1) * ring.width + Math.trunc(u * (ring.width - 1))) * 4, a = ring.data[q + 3] / 255, over = (v: number, i: number) => v * ca * (1 - a) + ring.data[q + i] * a * 0.9;
        cr = over(cr, 0); cg = over(cg, 1); cb = over(cb, 2); ca = a + ca * (1 - a);
        if (ca > 0) { cr /= ca; cg /= ca; cb /= ca; }
      }
    }
    d[o] = cr; d[o + 1] = cg; d[o + 2] = cb; d[o + 3] = ca * 255;
  }
  if (night) redden(d);
  x2.putImageData(im, 0, 0);
  return keep(key, c);
}
/** Whether the lit side is to the west of the disc, right in the northern hemisphere */
const isWaxing = (b: BodyState, s: Snapshot) => wrap360(b.ra - s.sun.ra) < 180;

/** How a target sits in the gear's field, all of it in degrees of sky */
export interface Framing { /** longest side of the target */ size: number; /** sensor sides, or the eyepiece's circle twice; null for the naked eye */ w: number | null; h: number | null; circle: boolean; /** across the whole picture */ fov: number }
export function framing(t: Target, g: Gear): Framing {
  const size = t.body ? ((t.diam ?? 0) / 3600) * (t.body === 'Saturn' ? 2.27 : 1) : t.kind === 'star' ? 0 : (t.a ?? 3) / 60, f = fieldOf(g);
  if (isImaging(g) && f) return { size, w: f.w, h: f.h, circle: false, fov: Math.max(Math.max(f.w, f.h) * 1.1, size * 1.2) };
  if (g.optic.kind === 'eye') return { size, w: null, h: null, circle: true, fov: t.kind === 'star' || t.body ? 20 : Math.max(size * 2.2, 0.15) };
  // the lowest power that holds the target, and the highest for a planet
  const all = magnifications(g), v = (t.kind === 'planet' ? all[all.length - 1] : [...all].reverse().find((x) => x.tfov > size * 1.2) ?? all[0]).tfov;
  return { size, w: v, h: v, circle: true, fov: Math.max(v * 1.1, size * 1.2) };
}

interface Props { t: Target; snap: Snapshot | null; class?: string; onPhoto?: (on: boolean) => void }
/** The photograph or globe for a picture, fetched once it is on screen, and how far it has faded in */
function useImage(make: (night: boolean, wanted: () => boolean) => Promise<HTMLCanvasElement | null>, key: string, canvas: { current: HTMLCanvasElement | null }) {
  const night = red.value, [seen, see] = useState(false), [got, set] = useState<{ key: string; image: HTMLCanvasElement } | null>(null), [fade, setFade] = useState(1), on = useRef(false), full = `${key}|${night}`;
  useEffect(() => { const o = new IntersectionObserver(([e]) => { on.current = e.isIntersecting; see(e.isIntersecting); }, { rootMargin: '150px' }); o.observe(canvas.current!); return () => { on.current = false; o.disconnect(); }; }, []);
  useEffect(() => {
    if (!seen || got?.key === full) return;
    let alive = true, frame = 0; const t0 = performance.now();
    make(night, () => alive && on.current).then((image) => {
      if (!alive || !image) return;
      set({ key: full, image });
      // straight in when it was at hand, softly when it came over the network
      if (performance.now() - t0 < 60) { setFade(1); return; }
      const from = performance.now(), step = () => { if (!alive) return; const k = Math.min(1, (performance.now() - from) / 300); setFade(k); if (k < 1) frame = requestAnimationFrame(step); }; step();
    }).catch(() => {});
    return () => { alive = false; cancelAnimationFrame(frame); };
  }, [seen, full]);
  return got?.key === full ? { image: got.image, fade } : { image: null, fade: 0 };
}
const bodyOf = (t: Target, s: Snapshot | null) => (t.body && s ? s.body(t.body) : null);

/** A target at its true size among the stars, with the gear's frame around it drawn to the same scale */
export function FramedPicture({ t, snap, gear, size, class: k = '', onPhoto }: Props & { gear: Gear; /** pixels of photograph */ size: number }) {
  const f = framing(t, gear), cat = m.catalog.value, p = palette.value, canvas = useRef<HTMLCanvasElement>(null), b = bodyOf(t, snap), part = f.size / f.fov, big = size > 300;
  const url = t.body ? '' : surveyUrl(t.ra, t.dec, f.fov, size, size);
  const { image, fade } = useImage((night, wanted) => (!t.body ? photograph(url, night, wanted) : b && part >= 0.03 ? globe(b.body, b.phaseAngle, isWaxing(b, snap!), big ? 960 : 200, night) : Promise.resolve(null)), t.body ? `${b?.body}${part >= 0.03}${Math.trunc(b?.phaseAngle ?? 0)}` : url, canvas);
  useEffect(() => { onPhoto?.(!!image); }, [!!image]);
  return <Drawing canvas={canvas} class={k} draw={(c, w, h) => {
    c.fillStyle = '#000'; c.fillRect(0, 0, w, h);
    // planets move, so the stars behind them are drawn, not photographed
    if (cat && (t.body || fade < 1)) starField(c, w, h, cat, t, f.fov, p.night);
    c.imageSmoothingQuality = 'high';
    if (image && !t.body) { c.globalAlpha = fade; c.drawImage(image, 0, 0, w, h); c.globalAlpha = 1; }
    if (t.body && part < 0.03) {
      // too small for its disc to show at this scale: a bright point, as the gear records it
      const r = Math.max((w * part) / 2, 1.3), g = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, r * 4); g.addColorStop(0, alpha(p.sun, 0.55)); g.addColorStop(1, alpha(p.sun, 0));
      c.fillStyle = g; c.fillRect(w / 2 - r * 4, h / 2 - r * 4, r * 8, r * 8); c.fillStyle = p.night ? p.ink : '#fff4e2'; c.beginPath(); c.arc(w / 2, h / 2, r, 0, 7); c.fill();
    } else if (image && t.body) { const s = w * part; c.globalAlpha = fade; c.drawImage(image, (w - s) / 2, (h - s) / 2, s, s); c.globalAlpha = 1; }
    if (f.w == null || f.h == null) return;
    const fw = (f.w * w) / f.fov, fh = (f.h * w) / f.fov, hole = new Path2D();
    if (f.circle) hole.arc(w / 2, h / 2, fw / 2, 0, 7); else hole.roundRect((w - fw) / 2, (h - fh) / 2, fw, fh, big ? 3 : 1.5);
    // what falls outside is dimmed
    const out = new Path2D(); out.rect(0, 0, w, h); out.addPath(hole); c.fillStyle = 'rgb(0 0 0 / .5)'; c.fill(out, 'evenodd');
    c.strokeStyle = alpha(p.ink, 0.85); c.lineWidth = big ? 1.3 : 1; c.stroke(hole);
  }} />;
}
/** A close look at something too small to make out at true scale */
export function CloseUp({ t, snap, class: k = '' }: Props) {
  const cat = m.catalog.value, night = red.value, canvas = useRef<HTMLCanvasElement>(null), b = bodyOf(t, snap), fov = Math.max(((t.a ?? 3) / 60) * 1.7, 0.05), url = surveyUrl(t.ra, t.dec, fov, 320, 320);
  const { image, fade } = useImage((n, wanted) => (b ? globe(b.body, b.phaseAngle, isWaxing(b, snap!), 320, n) : photograph(url, n, wanted)), b ? `${b.body}${Math.trunc(b.phaseAngle)}` : url, canvas);
  return <Drawing canvas={canvas} class={k} draw={(c, w, h) => {
    c.fillStyle = '#000'; c.fillRect(0, 0, w, h); c.imageSmoothingQuality = 'high'; const pad = b ? 10 : 0;
    if (!b && cat && fade < 1) starField(c, w, h, cat, t, fov, night);
    if (image) { c.globalAlpha = fade; c.drawImage(image, pad, pad, w - pad * 2, h - pad * 2); c.globalAlpha = 1; }
  }} />;
}

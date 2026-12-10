import { useEffect, useRef } from 'preact/hooks';
import { effect } from '@preact/signals';
import { SkyView, Marker } from './SkyView';
import { snapshotAt, ranked, starData, starNames, dsoList } from '../astro/session';
import { layers, selected, site, simTime, skyAim, weather, view as appView, hovered, lpGrid } from '../state';
import { hourAt } from '../data/weather';
import { loadConstellations, type Constellation, DSO_TYPE_NAMES } from '../data/catalog';
import { D2R, R2D, clamp, radec2vec, V3 } from '../astro/math';
import { altaz } from '../astro/ephem';
import { dsoGlows } from './dso';

const GRADE_COL = ['#6e6a96', '#ff9f9f', '#ffd79a', '#b7b2ff', '#8ee6f0', '#9ff0c6'];

export function SkyStage() {
  const wrap = useRef<HTMLDivElement>(null);
  const gl = useRef<HTMLCanvasElement>(null);
  const ov = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const sky = new SkyView(gl.current!);
    (window as any).__sky = sky;
    let consts: Record<string, Constellation> | null = null;
    loadConstellations().then((c) => { consts = c; sky.setConstellations(c); });
    const offStars = effect(() => { if (starData.value && !sky.stars) sky.setStars(starData.value); });
    const offDSO = effect(() => sky.setDSO(dsoList.value));
    const ctx = ov.current!.getContext('2d')!;
    let W = 1, H = 1, dpr = 1;
    const resize = () => {
      const r = wrap.current!.getBoundingClientRect();
      W = r.width; H = r.height; dpr = Math.min(window.devicePixelRatio || 1, 2);
      sky.resize(W, H, dpr);
      ov.current!.width = W * dpr; ov.current!.height = H * dpr;
    };
    resize();
    const ro = new ResizeObserver(resize); ro.observe(wrap.current!);

    // aim requests
    const offAim = effect(() => {
      const a = skyAim.value; if (!a) return;
      if (a.alt != null && a.az != null) sky.target = { alt: a.alt, az: a.az, fov: a.fov ?? sky.view.fov };
      else if (a.ra != null && a.dec != null) sky.aimAt(radec2vec(a.ra, a.dec), a.fov);
    });

    let markers: Marker[] = [];
    let raf = 0, lastSnapT = -1, snap = snapshotAt(simTime.value.getTime());
    const gradeByKey = new Map<string, number>();
    const top = new Set<string>();
    const offRank = effect(() => {
      gradeByKey.clear(); top.clear();
      for (const r of ranked.value) {
        gradeByKey.set(r.t.key, r.v.grade);
        // only the night's best few get a marker at wide angles: the sky stays the sky
        if (r.t.kind === 'dso' && r.v.grade >= 3 && top.size < 10) top.add(r.t.key);
      }
    });

    const frame = () => {
      raf = requestAnimationFrame(frame);
      if (appView.value !== 'sky' || document.hidden) return;
      const t = simTime.value.getTime();
      if (Math.abs(t - lastSnapT) >= 1000 || snap.site !== site.value) { snap = snapshotAt(t, site.value); lastSnapT = t; }
      const L = layers.value;
      sky.showConst = L.constellations; sky.showGrid = L.grid; sky.showMW = L.milkyway; sky.showClouds = L.clouds; sky.showGround = L.ground; sky.showAtmos = L.atmosphere; sky.showPlanets = L.planets;
      sky.setLightDomes(lpGrid.value, site.value);
      const h = hourAt(weather.value, t);
      sky.update(snap, site.value, h ? h.cloud / 100 : 0, h ? h.wind : 8);
      sky.render();
      markers = drawOverlay(ctx, sky, W, H, dpr, snap, consts, gradeByKey, top);
    };
    raf = requestAnimationFrame(frame);

    // ---- interaction
    const el = ov.current!;
    let drag: { x: number; y: number; az: number; alt: number; moved: boolean } | null = null;
    const pointers = new Map<number, { x: number; y: number }>();
    let pinch: { d: number; fov: number } | null = null;
    const onDown = (e: PointerEvent) => {
      el.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), fov: sky.view.fov }; drag = null; return; }
      drag = { x: e.clientX, y: e.clientY, az: sky.view.az, alt: sky.view.alt, moved: false };
      sky.target = null;
    };
    const onMove = (e: PointerEvent) => {
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pointers.size === 2) { const [a, b] = [...pointers.values()]; sky.view.fov = clamp(pinch.fov * pinch.d / Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)), 0.15, 120); return; }
      if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
        const k = sky.view.fov / H;
        sky.view.az = (drag.az - dx * k / Math.max(0.2, Math.cos(sky.view.alt * D2R)) + 720) % 360;
        sky.view.alt = clamp(drag.alt + dy * k, -20, 89.9);
        el.style.cursor = 'grabbing';
        return;
      }
      const r = el.getBoundingClientRect();
      const m = pick(markers, e.clientX - r.left, e.clientY - r.top);
      el.style.cursor = m ? 'pointer' : 'grab';
      hovered.value = m?.key ?? null;
    };
    const onUp = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      el.style.cursor = 'grab';
      if (drag && !drag.moved) {
        const r = el.getBoundingClientRect();
        const x = e.clientX - r.left, y = e.clientY - r.top;
        const m = pick(markers, x, y);
        if (m) selected.value = m.key;
        else {
          const s = nearestStar(sky, x, y);
          selected.value = s;
        }
      }
      drag = null;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const before = sky.unproject(e.clientX - r.left, e.clientY - r.top);
      const f = Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0012));
      sky.target = null;
      sky.view.fov = clamp(sky.view.fov * f, 0.15, 120);
      // keep the point under the cursor fixed
      sky.camera.fov = sky.view.fov; sky.camera.updateProjectionMatrix();
      const after = sky.unproject(e.clientX - r.left, e.clientY - r.top);
      const a0 = sky.altAzOfWorld(before), a1 = sky.altAzOfWorld(after);
      sky.view.az = (sky.view.az + (((a0.az - a1.az + 540) % 360) - 180) + 360) % 360;
      sky.view.alt = clamp(sky.view.alt + (a0.alt - a1.alt), -20, 89.9);
    };
    el.addEventListener('pointerdown', onDown); el.addEventListener('pointermove', onMove); el.addEventListener('pointerup', onUp); el.addEventListener('pointercancel', onUp);
    el.addEventListener('wheel', onWheel, { passive: false });
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input,textarea,select')) return;
      if (appView.value !== 'sky') return;
      const step = sky.view.fov * 0.08;
      if (e.key === 'ArrowLeft') sky.view.az = (sky.view.az - step + 360) % 360;
      else if (e.key === 'ArrowRight') sky.view.az = (sky.view.az + step) % 360;
      else if (e.key === 'ArrowUp') sky.view.alt = clamp(sky.view.alt + step, -20, 89.9);
      else if (e.key === 'ArrowDown') sky.view.alt = clamp(sky.view.alt - step, -20, 89.9);
      else if (e.key === '+' || e.key === '=') sky.view.fov = clamp(sky.view.fov / 1.25, 0.15, 120);
      else if (e.key === '-') sky.view.fov = clamp(sky.view.fov * 1.25, 0.15, 120);
      else return;
      sky.target = null;
    };
    window.addEventListener('keydown', onKey);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); offStars(); offDSO(); offAim(); offRank(); window.removeEventListener('keydown', onKey); sky.dispose(); };
  }, []);

  return (
    <div ref={wrap} class="sky-stage">
      <canvas ref={gl} class="sky-gl" />
      <canvas ref={ov} class="sky-ov" style={{ cursor: 'grab', touchAction: 'none' }} />
    </div>
  );
}

function pick(ms: Marker[], x: number, y: number) {
  let best: Marker | null = null, bd = 1e9;
  for (const m of ms) {
    const dist = Math.hypot(m.x - x, m.y - y);
    // inside an extended object: the smaller and more central one wins; otherwise the nearest within reach
    const d = m.r > 14 && dist < m.r ? -14 + (dist / m.r) * 10 + Math.log2(m.r) : dist - Math.min(m.r, 14) * 0.6;
    if (d < 14 && d - m.pri * 2 < bd) { bd = d - m.pri * 2; best = m; }
  }
  return best;
}

function nearestStar(sky: SkyView, x: number, y: number): string | null {
  const sd = starData.value; if (!sd) return null;
  const w = sky.unproject(x, y);
  const eq = sky.worldToEq(w);
  const lim = sky.zoomLimit();
  const tol = Math.cos((16 / sky.pxPerDeg()) * D2R);
  let best = -1, bs = -1;
  for (let i = 0; i < sd.count && sd.mag[i] < lim; i++) {
    const c = sd.dir[i * 3] * eq[0] + sd.dir[i * 3 + 1] * eq[1] + sd.dir[i * 3 + 2] * eq[2];
    if (c > tol) { const s = c + (8 - sd.mag[i]) * 1e-6; if (s > bs) { bs = s; best = i; } }
  }
  return best >= 0 ? `star:${best}` : null;
}

let named: { i: number; label: string; m: number }[] | null = null;
function drawOverlay(ctx: CanvasRenderingContext2D, sky: SkyView, W: number, H: number, dpr: number, snap: ReturnType<typeof snapshotAt>, consts: Record<string, Constellation> | null, grades: Map<string, number>, top: Set<string>): Marker[] {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const L = layers.value;
  const fov = sky.view.fov;
  const out: Marker[] = [];
  const sel = selected.value, hov = hovered.value;
  const placed: { x: number; y: number; w: number }[] = [];
  const free = (x: number, y: number, w: number) => !placed.some((p) => Math.abs(p.y - y) < 12 && x < p.x + p.w + 6 && x + w + 6 > p.x);
  const label = (txt: string, x: number, y: number, font: string, color: string, force = false) => {
    ctx.font = font;
    const w = ctx.measureText(txt).width;
    if (!force && !free(x, y, w)) return;
    placed.push({ x, y, w });
    ctx.fillStyle = 'rgba(4,5,13,.55)'; ctx.fillText(txt, x + 0.5, y + 1);
    ctx.fillStyle = color; ctx.fillText(txt, x, y);
  };
  ctx.textBaseline = 'middle';
  const day = clamp((snap.sun.alt + 6) / 8, 0, 1);

  // cardinal points on the horizon
  for (const [n, az] of [['N', 0], ['NE', 45], ['E', 90], ['SE', 135], ['S', 180], ['SW', 225], ['W', 270], ['NW', 315]] as [string, number][]) {
    const p = sky.projectWorld(sky.dirAltAz(0.2, az));
    if (!p || p.x < -20 || p.x > W + 20) continue;
    ctx.font = n.length === 1 ? '500 13px Outfit Variable, sans-serif' : '400 10.5px Outfit Variable, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = n.length === 1 ? 'rgba(255,215,154,.9)' : 'rgba(195,191,228,.55)';
    ctx.fillText(n, p.x, Math.min(p.y + 14, H - 10));
  }
  ctx.textAlign = 'left';

  // constellation names
  if (L.labels && L.constellations && consts && fov > 12 && day < 0.6) {
    ctx.textAlign = 'center';
    for (const k in consts) {
      const c = consts[k];
      if (fov > 70 && c.r > 2) continue;
      const v = radec2vec(c.ra, c.de);
      const p = sky.project(v); if (!p || p.x < 0 || p.x > W || p.y < 0 || p.y > H) continue;
      const h = altaz(snap.M, v); if (h.alt < 2) continue;
      ctx.font = 'italic 400 15px Instrument Serif, serif';
      ctx.fillStyle = `rgba(183,178,255,${0.3 * (1 - day)})`;
      ctx.fillText(c.n, p.x, p.y);
    }
    ctx.textAlign = 'left';
  }

  // deep-sky objects: everything that glows in the sky can be picked, even without a drawn marker
  const dl = fov > 60 ? 6.5 : fov > 30 ? 8.5 : fov > 12 ? 10.5 : fov > 4 ? 12.5 : 15;
  {
    const ppd = sky.pxPerDeg();
    const wide = fov > 20;
    for (const d of dsoList.value) {
      const isM = !!d.m;
      const key = `dso:${d.id}`;
      const pinned = key === sel || key === hov;
      const glows = dsoGlows(d);
      const a = (d.a || 1) / 60 * ppd / 2, b = (d.b || d.a || 1) / 60 * ppd / 2;
      // wide views: only the best few targets and whatever is selected; zoomed in: everything bright enough
      const draw = L.dso && (pinned || (day <= 0.5 && (wide ? top.has(key) : (isM || glows || (d.v ?? 20) < dl))));
      const pickable = draw || (glows && a >= 5) || (!wide && (isM || (d.v ?? 20) < dl));
      if (!pickable) continue;
      const v = radec2vec(d.ra, d.de);
      const p = sky.project(v); if (!p || p.x < -40 || p.x > W + 40 || p.y < -40 || p.y > H + 40) continue;
      const h = altaz(snap.M, v); if (h.alt < -0.5) continue;
      const g = grades.get(key) ?? 0;
      const col = GRADE_COL[g];
      const r = Math.max(4.5, Math.min(a, 400));
      out.push({ key, x: p.x, y: p.y, r, label: d.n || (d.m ? `M${d.m}` : d.id), kind: 'dso', grade: g, pri: isM ? 2 : 1 });
      if (!draw) continue;
      ctx.strokeStyle = col; ctx.globalAlpha = pinned ? 1 : wide ? 0.55 : 0.3 + 0.08 * g; ctx.lineWidth = 1;
      ctx.beginPath();
      if (a > 6) {
        // true size & orientation
        const n = sky.project(radec2vec(d.ra, d.de + 0.05)), e = sky.project(radec2vec(d.ra + 0.05 / Math.max(0.05, Math.cos(d.de * D2R)), d.de));
        let rot = 0;
        if (n && e) { const pa = (d.pa ?? 0) * D2R; const nx = n.x - p.x, ny = n.y - p.y, ex = e.x - p.x, ey = e.y - p.y; const mx = Math.cos(pa) * nx + Math.sin(pa) * ex, my = Math.cos(pa) * ny + Math.sin(pa) * ey; rot = Math.atan2(my, mx) - Math.PI / 2; }
        ctx.ellipse(p.x, p.y, Math.max(b, 3), a, rot, 0, Math.PI * 2);
      } else drawSymbol(ctx, d.t, p.x, p.y, 4.5);
      ctx.stroke(); ctx.globalAlpha = 1;
      if (L.labels && !pinned && (wide || isM || glows || fov < 6)) label(d.n && (wide || fov < 8) ? d.n : d.m ? `M${d.m}` : d.id, p.x + Math.min(r, 60) * 0.72 + 4, p.y - Math.min(r, 60) * 0.72, '500 10.5px Outfit Variable, sans-serif', col);
    }
  }

  // named stars
  if (!named && starNames.value.length) named = starNames.value.filter((s) => s.n).map((s) => ({ i: s.i, label: s.n!, m: s.m }));
  const sd = starData.value;
  if (L.labels && named && sd) {
    const sl = day > 0.6 ? -2 : fov > 80 ? 1.0 : fov > 40 ? 1.8 : fov > 15 ? 3.2 : 5.5;
    for (const s of named) {
      if (s.m > sl) continue;
      const v: V3 = [sd.dir[s.i * 3], sd.dir[s.i * 3 + 1], sd.dir[s.i * 3 + 2]];
      const p = sky.project(v); if (!p || p.x < 0 || p.x > W || p.y < 0 || p.y > H) continue;
      const h = altaz(snap.M, v); if (h.alt < 1) continue;
      if (s.m > sky.zoomLimit()) continue;
      const sk = `star:${s.i}`;
      out.push({ key: sk, x: p.x, y: p.y, r: 5, label: s.label, kind: 'star', pri: 1 });
      if (sk !== sel) label(s.label, p.x + 7, p.y - 7, '400 11px Outfit Variable, sans-serif', `rgba(244,242,255,${0.55 - day * 0.4})`);
    }
  }

  // planets, Moon, Sun
  const bodies = [snap.moon, ...snap.planets, snap.sun];
  for (const b of bodies) {
    if (b.id !== 'Moon' && b.id !== 'Sun' && !L.planets) continue;
    const p = sky.project(b.vec); if (!p || p.x < -20 || p.x > W + 20 || p.y < -20 || p.y > H + 20) continue;
    if (b.alt < -1) continue;
    const key = b.id === 'Sun' ? 'sun' : `planet:${b.id}`;
    const rr = Math.max(6, (b.diamArcsec / 3600) * sky.pxPerDeg() / 2);
    out.push({ key, x: p.x, y: p.y, r: rr, label: b.id, kind: 'planet', pri: 3, grade: grades.get(key) });
    if (L.labels) label(b.id === 'Moon' ? 'Moon' : b.id, p.x + rr * 0.75 + 6, p.y - rr * 0.75 - 2, '500 12px Outfit Variable, sans-serif', b.id === 'Sun' ? '#ffd79a' : '#ffd9e4', true);
  }

  // hover + selection reticle
  for (const [k, strong] of [[hov, false], [sel, true]] as [string | null, boolean][]) {
    if (!k) continue;
    let p: { x: number; y: number } | null = null, rr = 12, name = '';
    const m = out.find((o) => o.key === k);
    if (m) { p = m; rr = Math.max(12, Math.min(m.r + 8, 300)); name = m.label; }
    else if (k.startsWith('star:') && sd) {
      const i = +k.slice(5); p = sky.project([sd.dir[i * 3], sd.dir[i * 3 + 1], sd.dir[i * 3 + 2]]);
    }
    if (!p) continue;
    ctx.save();
    ctx.strokeStyle = strong ? 'rgba(255,255,255,.95)' : 'rgba(255,255,255,.45)'; ctx.lineWidth = strong ? 1.25 : 1;
    const g = 6;
    for (let q = 0; q < 4; q++) {
      const a0 = q * Math.PI / 2 + Math.PI / 4;
      ctx.beginPath(); ctx.arc(p.x, p.y, rr, a0 - 0.32, a0 + 0.32); ctx.stroke();
    }
    if (strong) {
      ctx.strokeStyle = 'rgba(255,60,120,.35)'; ctx.beginPath(); ctx.arc(p.x - 1, p.y, rr + g, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = 'rgba(40,190,255,.35)'; ctx.beginPath(); ctx.arc(p.x + 1, p.y, rr + g, 0, Math.PI * 2); ctx.stroke();
      if (name) label(name, p.x + rr + 10, p.y + rr * 0.2, '500 12.5px Outfit Variable, sans-serif', '#fff', true);
    }
    ctx.restore();
  }

  // eyepiece / sensor field preview around the selection when zoomed in
  return out;
}

function drawSymbol(ctx: CanvasRenderingContext2D, t: string, x: number, y: number, r: number) {
  switch (t) {
    case 'galaxy': case 'galaxy-group': ctx.ellipse(x, y, r * 1.35, r * 0.7, -0.5, 0, Math.PI * 2); break;
    case 'open': case 'asterism': ctx.setLineDash([2, 2]); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); ctx.beginPath(); break;
    case 'globular': ctx.arc(x, y, r, 0, Math.PI * 2); ctx.moveTo(x - r, y); ctx.lineTo(x + r, y); ctx.moveTo(x, y - r); ctx.lineTo(x, y + r); break;
    case 'planetary': ctx.arc(x, y, r * 0.6, 0, Math.PI * 2); ctx.moveTo(x - r * 1.3, y); ctx.lineTo(x - r * 0.6, y); ctx.moveTo(x + r * 0.6, y); ctx.lineTo(x + r * 1.3, y); ctx.moveTo(x, y - r * 1.3); ctx.lineTo(x, y - r * 0.6); ctx.moveTo(x, y + r * 0.6); ctx.lineTo(x, y + r * 1.3); break;
    default: ctx.rect(x - r, y - r, r * 2, r * 2);
  }
}
export { DSO_TYPE_NAMES, R2D };

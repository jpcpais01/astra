import { useEffect, useRef } from 'preact/hooks';
import { effect } from '@preact/signals';
import { Cosmos, Label } from './Cosmos';
import { cosmosAim, lowFx, simTime, timeRate, view } from '../state';
import { starData, starNames } from '../astro/session';
import { cosmosInfo, cosmosLabels, cosmosOrbits, setEngine } from './state';
import { clamp } from '../astro/math';

const KIND_COL: Record<string, string> = {
  planet: '#f4f2ff', dwarf: '#d9cdb8', moon: '#b9b6d8', star: '#ffe7c4', nebula: '#ffb0c4', cluster: '#ffd79a', galaxy: '#b7b2ff', view: '#8ee6f0', home: '#9ff0c6',
};

export function CosmosStage() {
  const wrap = useRef<HTMLDivElement>(null);
  const gl = useRef<HTMLCanvasElement>(null);
  const ov = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const quality = lowFx.peek() ? 'low' : 'high';
    const c = new Cosmos(gl.current!, quality);
    setEngine(c);
    (window as any).__cosmos = c;
    const offStars = effect(() => { const d = starData.value, n = starNames.value; if (d && n.length && !c.starNames.length) c.setStars(d, n); });
    const offAim = effect(() => {
      const a = cosmosAim.value; if (!a) return;
      const key = c.resolve(a.target) ?? a.target;
      c.flyTo(key);
    });
    const ctx = ov.current!.getContext('2d')!;
    let W = 1, H = 1;
    const maxDpr = Math.min(window.devicePixelRatio || 1, quality === 'low' ? 1 : 2);
    let dpr = maxDpr;
    const resize = () => {
      const r = wrap.current!.getBoundingClientRect();
      W = Math.max(1, r.width); H = Math.max(1, r.height);
      c.resize(W, H, dpr);
      const odpr = Math.min(window.devicePixelRatio || 1, 2);
      ov.current!.width = W * odpr; ov.current!.height = H * odpr;
      ctx.setTransform(odpr, 0, 0, odpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize); ro.observe(wrap.current!);

    let raf = 0, lastInfo = 0, hover: string | null = null;
    // dynamic resolution: hold ~60 fps by trading pixel density
    let acc = 0, n = 0, last = performance.now();
    const frame = () => {
      raf = requestAnimationFrame(frame);
      if (view.value !== 'cosmos' || document.hidden) { last = performance.now(); return; }
      const now = performance.now(); acc += now - last; n++; last = now;
      if (n >= 45) {
        const avg = acc / n; acc = 0; n = 0;
        if (avg > 24 && dpr > 0.75) { dpr = Math.max(0.75, dpr - 0.25); resize(); }
        else if (avg < 13 && dpr < maxDpr) { dpr = Math.min(maxDpr, dpr + 0.25); resize(); }
      }
      c.showOrbits = cosmosOrbits.value;
      c.timeRate = timeRate.value;
      c.frame(simTime.value);
      drawLabels(ctx, c.labels, W, H, c.focus.key, hover, cosmosLabels.value);
      if (now - lastInfo > 200) { lastInfo = now; cosmosInfo.value = c.info(); }
    };
    raf = requestAnimationFrame(frame);

    // ---- input
    const el = ov.current!;
    const pointers = new Map<number, { x: number; y: number }>();
    let drag: { x: number; y: number; moved: boolean } | null = null;
    let pinch: number | null = null;
    const onDown = (e: PointerEvent) => {
      el.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); drag = null; return; }
      drag = { x: e.clientX, y: e.clientY, moved: false };
    };
    const onMove = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch != null && pointers.size === 2) {
        const [a, b] = [...pointers.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y);
        c.zoom(-Math.log(d / pinch) * 600); pinch = d; return;
      }
      if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
        if (drag.moved) { c.rotate(dx, dy); drag.x = e.clientX; drag.y = e.clientY; }
      } else {
        const k = c.pick(e.clientX - r.left, e.clientY - r.top);
        if (k !== hover) { hover = k; el.style.cursor = k ? 'pointer' : 'grab'; }
      }
    };
    const onUp = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      if (drag && !drag.moved) {
        const r = el.getBoundingClientRect();
        const k = c.pick(e.clientX - r.left, e.clientY - r.top);
        if (k) c.flyTo(k);
      }
      drag = null;
    };
    const onWheel = (e: WheelEvent) => { e.preventDefault(); c.zoom(clamp(e.deltaY * (e.deltaMode === 1 ? 33 : 1), -240, 240)); };
    const onKey = (e: KeyboardEvent) => {
      if (view.value !== 'cosmos' || (e.target as HTMLElement)?.closest?.('input,textarea')) return;
      if (e.key === '+' || e.key === '=') c.zoom(-120);
      else if (e.key === '-') c.zoom(120);
      else if (e.key === 'ArrowLeft') c.rotate(-30, 0);
      else if (e.key === 'ArrowRight') c.rotate(30, 0);
      else if (e.key === 'ArrowUp') c.rotate(0, -30);
      else if (e.key === 'ArrowDown') c.rotate(0, 30);
    };
    el.addEventListener('pointerdown', onDown); el.addEventListener('pointermove', onMove); el.addEventListener('pointerup', onUp); el.addEventListener('pointercancel', onUp);
    el.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(raf); ro.disconnect(); offStars(); offAim();
      el.removeEventListener('wheel', onWheel); window.removeEventListener('keydown', onKey);
      setEngine(null); c.dispose();
    };
  }, []);

  return (
    <div class="cosmos-stage" ref={wrap}>
      <canvas ref={gl} class="gl" />
      <canvas ref={ov} class="overlay" style={{ cursor: 'grab' }} />
    </div>
  );
}

function drawLabels(ctx: CanvasRenderingContext2D, labels: Label[], W: number, H: number, focus: string, hover: string | null, show: boolean) {
  ctx.clearRect(0, 0, W, H);
  if (!show) return;
  const placed: { x0: number; y0: number; x1: number; y1: number }[] = [];
  // focus and hover first, then by kind priority
  const pri = (l: Label) => (l.key === focus ? 0 : l.key === hover ? 1 : l.kind === 'planet' || l.kind === 'home' ? 2 : l.kind === 'galaxy' || l.kind === 'nebula' || l.kind === 'view' ? 3 : l.kind === 'dwarf' ? 4 : l.kind === 'star' ? 5 : 6);
  const sorted = [...labels].sort((a, b) => pri(a) - pri(b));
  ctx.textBaseline = 'middle';
  for (const l of sorted) {
    const isF = l.key === focus, isH = l.key === hover;
    const big = l.kind === 'galaxy' || l.kind === 'nebula' || l.kind === 'view' || l.kind === 'cluster';
    ctx.font = `${isF ? 600 : 500} ${big ? 12.5 : 12}px 'Outfit Variable', system-ui, sans-serif`;
    const text = big ? l.text.toUpperCase() : l.text;
    const spacing = big ? 1.6 : 0.2;
    const tw = ctx.measureText(text).width + spacing * text.length;
    const ring = Math.max(5, Math.min(l.r + 5, 60));
    const showRing = l.kind !== 'star' && l.r < 60;
    const x = l.x + (showRing ? ring + 6 : 9), y = l.y;
    const box = { x0: x - 2, y0: y - 9, x1: x + tw + 2, y1: y + 9 };
    if (!isF && !isH && placed.some((p) => box.x0 < p.x1 && box.x1 > p.x0 && box.y0 < p.y1 && box.y1 > p.y0)) continue;
    placed.push(box);
    const a = isF || isH ? 1 : l.alpha;
    const col = KIND_COL[l.kind] ?? '#f4f2ff';
    ctx.globalAlpha = a * (isF || isH ? 1 : 0.82);
    if (showRing && (isF || isH || l.r < 8)) {
      // the glass reticle: a white ring with a faint rose/cyan split
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(255,90,150,.35)'; ctx.beginPath(); ctx.arc(l.x - 0.7, l.y, ring, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = 'rgba(80,200,255,.35)'; ctx.beginPath(); ctx.arc(l.x + 0.7, l.y, ring, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = isF ? 'rgba(255,255,255,.9)' : 'rgba(255,255,255,.45)'; ctx.beginPath(); ctx.arc(l.x, l.y, ring, 0, Math.PI * 2); ctx.stroke();
    } else if (l.kind === 'star') {
      ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.beginPath(); ctx.moveTo(l.x + 4, l.y); ctx.lineTo(l.x + 7, l.y); ctx.stroke();
    }
    ctx.shadowColor = 'rgba(0,0,8,.9)'; ctx.shadowBlur = 6;
    ctx.fillStyle = col;
    if ('letterSpacing' in ctx) (ctx as any).letterSpacing = `${spacing}px`;
    ctx.fillText(text, x, y);
    ctx.shadowBlur = 0;
  }
  ctx.globalAlpha = 1;
  if ('letterSpacing' in ctx) (ctx as any).letterSpacing = '0px';
}

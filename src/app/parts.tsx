// The pieces every screen is made of. The counterpart of Components.kt in the Android app.
import type { ComponentChildren, CSSProperties as Css, RefObject } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Glyph, type Icon } from './icons';
import { palette, typeReady, type Palette } from './theme';

export type Ink = 'ink' | 'ink2' | 'ink3' | 'ink4' | 'sun' | 'onSolid' | 'g0' | 'g1' | 'g2' | 'g3' | 'g4' | 'g5';
export type Style = 'hero' | 'title' | 'heading' | 'name' | 'body' | 'strong' | 'small' | 'label' | 'figure';
/** A run of text in one of the app's styles; `one` keeps it to a line */
export function T({ s = 'body', c, one, as: As = 'div', class: k = '', style, children }: { s?: Style; c?: Ink; one?: boolean; as?: 'div' | 'span' | 'h1' | 'h2' | 'p'; class?: string; style?: Css; children: ComponentChildren }) {
  return <As class={`t-${s}${one ? ' a-one' : ''} ${k}`} style={c ? { color: `var(--${c})`, ...style } : style}>{children}</As>;
}
export const Panel = ({ pad = 18, class: k = '', children }: { pad?: number; class?: string; children: ComponentChildren }) => <div class={`a-panel ${k}`} style={{ padding: `${pad}px` }}>{children}</div>;
export const Rule = ({ inset = 0, style }: { inset?: number; style?: Css }) => <div class="a-rule" style={{ marginLeft: `${inset}px`, ...style }} />;
export const Heading = ({ top = 0, action, onAction, children }: { top?: number; action?: string; onAction?: () => void; children: ComponentChildren }) => (
  <div class="a-heading" style={{ marginTop: `${top}px` }}><T s="heading" as="h2">{children}</T>{action && <button class="a-link t-small" onClick={onAction}>{action}</button>}</div>
);
/** Round 48 px button */
export const RoundButton = ({ i, label, on, glass, onClick, class: k = '', style, toggles }: { i: Icon; label: string; on?: boolean; glass?: boolean; onClick: () => void; class?: string; style?: Css; toggles?: boolean }) => (
  <button type="button" class={`a-round${on ? ' on' : ''}${glass ? ' glassy' : ''} ${k}`} style={style} aria-label={label} title={label} aria-pressed={toggles ? !!on : undefined} onClick={onClick}><Glyph i={i} /></button>
);
export const SolidButton = ({ i, fill, quiet, off, onClick, class: k = '', children }: { i?: Icon; fill?: boolean; quiet?: boolean; off?: boolean; onClick: () => void; class?: string; children: ComponentChildren }) => (
  <button class={`a-solid t-strong${quiet ? ' quiet' : ''} ${k}`} disabled={off} onClick={onClick}>{i && <Glyph i={i} fill={fill} size={20} />}<span class="a-one">{children}</span></button>
);
/** Equal-width choices that always fit the row */
export function Segments<V extends string | number>({ options, value, label, onChange, style }: { options: [V, string][]; value: V; label: string; onChange: (v: V) => void; style?: Css }) {
  return <div class="a-segments" role="radiogroup" aria-label={label} style={style}>{options.map(([v, text]) => <button key={v} role="radio" aria-checked={v === value} class="t-small" onClick={() => onChange(v)}><span class="a-one">{text}</span></button>)}</div>;
}
export const Fact = ({ a, b }: { a: string; b: string }) => <div class="a-fact t-small"><dt>{a}</dt><dd>{b}</dd></div>;
export const Facts = ({ rows }: { rows: [string, string][] }) => <dl class="a-facts">{rows.map(([a, b]) => <Fact key={a} a={a} b={b} />)}</dl>;
/** One row of a list of choices */
export const Choice = ({ title, note, on, onClick }: { title: string; note?: string | null; on?: boolean; onClick: () => void }) => (
  <button class="a-choice" aria-pressed={on} onClick={onClick}><span><T s="strong" as="span">{title}</T>{note && <T s="small" c="ink3" as="span">{note}</T>}</span>{on ? <Glyph i="check" size={20} /> : <i />}</button>
);
export const Switch = ({ title, note, on, onChange }: { title: string; note?: string; on: boolean; onChange: (on: boolean) => void }) => (
  <button class="a-switch" role="switch" aria-checked={on} onClick={() => onChange(!on)}><span><T as="span">{title}</T>{note && <T s="small" c="ink3" as="span">{note}</T>}</span><i /></button>
);
export function Field({ value, hint, i, digits, clear = true, focus, onChange }: { value: string; hint: string; i?: Icon; digits?: number; clear?: boolean; focus?: boolean; onChange: (v: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (focus) input.current?.focus(); }, []);
  return (
    <div class="a-field">
      {i && <Glyph i={i} size={19} c="ink3" />}
      <input ref={input} class="t-body" value={value} placeholder={hint} aria-label={hint} inputMode={digits ? 'numeric' : i === 'search' ? 'search' : undefined} autocomplete="off" autocorrect="off" spellcheck={false}
        onInput={(e) => { const x = e.currentTarget; if (digits) x.value = x.value.replace(/\D/g, '').slice(0, digits); onChange(x.value); }}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.currentTarget.form) e.currentTarget.blur(); }} />
      {clear && value && <RoundButton i="close" label="Clear" onClick={() => { onChange(''); input.current?.focus(); }} />}
    </div>
  );
}

/** Keeps the keyboard inside whatever is open on top, and gives the focus back after */
export function useTrap(box: RefObject<HTMLElement | null>, onClose: () => void) {
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const b = box.current!, before = document.activeElement as HTMLElement | null;
    if (!b.contains(before)) b.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close.current(); return; }
      if (e.key !== 'Tab') return;
      const all = [...b.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input, [tabindex="0"]')].filter((x) => x.offsetParent), first = all[0], last = all[all.length - 1];
      if (!first) { e.preventDefault(); return; }
      if (e.shiftKey ? document.activeElement === first || document.activeElement === b : document.activeElement === last) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
    };
    b.addEventListener('keydown', key);
    return () => { b.removeEventListener('keydown', key); before?.focus?.({ preventScroll: true }); };
  }, []);
}
/** Slides up from the bottom on a phone; a dialog in the middle of a larger screen */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ComponentChildren }) {
  const box = useRef<HTMLDivElement>(null), [leaving, leave] = useState(false), pull = useRef<{ y: number; d: number } | null>(null);
  const close = () => { if (leaving) return; leave(true); setTimeout(onClose, 180); };
  useTrap(box, close);
  // pull it down by its handle
  const down = (e: PointerEvent) => { if ((e.target as Element).closest('button')) return; pull.current = { y: e.clientY, d: 0 }; (e.currentTarget as Element).setPointerCapture(e.pointerId); };
  const move = (e: PointerEvent) => { const p = pull.current; if (p) { p.d = Math.max(0, e.clientY - p.y); box.current!.style.translate = `0 ${p.d}px`; } };
  const up = () => { const p = pull.current; pull.current = null; if (p && p.d > 90) close(); else if (box.current) box.current.style.translate = ''; };
  return (
    <div class={`a-over${leaving ? ' leaving' : ''}`} onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div class="a-sheet" ref={box} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
        <div class="a-sheet-top" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}><i /><T s="heading" as="h2">{title}</T><RoundButton i="close" label="Close" class="a-sheet-close" onClick={close} /></div>
        <div class="a-sheet-body">{children}</div>
      </div>
    </div>
  );
}

export type Draw = (c: CanvasRenderingContext2D, w: number, h: number, p: Palette) => void;
/** A crisp drawing that follows its box, in CSS pixels. Draws again whenever its parent does. */
export function Drawing({ draw, class: k = '', style, label, canvas }: { draw: Draw; class?: string; style?: Css; label?: string; canvas?: RefObject<HTMLCanvasElement | null> }) {
  const own = useRef<HTMLCanvasElement>(null), ref = canvas ?? own, d = useRef(draw), p = palette.value; d.current = draw; void typeReady.value;
  const paint = () => {
    const e = ref.current; if (!e) return;
    const w = e.clientWidth, h = e.clientHeight; if (!w || !h) return;
    const s = Math.min(window.devicePixelRatio || 1, 3), W = Math.round(w * s), H = Math.round(h * s);
    if (e.width !== W || e.height !== H) { e.width = W; e.height = H; }
    const c = e.getContext('2d')!; c.setTransform(s, 0, 0, s, 0, 0); c.clearRect(0, 0, w, h); d.current(c, w, h, palette.peek());
  };
  useLayoutEffect(paint);
  useEffect(() => { const o = new ResizeObserver(paint); o.observe(ref.current!); return () => o.disconnect(); }, []);
  return <canvas ref={ref} class={`a-drawing ${k}`} style={style} data-night={p.night} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} />;
}
export const Loading = ({ children }: { children: ComponentChildren }) => <div class="a-loading"><T s="small" c="ink3">{children}</T></div>;
/** Runs over an array of work off the first paint, and drops an answer that comes too late */
export function useLater<A>(first: A, make: () => A | Promise<A>, on: unknown[], wait = 0): A {
  const [v, set] = useState(first);
  useEffect(() => { let alive = true; const t = setTimeout(async () => { const x = await make(); if (alive) set(() => x); }, wait); return () => { alive = false; clearTimeout(t); }; }, on);
  return v;
}

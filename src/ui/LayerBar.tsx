import { useEffect, useRef, useState } from 'preact/hooks';
import { layers, lowFx, type Layers } from '../state';
import { I } from './icons';

const ITEMS: [keyof Layers, string][] = [['constellations', 'Constellation lines'], ['labels', 'Labels'], ['dso', 'Deep sky'], ['planets', 'Planets'], ['milkyway', 'Milky Way'], ['clouds', 'Clouds'], ['atmosphere', 'Atmosphere'], ['ground', 'Ground'], ['grid', 'Alt-az grid']];

/** one tidy button in the timeline that opens every sky layer toggle */
export function LayersMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('pointerdown', off); window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('pointerdown', off); window.removeEventListener('keydown', esc); };
  }, [open]);
  const L = layers.value;
  const on = ITEMS.filter(([k]) => L[k]).length;
  return (
    <div class="layers" ref={ref}>
      <button class={`btn sm${open ? ' on' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open}>
        <I.layers /> Layers <span class="layers-n num">{on}/{ITEMS.length}</span>
      </button>
      {open && (
        <div class="layers-pop glass hi rise">
          {ITEMS.map(([k, label]) => (
            <button class={`lrow${L[k] ? ' on' : ''}`} onClick={() => (layers.value = { ...L, [k]: !L[k] })}><span class="sw" />{label}</button>
          ))}
          <div class="lsep" />
          <button class={`lrow${lowFx.value ? ' on' : ''}`} title="Turn off glass blur for slower GPUs" onClick={() => (lowFx.value = !lowFx.value)}><span class="sw" />Lite mode</button>
        </div>
      )}
    </div>
  );
}

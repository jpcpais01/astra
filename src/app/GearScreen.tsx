import { useState } from 'preact/hooks';
import { CAMERAS, GEAR_PRESETS, MOUNTS, OPTICS, customOptic, fRatio, fieldOf, gearName, isImaging, magnifications, mountOf, presetOf, smartOf, type Gear, type Optic } from '../core/gear';
import { D2R, fmt } from '../core/math';
import { Glyph } from './icons';
import * as m from './model';
import { Choice, Drawing, Facts, Field, Panel, Segments, Sheet, SolidButton, T } from './parts';
import { FONT, alpha } from './theme';

const PARTS = { choose: 'Choose your gear', custom: 'Build your own', specs: 'Specifications', optic: 'Telescope or lens', camera: 'Camera', mount: 'Mount', barlow: 'Barlow or reducer' };
type Part = keyof typeof PARTS;
const PIECES: Part[] = ['optic', 'camera', 'mount', 'barlow'];
const barlow = (x: number) => (x === 1 ? 'None' : x < 1 ? `${fmt(x, 2)}× reducer` : `${fmt(x)}× Barlow`);

export function GearScreen() {
  const g = m.gear.value, smart = smartOf(g), [part, open] = useState<Part | null>(null);
  return (
    <div class="g-page">
      <header><T s="title" as="h1">{gearName(g)}</T><T s="small" c="ink3">{presetOf(g)?.note ?? 'Your own setup'}</T></header>
      <Panel pad={16} class="g-field"><FieldDiagram g={g} /><div class="g-numbers">{numbers(g).map(([a, b]) => <div key={a}><T s="name" one>{b}</T><T s="label" c="ink3" one>{a}</T></div>)}</div></Panel>
      <div class="g-choices">
        {smart && (g.mount === 'eq' || g.mount === 'goto') && <Segments label="Mount mode" options={[['eq', 'EQ mode'], ['goto', 'Alt-az mode']]} value={g.mount} onChange={(mount) => m.setGear({ ...g, mount })} />}
        <Panel pad={0}>
          <Pick title="Change gear" value={gearName(g)} onClick={() => open('choose')} />
          <Pick title="Build your own" value="Telescope, camera and mount" onClick={() => open('custom')} />
          {smart && <Pick title="Specifications" value="Filters, sensor and tracking" onClick={() => open('specs')} />}
        </Panel>
      </div>
      {part && <GearSheet key={part} g={g} part={part} open={open} />}
    </div>
  );
}
const Pick = ({ title, value, onClick }: { title: string; value: string; onClick: () => void }) => (
  <button class="g-pick" onClick={onClick}><span><T s="small" c="ink3" as="span" one>{title}</T><T s="strong" as="span" one>{value}</T></span><Glyph i="next" size={18} c="ink3" /></button>
);

function GearSheet({ g, part, open }: { g: Gear; part: Part; open: (p: Part | null) => void }) {
  const set = (n: Partial<Gear>) => { m.setGear({ ...g, ...n, preset: undefined }); open('custom'); }, imaging = isImaging(g), smart = smartOf(g);
  return (
    <Sheet title={PARTS[part]} onClose={() => open(PIECES.includes(part) ? 'custom' : null)}>
      {part === 'choose' && GEAR_PRESETS.map((p) => <Choice key={p.id} title={p.name} note={p.note} on={p.id === g.preset} onClick={() => { m.setGear(p.gear); open(null); }} />)}
      {part === 'specs' && smart && <div class="a-sheet-pad"><Facts rows={[...smart.filters.map((f): [string, string] => [`${f.name} filter`, f.note]), ...smart.facts]} /></div>}
      {part === 'custom' && <>
        <Pick title="Telescope or lens" value={g.optic.name} onClick={() => open('optic')} />
        <Pick title="Camera" value={imaging ? g.camera!.name : 'None, observing by eye'} onClick={() => open('camera')} />
        <Pick title="Mount" value={mountOf(g).label} onClick={() => open('mount')} />
        {g.optic.kind === 'telescope' && <Pick title="Barlow or reducer" value={barlow(g.barlow)} onClick={() => open('barlow')} />}
      </>}
      {part === 'optic' && <><Custom g={g} onSet={(optic) => set({ optic })} />{OPTICS.map((o) => <Choice key={o.id} title={o.name} note={o.design} on={o.id === g.optic.id} onClick={() => { const by = o.kind === 'binocular'; set({ optic: o, camera: by ? null : g.camera, imaging: g.imaging && !by, barlow: 1 }); }} />)}</>}
      {part === 'camera' && <><Choice title="None" note="Observing by eye" on={!imaging} onClick={() => set({ camera: null, imaging: false })} />{CAMERAS.map((c) => <Choice key={c.id} title={c.name} note={`${c.w} × ${c.h}, ${fmt(c.px, 2)} µm pixels`} on={imaging && c.id === g.camera!.id} onClick={() => set({ camera: c, imaging: true })} />)}</>}
      {part === 'mount' && MOUNTS.map((x) => <Choice key={x.id} title={x.label} on={x.id === g.mount} onClick={() => set({ mount: x.id })} />)}
      {part === 'barlow' && [0.63, 0.8, 1, 2, 3].map((x) => <Choice key={x} title={barlow(x)} on={x === g.barlow} onClick={() => set({ barlow: x })} />)}
    </Sheet>
  );
}

/** Any telescope, from its aperture and focal length */
function Custom({ g, onSet }: { g: Gear; onSet: (o: Optic) => void }) {
  const mine = g.optic.id === 'custom', [a, setA] = useState(mine ? fmt(g.optic.aperture) : ''), [f, setF] = useState(mine ? fmt(g.optic.focal) : ''), ok = +a >= 20 && +a <= 1000 && +f >= 50 && +f <= 10000;
  return <>
    <div class="g-custom"><Field value={a} hint="Aperture" digits={4} clear={false} onChange={setA} /><Field value={f} hint="Focal" digits={5} clear={false} onChange={setF} /><SolidButton quiet={!ok} off={!ok} onClick={() => onSet(customOptic(+a, +f))}>Use</SolidButton></div>
    <T s="label" c="ink3" style={{ padding: '4px 20px' }}>Type your telescope's aperture and focal length in mm, or pick one below.</T>
  </>;
}

function numbers(g: Gear): [string, string][] {
  if (g.optic.kind === 'eye' && !isImaging(g)) return [['Magnification', '1×'], ['Pupil', '7 mm'], ['Sees detail of', "1'"]];
  const aperture: [string, string] = ['Aperture', `${fmt(g.optic.aperture)} mm`];
  if (isImaging(g)) return [aperture, ['Focal ratio', `f/${fmt(fRatio(g), 1)}`], ['Per pixel', `${fmt(fieldOf(g)!.scale, 2)}"`]];
  const l = magnifications(g);
  return [aperture, ['Magnification', l.length > 1 ? `${fmt(l[0].mag)}–${fmt(l[l.length - 1].mag)}×` : `${fmt(l[0].mag)}×`], ['Widest field', `${fmt(l[0].tfov, 1)}°`]];
}

/** The field of view to scale, beside things everyone knows the size of */
function FieldDiagram({ g }: { g: Gear }) {
  const f = isImaging(g) ? fieldOf(g) : null, tf = magnifications(g)[0].tfov, w = f?.w ?? tf, h = f?.h ?? tf, size = (x: number) => fmt(x, x < 1 ? 2 : 1);
  const text = f ? `${size(w)}° × ${size(h)}°` : w >= 90 ? 'The whole sky' : `${fmt(w, 1)}°`;
  return <>
    <Drawing style={{ height: `${f ? 190 : 210}px` }} label={`Field of view: ${text}`} draw={(c, W, H, p) => {
      const px = Math.min(W / Math.max(w * 1.04, 0.62), H / Math.max(h * 1.04, 0.62)), cx = W / 2, cy = H / 2, fw = w * px, fh = h * px;
      // Andromeda and the Moon, where they fit
      if (w > 1.2) {
        const a = (3 * px) / 2; c.save(); c.translate(cx - fw * 0.06, cy); c.rotate(-24 * D2R); c.scale(1, 1 / 3);
        const q = c.createRadialGradient(0, 0, 0, 0, 0, a); for (const [at, k] of [[0, 0.75], [0.12, 0.32], [0.7, 0.12], [1, 0]]) q.addColorStop(at, alpha(p.sun, k));
        c.fillStyle = q; c.beginPath(); c.arc(0, 0, a, 0, 7); c.fill(); c.restore();
      }
      const r = 0.26 * px, [mx, my] = w > 12 ? [cx + fw * 0.2, cy - fh * 0.25] : w > 1.2 ? [cx + fw / 2 - r * 1.7, cy - fh / 2 + r * 1.7] : [cx, cy];
      c.fillStyle = alpha(p.moon, 0.9); c.beginPath(); c.arc(mx, my, Math.max(r, 1.5), 0, 7); c.fill();
      c.strokeStyle = p.ink; c.lineWidth = 1.5; c.beginPath(); if (f) c.roundRect(cx - fw / 2, cy - fh / 2, fw, fh, 5); else c.arc(cx, cy, fw / 2, 0, 7); c.stroke();
      c.font = FONT.label; c.textBaseline = 'middle'; c.textAlign = 'center'; const tw = c.measureText(text).width, y = cy + fh / 2 - 16;
      c.fillStyle = alpha(p.card, 0.75); c.beginPath(); c.roundRect(cx - tw / 2 - 6, y - 10, tw + 12, 20, 8); c.fill(); c.fillStyle = p.ink; c.fillText(text, cx, y);
    }} />
    <T s="label" c="ink3" style={{ paddingTop: '8px' }}>{w > 1.2 ? 'Field of view to scale, with the Andromeda Galaxy and the Moon' : 'Field of view to scale, over the Moon'}</T>
  </>;
}

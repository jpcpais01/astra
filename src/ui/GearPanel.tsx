import { gear, gearOpen } from '../state';
import { GEAR_PRESETS, OPTICS, CAMERAS, MOUNTS, DEFAULT_EYEPIECES, magnifications, sensorFov, dawes, effFocal, fRatio, type Gear, type Optic } from '../astro/gear';
import { snapshot } from '../astro/session';
import { I } from './icons';
import { glassTrack } from './TopBar';
import { fmtSize } from '../astro/math';
import { nelm } from '../astro/skyquality';

export function GearPanel() {
  const g = gear.value;
  const set = (p: Partial<Gear>) => (gear.value = { ...g, ...p });
  const setOptic = (p: Partial<Optic>) => set({ optic: { ...g.optic, ...p, id: 'custom', name: p.name ?? customName({ ...g.optic, ...p }) } });
  const mags = magnifications(g);
  const sf = sensorFov(g);
  const snap = snapshot.value;
  const lm = g.optic.kind === 'eye' ? nelm(snap.ctx.sqmSite) : nelm(snap.ctx.sqmSite) + 5 * Math.log10(g.optic.aperture / 7) + 2.5 * Math.log10(g.optic.transmission) + 0.9;
  return (
    <div class="modal-back" onClick={(e) => e.target === e.currentTarget && (gearOpen.value = false)}>
      <div class="modal gear-modal glass hi rise" onPointerMove={glassTrack}>
        <div class="modal-head">
          <div><div class="caps">Your gear</div><h2 class="gt">What are you observing with?</h2></div>
          <button class="btn icon" onClick={() => (gearOpen.value = false)}><I.close /></button>
        </div>
        <div class="presets">
          {GEAR_PRESETS.map((p) => (
            <button class={`preset${g.optic.id === p.gear.optic.id && g.mode === p.gear.mode && (g.camera?.id ?? null) === (p.gear.camera?.id ?? null) ? ' on' : ''}`} onClick={() => (gear.value = structuredClone(p.gear))}>
              <b>{p.name}</b><span>{p.note}</span>
            </button>
          ))}
        </div>
        <div class="gear-grid">
          <div class="gear-col">
            <div class="seg">
              <button class={g.mode === 'visual' ? 'on' : ''} onClick={() => set({ mode: 'visual' })}><I.eye /> Visual</button>
              <button class={g.mode === 'imaging' ? 'on' : ''} onClick={() => set({ mode: 'imaging', camera: g.camera || CAMERAS[3] })}><I.camera /> Imaging</button>
            </div>
            <label class="field"><span>Optics</span>
              <select class="input" value={OPTICS.some((o) => o.id === g.optic.id) ? g.optic.id : 'custom'} onChange={(e) => { const o = OPTICS.find((x) => x.id === (e.target as HTMLSelectElement).value); if (o) set({ optic: o, eyepieces: g.eyepieces.length ? g.eyepieces : DEFAULT_EYEPIECES }); }}>
                {OPTICS.map((o) => <option value={o.id}>{o.name}</option>)}
                {!OPTICS.some((o) => o.id === g.optic.id) && <option value="custom">{g.optic.name}</option>}
              </select>
            </label>
            {g.optic.kind !== 'eye' && <div class="row2">
              <label class="field"><span>Aperture (mm)</span><input class="input mono" type="number" min="10" max="2000" value={g.optic.aperture} onChange={(e) => setOptic({ aperture: +(e.target as HTMLInputElement).value || g.optic.aperture })} /></label>
              <label class="field"><span>Focal length (mm)</span><input class="input mono" type="number" min="10" max="20000" value={g.optic.focal} onChange={(e) => setOptic({ focal: +(e.target as HTMLInputElement).value || g.optic.focal })} /></label>
            </div>}
            {g.optic.kind === 'telescope' && <div class="row2">
              <label class="field"><span>Barlow</span>
                <select class="input" value={g.barlow} onChange={(e) => set({ barlow: +(e.target as HTMLSelectElement).value })}>{[1, 1.5, 2, 2.5, 3, 5].map((b) => <option value={b}>{b === 1 ? 'None' : `${b}×`}</option>)}</select>
              </label>
              <label class="field"><span>Reducer</span>
                <select class="input" value={g.reducer} onChange={(e) => set({ reducer: +(e.target as HTMLSelectElement).value })}>{[1, 0.8, 0.7, 0.63, 0.5].map((b) => <option value={b}>{b === 1 ? 'None' : `${b}×`}</option>)}</select>
              </label>
            </div>}
            <label class="field"><span>Mount</span>
              <select class="input" value={g.mount} onChange={(e) => set({ mount: (e.target as HTMLSelectElement).value as Gear['mount'] })}>{MOUNTS.map((m) => <option value={m.id}>{m.name}</option>)}</select>
            </label>
          </div>
          <div class="gear-col">
            {g.mode === 'visual' && g.optic.kind === 'telescope' && <>
              <div class="field"><span>Eyepieces</span></div>
              <div class="eps">
                {(g.eyepieces.length ? g.eyepieces : DEFAULT_EYEPIECES).map((ep, i) => (
                  <div class="ep">
                    <input class="input mono" type="number" value={ep.f} min="2" max="60" onChange={(e) => { const eps = [...g.eyepieces]; eps[i] = { ...ep, f: +(e.target as HTMLInputElement).value || ep.f }; set({ eyepieces: eps }); }} /><span class="muted">mm</span>
                    <input class="input mono" type="number" value={ep.afov} min="30" max="120" onChange={(e) => { const eps = [...g.eyepieces]; eps[i] = { ...ep, afov: +(e.target as HTMLInputElement).value || ep.afov }; set({ eyepieces: eps }); }} /><span class="muted">° AFOV</span>
                    <button class="btn sm icon" title="Remove" onClick={() => set({ eyepieces: g.eyepieces.filter((_, j) => j !== i) })}><I.trash /></button>
                  </div>
                ))}
                <button class="btn sm" onClick={() => set({ eyepieces: [...g.eyepieces, { f: 12, afov: 68 }] })}><I.plus /> Add eyepiece</button>
              </div>
            </>}
            {g.mode === 'imaging' && <>
              <label class="field"><span>Camera</span>
                <select class="input" value={g.camera?.id} onChange={(e) => set({ camera: CAMERAS.find((c) => c.id === (e.target as HTMLSelectElement).value) || null })}>{CAMERAS.map((c) => <option value={c.id}>{c.name}</option>)}</select>
              </label>
              <label class="field"><span>Total integration: {g.exposure} min</span>
                <input type="range" min="5" max="600" step="5" value={g.exposure} style={{ '--p': `${(g.exposure / 600) * 100}%` } as any} onInput={(e) => set({ exposure: +(e.target as HTMLInputElement).value })} />
              </label>
            </>}
            <div class="derived">
              {g.optic.kind !== 'eye' && <>
                <D k="Focal ratio" v={`f/${fRatio(g).toFixed(1)}`} />
                <D k="Effective focal length" v={`${Math.round(effFocal(g))} mm`} />
                <D k="Resolving power" v={`${dawes(g).toFixed(2)}″ (Dawes)`} />
                <D k="Light grasp" v={`${Math.round((g.optic.aperture / 7) ** 2)}× the eye`} />
              </>}
              <D k="Star limit here" v={`mag ${lm.toFixed(1)}`} />
              {g.mode === 'visual' && mags.length > 0 && g.optic.kind === 'telescope' && <D k="Magnifications" v={mags.map((m) => `${Math.round(m.mag)}×`).join(' · ')} />}
              {g.mode === 'visual' && mags[0] && <D k="Widest field" v={fmtSize(mags[0].tfov * 60)} />}
              {g.mode === 'imaging' && sf && <>
                <D k="Field of view" v={`${fmtSize(sf.w * 60)} × ${fmtSize(sf.h * 60)}`} />
                <D k="Image scale" v={`${sf.scale.toFixed(2)}″/px ${sf.scale < 0.7 ? '(oversampled)' : sf.scale > 3 ? '(undersampled)' : '(well matched)'}`} />
              </>}
            </div>
          </div>
        </div>
        <div class="modal-foot">
          <span class="muted small">Every target's grade is recomputed for this kit, your sky and the hour.</span>
          <button class="btn solid" onClick={() => (gearOpen.value = false)}>Done</button>
        </div>
      </div>
    </div>
  );
}
const D = ({ k, v }: { k: string; v: string }) => <div class="drow"><span>{k}</span><b>{v}</b></div>;
function customName(o: Optic) {
  if (o.kind === 'lens') return `${o.focal} mm f/${(o.focal / o.aperture).toFixed(1)} lens`;
  if (o.kind === 'binocular') return `${o.mag}×${o.aperture} binoculars`;
  return `${o.aperture} mm f/${(o.focal / o.aperture).toFixed(1)} ${o.design || 'telescope'}`;
}

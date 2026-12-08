// Observing gear: optics, eyepieces, cameras and mounts, plus everything derived from them.
export interface Eyepiece { f: number; afov: number }
export interface Camera { id: string; name: string; px: number; w: number; h: number; qe: number; rn: number; mono: boolean }
export type Mount = 'handheld' | 'tripod' | 'altaz' | 'goto' | 'tracker' | 'eq';
export interface Optic {
  id: string; name: string; kind: 'eye' | 'binocular' | 'telescope' | 'lens';
  aperture: number; focal: number; obstruction: number; transmission: number;
  mag?: number; fov?: number; // binoculars: fixed magnification and true field
  design?: string;
}
export interface Gear {
  optic: Optic; eyepieces: Eyepiece[]; barlow: number; reducer: number;
  camera: Camera | null; mount: Mount; mode: 'visual' | 'imaging';
  exposure: number; // planned total integration (min) for imaging
}

export const OPTICS: Optic[] = [
  { id: 'eye', name: 'Naked eye', kind: 'eye', aperture: 7, focal: 17, obstruction: 0, transmission: 1, mag: 1, fov: 100 },
  { id: 'b10x50', name: '10×50 binoculars', kind: 'binocular', aperture: 50, focal: 200, obstruction: 0, transmission: 0.85, mag: 10, fov: 6.5 },
  { id: 'b15x70', name: '15×70 binoculars', kind: 'binocular', aperture: 70, focal: 300, obstruction: 0, transmission: 0.85, mag: 15, fov: 4.4 },
  { id: 'smart50', name: 'Smart telescope 50 mm f/5', kind: 'telescope', aperture: 50, focal: 250, obstruction: 0, transmission: 0.9, design: 'Apo triplet' },
  { id: 'r80', name: '80 mm f/6 apochromat', kind: 'telescope', aperture: 80, focal: 480, obstruction: 0, transmission: 0.92, design: 'Refractor' },
  { id: 'r102', name: '102 mm f/7 apochromat', kind: 'telescope', aperture: 102, focal: 714, obstruction: 0, transmission: 0.92, design: 'Refractor' },
  { id: 'n130', name: '130 mm f/5 Newtonian', kind: 'telescope', aperture: 130, focal: 650, obstruction: 0.25, transmission: 0.82, design: 'Newtonian' },
  { id: 'd8', name: '8″ f/6 Dobsonian', kind: 'telescope', aperture: 203, focal: 1200, obstruction: 0.23, transmission: 0.82, design: 'Newtonian' },
  { id: 'd10', name: '10″ f/5 Dobsonian', kind: 'telescope', aperture: 254, focal: 1270, obstruction: 0.22, transmission: 0.82, design: 'Newtonian' },
  { id: 'sct8', name: '8″ f/10 Schmidt-Cassegrain', kind: 'telescope', aperture: 203, focal: 2032, obstruction: 0.34, transmission: 0.78, design: 'SCT' },
  { id: 'sct11', name: '11″ f/10 Schmidt-Cassegrain', kind: 'telescope', aperture: 280, focal: 2800, obstruction: 0.34, transmission: 0.78, design: 'SCT' },
  { id: 'rasa8', name: '8″ f/2 astrograph (RASA)', kind: 'telescope', aperture: 203, focal: 400, obstruction: 0.4, transmission: 0.8, design: 'Rowe-Ackermann' },
  { id: 'd16', name: '16″ f/4.5 Dobsonian', kind: 'telescope', aperture: 406, focal: 1828, obstruction: 0.2, transmission: 0.82, design: 'Newtonian' },
  { id: 'l50', name: '50 mm f/1.8 camera lens', kind: 'lens', aperture: 27.8, focal: 50, obstruction: 0, transmission: 0.9 },
  { id: 'l135', name: '135 mm f/2 camera lens', kind: 'lens', aperture: 67.5, focal: 135, obstruction: 0, transmission: 0.9 },
  { id: 'l300', name: '300 mm f/4 camera lens', kind: 'lens', aperture: 75, focal: 300, obstruction: 0, transmission: 0.88 },
];
export const CAMERAS: Camera[] = [
  { id: 'phone', name: 'Smartphone (night mode)', px: 1.0, w: 4000, h: 3000, qe: 0.45, rn: 2.5, mono: false },
  { id: 'apsc', name: 'APS-C DSLR / mirrorless', px: 3.9, w: 6000, h: 4000, qe: 0.5, rn: 2.5, mono: false },
  { id: 'ff', name: 'Full-frame mirrorless', px: 5.9, w: 6000, h: 4000, qe: 0.55, rn: 2.2, mono: false },
  { id: 'asi2600mc', name: 'ZWO ASI2600MC Pro', px: 3.76, w: 6248, h: 4176, qe: 0.8, rn: 1.0, mono: false },
  { id: 'asi2600mm', name: 'ZWO ASI2600MM Pro (mono)', px: 3.76, w: 6248, h: 4176, qe: 0.91, rn: 1.0, mono: true },
  { id: 'asi533mc', name: 'ZWO ASI533MC Pro', px: 3.76, w: 3008, h: 3008, qe: 0.8, rn: 1.0, mono: false },
  { id: 'asi585mc', name: 'ZWO ASI585MC (planetary/EAA)', px: 2.9, w: 3840, h: 2160, qe: 0.8, rn: 0.8, mono: false },
  { id: 'asi224mc', name: 'ZWO ASI224MC (planetary)', px: 3.75, w: 1304, h: 976, qe: 0.75, rn: 0.8, mono: false },
  { id: 'imx462', name: 'Smart-scope sensor (IMX462)', px: 2.9, w: 1920, h: 1080, qe: 0.8, rn: 1.0, mono: false },
];
export const DEFAULT_EYEPIECES: Eyepiece[] = [{ f: 32, afov: 52 }, { f: 25, afov: 52 }, { f: 15, afov: 68 }, { f: 9, afov: 68 }, { f: 6, afov: 82 }];

export const MOUNTS: { id: Mount; name: string; tracking: boolean }[] = [
  { id: 'handheld', name: 'Handheld', tracking: false },
  { id: 'tripod', name: 'Fixed tripod', tracking: false },
  { id: 'altaz', name: 'Manual alt-az / Dobsonian', tracking: false },
  { id: 'goto', name: 'Alt-az GoTo (tracking)', tracking: true },
  { id: 'tracker', name: 'Star tracker', tracking: true },
  { id: 'eq', name: 'Equatorial GoTo, guided', tracking: true },
];

export const GEAR_PRESETS: { id: string; name: string; note: string; gear: Gear }[] = [
  { id: 'eye', name: 'Naked eye', note: 'Dark-adapted, 7 mm pupil', gear: { optic: OPTICS[0], eyepieces: [], barlow: 1, reducer: 1, camera: null, mount: 'handheld', mode: 'visual', exposure: 60 } },
  { id: 'bino', name: '10×50 binoculars', note: 'The classic first instrument', gear: { optic: OPTICS[1], eyepieces: [], barlow: 1, reducer: 1, camera: null, mount: 'tripod', mode: 'visual', exposure: 60 } },
  { id: 'dob8', name: '8″ Dobsonian', note: 'Visual deep-sky workhorse', gear: { optic: OPTICS[7], eyepieces: DEFAULT_EYEPIECES, barlow: 1, reducer: 1, camera: null, mount: 'altaz', mode: 'visual', exposure: 60 } },
  { id: 'sct8', name: '8″ SCT + planetary cam', note: 'High-resolution planets', gear: { optic: OPTICS[9], eyepieces: DEFAULT_EYEPIECES, barlow: 2, reducer: 1, camera: CAMERAS[7], mount: 'goto', mode: 'imaging', exposure: 10 } },
  { id: 'apo80', name: '80 mm APO + ASI2600MC', note: 'Wide-field deep-sky imaging', gear: { optic: OPTICS[4], eyepieces: DEFAULT_EYEPIECES, barlow: 1, reducer: 1, camera: CAMERAS[3], mount: 'eq', mode: 'imaging', exposure: 180 } },
  { id: 'smart', name: 'Smart telescope', note: '50 mm all-in-one, EAA stacking', gear: { optic: OPTICS[3], eyepieces: [], barlow: 1, reducer: 1, camera: CAMERAS[8], mount: 'goto', mode: 'imaging', exposure: 60 } },
  { id: 'lens', name: 'Camera + 135 mm lens', note: 'On a star tracker', gear: { optic: OPTICS[14], eyepieces: [], barlow: 1, reducer: 1, camera: CAMERAS[1], mount: 'tracker', mode: 'imaging', exposure: 120 } },
];

export const tracking = (g: Gear) => MOUNTS.find((m) => m.id === g.mount)?.tracking ?? false;
export const effFocal = (g: Gear) => g.optic.focal * g.barlow * g.reducer;
export const fRatio = (g: Gear) => effFocal(g) / g.optic.aperture;
/** Dawes limit (arcsec) */
export const dawes = (g: Gear) => 116 / g.optic.aperture;
export const areaM2 = (g: Gear) => Math.PI / 4 * (g.optic.aperture / 1000) ** 2 * (1 - g.optic.obstruction ** 2);

export interface Magnification { label: string; mag: number; tfov: number; exitPupil: number; ep?: Eyepiece }
/** The magnifications the observer can actually use with this kit */
export function magnifications(g: Gear): Magnification[] {
  const o = g.optic;
  if (o.kind === 'eye') return [{ label: 'Naked eye', mag: 1, tfov: 100, exitPupil: 7 }];
  if (o.kind === 'binocular' || o.kind === 'lens') {
    const m = o.mag || 1;
    return [{ label: `${m}×`, mag: m, tfov: o.fov || 5, exitPupil: o.aperture / m }];
  }
  const eps = g.eyepieces.length ? g.eyepieces : DEFAULT_EYEPIECES;
  const F = effFocal(g);
  const maxUseful = o.aperture * 2;
  return eps.map((ep) => {
    const mag = F / ep.f;
    return { label: `${ep.f} mm · ${Math.round(mag)}×`, mag, tfov: ep.afov / mag, exitPupil: o.aperture / mag, ep };
  }).filter((m) => m.exitPupil <= 7.5 && m.mag <= maxUseful * 1.05).sort((a, b) => a.mag - b.mag);
}

/** Sensor field of view (deg) and image scale (arcsec/px) */
export function sensorFov(g: Gear) {
  if (!g.camera) return null;
  const F = g.optic.kind === 'eye' ? 26 : effFocal(g);
  const scale = 206.265 * g.camera.px / F;
  return { scale, w: scale * g.camera.w / 3600, h: scale * g.camera.h / 3600, F };
}

export function gearSummary(g: Gear) {
  const o = g.optic;
  if (o.kind === 'eye') return 'Naked eye';
  const parts = [o.name];
  if (g.mode === 'imaging' && g.camera) parts.push(g.camera.name);
  return parts.join(' + ');
}

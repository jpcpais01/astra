// Observing gear: optics, eyepieces, cameras and mounts, and everything derived from them. The same lists as the Android app's Gear.kt.
import { D2R, clamp, fmt } from './math';

export interface Eyepiece { f: number; afov: number }
export interface Camera { id: string; name: string; /** µm */ px: number; w: number; h: number; qe: number; rn: number; mono?: boolean }
export type Mount = 'handheld' | 'tripod' | 'altaz' | 'goto' | 'tracker' | 'eq';
export const MOUNTS: { id: Mount; label: string; tracks: boolean }[] = [
  { id: 'handheld', label: 'Handheld', tracks: false }, { id: 'tripod', label: 'Fixed tripod', tracks: false }, { id: 'altaz', label: 'Manual alt-az or Dobsonian', tracks: false },
  { id: 'goto', label: 'Alt-az GoTo, tracking', tracks: true }, { id: 'tracker', label: 'Star tracker', tracks: true }, { id: 'eq', label: 'Equatorial, guided', tracks: true },
];
export const mountOf = (g: Gear) => MOUNTS.find((m) => m.id === g.mount)!;
export interface Optic {
  id: string; name: string; kind: 'eye' | 'binocular' | 'telescope' | 'lens'; /** mm */ aperture: number; /** mm */ focal: number;
  obstruction: number; transmission: number; mag?: number; fov?: number; design?: string;
}
export interface Filter { name: string; note: string; narrow?: boolean }
/** A smart telescope's fixed facts, for advice that only applies to it */
export interface SmartScope { /** longest single exposure, seconds */ maxSub: number; maxSubEq: number; filters: Filter[]; facts: [string, string][] }
export interface Gear {
  optic: Optic; camera: Camera | null; mount: Mount; barlow: number; eyepieces: Eyepiece[]; /** planned total integration, minutes */ minutes: number;
  /** visual use when false, even with a camera attached */ imaging: boolean; preset?: string;
}

const optic = (id: string, name: string, kind: Optic['kind'], aperture: number, focal: number, more: Partial<Optic> = {}): Optic => ({ id, name, kind, aperture, focal, obstruction: 0, transmission: 0.9, ...more });
export const OPTICS: Optic[] = [
  optic('eye', 'Naked eye', 'eye', 7, 17, { transmission: 1, mag: 1, fov: 100 }),
  optic('b10x50', '10×50 binoculars', 'binocular', 50, 200, { transmission: 0.85, mag: 10, fov: 6.5 }),
  optic('b15x70', '15×70 binoculars', 'binocular', 70, 300, { transmission: 0.85, mag: 15, fov: 4.4 }),
  optic('dwarf3', 'DWARF 3 telephoto', 'telescope', 35, 150, { design: 'ED refractor' }),
  optic('smart50', '50 mm f/5 smart scope', 'telescope', 50, 250, { design: 'Apo triplet' }),
  optic('r80', '80 mm f/6 apochromat', 'telescope', 80, 480, { transmission: 0.92, design: 'Refractor' }),
  optic('r102', '102 mm f/7 apochromat', 'telescope', 102, 714, { transmission: 0.92, design: 'Refractor' }),
  optic('n130', '130 mm f/5 Newtonian', 'telescope', 130, 650, { obstruction: 0.25, transmission: 0.82, design: 'Newtonian' }),
  optic('d8', '8″ f/6 Dobsonian', 'telescope', 203, 1200, { obstruction: 0.23, transmission: 0.82, design: 'Newtonian' }),
  optic('d10', '10″ f/5 Dobsonian', 'telescope', 254, 1270, { obstruction: 0.22, transmission: 0.82, design: 'Newtonian' }),
  optic('d16', '16″ f/4.5 Dobsonian', 'telescope', 406, 1828, { obstruction: 0.2, transmission: 0.82, design: 'Newtonian' }),
  optic('sct8', '8″ f/10 Schmidt-Cassegrain', 'telescope', 203, 2032, { obstruction: 0.34, transmission: 0.78, design: 'SCT' }),
  optic('sct11', '11″ f/10 Schmidt-Cassegrain', 'telescope', 280, 2800, { obstruction: 0.34, transmission: 0.78, design: 'SCT' }),
  optic('rasa8', '8″ f/2 astrograph', 'telescope', 203, 400, { obstruction: 0.4, transmission: 0.8, design: 'Rowe-Ackermann' }),
  optic('l50', '50 mm f/1.8 lens', 'lens', 27.8, 50),
  optic('l135', '135 mm f/2 lens', 'lens', 67.5, 135),
  optic('l300', '300 mm f/4 lens', 'lens', 75, 300, { transmission: 0.88 }),
];
export const customOptic = (aperture: number, focal: number): Optic => optic('custom', `${Math.floor(aperture)} mm f/${(focal / aperture).toFixed(1)} telescope`, 'telescope', aperture, focal, { transmission: 0.85, design: 'Custom' });
export const CAMERAS: Camera[] = [
  { id: 'imx678', name: 'Sony IMX678 (DWARF 3)', px: 2, w: 3840, h: 2160, qe: 0.8, rn: 1 },
  { id: 'imx462', name: 'Sony IMX462 (smart scope)', px: 2.9, w: 1920, h: 1080, qe: 0.8, rn: 1 },
  { id: 'phone', name: 'Smartphone, night mode', px: 1, w: 4000, h: 3000, qe: 0.45, rn: 2.5 },
  { id: 'apsc', name: 'APS-C mirrorless', px: 3.9, w: 6000, h: 4000, qe: 0.5, rn: 2.5 },
  { id: 'ff', name: 'Full-frame mirrorless', px: 5.9, w: 6000, h: 4000, qe: 0.55, rn: 2.2 },
  { id: 'asi2600mc', name: 'ZWO ASI2600MC Pro', px: 3.76, w: 6248, h: 4176, qe: 0.8, rn: 1 },
  { id: 'asi2600mm', name: 'ZWO ASI2600MM Pro, mono', px: 3.76, w: 6248, h: 4176, qe: 0.91, rn: 1, mono: true },
  { id: 'asi533mc', name: 'ZWO ASI533MC Pro', px: 3.76, w: 3008, h: 3008, qe: 0.8, rn: 1 },
  { id: 'asi585mc', name: 'ZWO ASI585MC', px: 2.9, w: 3840, h: 2160, qe: 0.8, rn: 0.8 },
  { id: 'asi224mc', name: 'ZWO ASI224MC, planetary', px: 3.75, w: 1304, h: 976, qe: 0.75, rn: 0.8 },
];
export const DEFAULT_EYEPIECES: Eyepiece[] = [{ f: 32, afov: 52 }, { f: 25, afov: 52 }, { f: 15, afov: 68 }, { f: 9, afov: 68 }, { f: 6, afov: 82 }];

/** DWARFLAB's published figures: https://dwarflab.com/pages/explore-the-unknown. The 15 s alt-az limit is an estimate. */
const DWARF3: SmartScope = {
  maxSub: 15, maxSubEq: 60,
  filters: [
    { name: 'VIS', note: 'Daylight, the Moon, planets and star colour (430 to 650 nm)' },
    { name: 'Astro', note: 'Galaxies, clusters and reflection nebulae (430 to 690 nm)' },
    { name: 'Dual-band', note: 'Emission nebulae: passes H-alpha and O III, blocks most city light', narrow: true },
  ],
  facts: [
    ['Telephoto', '35 mm f/4.3, 150 mm (737 mm equiv.)'], ['Wide camera', '3.4 mm f/2, 6.7 mm (45 mm equiv.)'], ['Sensor', 'Sony IMX678 STARVIS 2, 3840 × 2160'],
    ['Tracking', 'Alt-az GoTo, EQ mode up to 60 s'], ['Battery and storage', '10,000 mAh, 128 GB'], ['Size', '222 × 142 × 65 mm, 1.35 kg'],
  ],
};
export interface GearPreset { id: string; name: string; note: string; gear: Gear; smart?: SmartScope }
function preset(id: string, name: string, note: string, opticId: string, cameraId: string | null, mount: Mount, more: Partial<Gear> = {}, smart?: SmartScope): GearPreset {
  const camera = CAMERAS.find((c) => c.id === cameraId) ?? null;
  return { id, name, note, smart, gear: { optic: OPTICS.find((o) => o.id === opticId)!, camera, mount, barlow: 1, eyepieces: DEFAULT_EYEPIECES, minutes: 60, imaging: !!camera, preset: id, ...more } };
}
export const GEAR_PRESETS: GearPreset[] = [
  preset('dwarf3', 'DWARF 3', '35 mm smart telescope by DWARFLAB', 'dwarf3', 'imx678', 'eq', {}, DWARF3),
  preset('smart50', 'Smart telescope 50 mm', 'All-in-one, live stacking', 'smart50', 'imx462', 'goto'),
  preset('eye', 'Naked eye', 'Dark-adapted, 7 mm pupil', 'eye', null, 'handheld'),
  preset('bino', '10×50 binoculars', 'The classic first instrument', 'b10x50', null, 'tripod'),
  preset('dob8', '8″ Dobsonian', 'Visual deep-sky workhorse', 'd8', null, 'altaz'),
  preset('sct8', '8″ SCT, planetary camera', 'High-resolution planets', 'sct8', 'asi224mc', 'goto', { barlow: 2, minutes: 15 }),
  preset('apo80', '80 mm APO + ASI2600MC', 'Wide-field deep-sky imaging', 'r80', 'asi2600mc', 'eq', { minutes: 240 }),
  preset('lens', 'Camera + 135 mm lens', 'On a star tracker', 'l135', 'apsc', 'tracker', { minutes: 120 }),
];
export const presetOf = (g: Gear) => GEAR_PRESETS.find((p) => p.id === g.preset);
export const smartOf = (g: Gear) => presetOf(g)?.smart;
export const isImaging = (g: Gear) => g.imaging && !!g.camera;
export const gearName = (g: Gear) => presetOf(g)?.name ?? (isImaging(g) ? `${g.optic.name} + ${g.camera!.name}` : g.optic.name);
export const focalOf = (g: Gear) => g.optic.focal * g.barlow;
export const fRatio = (g: Gear) => focalOf(g) / g.optic.aperture;
/** Dawes limit, arcsec */
export const dawes = (g: Gear) => 116 / g.optic.aperture;
export const areaM2 = (g: Gear) => (Math.PI / 4) * (g.optic.aperture / 1000) ** 2 * (1 - g.optic.obstruction ** 2);

export interface Magnification { label: string; mag: number; tfov: number; exitPupil: number }
const powers = new WeakMap<Gear, Magnification[]>(), fields = new WeakMap<Gear, Field | null>();
/** The magnifications this kit can really use, lowest first */
export function magnifications(g: Gear): Magnification[] {
  let l = powers.get(g);
  if (!l) {
    const o = g.optic;
    if (o.kind === 'eye') l = [{ label: 'Naked eye', mag: 1, tfov: 100, exitPupil: 7 }];
    else if (o.kind !== 'telescope') { const m = o.mag ?? 1; l = [{ label: `${fmt(m)}×`, mag: m, tfov: o.fov ?? 5, exitPupil: o.aperture / m }]; }
    else {
      const all = (g.eyepieces.length ? g.eyepieces : DEFAULT_EYEPIECES).map((e) => { const m = focalOf(g) / e.f; return { label: `${fmt(e.f)} mm · ${fmt(m)}×`, mag: m, tfov: e.afov / m, exitPupil: o.aperture / m }; });
      const good = all.filter((m) => m.exitPupil <= 7.5 && m.mag <= o.aperture * 2.1);
      l = (good.length ? good : all.slice(0, 1)).sort((a, b) => a.mag - b.mag);
    }
    powers.set(g, l);
  }
  return l;
}
export interface Field { /** arcsec per pixel */ scale: number; /** degrees */ w: number; h: number }
/** Sensor field of view */
export function fieldOf(g: Gear): Field | null {
  let f = fields.get(g);
  if (f === undefined) {
    const c = g.camera, s = c ? (206.265 * c.px) / (g.optic.kind === 'eye' ? 6 : focalOf(g)) : 0;
    fields.set(g, (f = c ? { scale: s, w: (s * c.w) / 3600, h: (s * c.h) / 3600 } : null));
  }
  return f;
}
/** Longest sub-exposure (s) that keeps stars round on this mount towards a direction, and what limits it */
export function maxSub(g: Gear, lat: number, alt: number, az: number): [number, string] {
  const f = fieldOf(g), s = smartOf(g); if (!f) return [0, ''];
  // a fixed camera: stars trail across about two pixels
  if (!mountOf(g).tracks) return [clamp((2 * f.scale) / 15.04, 0.2, 30), 'star trailing'];
  if (g.mount === 'goto') {
    // field rotation: corner stars may smear by up to 1.5 px
    const rate = ((15.04 * Math.abs((Math.cos(lat * D2R) * Math.cos(az * D2R)) / Math.max(Math.cos(alt * D2R), 0.02))) / 3600) * D2R;
    const t = 1.5 / (Math.hypot(g.camera!.w / 2, g.camera!.h / 2) * Math.max(rate, 1e-9)), cap = s?.maxSub ?? 60;
    return t < cap ? [t, 'field rotation'] : [cap, 'alt-az mode'];
  }
  return [Math.min(300, s?.maxSubEq ?? 300), s ? "the camera's EQ limit" : 'tracking'];
}

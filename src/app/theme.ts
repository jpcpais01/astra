import { computed, signal } from '@preact/signals';

/** Black glass: true black, neutral inks, colour only where it means something. The same values as Theme.kt in the Android app. */
export interface Palette {
  ink: string; ink2: string; ink3: string; ink4: string; line: string; card: string; raised: string; glass: string; /** solid button and its label */ solid: string; onSolid: string;
  sun: string; moon: string; twilight: string; cloud: string; /** by grade, 0 to 5 */ grades: string[]; night: boolean;
}
const DARK: Palette = {
  ink: '#f5f5f7', ink2: '#b8b8be', ink3: '#8e8e95', ink4: '#5c5c63', line: 'rgb(255 255 255 / .1)', card: '#0e0e10', raised: '#1b1b1e', glass: 'rgb(10 10 11 / .85)', solid: '#f5f5f7', onSolid: '#0b0b0c',
  sun: '#ffd79a', moon: '#d6d6de', twilight: '#3b4a6b', cloud: '#7c828e', grades: ['#77777e', '#ff9f9f', '#ffd79a', '#a9c4ff', '#8ee6f0', '#9ff0c6'], night: false,
};
/** Night vision: red light only, so the eyes stay dark-adapted */
const RED: Palette = {
  ink: '#e03a2e', ink2: '#b02a20', ink3: '#8c2018', ink4: '#5e150f', line: 'rgb(192 40 28 / .2)', card: '#0c0201', raised: '#210604', glass: 'rgb(8 1 0 / .9)', solid: '#b02a20', onSolid: '#000000',
  sun: '#c0301f', moon: '#9c241a', twilight: '#3a0c08', cloud: '#5e150f', grades: ['#6a1811', '#8c2018', '#a0271c', '#b82d21', '#d03528', '#e8402f'], night: true,
};
export const red = signal(false);
export const palette = computed(() => (red.value ? RED : DARK));
export const gradeOf = (p: Palette, g: number) => p.grades[Math.max(0, Math.min(5, g))];
/** Writes the palette to the page, for the style sheet */
export function applyPalette(p: Palette) {
  const s = document.documentElement.style;
  for (const [k, v] of Object.entries(p)) if (typeof v === 'string') s.setProperty(`--${k}`, v);
  p.grades.forEach((c, i) => s.setProperty(`--g${i}`, c));
}
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
export const alpha = (hex: string, a: number) => `rgb(${rgb(hex).join(' ')} / ${a})`;
export function mix(a: string, b: string, t: number) { const x = rgb(a), y = rgb(b); return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * t)).join(' ')})`; }

/** Type for canvases */
const SANS = '"Outfit Variable", system-ui, sans-serif', SERIF = '"Instrument Serif", Georgia, serif';
export const FONT = { label: `500 12px ${SANS}`, small: `400 13px ${SANS}`, strong: `500 15px ${SANS}`, name: `400 20px ${SERIF}` };
/** turns true once the typefaces are in, so canvases can draw again */
export const typeReady = signal(false);
Promise.all(Object.values(FONT).map((f) => document.fonts.load(f))).finally(() => { typeReady.value = true; });

import { clamp } from '../core/math';
import { within, type Night } from '../core/session';
import { mix, type Palette } from './theme';

/** The colour of the sky through the night, from dusk to dawn */
export function nightGradient(c: CanvasRenderingContext2D, n: Night, p: Palette, width: number) {
  const g = c.createLinearGradient(0, 0, width, 0), s = n.span;
  for (const x of n.samples) if (within(x.t, s)) g.addColorStop((x.t - s[0]) / (s[1] - s[0]), mix(p.card, p.twilight, clamp((x.sunAlt + 18) / 17, 0, 1)));
  return g;
}

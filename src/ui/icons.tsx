// Thin-line icon set (1.5 px strokes, round caps) drawn for Astra.
const S = (p: { d: string | string[]; size?: number; fill?: boolean }) => (
  <svg viewBox="0 0 24 24" width={p.size || 16} height={p.size || 16} fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {(Array.isArray(p.d) ? p.d : [p.d]).map((d) => <path d={d} />)}
  </svg>
);
export const I = {
  pin: () => <S d={['M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z', 'M12 12.2a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2z']} />,
  clock: () => <S d={['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 7v5l3 2']} />,
  scope: () => <S d={['M3.5 14.5l12-6 2 4-12 6z', 'M15.5 8.5l3-1.5 2 4-3 1.5', 'M8 17l-2 4', 'M10 16l2 5', 'M5.5 16.5l-2 1']} />,
  sparkle: () => <S d={['M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z', 'M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z']} />,
  focus: () => <S d={['M4 9V5h4', 'M16 5h4v4', 'M20 15v4h-4', 'M8 19H4v-4']} />,
  focusOff: () => <S d={['M8 4v4H4', 'M16 4v4h4', 'M16 20v-4h4', 'M8 20v-4H4']} />,
  close: () => <S d={['M6 6l12 12', 'M18 6L6 18']} />,
  search: () => <S d={['M10.5 18a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15z', 'M16 16l5 5']} />,
  play: () => <S d="M7 5v14l11-7z" />,
  pause: () => <S d={['M8 5v14', 'M16 5v14']} />,
  live: () => <S d={['M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z', 'M7.8 7.8a6 6 0 0 0 0 8.4', 'M16.2 16.2a6 6 0 0 0 0-8.4', 'M5 5a10 10 0 0 0 0 14', 'M19 19a10 10 0 0 0 0-14']} />,
  chevL: () => <S d="M15 6l-6 6 6 6" />,
  chevR: () => <S d="M9 6l6 6-6 6" />,
  chevD: () => <S d="M6 9l6 6 6-6" />,
  target: () => <S d={['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 3v4', 'M12 17v4', 'M3 12h4', 'M17 12h4']} />,
  orbit: () => <S d={['M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M3.5 12c0-2.5 3.8-4.5 8.5-4.5s8.5 2 8.5 4.5-3.8 4.5-8.5 4.5S3.5 14.5 3.5 12z']} />,
  moon: () => <S d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />,
  cloud: () => <S d="M7 18h10a4 4 0 0 0 .5-8 6 6 0 0 0-11.3 1.6A3.3 3.3 0 0 0 7 18z" />,
  eye: () => <S d={['M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z']} />,
  camera: () => <S d={['M4 8h3l2-3h6l2 3h3v11H4z', 'M12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z']} />,
  layers: () => <S d={['M12 3l9 5-9 5-9-5z', 'M3 13l9 5 9-5']} />,
  wind: () => <S d={['M3 9h11a3 3 0 1 0-3-3', 'M3 15h15a3 3 0 1 1-3 3']} />,
  drop: () => <S d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z" />,
  thermo: () => <S d={['M10 14V5a2 2 0 1 1 4 0v9a4 4 0 1 1-4 0z']} />,
  locate: () => <S d={['M12 19a7 7 0 1 0 0-14 7 7 0 0 0 0 14z', 'M12 2v3', 'M12 19v3', 'M2 12h3', 'M19 12h3', 'M12 13.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z']} />,
  send: () => <S d={['M4 12l16-8-6 16-2.5-6.5z', 'M11.5 13.5L20 4']} />,
  red: () => <S d={['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 3a9 9 0 0 0 0 18z']} />,
  info: () => <S d={['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 11v6', 'M12 7.5v.01']} />,
  gauge: () => <S d={['M4.5 17a8.5 8.5 0 1 1 15 0', 'M12 13l4-5']} />,
  calendar: () => <S d={['M4 6h16v14H4z', 'M4 10h16', 'M8 3v4', 'M16 3v4']} />,
  stars: () => <S d={['M8 3l1.2 3.3L12.5 7.5 9.2 8.7 8 12 6.8 8.7 3.5 7.5l3.3-1.2z', 'M17 11l.9 2.6 2.6.9-2.6.9L17 18l-.9-2.6-2.6-.9 2.6-.9z', 'M6 16.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4L4 18.5l1.4-.6z']} />,
  globe: () => <S d={['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M3 12h18', 'M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z']} />,
  arrowUp: () => <S d={['M12 19V5', 'M6 11l6-6 6 6']} />,
  fast: () => <S d={['M4 6v12l8-6z', 'M12 6v12l8-6z']} />,
  rewind: () => <S d={['M20 6v12l-8-6z', 'M12 6v12l-8-6z']} />,
  plus: () => <S d={['M12 5v14', 'M5 12h14']} />,
  trash: () => <S d={['M5 7h14', 'M10 7V4h4v3', 'M7 7l1 13h8l1-13']} />,
};

/** Moon phase glyph, illuminated fraction k, waxing if phase angle < 180 */
export function MoonGlyph({ phaseDeg, size = 22 }: { phaseDeg: number; size?: number }) {
  const p = ((phaseDeg % 360) + 360) % 360;
  const k = (1 - Math.cos((p * Math.PI) / 180)) / 2;
  const waxing = p < 180;
  const r = 10;
  // terminator ellipse x-radius
  const tx = Math.abs(1 - 2 * k) * r;
  const lit = waxing ? 1 : 0;
  const sweepOuter = lit;
  const sweepInner = k > 0.5 ? (waxing ? 0 : 1) : waxing ? 1 : 0;
  const d = `M12 2 A${r} ${r} 0 0 ${sweepOuter} 12 22 A${tx} ${r} 0 0 ${sweepInner} 12 2z`;
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <circle cx="12" cy="12" r="10" fill="rgba(255,255,255,.08)" stroke="rgba(255,255,255,.22)" stroke-width=".6" />
      {k > 0.01 && <path d={d} fill="url(#mg)" />}
      <defs><radialGradient id="mg" cx="40%" cy="35%" r="75%"><stop offset="0" stop-color="#fffaf0" /><stop offset="1" stop-color="#d6d6de" /></radialGradient></defs>
    </svg>
  );
}

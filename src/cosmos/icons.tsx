// Thin-line icon set (1.5 px strokes, round caps) drawn for Astra.
const S = (p: { d: string | string[]; size?: number; fill?: boolean }) => (
  <svg viewBox="0 0 24 24" width={p.size || 16} height={p.size || 16} fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {(Array.isArray(p.d) ? p.d : [p.d]).map((d) => <path d={d} />)}
  </svg>
);
export const I = {
  sparkle: () => <S d={['M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z', 'M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z']} />,
  close: () => <S d={['M6 6l12 12', 'M18 6L6 18']} />,
  search: () => <S d={['M10.5 18a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15z', 'M16 16l5 5']} />,
  pause: () => <S d={['M8 5v14', 'M16 5v14']} />,
  live: () => <S d={['M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z', 'M7.8 7.8a6 6 0 0 0 0 8.4', 'M16.2 16.2a6 6 0 0 0 0-8.4', 'M5 5a10 10 0 0 0 0 14', 'M19 19a10 10 0 0 0 0-14']} />,
  chevL: () => <S d="M15 6l-6 6 6 6" />,
  chevD: () => <S d="M6 9l6 6 6-6" />,
  eye: () => <S d={['M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z']} />,
  send: () => <S d={['M4 12l16-8-6 16-2.5-6.5z', 'M11.5 13.5L20 4']} />,
  red: () => <S d={['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 3a9 9 0 0 0 0 18z']} />,
  info: () => <S d={['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 11v6', 'M12 7.5v.01']} />,
  plus: () => <S d={['M12 5v14', 'M5 12h14']} />,
};

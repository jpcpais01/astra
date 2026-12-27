// Thin-line icons: 24 unit grid, round caps. The same paths as Icons.kt in the Android app.
const D = {
  pin: 'M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21zM12 12.2a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2z',
  scope: 'M3.5 14.5l12-6 2 4-12 6zM15.5 8.5l3-1.5 2 4-3 1.5M8 17l-2 4M10 16l2 5M5.5 16.5l-2 1',
  close: 'M6 6l12 12M18 6L6 18',
  search: 'M10.5 18a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15zM16 16l5 5',
  back: 'M15 6l-6 6 6 6',
  next: 'M9 6l6 6-6 6',
  aim: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 3v4M12 17v4M3 12h4M17 12h4',
  cloud: 'M7 18h10a4 4 0 0 0 .5-8 6 6 0 0 0-11.3 1.6A3.3 3.3 0 0 0 7 18z',
  layers: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5',
  wind: 'M3 9h11a3 3 0 1 0-3-3M3 15h15a3 3 0 1 1-3 3',
  locate: 'M12 19a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM12 2v3M12 19v3M2 12h3M19 12h3M12 13.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z',
  night: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 3a9 9 0 0 0 0 18z',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v6M12 7.5v.01',
  stars: 'M8 3l1.2 3.3L12.5 7.5 9.2 8.7 8 12 6.8 8.7 3.5 7.5l3.3-1.2zM17 11l.9 2.6 2.6.9-2.6.9L17 18l-.9-2.6-2.6-.9 2.6-.9zM6 16.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4L4 18.5l1.4-.6z',
  tonight: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5zM17 3.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z',
  list: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  compass: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM15.5 8.5l-2 5-5 2 2-5z',
  save: 'M7 4h10v16l-5-4-5 4z',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  refresh: 'M20 12a8 8 0 1 1-2.5-5.8M20 3.5v4h-4',
  down: 'M6 9l6 6 6-6',
  add: 'M12 5v14M5 12h14',
  remove: 'M5 12h14',
  skyline: 'M3 19v-6h5V7h6v8h7v4M17 5.5v.01M20 9v.01',
  phone: 'M8 3h8a1.5 1.5 0 0 1 1.5 1.5v15A1.5 1.5 0 0 1 16 21H8a1.5 1.5 0 0 1-1.5-1.5v-15A1.5 1.5 0 0 1 8 3zM11 18h2',
  orbit: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3.5 12c0-2.5 3.8-4.5 8.5-4.5s8.5 2 8.5 4.5-3.8 4.5-8.5 4.5S3.5 14.5 3.5 12z',
};
export type Icon = keyof typeof D;
export const Glyph = ({ i, size = 22, fill, c }: { i: Icon; size?: number; fill?: boolean; /** a palette colour */ c?: string }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill={fill ? 'currentColor' : 'none'} stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style={{ flex: 'none', color: c && `var(--${c})` }}><path d={D[i]} /></svg>
);

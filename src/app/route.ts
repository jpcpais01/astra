// The address bar and the Back button: each tab has its own address, and Back closes whatever is on top.
import { batch, effect } from '@preact/signals';
import * as m from './model';

interface Place { tab: m.Tab; object: string | null; over: string }
const same = (a: Place | undefined, b: Place) => !!a && a.tab === b.tab && a.object === b.object && a.over === b.over;
const depth = (p: Place) => (p.object ? 1 : 0) + p.over.length;
const OVER = { p: m.picking, a: m.about, s: m.searching, l: m.showing, v: m.shaping };
const here = (): Place => ({ tab: m.tab.value, object: m.opened.value, over: Object.entries(OVER).filter(([, s]) => s.value).map(([k]) => k).join('') });
const address = (p: Place) => (p.tab === 'tonight' ? '/' : `/${p.tab}`) + (p.object ? `?object=${encodeURIComponent(p.object)}` : '');
const state = () => history.state as { at?: Place; from?: Place } | null;

export function route() {
  const name = location.pathname.slice(1), tabs: m.Tab[] = ['sky', 'targets', 'gear', 'cosmos'];
  batch(() => { m.tab.value = tabs.find((t) => t === name) ?? 'tonight'; m.opened.value = new URLSearchParams(location.search).get('object'); });
  history.replaceState({ at: here() }, '', address(here()));
  let leaving = false;
  effect(() => {
    const to = here(), s = state(), at = s?.at;
    if (leaving || same(at, to)) return;
    if (same(s?.from, to)) { leaving = true; history.back(); }
    else if (at && depth(to) < depth(at)) history.replaceState({ at: to, from: s?.from }, '', address(to));
    else history.pushState({ at: to, from: at }, '', address(to));
  });
  addEventListener('popstate', () => {
    if (leaving) { leaving = false; const to = here(); if (!same(state()?.at, to)) history.pushState({ at: to, from: state()?.at }, '', address(to)); return; }
    const p = state()?.at; if (!p) return;
    batch(() => {
      if (m.shaping.peek() && !p.over.includes('v')) m.doneShaping();
      m.tab.value = p.tab; m.opened.value = p.object;
      // Back closes things; Forward doesn't open a sheet again
      for (const [k, s] of Object.entries(OVER)) s.value = s.peek() && p.over.includes(k);
    });
    history.replaceState({ ...state(), at: here() }, '', address(here()));
  });
}

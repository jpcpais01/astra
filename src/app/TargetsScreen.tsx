import { signal } from '@preact/signals';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { fold } from '../core/catalog';
import { isImaging } from '../core/gear';
import type { Ranked } from '../core/session';
import { bortle } from '../core/skyquality';
import { dayName } from '../core/time';
import * as m from './model';
import { Field, Segments, T, useLater } from './parts';
import { TargetRow } from './rows';

const FAMILIES: [string, string[]][] = [
  ['All', []], ['Planets', ['moon', 'planet']], ['Galaxies', ['galaxy', 'galaxy-group']],
  ['Nebulae', ['nebula', 'reflection', 'planetary', 'remnant', 'dark', 'cluster+neb']], ['Clusters', ['open', 'globular', 'cluster+neb']],
];
// kept while other screens are open
const query = signal(''), list = signal<'tonight' | 'saved'>('tonight'), family = signal(0);
const STEP = 30;

export function TargetsScreen() {
  const q = query.value, of = list.value, f = family.value, s = m.session.value, ranked = m.ranked.value, saved = m.saved.value, at = Math.floor(m.moment.value / 600000);
  const snap = useMemo(() => s?.snapshot(m.moment.peek()) ?? null, [s, at]);
  const found = useLater<{ q: string; l: Ranked[] } | null>(null, () => {
    if (!q.trim() || !s) return null;
    const now = s.snapshot(m.moment.peek()), k = fold(q);
    return { q, l: [...now.solarTargets().filter((t) => t.fold.includes(k)), ...(m.catalog.peek()?.search(q) ?? [])].map((t) => s.rank(t, now)) };
  }, [q, s], 120);
  const rows = useMemo(() => {
    const base = of === 'tonight' ? ranked.filter((r) => r.best && r.best.verdict.effort !== 'out' && r.target.kind !== 'star') : [...saved].map(m.rankedOf).filter((r): r is Ranked => !!r).sort((a, b) => b.pick - a.pick);
    return base.filter((r) => !f || FAMILIES[f][1].includes(r.target.type)).slice(0, 200);
  }, [ranked, of, f, saved, s]);
  const searching = !!q.trim(), shown = searching ? found?.l ?? [] : rows, waiting = searching && found?.q !== q;

  // more rows as the end comes near, so opening the list stays quick
  const [count, setCount] = useState(STEP), end = useRef<HTMLDivElement>(null), page = useRef<HTMLDivElement>(null);
  useEffect(() => { setCount(STEP); page.current?.parentElement?.scrollTo(0, 0); }, [q, of, f]);
  useEffect(() => { const o = new IntersectionObserver(([e]) => { if (e.isIntersecting) setCount((c) => c + STEP); }, { rootMargin: '800px' }); if (end.current) o.observe(end.current); return () => o.disconnect(); }, [count, shown.length]);

  return (
    <div class="l-page" ref={page}>
      <div class="l-top">
        <Field value={q} hint="Search objects, like M42 or Jupiter" i="search" onChange={(v) => { query.value = v; }} />
        {!searching && <>
          <Segments label="List" options={[['tonight', m.date.value === m.today.value ? 'Tonight' : dayName(m.date.value)], ['saved', 'Saved']]} value={of} onChange={(v) => { list.value = v; }} />
          <div class="l-families" role="radiogroup" aria-label="Kind">{FAMILIES.map(([name], i) => <button key={name} role="radio" aria-checked={i === f} class="t-label" onClick={() => { family.value = i; }}>{name}</button>)}</div>
        </>}
      </div>
      {shown.length > 0 ? <>
        {isImaging(m.gear.value) && shown.some((r) => r.best?.verdict.minutes != null) && <T s="label" c="ink3" class="l-note">{`${searching ? 'How' : 'Best picks first, with how'} long to shoot under Bortle ${bortle(s!.sqm)}.`}</T>}
        <div class="r-list">{shown.slice(0, count).map((r) => <TargetRow key={r.target.key} r={r} snap={snap} />)}</div>
        {shown.length > count && <div ref={end} style={{ height: '1px' }} />}
      </> : !waiting && <T c="ink3" class="l-empty">{searching ? `Nothing called “${q.trim()}” in the catalogue.` : !s || !ranked.length ? "Working out what's up tonight." : of === 'saved' ? "Save targets with the ribbon on their page, and they'll be listed here."
        : m.open.value.on ? 'Nothing here crosses your view within reach of this gear tonight.' : 'Nothing here is within reach of this gear tonight.'}</T>}
    </div>
  );
}

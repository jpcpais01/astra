import { useEffect, useMemo, useState } from 'preact/hooks';
import { ranked, type Ranked } from '../astro/session';
import { targetFilter, targetQuery, selected, site, skyAim, hovered, gear, type TargetFilter } from '../state';
import { norm, DSO_TYPE_NAMES } from '../data/catalog';
import { fTime } from './fmt';
import { I } from './icons';
import { glassTrack } from './TopBar';
import { azName } from '../astro/math';

const FILTERS: [TargetFilter, string][] = [['all', 'All'], ['planets', 'Planets'], ['galaxies', 'Galaxies'], ['nebulae', 'Nebulae'], ['clusters', 'Clusters'], ['stars', 'Stars']];
const match = (r: Ranked, f: TargetFilter) => {
  const t = r.t.type;
  switch (f) {
    case 'planets': return r.t.kind === 'planet' || r.t.kind === 'moon';
    case 'galaxies': return t === 'galaxy' || t === 'galaxy-group';
    case 'nebulae': return ['nebula', 'planetary', 'reflection', 'remnant', 'cluster+neb', 'dark'].includes(t);
    case 'clusters': return ['open', 'globular', 'asterism', 'cluster+neb'].includes(t);
    case 'stars': return r.t.kind === 'star' || t === 'double';
    default: return true;
  }
};

/** recompute the heavy list at most ~4×/s while scrubbing */
function useThrottled<T>(get: () => T, ms = 250): T {
  const [v, setV] = useState(get);
  const cur = get();
  useEffect(() => { const id = setTimeout(() => setV(cur), ms); return () => clearTimeout(id); }, [cur]);
  return v;
}

export function TargetsPanel() {
  const [open, setOpen] = useState(true);
  const [limit, setLimit] = useState(12);
  const [showFilters, setShowFilters] = useState(false);
  const list = useThrottled(() => ranked.value);
  const f = targetFilter.value, q = norm(targetQuery.value);
  const s = site.value;
  const items = useMemo(() => {
    let l = list.filter((r) => match(r, f));
    if (q) {
      l = l.filter((r) => norm(`${r.t.name} ${r.t.sub} ${r.t.messier ? 'm' + r.t.messier : ''} ${r.t.ngc || ''} ${DSO_TYPE_NAMES[r.t.type] || ''}`).includes(q));
      l.sort((a, b) => (norm(a.t.name).startsWith(q) ? 0 : 1) - (norm(b.t.name).startsWith(q) ? 0 : 1) || b.v.score - a.v.score);
    } else {
      // what's good right now first, then what will be good later tonight
      const now = l.filter((r) => r.v.grade >= 2);
      const later = l.filter((r) => r.v.grade < 2 && r.best && r.best.v.grade >= 3).sort((a, b) => b.best!.v.score - a.best!.v.score);
      l = [...now, ...later];
    }
    return l;
  }, [list, f, q]);
  const g = gear.value;
  const filtersOn = showFilters || f !== 'all';
  return (
    <aside class={`panel right glass hi${open ? '' : ' collapsed'}`} onPointerMove={glassTrack}>
      <button class="panel-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span class="caps" title={g.mode === 'imaging' ? 'Ranked for your camera' : 'Ranked for your telescope'}>Best tonight</span>
        <span class="chev"><I.chevD /></span>
      </button>
      {open && <>
        <div class="search">
          <I.search />
          <input class="bare" placeholder="Find M31, Jupiter, Orion…" value={targetQuery.value} onInput={(e) => { targetQuery.value = (e.target as HTMLInputElement).value; setLimit(12); }} />
          {targetQuery.value
            ? <button class="btn sm icon" title="Clear" onClick={() => (targetQuery.value = '')}><I.close /></button>
            : <button class={`btn sm icon${filtersOn ? ' on' : ''}`} title="Filter by type" aria-expanded={filtersOn} onClick={() => { if (filtersOn) { setShowFilters(false); targetFilter.value = 'all'; } else setShowFilters(true); }}><I.layers /></button>}
        </div>
        {filtersOn && <div class="filters rise">
          {FILTERS.map(([k, l]) => <button class={`chip${f === k ? ' on' : ''}`} onClick={() => { targetFilter.value = k; setLimit(12); }}>{l}</button>)}
        </div>}
        <div class="tlist">
          {items.slice(0, limit).map((r, i) => <Row r={r} i={i} key={r.t.key} siteTz={s} />)}
          {items.length > limit && <button class="more-toggle center" onClick={() => setLimit((x) => x + 24)}>Show more <span class="muted">({items.length - limit})</span></button>}
          {!items.length && <div class="empty">{q ? 'Nothing matches that search.' : 'Nothing worth observing right now. Try a later time, or another night with fewer clouds.'}</div>}
        </div>
      </>}
    </aside>
  );
}

function Row({ r, i, siteTz }: { r: Ranked; i: number; siteTz: any }) {
  const sel = selected.value === r.t.key;
  const g = r.v.grade;
  const typeName = r.t.kind === 'planet' ? 'Planet' : r.t.kind === 'moon' ? `${r.t.sub}` : r.t.kind === 'star' ? 'Star' : DSO_TYPE_NAMES[r.t.type] || 'Object';
  const later = g < 2 && r.best && r.best.v.grade >= 2;
  const where = r.alt > 0 ? `${r.alt.toFixed(0)}° ${azName(r.az)}` : '';
  return (
    <button class={`trow${sel ? ' sel' : ''}`} style={{ animationDelay: `${Math.min(i, 12) * 18}ms` }}
      onMouseEnter={() => (hovered.value = r.t.key)} onMouseLeave={() => (hovered.value = null)}
      onClick={() => { selected.value = r.t.key; if (r.alt > -5) skyAim.value = { ra: r.t.ra, dec: r.t.dec, fov: aimFov(r), n: Date.now() }; }}>
      <TypeGlyph type={r.t.kind === 'dso' ? r.t.type : r.t.kind} grade={later ? r.best!.v.grade : g} />
      <div class="tmain">
        <div class="tname"><span class="serif">{r.t.name}</span>{r.t.messier && r.t.name !== `M${r.t.messier}` && <span class="tag">M{r.t.messier}</span>}</div>
        <div class="tsub">{typeName}{r.t.mag != null && r.t.kind !== 'moon' ? ` · ${r.t.mag.toFixed(1)} mag` : ''}{where ? ` · ${where}` : ''}</div>
      </div>
      {later
        ? <div class={`grade g${r.best!.v.grade} later`}><span class="gl">{r.best!.v.label}</span><span class="gt2 num">at {fTime(r.best!.time, siteTz)}</span></div>
        : <div class={`grade g${g}`}><span class="gl">{r.v.label}</span>{r.alt > 0 && r.best && r.best.v.score > r.v.score + 8 ? <span class="gt2 num">best {fTime(r.best.time, siteTz)}</span> : null}</div>}
    </button>
  );
}

export function aimFov(r: Ranked) {
  if (r.t.kind === 'planet') return 2;
  if (r.t.kind === 'moon') return 4;
  if (r.t.kind === 'star') return 20;
  const a = (r.t.a || 5) / 60;
  return Math.max(1, Math.min(40, a * 4));
}

export function TypeGlyph({ type, grade }: { type: string; grade: number }) {
  const c = `var(--q${grade})`;
  let inner;
  switch (type) {
    case 'planet': inner = <><circle cx="12" cy="12" r="5" fill={c} opacity=".9" /><ellipse cx="12" cy="12" rx="9" ry="3" fill="none" stroke={c} stroke-width="1.1" transform="rotate(-20 12 12)" /></>; break;
    case 'moon': inner = <path d="M16 18.5A7.5 7.5 0 0 1 9 5.2a7.5 7.5 0 1 0 7 13.3z" fill={c} />; break;
    case 'star': case 'double': inner = <path d="M12 4l1.6 6.4L20 12l-6.4 1.6L12 20l-1.6-6.4L4 12l6.4-1.6z" fill={c} />; break;
    case 'galaxy': case 'galaxy-group': inner = <><ellipse cx="12" cy="12" rx="9" ry="4" fill="none" stroke={c} stroke-width="1.2" transform="rotate(-25 12 12)" /><circle cx="12" cy="12" r="1.8" fill={c} /></>; break;
    case 'globular': inner = <><circle cx="12" cy="12" r="7" fill="none" stroke={c} stroke-width="1.2" /><circle cx="12" cy="12" r="3" fill={c} opacity=".8" /></>; break;
    case 'open': case 'asterism': inner = <>{[[8, 9], [14, 7], [16, 13], [10, 15], [12, 11], [7, 13]].map(([x, y]) => <circle cx={x} cy={y} r="1.4" fill={c} />)}</>; break;
    case 'planetary': inner = <><circle cx="12" cy="12" r="5" fill="none" stroke={c} stroke-width="1.4" /><circle cx="12" cy="12" r="1.2" fill={c} /></>; break;
    default: inner = <path d="M5 14c2-6 6-8 9-7s5 4 4 7-5 5-8 4-6-1-5-4z" fill={c} opacity=".75" />;
  }
  return <svg class="tglyph" viewBox="0 0 24 24" width="30" height="30" aria-hidden="true">{inner}</svg>;
}

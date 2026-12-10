import { useMemo, useState } from 'preact/hooks';
import { cosmosInfo, cosmosLabels, cosmosOrbits, getCosmos } from './state';
import { BODIES } from './bodies';
import { CLUSTERS, GALAXIES, NEBULAE, VIEWS } from './targets';
import { chatOpen, cosmosAim, goLive, live, lowFx, selected, setTime, simTime, skyAim, timeRate, view } from '../state';
import { starNames, dsoList } from '../astro/session';
import { norm } from '../data/catalog';
import { I } from '../ui/icons';
import { glassTrack } from '../ui/TopBar';
import { askAstro } from '../agent/client';
import { AU_KM, LY_KM } from './Cosmos';
import { vec2radec } from '../astro/math';

export function fDist(km: number) {
  if (km < 1) return `${Math.round(km * 1000)} m`;
  if (km < 2e6) return `${Math.round(km).toLocaleString('en-US')} km`;
  if (km < 0.06 * LY_KM) { const au = km / AU_KM; return `${au < 10 ? au.toFixed(2) : au < 1000 ? au.toFixed(1) : Math.round(au).toLocaleString('en-US')} AU`; }
  const ly = km / LY_KM;
  if (ly < 10) return `${ly.toFixed(2)} light-years`;
  if (ly < 1e6) return `${Math.round(ly).toLocaleString('en-US')} light-years`;
  return `${(ly / 1e6).toFixed(ly < 1e7 ? 2 : 1)} million light-years`;
}
function fLight(km: number) {
  const s = km / 299792.458;
  if (s < 60) return `${s.toFixed(s < 10 ? 2 : 1)} light-seconds`;
  if (s < 3600) return `${(s / 60).toFixed(1)} light-minutes`;
  if (s < 86400) return `${(s / 3600).toFixed(1)} light-hours`;
  if (s < 86400 * 365.25) return `${(s / 86400).toFixed(1)} light-days`;
  return null;
}

type Tab = 'tours' | 'solar' | 'stars' | 'deep';
const RATES: [number, string][] = [[-86400 * 7, '−1 wk/s'], [-86400, '−1 d/s'], [0, 'Pause'], [1, 'Real'], [3600, '1 h/s'], [86400, '1 d/s'], [86400 * 30, '1 mo/s']];

export function CosmosUI() {
  return (
    <>
      <CosmosNav />
      <FocusCard />
      <TimeDock />
    </>
  );
}

function fly(key: string) { cosmosAim.value = { target: key, n: Date.now() }; }

function CosmosNav() {
  const [tab, setTab] = useState<Tab>('tours');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(true);
  const focus = cosmosInfo.value?.key;
  const names = starNames.value;
  const brightStars = useMemo(() => names.filter((s) => s.n).slice(0, 60), [names]);
  const nearStars = useMemo(() => names.filter((s) => s.n && s.d && s.d < 6).sort((a, b) => a.d! - b.d!), [names]);
  const results = useMemo(() => {
    const n = norm(q);
    if (!n) return null;
    const out: { key: string; name: string; sub: string }[] = [];
    for (const b of BODIES) if (norm(b.name).includes(n)) out.push({ key: b.id, name: b.name, sub: b.kind === 'moon' ? `Moon of ${b.parent}` : b.kind });
    for (const t of [...VIEWS, ...NEBULAE, ...CLUSTERS, ...GALAXIES]) if (norm(t.name).includes(n) || t.aliases.some((a) => norm(a).includes(n))) out.push({ key: t.key, name: t.name, sub: t.sub });
    for (const s of names) { if (out.length > 40) break; if ((s.n && norm(s.n).includes(n)) || (s.b && norm(s.b).includes(n))) out.push({ key: `star:${s.i}`, name: s.n || s.b!, sub: [s.n ? s.b : null, s.sp].filter(Boolean).join(' · ') }); }
    return out.slice(0, 40);
  }, [q, names]);

  const Item = ({ k, name, sub, glyph }: { k: string; name: string; sub?: string; glyph?: string }) => (
    <button class={`cn-item${focus === k ? ' on' : ''}`} onClick={() => fly(k)}>
      <span class={`cn-glyph g-${glyph || 'dot'}`} />
      <span class="cn-name">{name}</span>
      {sub && <span class="cn-sub">{sub}</span>}
    </button>
  );

  return (
    <aside class={`panel left cosmos-nav glass hi${open ? '' : ' collapsed'}`} onPointerMove={glassTrack}>
      <button class="panel-head" onClick={() => setOpen(!open)}>
        <span class="caps">Explore</span>
        <span class="count">{fDist(cosmosInfo.value?.camFromSunKm ?? 0)} from the Sun</span>
        <span class="chev"><I.chevD /></span>
      </button>
      {open && <>
        <div class="search">
          <I.search />
          <input class="bare" placeholder="Fly to Saturn, Betelgeuse, M42, Andromeda…" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && results?.[0]) { fly(results[0].key); setQ(''); } }} />
          {q && <button class="btn sm icon" onClick={() => setQ('')}><I.close /></button>}
        </div>
        {results ? (
          <div class="cn-list">
            {results.length === 0 && <div class="empty muted">Nothing by that name yet.</div>}
            {results.map((r) => <Item k={r.key} name={r.name} sub={r.sub} />)}
          </div>
        ) : <>
          <div class="seg sm cn-tabs">
            {([['tours', 'Journeys'], ['solar', 'Solar System'], ['stars', 'Stars'], ['deep', 'Deep sky']] as [Tab, string][]).map(([k, l]) => (
              <button class={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>
            ))}
          </div>
          <div class="cn-list">
            {tab === 'tours' && <>
              <div class="cn-tour-grid">
                {VIEWS.map((v) => (
                  <button class={`cn-tour${focus === v.key ? ' on' : ''}`} onClick={() => fly(v.key)}>
                    {/* rendered from Astra's own Cosmos view */}
                    <i class="cn-tour-img" style={{ backgroundImage: `url(/tex/journeys/${v.key.slice(5)}.webp)` }} />
                    <span class="cn-tour-cap"><b>{v.name}</b><span>{v.sub}</span></span>
                  </button>
                ))}
              </div>
              <div class="caps cn-h">Start here</div>
              <Item k="Earth" name="Earth" sub="Home" glyph="planet" />
              <Item k="Saturn" name="Saturn" sub="Rings in real light and shadow" glyph="planet" />
              <Item k="M42" name="Orion Nebula" sub="1,344 light-years" glyph="nebula" />
              <Item k="star:9" name="Betelgeuse" sub="A red supergiant up close" glyph="star" />
              <Item k="M31" name="Andromeda Galaxy" sub="2.5 million light-years" glyph="galaxy" />
            </>}
            {tab === 'solar' && BODIES.filter((b) => b.kind !== 'moon').map((b) => (
              <>
                <Item k={b.id} name={b.name} sub={b.kind === 'dwarf' ? 'Dwarf planet' : b.kind === 'star' ? 'Star' : undefined} glyph={b.kind === 'star' ? 'sun' : 'planet'} />
                {BODIES.some((m) => m.parent === b.id) && b.id !== 'Sun' && (
                  <div class="cn-moons">
                    {BODIES.filter((m) => m.parent === b.id).map((m) => <button class={`chip sm${focus === m.id ? ' on' : ''}`} onClick={() => fly(m.id)}>{m.name}</button>)}
                  </div>
                )}
              </>
            ))}
            {tab === 'stars' && <>
              <div class="caps cn-h">Nearest</div>
              {nearStars.map((s) => <Item k={`star:${s.i}`} name={s.n!} sub={`${(s.d! * 3.26156).toFixed(2)} ly · ${s.sp || ''}`} glyph="star" />)}
              <div class="caps cn-h">Brightest in our sky</div>
              {brightStars.map((s) => <Item k={`star:${s.i}`} name={s.n!} sub={`${s.d ? Math.round(s.d * 3.26156).toLocaleString('en-US') + ' ly · ' : ''}${s.sp || ''}`} glyph="star" />)}
            </>}
            {tab === 'deep' && <>
              <div class="caps cn-h">Nebulae</div>
              {NEBULAE.map((t) => <Item k={t.key} name={t.name} sub={t.sub.split(' · ')[0]} glyph="nebula" />)}
              <div class="caps cn-h">Globular clusters</div>
              {CLUSTERS.map((t) => <Item k={t.key} name={t.name} sub={t.sub.split(' · ')[1]} glyph="cluster" />)}
              <div class="caps cn-h">Galaxies</div>
              {GALAXIES.map((t) => <Item k={t.key} name={t.name} sub={t.sub.split(' · ')[0]} glyph="galaxy" />)}
            </>}
          </div>
        </>}
      </>}
    </aside>
  );
}

/** map a 3D focus to the matching object in the planetarium */
function skyKeyFor(key: string): { key?: string; ra?: number; dec?: number } | null {
  if (key === 'Sun') return { key: 'sun' };
  if (['Mercury', 'Venus', 'Moon', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'].includes(key)) return { key: `planet:${key}` };
  if (key.startsWith('star:')) return { key };
  const t = [...NEBULAE, ...CLUSTERS, ...GALAXIES].find((x) => x.key === key);
  if (!t) return null;
  const m = t.aliases.map((a) => a.match(/^M(\d+)$/)).find(Boolean);
  const d = dsoList.value.find((x) => (m && x.m === +m[1]) || t.aliases.some((a) => norm(a) === norm(x.id)));
  return d ? { key: `dso:${d.id}`, ra: d.ra, dec: d.de } : { ra: t.ra, dec: t.dec };
}

function FocusCard() {
  const i = cosmosInfo.value;
  const [more, setMore] = useState(false);
  if (!i) return null;
  const light = i.kind === 'body' ? fLight(i.fromEarthKm) : null;
  const sky = skyKeyFor(i.key);
  const isBody = i.kind === 'body';
  const facts = i.facts ? Object.entries(i.facts) : [];
  return (
    <section class="cosmos-card glass hi rise" key={i.key} onPointerMove={glassTrack}>
      <div class="caps">{i.sub}</div>
      <h2 class="gt cc-title">{i.name}</h2>
      <p class="cc-blurb">{i.blurb}</p>
      <div class="cc-dist">
        {isBody && i.key !== 'Earth' && <span><b>{fDist(i.fromEarthKm)}</b> from Earth{light ? ` · ${light}` : ''}</span>}
        {!isBody && i.kind !== 'view' && <span><b>{fDist(i.fromSunKm)}</b> from the Sun</span>}
        <span class="muted">{i.flying ? 'Flying…' : isBody ? `${fDist(i.altitudeKm)} above the surface` : `Viewing from ${fDist(i.altitudeKm)}`}</span>
      </div>
      {facts.length > 0 && (
        <div class={`cc-facts${more ? ' open' : ''}`}>
          {(more ? facts : facts.slice(0, 4)).map(([k, v]) => <div><span class="caps">{k}</span><b>{v}</b></div>)}
        </div>
      )}
      <div class="cc-actions">
        {facts.length > 4 && <button class="btn sm" onClick={() => setMore(!more)}>{more ? 'Less' : 'More facts'}</button>}
        {sky && <button class="btn sm" onClick={() => {
          view.value = 'sky';
          if (sky.key) selected.value = sky.key;
          if (sky.ra != null) skyAim.value = { ra: sky.ra, dec: sky.dec, fov: 30, n: Date.now() };
          else if (sky.key?.startsWith('star:')) { const c = getCosmos(); if (c) { const p = c.starWorldKm(+sky.key.slice(5)); const { ra, dec } = vec2radec(eqFromWorld(p)); skyAim.value = { ra, dec, fov: 40, n: Date.now() }; } }
          else if (sky.key) skyAim.value = { key: sky.key, n: Date.now() };
        }}><I.eye /> In my sky tonight</button>}
        <button class="btn sm solid" onClick={() => { chatOpen.value = true; askAstro(`Tell me something remarkable about ${i.name}.`); }}><I.sparkle /> Ask Astro</button>
      </div>
    </section>
  );
}
/** world (ecliptic, three axes) → J2000 equatorial */
function eqFromWorld(w: [number, number, number]): [number, number, number] {
  const ex = w[0], ey = -w[2], ez = w[1];
  const e = 23.4392911 * Math.PI / 180, c = Math.cos(e), s = Math.sin(e);
  return [ex, c * ey - s * ez, s * ey + c * ez];
}

function TimeDock() {
  const t = simTime.value;
  const rate = live.value ? 1 : timeRate.value;
  const d = t.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
  return (
    <div class="time-dock glass pill hi" onPointerMove={glassTrack}>
      <div class="td-date"><span class="mono">{d}</span><span class="caps">UTC</span></div>
      <div class="seg sm">
        {RATES.map(([r, l]) => (
          <button class={(r === 1 ? live.value : !live.value && rate === r) ? 'on' : ''} onClick={() => {
            if (r === 1) { goLive(); return; }
            if (live.value) setTime(new Date(simTime.value));
            live.value = false; timeRate.value = r;
          }}>{r === 0 ? <I.pause /> : l}</button>
        ))}
      </div>
      {!live.value && <button class="btn sm" onClick={goLive}><I.live /> Now</button>}
      <span class="td-sep" />
      <button class={`chip${cosmosOrbits.value ? ' on' : ''}`} onClick={() => (cosmosOrbits.value = !cosmosOrbits.value)}><i />Orbits</button>
      <button class={`chip${cosmosLabels.value ? ' on' : ''}`} onClick={() => (cosmosLabels.value = !cosmosLabels.value)}><i />Labels</button>
      <button class={`chip${lowFx.value ? ' on' : ''}`} title="Turn off glass blur for slower GPUs" onClick={() => (lowFx.value = !lowFx.value)}><i />Lite</button>
    </div>
  );
}

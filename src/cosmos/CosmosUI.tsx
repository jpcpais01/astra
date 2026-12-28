import { computed } from '@preact/signals';
import { useMemo, useState } from 'preact/hooks';
import { askAstro } from '../agent/client';
import { catalog, session, showInSky } from '../app/model';
import { fold, type StarName } from '../core/catalog';
import { BODIES } from './bodies';
import { AU_KM, LY_KM } from './Cosmos';
import { I } from './icons';
import { chatOpen, cosmosAim, cosmosInfo, cosmosLabels, cosmosOrbits, glassTrack, goLive, live, lowFx, simTime, timeRate } from './state';
import { CLUSTERS, GALAXIES, NEBULAE, VIEWS } from './targets';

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
// left out where there is no room
const FAR = new Set([-86400 * 7, -86400, 86400 * 30]);

export function CosmosUI() {
  return (
    <>
      <CosmosNav />
      <FocusCard />
      <TimeDock />
    </>
  );
}

const NONE: StarName[] = [];
function fly(key: string) { cosmosAim.value = { target: key, n: Date.now() }; }

const focused = computed(() => cosmosInfo.value?.key);
const Item = ({ k, name, sub, glyph }: { k: string; name: string; sub?: string; glyph?: string }) => (
  <button class={`cn-item${focused.value === k ? ' on' : ''}`} onClick={() => fly(k)}>
    <span class={`cn-glyph g-${glyph || 'dot'}`} />
    <span class="cn-name">{name}</span>
    {sub && <span class="cn-sub">{sub}</span>}
  </button>
);

function CosmosNav() {
  const [tab, setTab] = useState<Tab>('tours');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(() => matchMedia('(min-width: 821px)').matches);
  const focus = focused.value;
  const names = catalog.value?.starNames ?? NONE;
  const brightStars = useMemo(() => names.filter((s) => s.n).slice(0, 60), [names]);
  const nearStars = useMemo(() => names.filter((s) => s.n && s.d && s.d < 6).sort((a, b) => a.d! - b.d!), [names]);
  const results = useMemo(() => {
    const n = fold(q);
    if (!n) return null;
    const out: { key: string; name: string; sub: string }[] = [];
    for (const b of BODIES) if (fold(b.name).includes(n)) out.push({ key: b.id, name: b.name, sub: b.kind === 'moon' ? `Moon of ${b.parent}` : b.kind });
    for (const t of [...VIEWS, ...NEBULAE, ...CLUSTERS, ...GALAXIES]) if (fold(t.name).includes(n) || t.aliases.some((a) => fold(a).includes(n))) out.push({ key: t.key, name: t.name, sub: t.sub });
    for (const s of names) { if (out.length > 40) break; if ((s.n && fold(s.n).includes(n)) || (s.b && fold(s.b).includes(n))) out.push({ key: `star:${s.i}`, name: s.n || s.b!, sub: [s.n ? s.b : null, s.sp].filter(Boolean).join(' · ') }); }
    return out.slice(0, 40);
  }, [q, names]);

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

/** the same object in the sky view, where it has one */
function skyKeyFor(key: string): string | null {
  if (['Mercury', 'Venus', 'Moon', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune'].includes(key)) return `planet:${key}`;
  if (key.startsWith('star:')) return key;
  const t = [...NEBULAE, ...CLUSTERS, ...GALAXIES].find((x) => x.key === key); if (!t) return null;
  const m = t.aliases.map((a) => a.match(/^M(\d+)$/)).find(Boolean);
  return catalog.value?.dsos.find((x) => (m && x.messier === +m[1]) || t.aliases.some((a) => `dso:${a}`.toLowerCase() === x.key.toLowerCase()))?.key ?? null;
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
        {sky && session.value && <button class="btn sm" onClick={() => showInSky(sky)}><I.eye /> In my sky tonight</button>}
        <button class="btn sm solid" onClick={() => { chatOpen.value = true; askAstro(`Tell me something remarkable about ${i.name}.`); }}><I.sparkle /> Ask Astro</button>
      </div>
    </section>
  );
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
          <button class={(FAR.has(r) ? 'far ' : '') + ((r === 1 ? live.value : !live.value && rate === r) ? 'on' : '')} onClick={() => {
            if (r === 1) { goLive(); return; }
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

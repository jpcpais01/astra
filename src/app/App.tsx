import { lazy, Suspense } from 'preact/compat';
import { useRef } from 'preact/hooks';
import { AboutSheet } from './AboutSheet';
import { GearScreen } from './GearScreen';
import { Glyph, type Icon } from './icons';
import * as m from './model';
import { SolidButton, T } from './parts';
import { PlaceScreen } from './PlaceScreen';
import { SkyScreen } from './SkyScreen';
import { TargetScreen } from './TargetScreen';
import { TargetsScreen } from './TargetsScreen';
import { TonightScreen } from './TonightScreen';

const Cosmos = lazy(() => import('../cosmos/CosmosPage'));
const TABS: [m.Tab, Icon, string][] = [['tonight', 'tonight', 'Tonight'], ['sky', 'compass', 'Sky'], ['targets', 'list', 'Targets'], ['gear', 'scope', 'Gear']];

export function App() {
  const tab = m.tab.value, used = useRef(false), key = m.opened.value;
  if (tab === 'cosmos') return <><Suspense fallback={<div class="astra" />}><Cosmos /></Suspense>{m.about.value && <div class="astra above"><AboutSheet /></div>}</>;
  if (tab === 'sky') used.current = true;
  if (!m.site.value) return <div class="astra"><PlaceScreen /></div>;
  return (
    <div class={`astra${key ? ' paged' : ''}`}>
      <nav class="s-nav" aria-label="Astra">{TABS.map(([t, i, name]) => <button key={t} class="t-label" aria-current={t === tab ? 'page' : undefined} onClick={() => { m.opened.value = null; m.tab.value = t; }}><Glyph i={i} size={23} />{name}</button>)}</nav>
      <main class="s-stage">
        {used.current && <SkyScreen active={tab === 'sky' && !m.picking.value} />}
        {tab !== 'sky' && <div class="s-screen" key={tab}>{tab === 'tonight' ? <TonightScreen /> : tab === 'targets' ? <TargetsScreen /> : <GearScreen />}</div>}
        {m.broken.value && !m.catalog.value && <div class="s-broken"><T s="small" c="ink2">Astra's star catalogue didn't arrive.</T><SolidButton i="refresh" quiet onClick={m.load}>Try again</SolidButton></div>}
      </main>
      {key && <aside class="s-page" key={key}><TargetScreen id={key} /></aside>}
      {m.picking.value && <PlaceScreen />}
      {m.about.value && <AboutSheet />}
    </div>
  );
}

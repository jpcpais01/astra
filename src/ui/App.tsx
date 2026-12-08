import { useEffect, useState } from 'preact/hooks';
import { lazy, Suspense } from 'preact/compat';
import { view, chatOpen, sitePicker, gearOpen, creditsOpen, selected } from '../state';
import { SkyStage } from '../sky/SkyStage';
import { TopBar } from './TopBar';
import { ConditionsPanel } from './ConditionsPanel';
import { TargetsPanel } from './TargetsPanel';
import { Timeline } from './Timeline';
import { LayerBar } from './LayerBar';
import { TargetCard } from './TargetCard';
import { SitePicker } from './SitePicker';
import { GearPanel } from './GearPanel';
import { AstroChat, AstroOrb } from '../agent/AstroChat';
import { Credits } from './Credits';

const CosmosStage = lazy(() => import('../cosmos/CosmosStage').then((m) => ({ default: m.CosmosStage })));
const CosmosUI = lazy(() => import('../cosmos/CosmosUI').then((m) => ({ default: m.CosmosUI })));

export function App() {
  const v = view.value;
  const [cosmosMounted, setCosmosMounted] = useState(v === 'cosmos');
  useEffect(() => { if (v === 'cosmos') setCosmosMounted(true); }, [v]);
  useEffect(() => {
    const u = new URL(location.href);
    if (v === 'cosmos') u.searchParams.set('view', 'cosmos'); else u.searchParams.delete('view');
    history.replaceState(null, '', u);
  }, [v]);
  return (
    <div class={`app view-${v}${chatOpen.value ? ' chat-open' : ''}`}>
      <div class="stage" style={{ visibility: v === 'sky' ? 'visible' : 'hidden' }}><SkyStage /></div>
      {cosmosMounted && (
        <Suspense fallback={<div class="stage loading-cosmos"><span class="caps">Loading the cosmos…</span></div>}>
          <div class="stage" style={{ visibility: v === 'cosmos' ? 'visible' : 'hidden' }}><CosmosStage /></div>
        </Suspense>
      )}
      <TopBar />
      {v === 'sky' && (
        <>
          <ConditionsPanel />
          <TargetsPanel />
          {selected.value && <TargetCard key={selected.value} />}
          <LayerBar />
          <Timeline />
        </>
      )}
      {v === 'cosmos' && cosmosMounted && <Suspense fallback={null}><CosmosUI /></Suspense>}
      <AstroOrb />
      {chatOpen.value && <AstroChat />}
      {sitePicker.value && <SitePicker />}
      {gearOpen.value && <GearPanel />}
      {creditsOpen.value && <Credits />}
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
        <filter id="redlight"><feColorMatrix type="matrix" values="0.6 0.3 0.1 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" /></filter>
      </svg>
    </div>
  );
}

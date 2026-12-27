// The 3D atlas and the Astro chat, on a page of their own. Loaded only when it is opened.
import { useEffect } from 'preact/hooks';
import { AstroChat, AstroOrb } from '../agent/AstroChat';
import { about, nightVision, tab } from '../app/model';
import { red } from '../app/theme';
import { CosmosStage } from './CosmosStage';
import { CosmosUI } from './CosmosUI';
import { I } from './icons';
import { chatOpen, glassTrack, lowFx, runClock } from './state';
import './cosmos.css';

export default function CosmosPage() {
  useEffect(runClock, []);
  return (
    <div class={`cosmos-page${chatOpen.value ? ' chat-open' : ''}${lowFx.value ? ' lowfx' : ''}${red.value ? ' redlight' : ''}`}>
      <CosmosStage />
      <header class="cosmos-bar">
        <button class="cosmos-home glass pill hi" onPointerMove={glassTrack} aria-label="Back to Astra" onClick={() => { tab.value = 'tonight'; }}><I.chevL /><span class="gt">Astra</span></button>
        <span class="grow" />
        <button class={`btn icon${red.value ? ' on' : ''}`} title="Night vision" aria-label="Night vision" aria-pressed={red.value} onClick={() => nightVision(!red.value)}><I.red /></button>
        <button class="btn icon" title="About Astra" aria-label="About Astra" onClick={() => { about.value = true; }}><I.info /></button>
        <AstroOrb />
      </header>
      <CosmosUI />
      {chatOpen.value && <AstroChat />}
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true"><filter id="redlight"><feColorMatrix type="matrix" values="0.6 0.3 0.1 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" /></filter></svg>
    </div>
  );
}

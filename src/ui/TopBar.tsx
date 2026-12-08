import { I } from './icons';
import { view, site, simTime, live, sitePicker, gearOpen, gear, redLight, creditsOpen, goLive } from '../state';
import { conditionsSummary } from '../astro/session';
import { fTime, fDate } from './fmt';
import { gearSummary } from '../astro/gear';
import { AstroOrb } from '../agent/AstroChat';

export function TopBar() {
  const s = site.value;
  const c = conditionsSummary.value;
  const g = gear.value;
  return (
    <header class="topbar">
      <div class="brand glass pill hi" onPointerMove={glassTrack}>
        <Logo />
        <span class="gt wordmark">Astra</span>
      </div>
      <nav class="glass pill modes hi" onPointerMove={glassTrack}>
        <div class="seg">
          <button class={view.value === 'sky' ? 'on' : ''} onClick={() => (view.value = 'sky')}><I.stars /> Sky tonight</button>
          <button class={view.value === 'cosmos' ? 'on' : ''} onClick={() => (view.value = 'cosmos')}><I.orbit /> Cosmos</button>
        </div>
        {view.value === 'sky' && <>
          <span class="vsep" />
          <button class="btn ctx" onClick={() => (sitePicker.value = true)} title="Observing site">
            <I.pin /><span class="ctx-main">{s.name}</span><span class={`bortle b${c.bortle}`}>Bortle {c.bortle}</span>
          </button>
          <button class="btn ctx" onClick={() => document.getElementById('timeline-date')?.focus()} title="Date and time at the site">
            <I.clock /><span class="ctx-main num">{fDate(simTime.value, s)} · {fTime(simTime.value, s)}</span>
            {live.value ? <span class="live-dot">Live</span> : <span class="chip-mini" onClick={(e) => { e.stopPropagation(); goLive(); }}>Now</span>}
          </button>
          <button class="btn ctx" onClick={() => (gearOpen.value = true)} title="Your gear">
            {g.mode === 'imaging' ? <I.camera /> : <I.scope />}<span class="ctx-main">{gearSummary(g)}</span>
          </button>
        </>}
      </nav>
      <AstroOrb />
      <div class="glass pill tools hi" onPointerMove={glassTrack}>
        <button class={`btn icon${redLight.value ? ' on' : ''}`} title="Night vision (red light)" onClick={() => (redLight.value = !redLight.value)}><I.red /></button>
        <button class="btn icon" title="Data sources and credits" onClick={() => (creditsOpen.value = true)}><I.info /></button>
      </div>
    </header>
  );
}

export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg class="logo" viewBox="0 0 32 32" width={size} height={size} aria-hidden="true">
      <defs>
        <linearGradient id="lg1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff" /><stop offset=".55" stop-color="#b7b2ff" /><stop offset="1" stop-color="#ffb0c4" /></linearGradient>
      </defs>
      <path d="M16 2.5l2.6 9.4 9.4 2.6-9.4 2.6L16 26.5l-2.6-9.4L4 14.5l9.4-2.6z" fill="url(#lg1)" />
      <circle cx="16" cy="14.5" r="11.5" fill="none" stroke="rgba(255,255,255,.35)" stroke-width=".8" stroke-dasharray="1.5 3" />
      <circle cx="25.5" cy="25" r="1.6" fill="#8ee6f0" />
    </svg>
  );
}

/** liquid highlight follows the pointer across glass */
export function glassTrack(e: PointerEvent) {
  const el = e.currentTarget as HTMLElement;
  const r = el.getBoundingClientRect();
  el.style.setProperty('--mx', `${e.clientX - r.left}px`);
  el.style.setProperty('--my', `${e.clientY - r.top}px`);
}

import { useMemo, useState } from 'preact/hooks';
import { ranked, snapshot, stableNight, findTarget, evaluateTarget, starNames } from '../astro/session';
import { selected, site, skyAim, gear, view, cosmosAim, chatOpen, simTime, setTime } from '../state';
import { fixedEvents, lstDeg } from '../astro/ephem';
import { fTime } from './fmt';
import { I } from './icons';
import { glassTrack } from './TopBar';
import { DSO_TYPE_NAMES } from '../data/catalog';
import { D2R, azName, fmtAngle, fmtRA, fmtSize, clamp } from '../astro/math';
import { magnifications, sensorFov } from '../astro/gear';
import { aimFov } from './TargetsPanel';
import { askAstro } from '../agent/client';
import { COSMOS_TARGETS } from '../cosmos/targets';

export function TargetCard() {
  const key = selected.value!;
  const t = useMemo(() => findTarget(key), [key, ranked.value.length]);
  const snap = snapshot.value;
  const s = site.value;
  const [tab, setTab] = useState<'view' | 'data'>('view');
  if (!t) return null;
  const r = ranked.value.find((x) => x.t.key === key) || evaluateTarget(t, snap);
  const n = stableNight.value;
  const ev = fixedEvents(t.ra, t.dec, simTime.value, s);
  const g = gear.value;
  const typeName = t.kind === 'planet' ? 'Planet' : t.kind === 'moon' ? 'Natural satellite' : t.kind === 'star' ? 'Star' : DSO_TYPE_NAMES[t.type] || 'Object';
  const starInfo = t.kind === 'star' ? starNames.value.find((x) => `star:${x.i}` === key) : null;
  const cosmosKey = cosmosKeyFor(t.key, t.name, t.messier);
  return (
    <section class="tcard glass hi rise" onPointerMove={glassTrack}>
      <header class="tc-head">
        <button class="btn sm tc-back" onClick={() => (selected.value = null)} title="Back to all targets"><I.chevL /> Targets</button>
        <div class="seg small tc-tabs">
          <button class={tab === 'view' ? 'on' : ''} onClick={() => setTab('view')}>Your view</button>
          <button class={tab === 'data' ? 'on' : ''} onClick={() => setTab('data')}>Details</button>
        </div>
      </header>
      <h2 class="gt tc-title">{t.name}</h2>
      <div class="dim tc-sub">{[typeName, t.sub, t.con].filter(Boolean).join(' · ')}</div>
      <div class="verdict">
        <ScoreRing score={r.v.score} grade={r.v.grade} size={42} />
        <div class="vtext">
          <div class={`vlabel g${r.v.grade}`}>{r.v.label}{g.mode === 'imaging' && g.camera ? ' to image' : ' to see'}</div>
          <div class="vwhy">{r.v.why || (r.alt > 0 ? 'Nothing in the way' : '')}{r.v.best ? ` · use ${r.v.best}` : ''}</div>
          {r.best && r.best.alt > 0 && <button class="link" onClick={() => setTime(new Date(r.best!.time))}>Best tonight {fTime(r.best.time, s)} at {r.best.alt.toFixed(0)}° · {r.best.v.label}</button>}
        </div>
      </div>
      <div class="tc-main">
        {tab === 'view' ? <Preview t={t} margin={r.v.margin} alt={r.alt} /> : (
          <div class="tc-data">
            <Row k="RA / Dec (J2000)" v={`${fmtRA(t.ra)}  ${fmtAngle(t.dec)}`} mono />
            <Row k="Altitude / azimuth" v={`${r.alt.toFixed(1)}° · ${r.az.toFixed(1)}° ${azName(r.az)}`} mono />
            {t.kind !== 'planet' && t.kind !== 'moon' && <Row k="Rise · transit · set" v={ev.circumpolar ? `Circumpolar · transit ${fTime(ev.transit, s)} at ${ev.maxAlt.toFixed(0)}°` : ev.never ? 'Never rises here' : `${fTime(ev.rise, s)} · ${fTime(ev.transit, s)} (${ev.maxAlt.toFixed(0)}°) · ${fTime(ev.set, s)}`} />}
            {t.mag != null && <Row k="Magnitude" v={t.mag.toFixed(2)} mono />}
            {t.a && <Row k="Size" v={`${fmtSize(t.a)}${t.b ? ` × ${fmtSize(t.b)}` : ''}`} />}
            {t.sb && <Row k="Surface brightness" v={`${t.sb.toFixed(1)} mag/″² (B)`} />}
            {t.diam && <Row k="Apparent diameter" v={`${t.diam.toFixed(1)}″`} />}
            {starInfo && starInfo.d && <Row k="Distance" v={`${(starInfo.d * 3.2616).toFixed(starInfo.d < 10 ? 2 : 0)} light-years`} />}
            {starInfo && starInfo.sp && <Row k="Spectral type" v={starInfo.sp} />}
            {starInfo && starInfo.L && <Row k="Luminosity" v={`${starInfo.L.toLocaleString(undefined, { maximumFractionDigits: 1 })} × Sun`} />}
            {Object.entries(r.v.detail).map(([k, v]) => <Row k={k} v={v} />)}
            <AltChart t={t} nStart={n.start.getTime()} />
          </div>
        )}
      </div>
      <div class="tc-actions">
        <button class="btn" onClick={() => (skyAim.value = { ra: t.ra, dec: t.dec, fov: aimFov(r), n: Date.now() })}><I.target /> Center</button>
        {cosmosKey && <button class="btn" onClick={() => { view.value = 'cosmos'; cosmosAim.value = { target: cosmosKey, n: Date.now() }; }}><I.orbit /> Fly in 3D</button>}
        <button class="btn solid" onClick={() => { chatOpen.value = true; askAstro(`Tell me about ${t.name}${t.sub ? ` (${t.sub})` : ''} and how to observe it tonight with my gear.`); }}><I.sparkle /> Ask Astro</button>
      </div>
    </section>
  );
}

function cosmosKeyFor(key: string, name: string, messier?: number) {
  if (key.startsWith('planet:')) return key.slice(7);
  if (key.startsWith('star:')) return key;
  const k = messier ? `M${messier}` : name;
  return COSMOS_TARGETS.find((c) => c.aliases.includes(k) || c.name === name) ? k : null;
}

const Row = ({ k, v, mono }: { k: string; v: string; mono?: boolean }) => <div class="drow"><span>{k}</span><b class={mono ? 'mono' : ''}>{v}</b></div>;

export function ScoreRing({ score, grade, size = 58 }: { score: number; grade: number; size?: number }) {
  const r = 24, c = 2 * Math.PI * r;
  return (
    <svg class="ring" viewBox="0 0 60 60" width={size} height={size}>
      <circle cx="30" cy="30" r={r} fill="none" stroke="rgba(255,255,255,.08)" stroke-width="4" />
      <circle cx="30" cy="30" r={r} fill="none" stroke={`var(--q${grade})`} stroke-width="4" stroke-linecap="round" stroke-dasharray={`${(score / 100) * c} ${c}`} transform="rotate(-90 30 30)" style={{ filter: `drop-shadow(0 0 6px var(--q${grade}))` }} />
      <text x="30" y="35" text-anchor="middle" font-family="Instrument Serif, serif" font-size="19" fill="#fff">{score}</text>
    </svg>
  );
}

/** Simulated view through the eyepiece or on the sensor, from real DSS2 survey imagery (CDS hips2fits) */
function Preview({ t, margin, alt }: { t: ReturnType<typeof findTarget> & {}; margin: number; alt: number }) {
  const g = gear.value;
  const snap = snapshot.value;
  const imaging = g.mode === 'imaging' && g.camera;
  const mags = magnifications(g);
  const [mi, setMi] = useState(() => {
    const a = (t.a || 1) / 60;
    let best = 0; mags.forEach((m, i) => { if (m.tfov > a * 1.6) best = i; });
    return t.kind === 'planet' ? mags.length - 1 : best;
  });
  const mag = mags[Math.min(mi, mags.length - 1)];
  const sf = sensorFov(g);
  const fov = imaging && sf ? Math.max(sf.w, sf.h) : mag ? mag.tfov : 5;
  const aspect = imaging && sf ? sf.h / sf.w : 1;
  const solar = t.kind === 'planet' || t.kind === 'moon';
  const url = solar ? null : `https://alasky.cds.unistra.fr/hips-image-services/hips2fits?hips=${encodeURIComponent('CDS/P/DSS2/color')}&width=640&height=${Math.round(640 * aspect)}&fov=${fov.toFixed(4)}&projection=TAN&coordsys=icrs&ra=${t.ra.toFixed(5)}&dec=${t.dec.toFixed(5)}&format=jpg`;
  // how the sky + optics change the look: a visual observer sees in grey; faint things fade into the sky glow
  const lm = Math.log10(Math.max(margin, 1e-3));
  const vis = clamp(0.25 + lm * 0.55, 0.02, 1);
  const sky = clamp((21.8 - snap.zenith) / 4, 0, 1);
  const blur = solar ? clamp((snap.seeing * (mag?.mag || 100)) / 900, 0, 3) : imaging ? clamp(snap.seeing / 3, 0, 1.2) : 0.2;
  const filter = imaging ? `brightness(${0.55 + vis * 0.6}) contrast(${0.85 + vis * 0.4}) saturate(1.1) blur(${blur}px)` : `grayscale(${1 - Math.min(0.35, vis * 0.2)}) brightness(${0.25 + vis * 0.8}) contrast(${0.7 + vis * 0.6}) blur(${blur}px)`;
  const tex = t.kind === 'moon' ? '/tex/moon_lo.webp' : t.kind === 'planet' ? `/tex/${t.name.toLowerCase()}_lo.webp` : '';
  const diskPct = solar && t.diam ? clamp((t.diam / 3600 / fov) * 100, 2, 300) : 0;
  return (
    <div class="preview-wrap">
      <div class="preview-box">
      <div class={`preview ${imaging ? 'rect' : 'eyepiece'}`} style={{ aspectRatio: `${1 / aspect}`, '--ar': aspect } as any} title={solar ? 'Rendered from mission maps' : 'DSS2 survey imagery, simulated for your sky'}>
        {url && <img src={url} alt="" loading="lazy" style={{ filter }} onError={(e) => ((e.currentTarget as HTMLImageElement).style.display = 'none')} />}
        {solar && <div class="pdisk" style={{ width: `${diskPct}%`, backgroundImage: `url(${tex})`, filter: `blur(${blur}px)` }}><i style={{ background: phaseShade(t.kind === 'moon' ? snap.moon.phaseAngle : snap.planets.find((p) => p.id === t.name)?.phaseAngle || 0) }} /></div>}
        <div class="skyglow" style={{ opacity: imaging ? sky * 0.25 : sky * 0.5 }} />
        {alt < 0 && <div class="pnote">Below the horizon now</div>}
        {snap.ctx.cloud > 0.6 && alt > 0 && <div class="pnote">Clouded out at this hour</div>}
      </div>
      </div>
      <div class="pmeta">
        {imaging && sf ? <span>{g.camera!.name} · {fmtSize(sf.w * 60)} × {fmtSize(sf.h * 60)} · {sf.scale.toFixed(2)}″/px</span> :
          mags.length > 1 ? <div class="seg small">{mags.map((m, i) => <button class={i === mi ? 'on' : ''} onClick={() => setMi(i)}>{Math.round(m.mag)}×</button>)}</div> :
            <span>{mag?.label} · {fmtSize((mag?.tfov || 0) * 60)} field</span>}
        <span class="muted small">{solar ? 'Mission maps' : 'DSS2 imagery'}</span>
      </div>
    </div>
  );
}
function phaseShade(phaseAngle: number) {
  const k = (1 + Math.cos(phaseAngle * D2R)) / 2; // lit fraction
  const x = 50 + (1 - k) * 100;
  return `radial-gradient(circle at ${100 - x * 0.5}% 50%, transparent ${Math.max(0, 70 * k)}%, rgba(0,0,0,.92) ${Math.max(5, 70 * k + 12)}%)`;
}

function AltChart({ t, nStart }: { t: { ra: number; dec: number; kind: string }; nStart: number }) {
  const s = site.value;
  const n = stableNight.value;
  const W = 320, H = 70;
  const pts: string[] = [];
  const sinP = Math.sin(s.lat * D2R), cosP = Math.cos(s.lat * D2R), sd = Math.sin(t.dec * D2R), cd = Math.cos(t.dec * D2R);
  for (let i = 0; i <= 96; i++) {
    const tt = nStart + i * 15 * 60e3;
    const H0 = (lstDeg(new Date(tt), s) - t.ra) * D2R;
    const alt = Math.asin(sinP * sd + cosP * cd * Math.cos(H0)) / D2R;
    pts.push(`${(i / 96) * W},${H - (clamp(alt, -10, 90) + 10) / 100 * H}`);
  }
  const x = (d: Date | null) => (d ? ((d.getTime() - nStart) / 86400e3) * W : null);
  const ds = x(n.astroDusk ?? n.darkStart), de = x(n.astroDawn ?? n.darkEnd), ss = x(n.sunset), sr = x(n.sunrise);
  const now = ((simTime.value.getTime() - nStart) / 86400e3) * W;
  const y0 = H - 10 / 100 * H;
  return (
    <svg class="altchart" viewBox={`0 0 ${W} ${H + 14}`}>
      {ss != null && sr != null && <rect x={ss} y="0" width={sr - ss} height={H} fill="rgba(120,110,220,.08)" />}
      {ds != null && de != null && <rect x={ds} y="0" width={de - ds} height={H} fill="rgba(120,110,220,.14)" />}
      <line x1="0" x2={W} y1={y0} y2={y0} stroke="rgba(255,255,255,.18)" />
      <line x1="0" x2={W} y1={H - 40 / 100 * H} y2={H - 40 / 100 * H} stroke="rgba(255,255,255,.06)" stroke-dasharray="2 4" />
      <polyline points={pts.join(' ')} fill="none" stroke="url(#ag)" stroke-width="1.6" />
      <defs><linearGradient id="ag" x1="0" x2="1"><stop offset="0" stop-color="#ffb0c4" /><stop offset=".5" stop-color="#e6e6ea" /><stop offset="1" stop-color="#8ee6f0" /></linearGradient></defs>
      {now >= 0 && now <= W && <line x1={now} x2={now} y1="0" y2={H} stroke="#fff" stroke-width="1" opacity=".7" />}
      {[0, 6, 12, 18, 24].map((h) => <text x={(h / 24) * W} y={H + 11} font-size="8.5" fill="rgba(195,191,228,.6)" text-anchor={h === 0 ? 'start' : h === 24 ? 'end' : 'middle'} font-family="JetBrains Mono Variable, monospace">{fTime(nStart + h * 3600e3, s)}</text>)}
      <text x="2" y="9" font-size="8.5" fill="rgba(195,191,228,.6)" font-family="Outfit Variable, sans-serif">Altitude tonight</text>
    </svg>
  );
}

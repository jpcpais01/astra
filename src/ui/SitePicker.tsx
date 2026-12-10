import { useEffect, useRef, useState } from 'preact/hooks';
import * as THREE from 'three';
import { site, sitePicker, lpGrid } from '../state';
import { searchPlaces, type Place } from '../data/weather';
import { sqmAt, darkSites } from '../data/lightpollution';
import { bortle, BORTLE_NAMES } from '../astro/skyquality';
import { setSiteAt, nearestPlace } from '../controller';
import { I } from './icons';
import { fCoord } from './fmt';
import { glassTrack } from './TopBar';
import { D2R, clamp } from '../astro/math';

const PALETTE: [number, [number, number, number, number]][] = [
  [21.75, [0, 0, 0, 0]], [21.4, [60, 70, 170, 70]], [20.9, [110, 100, 230, 120]], [20.3, [170, 140, 255, 150]], [19.6, [255, 150, 200, 175]],
  [19.0, [255, 175, 140, 200]], [18.4, [255, 215, 150, 220]], [17.9, [255, 245, 220, 240]],
];
function lpTexture(g: { w: number; h: number; q: Uint8Array }) {
  const c = document.createElement('canvas'); c.width = g.w; c.height = g.h;
  const ctx = c.getContext('2d')!; const img = ctx.createImageData(g.w, g.h);
  for (let i = 0; i < g.w * g.h; i++) {
    const sqm = 22 - g.q[i] / 40;
    let col = PALETTE[PALETTE.length - 1][1];
    for (let k = 0; k < PALETTE.length - 1; k++) {
      const [a, ca] = PALETTE[k], [b, cb] = PALETTE[k + 1];
      if (sqm >= b) { const f = clamp((a - sqm) / (a - b), 0, 1); col = ca.map((v, j) => v + (cb[j] - v) * f) as any; break; }
    }
    img.data.set(col, i * 4);
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export function SitePicker() {
  const holder = useRef<HTMLDivElement>(null);
  const api = useRef<{ fly: (lat: number, lon: number, dist?: number) => void; pin: (lat: number, lon: number) => void } | null>(null);
  const cur = site.value;
  const [pick, setPick] = useState({ lat: cur.lat, lon: cur.lon, name: cur.name, country: cur.country, elev: cur.elev });
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Place[]>([]);
  const [showLP, setShowLP] = useState(true);
  const [busy, setBusy] = useState(false);
  const g = lpGrid.value;
  const sqm = g ? sqmAt(g, pick.lat, pick.lon, pick.elev || 0) : null;
  const dark = g ? darkSites(g, pick.lat, pick.lon, 160, 4) : [];
  const lpRef = useRef<THREE.Mesh | null>(null);

  useEffect(() => {
    const el = holder.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(32, 1, 0.01, 100);
    const loader = new THREE.TextureLoader();
    const night = loader.load('/tex/earth_night_4k.webp'); night.colorSpace = THREE.SRGBColorSpace; night.anisotropy = 8;
    const day = loader.load('/tex/earth_4k.webp'); day.colorSpace = THREE.SRGBColorSpace; day.anisotropy = 8;
    const globe = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 96), new THREE.ShaderMaterial({
      uniforms: { uNight: { value: night }, uDay: { value: day } },
      vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv = uv; vN = normalize(normalMatrix*normal); vec4 mv = modelViewMatrix*vec4(position,1.); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `uniform sampler2D uNight; uniform sampler2D uDay; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main(){ vec3 d = texture2D(uDay, vUv).rgb; vec3 n = texture2D(uNight, vUv).rgb;
          float l = dot(d, vec3(.3,.5,.2));
          vec3 base = mix(vec3(.025,.03,.07), vec3(.10,.10,.20), l) + d*0.06;
          vec3 col = base + n*vec3(1.05,.9,.72)*1.25;
          float rim = pow(1. - max(dot(vN, vV), 0.), 3.);
          col += vec3(.45,.42,1.)*rim*0.55;
          gl_FragColor = vec4(col, 1.); }`,
    }));
    scene.add(globe);
    const atm = new THREE.Mesh(new THREE.SphereGeometry(1.06, 64, 48), new THREE.ShaderMaterial({
      transparent: true, side: THREE.BackSide, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `varying vec3 vN; varying vec3 vV; void main(){ vN = normalize(normalMatrix*normal); vec4 mv = modelViewMatrix*vec4(position,1.); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `varying vec3 vN; varying vec3 vV; void main(){ float f = pow(max(0., 1.0 - abs(dot(vN, vV))*1.0), 2.); f = smoothstep(0.0, 1.0, f) * smoothstep(1.0, 0.55, f); gl_FragColor = vec4(vec3(.55,.5,1.)*f*0.9, f); }`,
    }));
    scene.add(atm);
    const lpMesh = new THREE.Mesh(new THREE.SphereGeometry(1.0015, 128, 96), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, opacity: 0.85 }));
    lpRef.current = lpMesh;
    scene.add(lpMesh);
    const pinG = new THREE.Group();
    const pin = new THREE.Mesh(new THREE.SphereGeometry(0.008, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    const halo = new THREE.Mesh(new THREE.RingGeometry(0.014, 0.018, 48), new THREE.MeshBasicMaterial({ color: 0xb7b2ff, transparent: true, opacity: 0.9, side: THREE.DoubleSide }));
    pinG.add(pin, halo); scene.add(pinG);

    const vecOf = (lat: number, lon: number, r = 1) => {
      // three's sphere UV: u=0 at -x... longitude 0 maps to +x rotated; use standard mapping consistent with SphereGeometry
      const phi = (90 - lat) * D2R, th = (lon + 180) * D2R;
      return new THREE.Vector3(-r * Math.sin(phi) * Math.cos(th), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(th));
    };
    const latLonOf = (v: THREE.Vector3) => {
      const n = v.clone().normalize();
      const lat = 90 - Math.acos(n.y) / D2R;
      let lon = Math.atan2(n.z, -n.x) / D2R - 180;
      lon = ((lon + 540) % 360) - 180;
      return { lat, lon };
    };
    let rot = { lat: cur.lat, lon: cur.lon, dist: 3.2 };
    let goal = { ...rot };
    const place = () => {
      const p = vecOf(rot.lat, rot.lon, rot.dist);
      cam.position.copy(p); cam.up.set(0, 1, 0); cam.lookAt(0, 0, 0);
    };
    const setPin = (lat: number, lon: number) => {
      const p = vecOf(lat, lon, 1.001);
      pinG.position.copy(p); pinG.lookAt(p.clone().multiplyScalar(2));
    };
    setPin(cur.lat, cur.lon);
    api.current = {
      fly: (lat, lon, dist) => { goal = { lat, lon, dist: dist ?? Math.min(rot.dist, 1.9) }; },
      pin: setPin,
    };
    goal = { lat: cur.lat, lon: cur.lon, dist: 2.1 };
    const resize = () => { const r = el.getBoundingClientRect(); renderer.setSize(r.width, r.height); cam.aspect = r.width / r.height; cam.updateProjectionMatrix(); };
    resize();
    const ro = new ResizeObserver(resize); ro.observe(el);
    let raf = 0, t = performance.now();
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const now = performance.now(); const k = 1 - Math.exp(-(now - t) / 1000 * 4); t = now;
      let dLon = ((goal.lon - rot.lon + 540) % 360) - 180;
      rot.lon += dLon * k; rot.lat += (goal.lat - rot.lat) * k; rot.dist += (goal.dist - rot.dist) * k;
      rot.lat = clamp(rot.lat, -85, 85);
      place();
      const s = 0.6 + (rot.dist - 1) * 0.9;
      pinG.scale.setScalar(s * (1 + 0.15 * Math.sin(now / 300)));
      renderer.render(scene, cam);
    };
    loop();
    // drag & click
    let drag: { x: number; y: number; lat: number; lon: number; moved: boolean } | null = null;
    const ray = new THREE.Raycaster();
    const onDown = (e: PointerEvent) => { drag = { x: e.clientX, y: e.clientY, lat: goal.lat, lon: goal.lon, moved: false }; renderer.domElement.setPointerCapture(e.pointerId); };
    const onMove = (e: PointerEvent) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
      const k = 0.25 * (rot.dist - 1);
      goal.lon = drag.lon - dx * k; goal.lat = clamp(drag.lat + dy * k, -85, 85);
      rot.lon = goal.lon; rot.lat = goal.lat;
    };
    const onUp = async (e: PointerEvent) => {
      if (drag && !drag.moved) {
        const r = renderer.domElement.getBoundingClientRect();
        ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), cam);
        const hit = ray.intersectObject(globe)[0];
        if (hit) {
          const ll = latLonOf(hit.point);
          setPin(ll.lat, ll.lon);
          setPick({ lat: ll.lat, lon: ll.lon, name: '…', country: undefined, elev: 0 });
          const p = await nearestPlace(ll.lat, ll.lon);
          setPick({ lat: ll.lat, lon: ll.lon, name: p ? (p.km < 8 ? p.name : `${Math.round(p.km)} km from ${p.name}`) : fCoord(ll.lat, ll.lon), country: p?.country, elev: 0 });
        }
      }
      drag = null;
    };
    const onWheel = (e: WheelEvent) => { e.preventDefault(); goal.dist = clamp(goal.dist * Math.exp(e.deltaY * 0.0012), 1.08, 4.5); };
    const c = renderer.domElement;
    c.addEventListener('pointerdown', onDown); c.addEventListener('pointermove', onMove); c.addEventListener('pointerup', onUp); c.addEventListener('wheel', onWheel, { passive: false });
    return () => { cancelAnimationFrame(raf); ro.disconnect(); renderer.dispose(); el.removeChild(c); };
  }, []);

  useEffect(() => {
    const m = lpRef.current; if (!m) return;
    const mat = m.material as THREE.MeshBasicMaterial;
    if (g && !mat.map) { mat.map = lpTexture(g); mat.needsUpdate = true; }
    m.visible = showLP;
  }, [g, showLP]);

  useEffect(() => {
    if (q.trim().length < 2) { setResults([]); return; }
    const id = setTimeout(() => searchPlaces(q).then(setResults).catch(() => setResults([])), 250);
    return () => clearTimeout(id);
  }, [q]);

  const choose = (lat: number, lon: number, name: string, country?: string, elev?: number) => {
    setPick({ lat, lon, name, country, elev: elev ?? 0 });
    api.current?.pin(lat, lon); api.current?.fly(lat, lon, 1.6);
    setResults([]); setQ('');
  };
  const confirm = async () => {
    setBusy(true);
    await setSiteAt(pick.lat, pick.lon, pick.name === '…' ? undefined : pick.name, { country: pick.country, elev: pick.elev });
    setBusy(false);
    sitePicker.value = false;
  };
  const locate = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(async (p) => {
      const n = await nearestPlace(p.coords.latitude, p.coords.longitude);
      choose(p.coords.latitude, p.coords.longitude, n && n.km < 8 ? n.name : 'My location', n?.country, p.coords.altitude ?? 0);
    });
  };
  const b = sqm != null ? bortle(sqm) : null;
  return (
    <div class="modal-back" onClick={(e) => e.target === e.currentTarget && (sitePicker.value = false)}>
      <div class="modal site-modal glass hi rise" onPointerMove={glassTrack}>
        <div class="globe" ref={holder}>
          <div class="globe-legend">
            <button class={`chip${showLP ? ' on' : ''}`} onClick={() => setShowLP(!showLP)}><i />Light pollution</button>
            <div class="lp-scale"><span>Dark</span><i /><span>City</span></div>
          </div>
        </div>
        <div class="site-side">
          <div class="modal-head">
            <div><div class="caps">Observing site</div><h2 class="gt">Where are you observing?</h2></div>
            <button class="btn icon" onClick={() => (sitePicker.value = false)}><I.close /></button>
          </div>
          <div class="search big">
            <I.search />
            <input class="bare" autoFocus placeholder="Search a town, observatory or park" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
            <button class="btn sm" onClick={locate}><I.locate /> Locate me</button>
          </div>
          {results.length > 0 && <div class="results">
            {results.map((r) => <button class="result" onClick={() => choose(r.latitude, r.longitude, r.name, r.country, r.elevation)}><b>{r.name}</b><span>{[r.admin1, r.country].filter(Boolean).join(', ')}</span></button>)}
          </div>}
          <div class="pick-card">
            <div class="caps">Selected point</div>
            <div class="pick-name serif">{pick.name}</div>
            <div class="mono small muted">{fCoord(pick.lat, pick.lon)}</div>
            {sqm != null && b != null && <div class="pick-sky">
              <div class="hero-num"><span class="gt">{sqm.toFixed(2)}</span><small>mag/″²</small></div>
              <div><b class={`bortle b${b}`}>Bortle {b}</b><div class="small dim">{BORTLE_NAMES[b]}</div></div>
            </div>}
            <button class="btn solid wide" disabled={busy} onClick={confirm}>{busy ? 'Setting…' : 'Observe from here'}</button>
          </div>
          {dark.length > 0 && <div class="dark-list">
            <div class="caps">Darker skies within 160 km</div>
            {dark.map((d) => (
              <button class="dark-item" onClick={async () => { const p = await nearestPlace(d.lat, d.lon); choose(d.lat, d.lon, p ? (p.km < 8 ? p.name : `${Math.round(p.km)} km from ${p.name}`) : fCoord(d.lat, d.lon), p?.country); }}>
                <span class={`bortle b${bortle(d.sqm)}`}>{bortle(d.sqm)}</span>
                <span class="mono">{d.sqm.toFixed(2)}</span>
                <span class="muted">{Math.round(d.km)} km {bearing(pick.lat, pick.lon, d.lat, d.lon)}</span>
              </button>
            ))}
          </div>}
          <p class="muted small fine">Sky brightness is modelled from NASA Black Marble night lights with a light-propagation kernel, calibrated to the World Atlas of Artificial Night Sky Brightness. Treat it as ±0.4 mag; local shielding and elevation matter.</p>
        </div>
      </div>
    </div>
  );
}

function bearing(a1: number, o1: number, a2: number, o2: number) {
  const y = Math.sin((o2 - o1) * D2R) * Math.cos(a2 * D2R);
  const x = Math.cos(a1 * D2R) * Math.sin(a2 * D2R) - Math.sin(a1 * D2R) * Math.cos(a2 * D2R) * Math.cos((o2 - o1) * D2R);
  const b = ((Math.atan2(y, x) / D2R) + 360) % 360;
  return ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(b / 45) % 8];
}

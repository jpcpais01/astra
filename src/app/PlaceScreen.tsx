import { useMemo, useRef, useState } from 'preact/hooks';
import { fold, type City } from '../core/catalog';
import { fmt } from '../core/math';
import { bortle, type DarkSite } from '../core/skyquality';
import { Choice, Drawing, Field, Heading, RoundButton, SolidButton, T, useLater, useTrap } from './parts';
import * as m from './model';
import { starField } from './pictures';

let regions: Intl.DisplayNames | null = null;
function country(c: City) { try { return (regions ??= new Intl.DisplayNames('en', { type: 'region' })).of(c.country) ?? c.country; } catch { return c.country; } }
const coordinates = (c: City) => `${fmt(Math.abs(c.lat), 1)}°${c.lat < 0 ? 'S' : 'N'} ${fmt(Math.abs(c.lon), 1)}°${c.lon < 0 ? 'W' : 'E'}`;

/** Where you observe from. Also the very first screen. */
export function PlaceScreen() {
  const first = !m.site.value, [query, setQuery] = useState(''), [message, say] = useState<string | null>(null), cities = m.cities.value, box = useRef<HTMLDivElement>(null);
  useTrap(box, () => { m.picking.value = false; });
  const locate = async () => {
    say(null); const no = await m.locate();
    if (no) say(no === 'denied' ? 'Without location, search for your town below.' : 'No position yet. Check that location is on, or search for your town.');
  };
  const found = useMemo(() => {
    const q = fold(query); if (q.length < 2) return [];
    // the list runs from the largest city down, so prefix matches come out in the expected order
    const a: City[] = [], b: City[] = [];
    for (const c of cities) { if (c.fold.startsWith(q)) { a.push(c); if (a.length === 30) break; } else if (b.length < 30 && c.fold.includes(q)) b.push(c); }
    // a town with exactly that name comes before larger ones that only begin with it
    return [...a.filter((c) => c.fold === q), ...a.filter((c) => c.fold !== q), ...b].slice(0, 30);
  }, [query, cities]);
  const s = m.site.value, l = m.lightPollution.value;
  const dark = useLater<[DarkSite, string][]>([], () => (!s || !l || !cities.length ? [] : l.darkSites(s.lat, s.lon).map((d) => [d, m.nearest(d.lat, d.lon) ? `Near ${m.nearest(d.lat, d.lon)!.city.name}` : `${fmt(d.lat, 2)}°, ${fmt(d.lon, 2)}°`])), [s, l, cities]);
  const cat = m.catalog.value, orion = cat?.fixed('dso:NGC 1976');
  return (
    <div class={`p-place${first ? ' first' : ''}`} ref={box} role="dialog" aria-label="Observing place" tabIndex={-1}>
      {first && cat && orion && <Drawing class="p-stars" draw={(c, w, h) => {
        // a square of sky wide enough to fill the window
        const k = Math.max(w, h); c.translate((w - k) / 2, (h - k) / 2); starField(c, k, k, cat, { ...orion, a: undefined }, 34 * Math.max(1, k / 900), false);
      }} />}
      <div class="p-place-in">
        {first ? <><T s="hero" as="h1" class="p-brand">Astra</T><T c="ink2" class="p-lead">Know what's worth observing tonight. Start with where you are.</T></>
          : <div class="p-back"><RoundButton i="back" label="Back" onClick={() => { m.picking.value = false; }} /><T s="heading" as="h1">Observing place</T></div>}
        <SolidButton i="locate" class="wide" off={m.locating.value} onClick={locate}>{m.locating.value ? 'Finding you' : 'Use my location'}</SolidButton>
        <div style={{ height: '10px' }} />
        <Field value={query} hint="Search for a town" i="search" onChange={setQuery} />
        {message && <T s="small" c="ink2" class="p-message">{message}</T>}
        <div class="p-found">
          {query.trim().length >= 2 ? <>
            {found.map((c) => <Choice key={`${c.name}${c.lat}${c.lon}`} title={c.name} note={country(c) + (found.filter((x) => x.name === c.name && x.country === c.country).length > 1 ? ` · ${coordinates(c)}` : '')} onClick={() => m.moveToCity(c)} />)}
            {!found.length && cities.length > 0 && <T s="small" c="ink3" style={{ padding: '16px' }}>No town by that name. Try the nearest larger one.</T>}
          </> : dark.length > 0 && <>
            <div style={{ padding: '12px 4px 6px' }}><Heading>Darker skies nearby</Heading><T s="small" c="ink3">Estimated from satellite night-light data.</T></div>
            {dark.map(([d, name]) => <Choice key={name + d.km} title={name} note={`${fmt(d.km)} km away · Bortle ${bortle(d.sqm)}`} onClick={() => m.moveToPoint(d.lat, d.lon)} />)}
          </>}
        </div>
      </div>
    </div>
  );
}

import { creditsOpen } from '../state';
import { I } from './icons';
import { glassTrack } from './TopBar';

const SOURCES: [string, string, string][] = [
  ['Stars', 'HYG Database v4.1 (Hipparcos, Yale Bright Star, Gliese), 119,625 stars, by David Nash / astronexus', 'CC BY-SA 4.0'],
  ['Deep-sky objects', 'OpenNGC by Mattia Verga: NGC, IC and Messier objects with sizes, magnitudes and surface brightness', 'CC BY-SA 4.0'],
  ['Constellations', 'Line figures and names from d3-celestial by Olaf Frohn', 'BSD-3-Clause'],
  ['Ephemerides', 'astronomy-engine by Don Cross (VSOP87, ELP/MPP02, IAU rotation models)', 'MIT'],
  ['Weather', 'Open-Meteo forecast, historical archive, air-quality (aerosol optical depth) and geocoding APIs', 'CC BY 4.0'],
  ['Light pollution', 'Modelled from NASA Earth Observatory Black Marble 2016 (Suomi NPP VIIRS), calibrated to the World Atlas of Artificial Night Sky Brightness (Falchi et al. 2016)', 'Public domain data, Astra model'],
  ['Places', 'GeoNames cities with population above 15,000', 'CC BY 4.0'],
  ['Milky Way', 'NASA/Goddard Space Flight Center Scientific Visualization Studio, Deep Star Maps 2020. Gaia DR2: ESA/Gaia/DPAC', 'Public domain'],
  ['Survey previews', 'DSS2 colour via CDS hips2fits (Aladin, Université de Strasbourg / CNRS)', 'Per CDS terms'],
  ['Sun, planets, Earth', 'Solar System Scope textures (solarsystemscope.com), based on NASA data', 'CC BY 4.0'],
  ['Moon', 'NASA SVS CGI Moon Kit, Lunar Reconnaissance Orbiter Camera team', 'Public domain'],
  ['Io, Europa, Ganymede, Callisto, Titan, Enceladus, Triton', 'NASA / JPL / USGS Astrogeology global mosaics (Voyager, Galileo, Cassini)', 'Public domain'],
  ['Pluto', 'NASA / Johns Hopkins APL / SwRI (New Horizons), PIA11707', 'Public domain'],
  ['Mimas, Tethys, Dione, Rhea, Iapetus, Uranian moons, Phobos, Deimos, Charon, Ceres, Vesta', 'Real Solar System texture pack (KSP-RO), derived from NASA / JPL and Celestia Motherlode imagery', 'CC BY-NC-SA'],
  ['Galaxy images', 'NASA, ESA and the Hubble Heritage Team (STScI/AURA); ESO; ESO/VMC Survey', 'CC BY 4.0'],
];

export function Credits() {
  return (
    <div class="modal-back" onClick={(e) => e.target === e.currentTarget && (creditsOpen.value = false)}>
      <div class="modal credits glass hi rise" onPointerMove={glassTrack}>
        <div class="modal-head">
          <div><div class="caps">Data & credits</div><h2 class="gt">Built on open science</h2></div>
          <button class="btn icon" onClick={() => (creditsOpen.value = false)}><I.close /></button>
        </div>
        <div class="credit-list">
          {SOURCES.map(([a, b, c]) => <div class="credit"><b>{a}</b><span>{b}</span><em>{c}</em></div>)}
        </div>
        <p class="muted small">Seeing is estimated from the 250 hPa jet-stream wind and surface gusts; visibility grades use a contrast-threshold model of the dark-adapted eye (after Blackwell 1946 and Clark 1990), Krisciunas & Schaefer moonlight and Kasten & Young airmass. They are planning estimates, not guarantees.</p>
      </div>
    </div>
  );
}

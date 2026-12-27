import * as m from './model';
import { Facts, Sheet, SolidButton, T } from './parts';

const CREDITS: [string, string][] = [
  ['Weather', "Open-Meteo, CC BY 4.0. Seeing is Astra's own estimate from the jet stream and wind gusts."],
  ['Stars', 'HYG database by David Nash, CC BY-SA 4.0'],
  ['Deep sky', 'OpenNGC by Mattia Verga, CC BY-SA 4.0'],
  ['Distances', 'OpenNGC, and galpy by Jo Bovy, BSD 3-Clause. Those marked “about” come from redshifts or faint parallaxes.'],
  ['Constellations', 'd3-celestial by Olaf Frohn, BSD 3-Clause'],
  ['Photos', 'Digitized Sky Survey 2, colour by CDS Strasbourg. © AURA, AAO and Caltech.'],
  ['Light pollution', 'Built from NASA Black Marble 2016, calibrated to the World Atlas scale'],
  ['Moon map', 'NASA Scientific Visualization Studio, LRO'],
  ['Planets', 'Solar System Scope (solarsystemscope.com), CC BY 4.0'],
  ['Milky Way', 'NASA/Goddard Space Flight Center Scientific Visualization Studio. Gaia DR2: ESA/Gaia/DPAC.'],
  ['Moons in 3D', 'NASA, JPL and USGS maps from Voyager, Galileo and Cassini; Pluto from New Horizons (NASA, APL, SwRI)'],
  ['Small moons in 3D', 'Real Solar System texture pack (KSP-RO), from NASA/JPL and Celestia Motherlode images, CC BY-NC-SA'],
  ['Galaxies in 3D', 'NASA, ESA and the Hubble Heritage Team (STScI/AURA); ESO; ESO/VMC Survey, CC BY 4.0'],
  ['Towns', 'GeoNames, CC BY 4.0'],
  ['Time zones', 'tz-lookup, CC0, from Timezone Boundary Builder and OpenStreetMap, ODbL'],
  ['Positions', 'Astronomy Engine by Don Cross, MIT'],
  ['Compass', 'World Magnetic Model by NOAA and BGS, through geomagnetism, Apache 2.0'],
  ['DWARF 3 figures', 'Published by DWARFLAB. Astra is not affiliated with DWARFLAB.'],
  ['Typefaces', 'Instrument Serif, Outfit and JetBrains Mono, SIL Open Font License 1.1'],
];

export function AboutSheet() {
  const close = () => { m.about.value = false; };
  return (
    <Sheet title="Astra" onClose={close}><div class="a-sheet-pad">
      {m.tab.value !== 'cosmos' && <SolidButton i="orbit" quiet class="wide" onClick={() => { m.opened.value = null; m.about.value = false; m.tab.value = 'cosmos'; }}>Explore space in 3D, with Astro</SolidButton>}
      <T s="small" c="ink2" as="p" style={{ padding: '14px 0 10px' }}>The time beside a target is roughly how long to shoot it for a good picture. It depends on how bright and large the target is, how high it gets, your gear, your light pollution and the Moon. Clouds aren't counted in it.</T>
      <T s="small" c="ink2" as="p" style={{ paddingBottom: '10px' }}>Your place stays in this browser, apart from the coordinates sent to fetch the forecast.</T>
      <Facts rows={CREDITS} />
    </div></Sheet>
  );
}

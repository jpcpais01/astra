// Physical data for the Solar System bodies Astra renders. Radii in km (IAU/NASA fact sheets); moon orbits as
// circular orbits in the parent's equatorial plane (good to a few degrees of phase; positions are approximate).
export interface BodyDef {
  id: string; name: string; parent: string | null; radius: number; tex: string; hi?: string; kind: 'star' | 'planet' | 'moon' | 'dwarf';
  // moon orbit (km, days); retro = retrograde
  a?: number; period?: number; retro?: boolean; phase0?: number;
  atmos?: [number, number, number, number]; // rgb + strength
  oblate?: number; ring?: boolean; clouds?: boolean; night?: boolean;
  rotHours?: number; tilt?: number; // fallback spin for bodies astronomy-engine lacks
  facts: Record<string, string>;
  blurb: string;
}

export const BODIES: BodyDef[] = [
  { id: 'Sun', name: 'Sun', parent: null, radius: 695700, tex: 'sun', kind: 'star', facts: { Type: 'G2V main-sequence star', Age: '4.6 billion years', 'Surface temperature': '5,772 K', Mass: '333,000 Earths' }, blurb: 'A middle-aged yellow dwarf holding 99.86% of the Solar System\'s mass.' },
  { id: 'Mercury', name: 'Mercury', parent: 'Sun', radius: 2439.7, tex: 'mercury', kind: 'planet', facts: { Day: '58.6 Earth days (sidereal)', Year: '88 days', Gravity: '0.38 g', Moons: '0' }, blurb: 'Smallest planet, scarred by craters, with a surprisingly large iron core.' },
  { id: 'Venus', name: 'Venus', parent: 'Sun', radius: 6051.8, tex: 'venus', hi: 'venus', kind: 'planet', atmos: [1.0, 0.85, 0.55, 1.4], facts: { Day: '243 days (retrograde)', Year: '225 days', 'Surface temperature': '464 °C', Pressure: '92 bar' }, blurb: 'Wrapped in sulphuric-acid clouds over a crushing CO₂ atmosphere.' },
  { id: 'Earth', name: 'Earth', parent: 'Sun', radius: 6371.0, tex: 'earth', kind: 'planet', atmos: [0.35, 0.58, 1.0, 1.0], clouds: true, night: true, facts: { Day: '23 h 56 min', Year: '365.25 days', Moons: '1', 'Surface water': '71%' }, blurb: 'Home. The only world known to host life.' },
  { id: 'Moon', name: 'Moon', parent: 'Earth', radius: 1737.4, tex: 'moon', kind: 'moon', facts: { Distance: '384,400 km', 'Orbital period': '27.3 days', Gravity: '0.17 g' }, blurb: 'Tidally locked: the same face always looks back at us.' },
  { id: 'Mars', name: 'Mars', parent: 'Sun', radius: 3389.5, tex: 'mars', kind: 'planet', atmos: [0.95, 0.62, 0.45, 0.45], facts: { Day: '24 h 37 min', Year: '687 days', Moons: '2', 'Highest peak': 'Olympus Mons, 21.9 km' }, blurb: 'A cold desert with the largest volcanoes and canyons in the Solar System.' },
  { id: 'Phobos', name: 'Phobos', parent: 'Mars', radius: 11.27, tex: 'phobos', kind: 'moon', a: 9376, period: 0.31891, phase0: 40, facts: { Orbit: '9,376 km', Period: '7 h 39 min' }, blurb: 'Spirals slowly inward; Mars will tear it apart in ~50 million years.' },
  { id: 'Deimos', name: 'Deimos', parent: 'Mars', radius: 6.2, tex: 'deimos', kind: 'moon', a: 23463, period: 1.26244, phase0: 200, facts: { Orbit: '23,463 km', Period: '30.3 h' }, blurb: 'A tiny, smooth captured-looking moon.' },
  { id: 'Ceres', name: 'Ceres', parent: 'Sun', radius: 469.7, tex: 'ceres', kind: 'dwarf', rotHours: 9.07, tilt: 4, facts: { Type: 'Dwarf planet', Orbit: '2.77 AU', Day: '9.1 h' }, blurb: 'The largest body in the asteroid belt, with bright salt deposits in Occator crater.' },
  { id: 'Vesta', name: 'Vesta', parent: 'Sun', radius: 262.7, tex: 'vesta', kind: 'dwarf', rotHours: 5.34, tilt: 29, facts: { Type: 'Protoplanet', Orbit: '2.36 AU', Day: '5.3 h' }, blurb: 'A battered protoplanet with a giant south-polar impact basin.' },
  { id: 'Jupiter', name: 'Jupiter', parent: 'Sun', radius: 69911, tex: 'jupiter', kind: 'planet', oblate: 0.0649, atmos: [0.95, 0.85, 0.7, 0.5], facts: { Day: '9 h 56 min', Year: '11.9 years', Moons: '95', Mass: '318 Earths' }, blurb: 'A failed star of hydrogen and helium; the Great Red Spot is wider than Earth.' },
  { id: 'Io', name: 'Io', parent: 'Jupiter', radius: 1821.6, tex: 'io', kind: 'moon', a: 421700, period: 1.769, facts: { Orbit: '421,700 km', Volcanoes: '400+ active' }, blurb: 'The most volcanic body known, squeezed by Jupiter\'s tides.' },
  { id: 'Europa', name: 'Europa', parent: 'Jupiter', radius: 1560.8, tex: 'europa', kind: 'moon', a: 671034, period: 3.551, facts: { Orbit: '671,000 km', Ocean: 'Salt water under ~20 km of ice' }, blurb: 'An ice shell over a global ocean: a prime place to look for life.' },
  { id: 'Ganymede', name: 'Ganymede', parent: 'Jupiter', radius: 2634.1, tex: 'ganymede', kind: 'moon', a: 1070412, period: 7.155, facts: { Orbit: '1,070,000 km', Size: 'Larger than Mercury' }, blurb: 'The largest moon in the Solar System, with its own magnetic field.' },
  { id: 'Callisto', name: 'Callisto', parent: 'Jupiter', radius: 2410.3, tex: 'callisto', kind: 'moon', a: 1882709, period: 16.689, facts: { Orbit: '1,883,000 km', Surface: 'Most heavily cratered known' }, blurb: 'An ancient, saturated cratered surface barely touched in four billion years.' },
  { id: 'Saturn', name: 'Saturn', parent: 'Sun', radius: 58232, tex: 'saturn', kind: 'planet', oblate: 0.098, ring: true, atmos: [0.95, 0.88, 0.7, 0.45], facts: { Day: '10 h 33 min', Year: '29.4 years', Moons: '146', Rings: '282,000 km across' }, blurb: 'Less dense than water, wearing rings of ice only tens of metres thick.' },
  { id: 'Mimas', name: 'Mimas', parent: 'Saturn', radius: 198.2, tex: 'mimas', kind: 'moon', a: 185539, period: 0.942, phase0: 10, facts: { Orbit: '185,500 km', Crater: 'Herschel, 139 km' }, blurb: 'Its giant crater Herschel makes it look like a certain space station.' },
  { id: 'Enceladus', name: 'Enceladus', parent: 'Saturn', radius: 252.1, tex: 'enceladus', kind: 'moon', a: 237948, period: 1.370, phase0: 70, facts: { Orbit: '238,000 km', Plumes: 'Water geysers at the south pole' }, blurb: 'Brightest object in the Solar System, venting its hidden ocean into space.' },
  { id: 'Tethys', name: 'Tethys', parent: 'Saturn', radius: 531.1, tex: 'tethys', kind: 'moon', a: 294619, period: 1.888, phase0: 150, facts: { Orbit: '294,600 km' }, blurb: 'Almost pure water ice, split by the Ithaca Chasma canyon.' },
  { id: 'Dione', name: 'Dione', parent: 'Saturn', radius: 561.4, tex: 'dione', kind: 'moon', a: 377396, period: 2.737, phase0: 230, facts: { Orbit: '377,400 km' }, blurb: 'Bright ice cliffs streak its trailing hemisphere.' },
  { id: 'Rhea', name: 'Rhea', parent: 'Saturn', radius: 763.8, tex: 'rhea', kind: 'moon', a: 527108, period: 4.518, phase0: 300, facts: { Orbit: '527,100 km' }, blurb: 'Saturn\'s second-largest moon, a cold cratered snowball.' },
  { id: 'Titan', name: 'Titan', parent: 'Saturn', radius: 2574.7, tex: 'titan', kind: 'moon', a: 1221870, period: 15.945, phase0: 120, atmos: [1.0, 0.7, 0.35, 1.6], facts: { Orbit: '1,222,000 km', Atmosphere: '1.5 bar nitrogen', Lakes: 'Liquid methane' }, blurb: 'A thick orange haze over rivers and seas of liquid methane.' },
  { id: 'Iapetus', name: 'Iapetus', parent: 'Saturn', radius: 734.5, tex: 'iapetus', kind: 'moon', a: 3560820, period: 79.32, phase0: 30, facts: { Orbit: '3,561,000 km' }, blurb: 'Two-toned: one hemisphere as dark as coal, the other bright as snow.' },
  { id: 'Uranus', name: 'Uranus', parent: 'Sun', radius: 25362, tex: 'uranus', kind: 'planet', oblate: 0.023, atmos: [0.6, 0.9, 1.0, 0.6], facts: { Day: '17 h 14 min', Year: '84 years', Tilt: '98°', Moons: '28' }, blurb: 'An ice giant rolling around the Sun on its side.' },
  { id: 'Miranda', name: 'Miranda', parent: 'Uranus', radius: 235.8, tex: 'miranda', kind: 'moon', a: 129390, period: 1.413, phase0: 60, facts: { Orbit: '129,400 km', Cliff: 'Verona Rupes, ~20 km' }, blurb: 'A patchwork world with the tallest known cliff.' },
  { id: 'Ariel', name: 'Ariel', parent: 'Uranus', radius: 578.9, tex: 'ariel', kind: 'moon', a: 191020, period: 2.520, phase0: 140, facts: { Orbit: '191,000 km' }, blurb: 'The brightest and youngest-looking Uranian moon.' },
  { id: 'Umbriel', name: 'Umbriel', parent: 'Uranus', radius: 584.7, tex: 'umbriel', kind: 'moon', a: 266000, period: 4.144, phase0: 250, facts: { Orbit: '266,000 km' }, blurb: 'Dark and ancient, with a mysterious bright ring on its crater Wunda.' },
  { id: 'Titania', name: 'Titania', parent: 'Uranus', radius: 788.4, tex: 'titania', kind: 'moon', a: 435910, period: 8.706, phase0: 320, facts: { Orbit: '435,900 km' }, blurb: 'Largest moon of Uranus, cut by huge fault valleys.' },
  { id: 'Oberon', name: 'Oberon', parent: 'Uranus', radius: 761.4, tex: 'oberon', kind: 'moon', a: 583520, period: 13.463, phase0: 20, facts: { Orbit: '583,500 km' }, blurb: 'Outermost large Uranian moon, heavily cratered.' },
  { id: 'Neptune', name: 'Neptune', parent: 'Sun', radius: 24622, tex: 'neptune', kind: 'planet', oblate: 0.017, atmos: [0.4, 0.6, 1.0, 0.7], facts: { Day: '16 h 6 min', Year: '165 years', Winds: 'Up to 2,100 km/h', Moons: '16' }, blurb: 'The windiest planet, deep blue from methane.' },
  { id: 'Triton', name: 'Triton', parent: 'Neptune', radius: 1353.4, tex: 'triton', kind: 'moon', a: 354759, period: 5.877, retro: true, phase0: 90, facts: { Orbit: '354,800 km, retrograde', Surface: '−235 °C, nitrogen geysers' }, blurb: 'A captured Kuiper-belt world orbiting backwards.' },
  { id: 'Pluto', name: 'Pluto', parent: 'Sun', radius: 1188.3, tex: 'pluto', kind: 'dwarf', facts: { Type: 'Dwarf planet', Year: '248 years', Day: '6.4 days', Heart: 'Sputnik Planitia nitrogen glacier' }, blurb: 'A dwarf planet with a heart-shaped glacier of nitrogen ice.' },
  { id: 'Charon', name: 'Charon', parent: 'Pluto', radius: 606, tex: 'charon', kind: 'moon', a: 19591, period: 6.387, phase0: 0, facts: { Orbit: '19,600 km', Lock: 'Mutually tidally locked with Pluto' }, blurb: 'So large that Pluto and Charon orbit a point between them.' },
];
export const BODY = Object.fromEntries(BODIES.map((b) => [b.id, b]));

/** Keplerian elements for bodies astronomy-engine lacks (epoch JD 2460000.5, ecliptic J2000) */
export const KEPLER: Record<string, { a: number; e: number; i: number; node: number; peri: number; M0: number; epoch: number }> = {
  Ceres: { a: 2.7666, e: 0.0790, i: 10.588, node: 80.25, peri: 73.30, M0: 291.4, epoch: 2460000.5 },
  Vesta: { a: 2.3615, e: 0.0885, i: 7.142, node: 103.71, peri: 151.66, M0: 26.8, epoch: 2460000.5 },
};

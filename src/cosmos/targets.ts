// Everything the 3D explorer can fly to beyond the Solar System bodies: nebulae, star clusters, galaxies and
// guided "views". Positions are J2000 RA/Dec (deg) with distances from recent literature (Gaia-era where available).
export type CosmosKind = 'body' | 'star' | 'nebula' | 'cluster' | 'galaxy' | 'view';

export interface NebulaDef {
  /** 0 diffuse emission · 1 planetary shell · 2 filled supernova remnant · 3 reflection · 4 emission ring (hollow) · 5 filament shell */
  type: number;
  sizePc: number; axes: [number, number, number];
  c1: [number, number, number]; c2: [number, number, number]; dust: number; bright: number; seed: number;
}
export interface GalaxyDef { tex?: string; diamKpc: number; incl?: number; pa?: number; procedural?: 'm31' | 'm33' | 'smc' }
export interface ClusterDef { stars: number; rcPc: number; rtPc: number; tint: [number, number, number] }

export interface CosmosTarget {
  key: string; name: string; aliases: string[]; kind: CosmosKind; sub: string;
  ra?: number; dec?: number; distPc?: number;
  nebula?: NebulaDef; galaxy?: GalaxyDef; cluster?: ClusterDef;
  blurb: string; facts?: Record<string, string>;
}

const neb = (key: string, name: string, aliases: string[], sub: string, ra: number, dec: number, distPc: number, nebula: NebulaDef, blurb: string, facts?: Record<string, string>): CosmosTarget =>
  ({ key, name, aliases: [key, ...aliases], kind: 'nebula', sub, ra, dec, distPc, nebula, blurb, facts });

const HA: [number, number, number] = [1.0, 0.32, 0.42];
const BLUE: [number, number, number] = [0.45, 0.62, 1.0];

export const NEBULAE: CosmosTarget[] = [
  neb('M42', 'Orion Nebula', ['NGC 1976', 'Great Orion Nebula'], 'Emission nebula · Orion', 83.822, -5.391, 412,
    { type: 0, sizePc: 8, axes: [1, 0.8, 0.7], c1: HA, c2: [0.55, 0.85, 0.85], dust: 1.4, bright: 1.25, seed: 1.7 },
    'The nearest large star-forming region, lit by the four young Trapezium stars at its heart.', { Distance: '1,344 light-years', Size: '24 light-years', Age: '< 2 million years' }),
  neb('M8', 'Lagoon Nebula', ['NGC 6523'], 'Emission nebula · Sagittarius', 270.92, -24.38, 1250,
    { type: 0, sizePc: 30, axes: [1, 0.45, 0.6], c1: HA, c2: [0.9, 0.55, 0.6], dust: 1.6, bright: 0.9, seed: 3.1 },
    'A vast cloud with a dark lane "lagoon" across it and a young cluster, NGC 6530, inside.', { Distance: '4,100 light-years', Size: '110 × 50 light-years' }),
  neb('M16', 'Eagle Nebula', ['NGC 6611', 'Pillars of Creation'], 'Emission nebula · Serpens', 274.70, -13.81, 1740,
    { type: 0, sizePc: 22, axes: [1, 0.85, 0.7], c1: HA, c2: [0.6, 0.8, 0.55], dust: 2.4, bright: 0.85, seed: 5.3 },
    'Home of the Pillars of Creation, columns of gas and dust eroded by nearby hot stars.', { Distance: '5,700 light-years', Size: '70 × 55 light-years' }),
  neb('M17', 'Omega Nebula', ['Swan Nebula', 'NGC 6618'], 'Emission nebula · Sagittarius', 275.196, -16.17, 1700,
    { type: 0, sizePc: 13, axes: [1, 0.55, 0.6], c1: HA, c2: [1.0, 0.62, 0.55], dust: 1.3, bright: 1.0, seed: 7.9 },
    'One of the brightest and most massive star-forming regions in the Galaxy.', { Distance: '5,500 light-years', Size: '40 light-years' }),
  neb('M20', 'Trifid Nebula', ['NGC 6514'], 'Emission + reflection nebula · Sagittarius', 270.60, -23.03, 1600,
    { type: 0, sizePc: 11, axes: [1, 1, 0.75], c1: HA, c2: BLUE, dust: 2.0, bright: 0.95, seed: 9.2 },
    'Split into three lobes by dark dust lanes, with a blue reflection nebula to one side.', { Distance: '5,200 light-years', Size: '40 light-years' }),
  neb('NGC 3372', 'Carina Nebula', ['Eta Carinae Nebula', 'Great Carina Nebula'], 'Emission nebula · Carina', 161.26, -59.87, 2300,
    { type: 0, sizePc: 70, axes: [1, 0.85, 0.6], c1: [1.0, 0.42, 0.38], c2: [0.95, 0.75, 0.45], dust: 2.0, bright: 0.9, seed: 11.4 },
    'Four times larger than the Orion Nebula, home of the unstable hypergiant Eta Carinae.', { Distance: '7,500 light-years', Size: '230 light-years' }),
  neb('M1', 'Crab Nebula', ['NGC 1952'], 'Supernova remnant · Taurus', 83.633, 22.014, 2000,
    { type: 2, sizePc: 3.4, axes: [1, 0.72, 0.72], c1: [1.0, 0.45, 0.32], c2: [0.55, 0.7, 1.0], dust: 0.2, bright: 1.5, seed: 2.2 },
    'The wreck of a star that exploded in 1054, recorded by Chinese astronomers; a pulsar spins 30 times a second at its centre.', { Distance: '6,500 light-years', Size: '11 light-years', Exploded: 'AD 1054' }),
  neb('M57', 'Ring Nebula', ['NGC 6720'], 'Planetary nebula · Lyra', 283.396, 33.029, 787,
    { type: 1, sizePc: 0.5, axes: [1, 1, 1.6], c1: [1.0, 0.38, 0.35], c2: [0.35, 0.95, 0.85], dust: 0.1, bright: 2.0, seed: 4.4 },
    'A glowing shell thrown off by a dying Sun-like star, seen almost down its axis.', { Distance: '2,570 light-years', Size: '1.3 light-years' }),
  neb('NGC 7293', 'Helix Nebula', ['Eye of God'], 'Planetary nebula · Aquarius', 337.411, -20.837, 200,
    { type: 1, sizePc: 1.0, axes: [1, 1, 1.25], c1: [1.0, 0.36, 0.3], c2: [0.4, 0.85, 0.95], dust: 0.15, bright: 1.6, seed: 6.6 },
    'One of the closest planetary nebulae, wide as half the full Moon in our sky.', { Distance: '650 light-years', Size: '2.9 light-years' }),
  neb('M27', 'Dumbbell Nebula', ['NGC 6853', 'Apple Core Nebula'], 'Planetary nebula · Vulpecula', 299.902, 22.721, 380,
    { type: 1, sizePc: 0.8, axes: [1, 0.7, 0.7], c1: [1.0, 0.4, 0.42], c2: [0.3, 0.9, 0.82], dust: 0.1, bright: 1.7, seed: 8.8 },
    'The first planetary nebula ever discovered, by Charles Messier in 1764.', { Distance: '1,360 light-years', Size: '2.5 light-years' }),
  neb('NGC 7000', 'North America Nebula', ['Caldwell 20'], 'Emission nebula · Cygnus', 314.7, 44.3, 795,
    { type: 0, sizePc: 30, axes: [1, 0.85, 0.5], c1: HA, c2: [1.0, 0.55, 0.5], dust: 1.8, bright: 0.75, seed: 12.1 },
    'Its shape echoes the North American continent, with the dark "Gulf of Mexico" made of dust.', { Distance: '2,590 light-years', Size: '90 light-years' }),
  neb('NGC 2237', 'Rosette Nebula', ['Caldwell 49', 'NGC 2244'], 'Emission nebula · Monoceros', 97.98, 4.95, 1600,
    { type: 4, sizePc: 38, axes: [1, 1, 0.8], c1: HA, c2: [0.95, 0.7, 0.5], dust: 1.2, bright: 0.85, seed: 13.7 },
    'A rose of glowing hydrogen around a hollow carved by the winds of the cluster NGC 2244.', { Distance: '5,200 light-years', Size: '130 light-years' }),
  neb('NGC 6960', 'Veil Nebula', ['Cygnus Loop', 'NGC 6992'], 'Supernova remnant · Cygnus', 312.75, 30.7, 735,
    { type: 5, sizePc: 36, axes: [1, 0.85, 0.95], c1: [1.0, 0.4, 0.45], c2: [0.3, 0.75, 1.0], dust: 0.05, bright: 1.1, seed: 14.9 },
    'Delicate filaments from a supernova that exploded 10,000 to 20,000 years ago.', { Distance: '2,400 light-years', Size: '120 light-years' }),
  neb('IC 434', 'Horsehead Nebula', ['Barnard 33', 'B33'], 'Dark nebula on emission · Orion', 85.245, -2.458, 400,
    { type: 0, sizePc: 5, axes: [1, 0.7, 0.4], c1: [1.0, 0.3, 0.42], c2: [1.0, 0.45, 0.5], dust: 3.2, bright: 0.8, seed: 15.5 },
    'A cold dark cloud shaped like a horse\'s head, silhouetted against glowing hydrogen.', { Distance: '1,375 light-years' }),
  neb('M45', 'Pleiades', ['Seven Sisters', 'Subaru', 'Messier 45'], 'Open cluster with reflection nebula · Taurus', 56.75, 24.12, 136,
    { type: 3, sizePc: 5, axes: [1, 0.8, 0.6], c1: BLUE, c2: [0.7, 0.8, 1.0], dust: 0.2, bright: 0.55, seed: 16.2 },
    'Hot young blue stars drifting through an unrelated dust cloud that scatters their light.', { Distance: '444 light-years', Age: '~100 million years', Stars: '1,000+' }),
];

const glob = (key: string, name: string, aliases: string[], sub: string, ra: number, dec: number, distPc: number, stars: number, rcPc: number, rtPc: number, blurb: string, facts?: Record<string, string>): CosmosTarget =>
  ({ key, name, aliases: [key, ...aliases], kind: 'cluster', sub, ra, dec, distPc, cluster: { stars, rcPc, rtPc, tint: [1, 0.86, 0.68] }, blurb, facts });

export const CLUSTERS: CosmosTarget[] = [
  glob('NGC 5139', 'Omega Centauri', ['ω Cen', 'Caldwell 80'], 'Globular cluster · Centaurus', 201.697, -47.48, 5430, 9000, 3.6, 48, 'The largest globular cluster of the Milky Way, possibly the core of a swallowed dwarf galaxy.', { Stars: '~10 million', Distance: '17,700 light-years' }),
  glob('NGC 104', '47 Tucanae', ['47 Tuc', 'Caldwell 106'], 'Globular cluster · Tucana', 6.024, -72.08, 4450, 7000, 0.5, 42, 'A dense, bright globular next to the Small Magellanic Cloud in the sky.', { Distance: '14,500 light-years' }),
  glob('M13', 'Great Hercules Cluster', ['NGC 6205', 'Hercules Cluster'], 'Globular cluster · Hercules', 250.42, 36.46, 7100, 5000, 1.3, 33, 'Half a million stars packed into a ball 145 light-years across.', { Distance: '22,200 light-years', Age: '11.6 billion years' }),
  glob('M22', 'Sagittarius Cluster', ['NGC 6656'], 'Globular cluster · Sagittarius', 279.10, -23.90, 3200, 4000, 1.2, 30, 'One of the nearest globulars, just above the teapot of Sagittarius.', { Distance: '10,400 light-years' }),
  glob('M4', 'M4', ['NGC 6121'], 'Globular cluster · Scorpius', 245.90, -26.53, 1850, 3000, 0.8, 21, 'The closest globular cluster to the Sun, next to Antares.', { Distance: '6,000 light-years' }),
  glob('M3', 'M3', ['NGC 5272'], 'Globular cluster · Canes Venatici', 205.55, 28.38, 10200, 4500, 1.1, 38, 'Rich in variable stars: more than 270 RR Lyrae pulsators.', { Distance: '33,900 light-years' }),
  glob('M15', 'M15', ['NGC 7078'], 'Globular cluster · Pegasus', 322.49, 12.17, 10400, 4000, 0.4, 27, 'One of the densest globulars, with a collapsed core.', { Distance: '33,600 light-years' }),
];

const gal = (key: string, name: string, aliases: string[], sub: string, ra: number, dec: number, distPc: number, galaxy: GalaxyDef, blurb: string, facts?: Record<string, string>): CosmosTarget =>
  ({ key, name, aliases: [key, ...aliases], kind: 'galaxy', sub, ra, dec, distPc, galaxy, blurb, facts });

export const GALAXIES: CosmosTarget[] = [
  gal('M31', 'Andromeda Galaxy', ['NGC 224', 'Andromeda'], 'Spiral galaxy · Andromeda', 10.6847, 41.2687, 765000, { diamKpc: 46, incl: 77, pa: 38, procedural: 'm31' },
    'The nearest large galaxy, about a trillion stars; it will merge with the Milky Way in ~4.5 billion years.', { Distance: '2.5 million light-years', Diameter: '152,000 light-years' }),
  gal('M33', 'Triangulum Galaxy', ['NGC 598', 'Triangulum'], 'Spiral galaxy · Triangulum', 23.462, 30.66, 840000, { diamKpc: 18.7, incl: 55, pa: 23, procedural: 'm33' },
    'Third-largest member of the Local Group, a loose flocculent spiral full of star formation.', { Distance: '2.73 million light-years', Diameter: '61,000 light-years' }),
  gal('LMC', 'Large Magellanic Cloud', ['Large Magellanic', 'LMC'], 'Satellite galaxy · Dorado', 80.894, -69.756, 49970, { tex: 'lmc', diamKpc: 9.9 },
    'A satellite of the Milky Way, home of the Tarantula Nebula and supernova 1987A.', { Distance: '163,000 light-years', Diameter: '32,000 light-years' }),
  gal('SMC', 'Small Magellanic Cloud', ['NGC 292', 'Small Magellanic'], 'Satellite galaxy · Tucana', 13.187, -72.829, 62440, { diamKpc: 5.8, procedural: 'smc' },
    'A dwarf irregular galaxy being slowly torn apart by the Milky Way and its larger sibling.', { Distance: '200,000 light-years' }),
  gal('M81', "Bode's Galaxy", ['NGC 3031', 'Bodes Galaxy'], 'Spiral galaxy · Ursa Major', 148.888, 69.065, 3.63e6, { tex: 'm81', diamKpc: 30 },
    'A grand-design spiral with a supermassive black hole 70 million times the Sun\'s mass.', { Distance: '11.8 million light-years' }),
  gal('M51', 'Whirlpool Galaxy', ['NGC 5194', 'Whirlpool'], 'Interacting spiral · Canes Venatici', 202.47, 47.195, 8.58e6, { tex: 'm51', diamKpc: 30 },
    'A face-on spiral pulling on its small companion NGC 5195.', { Distance: '28 million light-years' }),
  gal('M83', 'Southern Pinwheel', ['NGC 5236', 'Southern Pinwheel Galaxy'], 'Barred spiral · Hydra', 204.254, -29.866, 4.9e6, { tex: 'm83', diamKpc: 20 },
    'A bright barred spiral with a high rate of supernovae.', { Distance: '15 million light-years' }),
  gal('M104', 'Sombrero Galaxy', ['NGC 4594', 'Sombrero'], 'Spiral galaxy · Virgo', 189.998, -11.623, 9.55e6, { tex: 'm104', diamKpc: 22 },
    'A bright bulge cut by a sharp dust lane, seen nearly edge-on.', { Distance: '31 million light-years' }),
  gal('M74', 'Phantom Galaxy', ['NGC 628'], 'Spiral galaxy · Pisces', 24.174, 15.784, 9.5e6, { tex: 'm74', diamKpc: 32 },
    'A perfect face-on grand-design spiral, notoriously hard to see by eye.', { Distance: '32 million light-years' }),
  gal('M87', 'Virgo A', ['NGC 4486', 'M87 galaxy'], 'Giant elliptical · Virgo', 187.706, 12.391, 16.4e6, { tex: 'm87', diamKpc: 60 },
    'A giant elliptical whose black hole was the first ever imaged, in 2019.', { Distance: '53 million light-years', 'Black hole': '6.5 billion Suns' }),
  gal('NGC 5128', 'Centaurus A', ['Cen A'], 'Peculiar galaxy · Centaurus', 201.365, -43.019, 3.8e6, { tex: 'ngc5128', diamKpc: 32 },
    'An elliptical galaxy that swallowed a spiral, leaving a twisted dust lane.', { Distance: '12 million light-years' }),
  gal('NGC 1300', 'NGC 1300', ['Great Barred Spiral'], 'Barred spiral · Eridanus', 49.921, -19.411, 18.99e6, { tex: 'ngc1300', diamKpc: 36 },
    'A textbook barred spiral galaxy, 110,000 light-years across.', { Distance: '61 million light-years' }),
  gal('NGC 1232', 'NGC 1232', ['Eye of God Galaxy'], 'Spiral galaxy · Eridanus', 47.439, -20.579, 18.7e6, { tex: 'ngc1232', diamKpc: 60 },
    'An intermediate spiral about twice the size of the Milky Way.', { Distance: '61 million light-years' }),
  gal('NGC 4414', 'NGC 4414', [], 'Flocculent spiral · Coma Berenices', 186.613, 31.223, 17.8e6, { tex: 'ngc4414', diamKpc: 20 },
    'A fluffy spiral used to calibrate the cosmic distance ladder.', { Distance: '62 million light-years' }),
  gal('NGC 4565', 'Needle Galaxy', ['Caldwell 38'], 'Edge-on spiral · Coma Berenices', 189.087, 25.988, 12.9e6, { tex: 'ngc4565', diamKpc: 50 },
    'The classic edge-on spiral, a razor-thin disc with a dust lane down the middle.', { Distance: '42 million light-years' }),
  gal('NGC 4449', 'NGC 4449', ['Caldwell 21'], 'Irregular galaxy · Canes Venatici', 187.046, 44.094, 4.2e6, { tex: 'ngc4449', diamKpc: 9 },
    'A starburst dwarf galaxy forming stars much faster than the Milky Way.', { Distance: '12.5 million light-years' }),
  gal('NGC 5866', 'Spindle Galaxy', ['Caldwell 53'], 'Lenticular galaxy · Draco', 226.623, 55.763, 15.3e6, { tex: 'ngc5866', diamKpc: 22 },
    'A lenticular galaxy seen edge-on, its dust lane lit from behind.', { Distance: '50 million light-years' }),
];

export const VIEWS: CosmosTarget[] = [
  { key: 'view:solar', name: 'Solar System', aliases: ['solar system', 'planets'], kind: 'view', sub: 'All eight planets', blurb: 'The planets and their orbits around the Sun, drawn to scale.' },
  { key: 'view:neighbourhood', name: 'Solar neighbourhood', aliases: ['nearby stars', 'neighbourhood', 'neighborhood'], kind: 'view', sub: '50 light-years around the Sun', blurb: 'The closest stars, each in its true 3D position from Gaia and Hipparcos parallaxes.' },
  { key: 'view:orion-arm', name: 'Orion Arm', aliases: ['orion arm', 'local arm', 'orion spur'], kind: 'view', sub: 'Our stretch of the Galaxy', blurb: 'The spur of the Milky Way the Sun lives in, with the great nebulae of Orion, Cygnus and Sagittarius.' },
  { key: 'view:milkyway', name: 'Milky Way', aliases: ['milky way', 'the galaxy', 'our galaxy', 'galaxy'], kind: 'view', sub: 'Barred spiral · 100,000 light-years', blurb: 'Our galaxy: a barred spiral of 100 to 400 billion stars. The Sun orbits 26,700 light-years from the centre.', facts: { Diameter: '~100,000 light-years', Stars: '100 to 400 billion', 'Sun\'s orbit': '230 million years' } },
  { key: 'view:galactic-centre', name: 'Galactic Centre', aliases: ['galactic center', 'sgr a*', 'sagittarius a*', 'galactic centre'], kind: 'view', sub: 'Sagittarius A* · 26,700 light-years', blurb: 'A 4-million-solar-mass black hole sits at the heart of the bar.' },
  { key: 'view:local-group', name: 'Local Group', aliases: ['local group'], kind: 'view', sub: 'Milky Way, Andromeda and Triangulum', blurb: 'Our galactic neighbourhood, about 10 million light-years across.' },
];

export const COSMOS_TARGETS: CosmosTarget[] = [...VIEWS, ...NEBULAE, ...CLUSTERS, ...GALAXIES];

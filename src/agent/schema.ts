// Tool definitions shared by the server route (sent to Claude) and the browser (which runs them and validates input).
export interface ToolDef { name: string; description: string; input_schema: { type: 'object'; properties: Record<string, any>; required?: string[] } }

const LAYERS = ['constellations', 'labels', 'deepSky', 'planets', 'milkyWay', 'clouds', 'ground', 'grid', 'frame'];

export const TOOLS: ToolDef[] = [
  {
    name: 'get_app_state',
    description: 'Read what Astra is showing right now: the screen (tonight, sky, targets, gear or cosmos), observing site, date/time in the site timezone, the gear, sky conditions (sky brightness, Bortle class, clouds, seeing, Moon), tonight\'s darkness window, the selected object and the 3D-view focus. Call this before answering questions about "tonight", "here" or "my telescope" if the state in the system prompt might be stale.',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'set_location',
    description: 'Move the observing site. Pass a place name to geocode (city, town, observatory, national park) or exact coordinates. Weather, light pollution and target ratings update automatically.',
    input_schema: { type: 'object', properties: { place: { type: 'string', description: 'Place name to search for, e.g. "La Palma" or "Bryce Canyon".' }, lat: { type: 'number', minimum: -90, maximum: 90 }, lon: { type: 'number', minimum: -180, maximum: 180 }, label: { type: 'string', description: 'Optional display name when using coordinates.' } } },
  },
  {
    name: 'set_time',
    description: 'Set the simulated date and time. "when" accepts: "now" (live clock), "dusk" (end of astronomical twilight tonight), "midnight", "dawn", "best" (middle of the dark window), or a local wall-clock time at the site like "2027-03-14T22:30". Optionally animate time in the 3D Cosmos view with rate (simulated seconds per real second; 0 pauses).',
    input_schema: { type: 'object', properties: { when: { type: 'string' }, rate: { type: 'number', description: 'e.g. 600 = 10 minutes per second, 86400 = a day per second' } }, required: ['when'] },
  },
  {
    name: 'set_gear',
    description: 'Change the observing gear. Use a preset id, or set the optic and/or camera by id or name. Presets: dwarf3, smart50, eye, bino, dob8, sct8, apo80, lens. Optics: eye, b10x50, b15x70, dwarf3, smart50, r80, r102, n130, d8, d10, sct8, sct11, rasa8, d16, l50, l135, l300. Cameras: phone, apsc, ff, asi2600mc, asi2600mm, asi533mc, asi585mc, asi224mc, imx462, imx678 (or "none" for visual).',
    input_schema: { type: 'object', properties: { preset: { type: 'string', enum: ['dwarf3', 'smart50', 'eye', 'bino', 'dob8', 'sct8', 'apo80', 'lens'] }, optic: { type: 'string' }, camera: { type: 'string' }, mode: { type: 'string', enum: ['visual', 'imaging'] }, exposure_min: { type: 'number', minimum: 1, maximum: 6000 }, barlow: { type: 'number', minimum: 0.3, maximum: 5 } } },
  },
  {
    name: 'list_targets',
    description: 'Ranked list of what can be seen from the current site with the current gear, each graded 0–5 (Not visible, Marginal, Fair, Good, Great, Superb) with the reason, its altitude now and its best time tonight. Use when the user asks what to observe or image.',
    input_schema: { type: 'object', properties: { category: { type: 'string', enum: ['all', 'planets', 'galaxies', 'nebulae', 'clusters', 'stars'] }, min_grade: { type: 'integer', minimum: 0, maximum: 5 }, limit: { type: 'integer', minimum: 1, maximum: 40 }, rank_by: { type: 'string', enum: ['now', 'tonight'], description: 'now = graded at the current time; tonight = by the best grade it reaches during the dark window' } } },
  },
  {
    name: 'get_object',
    description: 'Everything Astra knows about one object as seen from the current site and time: type, magnitude, size, constellation, rise/transit/set, altitude now, the grade with the current gear and why, best eyepiece or framing, and physical facts when known. Accepts names like "M31", "Orion Nebula", "Jupiter", "Vega", "NGC 7000".',
    input_schema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
  },
  {
    name: 'show_in_sky',
    description: 'Switch to the sky view and point it at an object (by name) or at a direction (alt/az in degrees, az from north through east). Optionally set the field of view in degrees (0.2–120). This leaves the Cosmos page, where the chat is; the person comes back to it with the Back button.',
    input_schema: { type: 'object', properties: { name: { type: 'string' }, alt: { type: 'number', minimum: -10, maximum: 90 }, az: { type: 'number', minimum: 0, maximum: 360 }, fov: { type: 'number', minimum: 0.2, maximum: 120 } } },
  },
  {
    name: 'fly_to',
    description: 'Switch to the 3D Cosmos view and fly to a body or place: Sun, planets, 25 moons (e.g. Titan, Europa), Ceres, Vesta, Pluto, any named star (e.g. Betelgeuse), nebulae (M42, Carina, Ring, Helix, Crab, Eagle, Lagoon, Veil, Rosette, Horsehead, Pleiades…), globular clusters (Omega Centauri, M13…), galaxies (Andromeda, Triangulum, Magellanic Clouds, M51, M81, M104, Centaurus A…), or journeys: "Solar System", "Solar neighbourhood", "Orion Arm", "Milky Way", "Galactic Centre", "Local Group". distance_km optionally sets how far from it to stop.',
    input_schema: { type: 'object', properties: { target: { type: 'string' }, distance_km: { type: 'number', minimum: 0 } }, required: ['target'] },
  },
  {
    name: 'set_layers',
    description: `Toggle what the sky view shows. Any of: ${LAYERS.join(', ')} (frame = the outline of what the gear takes in). Also "red_light" (night-vision red mode).`,
    input_schema: { type: 'object', properties: Object.fromEntries([...LAYERS, 'red_light'].map((k) => [k, { type: 'boolean' }])) },
  },
  {
    name: 'get_forecast',
    description: 'Hour-by-hour observing forecast for the site across tonight (or the selected night): cloud cover by layer, humidity, dew point, wind, estimated seeing and the Moon.',
    input_schema: { type: 'object', properties: { hours: { type: 'integer', minimum: 1, maximum: 48, description: 'How many hours from dusk (default: whole night).' } } },
  },
  {
    name: 'find_dark_sites',
    description: 'Search the light-pollution map around the site for the darkest nearby places (sky brightness in mag/arcsec², Bortle class, distance). Optionally move the site to the best one.',
    input_schema: { type: 'object', properties: { radius_km: { type: 'number', minimum: 10, maximum: 600 }, count: { type: 'integer', minimum: 1, maximum: 8 }, move_to_best: { type: 'boolean' } } },
  },
];

/** minimal JSON-schema check for the subset used above (types, enums, ranges, required) */
export function validate(def: ToolDef, input: unknown): string | null {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return 'input must be an object';
  const o = input as Record<string, unknown>;
  for (const r of def.input_schema.required ?? []) if (o[r] === undefined) return `missing required "${r}"`;
  for (const [k, v] of Object.entries(o)) {
    const s = def.input_schema.properties[k];
    if (!s) return `unknown field "${k}"`;
    if (s.type === 'string' && typeof v !== 'string') return `"${k}" must be a string`;
    if ((s.type === 'number' || s.type === 'integer') && (typeof v !== 'number' || !isFinite(v))) return `"${k}" must be a number`;
    if (s.type === 'integer' && !Number.isInteger(v)) return `"${k}" must be an integer`;
    if (s.type === 'boolean' && typeof v !== 'boolean') return `"${k}" must be true or false`;
    if (s.enum && !s.enum.includes(v)) return `"${k}" must be one of ${s.enum.join(', ')}`;
    if (typeof v === 'number' && ((s.minimum != null && v < s.minimum) || (s.maximum != null && v > s.maximum))) return `"${k}" out of range`;
  }
  return null;
}
